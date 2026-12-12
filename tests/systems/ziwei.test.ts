import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, inputSchemas, reprompt } from '../../src/core';
import { lunar2057Warning } from '../../src/systems/birth-time';
import { STAR_BRIGHTNESS, STAR_BRIGHTNESS_METADATA } from '../../src/systems/ziwei/constants';
import { renderZiweiPrompt } from '../../src/systems/ziwei/prompt';
import * as starsApi from '../../src/systems/ziwei/stars';
import { getStarBrightness } from '../../src/systems/ziwei/stars';
import worker from '../../src/worker';
import {
  ziweiIndependent,
  calculateZiweiIndependentData,
  renderZiweiIndependentData,
  formatZiweiStarLabel,
  type ZiweiExactData,
} from '../../src/systems/ziwei';
import { formatSolarDate } from '../../src/systems/ziwei/calendar';
import { ziweiSynastryIndependent } from '../../src/systems/ziwei-synastry';
import { buildZiweiSynastryFlyingBalance } from '../../src/systems/ziwei-synastry-balance';
import {
  buildZiweiAstrolabe,
  buildZiweiHoroscope,
  getMutagensByStem,
  type HeavenlyStem,
  buildNatalPalaceRecords,
  resolveEffectivePalaceMajorStars,
  resolveFlowYearDoujunIndex,
  resolveHiddenCombinePalace,
  resolveHiddenCombinePalaceIndex,
  resolveZiYearDoujunIndex,
  AUXILIARY_STAR_BRIGHTNESS,
  buildZiweiHoroscopeOverlays,
  DECADAL_HOROSCOPE_STAR_NAMES,
  EARTHLY_BRANCHES,
  HEAVENLY_STEMS,
  YEARLY_HOROSCOPE_STAR_NAMES,
  type EarthlyBranch,
} from '../../src/systems/ziwei/index';
import { applyGlobalRulesToPayload, DEFAULT_GLOBAL_RULES, loadGlobalRules, normalizeGlobalRules, saveGlobalRules } from '../../src/web/web-settings';
import { GLOBAL_RULE_SECTIONS } from '../../src/web/web-settings-ui';
import { ZIWEI_QUESTION_TOPIC_MAP, ZIWEI_TOPIC_PALACE_HINTS, resolveZiweiFocusContext } from '../../src/systems/ziwei/rules-and-boundary';
import { buildZiweiTopicFocusBlock } from '../../src/systems/ziwei/topic-focus';
import {
  getYearSixtyCycle,
  CHANGSHENG_ORDER,
  KE_MAP,
  NAYIN_MAP,
  SHENG_MAP,
  SIXTY_CYCLE,
  STEM_WUXING,
  STEM_YINYANG,
  TEN_STAR_NAMES,
  getHourSixtyCycle,
  getLifeStage,
  getTenStar,
  getYearMonthGanZhi,
} from '../../src/systems/ganzhi-foundation';
import { webExamples } from '../../src/web/web-examples';
import {
  buildThreeTierMutagenOverlay,
  formatScopeFlying,
  formatScopeMutagens,
  locateScopeMutagens,
  buildZiweiStructureHighlights,
  buildZiweiFocusPalaceSummary,
  formatFeixingHighlights,
  formatNatalFlying,
  formatScopeFlyingHighlights,
  formatThreeTierMutagenOverlay,
  formatZiweiFocusPalaceSummary,
} from '../../src/systems/ziwei-flying';
import { locateCrossFlying } from '../../src/systems/ziwei-cross-flying';
import { evaluatePrimaryFlanks, type ZiweiPalace } from '../../src/systems/ziwei/topic-focus-helpers';
import { buildUnknownZiweiTopicComparison } from '../../src/systems/ziwei/unknown-prompt';
import {
  analyzeZiweiPatternRelations,
  detectZiweiPatterns,
  formatZiweiPatterns,
  ZIWEI_VERIFIED_PATTERN_RULE_COUNT,
  type ZiweiPatternPalace,
  type ZiweiPatternStar,
  formatZiweiPatternRelations,
} from '../../src/systems/ziwei-patterns';
import * as corroborationApi from '../../src/systems/bazi-ziwei-corroboration';
import { evaluateBaziZiweiCorroboration, evaluateBaziZiweiTiming, type FullZiweiPatternInput } from '../../src/systems/bazi-ziwei-corroboration';
import { evaluateZiweiSchoolAlgorithms } from '../../src/systems/school-algorithms/ziwei';
import { buildZiweiFlyingTrace, formatZiweiFlyingTrace } from '../../src/systems/ziwei/flying-trace';
import { buildZiweiReferenceHoroscope, createZiweiFlowClock, createZiweiHoroscopeSampler, formatRequestedFlowMonths } from '../../src/systems/ziwei/horoscope-range';
import { baziReverse } from '../../src/systems/bazi-reverse';
import { distillPromptForBrief, distillPromptForUser } from '../../src/prompt/prompt-profile';
import * as patternRelationsApi from '../../src/systems/ziwei-patterns-relations';
import { buildPillarFacts } from '../../src/systems/bazi/pillars';
import { calculateBaziShensha } from '../../src/systems/bazi/shensha';
import { calculateBaziFortune } from '../../src/systems/bazi/fortune';
import { calculateDecadalTimeline } from '../../src/systems/luck';
import { getSolarTermBoundaries } from '../../src/systems/calendar';
import { renderUnknownBaziPrompt } from '../../src/systems/bazi/unknown-prompt';
import * as corroborationFormatApi from '../../src/systems/bazi-ziwei-corroboration-format';
import * as chapterTrimmerApi from '../../src/systems/minglu/chapter-trimmer';
import * as fortuneTimelineApi from '../../src/systems/fortune/timeline';
import { determineUsefulGod } from '../../src/systems/bazi/useful-god';
import { buildNatalDirections, buildNatalPatterns } from '../../src/systems/bazi/natal-analysis';
import { buildPatternEvidence } from '../../src/systems/bazi/pattern-evidence';
import { ensureClimateRulesLoaded } from '../../src/systems/bazi/climate';

const climateRules = await ensureClimateRulesLoaded();

describe("ziwei", () => {
  const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } as const;
  const input = { question: '事业如何？', birth, gender: 'female', referenceTime: '2025-01-01T00:00:00Z', prompt: { scope: 'yearly', topic: 'career-wealth', schools: ['sanhe', 'sihua'] } } as const;


  test('六种运限、各主题和流派进入提示词', async () => {
    const layers = ['decadal', 'yearly', 'monthly', 'daily', 'hourly', 'age'] as const;
    for (const scope of layers) {
      const result = await calculate('ziwei', { ...input, prompt: { ...input.prompt, scope } });
      assert.equal(result.data.reference.layers[scope].palaceNames.length, 12);
      assert.match(result.prompt.text, /事业财运/); assert.match(result.prompt.text, /三合/); assert.match(result.prompt.text, /四化/);
    }
    const health = await calculate('ziwei', { ...input, prompt: { scope: 'origin', topic: 'health', schools: ['feixing'] } });
    assert.match(health.prompt.text, /疾厄宫/); assert.match(health.prompt.text, /医学诊断/); assert.doesNotMatch(health.prompt.text, /【运限】/);
    assert.match(health.prompt.text, /【本命宫干四化】/);
    for (const palace of health.data.natal.palaces) for (const item of palace.flyingTransformations) assert.ok(health.prompt.text.includes(`化${item.mutagen}${item.star}→${item.targetName}${item.targetBranch}宫`));
    const topics = inputSchemas['ziwei'].shape.prompt.unwrap().shape.topic.unwrap().options;
    for (const topic of topics) {
      const result = await calculate('ziwei', { ...input, prompt: { scope: 'origin', topic } });
      assert.doesNotMatch(result.prompt.text, /【主题】/);
      if (topic !== 'life') assert.match(result.prompt.text, /问事焦点：/);
      else assert.doesNotMatch(result.prompt.text, /问事焦点：/);
      assert.doesNotMatch(result.prompt.text, /undefined/);
    }
  });

  test('农历闰月、真太阳时、夏令时和非法出生资料明确处理', async () => {
    const lunar = await calculate('ziwei', { question: '问题', gender: 'female', birth: { ...birth, calendar: 'lunar', month: 4, day: 21 } });
    const solar = await calculate('ziwei', { question: '问题', gender: 'female', birth });
    assert.deepEqual(lunar.data.natal, solar.data.natal);
    const leap = await calculate('ziwei', { question: '问题', gender: 'female', birth: { ...birth, year: 2023, month: 2, day: 1, calendar: 'lunar', leapMonth: true } });
    assert.equal(leap.data.natal.solarDate, '2023-03-22'); assert.match(leap.data.natal.lunarDate, /闰二月/);
    const corrected = await calculate('ziwei', { question: '问题', gender: 'female', birth: { ...birth, timeStandard: 'true-solar', longitude: 87.6 } });
    assert.ok(corrected.data.basis.trueSolarCorrection); assert.notEqual(corrected.data.basis.correctedLocalDateTime, corrected.data.basis.localDateTime);
    const dstBirth = { year: 1990, month: 1, day: 15, clock: { kind: 'exact', hour: 8, minute: 0, second: 0 }, timeZoneId: 'America/New_York' };
    const dst = await calculate('ziwei', { question: '问题', gender: 'female', birth: dstBirth, referenceTime: '2025-07-15T16:00:00Z' });
    assert.equal(dst.data.basis.timezone, -5); assert.equal(dst.data.reference.timezone, -4); assert.equal(dst.data.reference.localDateTime, '2025-07-15T12:00:00');
    for (const invalid of [
      { ...input, birth: { ...birth, day: 32 } }, { ...input, prompt: { candidateIndex: 0 } },
      { ...input, birth: { ...birth, longitude: 100 } }, { ...input, birth: { ...birth, timeStandard: 'true-solar' } },
      { ...input, referenceTime: undefined, prompt: { scope: 'yearly' } }, { ...input, referenceTime: '1989-01-01T00:00:00Z' },
      { ...input, referenceTime: '2501-01-01T00:00:00Z' },
      { ...input, rules: { ageDivide: 'invalid' } },
    ]) await assert.rejects(() => calculate('ziwei', invalid));
  });

  test('隐式流日周月预设按出生地民用日期锚定，并保留显式锚点', async () => {
    const referenceTime = '2025-02-01T02:00:00Z';
    for (const zone of [{ timezone: -5 }, { timezone: undefined, timeZoneId: 'America/New_York' }]) {
      const source = { ...input, birth: { ...birth, ...zone }, referenceTime };
      const [week, month, explicit, current] = await Promise.all([
        calculate('ziwei', { ...source, dailyRange: { preset: 'week' } }),
        calculate('ziwei', { ...source, dailyRange: { preset: 'month' } }),
        calculate('ziwei', { ...source, dailyRange: { preset: 'week', anchorDate: '2025-02-01' } }),
        calculate('ziwei', { ...source, referenceTime: undefined, prompt: undefined, currentTime: referenceTime, dailyRange: { preset: 'week' } }),
      ]);
      assert.equal(week.data.dailyRange.anchorDate, '2025-01-31');
      assert.equal(week.data.dailyRange.startDate, '2025-01-31');
      assert.equal(week.data.dailyRange.endDate, '2025-02-06');
      assert.equal(week.data.dailySamples[0].timestamp, Date.parse('2025-01-31T17:00:00Z'));
      assert.equal(month.data.dailyRange.anchorDate, '2025-01-31');
      assert.equal(month.data.dailyRange.startDate, '2025-01-01');
      assert.equal(month.data.dailyRange.endDate, '2025-01-31');
      assert.equal(explicit.data.dailyRange.startDate, '2025-02-01');
      assert.deepEqual(current.data.dailyRange, week.data.dailyRange);
    }
    const summer = await calculate('ziwei', {
      ...input, birth: { ...birth, month: 1, timezone: undefined, timeZoneId: 'America/New_York' },
      referenceTime: '2025-07-01T04:30:00Z', dailyRange: { preset: 'week' },
    });
    assert.equal(summer.data.basis.timezone, -5);
    assert.equal(summer.data.dailyRange.startDate, '2025-07-01');
  });

  test('历表差异提示按晚子实际安星日判定', async () => {
    const source = { ...input, referenceTime: '2057-09-27T23:00:00+08:00', includeTimeline: true };
    const [forward, current, midnight, natal] = await Promise.all([
      calculate('ziwei', { ...source, rules: { dayDivide: 'forward' } }),
      calculate('ziwei', { ...source, rules: { dayDivide: 'current' } }),
      calculate('ziwei', { ...source, referenceTime: '2057-09-28T00:00:00+08:00' }),
      calculate('ziwei', { ...source, birth: { ...birth, year: 2057, month: 9, day: 27, clock: { ...birth.clock, hour: 23, minute: 0 } } }),
    ]);
    assert.equal(forward.data.reference.localDateTime, '2057-09-27T23:00:00');
    assert.equal(forward.data.reference.lunarDateWarning, lunar2057Warning);
    assert.ok(forward.data.limitations.includes(lunar2057Warning));
    assert.equal(current.data.reference.lunarDateWarning, undefined);
    assert.deepEqual(forward.data.reference.layers, midnight.data.reference.layers);
    assert.deepEqual(forward.data.reference.monthlyTimeline, midnight.data.reference.monthlyTimeline);
    assert.equal(natal.data.basis.effectiveDate, '2057-09-28');
    assert.ok(natal.data.limitations.includes(lunar2057Warning));
  });

  test('本命与运限保留晚子原始索引，以子时有效索引排盘', async () => {
    for (const dayDivide of ['forward', 'current'] as const) {
      const result = await calculate('ziwei', {
        question: '晚子时', gender: 'male',
        birth: { year: 2024, month: 2, day: 9, clock: { kind: 'exact', hour: 23, minute: 0, second: 0 }, timezone: 8 },
        referenceTime: '2024-02-09T23:30:00+08:00', rules: { dayDivide },
      });
      const { basis, natal, reference } = result.data;
      assert.equal(basis.timeIndex, 12);
      assert.equal(basis.effectiveTimeIndex, 0);
      assert.equal(natal.time, '晚子时');
      assert.equal(natal.timeRange, '23:00~00:00');
      assert.equal(natal.solarDate, dayDivide === 'forward' ? '2024-02-10' : '2024-02-09');
      assert.equal(reference.timeIndex, 12);
      assert.equal(reference.calculationIndex, 0);
      assert.equal(reference.lunarDate, natal.lunarDate);
    }
  });

  test('不同算法请求交错后结果稳定，保存追问核对盘面及输入', async () => {
    const first = await calculate('ziwei', input);
    await calculate('ziwei', { ...input, rules: { algorithm: 'zhongzhou', yearDivide: 'exact', horoscopeDivide: 'exact', dayDivide: 'current', fixLeap: false } });
    const repeated = await calculate('ziwei', input); assert.deepEqual(first.data, repeated.data);
    const saved = JSON.parse(JSON.stringify(first));
    const next = await reprompt({ method: 'ziwei', result: saved, question: '追问' });
    assert.match(next.prompt.text, /事业财运/); assert.match(next.prompt.text, /【运限】/);
    const changed = structuredClone(saved); changed.data.natal.palaces[0].majorStars[0].name = '伪造';
    await assert.rejects(() => reprompt({ method: 'ziwei', result: changed, question: '追问' }), /不一致/);
    const alteredFlight = structuredClone(saved); alteredFlight.data.natal.palaces[0].flyingTransformations[0].targetIndex = 99;
    await assert.rejects(() => reprompt({ method: 'ziwei', result: alteredFlight, question: '追问' }), /不一致/);
  });

  test('HTTP 与 MCP 使用独立紫微并复用结果', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'ziwei' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const response = await send('/api/calculate', { method: 'ziwei', input }); assert.equal(response.status, 200);
    const saved = await response.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ziwei', arguments: input } });
    assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
    assert.equal((await send('/api/prompt', { method: 'ziwei', result: saved, question: '追问' })).status, 200);
  });

  test('紫微运限支持逐宫飞化结构与全年十二流月时间线', async () => {
    const result = await calculate('ziwei', { ...input, includeTimeline: true });
    assert.equal(result.data.reference.layers.yearly.palaceFlying.length, 12);
    for (const item of result.data.reference.layers.yearly.palaceFlying) {
      assert.equal(item.transformations.length, 4);
    }
    assert.ok(result.data.reference.monthlyTimeline);
    assert.equal(result.data.reference.monthlyTimeline.length, 12);
    assert.match(result.prompt.text, /【流年十二流月时间线】/);
    assert.ok(result.data.reference.yearlyTimeline);
    assert.equal(result.data.reference.yearlyTimeline.length, 10);
    assert.match(result.prompt.text, /【当前大限十年流年时间线】/);
  });

  test('回归：太阴酉旺与太阳戌陷庙旺表修正、辅星亮度与来因宫呈现、高龄当前大限及童限标识', async () => {
    // P0 #3：太阴酉宫（index 7）为旺，太阳戌宫（index 8）为陷，且校勘元数据与引擎一致
    assert.equal(STAR_BRIGHTNESS.太阴[7], '旺');
    assert.equal(getStarBrightness('太阴', 7), '旺');
    assert.equal(STAR_BRIGHTNESS.太阳[8], '陷');
    assert.equal(getStarBrightness('太阳', 8), '陷');
    const taiyinCmp = STAR_BRIGHTNESS_METADATA.comparisons.find((c) => c.star === '太阴' && c.branch === '酉');
    const taiyangXuCmp = STAR_BRIGHTNESS_METADATA.comparisons.find((c) => c.star === '太阳' && c.branch === '戌');
    assert.equal(taiyinCmp?.engine, '旺');
    assert.equal(taiyangXuCmp?.engine, '陷');

    // P2 #22：【本命十二宫】展示辅星庙旺亮度与来因宫标记
    const natalResult = await calculate('ziwei', {
      question: '看看本命结构',
      birth,
      gender: 'female',
      prompt: { scope: 'origin' },
    });
    assert.match(natalResult.prompt.text, /来因宫/);
    assert.match(natalResult.prompt.text, /辅星[^\n]*(文昌|文曲|火星|铃星|擎羊|陀罗)(庙|旺|得|利|平|不得|陷)/);

    // P2 #22：高龄（虚岁 >= 82）压平大限仍包含当前大限标记（·当前）
    const elderResult = await calculate('ziwei', {
      question: '今年运势如何？',
      birth: { year: 1938, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'female',
      referenceTime: '2025-06-01T00:00:00Z',
    });
    assert.match(elderResult.prompt.text, /大限：[^\n]*·当前/);

    // P2 #23：童限阶段三代四化叠宫与飞化提示均标注“童限”而非“大限”
    const childResult = await calculate('ziwei', {
      question: '看看童限与流年',
      birth: { year: 2024, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'female',
      referenceTime: '2025-06-01T00:00:00Z',
      prompt: { scope: 'full', schools: ['feixing'] },
    });
    assert.equal(childResult.data.reference.decadalPeriod.kind, 'childhood');
    assert.match(childResult.prompt.text, /【童限宫名对应的本命宫干飞化】/);
    if (childResult.prompt.text.includes('三代四化叠宫引动')) {
      assert.match(childResult.prompt.text, /【三代四化叠宫引动（本命×童限×流年）】/);
    }

    // P2 #22：中性无性别盘（decadal.range 为 [0, 0]）不崩溃、不输出大限0–0岁且不调用运限解析
    const neutralData = structuredClone(natalResult.data);
    (neutralData.input as { gender: string }).gender = 'neutral';
    for (const p of neutralData.natal.palaces) {
      p.decadal.range = [0, 0];
    }
    const neutralPrompt = await renderZiweiPrompt(neutralData, '看看本命结构', {
      resolveCompactReference: async () => {
        throw new Error('中性盘不应触发运限解析');
      },
      formatRequestedFlowMonths: async () => '',
    }, { scope: 'origin' });
    assert.doesNotMatch(neutralPrompt.text, /大限0–0岁/);
    assert.doesNotMatch(neutralPrompt.text, /【运限动态与流年四化（压平精要）】/);
  });

  const baseBirth = {
    year: 1950,
    month: 5,
    day: 15,
    clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
    timezone: 8,
  };

  test('nominalAge = 121 时小限按 12 岁循环续行，大限仍落末限 [112, 121]', async () => {
    const [res1, res120, res121] = await Promise.all([
      calculate('ziwei', {
        question: '1岁运限',
        birth: baseBirth,
        gender: 'female',
        referenceTime: '1950-05-15T14:30:00+08:00',
      }),
      calculate('ziwei', {
        question: '120岁运限',
        birth: baseBirth,
        gender: 'female',
        referenceTime: '2069-05-15T14:30:00+08:00',
      }),
      calculate('ziwei', {
        question: '121岁运限',
        birth: baseBirth,
        gender: 'female',
        referenceTime: '2070-05-15T14:30:00+08:00',
      }),
    ]);

    assert.equal(res121.data.reference?.layers.age.nominalAge, 121);
    assert.equal(res121.data.reference?.layers.age.index, res1.data.reference?.layers.age.index);
    assert.equal(res121.data.reference?.layers.age.heavenlyStem, res1.data.reference?.layers.age.heavenlyStem);
    assert.equal(res121.data.reference?.layers.age.earthlyBranch, res1.data.reference?.layers.age.earthlyBranch);
    assert.deepEqual(res121.data.reference?.layers.age.palaceNames, res1.data.reference?.layers.age.palaceNames);
    assert.deepEqual(res121.data.reference?.layers.age.mutagen, res1.data.reference?.layers.age.mutagen);

    assert.equal(res121.data.reference?.layers.decadal.index, res120.data.reference?.layers.decadal.index);
    assert.equal(res121.data.reference?.layers.decadal.name, '大限');
    assert.deepEqual(res121.data.reference?.layers.decadal.stars, res120.data.reference?.layers.decadal.stars);
    assert.match(res121.prompt.text, /虚岁121/);
  });

  test('nominalAge = 125 时小限按 12 岁循环、大限按 120 岁循环，且支持 reprompt', async () => {
    const [res5, res125] = await Promise.all([
      calculate('ziwei', {
        question: '5岁运限',
        birth: baseBirth,
        gender: 'female',
        referenceTime: '1954-05-15T14:30:00+08:00',
      }),
      calculate('ziwei', {
        question: '125岁运限',
        birth: baseBirth,
        gender: 'female',
        referenceTime: '2074-05-15T14:30:00+08:00',
      }),
    ]);

    const layers5 = res5.data.reference!.layers;
    const layers125 = res125.data.reference!.layers;

    assert.equal(layers125.age.nominalAge, 125);
    assert.equal(layers125.age.index, layers5.age.index);
    assert.equal(layers125.age.heavenlyStem, layers5.age.heavenlyStem);
    assert.equal(layers125.age.earthlyBranch, layers5.age.earthlyBranch);
    assert.deepEqual(layers125.age.palaceNames, layers5.age.palaceNames);
    assert.deepEqual(layers125.age.mutagen, layers5.age.mutagen);

    assert.equal(layers125.decadal.index, layers5.decadal.index);
    assert.equal(layers125.decadal.name, '大限');
    assert.equal(layers125.decadal.heavenlyStem, layers5.decadal.heavenlyStem);
    assert.equal(layers125.decadal.earthlyBranch, layers5.decadal.earthlyBranch);
    assert.deepEqual(layers125.decadal.palaceNames, layers5.decadal.palaceNames);
    assert.deepEqual(layers125.decadal.mutagen, layers5.decadal.mutagen);
    assert.deepEqual(layers125.decadal.stars, layers5.decadal.stars);

    assert.ok(res125.data.limitations.every((line: string) => !line.includes('限 1 至 120 岁')));

    const saved = JSON.parse(JSON.stringify(res125));
    const followed = await reprompt({ method: 'ziwei', result: saved, question: '追问125岁大限与小限' });
    assert.match(followed.prompt.text, /虚岁125/);
    assert.match(followed.prompt.text, /大限：/);

    const tampered = structuredClone(saved);
    tampered.data.reference.layers.age.index = (tampered.data.reference.layers.age.index + 1) % 12;
    await assert.rejects(() => reprompt({ method: 'ziwei', result: tampered, question: '追问篡改' }), /不一致/);
  });

  test('除夕晚子仍为虚岁 1 岁，按生辰换岁时次年生日前也为 1 岁', async () => {
    // 1990-01-26 为除夕，23:30 与 23:45 在 dayDivide='forward' 下同步进入正月初一，应同为虚岁 1 岁而非误算 0 岁
    const sameEveNextYear = await calculate('ziwei', {
      question: '除夕晚子同岁验证',
      birth: {
        year: 1990,
        month: 1,
        day: 26,
        clock: { kind: 'exact', hour: 23, minute: 30, second: 0 },
        timezone: 8,
      },
      gender: 'female',
      rules: { dayDivide: 'forward' },
      referenceTime: '1990-01-26T23:45:00+08:00',
    });
    assert.equal(sameEveNextYear.data.reference?.layers.age.nominalAge, 1);

    const beforeBirthday = await calculate('ziwei', {
      question: '次年生日前虚岁',
      birth: {
        year: 1990,
        month: 1,
        day: 26,
        clock: { kind: 'exact', hour: 23, minute: 30, second: 0 },
        timezone: 8,
      },
      gender: 'female',
      rules: { dayDivide: 'forward', ageDivide: 'birthday' },
      referenceTime: '1991-01-20T12:00:00+08:00',
    });
    assert.equal(beforeBirthday.data.reference?.layers.age.nominalAge, 1);
  });

  test('ageDivide: birthday 在公历生日前虚岁减 1 并重算大小限，生日当天起与 normal 一致且支持 reprompt', async () => {
    const [normalBefore, birthdayBefore, birthdayOnDay, normalAge12] = await Promise.all([
      calculate('ziwei', {
        question: 'normal 生日前',
        birth: baseBirth,
        gender: 'female',
        referenceTime: '1962-05-14T14:30:00+08:00',
      }),
      calculate('ziwei', {
        question: 'birthday 生日前',
        birth: baseBirth,
        gender: 'female',
        rules: { ageDivide: 'birthday' },
        referenceTime: '1962-05-14T14:30:00+08:00',
      }),
      calculate('ziwei', {
        question: 'birthday 生日当天',
        birth: baseBirth,
        gender: 'female',
        rules: { ageDivide: 'birthday' },
        referenceTime: '1962-05-15T14:30:00+08:00',
      }),
      calculate('ziwei', {
        question: 'normal 12岁对照',
        birth: baseBirth,
        gender: 'female',
        referenceTime: '1961-05-15T14:30:00+08:00',
      }),
    ]);

    assert.equal(normalBefore.data.basis.rules.ageDivide, 'normal');
    assert.equal(normalBefore.data.reference?.layers.age.nominalAge, 13);

    assert.equal(birthdayBefore.data.basis.rules.ageDivide, 'birthday');
    assert.equal(birthdayBefore.data.reference?.layers.age.nominalAge, 12);
    assert.equal(birthdayBefore.data.reference?.layers.age.index, normalAge12.data.reference?.layers.age.index);
    assert.equal(birthdayBefore.data.reference?.layers.decadal.index, normalAge12.data.reference?.layers.decadal.index);
    assert.deepEqual(birthdayBefore.data.reference?.layers.decadal.stars, normalAge12.data.reference?.layers.decadal.stars);
    assert.ok(birthdayBefore.data.limitations.some((line: string) => line.includes('按生辰换岁口径')));
    assert.match(birthdayBefore.prompt.text, /虚岁12/);
    assert.match(birthdayBefore.prompt.text, /年龄分界=按生辰/);

    assert.equal(birthdayOnDay.data.reference?.layers.age.nominalAge, 13);
    assert.equal(birthdayOnDay.data.reference?.layers.age.index, normalBefore.data.reference?.layers.age.index);
    assert.equal(birthdayOnDay.data.reference?.layers.decadal.index, normalBefore.data.reference?.layers.decadal.index);

    const saved = JSON.parse(JSON.stringify(birthdayBefore));
    const followed = await reprompt({ method: 'ziwei', result: saved, question: '追问birthday口径运限' });
    assert.match(followed.prompt.text, /虚岁12/);
  });

  test('Layer 4: 古代 1–999 年补零日期格式与紫微流年排盘不崩溃', async () => {
    assert.equal(formatSolarDate({ year: 500, month: 6, day: 15 }), '0500-06-15');
    const res = await ziweiIndependent({
      birth: { year: 500, month: 6, day: 15, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: '0530-06-15T12:00:00+08:00',
      question: '看看流年',
    });
    assert.equal(res.data.basis.effectiveDate, '0500-06-15');
    assert.ok(res.prompt.text.includes('流年'));
  });

  test('Layer 4: 春节前阳历出生在流年总览中使用农历虚岁与正确大限区间年份', async () => {
    const res = await ziweiIndependent({
      birth: { year: 1990, month: 1, day: 15, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: '2023-06-01T12:00:00+08:00',
      question: '看看2023年运势',
    });
    assert.equal(res.data.reference?.layers.age.nominalAge, 35);
    assert.ok(res.prompt.text.includes('2023-2032年'));
    assert.ok(!res.prompt.text.includes('2024-2033年'));
  });

  test('Layer 4: 紫微合盘关系焦点区块同步识别 question 触发的子女宫飞忌', async () => {
    const res = await ziweiSynastryIndependent({
      person1: { name: '父', gender: 'male', birth: { year: 1985, month: 5, day: 15, calendar: 'solar', clock: { kind: 'exact', hour: 10, minute: 30, second: 0 }, timezone: 8 } },
      person2: { name: '子', gender: 'male', birth: { year: 2015, month: 8, day: 20, calendar: 'solar', clock: { kind: 'exact', hour: 14, minute: 0, second: 0 }, timezone: 8 } },
      relationship: 'general',
      question: '我和孩子的亲子关系怎么样？',
    });
    assert.ok(res.prompt.text.includes('子女') && (res.prompt.text.includes('化忌(太阳)') || res.prompt.text.includes('化忌(廉贞)')));
  });

  test('Layer 4: 紫微合盘 DST 00:xx 回退至前一日亥时备选时同步前退一日', async () => {
    const res = await ziweiSynastryIndependent({
      person1: { name: '甲', gender: 'male', birth: { year: 1990, month: 5, day: 15, calendar: 'solar', clock: { kind: 'exact', hour: 0, minute: 10, second: 0 }, timezone: 8 } },
      person2: { name: '乙', gender: 'female', birth: { year: 1991, month: 6, day: 15, calendar: 'solar', clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 } },
      question: '两人性格合盘',
    });
    // 1990-05-14 亥时命宫在卯（而非 1990-05-15 亥时）
    const dstSection = res.prompt.text.split('【时辰与夏令时提醒】')[1]?.split('【')[0] ?? '';
    assert.ok(dstSection.includes('退入亥时'));
    assert.ok(!dstSection.includes('命宫午[破军]'));
  });

  test('Layer 4: 紫微合盘无 referenceTime 时遵循 ageDivide: birthday 虚岁口径', async () => {
    const p1 = { name: '甲', gender: 'male' as const, birth: { year: 1993, month: 12, day: 20, calendar: 'solar' as const, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 }, timezone: 8 }, rules: { ageDivide: 'birthday' as const } };
    const p2 = { name: '乙', gender: 'female' as const, birth: { year: 1995, month: 6, day: 15, calendar: 'solar' as const, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 }, timezone: 8 } };
    const res = await ziweiSynastryIndependent({
      person1: p1,
      person2: p2,
      currentTime: '2026-06-15T12:00:00+08:00',
      question: '流年',
    });
    const decadalLine = res.prompt.text.split('【当前大限参考')[1]?.split('\n')[1] ?? '';
    assert.ok(decadalLine.includes('当前虚岁33岁'), `Expected 当前虚岁33岁 in: ${decadalLine}`);
  });
});

