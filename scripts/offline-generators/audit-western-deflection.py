"""Independent geocentric Skyfield comparison. Use the vetted local kernels
from scripts/de440s-oracle.py. Global sample times in TT, not civil UTC.

PYTHONPATH=... python3 scripts/offline-generators/audit-western-deflection.py /path/to/de440s.bsp /tmp/solar.json
node --import tsx scripts/offline-generators/audit-western-deflection.mjs /tmp/solar.json
"""
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from skyfield.api import load, load_file
from skyfield.framelib import ecliptic_frame

kernel, path = map(Path, sys.argv[1:3])
sha = hashlib.sha256(kernel.read_bytes()).hexdigest()
end = {
    'c1c7feeab882263fc493a9d5a5b2ddd71b54826cdf65d8d17a76126b260a49f2': 2488434.5,
    'a20a7139da04cbc462454634918e9a9ca69127044e2cc9d4f9c16e238d2deedc': 2470807.5,
}[sha]
eph = load_file(str(kernel))
earth = eph[399]
ts = load.timescale(builtin=True)
bodies = dict(mercury=199, venus=299, mars=4, jupiter=5, saturn=6, uranus=7, neptune=8, pluto=9)
def sight(body, tt):
    at = earth.at(ts.tt_jd(tt))
    ray, sun = at.observe(body), at.observe(eph[10])
    sep = ray.separation_from(sun)
    foreground = ray.distance().au < sun.distance().au * np.cos(sep.radians)
    return ray, sep.degrees, sun.distance().km * np.sin(sep.radians) / 695700, foreground

def coords(body, tt):
    ray = earth.at(ts.tt_jd(tt)).observe(body)
    a = []
    for lens in ((), (10,)):
        lat, lon, _ = ray.apparent(deflectors=lens).frame_latlon(ecliptic_frame)
        a += [lon.degrees, lat.degrees]
    return np.array(a)

days = np.arange(2415021.5, end - 1, 1)
rows = {}
for name, code in bodies.items():
    target = eph[code]
    # Refine all days within 3 degrees hourly: Mercury has the largest daily relative displacement.
    _, sep, _, _ = sight(target, days + .5)
    times = (days[sep < 3, None] + np.arange(24) / 24).ravel()
    _, d, u, front = sight(target, times)
    take = d < 2
    if not take.any():
        take = d < 3
    times, u, front = times[take], u[take], front[take]
    step = 120 / 86400
    now = coords(target, times)
    rates = ((coords(target, times + step) - coords(target, times - step) + 180) % 360 - 180) / (2 * step)
    records = np.column_stack((times, u, front.astype(int), now.T, rates.T))
    if '--fixture' in sys.argv:
        # Fixed choices by geometry alone. Keep the full unrounded apparent and
        # aberration-only pairs, so the correction can be tested independently.
        take = [np.argmin(np.where(front, np.inf, np.abs(u - target))) for target in (0., 1.04, 4.)]
        if front.any():
            take.append(np.argmin(np.where(front, u, np.inf)))
        records = records[take]
    rows[name] = records.tolist()
    print(name, len(times), 'background disk', np.count_nonzero((u < 1) & ~front),
          'transit', np.count_nonzero((u < 1) & front), flush=True)
path.write_text(json.dumps(dict(model=kernel.stem, sha=sha, rows=rows), separators=(',', ':')))
