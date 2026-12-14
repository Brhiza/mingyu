import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate } from '../../src/core';
import type { MethodDataMap } from '../../src/calculate';
import { methodIds, type Method } from '../../src/method-meta';

// 固定当前时间，不将随机抽到的牌或自动生成的文案锁成样本。
const currentTime = '2026-06-15T04:00:00Z';
const instant = { year: '丙午', month: '甲午', day: '庚申', hour: '壬午' };
const natal = { year: '庚午', month: '辛巳', day: '庚辰', hour: '癸未' };
const birthPillars = Object.values(natal).join(' ');
function pillars(p: Record<'year' | 'month' | 'day' | 'hour', { ganZhi: string }>) {
  return [p.year, p.month, p.day, p.hour].map(x => x.ganZhi).join(' ');
}
function oppositeHouses(cusps: number[]) {
  assert.equal(cusps.length, 12);
  for (let i = 0; i < 6; i++) assert.ok(Math.abs(Math.abs(cusps[i] - cusps[i + 6]) - 180) < 0.001);
}
function checkRange(d: { range: { endExclusive: boolean; totalSeconds: number }; branches: { startIndex: number; endIndex: number }[] }) {
  assert.equal(d.range.endExclusive, true);
  assert.equal(d.range.totalSeconds, 2);
  let end = 0;
  for (const b of d.branches) {
    assert.equal(b.startIndex, end);
    assert.ok(b.endIndex > b.startIndex);
    end = b.endIndex;
  }
  assert.equal(end, 2);
}
function checkNine(plates: Record<'yun' | 'shan' | 'xiang', number[]>) {
  for (const key of ['yun', 'shan', 'xiang'] as const) assert.deepEqual([...plates[key]].sort(), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
}

// 逐方法的结果回归与共享规则交叉校验。外部历表和穷举检查另见 algorithm-boundaries。
const checks: { [M in Method]: (data: MethodDataMap[M]) => void } = {
  instant(d) {
    assert.ok(d.bazi && d.ziwei);
    assert.equal(pillars(d.bazi.pillars), Object.values(instant).join(' '));
    assert.equal(d.ziwei.chineseDate, pillars(d.bazi.pillars));
  },
  'random-divination'(d) {
    assert.equal(d.selectedMethod, 'liuyao');
    assert.equal(d.result.method, d.selectedMethod);
    const chart = d.result.data as MethodDataMap['liuyao'];
    assert.ok('yaoArray' in chart);
    assert.equal(chart.yaoArray.length, 6);
    assert.ok(chart.yaoArray.every(x => [6, 7, 8, 9].includes(x)));
    assert.deepEqual(chart.changingYaos.map(x => x.position), chart.yaoArray.flatMap((x, i) => [6, 9].includes(x) ? [i + 1] : []));
  },
  calendar(d) {
    assert.equal(d.result.kind, 'solar-term');
    const term = d.result.terms[0];
    assert.equal(term.name, '立春');
    assert.equal(term.targetLongitudeDegrees, 315);
    assert.equal(term.utcTimestamp, Date.parse('2024-02-04T08:27:07Z'));
  },
  'bazi-reverse'(d) {
    const window = d.candidates[0];
    assert.equal(window.startTimestamp, Date.parse('2024-02-04T08:27:07Z'));
    assert.equal(window.endTimestamp, Date.parse('2024-02-04T09:00:00Z'));
    assert.equal(window.endExclusive, true);
  },
  almanac(d) {
    assert.deepEqual(d.days.map(x => [x.date, x.ganzhi.day]), [['2026-06-15', '庚申'], ['2026-06-16', '辛酉'], ['2026-06-17', '壬戌']]);
  },
  zhouyi(d) {
    assert.equal(d.result.kind, 'hexagram');
    const h = d.result.hexagram;
    assert.deepEqual([h.id, h.upper, h.lower, h.yaos.length], [1, '乾', '乾', 6]);
  },
  'number-energy'(d) { assert.deepEqual([d.digitSum, d.alphanumericSum], [15, 17]); },
  'character-query'(d) {
    assert.ok('characters' in d.result);
    assert.deepEqual(d.result.characters.map(c => c.detail?.kangxiStrokes), [8, 17]);
  },
  'chinese-name'(d) {
    assert.deepEqual(d.analysis.chars.map(x => x.kangxiStrokes), [15, 17, 8, 17]);
    assert.deepEqual(d.analysis.rawGrids, { tian: 32, ren: 25, di: 25, wai: 32, zong: 57 });
  },
  'chinese-naming'(d) {
    assert.equal(new Set(d.candidates.map(c => c.fullName)).size, 3);
    for (const { analysis } of d.candidates) assert.equal(analysis.rawGrids.zong, analysis.chars.reduce((n, c) => n + c.kangxiStrokes, 0));
  },
  tarot(d) { assert.deepEqual(d.cards.map(c => [c.id, c.name, c.reversed]), [[1, '愚者', false]]); },
  lenormand(d) { assert.deepEqual(d.cards.map(c => [c.id, c.name]), [[1, '骑士']]); },
  xiaoliuren(d) {
    assert.ok('lunarMonth' in d);
    assert.deepEqual([d.lunarMonth, d.lunarDay, d.hourIndex], [5, 1, 6]);
    assert.deepEqual([d.sequence.month.index, d.sequence.day.index, d.sequence.hour.index, d.primary.name], [4, 4, 4, '小吉']);
  },
  ssgw(d) {
    assert.equal(d.number, 1);
    assert.match(d.title, /^第一签/);
    assert.deepEqual(d.ganzhi, instant);
  },
  'sanshan-shengbei'(d) {
    assert.deepEqual(d.target.trits, [1, 1, 1, 1]);
    assert.deepEqual([d.target.juNumber, d.target.tripodNumber], [81, 27]);
  },
  zhuge(d) {
    assert.ok('digits' in d);
    assert.deepEqual(d.digits, [8, 1, 8]);
    assert.equal(d.number, 818 % 384);
  },
  runes(d) { assert.deepEqual(d.drawn.map(x => x.rune.id), ['fehu', 'ansuz', 'sowilo']); },
  'ziwei-cards'(d) { assert.deepEqual(d.drawn.map(x => x.card.id), ['ziwei', 'tianfu', 'tianma']); },
  yapai(d) {
    assert.deepEqual(d.tiles.map(x => x.id), [1, 11, 23]);
    assert.equal(d.totalPips, 27);
    assert.equal(d.redPips + d.blackPips, d.tiles.reduce((n, x) => n + x.topPip + x.bottomPip, 0));
  },
  horary(d) { oppositeHouses(d.cusps); assert.equal(d.cusps[0], d.asc?.lon); },
  'wuyun-liuqi'({ chart: c }) {
    assert.deepEqual([c.annualMovement.stem, c.annualMovement.element, c.annualMovement.strength], ['乙', '金', '不及']);
    assert.deepEqual([c.sitian.name, c.zaiquan.name, c.movementSteps.length, c.qiSteps.length], ['厥阴风木', '少阳相火', 5, 6]);
  },
  'huangji-jingshi'(d) {
    assert.ok('chart' in d);
    const { shi, year } = d.chart.position;
    assert.deepEqual([shi.startYear, shi.endYear, year.indexInShi], [2014, 2043, 12]);
    assert.equal(year.coordinate, shi.startYear + year.indexInShi - 1);
  },
  jinkoujue(d) {
    assert.ok('monthLeader' in d);
    assert.deepEqual([d.monthLeader, d.noblemanBranch, d.xunKong], ['申', '丑', ['子', '丑']]);
    assert.deepEqual(d.ganzhi, instant);
  },
  liuren(d) {
    assert.ok('monthLeader' in d);
    assert.deepEqual([d.monthLeader, d.noblemanBranch, d.xunKong], ['申', '丑', ['子', '丑']]);
    assert.equal(new Set(d.heavenlyPlate.map(x => x.branch)).size, 12);
    assert.deepEqual(d.threeTransmissions.map(x => x.branch), ['子', '寅', '辰']);
  },
  meihua(d) {
    assert.ok('originalName' in d);
    assert.deepEqual([d.originalName, d.changedName, d.interName], ['艮为山', '火山旅', '雷水解']);
  },
  liuyao(d) {
    assert.ok('originalName' in d);
    assert.deepEqual([d.originalName, d.changedName, d.interName], ['泽水困', '水泽节', '风火家人']);
    assert.deepEqual(d.worldAndResponse, ['世', '', '', '应', '', '']);
  },
  taiyi(d) {
    assert.ok('chart' in d);
    const c = d.chart;
    assert.equal(c.accumulatedValue, 10155942);
    assert.equal(c.bureau, (c.accumulatedValue - 1) % 72 + 1);
  },
  qimen(d) {
    assert.ok('juShu' in d);
    assert.equal(d.juShu, 9);
    assert.equal(d.jiuGongGe.map(p => p.diPan.stem).join(''), '己庚辛壬癸丁丙乙戊');
  },
  'qimen-lifetime'(d) { assert.deepEqual(d.baseChart.ganzhi, natal); },
  bazi(d) { assert.ok(d.chart); assert.equal(pillars(d.chart.pillars), birthPillars); },
  'bazi-synastry'(d) {
    assert.ok(d.charts.person1 && d.charts.person2 && d.compatibility);
    assert.equal(pillars(d.charts.person1.pillars), birthPillars);
    assert.equal(d.charts.person2.pillars.day.ganZhi, '庚申');
    assert.equal(d.compatibility.comparisons.length, 16);
  },
  bazhai(d) { assert.deepEqual(d.houses.map(h => h.sitMountain), ['癸', '丑']); },
  xuankong(d) {
    assert.equal(d.charts[0].period.yun, 8);
    checkNine(d.charts[0].plates);
  },
  residential(d) {
    assert.ok(d.xuankong);
    const h = d.houses[0];
    assert.deepEqual([h.sitMountain, h.facingMountain, h.houseGua], ['子', '午', '坎']);
    checkNine(d.xuankong.charts[0].plates);
  },
  qizheng(d) {
    assert.ok(Math.abs(d.stars[0].longitude - 54.175) < 0.001);
    assert.ok(Math.abs(Math.abs(d.stars[7].longitude - d.stars[8].longitude) - 180) < 1e-6);
  },
  'qizheng-range': checkRange,
  ziwei(d) {
    assert.ok('natal' in d);
    assert.equal(d.natal.chineseDate, birthPillars);
    assert.equal(new Set(d.natal.palaces.map(p => p.earthlyBranch)).size, 12);
    const stars = d.natal.palaces.flatMap(p => p.majorStars.map(s => s.name));
    assert.equal(stars.length, 14);
    assert.equal(new Set(stars).size, 14);
  },
  'ziwei-synastry'(d) {
    assert.ok('natal' in d.charts.person1);
    assert.equal(d.charts.person1.natal.chineseDate, birthPillars);
  },
  'bazi-ziwei'(d) {
    assert.ok(d.charts.bazi.chart && 'natal' in d.charts.ziwei);
    assert.equal(pillars(d.charts.bazi.chart.pillars), birthPillars);
    assert.equal(d.charts.ziwei.natal.chineseDate, birthPillars);
  },
  astrolabe(d) {
    assert.ok(Math.abs(d.points[0].longitude - 54.175) < 0.001);
    oppositeHouses(d.houses.map(h => h.longitude));
  },
  'astrolabe-synastry'(d) { assert.ok(Math.abs(d.charts.person1.points[0].longitude - 54.175) < 0.001); },
  'astrolabe-range': checkRange,
  vedic(d) {
    assert.deepEqual([d.grahas.moon.nakshatra.index, d.grahas.moon.nakshatra.pada], [20, 2]);
    assert.equal(d.synastry!.kootas.reduce((s, k) => s + k.maxScore, 0), 36);
    assert.equal(d.synastry!.kootas.reduce((s, k) => s + k.score, 0), d.synastry!.totalScore);
  },
  suyao(d) {
    const p = d.person1;
    assert.deepEqual([p.siderealMansion.nakshatraIndex, p.siderealMansion.pada, p.lunarMansion.name], [20, 2, '危']);
  },
  'human-design'(d) {
    assert.ok(Math.abs((d.personality[0].lon - d.design[0].lon + 360) % 360 - 88) < 0.001);
    assert.equal(new Set([...d.definedCenters, ...d.undefinedCenters]).size, 9);
  },
  maya(d) { assert.equal(d.classicalLongCount.jdn, Date.UTC(1990, 4, 15) / 86400000 + 2440588); },
  minglu(d) {
    assert.ok(d.bazi.chart && d.ziwei && 'natal' in d.ziwei);
    assert.equal(pillars(d.bazi.chart.pillars), birthPillars);
    assert.equal(d.ziwei.natal.chineseDate, birthPillars);
  },
  fortune(d) {
    assert.equal(d.calendar.targetDate, '2026-11-19');
    assert.equal(d.calendar.ganzhi.day, '丁酉');
    assert.ok(d.overview.overallScore >= 0 && d.overview.overallScore <= 100);
  },
};

test('全部方法均有结果断言', () => assert.deepEqual(Object.keys(checks).sort(), [...methodIds].sort()));
function register<M extends Method>(method: M) {
  test('算法样本 · ' + method, async () => {
    const result = await calculate(method, { ...structuredClone(methodExamples[method]), currentTime });
    checks[method](result.data as MethodDataMap[M]);
  });
}
methodIds.forEach(register);

// JPL Horizons observer ephemeris，地心、视黄经、日期黄道，按 UT 取样。
// https://ssd.jpl.nasa.gov/horizons/manual.html#observer-table
// CENTER=500@399, QUANTITIES=31, EXTRA_PREC=YES，依次 10, 301, 199, 299, 499, 599, 699, 799, 899, 999。
const horizons = [
  { at: [1990, 5, 15, 6, 30], longitude: [54.1751198, 294.3367554, 38.0419915, 12.5569469, 348.1636226, 99.4984067, 295.2532339, 279.189479, 284.3562311, 226.1737393] },
  { at: [2000, 1, 1, 12, 0], longitude: [280.3689092, 223.323786, 271.8892699, 241.5657794, 327.9632921, 25.2530685, 40.3956366, 314.809168, 303.1930007, 251.4547644] },
  { at: [2024, 4, 8, 18, 21], longitude: [19.4005236, 19.4018948, 24.7977805, 4.4452099, 343.0514938, 49.045756, 344.4552371, 51.1711282, 358.1901377, 301.9676432] },
] as const;

test('西占与七政各自对照 JPL Horizons 地心视黄经，角差按短弧计算', async t => {
  const bodies = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
  const stars = ['日', '月', '水', '金', '火', '木', '土'];
  const arcseconds = (expected: number, actual: number) => Math.abs((actual - expected + 540) % 360 - 180) * 3600;
  const western: number[] = [], chinese: number[] = [];
  for (const { at: [year, month, day, hour, minute], longitude } of horizons) {
    const birth = { year, month, day, hour, minute, second: 0, timezone: 0, longitude: 116.4, latitude: 39.9 };
    const d = (await calculate('astrolabe', { birth, currentTime, question: '核对' })).data as MethodDataMap['astrolabe'];
    const q = (await calculate('qizheng', { birth, currentTime, question: '核对' })).data as MethodDataMap['qizheng'];
    for (const [i, body] of bodies.entries()) {
      const point = d.points.find(x => x.id === body);
      assert.ok(point, body);
      western.push(arcseconds(longitude[i], point.longitude));
    }
    for (const [i, name] of stars.entries()) {
      const star = q.stars.find(x => x.key === name);
      assert.ok(star, name);
      chinese.push(arcseconds(longitude[i], star.longitude));
    }
  }
  for (const [method, differences] of [['西占', western], ['七政', chinese]] as const) {
    const mean = differences.reduce((s, x) => s + x) / differences.length;
    const max = Math.max(...differences);
    t.diagnostic(method + ' ' + differences.length + ' 个地心黄经样本，平均绝对差 ' + mean.toFixed(2) + ' 角秒，最大差 ' + max.toFixed(2) + ' 角秒');
    assert.ok(max < 10);
  }
});
