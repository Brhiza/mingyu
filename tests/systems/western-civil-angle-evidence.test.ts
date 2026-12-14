import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { RAVE_MANDALA_ORDER } from '../../src/systems/human-design/constants';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { bracketedAngleSecond } from '../../src/systems/astrolabe/angle-brackets';
import { scanReference } from './astrolabe-period-reference';

const birth = { year: 1990, month: 6, day: 2, hour: 14, minute: 21, latitude: 69.65, longitude: 18.96, timeZoneId: 'Europe/Oslo' };
const currentTime = '2025-04-04T12:00:00Z';
const question = '这段合作关系有什么风险？';
const normalize = (x: number) => (x % 360 + 360) % 360;
const separation = (a: number, b: number) => Math.abs(normalize(a - b + 180) - 180);

test('西占本命极昼和极夜两套福点公式独立复核，按实际整宫显示', async () => {
  for (const month of [6, 12]) for (const lotOfFortuneMode of ['sect-reversed','ptolemy-constant'] as const) {
    const r = await calculate('astrolabe', { birth: { ...birth, month }, options: { lotOfFortuneMode }, question, currentTime });
    const { basis, angles, derived, points } = r.data;
    assert.equal(basis.dayChart, month === 6);
    assert.equal(basis.timezone, month === 6 ? 2 : 1);
    assert.equal(basis.requestedHouseSystem,'placidus');
    assert.equal(basis.houseSystem,'whole_sign');
    const asc = angles.find(a => a.id === 'asc')!.longitude;
    const sun = points.find(a => a.id === 'sun')!.longitude;
    const moon = points.find(a => a.id === 'moon')!.longitude;
    const expected = normalize(asc + (month === 6 || lotOfFortuneMode === 'ptolemy-constant' ? moon - sun : sun - moon));
    assert.ok(separation(derived.find(a => a.id === 'fortune')!.longitude, expected) < 1e-9);
    for (const point of points) assert.equal(point.house, (point.signIndex - Math.floor(asc / 30) + 12) % 12 + 1);
    assert.match(r.prompt.text, /整宫宫位制/u);
    assert.ok(r.prompt.text.includes(month === 6 ? '昼盘' : '夜盘'));
    assert.equal((await reprompt({method:'astrolabe', result: JSON.parse(JSON.stringify(r)), question})).prompt.text, r.prompt.text);
  }
});

test('西占合盘交换人序逐个反推相位、整宫叠宫和盘面锁定', async () => {
  const later = { ...birth, year: 2001, timeZoneId: 'Australia/Lord_Howe', longitude:159.08, latitude:-31.55 };
  const options = { houseSystem:'whole_sign', maxAspects:200 } as const;
  const [a,b] = await Promise.all([[birth, later], [later, birth]].map(([person1,person2]) =>
    calculate('astrolabe-synastry', {person1,person2,options,question,currentTime})));
  for (const r of [a,b]) {
    const { charts, aspects, overlays } = r.data;
    const body = (id: string, owner:'person1'|'person2') => {
      const chart = charts[owner];
      return [...chart.points, ...chart.derived, ...chart.angles].find(p => p.id === id)!;
    };
    for (const entry of aspects) {
      const direct = separation(body(entry.person1Point,'person1').longitude,body(entry.person2Point,'person2').longitude);
      assert.ok(Math.abs(entry.actualAngle - direct) < 1e-9);
      assert.ok(Math.abs(entry.angle - direct) <= entry.allowedOrb);
      assert.ok((r === a ? b : a).data.aspects.some(x => x.person2Point === entry.person1Point && x.person1Point === entry.person2Point &&
        x.type === entry.type && Math.abs(x.deviation-entry.deviation)<1e-9));
    }
    assert.ok(overlays.length > 8);
    for (const overlay of overlays) {
      const asc = body('asc',overlay.owner).longitude;
      const visitor = body(overlay.point,overlay.visitor).longitude;
      assert.equal(overlay.house,(Math.floor(visitor/30)-Math.floor(asc/30)+12)%12+1);
    }
    assert.match(r.prompt.text,/整宫宫位.*整宫宫位/u);
    assert.equal((await reprompt({method:'astrolabe-synastry',result:JSON.parse(JSON.stringify(r)),question})).prompt.text,r.prompt.text);
  }
});

test('卜卦占星同一北极圈起卦，埃及与托勒密界分开写、日月实轴不变', async () => {
  const horary = { latitude:birth.latitude, longitude:birth.longitude, timeZoneId:birth.timeZoneId, houseSystem:'whole_sign' };
  const [a,b] = await Promise.all(['egyptian','ptolemaic'].map(termsMode =>
    calculate('horary', { currentTime, question, horary:{...horary,termsMode} })));
  assert.equal(a.data.planets.moon.lon,b.data.planets.moon.lon);
  assert.equal(a.data.asc!.lon,b.data.asc!.lon);
  assert.equal(a.data.mc!.lon,b.data.mc!.lon);
  assert.notEqual(a.data.asc!.lon,a.data.cusps![0]);
  assert.match(a.prompt.text,/月亮\(埃及金星→托勒密木星\)/u);
  assert.match(b.prompt.text,/月亮\(托勒密木星→埃及金星\)/u);
  for (const r of [a,b]) {
    assert.doesNotMatch(r.prompt.text,/月亮月亮/u);
    assert.ok(r.prompt.text.includes(r.data.planets.moon.formattedDeg));
    assert.ok(r.prompt.text.includes(r.data.asc!.formattedDeg));
    assert.ok(r.prompt.text.includes(r.data.mc!.formattedDeg));
    assert.equal((await reprompt({method:'horary',result:JSON.parse(JSON.stringify(r)),question})).prompt.text,r.prompt.text);
  }
});

