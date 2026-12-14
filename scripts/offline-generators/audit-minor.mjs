// Compare at equal TT. Do not interpret occulted rays as observed celestial positions.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { jdTT } from 'caelus';
import { engineWithAsteroids } from '../../src/systems/astrolabe/asteroid-engine.ts';
import { solarDiskNotices } from '../../src/systems/astrology/ephemeris.ts';

const engine = await engineWithAsteroids();
const {rows} = JSON.parse(readFileSync(process.argv[2],'utf8'));
const arc = x => ((x + 540) % 360 - 180) * 3600;
function ut(tt) {
  let jd = tt;
  for(let i=0;i<3;i++) jd += tt - jdTT(jd,engine.data);
  assert.ok(Math.abs(jdTT(jd,engine.data)-tt)<1e-9);
  return jd;
}
function stats(a) {
  const ordered = a.map(Math.abs).sort((p,q)=>p-q);
  assert.ok(ordered.length && ordered.every(Number.isFinite));
  return [.5,.95,1].map(p=>ordered[Math.floor((ordered.length-1)*p)].toPrecision(5)).join('/');
}
for(const [id, {samples,nearSun,stations}] of Object.entries(rows)) {
  for (const [name,times] of Object.entries({samples,nearSun})) {
    const dx=[],dy=[],dv=[];
    let behind=0, foreground=0;
    for(const [tt,lon,lat,rate,u,front] of times) {
      const jd=ut(tt);
      const p=engine.position(id,jd);
      if (u < 1) {
        if (front) foreground++;
        else behind++;
        if (u < .999) assert.ok(solarDiskNotices(jd,[id],engine).length);
        continue;
      }
      dx.push(arc(p.lon-lon)); dy.push(arc(p.lat-lat)); dv.push((p.speed-rate)*3600);
    }
    console.log(id,name,dx.length,'lon/lat arcsec p50/p95/max',stats(dx),stats(dy),'arcsec/d',stats(dv),'disk back/front',behind,foreground);
  }
  const offsets=[];
  if (process.argv.includes('--full')) {
    // Check the reverse direction too. Count every sign change of the one-day
    // displacement independently of the reference bracket list.
    const centers = [];
    let previous, direction;
    for (let tt=2415020.5; tt<=2488434.5; tt++) {
      const p=engine.longitude(id,ut(tt));
      if (previous !== undefined) {
        const next=Math.sign(arc(p-previous));
        if (next && direction && next!==direction) centers.push(tt-1);
        if (next) direction=next;
      }
      previous=p;
    }
    assert.equal(centers.length,stations.length,id+' unmatched diurnal reversals');
    assert.ok(centers.every((center,i)=>Math.abs(center-stations[i])<1));
  }
  for (const tt of stations) {
    const at=ut(tt);
    const speed=jd=>engine.position(id,jd).speed;
    let a=at-.1,b=at+.1;
    const sign=Math.sign(speed(a));
    assert.ok(sign*speed(b)<0);
    for(let i=0;i<26;i++) {
      const m=(a+b)/2;
      if (sign*speed(m)>0) a=m; else b=m;
    }
    offsets.push((jdTT((a+b)/2,engine.data)-tt)*86400);
  }
  console.log(id,'paired turns',stations.length,'offset seconds p50/p95/max',stats(offsets));
}
