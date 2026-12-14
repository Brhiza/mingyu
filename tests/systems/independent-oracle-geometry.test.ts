import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';

const currentTime = '2024-03-20T03:06:00Z';
const common = { currentTime, question: '请解释主要盘面。' };
const place = { timezone: 8, latitude: 22.30, longitude: 114.17 };
const birth = { ...place, year: 2024, month: 3, day: 20, hour: 11, minute: 6 };
const separation = (a: number, b: number) => Math.abs((a - b + 540) % 360 - 180);

test('香港天文台 2024 春分整分钟附近，西占、七政、人类图的太阳均靠近零度', async () => {
  // 香港天文台 2024 年历，3 月 20 日 11:06。取整到分，不能要求恰为 0°。
  const astro = await calculate('astrolabe', { ...common, birth });
  const chinese = await calculate('qizheng', { ...common, birth });
  const hd = await calculate('human-design', { ...common, birth });
  const solar = astro.data.points.find((item) => item.id === 'sun')!;
  const qi = chinese.data.stars.find((item) => item.name === '太阳')!;
  const sun = hd.data.personality.find((item) => item.body === 'sun')!;
  const design = hd.data.design.find((item) => item.body === 'sun')!;
  for (const longitude of [solar.longitude, qi.longitude, sun.lon]) {
    assert.ok(separation(longitude, 0) < 0.001, String(longitude));
  }
  assert.ok(Math.abs((sun.lon - design.lon + 360) % 360 - 88) < 0.001);
  assert.ok(hd.prompt.text.includes(sun.gateLine));
  assert.ok(astro.prompt.text.includes(solar.sign));
  assert.ok(chinese.prompt.text.includes(qi.xiu));
});

test('香港日照时长独立十二等分定位行星时，卜卦宫首逐轴相对', async () => {
  const res = await calculate('horary', { ...common, divinationTime: currentTime, horary: { ...place, houseSystem: 'regiomontanus' } });
  const { cusps, asc, mc, planetaryHour } = res.data;
  const elapsed = 11 * 60 + 6 - (6 * 60 + 27);
  const length = 18 * 60 + 34 - (6 * 60 + 27);
  const index = Math.floor(12 * elapsed / length);
  const wednesday = ['mercury', 'moon', 'saturn', 'jupiter', 'mars', 'sun', 'venus'];
  assert.equal(planetaryHour?.hour, index + 1);
  assert.equal(planetaryHour?.ruler, wednesday[index % 7]);
  assert.equal(cusps[0], asc.lon);
  assert.equal(cusps[9], mc.lon);
  for (let i = 0; i < 6; i++) assert.ok(Math.abs(separation(cusps[i], cusps[i + 6]) - 180) < 0.001);
});

test('印占及宿曜以相同恒星月亮独立等分到 27 宿和 108 足', async () => {
  const vedic = await calculate('vedic', { ...common, birth });
  const suyao = await calculate('suyao', {
    ...common, person1: { year: 2024, month: 3, day: 20, hour: 11, minute: 6, timezone: 8 },
  });
  const moon = vedic.data.grahas.moon;
  const mansion = suyao.data.person1.siderealMansion!;
  assert.equal(moon.lon, mansion.moonSiderealLon);
  const division = Math.floor(moon.lon * 108 / 360);
  assert.equal(Math.floor(division / 4), mansion.nakshatraIndex);
  assert.equal(1 + division % 4, mansion.pada);
  assert.equal(mansion.fullName, moon.nakshatra.suyaoZh);
  assert.equal(mansion.pada, moon.nakshatra.pada);
});

test('西占合盘用两人行星单位向量之和独立求短弧中点', async () => {
  const res = await calculate('astrolabe-synastry', { ...methodExamples['astrolabe-synastry'], currentTime });
  const { charts, composite } = res.data;
  const rad = Math.PI / 180;
  for (const id of ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn']) {
    const [a, b] = [charts.person1, charts.person2].map((chart) => chart.points.find((p) => p.id === id)!.longitude * rad);
    const expected = Math.atan2(Math.sin(a) + Math.sin(b), Math.cos(a) + Math.cos(b)) / rad;
    const point = composite.points.find((p) => p.id === id)!;
    assert.ok(separation(point.longitude, expected) < 1e-6, id);
  }
});

