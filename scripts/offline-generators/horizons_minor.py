"""Offline generation only. See src/systems/astrology/data/README.md."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import subprocess

import numpy as np
from numpy.polynomial.chebyshev import chebval, chebder
from skyfield.timelib import tdb_minus_tt
import spiceypy as spice

BODIES = {'ceres': 1, 'pallas': 2, 'juno': 3, 'vesta': 4, 'chiron': 2060}
ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / 'src/systems/astrology/data'
START = 2414660.5
# Cover 74000 days in every pack. Keep step, degree and coefficient units per
# target so that the distant Centaur doesn't need main-belt sampling density.
MINOR = (400, 30, 10**13)
EMB = (200, 25, 10**12)
CHIRON = (1000, 36, 10**13)
DE440S = 'c1c7feeab882263fc493a9d5a5b2ddd71b54826cdf65d8d17a76126b260a49f2'
AU = 149597870.7
URL = 'https://ssd.jpl.nasa.gov/api/horizons.api'


def kernel(cache, name, fetch=False):
    # Horizons is a serial service. Keep the original responses locally for repeat runs.
    file = cache / (name + '.json')
    if not file.exists() and fetch:
        cache.mkdir(parents=True, exist_ok=True)
        params = dict(COMMAND=str(BODIES[name]) + ';', EPHEM_TYPE='SPK',
                      START_TIME='1899-01-01', STOP_TIME='2102-01-01')
        raw = subprocess.check_output(['curl', '--fail', '--max-time', '150', '-sSG',
            '-A', 'Mingyu (offline astrometry; contact: https://github.com/Brhiza/mingyu/issues)',
            URL, '--data-urlencode', 'format=json',
            *[v for k, value in params.items() for v in ('--data-urlencode', f"{k}='{value}'")]])
        if 'spk' not in json.loads(raw):
            raise ValueError(f'Horizons did not produce a kernel for {name}')
        file.write_bytes(raw)
    reply = json.loads(file.read_bytes())
    code = 20000000 + BODIES[name]
    if (int(reply['spk_file_id']) != code or
            reply['signature'] != {'version':'1.2', 'source':'NASA/JPL Horizons API'}):
        raise ValueError('Unexpected Horizons response, verify API version / identifier')
    path = file.with_suffix('.bsp')
    path.write_bytes(base64.b64decode(reply['spk']))
    coverage = spice.spkcov(str(path), code)
    if (spice.wncard(coverage) != 1 or
            not spice.wnincd((START-2451545)*86400-1, (START+74000-2451545)*86400+1, coverage)):
        raise ValueError('SPK coverage mismatch')
    print(name, reply['result'].splitlines()[2])
    spice.furnsh(str(path))
    return code


def states(code, jd_tt):
    # TDB is the argument of the JPL kernel. Our series and derivative use TT throughout.
    tdb = (jd_tt - 2451545) * 86400 + tdb_minus_tt(jd_tt)
    derivative = 1 + (tdb_minus_tt(jd_tt, .001) - tdb_minus_tt(jd_tt, -.001)) / 172.8
    data = np.array([spice.spkgeo(code, t, 'ECLIPJ2000', 0)[0]
                     for t in tdb.ravel()]).reshape((*jd_tt.shape, 6)) / AU
    data[...,3:] *= derivative[...,None] * 86400
    # ECLIPJ2000 uses 84381.448 arcsec. Caelus precessEcliptic at J2000
    # takes Vondrak 2011's 84381.406 arcsec. Rotate velocity and position once.
    eps = np.deg2rad((84381.448 - 84381.406) / 3600)
    for j in (1, 4):
        y,z = data[...,j].copy(),data[...,j+1].copy()
        data[...,j] = y*np.cos(eps) - z*np.sin(eps)
        data[...,j+1] = y*np.sin(eps) + z*np.cos(eps)
    return data


def pack(code, params):
    DAYS, ORDER, SCALE = params
    COUNT = 74000 // DAYS
    k = np.arange(ORDER + 1)
    nodes = np.cos(np.pi * k / ORDER)
    tt = START + DAYS*(np.arange(COUNT)[:,None] + (1 + nodes) * .5)
    p = states(code, tt)
    transform = np.cos(np.pi * np.outer(k, k) / ORDER) * (2 / ORDER)
    transform[[0,-1],:] *= .5
    transform[:,[0,-1]] *= .5
    c = np.rint(np.einsum('ik,skj->ijs', transform, p[:,:,:3]) * SCALE).astype(np.int64)

    # T_k(±1)=(±1)^k, T'_k(±1)=(±1)^(k+1) k². Constrain both ends after
    # quantisation, solving for the lowest four coefficients. 16 makes the
    # even/odd divisions by 4 and 8 exact at every shared knot.
    def boundary(index):
        v = p[:,index].T.copy()
        v[3:] *= DAYS / 2
        return np.rint(v * (SCALE/16)).astype(np.int64) * 16

    left, right = boundary(-1), boundary(0)
    even, odd = (right + left)//2, (right - left)//2
    c[2] = (odd[3:] - np.einsum('i,ijs->js', k[4::2]**2, c[4::2])) // 4
    c[0] = even[:3] - c[2::2].sum(axis=0)
    c[3] = (even[3:] - odd[:3] - np.einsum('i,ijs->js', k[5::2]**2 - 1, c[5::2])) // 8
    c[1] = odd[:3] - c[3::2].sum(axis=0)
    for x, expected in [(-1,left), (1,right)]:
        np.testing.assert_array_equal(np.einsum("i,ijs->js",x**k,c), expected[:3])
        np.testing.assert_array_equal(np.einsum("i,ijs->js",x**(k+1)*k*k,c), expected[3:])
    if np.abs(c).max() >= 2**53:
        raise ValueError('Coefficients exceed safe integer range')
    return dict(frame='ssb-vondrak-j2000-tt', jd0=START, seg_days=DAYS, scale=1/SCALE, segments=c.transpose(2,1,0).tolist())


def validate(data, code):
    DAYS = data["seg_days"]
    # Independent epochs; held out from fitting, still the same underlying orbit solution.
    c = np.asarray(data['segments']) * data['scale']
    t = np.arange(START + .173, START + 74000, .5)
    u = (t - START) / DAYS
    i = u.astype(int)
    x = (u - i) * 2 - 1
    reference = states(code,t) * AU
    for coeff, vector, bound, units in [(c,reference[:,:3],1 if code == 3 else .25,'km'),
            (chebder(c, axis=2) * (2/DAYS),reference[:,3:],.05 if code == 3 else .01,'km/day')]:
        estimate = chebval(x, coeff[i].transpose(2,1,0), tensor=False).T * AU
        errors = np.linalg.norm(estimate - vector, axis=1)
        print(units, len(t), 'p50 p95 max', np.percentile(errors, [50,95,100]))
        if not np.isfinite(errors).all() or errors.max() > bound:
            raise ValueError('Review fit quality before updating assets')


def generate():
    cli = argparse.ArgumentParser()
    cli.add_argument('cache', type=Path)
    cli.add_argument('de440s', type=Path)
    cli.add_argument('--fetch', action='store_true')
    cli.add_argument('--write', action='store_true')
    args = cli.parse_args()
    if hashlib.sha256(args.de440s.read_bytes()).hexdigest() != DE440S:
        raise ValueError('Expected DE440s')
    spice.furnsh(str(args.de440s))
    emb = pack(3, EMB)
    validate(emb, 3)
    outputs = {}
    for name in BODIES:
        code = kernel(args.cache,name,args.fetch)
        data = pack(code, CHIRON if name == "chiron" else MINOR)
        validate(data,code)
        spice.unload(str(args.cache/(name+'.bsp')))
        if name == 'chiron':
            data = dict(chiron=data, emb=emb)
        payload = json.dumps(data,separators=(',',':'))
        if name == 'chiron':
            version = hashlib.sha256(payload.encode()).hexdigest()[:16]
            outputs['chiron-series.json'] = '{"version":"' + version + '",' + payload[1:]
        else:
            outputs[name+'_cheb.js'] = ('// JPL Horizons · scripts/offline-generators/horizons_minor.py\n'
                                         'export default ' + payload + ';\n')
    for name, payload in outputs.items():
        if args.write:
            (OUTPUT/name).write_text(payload)
        elif (OUTPUT/name).read_text() != payload:
            raise ValueError('Different coefficients for ' + name)
    subprocess.run(['node', str(ROOT/'scripts/asteroid-version.mjs'), *(['--write'] if args.write else [])], check=True)


if __name__ == '__main__':
    generate()
