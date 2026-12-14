"""Independent geocentric checks. CSPICE type-21 interpolation, Skyfield apparent direction."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from skyfield.api import load, load_file
from skyfield.framelib import ecliptic_frame
from skyfield.vectorlib import VectorFunction
from horizons_minor import BODIES, kernel, AU, spice

cli = argparse.ArgumentParser()
cli.add_argument('cache', type=Path)
cli.add_argument('de440s', type=Path)
cli.add_argument('output', type=Path)
cli.add_argument('--fixture', action='store_true')
args = cli.parse_args()
if hashlib.sha256(args.de440s.read_bytes()).hexdigest() != 'c1c7feeab882263fc493a9d5a5b2ddd71b54826cdf65d8d17a76126b260a49f2':
    raise ValueError('Expected JPL DE440s')
eph = load_file(str(args.de440s))
ts = load.timescale(builtin=True)
earth, sun = eph[399], eph[10]


class Minor(VectorFunction):
    center = 10

    def __init__(self, target):
        self.target = target

    def _at(self, t):
        et = (t.whole - 2451545 + t.tdb_fraction) * 86400
        site = np.array([spice.spkgeo(self.target, v, 'J2000', 10)[0] for v in et.ravel()])
        state = site.T.reshape((6,) + et.shape) / AU
        return state[:3], state[3:] * 86400, None, None


def sight(target, tt, separation=False):
    observer = earth.at(ts.tt_jd(tt))
    ray = observer.observe(target)
    lat, lon, _ = ray.apparent(deflectors=(10,)).frame_latlon(ecliptic_frame)
    if not separation:
        return lon.degrees
    solar = observer.observe(sun)
    sep = ray.separation_from(solar).radians
    front = ray.distance().au < solar.distance().au * np.cos(sep)
    u = np.where(sep < np.pi/2, solar.distance().km * np.sin(sep)/695700, np.inf)
    return lon.degrees, lat.degrees, u, front


def speed(target, tt):
    h = 120/86400
    return ((sight(target, tt+h) - sight(target, tt-h) + 180) % 360 - 180)/(2*h)


def turns(target, days, longitudes):
    deltas = (np.diff(longitudes) + 180) % 360 - 180
    indices = np.flatnonzero(deltas[1:] * deltas[:-1] < 0) + 1
    # Daily reversal brackets, checked on both sides then bisected to under 2 milliseconds.
    left, right = days[indices] - 1, days[indices] + 1
    sign = np.sign(speed(target,left))
    if np.any(sign * speed(target,right) >= 0):
        raise ValueError('Unbracketed station')
    for _ in range(27):
        mid = (left + right) / 2
        change = speed(target,mid) * sign < 0
        left, right = np.where(change,left,mid), np.where(change,mid,right)
    return (left + right) / 2


def record(target, tt):
    lon, lat, u, front = sight(target,tt,True)
    return np.column_stack((tt,lon,lat,speed(target,tt),np.minimum(999,u),front.astype(int)))


rows = {}
rng = np.random.default_rng(2060)
for name in BODIES:
    code = kernel(args.cache,name)
    target = sun + Minor(code)
    days = np.arange(2415020.5,2488435.5)
    lon, _, impact, _ = [np.concatenate(x) for x in zip(*[
        sight(target,t,True) for t in np.array_split(days,80)])]
    roots = turns(target, days, lon)
    candidates = (days[impact<8,None] + np.arange(-12,12)/24).ravel()
    close = record(target,candidates)
    close = close[close[:,4] < 6]
    general = np.arange(1900,2101,10)
    decades = ts.tt(general,7,9,13,21,37).tt
    if args.fixture:
        acc = np.abs(speed(target, roots + 1/24) - speed(target,roots - 1/24))
        roots = roots[np.argsort(acc)[:4]]
        close = close[np.unique([np.argmin(abs(close[:,4] - v)) for v in (0,1.05,1.5,3,5)])]
    else:
        decades = np.concatenate([decades,rng.uniform(days.min(),days.max(),4000)])
    rows[name] = dict(samples=record(target,decades).tolist(), nearSun=close.tolist(), stations=roots.tolist())
    print('samples',len(decades),'near Sun',len(close),'stations',len(roots),flush=True)
    spice.kclear()
args.output.write_text(json.dumps(dict(model='JPL Horizons + DE440s / Skyfield',rows=rows),separators=(',',':')))
