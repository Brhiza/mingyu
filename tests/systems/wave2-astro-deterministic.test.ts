import assert from 'node:assert/strict';
import test from 'node:test';
import { estimateHorarySymbolicTiming } from '../../src/systems/horary/perfection-render';
import { calculateHoraryData } from '../../src/systems/horary/chart';
import { renderHoraryPrompt } from '../../src/systems/horary/prompt';
import { calculateFirdaria, resolveFirdariaDates } from '../../src/systems/astrology/firdaria';
import { buildAstrolabeClassicalExtras, selectWindowLoosingOfBond } from '../../src/systems/astrolabe/natal-extras';
import { calculateAstrolabeIndependentData, renderAstrolabeIndependentData } from '../../src/systems/astrolabe';
import { astrolabeSynastryIndependent } from '../../src/systems/astrolabe-synastry';
import { resolveSaturnCycleWindow } from '../../src/systems/vedic/gochara-events';
import { vedic } from '../../src/systems/vedic';
import { qizheng } from '../../src/systems/qizheng';
import { suyao } from '../../src/systems/suyao';
import { humanDesign, julianDayToUtcIso } from '../../src/systems/human-design';
import { maya } from '../../src/systems/maya';
import { jdToUtcIso } from '../../src/systems/shared/julian-day';

test('horary: Lilly 3x3 象征应期、备用界表差值与全量星间相位排序', () => {
  const sym = estimateHorarySymbolicTiming(4, '2026-01-01T00:00:00.000Z', [
    { planet: 'mars', nameZh: '火星', signIndex: 0, angularity: 'angular' } as never,
    { planet: 'saturn', nameZh: '土星', signIndex: 1, angularity: 'cadent' } as never,
  ]);
  assert.equal(sym[0]?.unitZh, '天');
  assert.equal(sym[0]?.approxDate, '2026-01-05');
  assert.equal(sym[1]?.unitZh, '年');
  assert.equal(sym[1]?.approxDate, '2029-12-31');

  const chart = calculateHoraryData({
    divinationTime: '2026-03-15T08:00:00.000Z',
    horary: { latitude: 39.9, longitude: 116.4, timezone: 8, quesitedHouse: 7, houseSystem: 'regiomontanus' },
  });
  const prompt = renderHoraryPrompt(chart, '合作能成吗？', { schools: ['lilly'] }).text;
  assert.ok(!prompt.includes('互容接纳须另核'), '不应把备用界表互容核验甩给模型');
  assert.ok(!prompt.includes('折算天/周/月级节点'), '不应把象征应期折算甩给模型');
});

test('astrolabe: 法达公历起讫、ZR 窗口切片与古典几何补充', () => {
  const snap = calculateFirdaria('1990-05-15T04:00:00.000Z', '2026-03-01T00:00:00.000Z', true);
  assert.ok(snap);
  const dates = resolveFirdariaDates('1990-05-15T04:00:00.000Z', snap);
  assert.ok(dates && /^\d{4}-\d{2}-\d{2}$/.test(dates.majorStartDate) && /^\d{4}-\d{2}-\d{2}$/.test(dates.majorEndDate));
  assert.ok(dates.subStartDate && dates.subEndDate && dates.nextSubStartDate);

  const lbEvents = [
    { lbJumpDate: '2002-01-01' },
    { lbJumpDate: '2020-06-01' },
    { lbJumpDate: '2032-08-01' },
    { lbJumpDate: '2048-01-01' },
    { lbJumpDate: '2060-01-01' },
  ];
  const win = selectWindowLoosingOfBond(lbEvents, '2026-01-01', 1, 3);
  assert.equal(win.total, 5);
  assert.deepEqual(win.shown.map((e) => e.lbJumpDate), ['2020-06-01', '2032-08-01', '2048-01-01', '2060-01-01']);

  const extra = buildAstrolabeClassicalExtras(
    2451545,
    [
      { id: 'sun', name: '太阳', longitude: 10 },
      { id: 'moon', name: '月亮', longitude: 170 },
      { id: 'mercury', name: '水星', longitude: 15 },
      { id: 'venus', name: '金星', longitude: 300 },
      { id: 'mars', name: '火星', longitude: 210 },
      { id: 'jupiter', name: '木星', longitude: 30 },
      { id: 'saturn', name: '土星', longitude: 45 },
    ],
    [
      { id: 'asc', name: '上升', longitude: 90 },
      { id: 'mc', name: '天顶', longitude: 0 },
    ],
    true,
  );
  assert.ok(extra.includes('映点/反映点'));
});