describe("ziwei engine", () => {
  test('自研紫微引擎：十四主星与十四辅星完整唯一，默认派与中州派规则准确区分', () => {
    const defaultChart = buildZiweiAstrolabe({
      solarDate: '1990-05-15',
      timeIndex: 7,
      gender: 'male',
      rules: { algorithm: 'default' },
    });
    const zhongzhouChart = buildZiweiAstrolabe({
      solarDate: '1990-05-15',
      timeIndex: 7,
      gender: 'male',
      rules: { algorithm: 'zhongzhou' },
    });

    const allMajors = defaultChart.palaces.flatMap((p) => p.majorStars.map((s) => s.name));
    const allMinors = defaultChart.palaces.flatMap((p) => p.minorStars.map((s) => s.name));
    assert.equal(allMajors.length, 14);
    assert.equal(new Set(allMajors).size, 14);
    assert.equal(allMinors.length, 14);
    assert.equal(new Set(allMinors).size, 14);

    const defaultAdj = new Set(defaultChart.palaces.flatMap((p) => p.adjectiveStars.map((s) => s.name)));
    const zhongzhouAdj = new Set(zhongzhouChart.palaces.flatMap((p) => p.adjectiveStars.map((s) => s.name)));
    assert.ok(defaultAdj.has('截路') && defaultAdj.has('空亡'));
    assert.ok(!defaultAdj.has('截空') && !defaultAdj.has('劫杀'));
    assert.ok(zhongzhouAdj.has('龙德') && zhongzhouAdj.has('截空') && zhongzhouAdj.has('劫杀') && zhongzhouAdj.has('大耗'));
    assert.ok(!zhongzhouAdj.has('截路') && !zhongzhouAdj.has('空亡'));

    // 1990 庚午年（阳年）未时男命：命宫戌(禄存)、年支午(破军)，中州派命主取年支
    assert.equal(defaultChart.earthlyBranchOfSoulPalace, '戌');
    assert.equal(defaultChart.soul, '禄存');
    assert.equal(zhongzhouChart.soul, '破军');
    assert.ok(defaultChart.palaces.some((p) => p.suiqian12 === '大耗'));
    assert.ok(zhongzhouChart.palaces.some((p) => p.suiqian12 === '岁破'));

    // 1991 辛未年（阴年）男命（阴男）：中州派天使天伤互换
    const yinMaleDefault = buildZiweiAstrolabe({ solarDate: '1991-06-15', timeIndex: 5, gender: 'male', rules: { algorithm: 'default' } });
    const yinMaleZhongzhou = buildZiweiAstrolabe({ solarDate: '1991-06-15', timeIndex: 5, gender: 'male', rules: { algorithm: 'zhongzhou' } });
    const findAdj = (chart: typeof yinMaleDefault, name: string) => chart.palaces.find((p) => p.adjectiveStars.some((s) => s.name === name))!.name;
    assert.equal(findAdj(yinMaleDefault, '天伤'), '仆役');
    assert.equal(findAdj(yinMaleDefault, '天使'), '疾厄');
    assert.equal(findAdj(yinMaleZhongzhou, '天伤'), '疾厄');
    assert.equal(findAdj(yinMaleZhongzhou, '天使'), '仆役');
  });

  test('自研紫微引擎：exact 口径按真实立春交节瞬时分界，与八字同源精确对齐', async () => {
    const beforeLichun = await calculate('ziwei', {
      question: '立春前',
      birth: { year: 2024, month: 2, day: 4, clock: { kind: 'exact', hour: 16, minute: 0, second: 0 }, timezone: 8 },
      gender: 'female',
      rules: { yearDivide: 'exact', horoscopeDivide: 'exact' },
    });
    const afterLichun = await calculate('ziwei', {
      question: '立春后',
      birth: { year: 2024, month: 2, day: 4, clock: { kind: 'exact', hour: 16, minute: 45, second: 0 }, timezone: 8 },
      gender: 'female',
      rules: { yearDivide: 'exact', horoscopeDivide: 'exact' },
    });

    assert.equal(beforeLichun.data.natal.chineseDate, '癸卯 乙丑 戊戌 庚申');
    assert.equal(afterLichun.data.natal.chineseDate, '甲辰 丙寅 戊戌 庚申');
  });

  test('立春换年时，农历月柱仍从农历年干起五虎遁', async () => {
    const before = { kind: 'exact', hour: 16, minute: 27, second: 6 } as const;
    const input = {
      question: '立春分界', gender: 'male',
      birth: { year: 2024, month: 2, day: 4, clock: before, timezone: 8 },
      rules: { yearDivide: 'exact', horoscopeDivide: 'normal' },
    } as const;
    const [beforeLichun, afterLichun] = await Promise.all([
      calculate('ziwei', input),
      calculate('ziwei', { ...input, birth: { ...input.birth, clock: { ...before, second: 7 } } }),
    ]);
    assert.equal(beforeLichun.data.natal.chineseDate, '癸卯 乙丑 戊戌 庚申');
    assert.equal(afterLichun.data.natal.chineseDate, '甲辰 乙丑 戊戌 庚申');
  });

  test('中州派流日及流时在闰月上半月接续常月实际天数', () => {
    const birth = { solarDate: '1990-02-01', timeIndex: 6, gender: 'male' } as const;
    const chart = buildZiweiAstrolabe({ ...birth, rules: { algorithm: 'zhongzhou', leapMonthMode: 'split-15' } });
    for (const { lastRegularDay, firstLeapDay, regularMonthDays } of [
      { lastRegularDay: '2017-07-22', firstLeapDay: '2017-07-23', regularMonthDays: 29 },
      { lastRegularDay: '2025-07-24', firstLeapDay: '2025-07-25', regularMonthDays: 30 },
    ]) {
      const previous = buildZiweiHoroscope(chart, lastRegularDay, 6);
      const leap = buildZiweiHoroscope(chart, firstLeapDay, 6);
      assert.match(leap.lunarDate, /闰六月初一/);
      assert.equal(leap.monthly.index, previous.monthly.index);
      assert.equal(leap.daily.index, (leap.monthly.index + regularMonthDays) % 12);
      assert.equal(leap.daily.index, (previous.daily.index + 1) % 12);
      assert.equal(leap.hourly.index, (previous.hourly.index + 1) % 12);
    }
    const fifteenth = buildZiweiHoroscope(chart, '2025-08-08', 6);
    const sixteenth = buildZiweiHoroscope(chart, '2025-08-09', 6);
    assert.equal(fifteenth.daily.index, (fifteenth.monthly.index + 30 + 14) % 12);
    assert.equal(sixteenth.daily.index, (sixteenth.monthly.index + 15) % 12);
    for (const rules of [{ algorithm: 'default' }, { algorithm: 'zhongzhou', leapMonthMode: 'same' }, { algorithm: 'zhongzhou', leapMonthMode: 'next' }] as const) {
      const otherChart = buildZiweiAstrolabe({ ...birth, rules });
      const leap = buildZiweiHoroscope(otherChart, '2025-07-25', 6);
      assert.equal(leap.daily.index, leap.monthly.index);
    }
  });

  test('引擎盘面保留显式四化表，运限继承且允许显式覆盖', () => {
    const rules = { mutagenSchool: 'zhongzhou' } as const;
    const chart = buildZiweiAstrolabe({ solarDate: '1990-02-01', timeIndex: 6, gender: 'male', rules, mutagenTable: 'zhanyan' });
    assert.equal(chart.rules.mutagenSchool, 'zhanyan');
    assert.equal(rules.mutagenSchool, 'zhongzhou');
    const flow = buildZiweiHoroscope(chart, '2020-06-01', 6);
    assert.deepEqual(flow.yearly.mutagen, ['太阳', '武曲', '天同', '天相']);
    const override = buildZiweiHoroscope(chart, '2020-06-01', 6, { mutagenTable: 'default' });
    assert.deepEqual(override.yearly.mutagen, ['太阳', '武曲', '太阴', '天同']);
  });

  test('自研紫微引擎：突破 1900–2100 限制，支持古代日期及 2101+ 十年流年时间线无截断', async () => {
    const ancient = buildZiweiAstrolabe({ solarDate: '1850-05-15', timeIndex: 6, gender: 'male' });
    assert.equal(ancient.zodiac, '狗');
    assert.equal(ancient.palaces.length, 12);
    const ancientHoro = buildZiweiHoroscope(ancient, '1880-05-15', 6);
    assert.equal(ancientHoro.age.nominalAge, 31);

    const future = await calculate('ziwei', {
      question: '2105 年流年如何？',
      birth: { year: 1995, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'female',
      referenceTime: '2105-05-15T06:00:00Z',
      includeTimeline: true,
    });
    const yearlyTimeline = future.data.reference!.yearlyTimeline!;
    assert.equal(yearlyTimeline.length, 10);
    const uniqueGanZhi = new Set(yearlyTimeline.map((item) => item.ganZhi));
    assert.equal(uniqueGanZhi.size, 10);
    assert.ok(yearlyTimeline.some((item) => item.solarYear === 2105 && item.isReferenceAge));
  });

  test('自研紫微引擎：完全无全局状态，多口径并发交叉调用互不干扰', async () => {
    const results = await Promise.all([
      calculate('ziwei', {
        question: '并发默认',
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
        gender: 'female',
        rules: { algorithm: 'default', yearDivide: 'normal' },
      }),
      calculate('ziwei', {
        question: '并发中州',
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
        gender: 'female',
        rules: { algorithm: 'zhongzhou', yearDivide: 'exact' },
      }),
      calculate('ziwei', {
        question: '并发默认对照',
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
        gender: 'female',
        rules: { algorithm: 'default', yearDivide: 'normal' },
      }),
    ]);
    assert.deepEqual(results[0].data.natal, results[2].data.natal);
    assert.notDeepEqual(results[0].data.natal.soul, results[1].data.natal.soul);
  });

  test('多流派四化表、闰月折算、三盘与月马扩展规则准确生效且支持追问', async () => {
    const birth = { year: 2023, month: 3, day: 22, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 }, timezone: 8 };
    // 2023-03-22 为农历闰二月初一：split-15 与 same 按二月，next 按三月
    const [splitChart, sameFalse, nextChart] = await Promise.all([
      calculate('ziwei', { question: '闰月分界', birth, gender: 'female', rules: { leapMonthMode: 'split-15' } }),
      calculate('ziwei', { question: '旧参数兼容', birth, gender: 'female', rules: { fixLeap: false } }),
      calculate('ziwei', { question: '闰月归下月', birth, gender: 'female', rules: { leapMonthMode: 'next' } }),
    ]);
    assert.equal(splitChart.data.natal.soulBranch, sameFalse.data.natal.soulBranch);
    assert.equal(sameFalse.data.basis.rules.leapMonthMode, 'same');
    assert.notEqual(nextChart.data.natal.soulBranch, splitChart.data.natal.soulBranch);
    assert.match(nextChart.prompt.text, /闰月按次月处理/);

    // 1990 庚午年：比较通行四化（庚：阳武阴同）、王亭之中州四化（庚：阳武府同）、占验四化（庚：阳武同相）、全书四化（庚：阳武阴同）、天府科四化（庚：阳武府同）
    const base1990 = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const [defM, zzM, zyM, qsM, tfM] = await Promise.all(['default', 'zhongzhou', 'zhanyan', 'quanshu', 'tianfu'].map((mutagenSchool) =>
      calculate('ziwei', { question: '四化流派', birth: base1990, gender: 'male', rules: { mutagenSchool: mutagenSchool as any } }),
    ));
    const findStarMutagen = (res: typeof defM, name: string) =>
      res.data.natal.palaces.flatMap((p: any) => [...p.majorStars, ...p.minorStars]).find((s: any) => s.name === name)?.mutagen;
    assert.equal(findStarMutagen(defM, '太阴'), '科');
    assert.equal(findStarMutagen(defM, '天同'), '忌');
    assert.equal(findStarMutagen(zzM, '天府'), '科');
    assert.equal(findStarMutagen(zzM, '天同'), '忌');
    assert.equal(findStarMutagen(zyM, '天同'), '科');
    assert.equal(findStarMutagen(zyM, '天相'), '忌');
    assert.equal(findStarMutagen(qsM, '太阴'), '科');
    assert.equal(findStarMutagen(qsM, '天同'), '忌');
    assert.equal(findStarMutagen(tfM, '天府'), '科');
    // 1988 戊辰与 1992 壬申：王亭之中州四化亦含戊贪阴阳机、壬梁紫府武
    const zhongzhouWu = buildZiweiAstrolabe({ solarDate: '1988-05-15', timeIndex: 6, gender: 'male', rules: { mutagenSchool: 'zhongzhou' } });
    const zhongzhouRen = buildZiweiAstrolabe({ solarDate: '1992-05-15', timeIndex: 6, gender: 'male', rules: { mutagenSchool: 'zhongzhou' } });
    const findDirectMutagen = (chart: typeof zhongzhouWu, name: string) =>
      chart.palaces.flatMap((p) => [...p.majorStars, ...p.minorStars]).find((s) => s.name === name)?.mutagen;
    assert.equal(findDirectMutagen(zhongzhouWu, '太阳'), '科');
    assert.equal(findDirectMutagen(zhongzhouRen, '天府'), '科');

    // 天地人三盘：地盘命宫落在原身宫地支，人盘命宫落在原福德宫地支
    const [heaven, earth, human] = await Promise.all(['heaven', 'earth', 'human'].map((plateType) =>
      calculate('ziwei', { question: '三盘校验', birth: base1990, gender: 'male', rules: { plateType: plateType as any } }),
    ));
    assert.equal(earth.data.natal.soulBranch, heaven.data.natal.bodyBranch);
    const fudeBranch = heaven.data.natal.palaces.find((p: any) => p.name === '福德')!.earthlyBranch;
    assert.equal(human.data.natal.soulBranch, fudeBranch);
    assert.match(earth.prompt.text, /地盘（身宫立极）/);
    assert.match(human.prompt.text, /人盘（福德立极）/);

    // 月马、北派及追问核对
    const [yearMa, monthMa, beipai] = await Promise.all([
      calculate('ziwei', { question: '年马', birth: base1990, gender: 'male', rules: { tianmaMode: 'year' } }),
      calculate('ziwei', { question: '月马', birth: base1990, gender: 'male', rules: { tianmaMode: 'month' } }),
      calculate('ziwei', {
        question: '北派飞星',
        birth: base1990,
        gender: 'male',
        referenceTime: '2025-05-15T06:00:00Z',
        rules: { algorithm: 'beipai' },
        prompt: { scope: 'yearly', schools: ['feixing'] },
      }),
    ]);
    const maBranch = (res: typeof yearMa) => res.data.natal.palaces.find((p: any) => p.minorStars.some((s: any) => s.name === '天马'))!.earthlyBranch;
    assert.equal(maBranch(yearMa), '申');
    assert.equal(maBranch(monthMa), '亥');
    assert.ok(beipai.data.natal.palaces.some((p: any) => p.adjectiveStars.some((s: any) => s.name === '截空')));
    assert.match(beipai.prompt.text, /生年四化叠自化：/);
    assert.match(beipai.prompt.text, /流年重点引动/);

    const saved = JSON.parse(JSON.stringify(beipai));
    const follow = await reprompt({ method: 'ziwei', result: saved, question: '继续看流年飞化' });
    assert.match(follow.prompt.text, /北派安星/);
  });

  test('流派设置的选项均能通过存储校验，未知值回退到默认值', () => {
    for (const section of GLOBAL_RULE_SECTIONS) {
      for (const field of section.fields) {
        if (field.kind !== 'select') continue;
        const normalize = (value: string) => {
          const rules = normalizeGlobalRules({ [field.group]: { [field.key]: value } });
          return (rules[field.group] as Record<string, unknown>)[field.key];
        };
        for (const { value } of field.options) {
          assert.equal(normalize(value), value, field.id);
        }
        const defaults = DEFAULT_GLOBAL_RULES[field.group] as Record<string, unknown>;
        assert.equal(normalize('__unknown__'), defaults[field.key], field.id);
      }
    }
  });

  test('排盘与起卦偏好口径完整接入紫微扩展规则与旧缓存平滑迁移', async () => {
    const prevWindow = (globalThis as Record<string, unknown>).window;
    const prevStorage = (globalThis as Record<string, unknown>).localStorage;
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => (map.has(k) ? (map.get(k) ?? null) : null),
      setItem: (k: string, v: string) => { map.set(k, String(v)); },
      removeItem: (k: string) => { map.delete(k); },
    };
    (globalThis as Record<string, unknown>).localStorage = storage;
    (globalThis as Record<string, unknown>).window = { localStorage: storage, dispatchEvent: () => true };

    try {
      // 1. UI 描述符覆盖所有新字段
      const fieldIds = new Set(GLOBAL_RULE_SECTIONS.flatMap((s) => s.fields.map((f) => f.id)));
      for (const id of ['gs-ziwei-algorithm', 'gs-ziwei-mutagenSchool', 'gs-ziwei-leapMonthMode', 'gs-ziwei-plateType', 'gs-ziwei-tianmaMode']) {
        assert.ok(fieldIds.has(id), id);
      }

      // 2. 旧版 fixLeap: false 自动迁移成 leapMonthMode: 'same'
      storage.setItem('mingyu:global-rules:v1', JSON.stringify({ ziwei: { fixLeap: false } }));
      const migrated = loadGlobalRules();
      assert.equal(migrated.ziwei.leapMonthMode, 'same');

      // 3. 保存多流派偏好并注入各类紫微接口
      const custom = structuredClone(DEFAULT_GLOBAL_RULES);
      custom.ziwei.algorithm = 'beipai';
      custom.ziwei.mutagenSchool = 'zhongzhou';
      custom.ziwei.leapMonthMode = 'next';
      custom.ziwei.plateType = 'earth';
      custom.ziwei.tianmaMode = 'month';
      saveGlobalRules(custom);

      const baseBirth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
      const injectedZiwei = applyGlobalRulesToPayload('ziwei', { question: '测试', birth: baseBirth, gender: 'male' }, false) as any;
      assert.deepEqual(injectedZiwei.rules, {
        algorithm: 'beipai',
        mutagenSchool: 'zhongzhou',
        leapMonthMode: 'next',
        plateType: 'earth',
        tianmaMode: 'month',
      });

      const calculated = await calculate('ziwei', injectedZiwei);
      assert.equal(calculated.data.basis.rules.mutagenSchool, 'zhongzhou');
      assert.equal(calculated.data.basis.rules.plateType, 'earth');
      assert.equal(calculated.data.basis.rules.tianmaMode, 'month');

      const injectedSynastry = applyGlobalRulesToPayload('ziwei-synastry', {
        question: '合盘',
        person1: { birth: baseBirth, gender: 'female' },
        person2: { birth: baseBirth, gender: 'male', rules: { plateType: 'heaven' } },
      }, false) as any;
      assert.equal(injectedSynastry.person1.rules.plateType, 'earth');
      assert.equal(injectedSynastry.person2.rules.plateType, 'heaven'); // 显式传入不被覆盖

      const injectedBaziZiwei = applyGlobalRulesToPayload('bazi-ziwei', { question: '合参', birth: baseBirth, gender: 'male' }, false) as any;
      assert.equal(injectedBaziZiwei.ziweiRules.mutagenSchool, 'zhongzhou');

      const injectedInstant = applyGlobalRulesToPayload('instant', { type: 'ziwei', question: '即时' }, false) as any;
      assert.equal(injectedInstant.ziweiAlgorithm, 'beipai');

      // 4. 恢复默认后保持零注入
      saveGlobalRules(structuredClone(DEFAULT_GLOBAL_RULES));
      const clean = applyGlobalRulesToPayload('ziwei', { question: '默认', birth: baseBirth, gender: 'male' }, false) as any;
      assert.equal(clean.rules, undefined);
    } finally {
      if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = prevWindow;
      if (prevStorage === undefined) delete (globalThis as Record<string, unknown>).localStorage;
      else (globalThis as Record<string, unknown>).localStorage = prevStorage;
    }
  });

  const BASE_BIRTH = {
    year: 1990,
    month: 5,
    day: 15,
    clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
    timezone: 8,
  };

  const FIXED_NOW = '2026-09-20T12:00:00+08:00';

  test('ZIWEI_QUESTION_TOPIC_MAP 覆盖全部 11 类非通用 QuestionTopic，hints 含 social/growth/talent 且通用主题返回空串', async () => {
    const expectedKeys = [
      'ganqing', 'caifu', 'shiye', 'guaishen', 'academic',
      'family', 'house', 'travel', 'litigation', 'social', 'decision',
    ] as const;
    for (const key of expectedKeys) {
      assert.ok(ZIWEI_QUESTION_TOPIC_MAP[key], `缺少映射: ${key}`);
    }
    assert.equal(ZIWEI_QUESTION_TOPIC_MAP.travel, 'settle-relocate');
    assert.equal(ZIWEI_QUESTION_TOPIC_MAP.litigation, 'social');
    assert.equal(ZIWEI_QUESTION_TOPIC_MAP.social, 'social');
    assert.equal(ZIWEI_QUESTION_TOPIC_MAP.decision, 'growth');

    assert.deepEqual(ZIWEI_TOPIC_PALACE_HINTS.social, ['仆役', '迁移', '兄弟']);
    assert.ok(ZIWEI_TOPIC_PALACE_HINTS.growth?.length);
    assert.ok(ZIWEI_TOPIC_PALACE_HINTS.talent?.length);

    const exact = await calculateZiweiIndependentData({
      birth: BASE_BIRTH,
      gender: 'male',
      referenceTime: FIXED_NOW,
    });
    assert.equal('unknown' in exact, false);
    if ('unknown' in exact) return;

    for (const genericTopic of ['life', 'destiny', 'chat', 'recent'] as const) {
      assert.equal(
        buildZiweiTopicFocusBlock({ data: exact, question: '整体命盘运势如何？', focusTopic: genericTopic }),
        '',
        `${genericTopic} 在无细分问题时必须返回空串`,
      );
    }

    // 通用盘 renderZiweiIndependentData 与 minglu 总览不注入问事专轴聚焦块
    const genericPrompt = await renderZiweiIndependentData(exact, '请帮我整体看一下命盘');
    assert.doesNotMatch(genericPrompt.text, /【问事专轴聚焦/);

    const ml = await calculate('minglu', { ...webExamples.minglu, currentTime: FIXED_NOW });
    assert.doesNotMatch(ml.prompt.text, /【问事专轴聚焦/);
    assert.ok(ml.prompt.text.length <= 2900, `minglu 长度异常: ${ml.prompt.text.length}`);

    // 即使 minglu 带明确领域问题，compact 前三块裁剪也不受影响
    const mlCareer = await calculate('minglu', {
      ...webExamples.minglu,
      question: '今年事业晋升如何？',
      currentTime: FIXED_NOW,
    });
    assert.doesNotMatch(mlCareer.prompt.text, /【问事专轴聚焦/);
  });

  test('紫微专轴按问句选宫并保留空宫借星、三方四正及宫干飞化', async () => {
    // 1. 隐式问事（不传 prompt.topic）验证各新增与核心主题识别与位置
    const cases = [
      { q: '今年打算搬到外地定居或出国迁移怎么样？', header: '【问事专轴聚焦·定居出行】', primary: '主宫迁移' },
      { q: '近期理财投资和正偏财运怎么样？', header: '【问事专轴聚焦·财运投资】', primary: '主宫财帛' },
      { q: '最近身体调养需要注意哪些方面？', header: '【问事专轴聚焦·健康养护】', primary: '主宫疾厄' },
    ] as const;

    for (const item of cases) {
      const res = await calculate('ziwei', {
        birth: BASE_BIRTH,
        gender: 'female',
        referenceTime: FIXED_NOW,
        question: item.q,
      });
      const text = res.prompt.text;
      assert.ok(text.includes(item.header), `未包含 ${item.header}：${item.q}`);
      assert.ok(text.includes(item.primary), `未包含 ${item.primary}：${item.q}`);
      const relIdx = text.indexOf('【格局叠合与成败制衡关系】');
      const focusIdx = text.indexOf(item.header);
      assert.ok(relIdx >= 0 && focusIdx > relIdx, '专轴聚焦块必须位于【格局叠合与成败制衡关系】之后');
      assert.match(text, /三方四正：吉\[[^\]]+\] vs 煞忌\[[^\]]+\]/);
      assert.match(text, /离心自化：/);
      assert.match(text, /忌冲：/);
      assert.match(text, /运限引动：大限.+叠.+；流年.+叠/);
    }

    // 2. 空宫借星校验（1994-09-25 16:40 女命命宫空宫借迁移武曲贪狼）
    const emptyRes = await calculate('ziwei', {
      birth: { year: 1994, month: 9, day: 25, clock: { kind: 'exact', hour: 16, minute: 40, second: 0 }, timezone: 8 },
      gender: 'female',
      referenceTime: FIXED_NOW,
      prompt: { topic: 'talent' },
      question: '个人天赋优势在哪里？',
    });
    assert.match(emptyRes.prompt.text, /【问事专轴聚焦·天赋优势】[\s\S]*主宫命宫\([^)]+\)：空宫\(借对宫迁移/);

    // 3. mutagenSchool 差异（寻找庚干主宫，校验 default=阴 vs zhongzhou=府 vs zhanyan=相）
    const baseChart = await calculateZiweiIndependentData({
      birth: BASE_BIRTH,
      gender: 'male',
      referenceTime: FIXED_NOW,
    });
    assert.equal('unknown' in baseChart, false);
    if ('unknown' in baseChart) return;
    const gengPalace = baseChart.natal.palaces.find((p) => p.heavenlyStem === '庚');
    assert.ok(gengPalace, '应存在庚干宫位');

    const zhanyanChart = await calculateZiweiIndependentData({
      birth: BASE_BIRTH,
      gender: 'male',
      referenceTime: FIXED_NOW,
      rules: { mutagenSchool: 'zhanyan' },
    });
    assert.equal('unknown' in zhanyanChart, false);
    if ('unknown' in zhanyanChart) return;

    // 选一个主宫恰为庚干的主题，或在 1990-05-15 盘中找主宫命中庚干的主题验证不同流派四化表
    const topicByPalace: Record<string, Parameters<typeof buildZiweiTopicFocusBlock>[0]['focusTopic']> = {
      命宫: 'growth',
      夫妻: 'relationship',
      子女: 'children',
      财帛: 'investment-partnership',
      疾厄: 'health',
      迁移: 'settle-relocate',
      仆役: 'social',
      官禄: 'career-wealth',
      田宅: 'home-move',
      福德: 'emotion',
      父母: 'family',
    };
    const gengTopic = topicByPalace[gengPalace.name];
    if (gengTopic) {
      const defBlock = buildZiweiTopicFocusBlock({ data: baseChart, question: '', focusTopic: gengTopic });
      const zhaBlock = buildZiweiTopicFocusBlock({ data: zhanyanChart, question: '', focusTopic: gengTopic });
      const [, , defKe, defJi] = getMutagensByStem('庚', 'default');
      const [, , zhaKe, zhaJi] = getMutagensByStem('庚', 'zhanyan');
      assert.ok(defBlock.includes(`科${defKe}`) && defBlock.includes(`忌${defJi}`));
      assert.ok(zhaBlock.includes(`科${zhaKe}`) && zhaBlock.includes(`忌${zhaJi}`));
      assert.notEqual(defBlock, zhaBlock);
    }
  });

  test('无 reference 但有 referenceTime 时轻算虚岁大限与近3年禄忌引动，且严格执行未成年人护栏', async () => {
    // 1. 无 reference、有 referenceTime
    const noRefData = await calculateZiweiIndependentData({
      birth: BASE_BIRTH,
      gender: 'male',
    });
    assert.equal('unknown' in noRefData, false);
    if ('unknown' in noRefData) return;
    assert.equal(noRefData.reference, null);

    const block = buildZiweiTopicFocusBlock({
      data: noRefData,
      question: '未来几年事业发展怎么样？',
      focusTopic: 'career-wealth',
      referenceTime: FIXED_NOW,
    });
    assert.match(block, /运限引动：虚岁37岁/);
    assert.match(block, new RegExp(`近3年禄忌\\[${getYearSixtyCycle(2026) ? '2026' : ''}`));
    for (const y of [2026, 2027, 2028]) {
      assert.ok(block.includes(`${y}${getYearSixtyCycle(y)}`), `应包含近3年 ${y}`);
    }

    // 2. 未成年人护栏：即使提问或指定 relationship，也不输出婚恋与夫妻宫词
    const minorData = await calculateZiweiIndependentData({
      birth: { year: 2018, month: 4, day: 10, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
      gender: 'female',
      referenceTime: FIXED_NOW,
    });
    assert.equal('unknown' in minorData, false);
    if ('unknown' in minorData) return;

    const { focusTopic } = resolveZiweiFocusContext('孩子将来感情婚姻怎么样？', { topic: 'relationship' }, true);
    assert.equal(focusTopic, 'growth');

    const minorBlock = buildZiweiTopicFocusBlock({
      data: minorData,
      question: '孩子将来感情婚姻怎么样？',
      focusTopic: 'relationship',
      isMinor: true,
      referenceTime: FIXED_NOW,
    });
    assert.match(minorBlock, /【问事专轴聚焦·成长课题】/);
    assert.doesNotMatch(minorBlock, /婚恋|夫妻|桃花/);

    const minorPrompt = await renderZiweiIndependentData(minorData, '孩子未来感情与学业？', { topic: 'relationship' }, undefined, undefined, FIXED_NOW);
    const minorBody = minorPrompt.text.split('【问题】')[0] ?? '';
    assert.doesNotMatch(minorBody, /婚恋|（幼童跳过）/);
    assert.match(minorBody, /【问事专轴聚焦·成长课题】/);
    const minorFocusSection = minorBody.split('【问事专轴聚焦·成长课题】')[1]?.split('\n\n【')[0] ?? '';
    assert.doesNotMatch(minorFocusSection, /婚恋|夫妻|桃花/);
  });
});

