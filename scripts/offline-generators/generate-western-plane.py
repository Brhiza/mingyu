"""Rebuild the continuous normal-angle residual, no station inputs.
Run AFTER generate-western-moon.py and BEFORE generate-western-stations.mjs.
python3 scripts/offline-generators/generate-western-plane.py /path/to/de440s.bsp [--check]
Dependencies and kernel URL in ../de440s-oracle.py.
"""
from base64 import b64encode
from hashlib import sha256
from pathlib import Path
import json
import subprocess
import sys
import numpy as np
from skyfield.api import load, load_file
from skyfield.framelib import ecliptic_frame

root=Path(__file__).resolve().parents[2]
source=Path(sys.argv[1])
if sha256(source.read_bytes()).hexdigest()!='c1c7feeab882263fc493a9d5a5b2ddd71b54826cdf65d8d17a76126b260a49f2':
    raise SystemExit('Expected JPL DE440s short kernel.')
ts=load.timescale(builtin=True)
eph=load_file(str(source))
moon=eph[301]-eph[399]
start,spacing,scale,page=2414950,1,100000,240
tt=np.arange(start,2488510,spacing)
def target(jd):
    t=ts.tt_jd(jd)
    lunar=moon.at(t)
    # Rotate the inertial normal, not the time derivative of a rotating vector.
    normal=np.cross(lunar.position.km.T,lunar.velocity.km_per_s.T).T
    h=np.einsum('ijk,jk->ik',ecliptic_frame.rotation_at(t),normal)
    # Both longitudes are geometric and mean-of-date. The engine will add its
    # own nutation once, or subtract the selected sidereal precession.
    return np.arctan2(h[0],-h[1])-t._nutation_angles_radians[0]

model="""
import fs from 'node:fs';
import {lunarStateAt} from './src/systems/astrology/lunar-state.ts';
console.log(JSON.stringify(JSON.parse(fs.readFileSync(0,'utf8')).map(t=>{
  const {xyz:[x,y,z],velocity:[vx,vy,vz]}=lunarStateAt(t);
  return Math.atan2(y*vz-z*vy,x*vz-z*vx);
})));
"""
result=subprocess.run(['node','--import','tsx','--input-type=module','-e',model],cwd=root,
    input=json.dumps(tt.tolist()),text=True,stdout=subprocess.PIPE,check=True)
residual=np.hstack([target(t) for t in np.array_split(tt,64)])-np.array(json.loads(result.stdout))
ticks=np.rint(((residual+np.pi)%(2*np.pi)-np.pi)*(648000/np.pi)*scale)
if not np.all(np.isfinite(ticks)) or max(abs(ticks))>524287:
    raise ArithmeticError('Invalid residual; check base lunar series and kernel.')
def fnv(text):
    h=2166136261
    for byte in text.encode('ascii'):
        h=((h^byte)*16777619)&0xffffffff
    return h
def pack(section):
    # Two signed 20-bit integers occupy five octets. No event-specific coding.
    a,b=(section.astype(np.int64)&0xfffff).reshape(-1,2).T
    words=a+(b<<20)
    return b64encode((words[:,None] >> np.arange(0,40,8)).astype('u1').tobytes()).decode('ascii')
pages=[pack(ticks[i:i+page]) for i in range(0,len(tt),page)]

# Derivatives from a symmetric finite-impulse-response filter. Match the
# derivative of sin(wx), cos(wx) uniformly to 89% of Nyquist, leaving the
# remaining transition band for smooth roll-off. This calculation depends
# only on a uniform frequency grid, never on sampled dates or station times.
radius=32
omega=np.linspace(1e-6,0.89*np.pi,8*radius)
angle=omega[:,None]*np.arange(1,radius+1)[None,:]
sine=2*np.sin(angle)
cosine=2*(np.cos(angle)-1)
def weights(matrix,signal):
    return np.linalg.lstsq(matrix,signal,rcond=None)[0].round(13).tolist()
filters=[weights(sine,omega),weights(cosine,-omega**2/2),weights(sine,-omega**3/6)]
body=dict(start=start,spacing=spacing,scale=scale,count=len(tt),page=page,hashes=list(map(fnv,pages)))
# Serialize the filters separately: decimal exponents differ between JS and Python.
body['filters']=[[round(v*10**13) for v in row] for row in filters]
version=sha256((json.dumps(body,separators=(',',':'))+''.join(pages)).encode('ascii')).hexdigest()[:16]
out=root/'src/systems/astrology/lunar-plane.json'
data=json.dumps(dict(version=version,**body,pages=pages),separators=(',',':')).replace('","','",\n"')+'\n'
if '--check' in sys.argv:
    if out.read_text()!=data:
        raise SystemExit('Unexpected normal-angle series; check base model and kernel.')
else:
    out.write_text(data)