for (const method of ['astrolabe', 'qizheng'] as const) {
  test(method + ' 春分跨 0° 附近，区间首尾与单盘同一秒同黄经', async () => {
    const range = { start: '2024-03-20T03:06:19Z', end: '2024-03-20T03:06:28Z' };
    const result = await calculate(`${method}-range`, { ...common, birth: { ...birth, second: 19 }, range });
    let cursor = 0;
    for (const branch of result.data.branches) {
      assert.equal(branch.startIndex, cursor);
      for (const [index, sample] of [[branch.startIndex, branch.first], [branch.endIndex - 1, branch.last]] as const) {
        const exact = await calculate(method, { ...common, birth: { ...birth, second: 19 + index } });
        assert.equal(Date.parse(sample.basis.utcDateTime), Date.parse(range.start) + 1000 * index);
        const positions = (chart: typeof sample) => ('stars' in chart ? chart.stars : chart.points).map((item) => item.longitude);
        assert.deepEqual(positions(sample), positions(exact.data));
      }
      cursor = branch.endIndex;
    }
    assert.equal(cursor, 9);
    const first = result.data.branches[0].first;
    const last = result.data.branches.at(-1)!.last;
    assert.ok(('stars' in first ? first.stars : first.points)[0].longitude > 359.99);
    assert.ok(('stars' in last ? last.stars : last.points)[0].longitude < 0.01);
  });
}

test('史密森尼长历锚点及相邻两日的进位与历轮', async () => {
  for (const [day, count] of [[20, '12.19.19.17.19'], [21, '13.0.0.0.0'], [22, '13.0.0.0.1']] as const) {
    const res = await calculate('maya', { ...common, person1: { year: 2012, month: 12, day } });
    assert.equal(res.data.classicalLongCount.longCountText, count);
    assert.ok(res.prompt.text.includes(count));
    if (day === 21) assert.match(res.data.classicalLongCount.calendarRound.label, /4 Ahau 3 K’ank’in/u);
  }
});

test('字母与数字跨 80 周期边界按实际和归位', async () => {
  for (const [value, index] of [['粤ZZZ2', 80], ['粤ZZZ3', 1], ['粤B12345', 17]] as const) {
    const res = await calculate('number-energy', { ...common, purpose: 'plate', value });
    assert.equal(res.data.primaryIndex, index);
    assert.equal(res.data.sumIndex, index);
  }
});

test('独立清点三枚牙牌红黑点、紫微牌五行，卢恩和中西牌面按原次序追问', async () => {
  for (const method of ['tarot', 'lenormand', 'runes', 'ziwei-cards', 'yapai'] as const) {
    const res = await calculate(method, { ...methodExamples[method], currentTime });
    const follow = await reprompt({ method, result: res, question: '换个角度再看？', currentTime: '2025-12-12T12:00:00Z' });
    const data = res.data;
    const names = 'drawn' in data
      ? data.drawn.map((item) => 'rune' in item ? item.rune.nameZh.split('（')[0] : item.card.nameZh)
      : 'tiles' in data ? data.tiles.map((tile) => tile.nameZh) : data.cards.map((card) => card.name);
    if ('tiles' in data) {
      assert.deepEqual(data.tiles.map((tile) => tile.id), [1, 11, 23]);
      assert.equal(data.totalPips, 6 + 6 + 3 + 3 + 3 + 6);
      assert.equal(data.redPips, 6);
      assert.equal(data.blackPips, 21);
    }
    if ('elementCounts' in data) assert.deepEqual(data.elementCounts, { 木: 0, 火: 1, 土: 2, 金: 0, 水: 0 });
    if (method === 'runes') assert.deepEqual(names, ['费胡', '安苏兹', '索维洛']);
    if (method === 'ziwei-cards') assert.deepEqual(names, ['紫微', '天府', '天马']);
    for (const name of names) {
      assert.ok(res.prompt.text.includes(name), method + name);
      assert.ok(follow.prompt.text.includes(name), method + name);
    }
  }
});