describe("ziwei flow mutagen", () => {
  const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } as const;
  const input = { question: '流年如何？', birth, gender: 'male', referenceTime: '2025-05-15T04:00:00Z', prompt: { scope: 'yearly', schools: ['sihua'] } } as const;
  const stemStars: Record<string, string[]> = {
    甲: ['廉贞', '破军', '武曲', '太阳'], 乙: ['天机', '天梁', '紫微', '太阴'], 丙: ['天同', '天机', '文昌', '廉贞'],
    丁: ['太阴', '天同', '天机', '巨门'], 戊: ['贪狼', '太阴', '右弼', '天机'], 己: ['武曲', '贪狼', '天梁', '文曲'],
    庚: ['太阳', '武曲', '太阴', '天同'], 辛: ['巨门', '太阳', '文曲', '文昌'], 壬: ['天梁', '紫微', '左辅', '武曲'], 癸: ['破军', '巨门', '太阴', '贪狼'],
  };

  test('重排本命宫后，三代叠忌仍冲同一物理对宫', async () => {
    const { data: { natal, reference } } = await calculate('ziwei', {
      ...input,
      birth: { ...birth, year: 1992, month: 8, day: 15, clock: { ...birth.clock, hour: 10 } },
      referenceTime: '2026-06-15T10:00:00+08:00',
    });
    const { decadal, yearly } = reference.layers;
    const overlay = buildThreeTierMutagenOverlay(natal.palaces, decadal.mutagenPlacements, yearly.mutagenPlacements);
    const hit = overlay.find((item) => item.label === '双忌叠冲' && item.natalPalace === '官禄');
    assert.equal(hit?.oppositeNatalPalace, '夫妻');
    assert.deepEqual(buildThreeTierMutagenOverlay([...natal.palaces].reverse(), decadal.mutagenPlacements, yearly.mutagenPlacements), overlay);
  });

  test('六个运限的四化按实际本命星曜及动态宫名定位', async () => {
    const seen = new Set<string>();
    for (let year = 2020; year <= 2029; year++) for (const algorithm of ['default', 'zhongzhou'] as const) {
      const result = await calculate('ziwei', { ...input, referenceTime: `${year}-05-15T04:00:00Z`, gender: year % 2 ? 'male' : 'female', rules: { algorithm } });
      const { natal, reference } = result.data;
      seen.add(reference.layers.yearly.heavenlyStem);
      for (const [scope, layer] of Object.entries(reference.layers)) {
        assert.deepEqual(layer.mutagen, stemStars[layer.heavenlyStem], `${year}/${algorithm}/${scope}`);
        assert.deepEqual(layer.mutagenPlacements.map((item) => item.mutagen), ['禄', '权', '科', '忌']);
        for (const item of layer.mutagenPlacements) {
          const matches = natal.palaces.filter((palace) => [...palace.majorStars, ...palace.minorStars].some((star) => star.name === item.star));
          assert.equal(matches.length, 1, `${year}/${scope}/${item.star}`);
          assert.deepEqual([item.targetIndex, item.natalPalace, item.targetBranch, item.scopePalace], [matches[0].index, matches[0].name, matches[0].earthlyBranch, layer.palaceNames[matches[0].index]]);
        }
      }
      assert.ok(result.prompt.text.includes(formatScopeMutagens(reference.layers.yearly.mutagenPlacements, '流年')));
      assert.doesNotMatch(result.prompt.text, /大限：/);
    }
    assert.equal(seen.size, 10);
    const known = await calculate('ziwei', input);
    assert.deepEqual(known.data.reference.layers.yearly.mutagenPlacements.map(({ mutagen, star, natalPalace, targetBranch, scopePalace }) => [mutagen, star, natalPalace, targetBranch, scopePalace]), [
      ['禄', '天机', '兄弟', '酉', '官禄'], ['权', '天梁', '父母', '亥', '迁移'], ['科', '紫微', '命宫', '戌', '仆役'], ['忌', '太阴', '子女', '未', '福德'],
    ]);
    const natal = await reprompt({ method: 'ziwei', result: known, question: '只看本命', prompt: { scope: 'origin' } });
    assert.doesNotMatch(natal.prompt.text, /【运限】|该运限/);
  });

  test('出生候选与八字紫微合参保留各自运限四化，追问核对结果', async () => {
    const uncertain = await calculate('ziwei', { ...input, birth: { ...birth, clock: { kind: 'unknown' } } });
    assert.ok('unknown' in uncertain.data);
    for (const candidate of uncertain.data.unknown.candidates) {
      const placement = candidate.chart.reference!.layers.yearly.mutagenPlacements;
      assert.ok(uncertain.prompt.text.includes(formatScopeMutagens(placement)));
    }
    const combined = await calculate('bazi-ziwei', { ...input, prompt: { topic: 'timing' } });
    const ref = combined.data.charts.ziwei.reference!;
    assert.ok(combined.prompt.text.includes(formatScopeMutagens(ref.layers.decadal.mutagenPlacements)));
    assert.ok(combined.prompt.text.includes(formatScopeMutagens(ref.layers.yearly.mutagenPlacements)));
    const follow = await reprompt({ method: 'bazi-ziwei', result: combined, question: '继续问' });
    assert.ok(follow.prompt.text.includes(formatScopeMutagens(ref.layers.yearly.mutagenPlacements)));
    const tampered = structuredClone(combined); tampered.data.charts.ziwei.reference!.layers.yearly.mutagenPlacements[0].scopePalace = '伪造';
    await assert.rejects(() => reprompt({ method: 'bazi-ziwei', result: tampered, question: '继续问' }), /不一致/);
  });

  test('缺少或重复化星明确拒绝，HTTP 与 MCP 返回相同定位', async () => {
    assert.throws(() => locateScopeMutagens([], { name: '流年', heavenlyStem: '甲', mutagen: ['廉贞', '破军', '武曲', '太阳'], palaceNames: Array(12).fill('命宫') }), /落宫无法确认/);
    const duplicate = [{ index: 0, name: '命宫', earthlyBranch: '子', majorStars: [{ name: '廉贞' }], minorStars: [] }, { index: 1, name: '兄弟', earthlyBranch: '丑', majorStars: [{ name: '廉贞' }], minorStars: [] }];
    assert.throws(() => locateScopeMutagens(duplicate, { name: '流年', heavenlyStem: '甲', mutagen: ['廉贞', '破军', '武曲', '太阳'], palaceNames: Array(12).fill('命宫') }), /落宫无法确认/);
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'ziwei' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const http = await send('/api/calculate', { method: 'ziwei', input }); assert.equal(http.status, 200);
    const a: any = await http.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ziwei', arguments: input } }); assert.equal(mcp.status, 200);
    const b: any = await mcp.json();
    assert.deepEqual(a.data.reference.layers.yearly.mutagenPlacements, b.result.structuredContent.data.reference.layers.yearly.mutagenPlacements);
    assert.equal(a.prompt.text, b.result.structuredContent.prompt.text);
  });

  test('运限四化动态宫位与自研紫微引擎逐宫逐化一致', async () => {
    for (const gender of ['male', 'female'] as const) for (const algorithm of ['default', 'zhongzhou'] as const) {
      const result = await calculate('ziwei', { ...input, gender, rules: { algorithm } });
      const chart = buildZiweiAstrolabe({ solarDate: '1990-05-15', timeIndex: 7, gender, rules: { algorithm, yearDivide: 'normal', horoscopeDivide: 'normal', ageDivide: 'normal', dayDivide: 'forward', fixLeap: true } });
      const horoscope = buildZiweiHoroscope(chart, '2025-05-15', 6);
      for (const [scope, layer] of Object.entries(result.data.reference.layers)) {
        const hLayer = horoscope[scope as keyof typeof horoscope] as { palaceNames: string[]; mutagen: string[] };
        for (const palace of layer.palaceNames) for (const [mIdx, mutagen] of (['禄', '权', '科', '忌'] as const).entries()) {
          const actual = layer.mutagenPlacements.some((item) => item.scopePalace === palace && item.mutagen === mutagen);
          const palaceIdx = hLayer.palaceNames.indexOf(palace);
          const targetPalace = chart.palaces[palaceIdx];
          const expected = [...targetPalace.majorStars, ...targetPalace.minorStars].some((star) => star.name === hLayer.mutagen[mIdx]);
          assert.equal(actual, expected, `${gender}/${algorithm}/${scope}/${palace}/${mutagen}`);
        }
      }
    }
  });

  test('飞星口径按所选运限宫名展示本命宫干路径，并明确映射范围', async () => {
    const result = await calculate('ziwei', { ...input, prompt: { scope: 'yearly', schools: ['feixing'] } });
    const { natal, reference } = result.data;
    const layer = reference.layers.yearly;
    const mapped = formatScopeFlying(natal.palaces, layer.palaceNames);
    assert.ok(result.prompt.text.includes(mapped));
    assert.match(result.prompt.text, /沿用本命宫干及本命化星/);
    assert.match(result.prompt.text, /未另起运限宫干，也不计算流曜或跨层飞化/);
    assert.match(result.prompt.text, /不把它当作另起运限宫干或流曜飞化/);
    assert.doesNotMatch(result.prompt.text, /逐宫运限飞化尚未计算/);
    for (const palace of natal.palaces) {
      const line = mapped.split('\n').find((item) => item.startsWith(`${layer.palaceNames[palace.index]}（`));
      assert.ok(line, palace.name);
      for (const path of palace.flyingTransformations) assert.ok(line.includes(`化${path.mutagen}${path.star}→${layer.palaceNames[path.targetIndex]}`), `${palace.name}/${path.mutagen}`);
    }
    const noFlying = await reprompt({ method: 'ziwei', result, question: '不用飞星', prompt: { scope: 'yearly', schools: ['sihua'] } });
    assert.doesNotMatch(noFlying.prompt.text, /【运限宫名映射说明】/);
    const natalOnly = await reprompt({ method: 'ziwei', result, question: '只看本命', prompt: { scope: 'origin', schools: ['feixing'] } });
    assert.doesNotMatch(natalOnly.prompt.text, /【运限宫名映射说明】/);
    assert.match(natalOnly.prompt.text, /若列出运限宫名映射/);
    const unknown = await calculate('ziwei', { ...input, birth: { ...birth, clock: { kind: 'unknown' } }, prompt: { scope: 'yearly', schools: ['feixing'] } });
    assert.match(unknown.prompt.text, /未在比较摘要展开/);
    const candidate = await reprompt({ method: 'ziwei', result: unknown, question: '候选一', prompt: { scope: 'yearly', schools: ['feixing'], candidateIndex: 0 } });
    assert.match(candidate.prompt.text, /【运限宫名映射说明】/);
  });

  describe('ziwei cross flying', () => {
    const first = { name: '甲', gender: 'female', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } } as const;
    const second = { name: '乙', gender: 'male', birth: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 } } as const;
    const input = { question: '怎样合作？', person1: first, person2: second, relationship: 'career', prompt: { schools: ['feixing'] } } as const;

    test('双向十二宫四化按各自宫干和对方实际星曜落宫定位', async () => {
      for (const [a, b] of [['default', 'default'], ['zhongzhou', 'default'], ['default', 'zhongzhou']] as const) {
        const result = await calculate('ziwei-synastry', { ...input, person1: { ...first, rules: { algorithm: a } }, person2: { ...second, rules: { algorithm: b } } });
        const flying = result.data.selected!.evidence.crossFlying!;
        assert.equal(flying.paths.length, 96); assert.equal(flying.gaps.length, 0);
        const chart = (person: typeof first | typeof second, algorithm: typeof a) => buildZiweiAstrolabe({
          solarDate: `${person.birth.year}-${String(person.birth.month).padStart(2, '0')}-${String(person.birth.day).padStart(2, '0')}`,
          timeIndex: Math.floor((person.birth.clock.hour + 1) / 2), gender: person.gender,
          rules: { algorithm, yearDivide: 'normal', horoscopeDivide: 'normal', ageDivide: 'normal', dayDivide: 'forward', fixLeap: true },
        });
        const expected = (source: ReturnType<typeof chart>, target: ReturnType<typeof chart>, from: string, to: string) => {
          for (const palace of source.palaces) {
            const stars = getMutagensByStem(palace.heavenlyStem as HeavenlyStem);
            for (const [index, mutagen] of ['禄', '权', '科', '忌'].entries()) {
              const actual = flying.paths.find((path) => path.sourcePerson === from && path.sourceBranch === palace.earthlyBranch && path.mutagen === mutagen);
              const matches = target.palaces.filter((item) => [...item.majorStars, ...item.minorStars].some((star) => star.name === stars[index]));
              assert.equal(matches.length, 1);
              assert.ok(actual); assert.equal(actual.targetPerson, to); assert.equal(actual.sourceStem, palace.heavenlyStem); assert.equal(actual.star, stars[index]);
              assert.deepEqual([actual.targetPalace, actual.targetBranch, actual.targetBody], [matches[0].name, matches[0].earthlyBranch, matches[0].isBodyPalace]);
            }
          }
        };
        const chart1 = chart(first, a), chart2 = chart(second, b);
        expected(chart1, chart2, 'person1', 'person2'); expected(chart2, chart1, 'person2', 'person1');
        assert.match(result.prompt.text, /【宫干化星跨盘定位】/);
        assert.match(result.prompt.text, /不判断跨盘自化，也不计算运限/);
        const switched = await reprompt({ method: 'ziwei-synastry', result, question: '只看四化', prompt: { schools: ['sihua'] } });
        assert.doesNotMatch(switched.prompt.text, /【宫干化星跨盘定位】/);
      }
    });

    test('未知时辰不虚构选盘，选定候选后可查看并校验跨盘结果', async () => {
      const unknown = { ...first, birth: { ...first.birth, clock: { kind: 'unknown' } } };
      const pending = await calculate('ziwei-synastry', { ...input, person1: unknown });
      assert.equal(pending.data.selected, null); assert.match(pending.prompt.text, /尚未选定双方出生候选/);
      assert.match(pending.prompt.text, /全部候选比较不汇总此项/);
      const selected = await calculate('ziwei-synastry', { ...input, person1: { ...unknown, candidateIndex: 0 }, compareCandidates: false });
      assert.equal(selected.data.selected!.evidence.crossFlying!.paths.length, 96);
      assert.match((await reprompt({ method: 'ziwei-synastry', result: selected, question: '接着问' })).prompt.text, /【宫干化星跨盘定位】/);
      const altered = structuredClone(selected); altered.data.selected!.evidence.crossFlying!.paths[0].targetPalace = '伪造';
      await assert.rejects(() => reprompt({ method: 'ziwei-synastry', result: altered, question: '继续问' }), /不一致/);
    });

    test('未选择飞星时不返回跨盘明细，追问切换口径后仍可计算', async () => {
      const saved = await calculate('ziwei-synastry', { ...input, prompt: { schools: ['sihua'] } });
      assert.equal(saved.data.selected!.evidence.crossFlying, undefined);
      assert.doesNotMatch(saved.prompt.text, /【宫干化星跨盘定位】/);
      const next = await reprompt({ method: 'ziwei-synastry', result: saved, question: '换飞星口径', prompt: { schools: ['feixing'] } });
      assert.match(next.prompt.text, /【宫干化星跨盘定位】/);
      assert.match(next.prompt.text, /甲.*→乙/);
    });

    test('缺失和重复化星作为定位缺口返回', async () => {
      const result = await calculate('ziwei-synastry', input);
      const { person1, person2 } = structuredClone(result.data.selected!.natal);
      const star = person1.palaces[0].flyingTransformations[0].star;
      const original = person2.palaces.find((palace) => [...palace.majorStars, ...palace.minorStars].some((item) => item.name === star))!;
      const sample = [...original.majorStars, ...original.minorStars].find((item) => item.name === star)!;
      original.majorStars = original.majorStars.filter((item) => item.name !== star);
      original.minorStars = original.minorStars.filter((item) => item.name !== star);
      assert.ok(locateCrossFlying(person1, person2).gaps.some((item) => item.star === star && item.reason === '目标盘缺少同名星曜'));
      person2.palaces[0].minorStars.push(sample); person2.palaces[1].minorStars.push(sample);
      assert.ok(locateCrossFlying(person1, person2).gaps.some((item) => item.star === star && item.reason === '目标盘同名星曜落宫不唯一'));
    });

    test('HTTP 和 MCP 返回相同跨盘定位并支持追问', async () => {
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'ziwei-synastry' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const http = await send('/api/calculate', { method: 'ziwei-synastry', input }); assert.equal(http.status, 200);
      const saved: any = await http.json();
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ziwei-synastry', arguments: input } });
      assert.equal(mcp.status, 200);
      const response: any = await mcp.json();
      assert.deepEqual(response.result.structuredContent.data.selected.evidence.crossFlying, saved.data.selected.evidence.crossFlying);
      const follow = await send('/api/prompt', { method: 'ziwei-synastry', result: saved, question: '继续问' });
      assert.equal(follow.status, 200); assert.match((await follow.json() as any).prompt.text, /【宫干化星跨盘定位】/);
    });
  });

  const BASE_BIRTH = {
    year: 1990,
    month: 5,
    day: 15,
    clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
    timezone: 8,
  };
  const FIXED_NOW = '2026-09-20T12:00:00+08:00';

  function clonePalacesWith(
    base: readonly ZiweiPalace[],
    patchFn: (palaces: ZiweiPalace[]) => void,
  ): ZiweiPalace[] {
    const cloned = structuredClone(base) as ZiweiPalace[];
    patchFn(cloned);
    return cloned;
  }

  function makeStar(name: string, extra?: Partial<ZiweiPalace['majorStars'][number]>) {
    return { name, type: 'major' as const, scope: 'origin' as const, ...extra };
  }

  test('十类邻宫夹制算子全覆盖与零分配夹宫判定精确性', async () => {
    const exact = await calculateZiweiIndependentData({
      birth: BASE_BIRTH,
      gender: 'male',
      referenceTime: FIXED_NOW,
    });
    assert.equal('unknown' in exact, false);
    if ('unknown' in exact) return;
    const base = exact.natal.palaces;

    const makeFlankCase = (
      prevPatch: Partial<ZiweiPalace>,
      curPatch: Partial<ZiweiPalace>,
      nextPatch: Partial<ZiweiPalace>,
    ) => {
      const ps = clonePalacesWith(base, (arr) => {
        arr[0] = { ...arr[0]!, majorStars: [], minorStars: [], adjectiveStars: [], ...prevPatch };
        arr[1] = { ...arr[1]!, majorStars: [], minorStars: [], adjectiveStars: [], ...curPatch };
        arr[2] = { ...arr[2]!, majorStars: [], minorStars: [], adjectiveStars: [], ...nextPatch };
      });
      return evaluatePrimaryFlanks(ps[0], ps[1]!, ps[2]);
    };

    assert.match(makeFlankCase({ minorStars: [makeStar('擎羊')] }, { majorStars: [makeStar('太阳', { mutagen: '忌' })] }, { minorStars: [makeStar('陀罗')] }).bad, /羊陀夹忌/);
    assert.match(makeFlankCase({ minorStars: [makeStar('陀罗')] }, { minorStars: [makeStar('禄存')] }, { minorStars: [makeStar('擎羊')] }).good, /羊陀夹禄/);
    assert.match(makeFlankCase({ minorStars: [makeStar('火星')] }, {}, { minorStars: [makeStar('铃星')] }).bad, /火铃夹/);
    assert.match(makeFlankCase({ minorStars: [makeStar('地空')] }, {}, { minorStars: [makeStar('地劫')] }).bad, /空劫夹/);
    assert.match(makeFlankCase({ majorStars: [makeStar('太阳', { brightness: '庙' })] }, {}, { majorStars: [makeStar('太阴', { brightness: '旺' })] }).good, /日月夹$/);
    assert.match(makeFlankCase({ minorStars: [makeStar('左辅')] }, {}, { minorStars: [makeStar('右弼')] }).good, /辅弼夹/);
    assert.match(makeFlankCase({ minorStars: [makeStar('文昌')] }, {}, { minorStars: [makeStar('文曲')] }).good, /昌曲夹$/);
    assert.match(makeFlankCase({ minorStars: [makeStar('天魁')] }, {}, { minorStars: [makeStar('天钺')] }).good, /魁钺夹/);
    assert.match(makeFlankCase({ minorStars: [makeStar('禄存')] }, { majorStars: [makeStar('天相')] }, { majorStars: [makeStar('天梁')] }).good, /财荫夹印/);
    assert.match(makeFlankCase({ adjectiveStars: [makeStar('天刑')] }, { majorStars: [makeStar('天相')] }, { majorStars: [makeStar('巨门', { mutagen: '忌' })] }).bad, /刑忌夹印/);
  });

  test('核心飞入/冲照、六合暗合宫（6对地支）与来因宫关联（本/对/三合/六合）全覆盖', async () => {
    const exact = await calculateZiweiIndependentData({
      birth: BASE_BIRTH,
      gender: 'male',
      referenceTime: FIXED_NOW,
    });
    assert.equal('unknown' in exact, false);
    if ('unknown' in exact) return;

    // 1. 构造命宫(甲干：廉破武阳)向官禄飞禄/入对宫夫妻冲忌，且测试六合暗合与来因宫四种关联
    const buildWithOriginAt = (originIndex: number) => {
      const data = structuredClone(exact);
      const ps = data.natal.palaces;
      for (let i = 0; i < ps.length; i++) {
        ps[i] = {
          ...ps[i]!,
          isOriginalPalace: i === originIndex,
          isBodyPalace: i === 2,
          majorStars: [],
          minorStars: [],
          adjectiveStars: [],
          boshi12: '',
          suiqian12: '',
        };
      }
      const career = ps.find((p) => p.name === '官禄')!;
      const spouse = ps.find((p) => p.name === '夫妻')!;
      const ming = ps.find((p) => p.name === '命宫')!;
      const wealth = ps.find((p) => p.name === '财帛')!;
      // 设命宫为甲干(廉贞禄, 破军权, 武曲科, 太阳忌)，官禄坐廉贞+禄存，夫妻(官禄对宫)坐太阳，邻宫放羊陀触发羊陀夹禄
      ming.heavenlyStem = '甲';
      wealth.heavenlyStem = '丙'; // 丙干：同机昌廉 -> 廉贞忌入官禄
      career.majorStars = [makeStar('廉贞')];
      career.minorStars = [makeStar('禄存')];
      spouse.majorStars = [makeStar('太阳')];
      ps[(career.index + 11) % 12]!.minorStars = [makeStar('擎羊')];
      ps[(career.index + 1) % 12]!.minorStars = [makeStar('陀罗')];
      // 六合暗合宫放入右弼与大耗、阴煞
      const hiddenBranchMap: Record<string, string> = {
        子: '丑', 丑: '子', 寅: '亥', 亥: '寅', 卯: '戌', 戌: '卯',
        辰: '酉', 酉: '辰', 巳: '申', 申: '巳', 午: '未', 未: '午',
      };
      const hiddenPal = ps.find((p) => p.earthlyBranch === hiddenBranchMap[career.earthlyBranch])!;
      hiddenPal.minorStars = [makeStar('右弼')];
      hiddenPal.adjectiveStars = [makeStar('阴煞')];
      hiddenPal.boshi12 = '大耗';
      return { data, career, spouse, hiddenPal };
    };

    const careerIdx = exact.natal.palaces.find((p) => p.name === '官禄')!.index;
    const oppIdx = (careerIdx + 6) % 12;
    const triIdx = (careerIdx + 4) % 12;
    const { data: dSelf, hiddenPal } = buildWithOriginAt(careerIdx);
    const blockSelf = buildZiweiTopicFocusBlock({ data: dSelf, question: '今年事业如何', focusTopic: 'career-wealth' });
    assert.match(blockSelf, /核心飞入：吉\[命宫禄廉贞入\] vs 忌\[命宫忌太阳冲、财帛忌廉贞入\]/);
    assert.match(blockSelf, /为主宫\(本位\)/);
    assert.match(blockSelf, /邻宫夹制：羊陀夹禄/);
    assert.match(blockSelf, new RegExp(`六合暗合${hiddenPal.name}\\(${hiddenPal.earthlyBranch}\\)：暗助\\[右弼\\] vs 暗耗\\[阴煞、大耗\\]`));

    const blockOpp = buildZiweiTopicFocusBlock({ data: buildWithOriginAt(oppIdx).data, question: '今年事业如何', focusTopic: 'career-wealth' });
    assert.match(blockOpp, /·为对宫/);

    const blockTri = buildZiweiTopicFocusBlock({ data: buildWithOriginAt(triIdx).data, question: '今年事业如何', focusTopic: 'career-wealth' });
    assert.match(blockTri, /·在三合位/);

    const blockHidden = buildZiweiTopicFocusBlock({ data: buildWithOriginAt(hiddenPal.index).data, question: '今年事业如何', focusTopic: 'career-wealth' });
    assert.match(blockHidden, /·在六合位/);

    // 2. mutagenSchool 差异（庚干：default 科太阴/忌天同 vs zhongzhou 科天府/忌天同）
    const schData = clonePalacesWith(exact.natal.palaces, (arr) => {
      const ming = arr.find((p) => p.name === '命宫')!;
      const career = arr.find((p) => p.name === '官禄')!;
      ming.heavenlyStem = '庚';
      career.majorStars = [makeStar('天府'), makeStar('太阴')];
    });
    const defEx = { ...exact, natal: { ...exact.natal, palaces: schData } };
    const zzEx = { ...exact, basis: { ...exact.basis, rules: { ...exact.basis.rules, mutagenSchool: 'zhongzhou' as const } }, natal: { ...exact.natal, palaces: schData } };
    assert.match(buildZiweiTopicFocusBlock({ data: defEx, question: '事业', focusTopic: 'career-wealth' }), /命宫科太阴入/);
    assert.match(buildZiweiTopicFocusBlock({ data: zzEx, question: '事业', focusTopic: 'career-wealth' }), /命宫科天府入/);
  });

  test('buildZiweiTopicFocusBlock 热路径性能铁律 (< 0.05ms/call) 与未成年人护栏', async () => {
    const exact = await calculateZiweiIndependentData({
      birth: BASE_BIRTH,
      gender: 'male',
      referenceTime: FIXED_NOW,
    });
    assert.equal('unknown' in exact, false);
    if ('unknown' in exact) return;

    for (let i = 0; i < 500; i++) {
      buildZiweiTopicFocusBlock({ data: exact, question: '今年事业如何', focusTopic: 'life' });
    }
    const t0 = performance.now();
    const N = 3000;
    for (let i = 0; i < N; i++) {
      buildZiweiTopicFocusBlock({ data: exact, question: '今年事业如何', focusTopic: 'life' });
    }
    const perCallMs = (performance.now() - t0) / N;
    const perCallBudgetMs = process.env.CI ? 0.15 : 0.05;
    assert.ok(perCallMs < perCallBudgetMs, `热路径单次耗时超标: ${perCallMs.toFixed(4)}ms >= ${perCallBudgetMs}ms`);

    // 未成年人即使来因宫或六合暗合宫恰好落在原盘「夫妻」宫，也绝不泄露「夫妻」「婚恋」「桃花」
    const minorExact = await calculateZiweiIndependentData({
      birth: { year: 2018, month: 4, day: 10, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
      gender: 'female',
      referenceTime: FIXED_NOW,
    });
    assert.equal('unknown' in minorExact, false);
    if ('unknown' in minorExact) return;
    const minorPatched = {
      ...minorExact,
      natal: {
        ...minorExact.natal,
        palaces: clonePalacesWith(minorExact.natal.palaces, (arr) => {
          arr.forEach((p) => { p.isOriginalPalace = p.name === '夫妻'; });
        }),
      },
    };
    const minorBlock = buildZiweiTopicFocusBlock({
      data: minorPatched,
      question: '孩子以后婚姻感情如何？',
      focusTopic: 'relationship',
      isMinor: true,
      referenceTime: FIXED_NOW,
    });
    assert.doesNotMatch(minorBlock, /婚恋|夫妻|桃花/);
    assert.match(minorBlock, /人际互动位/);
  });

  test('未知时辰按题型比对：通用未知盘返回空串，具体问事多候选输出三簇与定盘核验且守 isMinor 与 12k 约束', async () => {
    // 1. 通用未知盘不输出差异速览
    const genericUnknown = await calculate('ziwei', {
      question: '整体看看命盘有哪些稳定特征？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      gender: 'male',
    });
    assert.doesNotMatch(genericUnknown.prompt.text, /【各候选盘·问事焦点宫/);

    const rawUnknownData = genericUnknown.data as any;
    const cands = rawUnknownData.unknown.candidates;
    assert.equal(buildUnknownZiweiTopicComparison({ candidates: cands.slice(0, 1), question: '今年事业如何？' }), '');
    for (const t of ['life', 'destiny', 'chat', 'recent'] as const) {
      assert.equal(
        buildUnknownZiweiTopicComparison({ candidates: cands, question: '整体运势如何？', options: { topic: t } }),
        '',
      );
    }

    // 2. 具体问事多候选：事业 + referenceTime，验证三簇、定盘核验及 12k 长度约束
    const careerUnknown = await calculate('ziwei', {
      question: '不知时辰，看看今年事业和升职怎么样？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      gender: 'male',
      referenceTime: FIXED_NOW,
    });
    const text = careerUnknown.prompt.text;
    assert.match(text, /【各候选盘·问事焦点宫（事业财运）差异速览】/);
    assert.match(text, /吉化\/吉星簇：/);
    assert.match(text, /空宫借星簇：/);
    assert.match(text, /化忌\/煞星承压簇：/);
    assert.match(text, /定盘反推核验：/);
    assert.ok(text.length < 12000, `未知时辰带参考时刻总长度超标: ${text.length}`);

    // 3. 未成年人未知时辰严守 isMinor 护栏（即使问感情/婚恋也不输出婚恋/夫妻/桃花）
    const minorUnknown = await calculate('ziwei', {
      question: '不知道时辰，孩子未来婚姻感情怎么样？',
      birth: { year: 2019, month: 6, day: 10, clock: { kind: 'unknown' }, timezone: 8 },
      gender: 'female',
      referenceTime: FIXED_NOW,
      prompt: { topic: 'relationship' },
    });
    const minorBody = minorUnknown.prompt.text.split('【问题】')[0] ?? '';
    assert.match(minorBody, /【各候选盘·问事焦点宫（成长课题）差异速览】/);
    assert.doesNotMatch(minorBody, /婚恋|（幼童跳过）/);
    const minorComparisonSection = minorBody.split('【各候选盘·问事焦点宫（成长课题）差异速览】')[1]?.split('\n\n【')[0] ?? '';
    assert.doesNotMatch(minorComparisonSection, /婚恋|夫妻|桃花/);
    assert.match(minorComparisonSection, /免以成人大事强行定盘/);
  });
});