test('人类图冬夏令时分开取值，太阳回溯 88 度，真平交点各自的 26 个激活逐项核对', async () => {
  const nodeLongitudes = new Set<number>();
  for (const nodeModel of ['true','mean'] as const) {
    const r = await calculate('human-design',{ birth, options:{nodeModel}, question, currentTime });
    const {basis,personality,design,profile} = r.data;
    assert.ok(basis.designLocalIso.endsWith('+01:00') && basis.natalLocalIso.endsWith('+02:00'));
    assert.ok(Math.abs(basis.rollbackDays-88)>1);
    assert.ok(Math.abs(normalize(personality[0].lon-design[0].lon)-88)<1e-9);
    assert.ok(separation(design[0].lon,embeddedEphemeris.longitude('sun',basis.designJdUt))<1e-8);
    assert.equal(profile.code,personality[0].line+'/'+design[0].line);
    nodeLongitudes.add(personality.find(p=>p.body==='north_node')!.lon);
    for (const activation of [personality,design]) {
      assert.equal(activation.length,13);
      assert.ok(Math.abs(separation(activation[0].lon,activation[1].lon)-180)<1e-9);
      assert.ok(Math.abs(separation(activation[2].lon,activation[3].lon)-180)<1e-9);
      for (const p of activation) {
        const tick = Math.floor(normalize(p.lon-302)*64*6*6*6*5/360);
        const digits = [RAVE_MANDALA_ORDER[Math.floor(tick/1080)], 1+Math.floor(tick/180)%6,
          1+Math.floor(tick/30)%6, 1+Math.floor(tick/5)%6, 1+tick%5];
        assert.equal(p.fullCode,digits.join('.'));
        assert.ok(r.prompt.text.includes(p.nameZh+':'+p.gateLine));
      }
    }
    assert.ok(r.prompt.text.includes(nodeModel==='true'?'真交点':'平交点'));
    assert.equal((await reprompt({method:'human-design',result:JSON.parse(JSON.stringify(r)),question})).prompt.text,r.prompt.text);
  }
  assert.equal(nodeLongitudes.size,2);
});

test('已确认的经度差夹区保持星体正反序和页面分秒，窄弧不能误用提示',async()=>{
  const natal=await calculate('astrolabe',{birth,currentTime,question});
  const period={start:'2025-04-04T12:00:00Z',end:'2025-04-08T12:00:00Z',bodies:['mars','saturn','uranus'] as ('mars'|'saturn'|'uranus')[], kinds:['sky_aspect' as const]};
  const expected=scanReference(period,birth,natal.data);
  assert.equal(expected.length,3);
  for (const e of expected) {
    const t=e.utcTimestamp;
    const offset=(e.direction==='negative'?-1:1)*(e.aspect==='trine'?120:60);
    assert.ok(e.aspect==='sextile'||e.aspect==='trine');
    assert.equal(bracketedAngleSecond(e.moving!,e.target!,offset,t-1000,t+1000),t);
    assert.equal(bracketedAngleSecond(e.target!,e.moving!,-offset,t-1000,t+1000),t);
    assert.equal(bracketedAngleSecond(e.moving!,e.target!,offset,t-100,t+100),undefined);
  }
});

test('全历元最窄双转折、半秒取整和原窗口在五档复盘保留事件方向、秒格和精度提醒', async () => {
  for (const [date, startHour, endHour, zone, turns] of [
    ['2084-07-11', '00', '06', '+2', [['01:06:43', 'retrograde']]],
    ['2084-07-11', '00', '14', '+2', [['01:06:43', 'retrograde'], ['11:58:38', 'direct']]],
    ['2015-12-18', '12', '18', '+1', [['14:06:10', 'direct'], ['16:13:25', 'retrograde']]],
    ['1998-10-12', '10', '13', '+2', [['11:15:39', 'direct']]],
    ['1904-05-07', '10', '13', '+1', [['11:58:13', 'direct']]],
    ['1987-09-30', '09', '11', '+1', [['10:28:06', 'direct']]],
    ['2060-09-26', '21', '23', '+2', [['22:00:16', 'direct']]],
  ] as const) {
    const period: Parameters<typeof scanReference>[0] = {start:date+'T'+startHour+':00:00Z',end:date+'T'+endHour+':00:00Z',bodies:['true_node'],kinds:['station'],pageDays:1};
    const result = await calculate('astrolabe', {
      birth, question, currentTime, flow:{reference:{kind:'instant',at:period.start}, techniques:['transit'],period},
    });
    const events = result.data.flow!.period!.events;
    assert.deepEqual(events, scanReference(period, birth, result.data));
    assert.deepEqual(events.map(e => [e.utcDateTime, e.direction]), turns.map(([time, d]) => [date+'T'+time+'.000Z', d]));
    for (const promptProfile of ['standard','agent','user','audit','ultra-compact'] as const) {
      const { prompt } = await reprompt({method:'astrolabe',result,question}, { promptProfile });
      const rows = prompt.text.split('\n').filter(line => line.includes('停逆 北交点'));
      assert.deepEqual(rows.map(line => line.replace(/T(?=\d{2}:)/,' ')), events.map(e =>
        e.localDateTime.replace('T',' ') + ' UTC' + zone + ' 停逆 北交点（' + (e.direction === 'direct' ? '顺行' : '逆行') + '）'));
      assert.match(prompt.text, /实际时刻对模型敏感/u);
    }
  }
});
