"""Offline calibration fixture. No downloads during generation or normal tests.
python3 -m pip install skyfield==1.55 numpy==2.0.2
curl -fLO https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/de440s.bsp
curl -fLO https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/de421.bsp
python3 scripts/de440s-oracle.py /path/to/de440s.bsp
python3 scripts/de440s-oracle.py /path/to/de421.bsp
python3 scripts/de440s-oracle.py /path/to/de440s.bsp /tmp/de440s-holdout.json
https://ssd.jpl.nasa.gov/planets/eph_export.html
https://rhodesmill.org/skyfield/positions.html
https://rhodesmill.org/skyfield/api-framelib.html
"""
from datetime import datetime, timedelta
from hashlib import sha256
from pathlib import Path
import json
import os
import sys

import numpy as np
from skyfield.api import load, load_file
from skyfield.framelib import ecliptic_frame

source = Path(sys.argv[1])
digest = sha256(source.read_bytes()).hexdigest()
kernels = {
    'c1c7feeab882263fc493a9d5a5b2ddd71b54826cdf65d8d17a76126b260a49f2': 'de440s',
    'a20a7139da04cbc462454634918e9a9ca69127044e2cc9d4f9c16e238d2deedc': 'de421',
}
model = kernels[digest]
eph = load_file(str(source))
earth = eph[399]
ts = load.timescale(builtin=True)
targets = dict(sun=10, moon=301, mercury=199, venus=299, mars=4, jupiter=5, saturn=6, uranus=7, neptune=8, pluto=9)
no_deflection = False

# TT isolates the orbital model from uncertain future UT1 and leap seconds.
# Vary months, lunar phase, weekday and time of day rather than sampling January 1.
years = np.arange(1900, 2101 if model == 'de440s' else 2053)
def samples(seed):
    return np.array([2451545.0 + ((datetime(int(y), 1, 1) - datetime(2000, 1, 1, 12)).days
                     + 0.5 + (i * 137 + seed * 53) % 365 + ((i * 1367 + seed * 6733) % 86400) / 86400)
                     for i, y in enumerate(years)])

def angle(a):
    return np.degrees(np.arctan2(a[1], a[0])) % 360

def directions(time):
    observer = earth.at(time)
    sky = {}
    for name, target in targets.items():
        # Geocentric apparent positions, light time, aberration and deflection included.
        # Avoid deflecting light by the target itself (including its barycenter).
        deflectors = tuple(code for code in (10, 599, 699) if code != target and code // 100 != target)
        p = observer.observe(eph[target]).apparent(deflectors=() if no_deflection else deflectors)
        lat, lon, _ = p.frame_latlon(ecliptic_frame)
        sky[name] = (lon.degrees, lat.degrees)
    # Geometric osculating ascending node and apogee. Rotate BOTH vectors at
    # the same epoch: changing axes must not contribute to orbital velocity.
    lunar = (eph[301] - earth).at(time)
    frame = ecliptic_frame.rotation_at(time)
    r = np.einsum('ijk,jk->ik', frame, lunar.position.km)
    v = np.einsum('ijk,jk->ik', frame, lunar.velocity.km_per_s)
    h = np.cross(r.T, v.T).T
    sky['true_node'] = (angle([-h[1], h[0]]), np.zeros(len(time)))
    # https://ssd.jpl.nasa.gov/astro_par.html (km³/s²)
    gm = 398600.435507 + 4902.800118
    apogee = r / np.linalg.norm(r, axis=0) - np.cross(v.T, h.T).T / gm
    sky['true_lilith'] = (angle(apogee), np.degrees(np.arctan2(apogee[2], np.hypot(*apogee[:2]))))
    return sky

def fixture(tt, separate_solar_geometry=False):
    center = ts.tt_jd(tt)
    at = directions(center)
    # Independent symmetric 2-minute steps; wrap shortest longitude differences.
    step = 120 / 86400
    before, after = directions(center - step), directions(center + step)
    columns = [tt, center.ut1]
    for name, (lon, lat) in at.items():
        speed = ((after[name][0] - before[name][0] + 180) % 360 - 180) / (2 * step)
        columns.extend([lon.round(8), lat.round(8), speed.round(8)])
    data = dict(model=model, kernelSha256=digest, deflection=not no_deflection, columns=['jdTT', 'jdUT1', 'per body: lonDeg, latDeg, lonSpeedDegPerDay'],
                bodies=list(at), rows=np.column_stack(columns).tolist())
    if separate_solar_geometry:
        # Geometric light rays, before deflection. Never discard the unobservable
        # samples from the full report; identify them separately from the limb.
        observer = earth.at(center)
        sun = observer.observe(eph[10])
        groups = {}
        for name, target in list(targets.items())[2:]:
            ray = observer.observe(eph[target])
            sep = ray.separation_from(sun).radians
            u = sun.distance().km * np.sin(sep) / 695700
            front = ray.distance().au < sun.distance().au * np.cos(sep)
            near = np.flatnonzero((sep < np.pi/2) & (u < 1.2))
            groups[name] = {int(i): ('foreground' if front[i] else 'occulted' if u[i]<1 else 'limb')
                            for i in near}
        data['solarGeometry'] = groups
    return data

if __name__ == '__main__':
    # Keep the regular fixtures fully apparent. For a secondary comparison with
    # engines omitting gravitational deflection, specify a separate output file.
    no_deflection = len(sys.argv) > 2 and os.environ.get('WITHOUT_DEFLECTION') == '1'
    target = Path(__file__).resolve().parents[1] / f'tests/fixtures/{model}.json'
    tt = samples(1 if model == 'de440s' else 2)
    if len(sys.argv) > 2:
        target = Path(sys.argv[2])
        tt = np.random.default_rng(441).uniform(2415020.5, 2488434.5 if model == 'de440s' else 2470807.5, 4000)
    # Even the annual comparison must not hit a TT sample used by the compression.
    assert np.all(np.remainder(tt-2451545,0.75) != 0)
    data = fixture(tt, len(sys.argv) > 2)
    target.write_text(json.dumps(data, separators=(',', ':')).replace('],[', '],\n[') + '\n')