describe("ziwei patterns", () => {
  const BRANCHES = ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'] as const;
  const PALACE_NAMES = [
    '命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄',
    '迁移', '仆役', '官禄', '田宅', '福德', '父母',
  ] as const;

  const star = (name: string, extra?: Partial<ZiweiPatternStar>): ZiweiPatternStar => ({
    name,
    ...extra,
  });

  function makePalaces(
    soulIndex = 0,
    overrides: Record<number, Partial<ZiweiPatternPalace>> = {},
  ): ZiweiPatternPalace[] {
    return Array.from({ length: 12 }, (_, index) => {
      const nameIndex = (soulIndex - index + 12) % 12;
      const base: ZiweiPatternPalace = {
        index,
        name: PALACE_NAMES[nameIndex],
        isBodyPalace: index === soulIndex,
        earthlyBranch: BRANCHES[index],
        majorStars: [],
        minorStars: [],
        adjectiveStars: [],
      };
      return { ...base, ...overrides[index] };
    });
  }

  test('已校勘紫微格局规则数为 55 条，并校验十二宫输入完整性', () => {
    assert.equal(ZIWEI_VERIFIED_PATTERN_RULE_COUNT, 55);
    assert.throws(() => detectZiweiPatterns([]), /12 宫/);
    assert.throws(() => detectZiweiPatterns(makePalaces().slice(0, 11)), /12 宫/);

    const dupIndex = makePalaces();
    dupIndex[1].index = 0;
    assert.throws(() => detectZiweiPatterns(dupIndex), /索引无效或重复/);

    const twoSouls = makePalaces();
    twoSouls[1].name = '命宫';
    assert.throws(() => detectZiweiPatterns(twoSouls), /只能包含一个命宫/);
  });

  test('本命同宫、夹命、三方与亮度四化格局规则准确命中', () => {
    // 紫府同宫 + 君臣庆会 + 坐贵向贵 + 权禄生逢 + 兼文武 + 禄马交驰 + 文星朝命
    const p1 = makePalaces(0, {
      0: {
        majorStars: [star('紫微', { brightness: '庙', mutagen: '权' }), star('天府'), star('武曲')],
        minorStars: [
          star('左辅'), star('右弼'), star('天魁'), star('文昌'), star('文曲'),
          star('禄存'), star('天马'), star('天刑'),
        ],
        adjectiveStars: [star('廉贞', { brightness: '旺', mutagen: '禄' })],
      },
      6: { minorStars: [star('天钺')] },
    });
    const ids1 = new Set(detectZiweiPatterns(p1).map((item) => item.id));
    for (const id of [
      'ziwei-tianfu-tonggong', 'jun-chen-qing-hui', 'zuo-gui-xiang-gui',
      'quan-lu-sheng-feng', 'jian-wen-wu', 'lu-ma-jiao-chi', 'wen-xing-chao-ming',
    ]) {
      assert.ok(ids1.has(id), `预期命中 ${id}`);
    }

    // 辅弼夹命 + 紫府夹命 + 魁钺夹命 + 火铃夹命 + 空劫夹命
    const p2 = makePalaces(2, {
      1: {
        majorStars: [star('紫微')],
        minorStars: [star('左辅'), star('天魁'), star('火星'), star('地空')],
      },
      2: { majorStars: [star('紫微')] },
      3: {
        majorStars: [star('天府')],
        minorStars: [star('右弼'), star('天钺'), star('铃星'), star('地劫')],
      },
    });
    const ids2 = new Set(detectZiweiPatterns(p2).map((item) => item.id));
    for (const id of ['fu-bi-gong-zhu', 'zi-fu-jia-ming', 'zuo-you-jia-ming', 'kui-yue-jia-ming', 'huo-ling-jia-ming', 'kong-jie-jia-ming']) {
      assert.ok(ids2.has(id), `预期命中 ${id}`);
    }

    // 日月并明（需庙或旺）、阳梁昌禄、巨火擎羊
    const p3 = makePalaces(0, {
      0: { majorStars: [star('太阳', { brightness: '旺' }), star('巨门')] },
      4: { majorStars: [star('太阴', { brightness: '庙' })], minorStars: [star('火星'), star('擎羊')] },
      8: { majorStars: [star('天梁')], minorStars: [star('文昌'), star('禄存'), star('陀罗')] },
    });
    const ids3 = new Set(detectZiweiPatterns(p3).map((item) => item.id));
    assert.ok(ids3.has('ri-yue-bing-ming'));
    assert.ok(ids3.has('yang-liang-chang-lu'));
    assert.ok(ids3.has('ju-huo-qing-yang'));

    // 亮度非庙旺时不应命中日月并明
    const p3Dim = makePalaces(0, {
      0: { majorStars: [star('太阳', { brightness: '陷' })] },
      4: { majorStars: [star('太阴', { brightness: '庙' })] },
    });
    assert.ok(!detectZiweiPatterns(p3Dim).some((item) => item.id === 'ri-yue-bing-ming'));
  });

  test('左右朝垣取财帛与官禄两个三合宫，排除迁移对宫', () => {
    const hasPattern = (rightStarIndex: number) => detectZiweiPatterns(makePalaces(0, {
      4: { minorStars: [star('左辅')] },
      [rightStarIndex]: { minorStars: [star('右弼')] },
    })).some((item) => item.id === 'zuo-you-chao-yuan');
    assert.equal(hasPattern(8), true);
    assert.equal(hasPattern(6), false);
  });

  test('特定宫位地支、凶格与生年天干依赖规则准确区分', () => {
    // 巨机居卯：soulIndex=1 对应卯宫；乙辛己丙命中，甲或不传不命中
    const mao = makePalaces(1, { 1: { majorStars: [star('巨门'), star('天机')] } });
    assert.ok(detectZiweiPatterns(mao, '乙').some((item) => item.id === 'ju-ji-ju-mao'));
    assert.ok(!detectZiweiPatterns(mao, '甲').some((item) => item.id === 'ju-ji-ju-mao'));
    assert.ok(!detectZiweiPatterns(mao).some((item) => item.id === 'ju-ji-ju-mao'));

    // 财与囚仇：命身不可同宫
    const samePalace = makePalaces(0, { 0: { majorStars: [star('武曲'), star('廉贞')], isBodyPalace: true } });
    assert.ok(!detectZiweiPatterns(samePalace).some((item) => item.id === 'cai-yu-qiu-chou'));
    const splitPalace = makePalaces(0, {
      0: { majorStars: [star('武曲')], isBodyPalace: false },
      2: { majorStars: [star('廉贞')], isBodyPalace: true },
    });
    assert.ok(detectZiweiPatterns(splitPalace).some((item) => item.id === 'cai-yu-qiu-chou'));

    // 两重华盖 + 羊陀夹忌 + 一生孤贫 + 君子在野 + 生不逢时
    const bad = makePalaces(0, {
      0: {
        majorStars: [star('破军', { brightness: '陷' }), star('廉贞', { mutagen: '忌' })],
        minorStars: [star('禄存'), star('地空'), star('火星', { brightness: '陷' })],
        adjectiveStars: [star('太阳', { mutagen: '禄' }), star('截空')],
      },
      11: { minorStars: [star('擎羊')] },
      1: { minorStars: [star('陀罗')] },
    });
    const badIds = new Set(detectZiweiPatterns(bad).map((item) => item.id));
    for (const id of ['liang-chong-hua-gai', 'yang-tuo-jia-ji', 'yi-sheng-gu-pin', 'jun-zi-zai-ye', 'sheng-bu-feng-shi']) {
      assert.ok(badIds.has(id), `预期命中 ${id}`);
    }

    // 火贵格：仅看同一组三方（+4/+8）且三方无羊陀铃
    const huoGui = makePalaces(0, {
      4: { majorStars: [star('贪狼')] },
      8: { minorStars: [star('火星')] },
    });
    assert.ok(detectZiweiPatterns(huoGui).some((item) => item.id === 'huo-gui'));
    const huoGuiBlocked = makePalaces(0, {
      4: { majorStars: [star('贪狼')], minorStars: [star('铃星')] },
      8: { minorStars: [star('火星')] },
    });
    assert.ok(!detectZiweiPatterns(huoGuiBlocked).some((item) => item.id === 'huo-gui'));
  });

  test('格局提示词格式化及真实命盘 calculate 与 reprompt 校验', async () => {
    assert.match(formatZiweiPatterns([]), /未命中已登记本命格局/);

    // 1990-05-15 14:30 女命（命宫本命格局挂载、提示词渲染与 reprompt 防篡改校验）
    const input = {
      question: '格局如何？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'female',
    } as const;
    const result = await calculate('ziwei', input);
    assert.ok(Array.isArray(result.data.natal.patterns));
    assert.match(result.prompt.text, /【本命格局】/);
    if (result.data.natal.patterns.length > 0) {
      assert.ok(result.prompt.text.includes(result.data.natal.patterns[0].name));
    }

    const saved = JSON.parse(JSON.stringify(result));
    const followed = await reprompt({ method: 'ziwei', result: saved, question: '追问格局' });
    assert.match(followed.prompt.text, /【本命格局】/);

    const tampered = structuredClone(saved);
    tampered.data.natal.patterns.push({
      id: 'fake',
      name: '伪造格局',
      kind: 'auspicious',
      description: '伪造',
      palaces: ['命宫'],
      stars: ['紫微'],
      conditions: ['伪造'],
      source: '伪造',
      quote: '伪造',
    });
    await assert.rejects(() => reprompt({ method: 'ziwei', result: tampered, question: '追问格局' }), /不一致/);
  });

  test('回归：纯禄存守命（羊陀夹禄）不误判成中有破，仅夹忌/夹煞才破格', () => {
    const pureLuCun = makePalaces(0, {
      0: { majorStars: [star('紫微'), star('天府')], minorStars: [star('禄存')] },
      11: { minorStars: [star('陀罗')] },
      1: { minorStars: [star('擎羊')] },
    });
    const purePatterns = detectZiweiPatterns(pureLuCun);
    const pureRel = analyzeZiweiPatternRelations(pureLuCun, purePatterns);
    assert.equal(pureRel.damagedAuspicious.length, 0);

    const withJi = makePalaces(0, {
      0: { majorStars: [star('紫微', { mutagen: '忌' }), star('天府')], minorStars: [star('禄存')] },
      11: { minorStars: [star('陀罗')] },
      1: { minorStars: [star('擎羊')] },
    });
    const jiRel = analyzeZiweiPatternRelations(withJi, detectZiweiPatterns(withJi));
    assert.ok(jiRel.damagedAuspicious.some((item) => item.breakers.some((b) => b.includes('羊陀夹忌'))));

    const withSha = makePalaces(0, {
      0: { majorStars: [star('紫微'), star('天府')], minorStars: [star('禄存'), star('地空')] },
      11: { minorStars: [star('陀罗')] },
      1: { minorStars: [star('擎羊')] },
    });
    const shaRel = analyzeZiweiPatternRelations(withSha, detectZiweiPatterns(withSha));
    assert.ok(shaRel.damagedAuspicious.some((item) => item.breakers.some((b) => b.includes('羊陀夹煞'))));

    const toFlyingPalaces = (ps: ZiweiPatternPalace[]) => ps.map((p) => ({
      ...p,
      flyingTransformations: [],
    }));
    const pureHighlights = buildZiweiStructureHighlights(toFlyingPalaces(pureLuCun));
    assert.match(pureHighlights, /羊陀夹禄（命宫\(身\)禄存守宫，护禄守成）/);
    const jiHighlights = buildZiweiStructureHighlights(toFlyingPalaces(withJi));
    assert.match(jiHighlights, /羊陀夹忌/);
    const shaHighlights = buildZiweiStructureHighlights(toFlyingPalaces(withSha));
    assert.match(shaHighlights, /羊陀夹煞/);
  });

  test('回归：火贵格检出贪狼坐命/身会三方火星，不与同宫贪火相逢重复；左右同宫文案准确', () => {
    // 贪狼坐命 + 火星居财帛（经典火贵格）
    const canonicalHuoGui = makePalaces(0, {
      0: { majorStars: [star('贪狼')] },
      4: { minorStars: [star('火星')] },
    });
    const canonicalHit = detectZiweiPatterns(canonicalHuoGui).find((p) => p.id === 'huo-gui');
    assert.ok(canonicalHit);
    assert.match(canonicalHit.conditions[0], /命宫及三方会照/);

    // 贪狼坐身宫 + 火星居身宫三方
    const bodyHuoGui = makePalaces(0, {
      0: { isBodyPalace: false },
      2: { isBodyPalace: true, majorStars: [star('贪狼')] },
      6: { minorStars: [star('火星')] },
    });
    const bodyHit = detectZiweiPatterns(bodyHuoGui).find((p) => p.id === 'huo-gui');
    assert.ok(bodyHit);
    assert.match(bodyHit.conditions[0], /身宫（/);

    // 贪狼坐命 + 火星居财帛，但官禄见铃星 -> 不成立
    const blockedCanonical = makePalaces(0, {
      0: { majorStars: [star('贪狼')] },
      4: { minorStars: [star('火星')] },
      8: { minorStars: [star('铃星')] },
    });
    assert.ok(!detectZiweiPatterns(blockedCanonical).some((p) => p.id === 'huo-gui'));

    // 贪狼旺 + 火星庙同守命宫 -> 仅命中贪火相逢，不重复报火贵格
    const samePalaceBright = makePalaces(4, {
      4: { majorStars: [star('贪狼', { brightness: '旺' })], minorStars: [star('火星', { brightness: '庙' })] },
    });
    const sameIds = detectZiweiPatterns(samePalaceBright).map((p) => p.id);
    assert.ok(sameIds.includes('tan-huo-xiang-feng'));
    assert.ok(!sameIds.includes('huo-gui'));

    // 左右同宫（农历四/十月）会照命宫三方：文案不误称“分别从命宫三方会照”
    const sameTrineFuBi = makePalaces(0, {
      4: { minorStars: [star('左辅'), star('右弼')] },
    });
    const fuBiHit = detectZiweiPatterns(sameTrineFuBi).find((p) => p.id === 'zuo-you-chao-yuan');
    assert.ok(fuBiHit);
    assert.doesNotMatch(fuBiHit.conditions[0], /分别从命宫三方会照/);
    assert.match(fuBiHit.conditions[0], /同守官禄从命宫三方会照/);
  });
});

