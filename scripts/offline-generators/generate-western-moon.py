"""Regenerate the compact global lunar series from JPL DE440s, no private inputs.
See ../de440s-oracle.py for the kernel URL and offline dependencies.
Run: python3 scripts/offline-generators/generate-western-moon.py /path/to/de440s.bsp
"""
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import numpy as np
from skyfield.api import load_file, load
from skyfield.framelib import ecliptic_frame

root = Path(__file__).resolve().parents[2]
source = Path(sys.argv[1])
if sha256(source.read_bytes()).hexdigest() != 'c1c7feeab882263fc493a9d5a5b2ddd71b54826cdf65d8d17a76126b260a49f2':
    raise SystemExit('Expected JPL DE440s short kernel.')
ts = load.timescale(builtin=True)
eph = load_file(str(source))
moon = eph[301] - eph[399]

# 1865–2134 TT. The 1900–2100 production range is well inside the window.
half, spacing = 65536, 0.75
x = np.arange(-half, half) * spacing
tt = x + 2451545
def coordinates(jd):
    time = ts.tt_jd(jd)
    vec = moon.at(time).frame_xyz(ecliptic_frame).km
    lon = np.arctan2(vec[1], vec[0]) - time._nutation_angles_radians[0]
    lat = np.arctan2(vec[2], np.hypot(*vec[:2]))
    return np.array([lon, lat, np.linalg.norm(vec, axis=0)])

# Subtract Caelus' geometric, mean-of-date Meeus 47 series at the same TT.
stock = """
import fs from 'node:fs';
import {moonGeometric} from 'caelus';
import {embeddedData} from 'caelus/data-embedded';
const times = JSON.parse(fs.readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify(times.map(t=>moonGeometric(embeddedData,t))));
"""
values = subprocess.run(['node', '--input-type=module', '-e', stock], cwd=root,
    input=json.dumps(tt.tolist()), text=True, stdout=subprocess.PIPE, check=True)
res = np.hstack([coordinates(t) for t in np.array_split(tt,64)]) - np.array(json.loads(values.stdout)).T
res[0] = (res[0] + np.pi) % (2*np.pi) - np.pi
# Normalize the radial coordinate by the mean km corresponding to one arcsecond.
res *= np.array([648000/np.pi,648000/np.pi,1/1.865])[:,None]

# Fourier decomposition using Hann taper and sub-bin amplitude interpolation.
# Use velocity and acceleration power at the scale of a lunar revolution.
# The node depends strongly on latitude (low inclination), and not on radius.
# These compression weights apply uniformly over the whole training interval.
w = 1 - np.cos(np.arange(len(x)) * np.pi / half)
velocity_power = 0.5 * (27 * np.fft.rfftfreq(len(x), spacing))**2
weight = 1 + velocity_power + velocity_power**2
rows = []
for _ in range(512):
    fft = np.fft.rfft(w * res, axis=1) / half
    fft[:,0] /= 2
    power = (abs(fft)**2 * np.array([1,8,0.5])[:,None]).sum(axis=0) * weight
    k = np.argmax(power)
    if k:
        low, mid, high = np.sqrt(power[k-1:k+2])
        k += 2 * (high-low) / (low+high+2*mid)
    frequency = k * np.pi / (half * spacing)
    carrier = np.exp(1j * frequency * x)
    coef = (res * (w * carrier.conjugate())).mean(axis=1) * (2 if k else 1)
    res -= np.outer(coef,carrier).real
    scale = np.array([np.pi/648000,np.pi/648000,1.865])
    # microradians / km units in the file, derivative evaluated in the runtime.
    rows.append([round(float(frequency),14)] + [
        round(float(value),7) for group in [coef.real, -coef.imag]
        for value in group * scale * [1e6,1e6,1]])
out = root / 'src/systems/astrology/lunar-harmonics.json'
encoded = json.dumps(rows,separators=(',',':')).replace('],[','],\n[')+'\n'
if '--check' in sys.argv:
    if out.read_text() != encoded:
        raise SystemExit('Unexpected harmonic coefficients. Verify kernel and toolchain.')
else:
    out.write_text(encoded)
