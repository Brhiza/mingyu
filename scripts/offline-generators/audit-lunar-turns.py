"""Compare *speed reversals*, not just positions, against geometric JPL states.
See ../de440s-oracle.py for dependencies. Use the directory containing both BSPs:
curl -fLO https://naif.jpl.nasa.gov/pub/naif/generic_kernels/spk/planets/de430.bsp
curl -fLO https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/de421.bsp
python3 scripts/offline-generators/audit-lunar-turns.py /path/to/kernels [--full] [--caelus-frame]
Default: independent Skyfield ecliptic. --caelus-frame separately quantifies
the JPL orbit under the same 63-term longitude nutation convention as Caelus.
Times are the engine UT inputs, aligned to the same TT on both sides. Reversals
are interpolated from opposite signs on each stated grid, not a completeness claim.
"""
from datetime import datetime, timedelta
from hashlib import sha256
from pathlib import Path
import json
import subprocess
import sys
import numpy as np
from skyfield.api import load, load_file
from skyfield.framelib import ecliptic_frame

base = Path(sys.argv[1])
root = Path(__file__).resolve().parents[2]
ts = load.timescale(builtin=True)
aligned = '--caelus-frame' in sys.argv
print('DE geometry, longitude nutation:', 'Caelus IAU1980 subset' if aligned else 'independent Skyfield')
if aligned:
    rows = json.loads((root/'node_modules/caelus/data/nutation_iau1980.json').read_text())
    arguments, amplitude = np.array(rows)[:,:5], np.array(rows)[:,5:7]

def longitude_nutation(time):
    # Recompute the shared frame from tabulated amplitudes independently of
    # the engine. Never read its positions, station times, or speed function.
    t = (time.tt - 2451545.0) / 36525.0
    coefficients = np.array([
        [297.85036,445267.11148,-0.0019142,1/189474],
        [357.52772,35999.05034,-0.0001603,-1/300000],
        [134.96298,477198.867398,0.0086972,1/5620],
        [93.27191,483202.017538,-0.0036825,1/327270],
        [125.04452,-1934.136261,0.0020708,1/450000],
    ])
    # Explicit reductions avoid BLAS exception flags left over from other kernels.
    phase_terms = np.einsum('ij,jk->ik',arguments,coefficients)
    powers = np.array([np.ones_like(t), t,t*t,t*t*t])
    phases = np.radians(np.einsum('ij,jk->ik',phase_terms,powers))
    if not np.all(np.isfinite(phases)):
        raise ArithmeticError('Nonfinite lunar nutation argument')
    weights = amplitude[:,0:1]+amplitude[:,1:2]*t
    return np.sum(np.sin(phases)*weights,axis=0)/36000000
ephem = {}
for kernel, digest in [
    ('de421', 'a20a7139da04cbc462454634918e9a9ca69127044e2cc9d4f9c16e238d2deedc'),
    ('de430', '6e1b277c5f07135a84950604b83e56b736be696a7f3560bcddb1d4aeb944fca1'),
]:
    path = base / (kernel+'.bsp')
    if sha256(path.read_bytes()).hexdigest() != digest:
        raise SystemExit(f'Expected the JPL {kernel} kernel.')
    spk = load_file(str(path))
    ephem[kernel] = spk[301] - spk[399]

runtime = """
import fs from 'node:fs';
import {jdTT,Engine} from 'caelus';
import {embeddedData} from 'caelus/data-embedded';
import {embeddedEphemeris} from './src/systems/astrology/ephemeris.ts';
const stock=new Engine(embeddedData), h=1/1440;
const data = JSON.parse(fs.readFileSync(0, 'utf8')).map(ut=>{
  const p=embeddedEphemeris.position('true_node',ut);
  const arc=stock.longitude('true_node',ut+h)-stock.longitude('true_node',ut-h);
  return [jdTT(ut,embeddedEphemeris.data),p.lon,p.speed*3600,((arc+540)%360-180)*3600/(2*h)];
});
console.log(JSON.stringify(data));
"""
def node(t, moon):
    lunar = moon.at(t)
    axes = ecliptic_frame.rotation_at(t)
    r = np.einsum('ijk,jk->ik',axes,lunar.position.km)
    v = np.einsum('ijk,jk->ik',axes,lunar.velocity.km_per_s)
    x,y,_ = np.cross(r.T,v.T).T
    angle = np.degrees(np.arctan2(x,-y))
    if aligned:
        angle += longitude_nutation(t) - np.degrees(t._nutation_angles_radians[0])
    return angle % 360

def arc(a,b):
    return ((a-b+180)%360-180)*3600

def oracle(jd,moon):
    t=ts.tt_jd(jd)
    def speed(h):
        return arc(node(t+h,moon),node(t-h,moon))/(2*h)
    return np.array([node(t,moon), speed(60/86400), speed(240/86400)])

def turns(speed,step):
    cross=np.where((speed[:-1]<0)!=(speed[1:]<0))[0]
    f=speed[cross]/(speed[cross]-speed[cross+1])
    return (cross+f)*step