describe("ziwei star accuracy", () => {
  const BRANCHES = ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'] as const;
  const PALACE_NAMES = [
    '命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄',
    '迁移', '仆役', '官禄', '田宅', '福德', '父母',
  ] as const;

  const star = (name: string, extra?: Partial<ZiweiPatternStar>): ZiweiPatternStar => ({ name, ...extra });

  function makePalaces(
    soulIndex = 0,
    overrides: Record<number, Partial<ZiweiPatternPalace>> = {},
  ): ZiweiPatternPalace[] {
    return Array.from({ length: 12 }, (_, index) => {
      const nameIndex = (soulIndex - index + 12) % 12;
      const base: ZiweiPatternPalace = {
        index,
        name: PALACE_NAMES[nameIndex],
        isBodyPalace: index === soulIndex,
        earthlyBranch: BRANCHES[index],
        majorStars: [],
        minorStars: [],
        adjectiveStars: [],
      };
      return { ...base, ...overrides[index] };
    });
  }

  test('紫微深水区：飞星离心/向心自化、连环飞化与六合暗合宫闭环 + ziwei-flying 导出兼容', () => {
    // 1. 验证 ziwei-flying 拆瘦后所有既有导出可用
    for (const fn of [
      locateScopeMutagens,
      formatScopeMutagens,
      formatNatalFlying,
      formatScopeFlying,
      formatScopeFlyingHighlights,
      formatFeixingHighlights,
      buildThreeTierMutagenOverlay,
      formatThreeTierMutagenOverlay,
      buildZiweiStructureHighlights,
      buildZiweiFocusPalaceSummary,
      formatZiweiFocusPalaceSummary,
    ]) {
      assert.equal(typeof fn, 'function');
    }

    // 2. 验证六合暗合宫映射（寅亥/卯戌/辰酉/巳申/午未/子丑）
    const expectedPairs: Array<[number, number, string, string]> = [
      [0, 9, '寅', '亥'],
      [1, 8, '卯', '戌'],
      [2, 7, '辰', '酉'],
      [3, 6, '巳', '申'],
      [4, 5, '午', '未'],
      [10, 11, '子', '丑'],
    ];
    const basePalaces = makePalaces(0);
    for (const [a, b, brA, brB] of expectedPairs) {
      assert.equal(resolveHiddenCombinePalaceIndex(a), b);
      assert.equal(resolveHiddenCombinePalaceIndex(b), a);
      assert.equal(resolveHiddenCombinePalace(basePalaces, a)?.earthlyBranch, brB);
      assert.equal(resolveHiddenCombinePalace(basePalaces, b)?.earthlyBranch, brA);
    }

    // 3. 合成盘检验：命(0寅)↔父母(9亥)暗合互化禄；命化禄(9亥)→父母化忌(4午)连环禄转忌；迁移(6)飞权入命(0)为命向心权
    const customTargets: Record<string, { targetIndex: number; star: string }> = {
      '0禄': { targetIndex: 9, star: '廉贞' },   // 命(寅)→暗合父母(亥)
      '0忌': { targetIndex: 0, star: '太阳' },   // 命离心自化忌
      '9禄': { targetIndex: 0, star: '天机' },   // 父母(亥)→暗合命(寅)，同化互化
      '9忌': { targetIndex: 4, star: '太阴' },   // 父母化忌入财帛(4)，与0禄构成禄转忌
      '6权': { targetIndex: 0, star: '破军' },   // 迁移(6)→对宫命(0)，命宫向心权
      '4忌': { targetIndex: 3, star: '巨门' },   // 财帛化忌入子女(3)，忌冲暗合田宅(9)
    };
    const flyingPalaces = PALACE_NAMES.map((name, index) => ({
      index,
      name,
      earthlyBranch: BRANCHES[index],
      heavenlyStem: '甲',
      majorStars: [],
      minorStars: [],
      flyingTransformations: (['禄', '权', '科', '忌'] as const).map((mutagen) => {
        const hit = customTargets[`${index}${mutagen}`];
        const targetIndex = hit?.targetIndex ?? ((index + 1) % 12);
        return {
          mutagen,
          star: hit?.star ?? '武曲',
          targetIndex,
          targetName: PALACE_NAMES[targetIndex],
          targetBranch: BRANCHES[targetIndex],
          relation: targetIndex === index ? 'self' : targetIndex === (index + 6) % 12 ? 'opposite' : 'other',
        };
      }),
    }));

    const trace = buildZiweiFlyingTrace(
      flyingPalaces.map((p) => ({
        ...p,
        flyingTransformations: p.flyingTransformations.map(({ mutagen, star: s, targetIndex }) => ({
          mutagen,
          star: s,
          targetIndex,
        })),
      })),
      'default',
    );
    const mingSource = trace.sources.find((s) => s.palace.name === '命宫')!;
    assert.equal(mingSource.flights[0].isHiddenCombineTarget, true);
    assert.equal(mingSource.flights[3].direction, 'centrifugal');
    assert.equal(mingSource.incomingCentripetal.length, 1);
    assert.equal(mingSource.incomingCentripetal[0].source.name, '迁移');
    assert.equal(mingSource.incomingCentripetal[0].mutagen, '权');
    assert.equal(mingSource.hiddenCombine?.partner.earthlyBranch, '亥');
    assert.ok(trace.hiddenCombines.some((hc) => hc.mutualKind === '同化互化' && hc.palaceA.earthlyBranch === '寅'));
    assert.ok(trace.chains.some((c) => c.kind === 'lu-to-ji' && c.steps[0].source.index === 0 && c.steps[1].source.index === 9));

    const traceText = formatZiweiFlyingTrace(trace, { compact: true });
    assert.match(traceText, /暗合宫联动/);
    assert.match(traceText, /同化互化/);
    assert.match(traceText, /连环飞化/);
    assert.doesNotMatch(traceText, /落宫向心自化|对宫向心射入/);

    const feixingText = formatFeixingHighlights(flyingPalaces);
    assert.match(feixingText, /命宫离心自化忌/);
    assert.match(feixingText, /迁移化权破军飞入命宫（命宫向心权/);
    assert.match(feixingText, /暗合宫禄忌联动：.*命宫化禄廉贞→暗合/);

    const structText = buildZiweiStructureHighlights(flyingPalaces);
    assert.match(structText, /- 暗合宫联动：/);
    assert.equal(buildZiweiStructureHighlights([...flyingPalaces].reverse()), structText);
  });

  test('紫微深水区：空宫借星口径（借主星/四化/亮度、不借六煞与禄存）及三方四正/格局精确联动', () => {
    // 命(0寅)空宫借迁移(6申：七杀庙·化权)
    // 官(4午)空宫借夫妻(10子：贪狼旺·化禄 + 地劫 + 禄存)
    // 财(8戌)实坐破军得
    const emptyChartPalaces = makePalaces(0, {
      0: { majorStars: [], minorStars: [] },
      6: {
        majorStars: [star('七杀', { brightness: '庙', mutagen: '权' })],
        minorStars: [star('擎羊', { brightness: '庙' })],
      },
      4: { majorStars: [], minorStars: [] },
      10: {
        majorStars: [star('贪狼', { brightness: '旺', mutagen: '禄' })],
        minorStars: [star('地劫', { brightness: '陷' }), star('禄存')],
      },
      8: {
        majorStars: [star('破军', { brightness: '得' })],
        minorStars: [star('左辅')],
      },
      2: { minorStars: [star('右弼')] },
    });

    // 1. 单一借星口径校验：只借主星/四化/亮度，绝不借六煞与禄存
    const mingEff = resolveEffectivePalaceMajorStars(emptyChartPalaces, emptyChartPalaces[0]);
    assert.equal(mingEff.isBorrowed, true);
    assert.deepEqual(mingEff.stars.map((s) => `${s.name}${s.brightness}化${s.mutagen}`), ['七杀庙化权']);

    // 2. 焦点宫摘要：命宫(借对) + 财帛(借合)，且不把对宫擎羊/禄存或福德地劫算入命宫三方煞/吉
    const focus = buildZiweiFocusPalaceSummary(
      emptyChartPalaces.map((p) => ({ ...p, heavenlyStem: '甲', flyingTransformations: [] })),
      ['命宫'],
    )[0]!;
    assert.ok(focus.sanFangMajors.includes('七杀化权(借对)'));
    assert.ok(focus.sanFangMajors.includes('贪狼化禄(借合)'));
    assert.ok(focus.sanFangMajors.includes('破军(合)'));
    assert.ok(!focus.badStars.some((b) => b.includes('地劫')));
    assert.ok(!focus.goodStars.some((g) => g.includes('禄存')));

    // 3. 格局联动：空宫借星形成杀破狼（hasShaPoLang=true）与借星落陷提示
    const rel = analyzeZiweiPatternRelations(emptyChartPalaces, detectZiweiPatterns(emptyChartPalaces));
    assert.equal(rel.hasShaPoLang, true);
    assert.ok(rel.synergies.some((s) => s.includes('借星杀破狼')));

    const fallenBorrowPalaces = makePalaces(0, {
      0: { majorStars: [] },
      6: { majorStars: [star('太阳', { brightness: '陷', mutagen: '忌' })], minorStars: [star('擎羊')] },
    });
    const fallenRel = analyzeZiweiPatternRelations(fallenBorrowPalaces, detectZiweiPatterns(fallenBorrowPalaces));
    assert.ok(fallenRel.inauspiciousRescues.some((r) => r.targetName.includes('命宫空宫借对宫落陷主星（太阳）')));

    // 4. 三合派口径：空宫借对宫明确注明不借煞禄
    const chart = buildZiweiAstrolabe({ solarDate: '1990-05-15', timeIndex: 7, gender: 'male' });
    const patchedPalaces = chart.palaces.map((p) => {
      if (p.name === '财帛') return { ...p, majorStars: [], minorStars: [] };
      if (p.name === '福德') {
        return {
          ...p,
          majorStars: [{ name: '武曲', type: 'major' as const, scope: 'origin' as const, brightness: '庙', mutagen: '禄' as const }],
          minorStars: [{ name: '擎羊', type: 'tough' as const, scope: 'origin' as const, brightness: '陷' }],
        };
      }
      return p;
    });
    const sanheRes = evaluateZiweiSchoolAlgorithms(
      {
        natal: {
          solarDate: chart.solarDate,
          lunarDate: chart.lunarDate,
          chineseDate: chart.chineseDate,
          time: chart.time,
          timeRange: chart.timeRange,
          sign: chart.sign,
          zodiac: chart.zodiac,
          soulBranch: chart.earthlyBranchOfSoulPalace,
          bodyBranch: chart.earthlyBranchOfBodyPalace,
          soul: chart.soul,
          body: chart.body,
          fiveElementsClass: chart.fiveElementsClass,
          palaces: patchedPalaces as unknown as ZiweiExactData['natal']['palaces'],
          patterns: [],
        },
        reference: null,
      },
      ['sanhe'],
    )[0]!;
    assert.ok(sanheRes.findings.some((f) => f.includes('财帛(空宫借福德(武曲庙化禄·不借煞禄))')));
    assert.ok(!sanheRes.findings.some((f) => f.includes('福德擎羊')));
  });

  test('紫微深水区：子年斗君、童限（1-6岁）、闰月交界与跨年流运边界', async () => {
    // 1. 子年斗君恒等式：fixIndex(子年斗君 + yearBranchIdx) === 流年斗君，且与 buildZiweiHoroscope/buildZiweiReferenceHoroscope 一致
    for (let m = 1; m <= 12; m++) {
      for (let h = 0; h < 12; h++) {
        const ziDoujun = resolveZiYearDoujunIndex(m, h);
        for (let yb = 0; yb < 12; yb++) {
          const yIndex = (yb - 2 + 12) % 12; // 寅起0
          assert.equal((ziDoujun + yb) % 12, resolveFlowYearDoujunIndex(yIndex, m, h));
        }
      }
    }

    // 2. 童限（火六局 1–5岁）与 formatRequestedFlowMonths 童限标签
    const chart = buildZiweiAstrolabe({
      solarDate: '2024-06-15',
      timeIndex: 6,
      gender: 'male',
      rules: { algorithm: 'zhongzhou', leapMonthMode: 'split-15' },
    });
    // 检查童限 1..5 岁分别落入命/财/疾/夫/福
    const horo1 = buildZiweiHoroscope(chart, '2024-08-15', 6);
    const horo2 = buildZiweiHoroscope(chart, '2025-08-15', 6); // 2025 闰六月廿二
    assert.equal(horo1.decadal.kind, 'childhood');
    assert.equal(horo1.decadal.name, '童限');
    assert.equal(horo2.age.nominalAge, 2);
    if (horo2.decadal.kind === 'childhood') {
      assert.equal(chart.palaces[horo2.decadal.index].name, '财帛');
    }

    // 实盘计算童限流月：验证参考流月标为“童限”而非“大限”
    const childCalc = await calculate('ziwei', {
      question: '2025年8月孩子运势如何？',
      birth: { year: 2024, month: 6, day: 15, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: '2025-08-01T04:00:00Z',
    });
    if (childCalc.data.reference?.decadalPeriod.kind === 'childhood') {
      const flowMonthText = await formatRequestedFlowMonths(
        childCalc.data as ZiweiExactData,
        [{ year: 2025, month: 8 }],
        Date.parse('2025-08-01T04:00:00Z'),
      );
      assert.match(flowMonthText, /童/);
      assert.doesNotMatch(flowMonthText, /\/大[^/]/);
    }

    // 3. 闰月交界（2025 闰六月十五 vs 十六）与 buildZiweiReferenceHoroscope monthlyTimeline 一致性
    const birthIso = '1990-05-15T14:30:00+08:00';
    const birthTs = Date.parse(birthIso);
    const refChart = buildZiweiAstrolabe({
      solarDate: '1990-05-15',
      timeIndex: 7,
      gender: 'male',
      rules: { leapMonthMode: 'split-15' },
    });
    const flowClock = createZiweiFlowClock(
      { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, calendar: 'solar', timezone: 8 },
      8,
    );
    const sampler = createZiweiHoroscopeSampler({
      chart: refChart,
      flowClock,
      birthUtcTimestamp: birthTs,
      birthCivilDate: { year: 1990, month: 5, day: 15 },
    });
    const refHoro = await buildZiweiReferenceHoroscope({
      referenceTime: '2025-08-10T04:00:00Z', // 闰六月十七（split-15 下半月）
      includeTimeline: true,
      birth: {},
      birthUtcTimestamp: birthTs,
      birthTimezone: 8,
      birthCivilDate: { year: 1990, month: 5, day: 15 },
      rules: refChart.rules,
      chart: refChart,
      palaces: buildNatalPalaceRecords(refChart.palaces, refChart.rules.mutagenSchool),
      flowClock,
      horoscopeAt: sampler,
    });
    assert.equal(refHoro.monthlyTimeline?.length, 14);
    const leapSecondHalf = refHoro.monthlyTimeline?.find((m) => m.monthLabel.includes('十六至月末'));
    assert.ok(leapSecondHalf);
    assert.equal(leapSecondHalf.index, refHoro.layers.monthly.index);
    assert.equal(leapSecondHalf.heavenlyStem, refHoro.layers.monthly.heavenlyStem);
  });

  test('紫微深水区：三派格局成破深校（铃昌陀武/刑忌夹印/府相空库/机月同梁破格/火贪铃贪）与八字紫微互证', async () => {
    // 1. 铃昌陀武 + 刑忌夹印 + 府相朝垣破格（天府逢空亡 + 天相逢刑忌夹印）
    const pBreak = makePalaces(0, {
      0: {
        majorStars: [star('武曲', { brightness: '庙', mutagen: '忌' })],
        minorStars: [star('铃星'), star('文昌')],
      },
      4: {
        majorStars: [star('天府', { brightness: '庙' })],
        minorStars: [star('陀罗')],
        adjectiveStars: [star('空亡')],
      },
      8: {
        majorStars: [star('天相', { brightness: '得' })],
      },
      7: {
        majorStars: [star('天梁')],
      },
      9: {
        majorStars: [star('巨门', { mutagen: '忌' })],
        adjectiveStars: [star('天刑')],
      },
    });
    const patternsBreak = detectZiweiPatterns(pBreak);
    const relBreak = analyzeZiweiPatternRelations(pBreak, patternsBreak);

    const fuXiangDmg = relBreak.damagedAuspicious.find((d) => d.patternId === 'fu-xiang-chao-yuan');
    assert.ok(fuXiangDmg, '府相朝垣应检出成中有破');
    assert.ok(fuXiangDmg.breakers.some((b) => b.includes('天府逢空亡(空库)')));
    assert.ok(fuXiangDmg.breakers.some((b) => b.includes('邻宫刑忌夹印')));

    assert.ok(relBreak.inauspiciousRescues.some((r) => r.targetName.includes('铃昌陀武（兼文昌/武曲化忌加重）')));
    assert.ok(relBreak.inauspiciousRescues.some((r) => r.targetName.includes('刑忌夹印')));

    const structBreak = buildZiweiStructureHighlights(
      pBreak.map((p) => ({ ...p, heavenlyStem: '丁', flyingTransformations: [] })),
    );
    assert.match(structBreak, /刑忌夹印财帛/);
    assert.match(structBreak, /天府逢空亡（官禄空库\/露库/);
    assert.doesNotMatch(structBreak, /天府逢空劫/);

    const focusSeal = buildZiweiFocusPalaceSummary(
      pBreak.map((p) => ({ ...p, heavenlyStem: '丁', flyingTransformations: [] })),
      ['财帛'],
    )[0]!;
    assert.ok(focusSeal.flanking.includes('刑忌夹印'));

    // 2. 机月同梁遇煞忌破格 + 日月并明对宫化忌直冲 + 铃贪逢煞忌
    const jytlBroken = makePalaces(0, {
      0: { majorStars: [star('天机', { brightness: '平' })], minorStars: [star('地空')] },
      4: { majorStars: [star('天同', { brightness: '陷', mutagen: '忌' })] },
      8: { majorStars: [star('太阴', { brightness: '旺' })] },
      6: { majorStars: [star('天梁', { brightness: '庙' })] },
    });
    const jytlRel = analyzeZiweiPatternRelations(jytlBroken, detectZiweiPatterns(jytlBroken));
    assert.ok(jytlRel.inauspiciousRescues.some((r) => r.targetName.includes('机月同梁遇煞忌破格')));

    const sunMoonClash = makePalaces(0, {
      0: { majorStars: [star('天机')] },
      4: { majorStars: [star('太阳', { brightness: '旺' })] },
      8: { majorStars: [star('太阴', { brightness: '庙' })] },
      2: { majorStars: [star('巨门', { mutagen: '忌' })] }, // 夫妻(2)对冲官禄(8)太阴
    });
    const smRel = analyzeZiweiPatternRelations(sunMoonClash, detectZiweiPatterns(sunMoonClash));
    const smDmg = smRel.damagedAuspicious.find((d) => d.patternId === 'ri-yue-bing-ming');
    assert.ok(smDmg && smDmg.breakers.some((b) => b.includes('对宫福德巨门化忌直冲')));

    const lingTanClean = makePalaces(0, {
      0: { majorStars: [star('贪狼', { brightness: '旺' })] },
      4: { minorStars: [star('铃星', { brightness: '庙' })] },
    });
    assert.ok(analyzeZiweiPatternRelations(lingTanClean, []).synergies.some((s) => s.includes('铃贪会照')));

    const lingTanBroken = makePalaces(0, {
      0: { majorStars: [star('贪狼', { brightness: '旺' })], minorStars: [star('地劫')] },
      4: { minorStars: [star('铃星', { brightness: '庙' })] },
    });
    assert.ok(analyzeZiweiPatternRelations(lingTanBroken, []).inauspiciousRescues.some((r) => r.targetName.includes('铃贪逢煞忌')));

    // 3. 八字紫微互证：空宫借落陷主星 + 同瞬禄忌交战
    const bzRes = await calculate('bazi', {
      question: '格局平衡如何？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: '2026-06-15T04:00:00Z',
    });
    const baziChart = structuredClone(bzRes.data.chart);
    baziChart.strength.status = '身强';
    const fallenBorrowForCorrob = makePalaces(0, {
      0: { majorStars: [] },
      6: { majorStars: [star('太阳', { brightness: '陷', mutagen: '忌' })], minorStars: [star('擎羊')] },
    });
    const corrob = evaluateBaziZiweiCorroboration(baziChart, {
      natal: {
        palaces: fallenBorrowForCorrob as unknown as FullZiweiPatternInput['natal']['palaces'],
        patterns: detectZiweiPatterns(fallenBorrowForCorrob),
      },
    });
    assert.ok(
      corrob.crossSystemBalance.tensions.some((t) => t.ziweiSignal.includes('带落陷/化忌减力')),
      '身强配命宫空宫借落陷主星应提示借星减力张力',
    );

    // 同瞬跨代禄忌交战进入 evaluateBaziZiweiTiming comparisons
    const zwRes = await calculate('ziwei', {
      question: '同瞬行运',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: '2026-06-15T04:00:00Z',
    });
    const zwData = structuredClone(zwRes.data) as ZiweiExactData;
    const luStar = zwData.natal.palaces[0].majorStars[0]?.name ?? zwData.natal.palaces[0].minorStars[0]?.name;
    if (luStar && zwData.reference) {
      zwData.reference.layers.decadal.mutagenPlacements[0] = {
        mutagen: '禄',
        star: luStar,
        targetIndex: 0,
        natalPalace: zwData.natal.palaces[0].name,
        targetBranch: zwData.natal.palaces[0].earthlyBranch,
        scopePalace: zwData.reference.layers.decadal.palaceNames[0],
      };
      zwData.reference.layers.yearly.mutagenPlacements[3] = {
        mutagen: '忌',
        star: luStar,
        targetIndex: 0,
        natalPalace: zwData.natal.palaces[0].name,
        targetBranch: zwData.natal.palaces[0].earthlyBranch,
        scopePalace: zwData.reference.layers.yearly.palaceNames[0],
      };
      const timing = evaluateBaziZiweiTiming(bzRes.data, zwData);
      assert.ok(timing?.comparisons.some((c) => c.kind === 'lu-ji-clash'));
    }

    // 4. 锁定契约守护
    assert.equal(ZIWEI_VERIFIED_PATTERN_RULE_COUNT, 55);
    assert.equal(Object.keys(STAR_BRIGHTNESS).length, 20);
    assert.equal(Object.keys(AUXILIARY_STAR_BRIGHTNESS).length, 8);
    assert.equal(STAR_BRIGHTNESS_METADATA.id, 'mingyu-ziwei-brightness-v1');
    assert.equal(typeof formatZiweiPatternRelations(pBreak, patternsBreak), 'string');
  });

  test('紫微与互证P0/P1治本回归：亮度不得化科/空宫不循环回借/疾厄自化忌/空劫与空亡区分/未成年护栏/多派消肿/反推同干聚合', async () => {
    // 1. formatZiweiStarLabel & 三合派：不得+化科 -> 太阳(不得)·化科，绝不截成 太阳不化科
    assert.equal(formatZiweiStarLabel({ name: '太阳', brightness: '不', mutagen: '科' }), '太阳(不得)·化科');
    const buDeChart = buildZiweiAstrolabe({ solarDate: '1990-05-15', timeIndex: 7, gender: 'male' });
    const patchedBuDe = buDeChart.palaces.map((p) =>
      p.name === '命宫'
        ? { ...p, majorStars: [{ name: '太阳', type: 'major' as const, scope: 'origin' as const, brightness: '不', mutagen: '科' as const }] }
        : p,
    );
    const sanheBuDe = evaluateZiweiSchoolAlgorithms(
      {
        natal: {
          solarDate: buDeChart.solarDate,
          lunarDate: buDeChart.lunarDate,
          chineseDate: buDeChart.chineseDate,
          time: buDeChart.time,
          timeRange: buDeChart.timeRange,
          sign: buDeChart.sign,
          zodiac: buDeChart.zodiac,
          soulBranch: buDeChart.earthlyBranchOfSoulPalace,
          bodyBranch: buDeChart.earthlyBranchOfBodyPalace,
          soul: buDeChart.soul,
          body: buDeChart.body,
          fiveElementsClass: buDeChart.fiveElementsClass,
          palaces: patchedBuDe as unknown as ZiweiExactData['natal']['palaces'],
          patterns: [],
        },
        reference: null,
      },
      ['sanhe'],
    )[0]!;
    assert.ok(sanheBuDe.findings.some((f) => f.includes('太阳(不得)·化科')));
    assert.ok(sanheBuDe.findings.every((f) => !f.includes('太阳不化科')));

    // 2. 空宫三方不循环回借：本宫非空且对宫为空借本宫时，不回塞 (借合)
    const loopPalaces = makePalaces(0, {
      0: { majorStars: [star('天府', { brightness: '庙' })] },
      6: { majorStars: [] }, // 迁移为空宫借命宫(0)
    }).map((p) => ({ ...p, heavenlyStem: '甲', flyingTransformations: [] }));
    const loopFocus = buildZiweiFocusPalaceSummary(loopPalaces, ['命宫'])[0]!;
    assert.equal(loopFocus.sanFangMajors.filter((s) => s.includes('天府')).length, 1);
    assert.ok(!loopFocus.sanFangMajors.some((s) => s.includes('借合')));

    // 3. 12宫全检自化忌（含疾厄离心自化忌）与 天府逢地空 -> 天府逢空劫
    const jieIndex = loopPalaces.findIndex((p) => p.name === '疾厄');
    const guanIndex = loopPalaces.findIndex((p) => p.name === '官禄');
    const selfJiPalaces = loopPalaces.map((p, idx) => {
      if (idx === jieIndex) {
        return {
          ...p,
          flyingTransformations: [{ mutagen: '忌', star: '廉贞', targetIndex: idx, targetName: p.name, relation: 'self' }],
        };
      }
      if (idx === guanIndex) {
        return {
          ...p,
          majorStars: [star('天府', { brightness: '庙' })],
          minorStars: [star('地空')],
        };
      }
      return p;
    });
    const selfStruct = buildZiweiStructureHighlights(selfJiPalaces);
    assert.match(selfStruct, /疾厄离心自化忌\(廉贞\)/);
    assert.match(selfStruct, /天府逢空劫（官禄空库\/露库/);

    // 4. 未成年护栏：ziwei 权科叠加不泄 职权/声望/执行力加持；bazi-ziwei 不泄 感情婚恋
    const minorOverlay = buildThreeTierMutagenOverlay(
      makePalaces(0, { 0: { majorStars: [star('紫微', { mutagen: '权' })] } }),
      [{ mutagen: '科', star: '武曲', targetIndex: 0, natalPalace: '命宫', targetBranch: '寅', scopePalace: '童限命宫' }],
      [],
      '童限',
      { isMinor: true },
    );
    assert.ok(minorOverlay.some((o) => o.kind === 'quan-ke-boost' && o.detail.includes('学业专注')));
    assert.ok(minorOverlay.every((o) => !o.detail.includes('职权/声望/执行力加持')));

    const minorBzZw = await calculate('bazi-ziwei', {
      question: '孩子未来感情与学业发展？',
      birth: { year: 2018, month: 5, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
      gender: 'female',
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.doesNotMatch(minorBzZw.prompt.text, /【问事专轴聚焦·感情婚恋】/);

    // 5. 多派全开紫微提示词消肿 + 结束年保留 + 无 命宫宫
    const multiSchoolCompactZw = await calculate('ziwei', {
      question: '未来几年事业财运如何？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: '2026-05-15T04:00:00Z',
      prompt: { scope: 'full', schools: ['sanhe', 'feixing', 'zhongzhou'] },
    });
    assert.ok(multiSchoolCompactZw.prompt.text.length < 9500, `multi-school compact length unexpected: ${multiSchoolCompactZw.prompt.text.length}`);

    const multiSchoolZw = await calculate('ziwei', {
      question: '未来几年事业财运如何？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: '2026-05-15T04:00:00Z',
      includeTimeline: true,
      prompt: { scope: 'full', schools: ['sanhe', 'feixing', 'zhongzhou'] },
    });
    assert.ok(multiSchoolZw.prompt.text.length < 12200, `multi-school+timeline length unexpected: ${multiSchoolZw.prompt.text.length}`);
    assert.doesNotMatch(multiSchoolZw.prompt.text, /命宫宫/);
    assert.match(multiSchoolZw.prompt.text, /–202\d-\d{2}-\d{2} \d{2}:\d{2}/);

    // 6. 未知时辰紫微同指纹底盘聚合全部局数
    const unknownZw = await calculate('ziwei', {
      question: '定盘核验',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      gender: 'male',
    });
    assert.doesNotMatch(unknownZw.prompt.text, /共性运限：/);

    // 7. bazi-ziwei topic='career' 精确盘仍输出紫微当前运限且不报 丁丁：天干同干 3x
    const exactBzZwCareer = await calculate('bazi-ziwei', {
      question: '今年事业晋升如何？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: '2026-05-15T04:00:00Z',
      prompt: { topic: 'career' },
    });
    assert.match(exactBzZwCareer.prompt.text, /紫微当前运限：/);

    const revSameStem = baziReverse({
      pillars: { year: '丁卯', month: '丁未', day: '甲子', hour: '丁卯' },
      startYear: 1987,
      endYear: 1987,
    });
    assert.doesNotMatch(revSameStem.prompt.text, /丁丁：天干同干/);
    assert.match(revSameStem.prompt.text, /年柱、月柱、时柱丁：天干同干/);

    // 8. ziwei-synastry 去除重复 核心宫位叠合 与嵌套括号
    const synRes = await calculate('ziwei-synastry', {
      question: '2026到2027年合盘运势？',
      person1: { name: '甲', gender: 'male', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } },
      person2: { name: '乙', gender: 'female', birth: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 } },
      relationship: 'marriage',
      currentTime: '2026-06-15T04:00:00Z',
      syncYears: { startYear: 2026, endYear: 2027 },
    });
    assert.doesNotMatch(synRes.prompt.text, /- 核心宫位叠合：[^\n]*↔/);
    assert.match(synRes.prompt.text, /农历正月初一\/立春换年前仍参上年干支/);
  });

  describe('ziwei v3', () => {
    const BRANCHES = ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'] as const;
    const PALACES = [
      '命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄',
      '迁移', '仆役', '官禄', '田宅', '福德', '父母',
    ] as const;

    const star = (name: string, extra?: Partial<ZiweiPatternStar>): ZiweiPatternStar => ({ name, ...extra });

    function makeMockPalaces(
      soulIndex = 0,
      overrides: Record<number, Partial<ZiweiPatternPalace>> = {},
    ): ZiweiPatternPalace[] {
      return Array.from({ length: 12 }, (_, index) => {
        const nameIdx = (soulIndex - index + 12) % 12;
        return {
          index,
          name: PALACES[nameIdx]!,
          isBodyPalace: index === soulIndex,
          earthlyBranch: BRANCHES[index]!,
          majorStars: [],
          minorStars: [],
          adjectiveStars: [],
          ...overrides[index],
        };
      });
    }

    const findStarBranch = (buckets: ReturnType<typeof starsApi.getHoroscopeStars>, name: string): string => {
      const idx = buckets.findIndex((bucket) => bucket.some((s) => s.name === name));
      assert.ok(idx >= 0, `缺少运限星曜 ${name}`);
      return BRANCHES[idx]!;
    };

    test('运曜与流曜十天干十二地支全口诀校勘（含辛干魁钺双口径与流鸾流喜流马）', () => {
      // 《紫微斗数全书》/三合派十干禄羊陀、魁钺、流昌流曲标准表
      const expectedByStem: Record<HeavenlyStem, {
        lu: string; yang: string; tuo: string;
        kui: string; yue: string; quanshuKui: string; quanshuYue: string;
        chang: string; qu: string;
      }> = {
        甲: { lu: '寅', yang: '卯', tuo: '丑', kui: '丑', yue: '未', quanshuKui: '丑', quanshuYue: '未', chang: '巳', qu: '酉' },
        乙: { lu: '卯', yang: '辰', tuo: '寅', kui: '子', yue: '申', quanshuKui: '子', quanshuYue: '申', chang: '午', qu: '申' },
        丙: { lu: '巳', yang: '午', tuo: '辰', kui: '亥', yue: '酉', quanshuKui: '亥', quanshuYue: '酉', chang: '申', qu: '午' },
        丁: { lu: '午', yang: '未', tuo: '巳', kui: '亥', yue: '酉', quanshuKui: '亥', quanshuYue: '酉', chang: '酉', qu: '巳' },
        戊: { lu: '巳', yang: '午', tuo: '辰', kui: '丑', yue: '未', quanshuKui: '丑', quanshuYue: '未', chang: '申', qu: '午' },
        己: { lu: '午', yang: '未', tuo: '巳', kui: '子', yue: '申', quanshuKui: '子', quanshuYue: '申', chang: '酉', qu: '巳' },
        庚: { lu: '申', yang: '酉', tuo: '未', kui: '丑', yue: '未', quanshuKui: '丑', quanshuYue: '未', chang: '亥', qu: '卯' },
        辛: { lu: '酉', yang: '戌', tuo: '申', kui: '午', yue: '寅', quanshuKui: '寅', quanshuYue: '午', chang: '子', qu: '寅' },
        壬: { lu: '亥', yang: '子', tuo: '戌', kui: '卯', yue: '巳', quanshuKui: '卯', quanshuYue: '巳', chang: '寅', qu: '子' },
        癸: { lu: '子', yang: '丑', tuo: '亥', kui: '卯', yue: '巳', quanshuKui: '卯', quanshuYue: '巳', chang: '卯', qu: '亥' },
      };

      for (const stem of HEAVENLY_STEMS) {
        const exp = expectedByStem[stem];
        const decDefault = starsApi.getHoroscopeStars(stem, '寅', 'decadal', 'default');
        const yrDefault = starsApi.getHoroscopeStars(stem, '寅', 'yearly', 'default');
        const yrQuanshu = starsApi.getHoroscopeStars(stem, '寅', 'yearly', 'quanshu');

        assert.equal(findStarBranch(decDefault, '运禄'), exp.lu);
        assert.equal(findStarBranch(decDefault, '运羊'), exp.yang);
        assert.equal(findStarBranch(decDefault, '运陀'), exp.tuo);
        assert.equal(findStarBranch(decDefault, '运魁'), exp.kui);
        assert.equal(findStarBranch(decDefault, '运钺'), exp.yue);
        assert.equal(findStarBranch(decDefault, '运昌'), exp.chang);
        assert.equal(findStarBranch(decDefault, '运曲'), exp.qu);

        assert.equal(findStarBranch(yrDefault, '流禄'), exp.lu);
        assert.equal(findStarBranch(yrDefault, '流羊'), exp.yang);
        assert.equal(findStarBranch(yrDefault, '流陀'), exp.tuo);
        assert.equal(findStarBranch(yrDefault, '流魁'), exp.kui);
        assert.equal(findStarBranch(yrDefault, '流钺'), exp.yue);
        assert.equal(findStarBranch(yrDefault, '流昌'), exp.chang);
        assert.equal(findStarBranch(yrDefault, '流曲'), exp.qu);
        assert.equal(findStarBranch(yrQuanshu, '流魁'), exp.quanshuKui);
        assert.equal(findStarBranch(yrQuanshu, '流钺'), exp.quanshuYue);
      }

      // 十二地支流马（三合驿马）与流鸾（卯逆起子年支）、流喜（对宫）
      const expectedMa: Record<EarthlyBranch, string> = {
        申: '寅', 子: '寅', 辰: '寅',
        巳: '亥', 酉: '亥', 丑: '亥',
        寅: '申', 午: '申', 戌: '申',
        亥: '巳', 卯: '巳', 未: '巳',
      };
      const expectedLuanXi: Record<EarthlyBranch, [string, string]> = {
        子: ['卯', '酉'], 丑: ['寅', '申'], 寅: ['丑', '未'], 卯: ['子', '午'],
        辰: ['亥', '巳'], 巳: ['戌', '辰'], 午: ['酉', '卯'], 未: ['申', '寅'],
        申: ['未', '丑'], 酉: ['午', '子'], 戌: ['巳', '亥'], 亥: ['辰', '戌'],
      };
      for (const branch of EARTHLY_BRANCHES) {
        const yr = starsApi.getHoroscopeStars('甲', branch, 'yearly');
        assert.equal(findStarBranch(yr, '流马'), expectedMa[branch], `${branch}流马`);
        assert.equal(findStarBranch(yr, '流鸾'), expectedLuanXi[branch][0], `${branch}流鸾`);
        assert.equal(findStarBranch(yr, '流喜'), expectedLuanXi[branch][1], `${branch}流喜`);
        const dec = starsApi.getHoroscopeStars('甲', branch, 'decadal');
        assert.equal(findStarBranch(dec, '运马'), expectedMa[branch], `${branch}运马`);
      }
    });

    test('实盘运曜流曜挂载至 data 与标准/详细提示词，严守 yearly 与 brief 门禁及 reprompt 校验', async () => {
      const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };

      // 1. scope: full 默认标准盘 + includeTimeline 详盘
      const fullRes = await calculate('ziwei', {
        question: '未来几年事业财运如何？',
        birth,
        gender: 'male',
        referenceTime: '2026-05-15T04:00:00Z',
        includeTimeline: true,
        prompt: { scope: 'full', schools: ['sanhe', 'zhongzhou'] },
      });
      const ref = fullRes.data.reference!;
      assert.deepEqual(ref.horoscopeStars.decadal.map((s: any) => s.name), [...DECADAL_HOROSCOPE_STAR_NAMES]);
      assert.deepEqual(ref.horoscopeStars.yearly.map((s: any) => s.name), [...YEARLY_HOROSCOPE_STAR_NAMES]);
      const decMa = ref.horoscopeStars.decadal.find((s: any) => s.name === '运马');
      assert.match(decMa?.basis ?? '', /按大限地支.+三合驿马/);

      assert.ok(fullRes.data.decadalTimeline?.[0]?.decadalStars?.length === 8);
      assert.ok(ref.yearlyTimeline?.[0]?.yearlyStars?.length === 10);

      assert.match(fullRes.prompt.text, /运曜（按/);
      assert.match(fullRes.prompt.text, /运马依限支/);
      assert.match(fullRes.prompt.text, /流曜（按/);
      assert.match(fullRes.prompt.text, /流鸾/);
      assert.match(fullRes.prompt.text, /流喜/);

      // 2. scope: yearly 仍不得出现大限：前缀，但携带流曜与当前大限运曜
      const yearlyRes = await calculate('ziwei', {
        question: '今年流年运势如何？',
        birth,
        gender: 'female',
        referenceTime: '2025-01-01T00:00:00Z',
        prompt: { scope: 'yearly', topic: 'career-wealth' },
      });
      assert.doesNotMatch(yearlyRes.prompt.text, /大限：/);
      assert.match(yearlyRes.prompt.text, /流曜/);
      assert.match(yearlyRes.prompt.text, /运曜/);

      // 3. brief 压缩比门禁 (<72%) 与 reprompt 一致性
      const briefSrc = await calculate('ziwei', {
        ...webExamples.ziwei,
        currentTime: '2025-01-01T00:00:00Z',
      }, { promptGuidance: { enableContract: true, replyStyle: 'standard' } }) as { prompt: { text: string } };
      const std = distillPromptForUser(briefSrc.prompt.text, { includeClassics: false });
      const brief = distillPromptForBrief(briefSrc.prompt.text);
      assert.ok(brief.length < std.length * 0.72, `brief ratio=${(brief.length / std.length).toFixed(4)}`);

      const reprompted = await reprompt({ method: 'ziwei', result: JSON.parse(JSON.stringify(fullRes)), question: '再看流年叠宫' });
      assert.match(reprompted.prompt.text, /运曜（按/);
      assert.match(reprompted.prompt.text, /流曜（按/);
    });

    test('叠宫引擎精确识别双禄交流/叠禄、羊陀夹忌、双羊双陀冲限冲命、流禄流马交驰、运忌流忌叠冲本命/大限', () => {
      // 命宫=0(寅, 禄存+天马), 迁移=6(申), 财帛=4(午), 官禄=8(戌)
      // 设大限=2(辰, 对宫8戌), 流年=0(寅)
      const palaces = makeMockPalaces(0, {
        0: { majorStars: [star('紫微')], minorStars: [star('禄存'), star('擎羊')] },
        6: { majorStars: [star('天府', { mutagen: '忌' })], minorStars: [star('天马')] },
      });

      const makeEmptyLayer = (index: number, stem: HeavenlyStem, branch: EarthlyBranch, muts: Array<{ mutagen: string; star: string; targetIndex: number }>) => ({
        index,
        heavenlyStem: stem,
        earthlyBranch: branch,
        palaceNames: PALACES.map((_, i) => PALACES[(i - index + 12) % 12]!),
        mutagenPlacements: muts.map((m) => ({
          ...m,
          natalPalace: palaces[m.targetIndex]!.name,
          targetBranch: palaces[m.targetIndex]!.earthlyBranch,
          scopePalace: PALACES[(m.targetIndex - index + 12) % 12]!,
        })),
        stars: Array.from({ length: 12 }, () => [] as Array<{ name: string }>),
      });

      // 构造：
      // - 0(寅): 运禄 + 流禄 + 流马 (叠禄 + 流禄流马交驰)
      // - 6(申, 冲本命命宫0): 运羊 + 流羊 + 运忌 + 流忌 (双羊冲本命 + 运忌流忌叠冲本命；且 5(未)运羊/7(酉)运陀 夹 6(申) 形成羊陀夹忌)
      // - 8(戌, 冲大限命宫2): 运陀 + 流陀 (双陀冲大限)
      const decadal = makeEmptyLayer(2, '戊', '辰', [
        { mutagen: '禄', star: '紫微', targetIndex: 0 },
        { mutagen: '忌', star: '天府', targetIndex: 6 },
      ]);
      decadal.stars[0].push({ name: '运禄' });
      decadal.stars[6].push({ name: '运羊' });
      decadal.stars[5].push({ name: '运羊' });
      decadal.stars[7].push({ name: '运陀' });
      decadal.stars[8].push({ name: '运陀' });

      const yearly = makeEmptyLayer(0, '丙', '寅', [
        { mutagen: '禄', star: '紫微', targetIndex: 0 },
        { mutagen: '忌', star: '天府', targetIndex: 6 },
      ]);
      yearly.stars[0].push({ name: '流禄' }, { name: '流马' });
      yearly.stars[6].push({ name: '流羊' });
      yearly.stars[8].push({ name: '流陀' });

      const overlays = buildZiweiHoroscopeOverlays({ palaces, decadal, yearly, decadalLabel: '大限' });
      assert.ok(overlays.some((o) => o.kind === 'double-lu' && o.palaceIndex === 0 && o.stars.includes('禄存') && o.stars.includes('流禄')));
      assert.ok(overlays.some((o) => o.kind === 'lu-ma-chariot' && o.label === '流禄流马交驰' && o.palaceIndex === 0));
      assert.ok(overlays.some((o) => o.kind === 'yang-tuo-ji-clamp' && o.palaceIndex === 6));
      assert.ok(overlays.some((o) => o.kind === 'double-sha-clash' && o.label.includes('双羊冲本命')));
      assert.ok(overlays.some((o) => o.kind === 'double-sha-clash' && o.label.includes('双陀冲大限')));
      assert.ok(overlays.some((o) => o.kind === 'ji-clash-natal-decadal' && o.label.includes('叠忌冲本命')));

      // 负向验证：无马星时绝不误报禄马交驰
      const noMaYearly = makeEmptyLayer(0, '丙', '寅', [{ mutagen: '禄', star: '紫微', targetIndex: 0 }]);
      noMaYearly.stars[0].push({ name: '流禄' });
      const noMaOverlays = buildZiweiHoroscopeOverlays({
        palaces: makeMockPalaces(0),
        decadal: makeEmptyLayer(2, '戊', '辰', []),
        yearly: noMaYearly,
      });
      assert.ok(!noMaOverlays.some((o) => o.kind === 'lu-ma-chariot'));
    });

    test('stars.ts 拆瘦导出兼容与 100+ 主辅杂曜/四圈十二神全量校勘', () => {
      for (const fn of [
        'getStarBrightness', 'getMutagensByStem', 'getStarMutagen', 'getPalaceNames',
        'getFiveElementsClass', 'getSoulAndBody', 'getMajorStarStartIndices', 'getMajorStars',
        'getLuYangTuoMaIndex', 'getKuiYueIndex', 'getZuoYouIndex', 'getChangQuIndex',
        'getChangQuIndexByStem', 'getKongJieIndex', 'getHuoLingIndex', 'getMinorStars',
        'getLuanXiIndex', 'getNianjieIndex', 'getTianshiTianshangIndex', 'getYearly12',
        'getChangsheng12', 'getBoshi12', 'getAdjectiveStars', 'getHoroscopeStars',
      ] as const) {
        assert.equal(typeof starsApi[fn], 'function', `stars.ts 缺少导出 ${fn}`);
      }

      // 验证 2024 甲辰年（阳年干）与 2025 乙巳年（阴年干）截空正傍、旬空、孤寡、恩光天贵、天伤天使、四圈十二神
      const jiaChenMale = buildZiweiAstrolabe({ solarDate: '2024-05-15', timeIndex: 4, gender: 'male', rules: { algorithm: 'default' } });
      const yiSiMaleZz = buildZiweiAstrolabe({ solarDate: '2025-05-15', timeIndex: 4, gender: 'male', rules: { algorithm: 'zhongzhou' } });
      const findInAdj = (chart: typeof jiaChenMale, name: string) =>
        chart.palaces.find((p) => p.adjectiveStars.some((s) => s.name === name))?.earthlyBranch;

      // 甲年干（阳）截路在申（正空），空亡在酉（傍空）
      assert.equal(findInAdj(jiaChenMale, '截路'), '申');
      assert.equal(findInAdj(jiaChenMale, '空亡'), '酉');
      // 乙年干（阴）截空在未（乙庚午未，阴年干取阴支未为正空）
      assert.equal(findInAdj(yiSiMaleZz, '截空'), '未');
      // 乙巳年（巳=阴年）男命为阴男，中州派天伤在疾厄、天使在仆役
      assert.equal(yiSiMaleZz.palaces.find((p) => p.adjectiveStars.some((s) => s.name === '天伤'))?.name, '疾厄');
      assert.equal(yiSiMaleZz.palaces.find((p) => p.adjectiveStars.some((s) => s.name === '天使'))?.name, '仆役');

      // 全量杂曜检查（孤辰寡宿、三台八座、恩光天贵、天哭天虚、龙池凤阁、华盖咸池、蜚廉破碎、阴煞天巫天月解神台辅封诰天官天福天厨天才天寿）
      const expectedAdj = [
        '红鸾', '天喜', '天姚', '咸池', '解神', '三台', '八座', '恩光', '天贵',
        '龙池', '凤阁', '天才', '天寿', '台辅', '封诰', '天巫', '华盖',
        '天官', '天福', '天厨', '天月', '天德', '月德', '天空', '旬空', '副旬空',
        '孤辰', '寡宿', '蜚廉', '破碎', '天刑', '阴煞', '天哭', '天虚', '天使', '天伤', '年解',
      ];
      const adjNames = new Set(jiaChenMale.palaces.flatMap((p) => p.adjectiveStars.map((s) => s.name)));
      for (const name of expectedAdj) assert.ok(adjNames.has(name), `缺少杂曜 ${name}`);
      // 四圈十二神完整各 12 宫非空
      assert.equal(jiaChenMale.palaces.filter((p) => p.changsheng12 && p.boshi12 && p.jiangqian12 && p.suiqian12).length, 12);
    });

    test('紫微合盘、格局关系（55规则契约/非命宫羊陀夹禄/禄马交驰）与生时反查判别信息量', async () => {
      // 1. 格局规则数 55 & 拆瘦重导出兼容
      assert.equal(ZIWEI_VERIFIED_PATTERN_RULE_COUNT, 55);
      assert.equal(typeof patternRelationsApi.createPatternContext, 'function');
      assert.equal(typeof patternRelationsApi.analyzeZiweiPatternRelations, 'function');
      assert.equal(typeof patternRelationsApi.formatZiweiPatternRelations, 'function');
      assert.equal(typeof patternRelationsApi.getNeighborPalaces, 'function');

      // 非命宫（如财帛宫4=午）禄存受羊陀夹（3=巳擎羊、5=未陀罗），纯羊陀夹禄不应误判为吉格受破
      const caiLuClamp = makeMockPalaces(0, {
        0: { majorStars: [star('紫微', { brightness: '庙' }), star('天相', { brightness: '得' })] },
        4: { majorStars: [star('武曲', { brightness: '旺' }), star('天府', { brightness: '旺' })], minorStars: [star('禄存'), star('天马')] },
        3: { minorStars: [star('擎羊')] },
        5: { minorStars: [star('陀罗')] },
        8: { majorStars: [star('廉贞', { brightness: '庙' })] },
      });
      const caiRel = analyzeZiweiPatternRelations(caiLuClamp, detectZiweiPatterns(caiLuClamp));
      assert.equal(caiRel.damagedAuspicious.length, 0, '非命宫纯羊陀夹禄不应误判成中有破');
      assert.ok(caiRel.synergies.some((s) => s.includes('禄马交驰')));

      // 2. 合盘：对方邻宫羊陀夹忌 + 对宫向心忌反冲 + 空宫借星 coreOverlays
      const synMock1 = makeMockPalaces(0, {
        0: { majorStars: [], isBodyPalace: true },
        6: { majorStars: [star('紫微')] },
      }).map((p) => ({ ...p, heavenlyStem: '甲', flyingTransformations: [] as any[] }));
      const synMock2 = makeMockPalaces(0, {
        0: { majorStars: [] },
        6: { majorStars: [star('太阳', { mutagen: '忌' })] },
        11: { minorStars: [star('陀罗')] },
        1: { minorStars: [star('擎羊')] },
      }).map((p) => ({ ...p, heavenlyStem: '乙', flyingTransformations: [] as any[] }));
      const balance = buildZiweiSynastryFlyingBalance(
        { soulBranch: '寅', bodyBranch: '寅', fiveElementsClass: '水二局', soul: '禄存', body: '天梁', palaces: synMock1 as any } as any,
        { soulBranch: '寅', bodyBranch: '寅', fiveElementsClass: '水二局', soul: '禄存', body: '天梁', palaces: synMock2 as any } as any,
        'marriage',
        {
          paths: [{
            sourcePerson: 'person1', sourcePalace: '夫妻', targetPerson: 'person2',
            targetPalace: '命宫', targetBranch: '寅', targetBody: true, star: '廉贞', mutagen: '忌',
          }],
        } as any,
        [],
      );
      assert.equal(balance.jiModulations[0]?.status, '叠忌承压');
      assert.ok(balance.jiModulations[0]?.aggravationFactors?.some((f) => f.includes('羊陀夹忌')));
      assert.ok(balance.jiModulations[0]?.aggravationFactors?.some((f) => f.includes('对宫')));
      assert.ok(balance.coreOverlays.some((line) => line.includes('空宫借紫微')));

      const synLive = await ziweiSynastryIndependent({
        question: '合作稳定性如何？',
        relationship: 'career',
        person1: { name: '甲', gender: 'male', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } },
        person2: { name: '乙', gender: 'female', birth: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 } },
      });
      assert.ok(synLive.data.selected?.evidence.flyingBalance);

      // 3. 生时反查未知时辰输出起限岁数、生年禄忌与时星判别抓手
      const unknownRes = await calculate('ziwei', {
        question: '不确定具体时辰，请帮我核对生时',
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
        gender: 'male',
      });
      assert.match(unknownRes.prompt.text, /起限[23456/]+岁/);
      assert.match(unknownRes.prompt.text, /生年禄落/);
      assert.match(unknownRes.prompt.text, /\d岁起限/);
      assert.doesNotMatch(unknownRes.prompt.text, /共性运限：/);
    });
  });
});

