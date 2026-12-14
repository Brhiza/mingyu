// Compare the apparent-minus-unbent vector, eliminating spacecraft/barycentric
// model errors. Skyfield has no opaque disc, so report covered rays separately.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Engine, jdTT } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { embeddedEphemeris as corrected } from '../../src/systems/astrology/ephemeris.ts';

const raw = new Engine(embeddedData);
const arc = x => ((x + 540) % 360 - 180) * 3600;
const summarize = v => [Math.sqrt(v.reduce((a,b)=>a+b*b,0)/v.length), v.reduce((a,b)=>Math.max(a,Math.abs(b)),0)].map(x=>x.toPrecision(4)).join('/');
for (const path of process.argv.slice(2)) {
  const {model,rows} = JSON.parse(readFileSync(path,'utf8'));
  const groups = {};
  for (const [body,times] of Object.entries(rows)) {
    let maxAcceleration=0, reversals=0, worstTT;
    for (const [tt,impact,front,lon0,lat0,lon,lat,v0,w0,v,w] of times) {
      let jd = tt;
      for (let i=0;i<3;i++) jd+=tt-jdTT(jd,corrected.data);
      const a = corrected.position(body,jd);
      const [rawLon,rawLat]=raw.ecliptic(body,tt).map(t=>t*180/Math.PI);
      const before = raw.ecliptic(body,tt-120/86400), after = raw.ecliptic(body,tt+120/86400);
      const rawRate=arc((after[0]-before[0])*180/Math.PI)/10;
      const accel = Math.abs(arc(corrected.longitude(body,jd+1/1440)+corrected.longitude(body,jd-1/1440)-2*a.lon))/3600*1440**2;
      if (accel>maxAcceleration) {maxAcceleration=accel;worstTT=tt}
      if (a.speed*rawRate<0) reversals++;
      const key = front ? (impact<1?'transit':'foreground') :
        impact<1 ? 'occulted' : impact<1.2 ? 'limb' : 'outside';
      const g = groups[key] ??= {lon:[],lat:[],rate:[],lo0:[],la0:[],ra0:[],dlo:[],dla:[],dv:[]};
      g.lon.push(arc(a.lon-lon)); g.lat.push(arc(a.lat-lat)); g.rate.push((a.speed-v)*3600);
      g.lo0.push(arc(rawLon-lon)); g.la0.push(arc(rawLat-lat)); g.ra0.push((rawRate-v)*3600);
      g.dlo.push(arc(a.lon-rawLon-lon+lon0)); g.dla.push(arc(a.lat-rawLat-lat+lat0)); g.dv.push((a.speed-rawRate-v+v0)*3600);
    }
    console.log(model,body,times.length,'max acceleration',maxAcceleration.toFixed(6),worstTT,'sign flips',reversals);
  }
  for (const [key,g] of Object.entries(groups)) {
    console.log(model,key,g.lon.length,Object.entries(g).map(([k,v])=>k+'='+summarize(v)).join(' '));
    assert.ok(g.rate.every(Number.isFinite));
  }
}
