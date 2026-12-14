import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { solarArcPartition, solarDayNightArc, solarPlanetaryHour } from '../../src/systems/astrology/planetary-hour';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';

// 同时兼容 Node 22/24 的 tsx 模块解析，独立参照直接使用上游 CJS 入口。
const { SunPosition } = createRequire(import.meta.url)('astronomy-engine') as typeof import('astronomy-engine');
const now = { currentTime: '2026-06-15T04:00:00Z', question: '本盘结构如何？' };
const utc = '2024-02-29T10:00:00.000Z';
const dates = [
  { year: 2024, month: 2, day: 29, timezone: -10, longitude: -180 },
  { year: 2024, month: 3, day: 1, timezone: 14, longitude: 180 },
].map(date => ({ ...date, latitude: 78.2, hour: 0, minute: 0, second: 0 }));
const close = (a: number, b: number, tolerance = 1e-7) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${a} vs ${b}`);

test('昼夜弧交界取下一时，西占十二等分和印占三等分在界点及前一可表示 JD 一致', () => {
  for (const jd of [2451545, 2451545.5, 2460000, 2460000.5]) {
    const arc = solarDayNightArc(embeddedEphemeris, jd, 51.5, 0)!;
    const hour = (time: number) => solarPlanetaryHour(embeddedEphemeris, time, 51.5, 0)!;
    for (let i = 0; i <= 12; ++i) {
      const t = arc.start + (arc.end - arc.start) * i / 12;
      const before = t - 2 ** -31;
      assert.equal(hour(before).end, t);
      assert.equal(hour(t).start, t);
      assert.equal(hour(t).hour, (i + (arc.isDay ? 0 : 12)) % 24 + 1);
      if (i === 4 || i === 8) {
        assert.equal(solarArcPartition(t, arc, 3).index, i / 4);
        assert.equal(solarArcPartition(before, arc, 3).index, i / 4 - 1);
      }
    }
  }
});

test('行星时日出星期按显式时区或经度，极地整日不落则缺证，改动星期基准拒绝重用', async () => {
  const read = (longitude: number, timezone?: number, divinationTime = utc) => calculate('horary', {
    ...now, divinationTime, horary: { latitude: 78.2, longitude, timezone, quesitedHouse: 7 },
  });
  for (const timezone of [undefined, 0, -10, 14]) {
    const [west, east] = await Promise.all([read(-180, timezone), read(180, timezone)]);
    assert.deepEqual(west.data.asc, east.data.asc);
    for (const chart of [west, east]) {
      const hour = chart.data.planetaryHour!;
      assert.ok(hour.start <= chart.data.jdUt && chart.data.jdUt < hour.end);
      assert.equal(chart.data.planetaryHourWeekdayBasis, timezone === undefined ? 'longitude-sunrise' : 'civil-sunrise');
      assert.ok(chart.prompt.text.includes(timezone === undefined ? '日出按经度折算星期' : '当地民用日出'));
    }
    if (timezone === undefined) {
      assert.equal(west.data.planetaryHour?.dayRuler, 'mercury');
      assert.equal(east.data.planetaryHour?.dayRuler, 'jupiter');
      const previous = JSON.parse(JSON.stringify(west));
      previous.data.planetaryHourWeekdayBasis = 'civil-sunrise';
      await assert.rejects(reprompt({ ...now, method: 'horary', result: previous }), /不一致/);
      previous.data.planetaryHourWeekdayBasis = 'longitude-sunrise';
      const replay = await reprompt({ ...now, method: 'horary', result: previous });
      assert.ok(replay.prompt.text.includes('日出按经度折算星期'));
      previous.data.planetaryHour.dayRuler = 'jupiter';
      await assert.rejects(reprompt({ ...now, method: 'horary', result: previous }), /不一致/);
    } else assert.deepEqual(west.data.planetaryHour, east.data.planetaryHour);
  }
  const polar = await read(15.6, 2, '2024-06-21T12:00:00Z');
  assert.equal(polar.data.planetaryHour, null);
  assert.match(polar.prompt.text, /行星时不可用/);
});

test('西占、七政日期线两侧同秒地心位置及区间每秒，极区宫制回退提示一致', async () => {
  const range = { start: utc, end: '2024-02-29T10:00:04Z' };
  for (const method of ['astrolabe', 'qizheng'] as const) {
    type Natal = Awaited<ReturnType<typeof calculate<typeof method>>>['data'];
    const positions = (c: Natal) => ('stars' in c ? c.stars : c.points).map(p => p.longitude);
    const rows = [];
    for (const birth of dates) {
      const result = await calculate(`${method}-range`, { ...now, birth, range });
      const replay = await reprompt({ ...now, repromptToken: await packRepromptToken(result) });
      const perSecond = [];
      for (let second = 0; second < 4; second++) {
        const single = await calculate(method, { ...now, birth: { ...birth, second } });
        perSecond.push(positions(single.data));
        assert.equal(Date.parse(single.data.basis.utcDateTime), Date.parse(utc) + second * 1000);
        assert.equal(result.data.branches.filter(b => b.startIndex <= second && b.endIndex > second).length, 1);
        if (method === 'astrolabe') {
          for (const p of [single, result, replay]) assert.match(p.prompt.text, /普拉西德宫位制在该纬度不可用，已改用整宫/);
        }
      }
      for (const branch of result.data.branches) {
        assert.deepEqual(positions(branch.first), perSecond[branch.startIndex]);
        assert.deepEqual(positions(branch.last), perSecond[branch.endIndex - 1]);
      }
      rows.push(perSecond);
    }
    rows[0].forEach((ps, i) => ps.forEach((p, j) => close(p, rows[1][i][j])));
  }
});

test('印占恒星与回归黄道差值在日月和上升一致，日期线换侧无换宿', async () => {
  const sidereal = [];
  for (const birth of dates) {
    const v = await calculate('vedic', { ...now, birth });
    const w = await calculate('astrolabe', { ...now, birth });
    const [sun, moon, asc] = ['sun', 'moon', 'asc'].map(id =>
      [...w.data.points, ...w.data.angles].find(p => p.id === id)!.longitude);
    const offset = sun - v.data.grahas.sun.lon;
    close(offset, moon - v.data.grahas.moon.lon, 0.0002);
    close(offset, asc - v.data.lagna.lon, 0.0002);
    sidereal.push([v.data.lagna.lon, v.data.grahas.moon.lon, v.data.grahas.sun.lon]);
  }
  assert.deepEqual(sidereal[0], sidereal[1]);
});

test('人类图以另一星历计算太阳弧 88°，并从通道重建连通分量', async () => {
  const activations = [];
  for (const birth of dates) {
    const { data } = await calculate('human-design', { ...now, birth });
    assert.equal(data.basis.natalUtcIso, utc);
    const longitude = (iso: string) => SunPosition(new Date(iso)).elon;
    close((longitude(utc) - longitude(data.basis.designUtcIso) + 360) % 360, 88, 0.001);
    activations.push([data.personality, data.design]);
    const active = new Set([...data.personality, ...data.design].map(p => p.gate));
    const sets: Set<string>[] = [];
    for (const { gates, centers } of data.definedChannels) {
      assert.ok(gates.every(g => active.has(g)));
      const group = new Set(centers);
      for (let i = sets.length - 1; i >= 0; i--) {
        if (centers.some(c => sets[i].has(c))) {
          sets.splice(i, 1)[0].forEach(c => group.add(c));
        }
      }
      sets.push(group);
    }
    assert.deepEqual(new Set(sets), new Set(data.definition.components.map(cs => new Set(cs))));
    assert.deepEqual(new Set(sets.flatMap(s => [...s])), new Set(data.definedCenters));
  }
  assert.deepEqual(activations[0], activations[1]);
});

test('玛雅长历从 2012-12-21 的 13.0.0.0.0、4 Ajaw、3 Kankin 逐日推算，闰日午前午后只变十三月亮', async () => {
  const anchor = Date.UTC(2012, 11, 21);
  for (const year of [1900, 1996, 2000, 2012, 2024, 2100]) {
    for (const [month, day] of [[2, 28], [3, 1], [12, 21], ...(year % 4 || year % 100 === 0 && year % 400 ? [] : [[2, 29]])]) {
      const delta = (Date.UTC(year, month - 1, day) - anchor) / 86400000;
      const mod = (value: number, n: number) => (value % n + n) % n;
      const sample = (hour: number) => calculate('maya', { ...now, person1: { year, month, day, hour } });
      const a = await sample(11);
      const classic = a.data.classicalLongCount;
      assert.equal(classic.longCount.reduce((n, v, i) => n + v * [144000, 7200, 360, 20, 1][i], 0), 1872000 + delta);
      assert.equal(classic.tzolkin.seal.id, mod(19 + delta, 20) + 1);
      assert.equal(classic.tzolkin.tone.id, mod(3 + delta, 13) + 1);
      assert.equal(classic.haab.monthIndex * 20 + classic.haab.day, mod(263 + delta, 365));
      if (day === 29) {
        const b = await sample(12);
        assert.deepEqual(b.data.classicalLongCount, classic);
        assert.equal(b.data.kin, a.data.kin % 260 + 1);
      }
    }
  }
});