describe("bazi ziwei bridge", () => {
  function maxParenDepth(line: string): number {
    let depth = 0;
    let maxDepth = 0;
    for (const ch of line) {
      if (ch === '(' || ch === '（') {
        depth += 1;
        if (depth > maxDepth) maxDepth = depth;
      } else if (ch === ')' || ch === '）') {
        depth = Math.max(0, depth - 1);
      }
    }
    return maxDepth;
  }

  test('穷举核验：五虎遁(60×12)、五鼠遁(60×12)、60 纳音全表', () => {
    // 1. 五虎遁：甲己丙寅、乙庚戊寅、丙辛庚寅、丁壬壬寅、戊癸甲寅
    const expectedFirstMonthStem: Record<HeavenlyStem, HeavenlyStem> = {
      甲: '丙', 己: '丙',
      乙: '戊', 庚: '戊',
      丙: '庚', 辛: '庚',
      丁: '壬', 壬: '壬',
      戊: '甲', 癸: '甲',
    };
    for (let offset = 0; offset < 60; offset++) {
      const year = 1984 + offset; // 1984 = 甲子
      const yearGz = getYearSixtyCycle(year);
      assert.equal(yearGz, SIXTY_CYCLE[offset]);
      const yStem = yearGz[0] as HeavenlyStem;
      const firstStemIdx = HEAVENLY_STEMS.indexOf(expectedFirstMonthStem[yStem]);
      for (let m = 0; m < 12; m++) {
        const actual = getYearMonthGanZhi(year, m);
        const expected = `${HEAVENLY_STEMS[(firstStemIdx + m) % 10]}${EARTHLY_BRANCHES[(2 + m) % 12]}`;
        assert.equal(actual, expected, `${year}(${yearGz}) 月序${m}`);
        assert.ok((SIXTY_CYCLE as readonly string[]).includes(actual));
      }
    }

    // 2. 五鼠遁：甲己甲子、乙庚丙子、丙辛戊子、丁壬庚子、戊癸壬子（23点夜子归子支）
    const expectedZiStem: Record<HeavenlyStem, HeavenlyStem> = {
      甲: '甲', 己: '甲',
      乙: '丙', 庚: '丙',
      丙: '戊', 辛: '戊',
      丁: '庚', 壬: '庚',
      戊: '壬', 癸: '壬',
    };
    for (const dayGz of SIXTY_CYCLE) {
      const dStem = dayGz[0] as HeavenlyStem;
      const startIdx = HEAVENLY_STEMS.indexOf(expectedZiStem[dStem]);
      for (let hour = 0; hour < 24; hour++) {
        const branchIdx = hour === 23 ? 0 : Math.floor((hour + 1) / 2);
        const expected = `${HEAVENLY_STEMS[(startIdx + branchIdx) % 10]}${EARTHLY_BRANCHES[branchIdx]}`;
        assert.equal(getHourSixtyCycle(dayGz, hour), expected, `${dayGz} ${hour}时`);
      }
    }

    // 3. 60 纳音：30 对标准纳音对照
    const expectedPairs = [
      '海中金', '炉中火', '大林木', '路旁土', '剑锋金',
      '山头火', '涧下水', '城头土', '白蜡金', '杨柳木',
      '泉中水', '屋上土', '霹雳火', '松柏木', '长流水',
      '沙中金', '山下火', '平地木', '壁上土', '金箔金',
      '覆灯火', '天河水', '大驿土', '钗钏金', '桑柘木',
      '大溪水', '沙中土', '天上火', '石榴木', '大海水',
    ];
    assert.equal(Object.keys(NAYIN_MAP).length, 60);
    for (let i = 0; i < 60; i++) {
      const gz = SIXTY_CYCLE[i]!;
      assert.equal(NAYIN_MAP[gz], expectedPairs[Math.floor(i / 2)], `纳音 ${gz}`);
    }
  });

  test('穷举核验：10 天干×12 地支十二长生（阳顺阴逆与三口径）及 10×10 十神全表', () => {
    // 1. 十二长生（fire / water / independent）
    const fireStarts: Record<HeavenlyStem, { start: EarthlyBranch; dir: 1 | -1 }> = {
      甲: { start: '亥', dir: 1 }, 乙: { start: '午', dir: -1 },
      丙: { start: '寅', dir: 1 }, 丁: { start: '酉', dir: -1 },
      戊: { start: '寅', dir: 1 }, 己: { start: '酉', dir: -1 },
      庚: { start: '巳', dir: 1 }, 辛: { start: '子', dir: -1 },
      壬: { start: '申', dir: 1 }, 癸: { start: '卯', dir: -1 },
    };
    const waterStarts: Record<HeavenlyStem, { start: EarthlyBranch; dir: 1 | -1 }> = {
      ...fireStarts,
      戊: { start: '申', dir: 1 },
      己: { start: '卯', dir: -1 },
    };

    for (const stem of HEAVENLY_STEMS) {
      const isYang = STEM_YINYANG[stem] === '阳';
      assert.equal(fireStarts[stem].dir, isYang ? 1 : -1);
      const seenFire = new Set<string>();
      const seenWater = new Set<string>();
      for (const branch of EARTHLY_BRANCHES) {
        const bIdx = EARTHLY_BRANCHES.indexOf(branch);
        const f = fireStarts[stem];
        const fStartIdx = EARTHLY_BRANCHES.indexOf(f.start);
        const fOff = f.dir === 1 ? (bIdx - fStartIdx + 12) % 12 : (fStartIdx - bIdx + 12) % 12;
        const actualFire = getLifeStage(stem, branch, { earthRule: 'follow-fire' });
        assert.equal(actualFire, CHANGSHENG_ORDER[fOff], `火土长生 ${stem}${branch}`);
        seenFire.add(actualFire);

        const w = waterStarts[stem];
        const wStartIdx = EARTHLY_BRANCHES.indexOf(w.start);
        const wOff = w.dir === 1 ? (bIdx - wStartIdx + 12) % 12 : (wStartIdx - bIdx + 12) % 12;
        const actualWater = getLifeStage(stem, branch, { earthRule: 'follow-water' });
        assert.equal(actualWater, CHANGSHENG_ORDER[wOff], `水土长生 ${stem}${branch}`);
        seenWater.add(actualWater);

        const actualInd = getLifeStage(stem, branch, { earthRule: 'independent' });
        assert.ok((CHANGSHENG_ORDER as readonly string[]).includes(actualInd));
      }
      assert.equal(seenFire.size, 12, `${stem} 火土应遍历全部十二长生`);
      assert.equal(seenWater.size, 12, `${stem} 水土应遍历全部十二长生`);
    }

    // 2. 十神 10×10 全表
    for (const dm of HEAVENLY_STEMS) {
      const dmEl = STEM_WUXING[dm];
      const dmYang = STEM_YINYANG[dm];
      const seen = new Set<string>();
      for (const target of HEAVENLY_STEMS) {
        const tEl = STEM_WUXING[target];
        const samePolarity = STEM_YINYANG[target] === dmYang;
        let expected: string;
        if (tEl === dmEl) expected = samePolarity ? '比肩' : '劫财';
        else if (SHENG_MAP[dmEl] === tEl) expected = samePolarity ? '食神' : '伤官';
        else if (KE_MAP[dmEl] === tEl) expected = samePolarity ? '偏财' : '正财';
        else if (KE_MAP[tEl] === dmEl) expected = samePolarity ? '七杀' : '正官';
        else expected = samePolarity ? '偏印' : '正印';

        const actual = getTenStar(dm, target);
        assert.equal(actual, expected, `十神 ${dm} 见 ${target}`);
        seen.add(actual);
      }
      assert.deepEqual([...seen].sort(), [...TEN_STAR_NAMES].sort(), `${dm} 应覆盖全部十神`);
    }
  });

  test('穷举核验：核心神煞全表（天乙/太极/文昌/驿马/桃花/华盖/羊刃三口径/禄神/魁罡/金舆/红鸾天喜/天德月德）', () => {
    const stemPair = (gan: HeavenlyStem, zhi: EarthlyBranch) => `${gan}${zhi}`;
    const findValidGanZhiWithBranch = (stem: HeavenlyStem, branch: EarthlyBranch): string => {
      const sIdx = HEAVENLY_STEMS.indexOf(stem);
      const bIdx = EARTHLY_BRANCHES.indexOf(branch);
      const matched = SIXTY_CYCLE.find((gz) => gz[0] === stem && gz[1] === branch);
      if (matched) return matched;
      // 若干支不同奇偶不能直接成柱，改用同奇偶天干配该地支
      const altStem = HEAVENLY_STEMS[(bIdx % 2) + (sIdx >= 2 ? 2 : 0)]!;
      return stemPair(altStem, branch);
    };

    // 1. 干起神煞：天乙/太极/文昌/禄神/羊刃(三口径)/金舆 覆盖全部 10 天干
    const expectedTianyi: Record<HeavenlyStem, string> = {
      甲: '丑未', 乙: '子申', 丙: '亥酉', 丁: '亥酉', 戊: '丑未',
      己: '子申', 庚: '丑未', 辛: '寅午', 壬: '卯巳', 癸: '卯巳',
    };
    const expectedTaiji: Record<HeavenlyStem, string> = {
      甲: '子午', 乙: '子午', 丙: '卯酉', 丁: '卯酉', 戊: '辰戌丑未',
      己: '辰戌丑未', 庚: '寅亥', 辛: '寅亥', 壬: '巳申', 癸: '巳申',
    };
    const expectedWenchang: Record<HeavenlyStem, EarthlyBranch> = {
      甲: '巳', 乙: '午', 丙: '申', 丁: '酉', 戊: '申',
      己: '酉', 庚: '亥', 辛: '子', 壬: '寅', 癸: '卯',
    };
    const expectedLushen: Record<HeavenlyStem, EarthlyBranch> = {
      甲: '寅', 乙: '卯', 丙: '巳', 丁: '午', 戊: '巳',
      己: '午', 庚: '申', 辛: '酉', 壬: '亥', 癸: '子',
    };
    const expectedYangrenAll: Record<HeavenlyStem, EarthlyBranch> = {
      甲: '卯', 乙: '寅', 丙: '午', 丁: '巳', 戊: '午',
      己: '巳', 庚: '酉', 辛: '申', 壬: '子', 癸: '亥',
    };
    const expectedYangrenGuandai: Record<HeavenlyStem, EarthlyBranch> = {
      甲: '卯', 乙: '辰', 丙: '午', 丁: '未', 戊: '午',
      己: '未', 庚: '酉', 辛: '戌', 壬: '子', 癸: '丑',
    };
    const expectedJinyu: Record<HeavenlyStem, EarthlyBranch> = {
      甲: '辰', 乙: '巳', 丙: '未', 丁: '申', 戊: '未',
      己: '申', 庚: '戌', 辛: '亥', 壬: '丑', 癸: '寅',
    };

    for (const dm of HEAVENLY_STEMS) {
      const dayBranch = EARTHLY_BRANCHES[HEAVENLY_STEMS.indexOf(dm) % 2]!;
      const dayGz = `${dm}${dayBranch}`;
      const dmCol = (stem: HeavenlyStem, br: EarthlyBranch) => {
        const idx = SIXTY_CYCLE.find((gz) => gz[1] === br);
        return idx ?? findValidGanZhiWithBranch(stem, br);
      };
      const neutralYear = SIXTY_CYCLE.find((gz) => gz[0] === dm && gz[1] !== dayBranch) ?? `${dm}${EARTHLY_BRANCHES[(HEAVENLY_BRANCHES.indexOf(dm) % 2) + 2]}`;

      // 测试所有 12 地支落在时支时的干起命中情况
      const hitTianyi: string[] = [];
      const hitTaiji: string[] = [];
      const hitWenchang: string[] = [];
      const hitLu: string[] = [];
      const hitRenAll: string[] = [];
      const hitRenYangOnly: string[] = [];
      const hitRenGuandai: string[] = [];
      const hitJinyu: string[] = [];
      for (const br of EARTHLY_BRANCHES) {
        const hourGz = dmCol(dm, br);
        const pillars = buildPillarFacts({ year: neutralYear, month: neutralYear, day: dayGz, hour: hourGz });
        const ssAll = calculateBaziShensha(pillars, 'male', undefined, { shenshaBaseMode: 'day-only' });
        const hourNames = new Set(ssAll.entries.filter((e) => e.position === 'hour').map((e) => e.name));
        if (hourNames.has('天乙贵人')) hitTianyi.push(br);
        if (hourNames.has('太极贵人')) hitTaiji.push(br);
        if (hourNames.has('文昌贵人')) hitWenchang.push(br);
        if (hourNames.has('禄神')) hitLu.push(br);
        if (hourNames.has('羊刃')) hitRenAll.push(br);
        if (hourNames.has('金舆')) hitJinyu.push(br);

        const ssYang = calculateBaziShensha(pillars, 'male', undefined, { yangRenMode: 'yang-only' });
        if (ssYang.entries.some((e) => e.position === 'hour' && e.name === '羊刃')) hitRenYangOnly.push(br);

        const ssGuan = calculateBaziShensha(pillars, 'male', undefined, { yangRenMode: 'all-stems-guandai' });
        if (ssGuan.entries.some((e) => e.position === 'hour' && e.name === '羊刃')) hitRenGuandai.push(br);
      }

      assert.deepEqual(hitTianyi.sort(), [...expectedTianyi[dm]].sort(), `${dm}天乙`);
      assert.deepEqual(hitTaiji.sort(), [...expectedTaiji[dm]].sort(), `${dm}太极`);
      assert.deepEqual(hitWenchang, [expectedWenchang[dm]], `${dm}文昌`);
      assert.deepEqual(hitLu, [expectedLushen[dm]], `${dm}禄神`);
      assert.deepEqual(hitRenAll, [expectedYangrenAll[dm]], `${dm}羊刃(all-stems)`);
      assert.deepEqual(hitRenGuandai, [expectedYangrenGuandai[dm]], `${dm}羊刃(guandai)`);
      assert.deepEqual(hitRenYangOnly, STEM_YINYANG[dm] === '阳' ? [expectedYangrenAll[dm]] : [], `${dm}羊刃(yang-only)`);
      assert.deepEqual(hitJinyu, [expectedJinyu[dm]], `${dm}金舆`);
    }

    // 2. 支起神煞：驿马/桃花/华盖/红鸾/天喜/天德/月德 覆盖全部 12 地支
    const expectedYima: Record<EarthlyBranch, EarthlyBranch> = {
      申: '寅', 子: '寅', 辰: '寅', 亥: '巳', 卯: '巳', 未: '巳',
      寅: '申', 午: '申', 戌: '申', 巳: '亥', 酉: '亥', 丑: '亥',
    };
    const expectedTaohua: Record<EarthlyBranch, EarthlyBranch> = {
      申: '酉', 子: '酉', 辰: '酉', 亥: '子', 卯: '子', 未: '子',
      寅: '卯', 午: '卯', 戌: '卯', 巳: '午', 酉: '午', 丑: '午',
    };
    const expectedHuagai: Record<EarthlyBranch, EarthlyBranch> = {
      申: '辰', 子: '辰', 辰: '辰', 亥: '未', 卯: '未', 未: '未',
      寅: '戌', 午: '戌', 戌: '戌', 巳: '丑', 酉: '丑', 丑: '丑',
    };
    const expectedTiande: Record<EarthlyBranch, string> = {
      寅: '丁', 卯: '申', 辰: '壬', 巳: '辛', 午: '亥', 未: '甲',
      申: '癸', 酉: '寅', 戌: '丙', 亥: '乙', 子: '巳', 丑: '庚',
    };
    const expectedYuede: Record<EarthlyBranch, HeavenlyStem> = {
      寅: '丙', 午: '丙', 戌: '丙',
      亥: '甲', 卯: '甲', 未: '甲',
      申: '壬', 子: '壬', 辰: '壬',
      巳: '庚', 酉: '庚', 丑: '庚',
    };

    for (const br of EARTHLY_BRANCHES) {
      const baseGz = SIXTY_CYCLE.find((gz) => gz[1] === br)!;
      const hitYima: string[] = [];
      const hitTaohua: string[] = [];
      const hitHuagai: string[] = [];
      const hitLuan: string[] = [];
      const hitXi: string[] = [];
      const hitTiande: string[] = [];
      const hitYuede: string[] = [];

      for (const targetGz of SIXTY_CYCLE) {
        const targetBr = targetGz[1] as EarthlyBranch;
        const targetStem = targetGz[0] as HeavenlyStem;
        const pillars = buildPillarFacts({ year: baseGz, month: baseGz, day: baseGz, hour: targetGz });
        const ss = calculateBaziShensha(pillars, 'male', undefined, { shenshaBaseMode: 'year-only' });
        const hourHits = new Set(ss.entries.filter((e) => e.position === 'hour').map((e) => e.name));
        if (hourHits.has('驿马') && !hitYima.includes(targetBr)) hitYima.push(targetBr);
        if (hourHits.has('桃花') && !hitTaohua.includes(targetBr)) hitTaohua.push(targetBr);
        if (hourHits.has('华盖') && !hitHuagai.includes(targetBr)) hitHuagai.push(targetBr);
        if (hourHits.has('红鸾') && !hitLuan.includes(targetBr)) hitLuan.push(targetBr);
        if (hourHits.has('天喜') && !hitXi.includes(targetBr)) hitXi.push(targetBr);
        if (hourHits.has('天德贵人')) {
          const key = (HEAVENLY_STEMS as readonly string[]).includes(expectedTiande[br]) ? targetStem : targetBr;
          if (!hitTiande.includes(key)) hitTiande.push(key);
        }
        if (hourHits.has('月德贵人') && !hitYuede.includes(targetStem)) hitYuede.push(targetStem);
      }

      const yIdx = EARTHLY_BRANCHES.indexOf(br);
      const luan = EARTHLY_BRANCHES[(3 - yIdx + 12) % 12]!;
      const xi = EARTHLY_BRANCHES[(9 - yIdx + 12) % 12]!;
      assert.deepEqual(hitYima, [expectedYima[br]], `${br}驿马`);
      assert.deepEqual(hitTaohua, [expectedTaohua[br]], `${br}桃花`);
      assert.deepEqual(hitHuagai, [expectedHuagai[br]], `${br}华盖`);
      assert.deepEqual(hitLuan, [luan], `${br}红鸾`);
      assert.deepEqual(hitXi, [xi], `${br}天喜`);
      assert.deepEqual(hitTiande, [expectedTiande[br]], `${br}天德`);
      assert.deepEqual(hitYuede, [expectedYuede[br]], `${br}月德`);
    }

    // 3. 魁罡全 60 日柱穷举：仅庚辰、壬辰、戊戌、庚戌命中
    const kuigangExpected = new Set(['庚辰', '壬辰', '戊戌', '庚戌']);
    const kuigangActual = new Set<string>();
    for (const dayGz of SIXTY_CYCLE) {
      const pillars = buildPillarFacts({ year: '甲子', month: '丙寅', day: dayGz, hour: '甲子' });
      const ss = calculateBaziShensha(pillars, 'male');
      if (ss.entries.some((e) => e.position === 'day' && e.name === '魁罡')) {
        kuigangActual.add(dayGz);
      }
    }
    assert.deepEqual(kuigangActual, kuigangExpected);
  });

  test('穷举核验：顺逆大运起运交脱运精确到分钟与跨立春/交节边界', () => {
    // 1. 10 年干 × 男女顺逆全校验（阳男阴女顺行，阴男阳女逆行）
    for (const stem of HEAVENLY_STEMS) {
      const yang = STEM_YINYANG[stem] === '阳';
      for (const gender of ['male', 'female'] as const) {
        const tl = calculateDecadalTimeline(Date.parse('2024-06-15T04:00:00Z'), gender, {
          yearStem: stem,
          monthPillar: '庚午',
        });
        const expectedDir = (gender === 'male' ? yang : !yang) ? 'forward' : 'backward';
        assert.equal(tl.direction, expectedDir, `${stem}${gender}`);
        assert.equal(tl.cycles[0]!.ganZhi, expectedDir === 'forward' ? '辛未' : '己巳');
      }
    }

    // 2. 精确到分钟（2 分钟 = 1 秒，1 小时 = 30 秒，1 天 = 12 分钟，1 月 = 6 小时，1 年 = 3 天）
    // 2024 立春精确时刻
    const { next: lichunTerm } = getSolarTermBoundaries(Date.parse('2024-02-04T00:00:00Z'), 'jie');
    assert.ok(lichunTerm);
    const lichunTs = lichunTerm.utcTimestamp;

    // 交节前 15 秒（0.5 小时 = 30 分钟）：阳男顺行起运应为 0y 0m 0d 0h 30m
    const before15s = calculateDecadalTimeline(lichunTs - 15_000, 'male', {
      yearStem: '癸', monthPillar: '乙丑', fortuneRule: 'exact-3days',
    });
    // 注意癸年阴男逆行，甲男才顺行：测试交节前 15 秒用阳干年模拟顺行
    const forward15s = calculateDecadalTimeline(lichunTs - 15_000, 'male', {
      yearStem: '甲', monthPillar: '乙丑', fortuneRule: 'exact-3days',
    });
    assert.deepEqual(forward15s.startAge, { years: 0, months: 0, days: 0, hours: 0, minutes: 30 });
    assert.equal(forward15s.firstTimestamp - (lichunTs - 15_000), 30 * 60_000);

    // 交节前 720 秒（12 分钟 -> 1 天）+ 30 秒（1 小时）+ 1 秒（2 分钟） = 751 秒
    const forwardDayHourMin = calculateDecadalTimeline(lichunTs - 751_000, 'male', {
      yearStem: '甲', monthPillar: '乙丑', fortuneRule: 'exact-3days',
    });
    assert.deepEqual(forwardDayHourMin.startAge, { years: 0, months: 0, days: 1, hours: 1, minutes: 2 });

    // 跨立春前后 1 秒：实盘四柱与大运顺逆同步翻转（2024 癸卯转甲辰）
    const preChart = buildPillarFacts({ year: '癸卯', month: '乙丑', day: '戊戌', hour: '庚申' });
    const postChart = buildPillarFacts({ year: '甲辰', month: '丙寅', day: '戊戌', hour: '庚申' });
    const preFortune = calculateBaziFortune(
      { basis: { precision: 'exact', utcTimestamp: lichunTs - 1000, earthRule: 'follow-fire' }, pillars: preChart } as Parameters<typeof calculateBaziFortune>[0],
      'male',
      { fortuneRule: 'exact-3days' },
    );
    const postFortune = calculateBaziFortune(
      { basis: { precision: 'exact', utcTimestamp: lichunTs + 1000, earthRule: 'follow-fire' }, pillars: postChart } as Parameters<typeof calculateBaziFortune>[0],
      'male',
      { fortuneRule: 'exact-3days' },
    );
    assert.equal(preFortune.direction, 'backward');
    assert.equal(postFortune.direction, 'forward');
    assert.equal(preFortune.cycles[0]!.ganZhi, '甲子');
    assert.equal(postFortune.cycles[0]!.ganZhi, '丁卯');
    assert.ok(postFortune.startAge.years >= 9 && postFortune.startAge.years <= 10, '刚过立春顺行应约 10 岁起运至惊蛰');
    assert.ok(preFortune.startAge.years >= 9 && preFortune.startAge.years <= 10, '立春前逆行应约 10 岁起运至小寒');
  });

  test('跨盘桥接：紫微运曜流曜叠宫信号与八字四库/用神成色接入互证证据层，且所有拆瘦模块导出 100% 兼容', async () => {
    // 1. 验证拆瘦后所有既有公开导出存在
    for (const fn of [
      'evaluateShaYaoCorroboration',
      'evaluateGuiRenCorroboration',
      'evaluateCrossSystemBalance',
      'evaluateBaziZiweiTiming',
      'evaluateBaziZiweiCorroboration',
      'formatBaziZiweiTiming',
      'formatCorroborationSection',
      'formatCrossSystemBalanceSection',
      'hasCompleteZiweiOrigin',
      'isStrongDayMasterStatus',
    ] as const) {
      assert.equal(typeof corroborationApi[fn], 'function', `bazi-ziwei-corroboration 缺少 ${fn}`);
    }
    for (const fn of [
      'isConstrainedZiweiStar',
      'buildCorroborationConditionsAndJudgment',
      'buildCrossSystemBalanceSignals',
      'formatBaziZiweiTiming',
      'formatCorroborationSection',
      'formatCrossSystemBalanceSection',
    ] as const) {
      assert.equal(typeof corroborationFormatApi[fn], 'function', `bazi-ziwei-corroboration-format 缺少 ${fn}`);
    }
    assert.equal(typeof renderUnknownBaziPrompt, 'function');
    for (const key of ['chapterAdapters', 'buildMingluClassics', 'buildSouthernHemisphereNote', 'buildAnchorInfoText', 'computeBirthClockSplitNotice', 'buildSections'] as const) {
      assert.ok(key in chapterTrimmerApi, `chapter-trimmer 缺少 ${key}`);
    }
    for (const fn of ['scoreSingleCalendarDay', 'buildDailyHoursTimeline', 'buildMonthlyTimeline', 'getYearlyMonthWindows', 'buildYearlyMonthsTimeline'] as const) {
      assert.equal(typeof fortuneTimelineApi[fn], 'function', `fortune/timeline 缺少 ${fn}`);
    }

    // 2. 八字四库开闭（辰为喜用财/水库）+ 用神成色接入 crossSystemBalance
    const pillars = buildPillarFacts({ year: '庚午', month: '辛巳', day: '庚辰', hour: '癸未' });
    const nat = buildNatalPatterns(pillars, '丙', 'standard');
    const patternEvidence = buildPatternEvidence(pillars, nat.patternOverview, '丙', nat.strength.status);
    const dir = buildNatalDirections(pillars, nat, '丙', '立夏', climateRules);
    const usefulGod = determineUsefulGod({
      pillars, ...nat, ...dir, patternEvidence, monthCommander: { stem: '丙' },
    });
    const branchOrder: EarthlyBranch[] = ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'];
    const palaceNames = ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '交友', '官禄', '田宅', '福德', '父母'];
    const mockPalaces: ZiweiPatternPalace[] = Array.from({ length: 12 }, (_, index) => ({
      index,
      name: palaceNames[index]!,
      earthlyBranch: branchOrder[index]!,
      isBodyPalace: index === 8,
      majorStars: index === 4
        ? [{ name: '武曲', type: 'major', scope: 'origin', brightness: '庙', mutagen: '禄' }]
        : index === 0
          ? [{ name: '紫微', type: 'major', scope: 'origin', brightness: '庙' }]
          : [],
      minorStars: index === 0
        ? [{ name: '左辅', type: 'soft', scope: 'origin' }, { name: '擎羊', type: 'tough', scope: 'origin', brightness: '庙' }]
        : [],
      adjectiveStars: [],
    }));
    const patterns = detectZiweiPatterns(mockPalaces);

    const bridged = corroborationApi.evaluateBaziZiweiCorroboration(
      {
        pillars,
        shensha: { entries: [{ name: '天乙贵人', position: 'year' }] },
        strength: nat.strength,
        patternOverview: nat.patternOverview,
        ordinaryPattern: nat.ordinaryPattern,
        patternEvidence,
        usefulGod,
      },
      {
        natal: { palaces: mockPalaces as unknown as corroborationApi.ZiweiCorroborationPalace[], patterns },
        reference: {
          localDateTime: '2026-06-15T12:00:00',
          layers: {
            yearly: {
              index: 0,
              name: '流年',
              mutagenPlacements: [],
            },
          },
          horoscopeStars: {
            yearly: [
              { name: '流魁', index: 0, branch: '寅', natalPalace: '命宫', scopePalace: '夫妻' },
            ],
          },
          horoscopeOverlays: [
            {
              kind: 'double-lu',
              label: '叠禄同宫',
              palaceIndex: 4,
              natalPalace: '财帛',
              branch: '午',
              stars: ['生年武曲化禄', '流禄'],
              detail: '财帛(午)叠见生年武曲化禄＋流禄',
            },
          ],
        },
      },
    );
    const allTopics = [
      ...bridged.crossSystemBalance.resonances,
      ...bridged.crossSystemBalance.complements,
      ...bridged.crossSystemBalance.tensions,
    ].map((s) => `${s.topic}:${s.baziSignal}`);
    assert.ok(allTopics.some((t) => /真神得用|藏而有底|虚浮无根|用神成色/.test(t)), 'crossSystemBalance 应接入用神成色信号');
    assert.ok(allTopics.some((t) => /库|墓/.test(t)), 'crossSystemBalance 应接入四库墓库开闭信号');
    assert.match(
      bridged.guiRen.effectConditions.find((c) => c.key === 'timing.period')?.detail ?? '',
      /流魁叠命宫/,
      'timing.period 条件应接入流曜叠宫命中',
    );

    // 3. 实盘 bazi-ziwei：evaluateBaziZiweiTiming 接入运曜/流曜叠宫与四库/成色，且 reprompt 一致与篡改拒绝
    const exactRes = await calculate('bazi-ziwei', {
      question: '今年与明年事业财运如何？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'female',
      referenceTime: '2026-06-15T04:00:00Z',
    });
    const timing = exactRes.data.corroboration?.timing;
    assert.ok(timing);
    assert.ok(timing.baziDepthNote && timing.baziDepthNote.includes('成色:'), 'timing 应携带八字用神成色与四库注记');
    assert.ok(Array.isArray(timing.horoscopeStarHighlights) && timing.horoscopeStarHighlights.length > 0, 'timing 应携带紫微运曜/流曜重点');
    assert.match(exactRes.prompt.text, /运曜流曜重点：/);
    const saved = JSON.parse(JSON.stringify(exactRes));
    const re = await reprompt({ method: 'bazi-ziwei', result: saved, question: '追问运限叠宫？' });
    assert.match(re.prompt.text, /运曜流曜重点：/);
    saved.data.corroboration.timing.baziDepthNote = '伪造';
    await assert.rejects(() => reprompt({ method: 'bazi-ziwei', result: saved, question: '追问' }), /不一致/);
  });

  test('L9_TRIPLE_PAREN 与 L13_LINE_WALL 根治回归：bazi-ziwei 未知合绊无三层括号，bazi 与 minglu 无超 380 字单行墙', async () => {
    // 1. 丁壬合绊（合而不化）未知时辰 bazi-ziwei：绝不出现 3 层括号嵌套
    const bzUnk = await calculate('bazi-ziwei', {
      question: '看事业与格局？',
      gender: 'male',
      birth: { year: 1992, month: 1, day: 18, clock: { kind: 'unknown' }, timezone: 8 },
    });
    for (const line of bzUnk.prompt.text.split('\n')) {
      assert.ok(maxParenDepth(line) < 3, `bazi-ziwei 不应出现 >=3 层括号嵌套: ${line}`);
    }

    // 2. bazi 紧凑流月长句与 minglu 全 10 体系紫微动态均 <= 380 字单行
    const bzLong = await calculate('bazi', {
      question: '明年事业与流月走势？',
      birth: { year: 1969, month: 7, day: 16, clock: { kind: 'exact', hour: 15, minute: 37, second: 43 }, timezone: 8, timeStandard: 'true-solar', longitude: 113.2644 },
      gender: 'female',
      referenceTime: '2026-11-17T04:00:00Z',
    });
    for (const line of bzLong.prompt.text.split('\n')) {
      if (line.startsWith('流月(')) {
        assert.ok(line.length <= 380, `流月首行不应超 380 字，实际 ${line.length}`);
      }
    }

    const mlAll = await calculate('minglu', {
      question: '未来两年海外迁移、婚姻感情与事业？',
      birth: { year: 1994, month: 1, day: 29, clock: { kind: 'exact', hour: 21, minute: 40, second: 0 }, timezone: 8 },
      gender: 'male',
      location: { longitude: 113.3, latitude: 23.1, locationName: '广州' },
      include: { all: true },
      currentTime: '2026-11-16T04:00:00Z',
      referenceTime: '2026-11-17T04:00:00Z',
    });
    for (const line of mlAll.prompt.text.split('\n')) {
      if (line.startsWith('- 紫微（独立）：')) {
        assert.ok(line.length <= 380, `minglu 紫微（独立）行不应超 380 字，实际 ${line.length}`);
      }
    }
  });
});