for start,count,step in [('1899-12-31',2,300),('2010-04-06',1,30),('2059-08-16',1,30),
                         ('2100-12-31',2,300),('2024-01-01',90,900)]:
    epoch=datetime.fromisoformat(start)
    seconds=np.arange(0,count*86400+1,step)
    times=(epoch-datetime(1970,1,1)).days+2440587.5+seconds/86400
    result=subprocess.run(['node','--import','tsx','--input-type=module','-e',runtime],
        cwd=root,input=json.dumps(times.tolist()),stdout=subprocess.PIPE,text=True,check=True)
    tt,model,speed,stock=np.array(json.loads(result.stdout)).T
    print(start, count, 'days, step', step, 'seconds; longitude arcsec and speed arcsec/day')
    def report(label,values):
        roots=turns(values,step)
        labels=[(epoch+timedelta(seconds=round(t))).isoformat() for t in roots]
        print(label,'max',round(max(values),5),'turns',len(labels),*labels[:4])
        return roots
    report('stock',stock)
    current=report('current',speed)
    for kernel,moon in ephem.items():
        if kernel=='de421' and epoch.year>2052:
            continue
        lon,ref,check=np.hstack([oracle(t,moon) for t in np.array_split(tt,6)])
        roots=report(kernel,ref)
        delta=lambda a,b: round(float(max(abs(a-b))),5)
        print('  max errors: longitude',delta(arc(lon,model),0),'speed',delta(speed,ref),
              'reference step drift',delta(ref,check),'direction mismatches',sum((ref<0)!=(speed<0)),'/',len(ref))
        if len(roots)==len(current) and len(roots):
            print('  absolute turn difference (min) median, max',
                  np.round(np.percentile(abs(roots-current)/60,[50,100]),3))

# --full independently locates all detected DE430 reversals before reading
# the production index. No station data from either model seeds the other.
def full_comparison():
    def velocity(tt,step=1/128):
        chunks=[]
        for times in np.array_split(tt,1+len(tt)//1800):
            t=ts.tt_jd(times)
            def difference(d):
                return arc(node(t+d,ephem['de430']),node(t-d,ephem['de430']))
            chunks.append((8*difference(step)-difference(2*step))/(12*step))
        return np.concatenate(chunks)

    # Search TT with guard days. Add an estimated extremum even where the
    # 6-hour grid rates have equal signs. This is a resolution audit, not proof
    # that all possible shorter intervals have been found.
    grid=np.arange(2415019,2488436,0.25)
    v=velocity(grid)
    i=np.where(np.diff(v[:-1])*np.diff(v[1:])<=0)[0]+1
    def vertex(center,h,before,mid,after):
        x=(after-before)/(2*mid-after-before)*0.5
        return center+np.clip(x,-1,1)*h
    peak=vertex(grid[i],0.25,v[i-1],v[i],v[i+1])
    h=300/86400
    refined=vertex(peak,h,velocity(peak-h),velocity(peak),velocity(peak+h))
    all_tt=np.unique(np.concatenate([grid,peak,refined]))
    values=np.empty(len(all_tt))
    indices=np.searchsorted(all_tt,grid)
    values[indices]=v
    missing=np.ones(len(all_tt),bool)
    missing[indices]=False
    values[missing]=velocity(all_tt[missing])
    idx=np.where((values[:-1]<0)!=(values[1:]<0))[0]
    lo,hi=all_tt[idx],all_tt[idx+1]
    direct=values[idx+1]>0
    for _ in range(17):
        mid=(lo+hi)*0.5
        right=(velocity(mid)>0)==direct
        lo,hi=np.where(right,lo,mid),np.where(right,mid,hi)
    roots=(lo+hi)*0.5
    if np.max((hi-lo)*86400)>0.17:
        raise ArithmeticError('Incomplete root refinement')
    rate=velocity(roots,1/64)
    slope=(velocity(roots+h)-velocity(roots-h))/(2*h)
    print('max estimated root drift at twice the derivative step (seconds)', np.max(abs(rate/slope))*86400)
    if not np.all((slope>0)==direct):
        raise ArithmeticError('Unresolved direction')

    # Filter [1900-01-01,2101-01-01) in UT (index contains guard days).
    # Align each event to TT, preserving Caelus time semantics.
    index="""
import {westernStations} from './src/systems/astrolabe/station-index.ts';
import {jdTT} from 'caelus';
import {embeddedEphemeris} from './src/systems/astrology/ephemeris.ts';
const start=Date.UTC(1900,0,1), end=Date.UTC(2101,0,1);
const tt=ms=>jdTT(ms/86400000+2440587.5,embeddedEphemeris.data);
const rows=westernStations('true_node',start,end-1);
if(!rows)throw new Error('Station index does not match this engine');
console.log(JSON.stringify([tt(start),tt(end),rows.map(({at,direction})=>[tt(at),direction==='direct'])]));
"""
    result=subprocess.run(['node','--import','tsx','--input-type=module','-e',index],
        cwd=root,text=True,stdout=subprocess.PIPE,check=True)
    start,end,rows=json.loads(result.stdout)
    scope=(roots>=start)&(roots<end)
    roots,direct=roots[scope],direct[scope]
    at,orientation=np.array(rows).T
    # Pair only nearest same-direction roots within two days; no duplicate pairing.
    pairs={}
    def iso(tt):
        return (datetime(1970,1,1)+timedelta(days=tt-2440587.5)).isoformat()[:19]+' TT'
    for t,d in zip(roots,direct):
        candidates=np.where((orientation==d)&(abs(at-t)<2))[0]
        if not len(candidates):
            print('missing',iso(t),'direct' if d else 'retrograde')
            continue
        k=candidates[np.argmin(abs(at[candidates]-t))]
        if k in pairs:
            raise ArithmeticError('Ambiguous station pairing')
        pairs[k]=t
    for k in sorted(set(range(len(rows)))-pairs.keys()):
        print('extra',iso(at[k]),'direct' if orientation[k] else 'retrograde')
    minutes=np.array([abs(at[k]-t)*1440 for k,t in pairs.items()])
    print('DE430, model, matched, missed, extra',len(roots),len(at),len(pairs),len(roots)-len(pairs),len(at)-len(pairs))
    print('absolute minutes P50/90/95/99/99.9/max',np.percentile(minutes,[50,90,95,99,99.9,100]))
    print('worst reference time',iso(list(pairs.values())[np.argmax(minutes)]))

if '--full' in sys.argv:
    full_comparison()
