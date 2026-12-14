import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { AYANAMSA_J2000, DEG, J2000, precessEcliptic, type Zodiac } from 'caelus';
import de421 from '../fixtures/de421.json';
import de440s from '../fixtures/de440s.json';
import { compareKernel } from '../fixtures/jpl-ephemeris';
import { embeddedEphemeris as engine } from '../../src/systems/astrology/ephemeris';
import { lunarStateAt } from '../../src/systems/astrology/lunar-state';
import { lunarPlaneCorrection } from '../../src/systems/astrology/lunar-plane';
import plane from '../../src/systems/astrology/lunar-plane.json';

// These are bounds on the pinned *samples* only, never a uniform physical error guarantee.
// The angular-speed reference includes gravitational bending even at solar conjunction,
// where the two models differ. The JPL kernels do not tabulate our osculating points:
// the fixture reconstructs them independently from the geocentric position and velocity.
const limits: Record<string, number[]> = {
  //                   TT longitude rms & max, latitude max, speed max, UT1-input longitude max
  sun:                 [0.20,0.5,0.2,0.03,0.5],
  moon:                [0.22,0.75,0.35,0.18,7],
  mercury:             [0.20,0.5,0.3,0.13,0.7],
  venus:               [0.27,0.8,0.3,0.07,0.8],
  mars:                [0.26,1.0,0.5,0.05,1.0],
  jupiter:             [0.37,0.8,1.1,1.6,0.8],
  saturn:              [0.32,0.7,1.6,4.2,0.7],
  uranus:              [0.82,2.5,0.9,2.3,2.5],
  neptune:             [1.45,2.7,0.3,0.11,2.7],
  pluto:               [1.25,3.3,0.31,0.05,3.3],
  true_node:           [0.008,0.019,0,0.002,0.09],
  true_lilith:         [5.3,23,1.4,13,23],
};
for (const fixture of [de440s,de421]) {
  test('JPL 真黄道视位置与同帧月球轨道要素逐年留出 · ' + fixture.model, () => {
    assert.equal(fixture.deflection, true);
    assert.deepEqual(fixture.bodies, Object.keys(limits));
    assert.equal(fixture.rows.length,fixture.model==='de440s'?201:153);
    for (const [i,[tt]] of fixture.rows.entries()) {
      assert.equal(new Date((tt-2440587.5)*86400000).getUTCFullYear(),1900+i);
      assert.notEqual((tt-J2000)%0.75,0);
    }
    const {stats,deltaT,stockDeltaT}=compareKernel(fixture);
    // Skyfield's built-in extrapolation is not an observed future ΔT.
    // Retain the original forecast comparison and check the new clock against
    // IERS/USNO anchors separately, without relaxing any same-TT angular limits.
    assert.ok(stockDeltaT.max < (fixture.model==='de440s'?12:1.6));
    if (fixture.model==='de440s') assert.ok(deltaT.max < stockDeltaT.max);
    for (const [body,[lon,lat,speed,ut,stock]] of Object.entries(stats)) {
      const errors=[lon.rms,lon.max,lat.max,speed.max,ut.max];
      for(const [i,value] of errors.entries()) {
        assert.ok(value<=limits[body][i],body+' error #'+i+' '+value);
      }
      const improvement = {moon:13,true_node:22,true_lilith:32}[body as 'moon'|'true_node'|'true_lilith'];
      if(improvement) {
        assert.ok(lon.rms * improvement < stock.rms, body);
        assert.ok(lon.max * 12 < stock.max, body);
      }
    }
  });
}

