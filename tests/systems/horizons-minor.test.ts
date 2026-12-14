import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { jdTT } from 'caelus';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { engineWithAsteroids } from '../../src/systems/astrolabe/asteroid-engine';
import { embeddedEphemeris, solarDiskNotices } from '../../src/systems/astrology/ephemeris';
import { WESTERN_PLANET_NAMES_ZH } from '../../src/systems/astrology/constants';
import bundles from '../../src/systems/astrology/data/chiron-series.json';
import oracle from '../fixtures/jpl-minor.json';

// Golden positions come from independent SPK integration and Skyfield's geocentric
// apparent transform, not the Chebyshev packs. See scripts/offline-generators/audit-minor.py.
function ut(tt: number) {
  let u = tt;
  for (let i = 0; i < 3; i++) u += tt - jdTT(u,embeddedEphemeris.data);
  assert.ok(Math.abs(jdTT(u,embeddedEphemeris.data) - tt) < 1e-9);
  return u;
}

test('小天体和地月质心的每一道拼接缝都在整数层同时保持位置和导数', async () => {
  const {version,...content}=bundles;
  assert.equal(createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0,16),version);
  const engine=await engineWithAsteroids();
  const sets = {...content,...engine.data.chebPacks};
  assert.equal(Object.keys(sets).length,6);
  for(const [id,pack] of Object.entries(sets)) {
    assert.ok(pack.jd0 < 2415018 && pack.jd0+pack.seg_days*pack.segments.length>2488440,id);
    assert.equal((pack as {frame?:string}).frame,'ssb-vondrak-j2000-tt');
    let prior: bigint[] | undefined;
    for (const segment of pack.segments) {
      const endpoint=(x:bigint) => segment.flatMap(coeff=>{
        let position=0n, derivative=0n;
        for(let i=0;i<coeff.length;i++){
          assert.ok(Number.isSafeInteger(coeff[i]));
          const v=BigInt(coeff[i])*(i%2?x:1n);
          position+=v;
          derivative+=v*x*BigInt(i*i);
        }
        return [position,derivative];
      });
      if(prior) assert.deepEqual(endpoint(-1n),prior,id);
      prior=endpoint(1n);
    }
  }
});

for (const [id,{samples,nearSun,stations}] of Object.entries(oracle.rows)) {
  test(id+' · 1900–2100 十年点、掠日和最慢四次转向与 JPL + Skyfield 对照', async()=>{
    const engine=await engineWithAsteroids();
    assert.equal(samples.length,21);
    assert.equal(stations.length,4);
    for(const [tt,lon,lat,rate,u,front] of [...samples,...nearSun]) {
      const jd=ut(tt), p=engine.position(id,jd);
      assert.equal(front,0);
      assert.equal(solarDiskNotices(jd,[id],engine).length,u<1?1:0);
      if (u<1) continue;
      const diff = (p.lon-lon+540)%360-180;
      assert.ok(Math.abs(diff)*3600<.05);
      assert.ok(Math.abs(p.lat!-lat)*3600<.03);
      assert.ok(Math.abs(p.speed-rate)*3600<.003);
    }
    for(const tt of stations) {
      const jd=ut(tt);
      const radius=(id==='chiron'?36:7)/86400;
      const speed=(t:number)=>engine.position(id,t).speed;
      const delta=(hours:number)=>(engine.longitude(id,jd+hours/24)-engine.longitude(id,jd)+540)%360-180;
      assert.ok(speed(jd-radius)*speed(jd+radius)<0);
      assert.equal(Math.sign(speed(jd+radius)),Math.sign(delta(4)));
      assert.equal(Math.sign(speed(jd-radius)),Math.sign(-delta(-4)));
    }
  });

  test(id+' · 日面后的延拓在选用小行星、完整结果和压缩复问均标示',async()=>{
    const tt=nearSun.find(([, , , , r])=>r<1)![0];
    const d=new Date((ut(tt)-2440587.5)*86400000);
    const birth={year:d.getUTCFullYear(),month:d.getUTCMonth()+1,day:d.getUTCDate(),
      hour:d.getUTCHours(),minute:d.getUTCMinutes(),second:d.getUTCSeconds(),timezone:0,latitude:12,longitude:0};
    const question='本命位置与取法？';
    const chart=await calculate('astrolabe',{birth,question,options:{includeAsteroids:true}});
    const plain=await calculate('astrolabe',{birth,question});
    const line=WESTERN_PLANET_NAMES_ZH[id]+'地心投影在日面内，位于太阳背后。';
    const engine=await engineWithAsteroids();
    const point=chart.data.points.find(p=>p.id===id)!;
    assert.ok(Math.abs(engine.longitude(id,chart.data.basis.julianDay)-point.longitude)<1e-10);
    assert.ok(chart.data.basis.solarProjection?.some(s=>s.startsWith(line)));
    assert.equal(plain.prompt.text.includes(line),id==='chiron');
    assert.ok(chart.prompt.text.includes(line));
    for(const payload of [{result:JSON.parse(JSON.stringify(chart))},{repromptToken:await packRepromptToken(chart)}]) {
      const again=await reprompt({method:'astrolabe',...payload,question,prompt:{schools:['traditional','modern']}});
      assert.ok(again.prompt.text.includes(line));
    }
  });
}
