import { Engine, jdTT } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';

type KernelData = {model:string; bodies:string[]; rows:number[][]; solarGeometry?:Record<string,Record<number,string>>};
const stock = new Engine(embeddedData);
const radians = Math.PI / 180;
const longitudeError = (degrees:number) => Math.atan2(Math.sin(degrees*radians), Math.cos(degrees*radians)) / radians * 3600;
const lunar = new Set(['moon', 'true_node', 'true_lilith']);

function summarize(values:number[], rows:number[][]) {
  const absolute = values.map(Math.abs);
  const max = Math.max(...absolute);
  const at = absolute.indexOf(max);
  const rms = Math.sqrt(values.reduce((s,v)=>s+v*v,0) / values.length);
  return { rms, max, worstTT: rows[at][0] };
}

export function compareKernel({model, bodies, rows, solarGeometry}:KernelData) {
  const stats: Record<string, ReturnType<typeof summarize>[]> = {};
  const byRay: Record<string,{count:number;maxLongitude:number;maxSpeed:number}> = {};
  const moments = rows.map(([tt, ut])=>{
    let jd = ut;
    // This is only the inverse adapter needed by position(UT), never the reference time.
    for(let i=0;i<3;i++) jd += tt - jdTT(jd,embeddedEphemeris.data);
    if (Math.abs(jdTT(jd,embeddedEphemeris.data)-tt)>1e-9) throw new Error('TT inversion failed');
    return {tt, ut, jd};
  });
  for(const [i,name] of bodies.entries()) {
    const residuals = rows.map((row,k)=>{
      const [lon,lat,speed] = row.slice(2+i*3,5+i*3);
      const {tt,ut,jd}=moments[k];
      const position = embeddedEphemeris.position(name,jd);
      const aligned = longitudeError(position.lon-lon);
      if(solarGeometry?.[name]) {
        const key = solarGeometry[name][k] ?? 'outside';
        const group = byRay[key] ??= {count:0,maxLongitude:0,maxSpeed:0};
        group.count++;
        group.maxLongitude=Math.max(group.maxLongitude,Math.abs(aligned));
        group.maxSpeed=Math.max(group.maxSpeed,Math.abs((position.speed-speed)*3600));
      }
      const raw = lunar.has(name) ? longitudeError(stock.ecliptic(name,tt)[0]/radians-lon) : aligned;
      return [aligned,(position.lat-lat)*3600,(position.speed-speed)*3600, longitudeError(embeddedEphemeris.longitude(name,ut)-lon),raw];
    });
    stats[name] = residuals[0].map((_,k)=>summarize(residuals.map(row=>row[k]),rows));
  }
  return {model,n: rows.length,stats,byRay,
    stockDeltaT: summarize(moments.map(({tt,ut})=>(jdTT(ut)-tt)*86400),rows),
    deltaT: summarize(moments.map(({tt,ut})=>(jdTT(ut,embeddedEphemeris.data)-tt)*86400),rows)};
}
