import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { packRepromptToken } from '../src/compact';
import {
  buildDivinationPayload,
  createRunesDraw,
  createYapaiDraw,
  type DivinationFormStateSnapshot,
} from '../src/app/components/divination/divination-form-helpers';
import { runesInput, yapaiInput } from '../src/schemas/divination';
import { generateJinkoujue } from '../src/systems/jinkoujue/chart';
import { analyzeJinkoujueEvidence } from '../src/systems/jinkoujue/evidence';
import { generateLiurenChart } from '../src/systems/liuren/chart';
import { analyzeLiurenEvidence } from '../src/systems/liuren/evidence';
import { castLiuyao } from '../src/systems/liuyao/cast';
import { generateLiuyaoChart } from '../src/systems/liuyao/chart';
import { buildLiuyaoEvidence } from '../src/systems/liuyao';
import { generateMeihuaChart } from '../src/systems/meihua/chart';
import { analyzeMeihuaEvidence } from '../src/systems/meihua/evidence';

const preReformIso = '1500-03-03T10:00:00.000Z';

test('R8-1: 小六壬 23 点后 00:00 口径新盘取庚申日，兼容旧版辛酉晚子日柱追问并拒绝篡改', async () => {
  const input = {
    question: '今晚事情如何？',
    divinationTime: '2026-06-15T15:30:00Z',
    xiaoliuren: { rule: 'common' as const, ziHourMode: '00:00' as const },
  };
  const current = await calculate('xiaoliuren', input);
  const currentData = current.data as {
    ganzhi: { year: string; month: string; day: string; hour: string };
  };
  assert.deepEqual(currentData.ganzhi, {
    year: '丙午',
    month: '甲午',
    day: '庚申',
    hour: '戊子',
  });

  const legacySnapshot = JSON.parse(JSON.stringify(currentData)) as typeof currentData;
  legacySnapshot.ganzhi.day = '辛酉';
  const legacyToken = await packRepromptToken({ ...current, data: legacySnapshot });
  const followed = await reprompt({
    method: 'xiaoliuren',
    repromptToken: legacyToken,
    question: '再细看过程',
  });
  assert.ok(followed.prompt.text.includes('【问题】'));

  const tampered = JSON.parse(JSON.stringify(legacySnapshot)) as typeof legacySnapshot;
  tampered.ganzhi.day = '壬戌';
  const tamperedToken = await packRepromptToken({ ...current, data: tampered });
  await assert.rejects(() => reprompt({
    method: 'xiaoliuren',
    repromptToken: tamperedToken,
    question: '再细看过程',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('R8-3: 1582 年前小六壬新盘统一采用外推格里历并兼容旧版混合儒略历存盘追问', async () => {
  const input = {
    question: '古历时刻推演',
    divinationTime: preReformIso,
    xiaoliuren: { rule: 'common' as const },
  };
  const current = await calculate('xiaoliuren', input);
  const currentData = current.data as {
    lunarMonth: number;
    lunarDay: number;
    hourIndex: number;
    ganzhi: { day: string };
    calculation: { stepsText: string };
    sequence: { hour: { name: string } };
    primary: { name: string };
  };
  assert.equal(currentData.lunarMonth, 1);
  assert.equal(currentData.lunarDay, 23);
  assert.equal(currentData.ganzhi.day, '戊寅');

  // a791a181 按儒略历 1500-03-03 18:00（农历二月初四、酉时/戊子日）推导：月2、日5、时14
  const legacyData = JSON.parse(JSON.stringify(currentData)) as {
    lunarMonth: number;
    lunarDay: number;
    ganzhi: { month: string; day: string; hour: string };
    calculation: {
      lunarMonth: number;
      lunarDay: number;
      hourNumber: number;
      monthCount: number;
      dayCount: number;
      hourCount: number;
      monthPalaceIndex: number;
      dayPalaceIndex: number;
      hourPalaceIndex: number;
    };
    sequence: { month: unknown; day: unknown; hour: unknown };
    primary: unknown;
    palaceOrder: Array<{ index: number }>;
  };
  legacyData.lunarMonth = 2;
  legacyData.lunarDay = 4;
  legacyData.ganzhi.month = '己卯';
  legacyData.ganzhi.day = '戊子';
  legacyData.ganzhi.hour = '辛酉';
  const byIdx = (idx: number) => legacyData.palaceOrder.find((p) => p.index === idx)!;
  Object.assign(legacyData.calculation, {
    lunarMonth: 2,
    lunarDay: 4,
    hourNumber: 10,
    monthCount: 2,
    dayCount: 5,
    hourCount: 14,
    monthPalaceIndex: 1,
    dayPalaceIndex: 4,
    hourPalaceIndex: 1,
  });
  legacyData.sequence = { month: byIdx(1), day: byIdx(4), hour: byIdx(1) };
  legacyData.primary = byIdx(1);

  const legacyToken = await packRepromptToken({ ...current, data: legacyData });
  const followed = await reprompt({
    method: 'xiaoliuren',
    repromptToken: legacyToken,
    question: '古历追问',
  });
  assert.ok(followed.prompt.text.includes('【问题】'));

  const tampered = JSON.parse(JSON.stringify(legacyData)) as typeof legacyData;
  tampered.ganzhi.day = '己丑';
  const tamperedToken = await packRepromptToken({ ...current, data: tampered });
  await assert.rejects(() => reprompt({
    method: 'xiaoliuren',
    repromptToken: tamperedToken,
    question: '古历追问',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('R8-2: 1582 年前大六壬、金口诀、六爻、梅花旧版儒略历存盘可通过追问校验且拒绝篡改', async () => {
  const preDate = new Date(preReformIso);

  // 1. 大六壬
  const currentLiuren = await calculate('liuren', { question: '古历大六壬', divinationTime: preReformIso });
  assert.equal((currentLiuren.data as { ganzhi: { day: string } }).ganzhi.day, '戊寅');
  const legacyLiurenChart = generateLiurenChart(preDate, undefined, { legacyCalendar: true });
  assert.equal(legacyLiurenChart.ganzhi.day, '戊子');
  const legacyLiurenToken = await packRepromptToken({
    ...currentLiuren,
    data: { ...legacyLiurenChart, evidenceAnalysis: analyzeLiurenEvidence(legacyLiurenChart) },
  });
  assert.ok((await reprompt({ method: 'liuren', repromptToken: legacyLiurenToken, question: '追问' })).prompt.text.includes('【问题】'));
  const tamperedLiurenToken = await packRepromptToken({
    ...currentLiuren,
    data: { ...legacyLiurenChart, ganzhi: { ...legacyLiurenChart.ganzhi, day: '己丑' }, evidenceAnalysis: analyzeLiurenEvidence(legacyLiurenChart) },
  });
  await assert.rejects(() => reprompt({ method: 'liuren', repromptToken: tamperedLiurenToken, question: '追问' }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

  // 2. 金口诀
  const currentJinkou = await calculate('jinkoujue', { question: '古历金口诀', divinationTime: preReformIso });
  assert.equal((currentJinkou.data as { ganzhi: { day: string } }).ganzhi.day, '戊寅');
  const legacyJinkouChart = generateJinkoujue({ method: 'time', customDate: preDate, legacyCalendar: true });
  assert.equal(legacyJinkouChart.ganzhi.day, '戊子');
  const legacyJinkouToken = await packRepromptToken({
    ...currentJinkou,
    data: { ...legacyJinkouChart, evidenceAnalysis: analyzeJinkoujueEvidence(legacyJinkouChart) },
  });
  assert.ok((await reprompt({ method: 'jinkoujue', repromptToken: legacyJinkouToken, question: '追问' })).prompt.text.includes('【问题】'));
  const tamperedJinkouToken = await packRepromptToken({
    ...currentJinkou,
    data: { ...legacyJinkouChart, ganzhi: { ...legacyJinkouChart.ganzhi, day: '己丑' }, evidenceAnalysis: analyzeJinkoujueEvidence(legacyJinkouChart) },
  });
  await assert.rejects(() => reprompt({ method: 'jinkoujue', repromptToken: tamperedJinkouToken, question: '追问' }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

  // 3. 六爻
  const currentLiuyao = await calculate('liuyao', { question: '古历六爻', divinationTime: preReformIso });
  assert.equal((currentLiuyao.data as { ganzhi: { day: string } }).ganzhi.day, '戊寅');
  const legacyLiuyaoChart = generateLiuyaoChart(preDate, castLiuyao(preDate.getTime()), 480, undefined, undefined, true);
  assert.equal(legacyLiuyaoChart.ganzhi.day, '戊子');
  const legacyLiuyaoToken = await packRepromptToken({
    ...currentLiuyao,
    data: { ...legacyLiuyaoChart, evidenceAnalysis: buildLiuyaoEvidence(legacyLiuyaoChart, { topic: 'general' }) },
  });
  assert.ok((await reprompt({ method: 'liuyao', repromptToken: legacyLiuyaoToken, question: '追问' })).prompt.text.includes('【问题】'));
  const tamperedLiuyaoToken = await packRepromptToken({
    ...currentLiuyao,
    data: { ...legacyLiuyaoChart, ganzhi: { ...legacyLiuyaoChart.ganzhi, day: '己丑' }, evidenceAnalysis: buildLiuyaoEvidence(legacyLiuyaoChart, { topic: 'general' }) },
  });
  await assert.rejects(() => reprompt({ method: 'liuyao', repromptToken: tamperedLiuyaoToken, question: '追问' }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

  // 4. 梅花
  const currentMeihua = await calculate('meihua', { question: '古历梅花', divinationTime: preReformIso });
  assert.equal((currentMeihua.data as { ganzhi: { day: string } }).ganzhi.day, '戊寅');
  const legacyMeihuaChart = generateMeihuaChart(preDate, undefined, undefined, true);
  assert.equal(legacyMeihuaChart.ganzhi.day, '戊子');
  const legacyMeihuaToken = await packRepromptToken({
    ...currentMeihua,
    data: { ...legacyMeihuaChart, evidenceAnalysis: analyzeMeihuaEvidence(legacyMeihuaChart) },
  });
  assert.ok((await reprompt({ method: 'meihua', repromptToken: legacyMeihuaToken, question: '追问' })).prompt.text.includes('【问题】'));
  const tamperedMeihuaToken = await packRepromptToken({
    ...currentMeihua,
    data: { ...legacyMeihuaChart, ganzhi: { ...legacyMeihuaChart.ganzhi, day: '己丑' }, evidenceAnalysis: analyzeMeihuaEvidence(legacyMeihuaChart) },
  });
  await assert.rejects(() => reprompt({ method: 'meihua', repromptToken: tamperedMeihuaToken, question: '追问' }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('R8-4: 卢恩与牙牌抽满时锁定完成时刻，修改问题不改时刻、重抽刷新时刻且追问一致', async (t) => {
  const t0 = '2026-08-24T15:59:59.000Z';
  const t1 = '2026-08-24T16:00:01.000Z';
  const t2 = '2026-08-25T16:00:01.000Z';
  t.mock.timers.enable({ apis: ['Date'], now: new Date(t0) });

  // 1. 卢恩
  const runesBase = {
    method: 'runes',
    question: '工作走向如何？',
    timeMode: 'current',
    liveNowDate: new Date(),
    runesSpread: 'three',
    runesThreeMode: 'time',
    runesAllowReversed: true,
    runesDrawMode: 'interactive',
    runesDrawnCards: [],
  } as DivinationFormStateSnapshot;
  const runeCards = [
    { id: 1, runeId: 'fehu', name: 'Fehu', position: '过去', reversed: false },
    { id: 2, runeId: 'uruz', name: 'Uruz', position: '现在', reversed: true },
    { id: 3, runeId: 'ansuz', name: 'Ansuz', position: '未来', reversed: false },
  ];
  const runesPartial = createRunesDraw('three', 'time', runeCards.slice(0, 2));
  assert.equal(runesPartial.runesDrawnAt, undefined);

  t.mock.timers.setTime(Date.parse(t1));
  const runesDone = { ...runesBase, ...createRunesDraw('three', 'time', runeCards) };
  const runesPayload = runesInput.parse(buildDivinationPayload(runesDone));
  assert.equal(runesPayload.currentTime, t1);
  const runesRes = await calculate('runes', runesPayload);
  assert.equal((runesRes.data as { timestamp: number }).timestamp, Date.parse(t1));

  t.mock.timers.setTime(Date.parse(t2));
  const runesEdited = runesInput.parse(buildDivinationPayload({ ...runesDone, question: '换一个问法' }));
  assert.equal(runesEdited.currentTime, t1);
  assert.deepEqual(runesEdited, { ...runesPayload, question: '换一个问法' });

  const runesReset = createRunesDraw('three', 'time', []);
  assert.equal(runesReset.runesDrawnAt, undefined);
  assert.equal(runesInput.parse(buildDivinationPayload({ ...runesDone, ...runesReset })).currentTime, undefined);

  const runesRedrawn = runesInput.parse(buildDivinationPayload({
    ...runesDone,
    ...createRunesDraw('three', 'time', runeCards),
  }));
  assert.equal(runesRedrawn.currentTime, t2);
  assert.ok((await reprompt({ method: 'runes', result: runesRes, question: '补充追问' })).prompt.text.includes('【问题】'));

  // 2. 牙牌
  t.mock.timers.setTime(Date.parse(t0));
  const yapaiBase = {
    method: 'yapai',
    question: '此事可成否？',
    timeMode: 'current',
    liveNowDate: new Date(),
    yapaiSpread: 'single-set',
    yapaiDrawMode: 'interactive',
    yapaiDrawnCards: [],
  } as DivinationFormStateSnapshot;
  const yapaiCards = [
    { id: 1, name: '天牌一' },
    { id: 2, name: '天牌二' },
    { id: 3, name: '地牌三' },
  ];
  const yapaiPartial = createYapaiDraw('single-set', yapaiCards.slice(0, 2));
  assert.equal(yapaiPartial.yapaiDrawnAt, undefined);

  t.mock.timers.setTime(Date.parse(t1));
  const yapaiDone = { ...yapaiBase, ...createYapaiDraw('single-set', yapaiCards) };
  const yapaiPayload = yapaiInput.parse(buildDivinationPayload(yapaiDone));
  assert.equal(yapaiPayload.currentTime, t1);
  const yapaiRes = await calculate('yapai', yapaiPayload);
  assert.equal((yapaiRes.data as { timestamp: number }).timestamp, Date.parse(t1));

  t.mock.timers.setTime(Date.parse(t2));
  const yapaiEdited = yapaiInput.parse(buildDivinationPayload({ ...yapaiDone, question: '再问细节' }));
  assert.equal(yapaiEdited.currentTime, t1);
  assert.deepEqual(yapaiEdited, { ...yapaiPayload, question: '再问细节' });

  const yapaiReset = createYapaiDraw('single-set', []);
  assert.equal(yapaiReset.yapaiDrawnAt, undefined);
  assert.equal(yapaiInput.parse(buildDivinationPayload({ ...yapaiDone, ...yapaiReset })).currentTime, undefined);

  const yapaiRedrawn = yapaiInput.parse(buildDivinationPayload({
    ...yapaiDone,
    ...createYapaiDraw('single-set', yapaiCards),
  }));
  assert.equal(yapaiRedrawn.currentTime, t2);
  assert.ok((await reprompt({ method: 'yapai', result: yapaiRes, question: '补充追问' })).prompt.text.includes('【问题】'));
});