test('法线分块内容指纹、有效历元与跨页/淡入淡出接缝连续', () => {
  const {version,pages,...metadata}=plane;
  assert.equal(createHash('sha256').update(JSON.stringify(metadata)+pages.join('')).digest('hex').slice(0,16),version);
  const radius=plane.filters[0].length, edge=radius+32;
  assert.ok(plane.start+edge*plane.spacing < 2415019);
  assert.ok(plane.start+(plane.count-edge-1)*plane.spacing > 2488436);
  for (const k of [radius,edge,plane.count-edge-1,plane.count-radius-1,...pages.map((_,i)=>i*plane.page)]) {
    const t=plane.start+k*plane.spacing;
    // 取整格的 2⁻¹⁴，避免以十万量级浮点格号相减再除以微小步长放大舍入。
    const h=plane.spacing/16384;
    const [a,b,c]=[-1,0,1].map(i=>lunarPlaneCorrection(t+i*h));
    assert.ok(Math.abs((c.angle-a.angle)/(2*h)-b.rate)<1e-13);
    assert.ok(Math.abs(c.rate-2*b.rate+a.rate)<1e-13);
  }
});

test('逐年真交点角速与独立五点黄经差分，含热带及每种恒星岁差', () => {
  const zodiacs: Zodiac[] = ['tropical', ...Object.keys(AYANAMSA_J2000).map(k => `sidereal:${k}` as const)];
  const h=1/16;
  for (const zodiac of zodiacs) for (const [,ut] of de440s.rows) {
    const p=engine.position('true_node',ut,{zodiac});
    assert.equal(p.lon,engine.longitude('true_node',ut,{zodiac}));
    const at=(k:number)=>((engine.longitude('true_node',ut+k*h,{zodiac})-p.lon+540)%360)-180;
    const numeric=(at(-2)-8*at(-1)+8*at(1)-at(2))/(12*h);
    assert.equal(p.retrograde,numeric<0);
    assert.ok(Math.abs(numeric-p.speed)*3600 < 0.00002, zodiac+' '+ut);
  }
});

// scripts/offline-generators/audit-lunar-turns.py，2010 取 DE421 与 DE430，
// 2059 超出 DE421，取 DE430。此处固定模型 UT，按同 TT 比较几何轨道法线。
test('真实几何交点的两次窄顺行保留，并在参考根各自两侧改变方向', () => {
  for (const [start,end] of [
    ['2010-04-06T08:02:34Z','2010-04-06T11:28:31Z'],
    ['2059-08-16T07:30:11Z','2059-08-16T12:03:47Z'],
  ]) {
    const a=Date.parse(start), b=Date.parse(end);
    const direct=(ms:number)=>engine.position('true_node',2440587.5+ms/86400000).speed>0;
    let turns=0, previous=direct(a-90000);
    assert.equal(previous,false);
    for(let ms=a-90000;ms<=b+90000;ms+=1000){
      const current=direct(ms);
      if(current!==previous) {
        assert.ok(Math.abs(ms-(current?a:b))<=10000);
        turns++;
      }
      previous=current;
    }
    assert.equal(turns,2);
    assert.equal(previous,false);
  }
});

test('月球状态解析导数对照惯性系五点差分，源切换带、线性插值年界和历元两端无跳动', () => {
  for(const days of [-46000,-44550,-40000,-36525,0,100,36525,36890,40000,42650,46000]) {
    const jd=J2000+days;
    const {velocity}=lunarStateAt(jd);
    const step=1/64;
    const at=(i:number)=>{
      const tt=jd+i*step;
      const [x,y,z]=lunarStateAt(tt).xyz;
      const [l,b]=precessEcliptic(Math.atan2(y,x),Math.atan2(z,Math.hypot(x,y)),tt,jd);
      const r=Math.hypot(x,y,z);
      return [r*Math.cos(l)*Math.cos(b),r*Math.sin(l)*Math.cos(b),r*Math.sin(b)];
    };
    const [a,b,c,d]=[-2,-1,1,2].map(at);
    for(const [i,v] of velocity.entries()) {
      const numeric=(a[i]-8*b[i]+8*c[i]-d[i])/(12*step);
      assert.ok(Math.abs(numeric-v)<0.001, days+': '+(numeric-v)+' km/day');
    }
    for (const body of ['moon','true_node','true_lilith']) {
      const [left,center,right] = [-1,0,1].map(s=>engine.ecliptic(body,jd+s/86400)[0]/DEG);
      const delta = (a:number,b:number)=>((a-b+540)%360)-180;
      assert.ok(Math.abs(delta(right,center)-delta(center,left))<1e-6,body+' '+days);
    }
  }
});