test('astrolabe & synastry: 主宫定位链按题域动态选择与次级互容披露', async () => {
  const natal = await calculateAstrolabeIndependentData({
    birth: { year: 1992, month: 8, day: 10, hour: 14, minute: 30, latitude: 31.23, longitude: 121.47, timezone: 8 },
    flow: { reference: { kind: 'day', year: 2026, month: 3, day: 1 }, techniques: ['firdaria', 'zodiacal-releasing', 'astrocartography'] },
  });
  const compactHealth = renderAstrolabeIndependentData(natal, '我想看身体健康', {}).text;
  assert.ok(compactHealth.includes('第6宫主'), '健康问题应取第 6 宫主定位链');
  const text = renderAstrolabeIndependentData(natal, '我想看身体健康和上海发展机会', { schools: ['traditional', 'timing'] }).text;
  assert.ok(text.includes('公历区间：主限'));
  assert.ok(text.includes('ASC带'));
  assert.ok(text.includes('问及城市线距：上海'));

  const syn = await astrolabeSynastryIndependent({
    question: '我们合作怎么样？',
    person1: { year: 1992, month: 8, day: 10, hour: 14, minute: 30, latitude: 31.23, longitude: 121.47, timezone: 8 },
    person2: { year: 1990, month: 4, day: 22, hour: 9, minute: 15, latitude: 39.9, longitude: 116.4, timezone: 8 },
    options: { termsMode: 'ptolemaic' },
  });
  assert.ok(syn.prompt.text.includes('托勒密界') || syn.prompt.text.includes('全量'));
});

test('vedic: 三层大运公历区间、D2/D3/D30、Rashi Drishti 与按年缓存土星窗口', async () => {
  const win = resolveSaturnCycleWindow(Date.UTC(2026, 0, 1), 0, 11, 'sidereal:lahiri', true, false);
  assert.ok(win && win.startDate && win.endDate);

  const res = await vedic({
    question: '请全面看我的财富、健康与整体命盘',
    birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 0, latitude: 31.23, longitude: 121.47, timezone: 8 },
    referenceTime: '2026-03-01T00:00:00.000Z',
    prompt: { schools: ['parashari', 'jaimini', 'timing'], includeClassics: true },
  });
  assert.ok(res.prompt.text.includes('当前中运内三运（Pratyantardasha）起讫'));
  assert.ok(res.prompt.text.includes('D2二分盘'));
  assert.ok(res.prompt.text.includes('D30三十分盘'));
  assert.ok(res.prompt.text.includes('Rashi Drishti实算'));
  assert.ok(res.prompt.text.includes('Kakshya:'));
});

test('qizheng: 洞微交限公历年月、十干全量化曜与神煞落宫', async () => {
  const res = await qizheng({
    question: '今年事业运势如何？',
    birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 0, latitude: 31.23, longitude: 121.47, timezone: 8 },
    gender: 'male',
    flow: { kind: 'year', year: 2026 },
    prompt: { scope: 'yearly' },
  });
  assert.ok(res.prompt.text.includes('约'), '交限应附公历年月');
  assert.ok(res.prompt.text.includes('神煞落宫：'));
  assert.ok(res.prompt.text.includes('天暗(') && res.prompt.text.includes('天耗('));
});

test('suyao: 合盘乙方流年流月三九与截断计数披露', async () => {
  const res = await suyao({
    question: '本月合作如何？',
    person1: { year: 1992, month: 3, day: 12, hour: 10, minute: 0, latitude: 31.23, longitude: 121.47, timezone: 8 },
    person2: { year: 1991, month: 7, day: 20, hour: 8, minute: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
    targetDate: { year: 2026, month: 3, day: 25 },
  });
  assert.ok(res.prompt.text.includes('流年三九对照：'));
  assert.ok(res.prompt.text.includes('流月三九对照：'));
});

test('human-design: pre-1582 外推格里历统一、外行星回归叠加与换门/合图过境', async () => {
  const pre1582Jd = 2299150.5;
  assert.equal(julianDayToUtcIso(pre1582Jd), jdToUtcIso(pre1582Jd));

  const res = await humanDesign({
    question: '今年过境和土星回归会带来什么变化？',
    birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 0, latitude: 31.23, longitude: 121.47, timezone: 8 },
    birth2: { year: 1992, month: 8, day: 10, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
    referenceTime: '2026-03-01T00:00:00.000Z',
  });
  assert.ok(res.prompt.text.includes('（叠加：'));
  assert.ok(res.prompt.text.includes('换门节点：'));
  assert.ok(res.prompt.text.includes('合图叠加过境：'));
});

test('maya: 合盘乙方流年流日、流年×流日共鸣与波符余日', async () => {
  const res = await maya({
    question: '今年合作互动如何？',
    person1: { year: 1992, month: 8, day: 10 },
    person2: { year: 1990, month: 4, day: 22 },
    targetDate: { year: 2026, month: 3, day: 15 },
  });
  assert.ok(res.prompt.text.includes('乙方流年：'));
  assert.ok(res.prompt.text.includes('乙方流日合成：'));
  assert.ok(res.prompt.text.includes('流年×流日与本命：'));
  assert.ok(res.prompt.text.includes('波符/城堡余日'));
});
