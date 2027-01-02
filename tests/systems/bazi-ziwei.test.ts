import { assertCalculationParity, workerPost } from '../fixtures/worker';
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { getCivilDateTimeAtFixedOffset } from '../../src/systems/shared/civil-time';
import {
  formatNatalFlying,
  buildThreeTierMutagenOverlay,
  buildZiweiStructureHighlights,
  formatScopeFlyingHighlights,
  locateScopeMutagens,
} from '../../src/systems/ziwei-flying';
import { searchBaziDates } from '../../src/systems/bazi-reverse';
import { calculateBaziFortune } from '../../src/systems/bazi/fortune';
import { buildPillarFacts, calculateBaziPillars, resolveBaziYearGanZhi, buildPillarFact } from '../../src/systems/bazi/pillars';
import { detectBaziSpecialPatterns } from '../../src/systems/bazi/special-patterns';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { computeApproximateFortune, calculateUnknownBaziTime } from '../../src/systems/bazi/unknown-time';
import { extractCompactTimingLine } from '../../src/systems/hecan/evidence';
import { chinaParts } from '../../src/systems/luck';
import { calculateZiweiIndependentData, ziweiIndependent, type ZiweiExactData } from '../../src/systems/ziwei';
import {
  evaluateBaziZiweiCorroboration,
  evaluateGuiRenCorroboration,
  evaluateShaYaoCorroboration,
  hasCompleteZiweiOrigin,
  type BaziCorroborationInput,
  type ZiweiCorroborationInput,
  type ZiweiCorroborationPalace,
} from '../../src/systems/bazi-ziwei-corroboration';
import { analyzeZiweiPatternRelations, detectZiweiPatterns, type ZiweiPatternPalace } from '../../src/systems/ziwei-patterns';
import { calculateBaziShensha } from '../../src/systems/bazi/shensha';
import { evaluateSpousePalaceDeep } from '../../src/systems/bazi/direction-coverage';
import { alignBaziZiweiCharts } from '../../src/systems/bazi-ziwei-alignment';
import { baziZiweiIndependent } from '../../src/systems/bazi-ziwei';
import { baziIndependent } from '../../src/systems/bazi';
import { createHash } from 'node:crypto';
import { buildBaziDynamicTriggers, formatBaziDynamicTriggers } from '../../src/systems/bazi/dynamic-triggers';
import { generateQimen } from '../../src/systems/qimen/chart';
import { PALACE_NAMES, STAR_BRIGHTNESS, STAR_BRIGHTNESS_METADATA } from '../../src/systems/ziwei/constants';
import { buildZiweiFlyingTrace } from '../../src/systems/ziwei/flying-trace';
import { getMutagensByStem, getStarBrightness } from '../../src/systems/ziwei/stars';
import { type BaziZiweiView } from '../../src/systems/bazi-ziwei-header';
import { buildBaziZiweiTopicCorroborationBlock, resolveBaziZiweiCorroborationTopic } from '../../src/systems/bazi-ziwei-topic-corroboration';
import { applyPromptGuidance, buildPromptGuidance, mergeFrameworkIntoPrompt } from '../../src/prompt/prompt-guidance';
import { distillPromptForBrief, distillPromptForUser } from '../../src/prompt/prompt-profile';
import { buildExtremePattern } from '../../src/systems/bazi/extreme';
import { buildPatternEvidence } from '../../src/systems/bazi/pattern-evidence';
import { buildCongEr } from '../../src/systems/bazi/conger';
import { selectQiongtongExcerpt } from '../../src/systems/classics/bazi-qiongtong';
import { selectBaziClassics } from '../../src/systems/classics/bazi';
import { selectZiweiClassics, ZIWEI_FU_CLASSICS, ZIWEI_STAR_CLASSICS } from '../../src/systems/classics/ziwei';
import { buildZiweiAstrolabe } from '../../src/systems/ziwei/index';
import { aggregateBaziCompatibility } from '../../src/systems/bazi/compatibility-aggregate';
import { buildBaziCompatibility } from '../../src/systems/bazi/compatibility';
import {
  analyzeCrossChartShensha,
  analyzeCrossWealthTreasury,
  buildBaziSynastryRelationshipBlock,
  resolveSynastryRelationship,
  WEALTH_TREASURY_BY_DAY_ELEMENT,
} from '../../src/systems/bazi-synastry-topic';

describe("bazi ziwei", () => {
  const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } as const;
  const input = { question: '事业发展？', birth, gender: 'female', referenceTime: '2025-01-01T00:00:00Z' } as const;

  test('合参精确出生共用同一瞬时，两盘与独立方法一致并保留十项主题', async () => {
    const result = await calculate('bazi-ziwei', input);
    const bazi = await calculate('bazi', input), ziwei = await calculate('ziwei', input);
    assert.deepEqual(result.data.charts.bazi, bazi.data); assert.deepEqual(result.data.charts.ziwei, ziwei.data);
    assert.equal(result.data.alignment.kind, 'exact');
    assert.equal(result.data.alignment.timestamp, result.data.charts.bazi.chart.basis.utcTimestamp);
    assert.equal(result.data.alignment.timestamp, Date.parse(result.data.charts.ziwei.basis.utcDateTime));
    assert.deepEqual(result.data.themes.map((item: any) => item.id), ['overview', 'character', 'career', 'wealth', 'relationships', 'family', 'wellbeing', 'mobility', 'inner-world', 'timing']);
    assert.match(result.prompt.text, /【事业与发展】/); assert.match(result.prompt.text, /【大运与流年】/);
    assert.ok(result.prompt.text.includes(`旺衰模型${result.data.charts.bazi.chart.strength.status}`));
    assert.match(result.prompt.text, /取用与调候：基础有利/);
    assert.match(result.prompt.text, /【八字取用条件候选】/);
    assert.match(result.prompt.text, /【紫微相关宫位的本命宫干四化】/);
    const rows = result.prompt.text.split('【紫微相关宫位的本命宫干四化】\n')[1].split('\n\n')[0].split('\n');
    assert.equal(rows[0], '宫干支：禄/权/科/忌（星→宫）');
    assert.equal(rows.length, 13);
    for (const palace of result.data.charts.ziwei.natal.palaces) {
      const prefix = palace.name + palace.heavenlyStem + palace.earthlyBranch + '：';
      const fields = rows.find(line => line.startsWith(prefix))!.slice(prefix.length).split('/');
      assert.deepEqual(fields, [...'禄权科忌'].map(key => {
        const hit = palace.flyingTransformations.find(item => item.mutagen === key)!;
        const target = result.data.charts.ziwei.natal.palaces[hit.targetIndex];
        assert.deepEqual([hit.targetName, hit.targetBranch], [target.name, target.earthlyBranch]);
        return hit.star + '→' + hit.targetName + (hit.relation === 'self' ? '（自化）' : hit.relation === 'opposite' ? '（对宫）' : '');
      }));
    }
    assert.ok(result.prompt.text.includes(`（候选${result.data.charts.bazi.chart.ordinaryPattern.candidate}·`));
  });

  test('合参按主题及出生候选展示真实宫干四化，追问可切换主题', async () => {
    const birth = { year: 2024, month: 2, day: 4, clock: { kind: 'shichen', index: 8 }, timezone: 8 };
    const result = await calculate('bazi-ziwei', { question: '问题', birth, gender: 'female', prompt: { candidateIndex: 0, topic: 'career', ziweiSchools: ['feixing'] } });
    const chosen = result.data.alignment.candidates[0], natal = result.data.charts.ziwei.unknown.candidates[chosen.ziweiIndex].chart.natal;
    const career = natal.palaces.filter((p: any) => ['官禄', '命宫', '迁移', '财帛'].includes(p.name));
    assert.ok(result.prompt.text.includes(formatNatalFlying(career))); assert.match(result.prompt.text, /逐宫运限飞化按本命宫干映射参断/);
    const saved = JSON.parse(JSON.stringify(result));
    const reply = await reprompt({ method: 'bazi-ziwei', result: saved, question: '家庭？', prompt: { candidateIndex: 0, topic: 'family' } });
    const family = natal.palaces.filter((p: any) => ['父母', '兄弟', '子女', '田宅'].includes(p.name));
    assert.ok(reply.prompt.text.includes(formatNatalFlying(family)));
    saved.data.charts.ziwei.unknown.candidates[chosen.ziweiIndex].chart.natal.palaces[0].flyingTransformations[0].targetIndex = 99;
    await assert.rejects(() => reprompt({ method: 'bazi-ziwei', result: saved, question: '问题' }), /不一致/);
  });

  test('晚子规则不一致时提示差异，不能强行合并日柱', async () => {
    const late = { ...birth, clock: { kind: 'exact', hour: 23, minute: 30, second: 0 } };
    const current = await calculate('bazi-ziwei', { ...input, birth: late, ziweiRules: { dayDivide: 'current' } });
    assert.equal(current.data.charts.bazi.chart.pillars.day.ganZhi, '辛巳');
    assert.equal(current.data.charts.ziwei.natal.chineseDate.split(' ')[2], '庚辰');
    assert.match(current.prompt.text, /八字日柱辛巳与紫微排盘日柱庚辰不同/);
    const forward = await calculate('bazi-ziwei', { ...input, birth: late, ziweiRules: { dayDivide: 'forward' } });
    assert.doesNotMatch(forward.prompt.text, /八字日柱.*与紫微排盘日柱.*不同/);
  });

  test('合参展示实际日干化气状态而非自动认定成化', async () => {
    const result = await calculate('bazi-ziwei', { ...input, birth: { ...birth, day: 7 } });
    const transformation = result.data.charts.bazi.chart.transformation;
    assert.equal(transformation.status, '合绊（合而不化）');
    assert.ok(result.prompt.text.includes(`${transformation.pattern}（${transformation.status}）`));
  });

  test('合参保留曲直结构和已迁移格局排序', async () => {
    const source = { ...input, birth: { year: 1983, month: 3, day: 28, clock: { kind: 'exact', hour: 14, minute: 0, second: 0 }, timezone: 8 } };
    const result = await calculate('bazi-ziwei', source);
    assert.equal(result.data.charts.bazi.chart.patternOverview.pattern, '曲直格');
    assert.match(result.prompt.text, /曲直亥卯未木局（条件成立）/);
  });

  test('合参保留从儿条件和已迁移格局排序', async () => {
    const source = { ...input, birth: { year: 1987, month: 2, day: 23, clock: { kind: 'exact', hour: 8, minute: 0, second: 0 }, timezone: 8 } };
    const result = await calculate('bazi-ziwei', source);
    assert.equal(result.data.charts.bazi.chart.patternOverview.pattern, '从儿格');
    assert.match(result.prompt.text, /从儿三会食伤成气（条件成立）/);
  });

  async function assertAlignment(input: any) {
    const result = await calculate('bazi-ziwei', input), { alignment, charts } = result.data;
    assert.equal(alignment.kind, 'candidates');
    const bz = charts.bazi.unknown, zw = charts.ziwei.unknown;
    assert.equal(alignment.candidates.reduce((sum: number, item: any) => sum + item.endTimestamp - item.startTimestamp, 0), bz.source.endTimestamp - bz.source.startTimestamp - bz.source.excludedSeconds * 1000);
    for (const item of alignment.candidates) {
      const a = bz.segments[item.baziIndex], b = zw.candidates[item.ziweiIndex];
      assert.equal(item.startTimestamp, Math.max(a.startTimestamp, b.startTimestamp)); assert.equal(item.endTimestamp, Math.min(a.endTimestamp, b.endTimestamp));
      assert.equal(item.timezone, a.timezone); assert.equal(item.timezone, b.timezone);
      for (const timestamp of [item.startTimestamp, item.endTimestamp - 1000]) {
        const local = getCivilDateTimeAtFixedOffset(new Date(timestamp), item.timezone);
        const { clock: _clock, calendar: _calendar, leapMonth: _leap, ...rest } = input.birth;
        const exactBirth = { ...rest, year: local.year, month: local.month, day: local.day, calendar: 'solar', timezone: item.timezone, clock: { kind: 'exact', hour: local.hour, minute: local.minute, second: local.second } };
        const exactBazi = await calculate('bazi', { question: '问题', birth: exactBirth, gender: input.gender });
        const exactZiwei = await calculate('ziwei', { question: '问题', birth: exactBirth, gender: input.gender, rules: input.ziweiRules });
        assert.deepEqual(a.pillars, exactBazi.data.chart.pillars);
        assert.deepEqual(b.chart.natal, exactZiwei.data.natal);
      }
    }
    return result;
  }

  test('交节日未知时辰按真实交集对齐而不交叉组合', async () => {
    const source = { question: '综合？', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 }, gender: 'female', referenceTime: '2025-06-01T00:00:00Z', prompt: { topic: 'career' } };
    const result = await assertAlignment(source);
    assert.ok(result.data.alignment.candidates.length >= 14);
    assert.ok(result.data.alignment.candidates.length < result.data.charts.bazi.unknown.segments.length * result.data.charts.ziwei.unknown.candidates.length);
    assert.match(result.prompt.text, /只组合实际时间重叠/); assert.match(result.prompt.text, /【事业与发展】/);
    assert.match(result.prompt.text, /精确起运和岁运未计算/);
    const selected = await calculate('bazi-ziwei', { ...source, prompt: { topic: 'timing', candidateIndex: 0, detailLevel: 'professional', baziSchools: ['ziping'], ziweiSchools: ['sanhe'] } });
    assert.match(selected.prompt.text, /合参出生候选 0/); assert.match(selected.prompt.text, /精确起运或岁运未计算/); assert.match(selected.prompt.text, /三合/);
    await assert.rejects(() => calculate('bazi-ziwei', { ...source, prompt: { candidateIndex: 200 } }), /索引超出/);
  });

  test('夏令时与真太阳时交界下候选交集覆盖全部有效秒数', async () => {
    const source = { question: '问题', birth: { year: 2024, month: 11, day: 3, clock: { kind: 'shichen', index: 1 }, timeZoneId: 'America/New_York', timeStandard: 'true-solar', longitude: -74 }, gender: 'male', referenceTime: '2025-06-01T00:00:00Z' };
    const result = await assertAlignment(source);
    assert.equal(result.data.alignment.candidates.reduce((sum: number, item: any) => sum + item.endTimestamp - item.startTimestamp, 0), 3 * 3600_000);
    assert.deepEqual([...new Set(result.data.alignment.candidates.map((item: any) => item.timezone))], [-4, -5]);
    const restricted = await calculate('bazi-ziwei', { ...source, birth: { ...source.birth, timezone: -4 } });
    assert.equal(restricted.data.alignment.candidates.reduce((sum: number, item: any) => sum + item.endTimestamp - item.startTimestamp, 0), 3600_000);
  });

  test('主题、解读口径、原盘追问与输入校验', async () => {
    const selected = await calculate('bazi-ziwei', { ...input, prompt: { topic: 'wellbeing', detailLevel: 'concise', baziSchools: ['ziping'], ziweiSchools: ['sihua'] } });
    assert.match(selected.prompt.text, /身心与健康/); assert.match(selected.prompt.text, /医疗判断/); assert.match(selected.prompt.text, /子平/); assert.match(selected.prompt.text, /四化/);
    assert.doesNotMatch(selected.prompt.text, /【事业与发展】/);
    const saved = JSON.parse(JSON.stringify(selected));
    const continued = await reprompt({ method: 'bazi-ziwei', result: saved, question: '后续问题' });
    assert.match(continued.prompt.text, /身心与健康/); assert.match(continued.prompt.text, /后续问题/);
    saved.data.charts.ziwei.natal.palaces[0].name = '伪造';
    await assert.rejects(() => reprompt({ method: 'bazi-ziwei', result: saved, question: '问题' }), /不一致/);
    for (const invalid of [{ ...input, prompt: { candidateIndex: 0 } }, { ...input, referenceTime: '2025-01-01T00:00:00.123Z' }, { ...input, ziweiRules: { ageDivide: 'invalid' } }]) await assert.rejects(() => calculate('bazi-ziwei', invalid));
  });

  test('HTTP 和 MCP 返回同一合参，修改双盘被拒绝', async () => {
    const send = workerPost('bazi-ziwei');
    const saved = await assertCalculationParity(send, 'bazi-ziwei', input);
    assert.equal((await send('/api/prompt', { method: 'bazi-ziwei', result: saved, question: '追问' })).status, 200);
    saved.data.charts.bazi.chart.pillars.day.ganZhi = '伪造';
    assert.equal((await send('/api/prompt', { method: 'bazi-ziwei', result: saved, question: '追问' })).status, 400);
  });

  test('重历 47 小时民用日不遗漏出生交集', async () => {
    const input = { question: '问题', birth: { year: 1969, month: 9, day: 30, clock: { kind: 'unknown' }, timeZoneId: 'Pacific/Kwajalein' }, gender: 'female' };
    const result = await assertAlignment(input);
    const source = result.data.charts.bazi.unknown.source;
    assert.equal(source.endTimestamp - source.startTimestamp, 47 * 3600_000);
    assert.deepEqual([...new Set(result.data.alignment.candidates.map((item: any) => item.timezone))], [11, -12]);
  });

  test('外部修改返回的主题资料不会污染后续计算', async () => {
    const result = await calculate('bazi-ziwei', input);
    result.data.themes[0].label = '伪造';
    await assert.rejects(() => reprompt({ method: 'bazi-ziwei', result, question: '问题' }), /不一致/);
    const next = await calculate('bazi-ziwei', input);
    assert.equal(next.data.themes[0].label, '命局总纲');
  });

  test('八字与紫微 exact 模式在立春交节前后一秒与 23 点子时边界四柱完全一致', async () => {
    for (const birth of [
      { year: 2024, month: 2, day: 4, clock: { kind: 'exact', hour: 16, minute: 26, second: 52 }, timezone: 8 },
      { year: 2024, month: 2, day: 4, clock: { kind: 'exact', hour: 16, minute: 27, second: 10 }, timezone: 8 },
      { year: 2024, month: 5, day: 15, clock: { kind: 'exact', hour: 23, minute: 30, second: 0 }, timezone: 8 },
    ] as const) {
      const res = await calculate('bazi-ziwei', {
        question: '边界校准',
        birth,
        gender: 'female',
        ziweiRules: { yearDivide: 'exact', horoscopeDivide: 'exact', dayDivide: 'forward' },
      });
      const bz = res.data.charts.bazi.chart.pillars;
      const expectedChineseDate = `${bz.year.ganZhi} ${bz.month.ganZhi} ${bz.day.ganZhi} ${bz.hour.ganZhi}`;
      assert.equal(res.data.charts.ziwei.natal.chineseDate, expectedChineseDate);
    }
  });

  describe('bazi ziwei alignment and hecan', () => {
    const birth = (year: number, month: number, day: number, hour = 10, minute = 0, second = 0) => ({
      year, month, day, timezone: 8,
      clock: { kind: 'exact' as const, hour, minute, second },
    });
    const birthAt = (timestamp: number) => {
      const p = chinaParts(timestamp);
      return birth(p.year, p.month, p.day, p.hour, p.minute, p.second);
    };
    const person = (year: number, gender: 'male' | 'female') => ({ birth: birth(year, 6, 15), gender });

    test('起运范围等于逐秒正排的每步交运极值，含整年、取整日、逆行及闰日加年断点', async () => {
      const cases = [
        { start: '2024-03-02T10:21:45+08:00', gender: 'male', fortuneRule: 'exact-3days' },
        { start: '2024-03-04T22:21:45+08:00', gender: 'male', fortuneRule: 'round-day' },
        { start: '2024-02-07T16:26:00+08:00', gender: 'female', fortuneRule: 'exact-3days' },
        { start: '2024-01-18T04:54:00Z', gender: 'male', fortuneRule: 'exact-3days' },
      ] as const;
      for (const { start, gender, fortuneRule } of cases) {
        const first = Date.parse(start), end = first + 121_000;
        const range = await calculate('bazi', {
          question: '算起运', gender, rules: { fortuneRule },
          birthRange: { start, end: new Date(end).toISOString(), timezone: 8 },
        });
        const exact = [];
        for (let second = first; second < end; second += 1_000) {
          const chart = await calculateBaziPillars(birthAt(second), gender);
          exact.push(calculateBaziFortune(chart, gender, { fortuneRule }));
        }
        const approximate = range.data.unknown?.approximateFortune;
        assert.ok(approximate);
        for (const [index, cycle] of approximate.cycles.entries()) {
          assert.equal(cycle.startTimestamp, Math.min(...exact.map((item) => item.cycles[index].startTimestamp)));
          assert.equal(cycle.latestStartTimestamp, Math.max(...exact.map((item) => item.cycles[index].startTimestamp)));
          assert.equal(cycle.earliestEndTimestamp, Math.min(...exact.map((item) => item.cycles[index].endTimestamp)));
          assert.equal(cycle.endTimestamp, Math.max(...exact.map((item) => item.cycles[index].endTimestamp)));
        }
        // Exact seconds at the two retained spans must never pull in the excluded interior.
        const segments = range.data.unknown!.segments;
        const split = [{ ...segments[0], endTimestamp: first + 1000 }, { ...segments.at(-1)!, startTimestamp: end - 1000 }];
        const disjoint = computeApproximateFortune(split, gender, { fortuneRule });
        assert.equal(disjoint?.cycles[0].startTimestamp, Math.min(exact[0].firstTimestamp, exact.at(-1)!.firstTimestamp));
      }
    });

    test("历史夏令时同瞬的流日流时、农历换年与公历生日换岁一致", async () => {
      const civil = birth(1990, 6, 15, 23, 30);
      const { timezone: _timezone, ...clock } = civil;
      const source = { birth: { ...clock, timeZoneId: 'Asia/Shanghai' }, gender: 'male' as const, includeTimeline: true };
      for (const [referenceTime, ageDivide] of [
        ['1990-06-15T23:30:00+09:00', 'normal'],
        ['1991-02-14T23:30:00+08:00', 'normal'],
        ['1991-06-15T00:30:00+09:00', 'birthday'],
      ] as const) {
        const input = { ...source, referenceTime, rules: { ageDivide } };
        const iana = await calculateZiweiIndependentData(input);
        const fixed = await calculateZiweiIndependentData({ ...input, birth: { ...civil, applyChinaDst: true } });
        assert.ok('reference' in iana && 'reference' in fixed && iana.reference && fixed.reference);
        assert.equal(iana.reference.lunarDate, fixed.reference.lunarDate);
        for (const layer of ['daily', 'hourly', 'age'] as const) assert.deepEqual(iana.reference.layers[layer], fixed.reference.layers[layer]);
        assert.deepEqual(iana.reference.yearlyTimeline, fixed.reference.yearlyTimeline);
        if (ageDivide === 'birthday') assert.equal(iana.reference.layers.age.nominalAge, 2);
      }
    });

    test('历史反推保留儒略闰日及历法跳日，省略不可转排的机器范围', () => {
      const jump = searchBaziDates({ startYear: 1582, endYear: 1582, pillars: { year: '壬午', month: '庚戌', day: '甲戌', hour: '甲子' } }).candidates[0];
      assert.equal(jump.endTimestamp - jump.startTimestamp, 7_200_000);
      assert.match(jump.start, /^1582-10-04/);
      assert.match(jump.end, /^1582-10-15/);
      assert.deepEqual(jump.calendarLabels, { start: 'julian', end: 'gregorian' });
      const leap = searchBaziDates({ startYear: 1500, endYear: 1500, pillars: { year: '庚申', month: '己卯', day: '乙酉', hour: '庚辰' } }).candidates[0];
      assert.match(leap.start, /^1500-02-29/);
      for (const item of [jump, leap]) {
        assert.equal(item.birthRange, undefined);
        assert.match(item.transferLimitation!, /不可直接转排/);
      }
    });

    test('split-zi 按早晚独立反推，晚子时干规则可带回八字正排', async () => {
      for (const nightZiStemMode of ['current-day', 'next-day'] as const) {
        const rules = { ziHourMode: 'split-zi', nightZiStemMode } as const;
        const chart = await calculateBaziPillars(birth(2024, 6, 15, 23, 30), undefined, rules);
        const pillars = { year: chart.pillars.year.ganZhi, month: chart.pillars.month.ganZhi, day: chart.pillars.day.ganZhi, hour: chart.pillars.hour.ganZhi };
        const result = searchBaziDates({ startYear: 2024, endYear: 2024, pillars, rules });
        assert.deepEqual(result.candidates.map(({ start }) => start.slice(11, 13)), nightZiStemMode === 'current-day' ? ['00', '23'] : ['23']);
        for (const { birthRange, startTimestamp, endTimestamp } of result.candidates) {
          assert.ok(birthRange);
          assert.equal(Date.parse(birthRange.start), startTimestamp);
          assert.equal(Date.parse(birthRange.end), endTimestamp);
          assert.deepEqual(birthRange.rules, {yearBoundary: 'lichun', solarTermMode: 'exact-instant', ...rules});
          const forward = await calculate('bazi', { question: '核对四柱', birthRange, rules: birthRange.rules });
          assert.deepEqual(forward.data.unknown?.common, pillars);
        }
      }
    });

    test('紫微参考流月按实盘边界列正月、旧年腊月与闰月两段', async () => {
      const input = { ...person(1995, 'male'), question: '看2026年2月运势', includeTimeline: true, referenceTime: '2026-02-15T12:00:00+08:00' };
      const result = await calculate('ziwei', input);
      const block = result.prompt.text.split('参考流月：')[1].split('\n\n')[0];
      assert.match(block, /农历12月己丑.*流月命宫叠本命.*化/);
      assert.match(block, /农历1月庚寅.*流月命宫叠本命.*化/);
      assert.match(block, /2026-02-16 23:00/);
      const follow = await reprompt({ method: 'ziwei', result, question: '看2025年8月运势' });
      const leap = follow.prompt.text.split('参考流月：')[1].split('\n\n')[0];
      assert.match(leap, /农历闰6月（初一至十五）/);
      assert.match(leap, /农历闰6月（十六至月末）/);
      assert.match(leap, /农历7月/);
      const exact = await calculate('ziwei', { ...input, rules: { horoscopeDivide: 'exact' } });
      assert.match(exact.prompt.text, /参考流月：[\s\S]*节气丑月己丑[\s\S]*节气寅月庚寅/);
    });

    test("全书戊庚四化覆盖生年、宫干和运限", async () => {
      for (const [year, stem, science, avoid] of [
        [2028, '戊', '右弼', '天机'], [2020, '庚', '太阴', '天同'],
      ] as const) {
        const source = { ...person(year, 'male'), referenceTime: `${year}-07-15T12:00:00+08:00`, rules: { mutagenSchool: 'quanshu' as const } };
        const chart = await calculateZiweiIndependentData(source);
        assert.ok('natal' in chart && chart.reference);
        const findStar = (name: string) => chart.natal.palaces.flatMap((p) => [...p.majorStars, ...p.minorStars]).find((s) => s.name === name);
        assert.equal(findStar(science)?.mutagen, '科');
        assert.equal(findStar(avoid)?.mutagen, '忌');
        assert.equal(chart.reference.layers.yearly.mutagen[2], science);
        assert.equal(chart.reference.layers.yearly.mutagen[3], avoid);
        assert.ok(chart.natal.palaces.some((p) => p.heavenlyStem === stem && p.flyingTransformations[2].star === science));
      }
    });

    test('金神格火制得力取火忌水，水破或缺少取用规则的外格不可抢主格', async () => {
      const result = await calculate('bazi', { question: '格局', birth: birth(2020, 5, 6, 2), rules: { patternMode: 'special-first' } });
      assert.equal(result.data.chart?.patternOverview.pattern, '金神格');
      assert.deepEqual(result.data.chart?.usefulGod.favorableWuxing, ['火']);
      assert.deepEqual(result.data.chart?.usefulGod.unfavorableWuxing, ['水']);
      assert.match(result.prompt.text, /金神格以火制得力/);
      assert.deepEqual(result.data.chart?.usefulBaseline.favorable, ['火']);
      assert.deepEqual(result.data.chart?.usefulStrategy.unfavorable, ['水']);
      const wet = buildPillarFacts({ year: '癸亥', month: '丁巳', day: '己酉', hour: '乙丑' });
      const match = detectBaziSpecialPatterns(wet, buildDayMasterStrength(wet, '丙')).find(({ id }) => id === 'jin-shen');
      assert.equal(match?.status, '成中有破');
      assert.ok(match.breakingFactors.some((line) => /火制受破/.test(line)));
      const ordinary = await calculate('bazi', { question: '格局', birth: birth(1990, 1, 3, 12), rules: { patternMode: 'special-first' } });
      assert.equal(ordinary.data.chart?.patternOverview.pattern, '正财格');
      assert.ok(ordinary.data.chart?.patternOverview.externalCompanions?.some(({ name, status }) => name === '日德格' && status === '条件成立'));
    });

    test('辛日寅月甲丙并透为财主官兼，保留丙司权证据', async () => {
      const { data, prompt } = await calculate('bazi', { question: '取格', birth: birth(1903, 2, 12, 16) });
      assert.equal(data.chart?.patternOverview.pattern, '正财格');
      assert.deepEqual(data.chart?.ordinaryPattern.companionPatterns, [{ pattern: '正官格', rule: '正官', stem: '丙', positions: ['hour'], isCommander: true }]);
      assert.equal(data.chart?.ordinaryPattern.commander.stem, '丙');
      assert.match(prompt.text, /正官格兼格.*丙透且司权/);
    });

    test('紫微旬空保留同阴阳主空与另一宫副空，截路两星各自保留', async () => {
      const { data } = await calculate('ziwei', { ...person(2024, 'male'), question: '旬空' });
      assert.ok('natal' in data);
      const branchOf = (name: string) => data.natal.palaces.find((p) => p.adjectiveStars.some((star) => star.name === name))?.earthlyBranch;
      assert.deepEqual(['旬空', '副旬空', '截路', '空亡'].map(branchOf), ['寅', '卯', '申', '酉']);
      const yin = await calculate('ziwei', { ...person(2025, 'male'), question: '旬空' });
      assert.ok('natal' in yin.data);
      assert.ok(yin.data.natal.palaces.find((p) => p.earthlyBranch === '卯')?.adjectiveStars.some(({ name }) => name === '旬空'));
    });

    test('普通极弱盘与杀破狼动局保留强弱张力', async () => {
      const { data } = await calculate('bazi-ziwei', {
        question: '两盘结构', birth: birth(1992, 10, 7, 5), gender: 'male',
      });
      assert.ok(data.corroboration?.crossSystemBalance.tensions.some(({ topic }) => topic.includes('身弱 vs 紫微杀破狼')));
    });

    test('紫微合盘定点、逐年与叠合保留童限类型和范围', async () => {
      const result = await calculate('ziwei-synastry', {
        question: '同步运限', person1: person(2024, 'male'), person2: person(1990, 'female'),
        referenceTime: '2024-06-16T12:00:00+08:00', syncYears: { startYear: 2024, endYear: 2024 },
      });
      const expected = { kind: 'childhood', range: [1, 1] };
      assert.deepEqual(result.data.horoscopeComparison?.person1.decadalPeriod, expected);
      assert.deepEqual(result.data.annualSync?.years[0].person1?.decadalPeriod, expected);
      assert.match(result.prompt.text, /第一人\[童限（1–1岁）/);
      assert.match(result.prompt.text, /第一人童限入第二人本命/);
      assert.match((await reprompt({ method: 'ziwei-synastry', result, question: '追问运限' })).prompt.text, /童限（1–1岁）/);
    });

    test('八字合盘喜忌覆盖汇总由两向最终裁定派生', async () => {
      const { data: { compatibility } } = await calculate('bazi-synastry', {
        question: '喜忌互补', person1: { ...birth(1995, 6, 15), gender: 'male' }, person2: { ...birth(1990, 6, 15), gender: 'female' },
      });
      const statuses = Object.values(compatibility.finalUsefulGodCoverage).map(({ status }) => status);
      assert.deepEqual(statuses, ['已判定', '已判定']);
      assert.equal(compatibility.usefulGodCoverage.status, '已判定');
    });

    test('合参八字流年直接读取该柱十神', async () => {
      const result = await calculate('bazi', { ...person(1995, 'male'), question: '岁运', referenceTime: '2025-05-15T10:00:00+08:00' });
      assert.match(extractCompactTimingLine('bazi', { systemId: 'bazi', payload: {}, result })!, /流年乙巳（偏印）/);
    });

    test('命录双盘岁运、家庭与身心都有实际交叉锚点', async () => {
      const input = {
        ...person(1995, 'male'), question: '命录主题', include: { astrolabe: false, bazhai: false },
        referenceTime: '2025-05-15T10:00:00+08:00',
      };
      const overview = await calculate('minglu', input);
      const timing = overview.data.crossSynthesis.dimensions.find(({ id }) => id === 'timing');
      assert.match(timing?.baziFocus ?? '', /流年乙巳（偏印）/);
      assert.match(timing?.ziweiFocus ?? '', /流年乙巳/);
      assert.ok(overview.data.crossSynthesis.baziZiweiCorroboration?.timing);
      for (const topic of ['family', 'health'] as const) {
        const result = await calculate('minglu', { ...input, prompt: { topic } });
        const dim = result.data.crossSynthesis.dimensions.find(({ id }) => id === topic);
        assert.match(dim?.baziFocus ?? '', topic === 'family' ? /年柱.*时柱/ : /月柱.*日主.*调候/);
        assert.match(dim?.ziweiFocus ?? '', topic === 'family' ? /父母宫.*兄弟宫.*子女宫.*田宅宫/ : /疾厄宫.*福德宫/);
        assert.match((await reprompt({ method: 'minglu', result, question: '再问', prompt: { topic } })).prompt.text, new RegExp(dim!.label));
      }
    });
  });

  const PALACE_NAMES = [
    '命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄',
    '迁移', '交友', '官禄', '田宅', '福德', '父母',
  ] as const;

  function makeZiwei(
    overrides: Partial<Record<string, Partial<ZiweiCorroborationPalace>>> = {},
    reference?: ZiweiCorroborationInput['reference'],
  ): ZiweiCorroborationInput {
    return {
      natal: {
        palaces: PALACE_NAMES.map((name, index) => ({
          index,
          name,
          isBodyPalace: name === '官禄',
          majorStars: [],
          minorStars: [],
          adjectiveStars: [],
          ...overrides[name],
        })),
      },
      ...(reference ? { reference } : {}),
    };
  }

  function makeBazi(
    entries: Array<{ name: string; position: 'year' | 'month' | 'day' | 'hour' }>,
    strengthStatus = '身强',
  ): BaziCorroborationInput {
    return {
      pillars: {
        year: { zhi: '子' },
        month: { zhi: '卯' },
        day: { zhi: '午' },
        hour: { zhi: '酉' },
      },
      shensha: { entries },
      strength: { status: strengthStatus },
    };
  }

  test('羊刃与紫微煞曜互证：身强同参、身弱不认定权柄相济、落陷/资料不足判定', () => {
    const baziStrong = makeBazi([{ name: '羊刃', position: 'month' }], '身强');
    const ziweiSha = makeZiwei(
      {
        命宫: {
          minorStars: [{ name: '擎羊', type: 'tough', scope: 'origin', brightness: '庙' }],
        },
      },
      {
        localDateTime: '2025-01-01T08:00:00',
        layers: {
          yearly: { index: 0, name: '流年', mutagenPlacements: [] },
        },
      },
    );

    const harmonized = evaluateShaYaoCorroboration(baziStrong, ziweiSha);
    assert.equal(harmonized.hasBaziYangRen, true);
    assert.equal(harmonized.isHarmonized, true);
    assert.equal(harmonized.ziweiCheckStatus, 'checked');
    assert.deepEqual(harmonized.ziweiShaStars, ['擎羊(命宫)']);
    assert.equal(harmonized.effectConditions.find((c) => c.key === 'ziwei.sha-star-state')?.status, '满足');
    assert.equal(harmonized.effectConditions.find((c) => c.key === 'timing.period')?.status, '满足');
    assert.match(harmonized.judgment, /权柄相济/);

    const baziWeak = makeBazi([{ name: '羊刃', position: 'month' }], '身弱');
    const notHarmonized = evaluateShaYaoCorroboration(baziWeak, ziweiSha);
    assert.equal(notHarmonized.isHarmonized, false);
    assert.match(notHarmonized.judgment, /未满足身强条件/);

    const ziweiFallen = makeZiwei({
      迁移: {
        minorStars: [{ name: '火星', type: 'tough', scope: 'origin', brightness: '陷' }],
      },
    });
    const fallen = evaluateShaYaoCorroboration(baziStrong, ziweiFallen);
    assert.equal(fallen.effectConditions.find((c) => c.key === 'ziwei.sha-star-state')?.status, '不满足');

    const incompleteZiwei: ZiweiCorroborationInput = { natal: { palaces: [] } };
    assert.equal(hasCompleteZiweiOrigin(incompleteZiwei), false);
    const missingOrigin = evaluateShaYaoCorroboration(baziStrong, incompleteZiwei);
    assert.equal(missingOrigin.ziweiCheckStatus, 'origin-missing');
    assert.equal(missingOrigin.isHarmonized, false);
    assert.equal(missingOrigin.effectConditions.find((c) => c.key === 'ziwei.origin')?.status, '资料不足');
  });

  test('天乙贵人与辅弼魁钺互证：双盘命中、无默认亮度不判缺失及运限四化引动', () => {
    const baziGui = makeBazi([{ name: '天乙贵人', position: 'year' }]);
    const ziweiGui = makeZiwei(
      {
        官禄: {
          minorStars: [{ name: '左辅', type: 'soft', scope: 'origin' }],
        },
      },
      {
        localDateTime: '2025-06-01T12:00:00',
        layers: {
          decadal: {
            index: 1,
            name: '大限',
            mutagenPlacements: [{ mutagen: '科', star: '左辅', targetIndex: 8, natalPalace: '官禄' }],
          },
        },
      },
    );

    const gui = evaluateGuiRenCorroboration(baziGui, ziweiGui);
    assert.equal(gui.hasBaziTianYi, true);
    assert.equal(gui.isDoubleBlessed, true);
    assert.equal(gui.ziweiCheckStatus, 'checked');
    assert.deepEqual(gui.ziweiGuiStars, ['左辅(官禄)']);
    assert.equal(gui.effectConditions.find((c) => c.key === 'ziwei.gui-star-state')?.status, '满足');
    assert.equal(gui.effectConditions.find((c) => c.key === 'timing.period')?.status, '满足');
    assert.match(gui.judgment, /双盘贵人结构线索/);

    const empty = evaluateBaziZiweiCorroboration(makeBazi([]), makeZiwei());
    assert.equal(empty.shaYao.isHarmonized, false);
    assert.equal(empty.guiRen.isDoubleBlessed, false);
    assert.equal(empty.corroborationPoints.length, 2);
    assert.match(empty.summary, /八字紫微互证/);
  });

  test('bazi-ziwei 精确盘与候选盘输出 corroboration，reprompt 校验且拒绝篡改', async () => {
    const exactInput = {
      question: '事业与贵人？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'female',
      referenceTime: '2025-01-01T00:00:00Z',
    } as const;

    const exactResult = await calculate('bazi-ziwei', exactInput);
    assert.ok(exactResult.data.corroboration);
    assert.equal(exactResult.data.corroboration.shaYao.ziweiCheckStatus, 'checked');
    assert.equal(exactResult.data.corroboration.guiRen.ziweiCheckStatus, 'checked');
    assert.match(exactResult.prompt.text, /【跨体系互证与制衡】/);
    assert.match(exactResult.prompt.text, /煞曜同参（羊刃\/擎羊陀罗火铃）/);
    assert.match(exactResult.prompt.text, /贵人同参（天乙贵人\/辅弼魁钺）/);

    const savedExact = JSON.parse(JSON.stringify(exactResult));
    const repromptedExact = await reprompt({ method: 'bazi-ziwei', result: savedExact, question: '再追问？' });
    assert.match(repromptedExact.prompt.text, /【跨体系互证与制衡】/);

    const tamperedExact = JSON.parse(JSON.stringify(exactResult));
    tamperedExact.data.corroboration.shaYao.isHarmonized = !tamperedExact.data.corroboration.shaYao.isHarmonized;
    await assert.rejects(() => reprompt({ method: 'bazi-ziwei', result: tamperedExact, question: '追问' }), /不一致/);

    const candidateBirth = { year: 2024, month: 2, day: 4, clock: { kind: 'shichen', index: 8 }, timezone: 8 } as const;
    const unselected = await calculate('bazi-ziwei', { question: '问题', birth: candidateBirth, gender: 'female' });
    assert.equal('corroboration' in unselected.data, false);
    assert.match(unselected.prompt.text, /【跨体系互证与制衡】\n当前未锁定单一出生时辰，严禁合并跨盘互证；核定时辰后可展开对应单盘互证。/);

    const selected = await calculate('bazi-ziwei', {
      question: '问题',
      birth: candidateBirth,
      gender: 'female',
      prompt: { candidateIndex: 0 },
    });
    assert.ok(selected.data.corroboration);
    assert.match(selected.prompt.text, /煞曜同参（羊刃\/擎羊陀罗火铃）/);

    const savedSelected = JSON.parse(JSON.stringify(selected));
    const repromptedSelected = await reprompt({
      method: 'bazi-ziwei',
      result: savedSelected,
      question: '追问候选？',
      prompt: { candidateIndex: 0, topic: 'career' },
    });
    assert.match(repromptedSelected.prompt.text, /【跨体系互证与制衡】/);

    savedSelected.data.corroboration.guiRen.judgment = '伪造';
    await assert.rejects(() => reprompt({ method: 'bazi-ziwei', result: savedSelected, question: '追问' }), /不一致/);
  });

  test('回归：无禄权辅弼增力的纯杀破狼架构仍检出 hasShaPoLang 并触发八字身弱动静张力；童限层级标为童限', async () => {
    // 命宫三方四正含七杀、破军、贪狼，但无禄存/化禄/化权/辅弼，synergies 为空
    const ziweiUnboosted = makeZiwei({
      命宫: { majorStars: [{ name: '七杀', brightness: '庙' }] },
      财帛: { majorStars: [{ name: '贪狼', brightness: '旺' }] },
      官禄: { majorStars: [{ name: '破军', brightness: '得' }] },
    });
    const palaces = ziweiUnboosted.natal!.palaces!.map((p, idx) => ({
      ...p,
      earthlyBranch: ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'][idx],
    }));
    const patterns = detectZiweiPatterns(palaces);
    const zwRel = analyzeZiweiPatternRelations(palaces, patterns);
    assert.equal(zwRel.synergies.length, 0);
    assert.equal(zwRel.hasShaPoLang, true);

    const baziRes = await calculate('bazi', {
      question: '格局如何？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'female',
    });
    const baziChart = structuredClone(baziRes.data.chart);
    baziChart.strength.status = '身弱';
    baziChart.patternOverview.pattern = '正官格';
    const corrob = evaluateBaziZiweiCorroboration(baziChart, {
      natal: { palaces, patterns },
      reference: {
        localDateTime: '2026-05-01T12:00:00',
        decadalPeriod: { kind: 'childhood', range: [1, 5] },
        layers: {
          decadal: {
            index: 0,
            name: '童限',
            mutagenPlacements: [{ mutagen: '禄', star: '左辅', targetIndex: 0, natalPalace: '命宫' }],
          },
        },
      },
    });
    assert.equal(corrob.crossSystemBalance.dataStatus, '双盘格局资料完整');
    assert.ok(
      corrob.crossSystemBalance.tensions.some((t) => t.ziweiSignal.includes('杀破狼')),
      '无禄权辅弼增力的纯杀破狼也应触发身弱动静张力',
    );

    // buildThreeTierMutagenOverlay 传入童限标签时，输出应标为“童限”而非“大限”
    const overlayPalaces = palaces.map((p, idx) => ({
      ...p,
      majorStars: idx === 0 ? [{ name: '七杀', mutagen: '忌' }] : p.majorStars,
    }));
    const childhoodOverlay = buildThreeTierMutagenOverlay(
      overlayPalaces,
      [{ mutagen: '忌', star: '七杀', targetIndex: 0, natalPalace: '命宫', targetBranch: '寅', scopePalace: '命宫' }],
      undefined,
      '童限',
    );
    assert.equal(childhoodOverlay.length, 1);
    assert.match(childhoodOverlay[0].detail, /童限化忌七杀/);
    assert.doesNotMatch(childhoodOverlay[0].detail, /大限/);
  });

  test('Layer 3 Hardening: 冬至换年遵守当地时区偏移与天罗地网 any-pair 契约', () => {
    const dongzhi2024Utc = Date.UTC(2024, 11, 21, 9, 25, 0);
    assert.equal(resolveBaziYearGanZhi(dongzhi2024Utc, '甲辰', 'dongzhi', -5), '乙巳');
    assert.equal(resolveBaziYearGanZhi(dongzhi2024Utc, '甲辰', 'dongzhi', 8), '乙巳');

    const pillars = {
      year: buildPillarFact('甲子', '甲', false),
      month: buildPillarFact('丙辰', '甲', false),
      day: buildPillarFact('甲午', '甲', true),
      hour: buildPillarFact('甲戌', '甲', false),
    };
    const target = buildPillarFact('乙巳', '甲', false);
    const res = calculateBaziShensha(pillars, 'male', target, { tianLuoMode: 'any-pair' });
    const tianluo = res.entries.find((e) => e.name === '天罗地网');
    assert.ok(tianluo?.basis.some((b) => b.pillar === 'month' && b.value === '辰'));
  });

  test('Layer 3 Hardening: evaluateSpousePalaceDeep 透出结构化 gonghe 字段', () => {
    const p1 = {
      year: buildPillarFact('甲子', '甲', false),
      month: buildPillarFact('丙寅', '甲', false),
      day: buildPillarFact('甲申', '甲', true),
      hour: buildPillarFact('戊辰', '甲', false),
    };
    const p2 = {
      year: buildPillarFact('乙丑', '丙', false),
      month: buildPillarFact('丁卯', '丙', false),
      day: buildPillarFact('丙辰', '丙', true),
      hour: buildPillarFact('己未', '丙', false),
    };
    const deep = evaluateSpousePalaceDeep(p1, p2);
    assert.deepEqual(deep.gonghe, { element: '水', missingBranch: '子' });
  });

  test('Layer 3 Hardening: alignBaziZiweiCharts 统一基准校验与未知时辰合参透传', async () => {
    const basis = { utcTimestamp: 1000, timeStandard: 'true-solar', longitude: 116 } as const;
    const bazi = { chart: { basis } };
    const utcDateTime = new Date(basis.utcTimestamp).toISOString();
    const aligned = alignBaziZiweiCharts(bazi, { basis: { utcDateTime, timeStandard: 'true-solar', longitude: 116 } });
    assert.deepEqual(aligned, { kind: 'exact', timestamp: basis.utcTimestamp });
    const mismatch = alignBaziZiweiCharts(bazi, { basis: { utcDateTime, timeStandard: 'civil' } });
    assert.equal(mismatch.kind, 'incompatible');
    assert.match(mismatch.reason, /时间基准/);

    const res = await baziZiweiIndependent({
      birth: {
        year: 1990,
        month: 5,
        day: 15,
        clock: { kind: 'unknown' },
        timezone: 8,
      },
      gender: 'male',
      referenceTime: '2026-06-15T12:00:00+08:00',
      question: '看看整体格局',
    });
    assert.equal(res.data.alignment.kind, 'candidates');
    assert.equal(res.promptMeta.hasTiming, true);
  });

  test('Layer 3 Round 2: 八字流月时间线遵守冬至规则、紫微生日换岁不提前1小时、合参同瞬遵循出生时区', async () => {
    const bz = await baziIndependent({
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
      gender: 'male',
      rules: { yearBoundary: 'dongzhi' },
      timelineYear: 2024,
      question: '看流月',
    });
    const chous = bz.data.timeline?.segments.filter((s) => s.month.zhi === '丑');
    assert.ok(chous && chous.length > 0 && chous.every((s) => s.year.ganZhi === '乙巳'));

    const zw = await ziweiIndependent({
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
      gender: 'male',
      rules: { ageDivide: 'birthday', dayDivide: 'forward' },
      referenceTime: '2026-05-01T12:00:00+08:00',
      prompt: { scope: 'monthly' },
      question: '看流月',
    });
    // 生日 05-15 换岁应落在 05/15 00:00 而非 05/14 23:00
    assert.ok(!zw.prompt.text.includes('05/14 23:00'));

    const bzZw = await baziZiweiIndependent({
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: -5 },
      gender: 'male',
      referenceTime: '2026-06-15T12:00:00-05:00',
      question: '合参岁运',
    });
    assert.ok(bzZw.prompt.text.includes('-05:00') || bzZw.prompt.text.includes('UTC-5'));
  });
});

describe("bazi ziwei qimen evidence", () => {
  const currentTime = '2026-06-15T04:00:00Z';
  const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 };
  const sha256 = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

  test('八字逐柱取天克地冲、伏吟、反吟和辰戌库冲的证据', () => {
    const natal = buildPillarFacts({ year: '甲子', month: '丙寅', day: '甲辰', hour: '壬戌' });
    const pillar = (ganZhi: string) => buildPillarFact(ganZhi, natal.day.gan);
    const result = buildBaziDynamicTriggers(natal, { dayun: pillar('甲辰'), year: pillar('庚午'), month: pillar('戊戌') });
    const repeat = result.pillarPairs.find((item) => item.position === 'day' && item.layer === 'dayun')!;
    assert.ok(repeat.fuyin);
    assert.equal(repeat.fanyin, false);
    const fullClash = result.pillarPairs.find((item) => item.position === 'year' && item.layer === 'year')!;
    assert.ok(fullClash.heavenlyControlEarthlyClash && fullClash.fanyin && fullClash.evidence.fullClash);
    assert.deepEqual([fullClash.evidence.controllingStem, fullClash.evidence.controlledStem], ['庚', '甲']);
    const monthClash = result.pillarPairs.find((item) => item.position === 'day' && item.layer === 'month')!;
    assert.ok(monthClash.heavenlyControlEarthlyClash && monthClash.fanyin);
    assert.equal(monthClash.evidence.stemClash, false);
    assert.equal(monthClash.evidence.controllingStem, '甲');

    const storehouse = result.storehouseClashes.find((item) => item.position === 'day' && item.layer === 'month')!;
    assert.deepEqual([storehouse.storehouse, storehouse.clashingBranch, storehouse.storehouseElement], ['辰', '戌', '水']);
    assert.deepEqual(storehouse.contents, [
      { stem: '戊', tenGod: '偏财', family: '财' }, { stem: '乙', tenGod: '劫财', family: '比劫' }, { stem: '癸', tenGod: '正印', family: '印' },
    ]);
    for (const candidate of ['甲午', '庚子', '丙子']) {
      const single = buildBaziDynamicTriggers(natal, { year: pillar(candidate) });
      assert.ok(single.pillarPairs.every((item) => item.position !== 'year'), candidate);
      assert.deepEqual(single.storehouseClashes, []);
    }
    assert.doesNotMatch(formatBaziDynamicTriggers(result, 1), /流月/);
    assert.match(formatBaziDynamicTriggers(result, 2), /辰六冲，冲水库藏戊偏财/);
  });

  test('八字岁运并临分辨喜忌，三合三会归并单层与双层合补并拒缺支未成局', () => {
    const natal = buildPillarFacts({ year: '甲子', month: '丙寅', day: '甲辰', hour: '壬戌' });
    const pillar = (ganZhi: string) => buildPillarFact(ganZhi, natal.day.gan);
    const pair = buildBaziDynamicTriggers(natal, { dayun: pillar('庚午'), year: pillar('庚午') },
      { favorableWuxing: ['火'], unfavorableWuxing: ['金'] }, () => true).concurrence!;
    assert.equal(pair.ganZhi, '庚午');
    assert.deepEqual(pair.stem, { element: '金', tenGod: '七杀', condition: '忌' });
    assert.equal(pair.branch.condition, '喜用');
    assert.equal(pair.yangBlade, true);
    assert.match(pair.classic.source, /三命通会·论太岁/);
    assert.match(pair.classic.favorable, /财、官、印/);
    assert.match(pair.classic.unfavorable, /羊刃、七杀/);
    assert.equal(buildBaziDynamicTriggers(natal, { dayun: pillar('庚子'), year: pillar('庚午') }).concurrence, null);
    assert.equal(buildBaziDynamicTriggers(natal, { dayun: pillar('庚午'), month: pillar('庚午') }).concurrence, null);

    const { formations } = buildBaziDynamicTriggers(natal, { dayun: pillar('戊申'), year: pillar('丁卯') });
    assert.deepEqual(formations.map(({ name, element, missingBranch, layer }) => [name, element, missingBranch, layer]), [
      ['三合局', '水', '申', 'dayun'], ['三会局', '木', '卯', 'year'],
    ]);
    assert.deepEqual(formations[0].natalMembers.map((member) => member.position), ['year', 'day']);
    const combined = buildBaziDynamicTriggers({ ...natal, year: pillar('乙丑') }, { dayun: pillar('戊申'), year: pillar('甲子') });
    const shenZiChen = combined.formations.find((item) => item.branches.join('') === '申子辰');
    assert.ok(shenZiChen);
    assert.deepEqual(shenZiChen.missingBranches, ['申', '子']);
    assert.deepEqual(shenZiChen.layers, ['dayun', 'year']);

    const complete = { ...natal, hour: pillar('戊申') };
    const incomplete = { ...natal, year: pillar('乙丑') };
    for (const [original, dynamic] of [
      [complete, { dayun: pillar('戊申'), year: pillar('甲子') }],
      [incomplete, { dayun: pillar('戊申'), year: pillar('乙丑') }],
    ] as const) {
      const result = buildBaziDynamicTriggers(original, dynamic);
      assert.ok(result.formations.every((item) => item.branches.join('') !== '申子辰'));
    }
  });

  test('八字参考时刻和立春年时间线开放结构化引动，旧结果可追问', async () => {
    const input = { birth, gender: 'male', currentTime, question: '今年的岁运如何？' };
    const natal = await calculate('bazi', input);
    assert.ok(!('dynamicTriggers' in natal));
    const result = await calculate('bazi', { ...input, referenceTime: currentTime, timelineYear: 2026 });
    assert.ok('dynamicTriggers' in result && result.dynamicTriggers);
    assert.equal(result.dynamicTriggers.timeline?.length, result.data.timeline.segments.length);
    const currentSegment = result.dynamicTriggers.timeline!.find((item) =>
      item.startTimestamp <= Date.parse(currentTime) && Date.parse(currentTime) < item.endTimestamp);
    assert.deepEqual(result.dynamicTriggers.reference, currentSegment?.triggers);
    assert.match(result.prompt.text, /【岁运引动证据】/);
    const { dynamicTriggers: _extension, ...oldResult } = result;
    const saved = JSON.parse(JSON.stringify(oldResult));
    const follow = await reprompt({ method: 'bazi', result: saved, currentTime, question: '复核引动' });
    assert.match(follow.prompt.text, /【岁运引动证据】/);
    const originalOnly = await reprompt({ method: 'bazi', result: saved, currentTime, question: '只看本命', prompt: { scope: 'natal' } });
    assert.doesNotMatch(originalOnly.prompt.text, /【岁运引动证据】/);
    saved.data.located.year.ganZhi = '伪造';
    await assert.rejects(() => reprompt({ method: 'bazi', result: saved, currentTime, question: '复核' }), /不一致/);
  });

  test('紫微合成宫干图追踪离心、对宫向心、忌冲回源及同化返回回路', () => {
    const changed: Record<string, number> = { '0禄': 4, '4禄': 0, '0忌': 6, '6忌': 0, '10权': 4 };
    const palaces = PALACE_NAMES.map((name, index) => ({
      name, index, earthlyBranch: STAR_BRIGHTNESS_METADATA.branchOrder[index], heavenlyStem: '辛',
      flyingTransformations: (['禄', '权', '科', '忌'] as const).map((mutagen) => ({
        mutagen, star: '文昌', targetIndex: changed[`${index}${mutagen}`] ?? index,
      })),
    }));
    const trace = buildZiweiFlyingTrace(palaces, 'default');
    assert.deepEqual(trace.sources.map(({ palace }) => palace.name), ['命宫', '财帛', '官禄', '夫妻']);
    const [ming, wealth, career] = trace.sources;
    const mingJi = ming.flights[3];
    assert.equal(mingJi.direction, 'centripetal');
    assert.equal(mingJi.target.name, '迁移');
    assert.equal(mingJi.jiClash?.target.name, '命宫');
    assert.equal(mingJi.jiClash?.returnsToSource, true);
    assert.equal(career.flights[3].direction, 'centrifugal');
    assert.equal(career.flights[3].jiClash?.target.name, '夫妻');
    assert.equal(career.flights[3].jiClash?.returnsToSource, false);
    assert.equal(career.incomingCentripetal[0].source.name, '夫妻');
    assert.ok(ming.cycles.some(({ mutagen, path }) => mutagen === '禄' &&
      path.map(({ target }) => target.index).join(',') === '4,0'));
    assert.equal(wealth.cycles.length, 0);
    assert.ok(ming.flights.slice(0, 3).every((flight) => !flight.jiClash));
  });

  test('紫微实盘化星和底本校勘，默认与显式飞星启用及旧盘追问', async () => {
    const input = { question: '飞化落点如何？', birth, gender: 'male', currentTime };
    const result = await calculate('ziwei', input);
    assert.ok('flyingTrace' in result && result.flyingTrace && 'brightnessMetadata' in result);
    const data = result.data as ZiweiExactData;
    for (const { flights } of result.flyingTrace.sources) {
      for (const [index, flight] of flights.entries()) {
        const source = data.natal.palaces[flight.source.index];
        const target = data.natal.palaces[flight.target.index];
        assert.equal(getMutagensByStem(source.heavenlyStem, 'default')[index], flight.star);
        assert.ok([...target.majorStars, ...target.minorStars].some((star) => star.name === flight.star));
      }
    }
    assert.deepEqual(result.brightnessMetadata, STAR_BRIGHTNESS_METADATA);
    assert.equal(STAR_BRIGHTNESS_METADATA.branchOrder.join(''), '寅卯辰巳午未申酉戌亥子丑');
    assert.equal(Object.keys(STAR_BRIGHTNESS).length, 20);
    assert.ok(Object.values(STAR_BRIGHTNESS).every((row) => row.length === 12));
    assert.equal(getStarBrightness('文曲', 4), '陷');
    assert.deepEqual(STAR_BRIGHTNESS_METADATA.comparisons[0], {
      star: '文曲', branch: '午', engine: '陷', quanshu: '庙', zhongzhou: '陷', iztro: '陷',
    });
    assert.match(result.prompt.text, /【本命飞星四化闭环】/);
    const zhongzhou = await calculate('ziwei', { ...input, rules: { mutagenSchool: 'zhongzhou' }, prompt: { schools: ['zhongzhou'] } });
    assert.ok(!('flyingTrace' in zhongzhou));
    assert.doesNotMatch(zhongzhou.prompt.text, /【本命飞星四化闭环】/);
    const feixing = await calculate('ziwei', { ...input, rules: { mutagenSchool: 'zhongzhou' }, prompt: { schools: ['feixing'] } });
    assert.ok('flyingTrace' in feixing && feixing.flyingTrace);
    assert.equal(feixing.flyingTrace.mutagenSchool, 'zhongzhou');
    const { brightnessMetadata: _metadata, flyingTrace: _trace, ...legacy } = result;
    const saved = JSON.parse(JSON.stringify(legacy));
    assert.match((await reprompt({ method: 'ziwei', result: saved, question: '飞星追问', currentTime })).prompt.text, /【本命飞星四化闭环】/);
    saved.data.natal.palaces[0].heavenlyStem = '伪造';
    await assert.rejects(() => reprompt({ method: 'ziwei', result: saved, question: '复核', currentTime }), /不一致/);
  });

  // 固定追问时刻，保存地心八相、精确时间边界和各派专属核验。
  const qimenFixtures = [
    {
      "method": "qimen",
      "input": {
        "currentTime": "2026-06-15T04:00:00Z",
        "question": "工作如何？",
        "qimen": {
          "scope": "hour",
          "method": "zhuanpan",
          "juMethod": "chaibu"
        },
        "divinationTime": "2026-06-15T04:00:00Z"
      },
      "digest": "b80c761f7a25eafa69492d8a45a0e2c6c007d2fc3c8bda3e4c6f824427fc56b9",
      "prompt": "fb93851412c0ad44f380456f817e6b9ae62d3738cb457797c88bb31ff74c4e4f"
    },
    {
      "method": "qimen",
      "input": {
        "currentTime": "2026-06-15T04:00:00Z",
        "question": "工作如何？",
        "qimen": {
          "scope": "hour",
          "method": "zhuanpan",
          "juMethod": "zhirun",
          "centerPalace": "yang-gen8-yin-kun2"
        },
        "divinationTime": "2016-06-10T04:00:00Z"
      },
      "digest": "aa02232178d180eabbd5507fc29c791b7a02d0398aa3c01f28ce3b6ecfa3c489",
      "prompt": "c38a9b2d1a8f4a8ed7eace58a636dda03f6fec6d64384d26c5aabd38eb2bde80"
    },
    {
      "method": "qimen",
      "input": {
        "currentTime": "2026-06-15T04:00:00Z",
        "question": "工作如何？",
        "qimen": {
          "scope": "hour",
          "method": "feipan",
          "juMethod": "zhirun",
          "feipanMode": "all-fly",
          "timeStandard": "true-solar",
          "longitude": 116.4
        },
        "divinationTime": "2024-02-04T08:30:00Z"
      },
      "digest": "130069a67219d10a24bc2a52777ffc30d67a8d02ccead26dedc7b267dcffca55",
      "prompt": "c2638a4a86452cfe9461c67c573ce075f80ff8699998e8aae5ae47ebfbe2a0a2"
    },
    {
      "method": "qimen",
      "input": {
        "currentTime": "2026-06-15T04:00:00Z",
        "question": "工作如何？",
        "qimen": {
          "scope": "day",
          "method": "feipan",
          "juMethod": "chaibu",
          "timeStandard": "civil",
          "timezone": -4
        },
        "divinationTime": "2026-06-15T04:00:00Z"
      },
      "digest": "dfef1769b6b9d0b30ef0fd5833d0bdb647897145a9d30641370d93881e8b35ab",
      "prompt": "5db282db4da76d03b449ea81c7498df67be37fdb9c79054ee686c71c89b12806"
    },
    {
      "method": "qimen",
      "input": {
        "currentTime": "2026-06-15T04:00:00Z",
        "question": "工作如何？",
        "qimen": {
          "scope": "month",
          "method": "zhuanpan"
        },
        "divinationTime": "2016-06-10T04:00:00Z"
      },
      "digest": "1e32977f0c12937367e814049ccdbe58ec9ebedf6ccd04c9c74551486c2ecab6",
      "prompt": "bdaadcbb26f6316a659a96a8d4d9eb8320fc020b00ddc9f7e9d9c8229d9ba370"
    },
    {
      "method": "qimen",
      "input": {
        "currentTime": "2026-06-15T04:00:00Z",
        "question": "工作如何？",
        "qimen": {
          "scope": "year",
          "method": "feipan"
        },
        "divinationTime": "2024-02-04T08:30:00Z"
      },
      "digest": "6b87a233118947a108731f574e56299e0993ceebf7ea778ba92034b70dd4a7dd",
      "prompt": "6dfe7a28d42a26d3d4d84982e68a0f59396e1c323f68088181ddbebaf71227f7"
    },
    {
      "method": "qimen-lifetime",
      "input": {
        "question": "问题",
        "birth": {
          "year": 1990,
          "month": 5,
          "day": 15,
          "hour": 14,
          "minute": 30,
          "second": 0,
          "timezone": 8
        },
        "gender": "male",
        "stagePolicy": {
          "model": "decadalGanzhi"
        },
        "currentTime": "2026-06-15T04:00:00Z"
      },
      "digest": "0053d539d89cdf356303663b2560397cee3e11b1efb4c22ca79ccbf26116b194",
      "prompt": "5258849e82db79b1fe580f1f4f5c6c8e59f62f32a77414d5f54ef05c83899c2a"
    }
  ] as const;

  const originalFieldDigests = {
    "timezoneOffsetMinutes": "cff7eff84dabbd54983a0aeb4272f4e837e4748894508ba4e93a36572441a20b",
    "method": "19a8e68c58acb6c9542fe66fa6aaf79f72f25cd4301c1cc274bda4d4900904ca",
    "scope": "48a6f41a2ae3f4b9be62ef6ca88f0f44f49e1b424069f62e6ff44c6014823746",
    "juMethod": "51e2ddee4a669eaf455e31bd1e7dfb38b144be68c7e605ed207dbd06caf538e9",
    "timeInfo": "1a4c724858f8b4689cefe0cee36b6ade1cef9d673a750982c9ebb90cc3eb4a39",
    "ganzhi": "4b461e80698d402c212f01445bb79fd36ed28366514ef18b4478b6296ddbcd6f",
    "isYangDun": "ccf56c22c149f231ac18f467bce7e82e6a568008e3ed687324afbf0c91af9942",
    "juShu": "82ddd4aba3d8a795355e7b0d2b2f245ad32a37e742fdd6dc06c9ef712e2e4ad1",
    "zhiFu": "2f25466d9d9a20203effa70244234076e7214bda7b96cecefa69869f00b0b676",
    "zhiShi": "f8712988de8433766ccfaab37accc7e7957c4f03e47cbc78c43af79ce499cf0a",
    "patternTags": "719fe17d39154bf04a00f2acda3cdc952e10a63b04bcb9e5aea4eb4ff5151d2e",
    "patternDetails": "99aadc363ff6e134304751726f3f886da2f89f91320c7f8c061ba0fb860e567c",
    "palaceInsights": "367ccc9d2c566587f505209f3dc25b34705e575b857c1775570becfaca428255",
    "voidBranches": "c76121f1ddbb7fcc8343877a19dbe755f9e7894578691613f244aef37ca82440",
    "voidPalaces": "8f498664f22e59a20a0ab83d8b6816d6b8687e8d692014d26133d7a5cb8bba6c",
    "horseStar": "767fc2fdfd1c5939b03d08abf94c602f617a70db218f9c02a1bb7681fc7ea927",
    "specialConditions": "cf57965ab8f90e64086118dfff24318eb9cc22d8bbe55831361034e9bf81c695",
    "seasonality": "72d6f4f4e387ec759f26c237e0ac43c47920c7927f19ec79a7d2337253316ee7",
    "jiuGongGe": "a25e6c42ae7938aaf2dcb3dbec0d8ddcdd507d661197dfc24c5831d75b262a29",
    "classicPatterns": "5904ec9b8d4e6591d846251164615e3bed909aa0f8c2f8174f0daa47963f2542",
    "stemRelations": "4469bd0ee28447111e34949ed7c3716e6d8687ff3f5c1cc346f11c0a68d931d4",
    "patternCombos": "1c29c8806d9ac903fe7fb8ff69abd8c77288cf41c11264f252cf063fb8e7b54b",
    "directions": "096ef7a32b6bd323f0e093f1907d85c56af93e8123229cb78056ad13cbb4381d",
    "yingQi": "7da5aea5dc46f6fc6619ab7cf62e432b3a35956bfcbafa3da3367492d2f4ba9c",
    "timestamp": "4b8510ad12a649998d537bd7e65cfa8e77f111505b6c3500b8cea4fa30d5afce",
    "centerPalace": "1e2b5653a44827ed5630c455752731a8c0645d303c9e2f549392c024121f4a95",
    "feipanMode": "ace862a351152fb51406d9c878eb647cbd7336b7b5c9fa9c16c532ab3362e9a9"
  };

  test('奇门 192 个时日月年局逐宫核对十干迫制，并保留全部字段与格局排列摘要', () => {
    const fields = new Map<string, ReturnType<typeof createHash>>();
    const scopes = ['hour', 'day', 'month', 'year'] as const;
    const juMethods = ['chaibu', 'zhirun', 'maoshan'] as const;
    const variants = [
      ['zhuanpan', 'kun2', undefined],
      ['zhuanpan', 'yang-gen8-yin-kun2', undefined],
      ['feipan', undefined, 'star-only'],
      ['feipan', undefined, 'all-fly'],
    ] as const;
    for (let month = 0; month < 12; month++) {
      const date = new Date(Date.UTC(2025, month, 6, month * 2, 30));
      for (const [method, centerPalace, feipanMode] of variants) for (const scope of scopes) {
        const data = generateQimen(date, method, scope, juMethods[month % juMethods.length], undefined, 480, undefined, {
          seasonality: false, evidence: false, centerPalace, feipanMode,
        });
        // 独立依十干迫制口诀映射宫号，天禽寄干同取，飞盘中五不属生死方。
        const byStem = { 甲: [6, 7], 乙: [6, 7], 丙: [1], 丁: [1], 戊: [3, 4], 己: [3, 4], 庚: [9], 辛: [9], 壬: [2, 8], 癸: [2, 8] };
        const expected = data.jiuGongGe.flatMap(({ gong, name, tianPan }) =>
          [tianPan.stem, tianPan.companionStem].filter(stem => stem && byStem[stem]?.includes(gong)).map(stem => name + '天盘' + stem));
        const facts = data.patternCombos.find(({ name }) => name === '十干迫制')?.sources ?? [];
        assert.deepEqual(facts.map(text => text.split('属')[0]).sort(), expected.sort());
        for (const [key, value] of Object.entries(data)) {
          if (!fields.has(key)) fields.set(key, createHash('sha256'));
          fields.get(key)!.update(JSON.stringify([value]));
        }
      }
    }
    const actual = Object.fromEntries(Array.from(fields, ([key, hash]) => [key, hash.digest('hex')]));
    assert.deepEqual(actual, originalFieldDigests);
  });

  test('奇门候选应期、终身局与存档追问的完整输出黄金样例', async () => {
    // 逐项对照原快照宫位。制约按同宫同项一次计入，格局项权重 1.15 后四舍五入。
    const followFacts = [
      // 天蓬临巽四开门、休门临离九，金克木与水克火为两处门迫。加时干宫旬空。
      [/时干宫逢旬空、值符宫门迫、值使宫门迫/u, /吉凶门分见：值使临休门，时干临伤门/u, /弊病重扣-37，格局分13\/100/u],
      // 置闰阳遁中五癸，天禽随天任到离，中五地盘按输入寄艮。
      [/中五：寄干癸（天寄离九·地艮八）/u, /弊病重扣-25，格局分35\/100/u],
      // 全飞天辅与杜门同在坎一，子空。
      [/值符\/值使宫逢旬空/u, /弊病重扣-9，格局分50\/100/u],
      // 日家庚在艮八，击刑、入墓、丑空各一次。天禽与死门同在坤二，癸墓一次。
      [/日干宫庚击刑、日干宫庚入墓、日干宫逢旬空、值符\/值使宫癸入墓/u, /弊病重扣-46，格局分10\/100/u],
      // 甲午遁辛与符使同巽四（阳顺阴逆辛墓辰/巽4增计辛入墓），甲辰遁壬与符使同震三。同宫旬空不可按角色叠加。
      [/月干\/值符\/值使宫逢旬空/u, /弊病重扣-21，格局分29\/100/u],
      [/年干\/值符\/值使宫逢旬空/u, /弊病重扣-9，格局分29\/100/u],
    ];
    assert.equal(followFacts.length, qimenFixtures.filter(f => f.method === 'qimen').length);
    for (const [index, fixture] of qimenFixtures.entries()) {
      const result = await calculate(fixture.method, fixture.input);
      const label = `${fixture.method} ${'qimen' in fixture.input ? JSON.stringify(fixture.input.qimen) : ''}`;
      const { pointSnapshotTime: _pointSnapshotTime, ...pointData } = result.data as Record<string, unknown>;
      assert.equal(sha256(fixture.method === 'qimen' ? pointData : result.data), fixture.digest, label);
      const follow = await reprompt({
        method: fixture.method, result: JSON.parse(JSON.stringify(result)), question: '下一步怎么做？',
        currentTime, prompt: { schools: ['geju'], includeClassics: true },
      });
      if (fixture.method === 'qimen-lifetime') {
        assert.match(follow.prompt.text, /解读次序：「终身格局取象法」/u);
        assert.match(follow.prompt.text, /终身格局取象法：全局格局标签：门伏吟.*反证：/u);
        assert.match(follow.prompt.text, /断法资料（格局取象法）：《烟波钓叟歌》/u);
        assert.match(follow.prompt.text, /模型：十年大运干支；东八区周年时刻计周岁/);
        // 盘面摘要不变，追问完整列出原来被截断的第九步及以后大运。
        assert.match(follow.prompt.text, /第9步·庚寅大运（87–97岁/);
        assert.match(follow.prompt.text, /第12步·癸巳大运（117–127岁/);
      } else {
        for (const expected of followFacts[index]) assert.match(follow.prompt.text, expected, label);
        assert.match(follow.prompt.text, /解读次序：「格局取象法」/u);
        assert.match(follow.prompt.text, /全局格局：吉格.+（[0-9、]+宫）/u);
        assert.match(follow.prompt.text, /制约条件：/u);
        assert.match(follow.prompt.text, /分值仅表示项目规则下的相对倾向/u);
      }
      assert.equal(sha256(follow.prompt.text), fixture.prompt, label);
    }
  });

  test('奇门复用月相证据时不跨瞬时串值，也不共享可变盘面', () => {
    const date = new Date(currentTime);
    const original = generateQimen(date).seasonality!.moonPhaseEvidence;
    const snapshot = structuredClone(original);
    original.calculationSteps.length = 0;
    const second = generateQimen(date).seasonality!.moonPhaseEvidence;
    assert.deepEqual(second, snapshot);
    const adjacent = generateQimen(new Date(date.getTime() + 1000)).seasonality!.moonPhaseEvidence;
    assert.notDeepEqual(adjacent, snapshot);
  });

  describe('bazi ziwei topic adaptation', () => {
    const EXACT_BIRTH = {
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
      timezone: 8,
    };

    const MINOR_BIRTH = {
      year: 2015,
      month: 6,
      day: 10,
      clock: { kind: 'exact' as const, hour: 10, minute: 0, second: 0 },
      timezone: 8,
    };

    const REF_TIME = '2026-06-01T12:00:00+08:00';

    const PALACE_NAMES = [
      '命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄',
      '迁移', '仆役', '官禄', '田宅', '福德', '父母',
    ] as const;

    function makeMockView(opts: {
      wealthFavorable?: boolean;
      wealthInVoid?: boolean;
      ziweiWealthVoid?: boolean;
      ziweiWealthLu?: boolean;
      ziweiYearlyJiClash?: boolean;
    }): BaziZiweiView {
      const fav = opts.wealthFavorable ? ['木', '火'] : ['金', '水'];
      const unfav = opts.wealthFavorable ? ['金', '水'] : ['木', '火'];
      const palaces = PALACE_NAMES.map((name, index) => ({
        index,
        name,
        isBodyPalace: name === '福德',
        isOriginalPalace: false,
        heavenlyStem: '甲' as const,
        earthlyBranch: '子' as const,
        majorStars: name === '财帛'
          ? [{ name: '武曲', type: 'major' as const, scope: 'origin' as const, brightness: '庙', ...(opts.ziweiWealthLu ? { mutagen: '禄' as const } : {}) }]
          : [{ name: '紫微', type: 'major' as const, scope: 'origin' as const, brightness: '旺' }],
        minorStars: name === '财帛' && opts.ziweiWealthVoid
          ? [{ name: '地空', type: 'tough' as const, scope: 'origin' as const }, { name: '地劫', type: 'tough' as const, scope: 'origin' as const }]
          : name === '财帛' && opts.ziweiWealthLu
            ? [{ name: '禄存', type: 'lucun' as const, scope: 'origin' as const }]
            : [],
        adjectiveStars: [],
        changsheng12: '长生',
        boshi12: '博士',
        jiangqian12: '将星',
        suiqian12: '岁建',
        decadal: { range: [25, 34] as [number, number], heavenlyStem: '丙' as const, earthlyBranch: '寅' as const },
        ages: [5, 17, 29],
        flyingTransformations: [
          { mutagen: '禄' as const, star: '廉贞', targetIndex: 8, targetName: '官禄', targetBranch: '申', relation: 'other' as const },
          { mutagen: '权' as const, star: '破军', targetIndex: 6, targetName: '迁移', targetBranch: '午', relation: 'other' as const },
          { mutagen: '科' as const, star: '武曲', targetIndex: 4, targetName: '财帛', targetBranch: '辰', relation: 'other' as const },
          { mutagen: '忌' as const, star: '太阳', targetIndex: 3, targetName: '子女', targetBranch: '卯', relation: 'other' as const },
        ],
      }));

      return {
        pillars: {
          year: { ganZhi: '庚午', gan: '庚', zhi: '午', stemElement: '金', branchElement: '火', stemYinYang: '阳', branchYinYang: '阳', tenGod: '比肩', hiddenStems: [{ stem: '丁', tenGod: '正官' }], naYin: '路旁土', voidBranches: ['戌', '亥'], lifeStage: '沐浴', selfLifeStage: '沐浴' },
          month: { ganZhi: '辛巳', gan: '辛', zhi: '巳', stemElement: '金', branchElement: '火', stemYinYang: '阴', branchYinYang: '阴', tenGod: '劫财', hiddenStems: [{ stem: '丙', tenGod: '七杀' }], naYin: '白蜡金', voidBranches: ['申', '酉'], lifeStage: '长生', selfLifeStage: '死' },
          day: { ganZhi: '庚寅', gan: '庚', zhi: '寅', stemElement: '金', branchElement: '木', stemYinYang: '阳', branchYinYang: '阳', tenGod: '日主', hiddenStems: [{ stem: '甲', tenGod: '偏财' }], naYin: '松柏木', voidBranches: opts.wealthInVoid ? ['寅', '卯'] : ['午', '未'], lifeStage: '绝', selfLifeStage: '长生' },
          hour: { ganZhi: '甲申', gan: '甲', zhi: '申', stemElement: '木', branchElement: '金', stemYinYang: '阳', branchYinYang: '阳', tenGod: '偏财', hiddenStems: [{ stem: '庚', tenGod: '比肩' }], naYin: '泉中水', voidBranches: ['午', '未'], lifeStage: '临官', selfLifeStage: '绝' },
        },
        natalFacts: {
          relations: [],
          roots: [],
          tenGodDistribution: [
            { tenGod: '正财', visible: [], hidden: [{ position: 'day', stem: '乙', hiddenIndex: 1 }] },
            { tenGod: '偏财', visible: ['hour'], hidden: [{ position: 'day', stem: '甲', hiddenIndex: 0 }] },
            { tenGod: '食神', visible: [], hidden: [] },
            { tenGod: '伤官', visible: [], hidden: [] },
          ],
          tenGodFamilies: [],
          exposedStems: [],
        },
        shensha: { entries: [{ name: '禄神', position: 'hour', branch: '申' }] },
        strength: { status: '身强', score: 65, tendencies: { month: '相持', root: '有根', structure: '助身' } },
        ordinaryPattern: { candidate: '偏财格', source: '透干' },
        transformation: null,
        quzhi: null,
        conger: null,
        patternOverview: { pattern: '偏财格', source: '透干' },
        patternEvidence: { decision: null },
        usefulBaseline: { favorable: fav, unfavorable: unfav },
        climate: { applicability: '一般', candidates: [] },
        climateDecision: { conflicts: [], applied: [] },
        usefulStrategy: {},
        usefulGod: {
          useful: fav[0]!,
          avoid: unfav[0]!,
          favorable: fav,
          unfavorable: unfav,
          primaryFavorable: fav,
          secondaryFavorable: [],
          primaryUnfavorable: unfav,
          secondaryUnfavorable: [],
          favorableWuxing: fav,
          unfavorableWuxing: unfav,
          primaryFavorableWuxing: fav[0]!,
          secondaryFavorableWuxing: fav.slice(1),
          primaryUnfavorableWuxing: unfav[0]!,
          secondaryUnfavorableWuxing: unfav.slice(1),
          primaryUseful: fav[0]!,
          primaryAvoid: unfav[0]!,
          incrementStatus: '已判定',
          decisionEvidence: { base: { favorable: fav, unfavorable: unfav }, climateCandidates: [], appliedLayers: [], conflicts: [] },
          strategyTrace: [],
          primaryReason: '',
          matchedRules: [],
          placement: { items: [], favorableCount: 1, unfavorableCount: 0, summary: '' },
          clarityProfile: {
            truthStatus: opts.wealthFavorable ? '真神得用' : '虚浮无根',
            clarityStatus: '清纯',
            avoidControlStatus: opts.wealthFavorable ? '忌神受制' : '忌神肆虐',
            primaryVisiblePillars: ['hour'],
            solidRootPositions: ['day'],
            evidence: [],
            summary: '',
          },
        },
        monthCommander: { stem: '丙' },
        ziwei: { soulBranch: '子', bodyBranch: '戌', soul: '贪狼', body: '火星', fiveElementsClass: '木三局', palaces },
        ziweiBasis: { effectiveDate: '1990-05-15', timezone: 8, rules: { mutagenSchool: 'default' } },
        ziweiReference: opts.ziweiYearlyJiClash
          ? {
              localDateTime: '2026-06-01T12:00:00',
              decadalPeriod: { kind: 'decadal', range: [35, 44] },
              layers: {
                decadal: { index: 4, name: '大限', mutagenPlacements: [{ mutagen: '禄', star: '武曲', targetIndex: 4, natalPalace: '财帛', targetBranch: '辰', scopePalace: '命宫' }] },
                yearly: { index: 10, name: '流年', mutagenPlacements: [{ mutagen: '忌', star: '太阳', targetIndex: 10, natalPalace: '福德', targetBranch: '戌', scopePalace: '命宫' }] },
              },
            }
          : null,
        baziLocated: null,
      } as unknown as BaziZiweiView;
    }

    test('精确盘在事业、身心和官非保留同题对照并禁止跨体系合分', async () => {
      const general = await calculate('bazi-ziwei', {
        question: '请综合看看整体命局总览。',
        birth: EXACT_BIRTH,
        gender: 'male',
        referenceTime: REF_TIME,
        prompt: { topic: 'overview' },
      });
      assert.equal(resolveBaziZiweiCorroborationTopic('请综合看看整体命局总览。', 'overview'), undefined);
      assert.doesNotMatch(general.prompt.text, /【双盘同题互证/);

      const cases = [
        { q: '看看事业仕途发展', topic: 'career' as const, header: '事业仕途', focus: '【问事专轴聚焦·事业仕途】' },
        { q: '今年身心健康如何', topic: 'wellbeing' as const, header: '身心调养', focus: '【问事专轴聚焦·健康调养】' },
        { q: '近期会不会有官司诉讼纠纷', header: '官非是非' },
      ];

      for (const item of cases) {
        const res = await calculate('bazi-ziwei', {
          question: item.q,
          birth: EXACT_BIRTH,
          gender: 'female',
          referenceTime: REF_TIME,
          ...(item.topic ? { prompt: { topic: item.topic } } : {}),
        });
        assert.match(res.prompt.text, new RegExp(`【双盘同题互证·${item.header}】`), `${item.q} 缺少互证标题`);
        const block = res.prompt.text.split(`【双盘同题互证·${item.header}】`)[1]!.split('\n\n')[0]!;
        assert.match(block, /八字面：/);
        assert.match(block, /紫微面：/);
        assert.match(block, /同题对照：/);
        assert.match(block, /不作跨体系打分/);
        assert.doesNotMatch(block, /\d+\s*分|合分|总分|%/);
        for (const line of block.split('\n')) {
          assert.ok(line.length <= 380, `行超长(${line.length}): ${line}`);
        }
        if (item.focus) {
          const idxFocus = res.prompt.text.indexOf(item.focus);
          const idxCorr = res.prompt.text.indexOf(`【双盘同题互证·${item.header}】`);
          assert.ok(idxFocus >= 0 && idxCorr > idxFocus, `${item.q} 的双盘同题互证应挂载在 ${item.focus} 之后`);
        }
        if (item.topic === 'wellbeing') {
          assert.match(res.prompt.text, /【安全边界】\n传统取象不能替代医疗判断/);
        }
      }
    });

    test('单盘分歧制衡、双喜共振、双压共振与运限四化引动精确校验', () => {
      // 1. 分歧制衡：八字财星为喜有根 vs 紫微财帛逢空劫
      const divView = makeMockView({ wealthFavorable: true, ziweiWealthVoid: true });
      const divBlock = buildBaziZiweiTopicCorroborationBlock({ view: divView, question: '问财运', explicitTopic: 'wealth' });
      assert.match(divBlock, /分歧制衡：八字.*为喜.*紫微财帛逢地空\/地劫/);

      // 2. 双喜共振：八字财星为喜有根 + 紫微财帛见禄存/生年化禄
      const posView = makeMockView({ wealthFavorable: true, ziweiWealthLu: true });
      const posBlock = buildBaziZiweiTopicCorroborationBlock({ view: posView, question: '问财运', explicitTopic: 'wealth' });
      assert.match(posBlock, /双喜共振：八字.*紫微财帛/);

      // 3. 双压共振：八字财星落空亡/用神虚浮 + 紫微财帛逢空劫 + 流年化忌冲财帛
      const negView = makeMockView({ wealthFavorable: false, wealthInVoid: true, ziweiWealthVoid: true, ziweiYearlyJiClash: true });
      const negBlock = buildBaziZiweiTopicCorroborationBlock({ view: negView, question: '问财运', explicitTopic: 'wealth' });
      assert.match(negBlock, /双压共振：/);
      assert.match(negBlock, /流年化忌冲财帛/);
    });

    test('未知时辰候选未锁定屏蔽互证，选定单一候选展开并支持 reprompt，未成年人严格屏蔽成人向事项', async () => {
      const unknown = await calculate('bazi-ziwei', {
        question: '今年事业和求财怎么样？',
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
        gender: 'male',
      });
      assert.doesNotMatch(unknown.prompt.text, /【双盘同题互证/);

      const selected = await calculate('bazi-ziwei', {
        question: '今年求财怎么样？',
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index: 4 }, timezone: 8 },
        gender: 'male',
        prompt: { candidateIndex: 0, topic: 'wealth' },
      });
      assert.match(selected.prompt.text, /【双盘同题互证·求财积蓄】/);

      const saved = JSON.parse(JSON.stringify(selected));
      const follow = await reprompt({
        method: 'bazi-ziwei',
        result: saved,
        question: '改问家宅买房',
        prompt: { candidateIndex: 0 },
      });
      assert.match(follow.prompt.text, /【双盘同题互证·家宅置业】/);

      for (const adultTopic of ['career', 'wealth', 'relationships'] as const) {
        const minorRes = await calculate('bazi-ziwei', {
          question: '看看这个问题',
          birth: MINOR_BIRTH,
          gender: 'female',
          referenceTime: REF_TIME,
          prompt: { topic: adultTopic },
        });
        assert.doesNotMatch(minorRes.prompt.text, /【双盘同题互证·(?:事业仕途|求财积蓄|感情婚恋)】/);
      }

      const minorAcademic = await calculate('bazi-ziwei', {
        question: '学习成绩与考运如何？',
        birth: MINOR_BIRTH,
        gender: 'female',
        referenceTime: REF_TIME,
      });
      assert.match(minorAcademic.prompt.text, /【双盘同题互证·学业考运】/);
      assert.doesNotMatch(minorAcademic.prompt.text, /婚恋|配偶|求财|职场/);

      const minorFamily = await calculate('bazi-ziwei', {
        question: '孩子的家庭亲子关系如何？',
        birth: MINOR_BIRTH,
        gender: 'female',
        referenceTime: REF_TIME,
      });
      assert.match(minorFamily.prompt.text, /【双盘同题互证·家庭六亲】/);
      const minorFamilyBlock = minorFamily.prompt.text.split('【双盘同题互证·家庭六亲】')[1]!.split('\n\n')[0]!;
      assert.doesNotMatch(minorFamilyBlock, /婚恋|配偶|求财|职场/);
    });
  });

  describe('bazi and ziwei classical evidence', () => {
    const BRANCHES = ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'] as const;
    const PALACE_NAMES = [
      '命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄',
      '迁移', '仆役', '官禄', '田宅', '福德', '父母',
    ] as const;

    function makeZiweiPalaces(
      soulIndex = 0,
      overrides: Record<number, Partial<ZiweiPatternPalace>> = {},
    ): ZiweiPatternPalace[] {
      return Array.from({ length: 12 }, (_, index) => {
        const nameIndex = (soulIndex - index + 12) % 12;
        return {
          index,
          name: PALACE_NAMES[nameIndex],
          isBodyPalace: index === soulIndex,
          earthlyBranch: BRANCHES[index],
          majorStars: [],
          minorStars: [],
          adjectiveStars: [],
          ...overrides[index],
        };
      });
    }

    test('Wave 1A 提示词修复：古籍识别、instant 隔离、customFramework、精简版保留反证与流月、system 年份基准', () => {
      // 1. getEvidenceGroundingRule 识别【卦爻辞辅助资料】与【典籍参考】，不再否定上方经文
      const guaGuidance = buildPromptGuidance(
        'zhouyi',
        '这卦怎么看？',
        '【卦爻辞辅助资料】\n卦辞：元亨利贞。',
      );
      assert.doesNotMatch(guaGuidance, /本次没有可核验的古籍原文/);

      const liuyaoWithGua = buildPromptGuidance(
        'liuyao',
        '今年财运如何？',
        '【卦爻辞辅助资料】\n主卦卦辞：元亨利贞。',
      );
      assert.match(liuyaoWithGua, /证据分层与古籍核验/);
      assert.doesNotMatch(liuyaoWithGua, /本次没有可核验的古籍原文/);

      // 2. ssgw / zhuge 不跳过防编造签诗典故约束
      const ssgwGuidance = buildPromptGuidance('ssgw', '求问事业', '【签诗】第12签');
      assert.match(ssgwGuidance, /严禁编造签诗历史典故/);

      // 3. instant 不串入本命夫妻宫或个人大运
      const instantMarriage = buildPromptGuidance(
        'instant',
        '我和伴侣近期关系如何？',
        '【即时四柱】当前时刻盘面',
      );
      assert.doesNotMatch(instantMarriage, /日支夫妻宫|发力运限|配偶星/);
      assert.match(instantMarriage, /禁套个人本命宫或虚构岁运/);

      // 4. wuyun-liuqi 放开身心调养焦点，qimen-lifetime 拆出终身局焦点，jinkoujue 不串用宅支
      const wuyunHealth = buildPromptGuidance('wuyun-liuqi', '今年身体调养注意什么？', '【五运六气】');
      assert.match(wuyunHealth, /身心调养焦点/);
      const qimenLife = buildPromptGuidance('qimen-lifetime', '看一生事业方向', '【奇门终身局】');
      assert.match(qimenLife, /九宫事业主题宫位/);
      const jinkouHouse = buildPromptGuidance('jinkoujue', '买房置业合适吗？', '【金口诀】');
      assert.match(jinkouHouse, /地分/);
      assert.doesNotMatch(jinkouHouse, /宅支/);

      // 5. customFramework 与内置规范/默认格式不打架，mergeFrameworkIntoPrompt 兼容【推荐解读框架：
      const applied = applyPromptGuidance(
        'fortune',
        { text: '【命盘】\n甲木\n\n【AI 报告输出规范】\n旧规范' },
        '看运势',
        { enableContract: true, customFramework: '第一步：先看大势' },
      );
      assert.doesNotMatch(applied.text, /【AI 报告输出规范】/);
      assert.match(applied.text, /严格按下方【用户自定义规则框架】分步输出/);
      const recommended = '【命盘】\n甲木\n\n【推荐解读框架：周期路线】\n1. 先定基调';
      assert.equal(mergeFrameworkIntoPrompt(recommended, '【指定解读框架：周期路线】\n1. 新'), recommended);

      // 6. distillPromptForUser：开启古籍保留经文来源并移除外链；关闭古籍同步修正底部契约
      const rawWithClassics = [
        '【主卦】\n乾为天',
        '【典籍片段】\n《滴天髓·论天干》甲木：原典节录：「甲木参天，脱胎要火。」\n经文来源：维基文库 https://zh.wikisource.org/wiki/test （CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/）',
        '【解读与交付契约】\n1. 证据分层与古籍核验：仅可引用本次返回的已核验「原典节录」。',
      ].join('\n\n');
      const keepClassics = distillPromptForUser(rawWithClassics, { includeClassics: true });
      assert.match(keepClassics, /经文来源：维基文库/);
      assert.doesNotMatch(keepClassics, /https?:\/\//);
      assert.doesNotMatch(keepClassics, /creativecommons\.org/);

      const dropClassics = distillPromptForUser(rawWithClassics, { includeClassics: false });
      assert.doesNotMatch(dropClassics, /【典籍片段】/);
      assert.doesNotMatch(dropClassics, /本次没有可核验的古籍原文/);
      assert.doesNotMatch(dropClassics, /仅可引用本次返回的已核验「原典节录」/);

      // 7. distillPromptForBrief 保留【反证条件】与流月/流日，splitPromptIntoSystemAndUser 保留时间基准
      const briefRaw = [
        '【四柱】\n甲子 丙寅 戊辰 壬子',
        '【反证条件】\n若岁运见强金水则破局。',
        '【指定时刻岁运】\n流年：2026丙午\n流月：戊戌\n流日：甲子',
      ].join('\n\n');
      const briefOut = distillPromptForBrief(briefRaw);
      assert.match(briefOut, /【反证条件】/);
      assert.match(briefOut, /流月：戊戌/);
      assert.match(briefOut, /流日：甲子/);
    });

    test('Wave 1B 八字算法修复：专旺区分印星与比劫、从格防日坐禄真从、破格救应顺序、金水伤官与印格豁免、七杀夺食、从儿合化', () => {
      // 1. 满盘水印（癸亥 癸亥 甲子 甲子）不得误判为木专旺「曲直格」条件成立
      const waterSealPillars = buildPillarFacts({ year: '癸亥', month: '癸亥', day: '甲子', hour: '甲子' });
      const waterSealStrength = { ...buildDayMasterStrength(waterSealPillars, '壬'), status: '极强' as const };
      const waterSealExt = buildExtremePattern(waterSealPillars, waterSealStrength, '壬', null, null);
      assert.ok(waterSealExt);
      assert.notEqual(waterSealExt.status, '条件成立', '满盘印星地支无木方局不得判为曲直专旺格条件成立');

      // 2. 专旺格透食伤泄秀不破专旺，透七杀犯旺则不成立
      const quzhiOutputPillars = buildPillarFacts({ year: '甲寅', month: '丙午', day: '丙午', hour: '戊午' });
      const quzhiOutputStrength = { ...buildDayMasterStrength(quzhiOutputPillars, '丁'), status: '极强' as const };
      const quzhiOutputExt = buildExtremePattern(quzhiOutputPillars, quzhiOutputStrength, '丁', null, null);
      assert.equal(quzhiOutputExt?.status, '条件成立');

      const quzhiOfficerPillars = buildPillarFacts({ year: '庚申', month: '乙卯', day: '甲寅', hour: '甲寅' });
      const quzhiOfficerStrength = { ...buildDayMasterStrength(quzhiOfficerPillars, '乙'), status: '极强' as const };
      const quzhiOfficerExt = buildExtremePattern(quzhiOfficerPillars, quzhiOfficerStrength, '乙', null, null);
      assert.notEqual(quzhiOfficerExt?.status, '条件成立', '见官杀犯旺不得判为专旺格条件成立');

      // 3. 日支坐本气禄位时，即便有异党三合局也不得直判真从「条件成立」
      const dayLuPillars = buildPillarFacts({ year: '丁卯', month: '乙卯', day: '庚申', hour: '辛巳' });
      const dayLuStrength = { ...buildDayMasterStrength(dayLuPillars, '乙'), status: '极弱' as const };
      const dayLuExt = buildExtremePattern(dayLuPillars, dayLuStrength, '乙', null, null);
      assert.notEqual(dayLuExt?.status, '条件成立', '日坐本气禄不得直判真从条件成立');

      // 4. pattern-decision：弱破格已获有效救应不落入「轻度破格偏破」；身强印旺见财豁免；金水伤官见官豁免；七杀格枭神夺食判破
      const zhengGuanRepaired = buildPillarFacts({ year: '癸亥', month: '辛酉', day: '甲午', hour: '丁卯' });
      const zhengGuanEv = buildPatternEvidence(
        zhengGuanRepaired,
        { pattern: '正官格', ordinaryRule: '正官', source: '普通月令取格候选', limitation: '' },
        '辛',
        '身弱',
      );
      assert.notEqual(zhengGuanEv.decision?.status, '轻度破格偏破');

      // 身强偏印格见财抑太过：丙午 庚申 壬申 辛亥（庚偏印透干得根，丙偏财见而不以破印论）
      const wangShilang = buildPillarFacts({ year: '丙午', month: '庚申', day: '壬申', hour: '辛亥' });
      const wangEv = buildPatternEvidence(
        wangShilang,
        { pattern: '偏印格', ordinaryRule: '偏印', source: '普通月令取格候选', limitation: '' },
        '庚',
        '身强',
      );
      assert.equal(wangEv.decision?.status, '成格');

      // 金水伤官见官：癸巳 甲子 庚申 丁丑（月令癸水伤官透干，丁火正官暖局）
      const zhangJinshi = buildPillarFacts({ year: '癸巳', month: '甲子', day: '庚申', hour: '丁丑' });
      const jinShuiEv = buildPatternEvidence(
        zhangJinshi,
        { pattern: '伤官格', ordinaryRule: '伤官', source: '普通月令取格候选', limitation: '' },
        '癸',
        '身强',
      );
      assert.equal(jinShuiEv.decision?.status, '成格');

      // 七杀格食神制杀遇偏印明透夺食且无财救应：甲寅 庚午 甲申 丙寅（示例：庚杀，丙食，壬偏印无财）
      // 日主甲生申月七杀，年干丙食神制杀，时干壬偏印紧贴？丙在年壬在时遥隔？换甲木申月，月干庚七杀，年干丙食神，时干壬偏印、地支寅申亥午，无土财
      const qiShaXiaoPillars = buildPillarFacts({ year: '丙寅', month: '庚申', day: '甲寅', hour: '壬申' });
      const qiShaXiaoEv = buildPatternEvidence(
        qiShaXiaoPillars,
        { pattern: '七杀格', ordinaryRule: '七杀', source: '普通月令取格候选', limitation: '' },
        '庚',
        '身弱',
      );
      assert.equal(qiShaXiaoEv.decision?.status, '破格');

      // 5. conger：壬日主不应把自身日干当成丙辛合的破合克星（时柱甲辰不冲丙辛）
      const renDayCongEr = buildPillarFacts({ year: '丙寅', month: '辛卯', day: '壬寅', hour: '甲辰' });
      const renCongErRes = buildCongEr(renDayCongEr, buildDayMasterStrength(renDayCongEr, '甲'), '甲');
      assert.ok(renCongErRes);
      assert.ok(!renCongErRes.resolutions?.some((r) => r.includes('丙财星有根，制月柱辛印星')), '丙辛相合无第三方天干冲破时，日主壬不得被算作破合克星');
    });

    test('Wave 1B 紫微算法与古籍修复：财帛宫羊陀夹忌、紫微坐午府相朝垣、同层禄忌交战、对宫双忌对冲与典籍纠偏', () => {
      // 1. 财帛宫羊陀夹忌（1984-06-19 00:30 早子时，甲子年五月二十）
      const chartYangTuo = buildZiweiAstrolabe({
        solarDate: { year: 1984, month: 6, day: 19 },
        timeIndex: 0,
        gender: 'male',
      });
      const yangTuoPatterns = detectZiweiPatterns(chartYangTuo.palaces, chartYangTuo.birthYearHeavenlyStem);
      assert.ok(yangTuoPatterns.some((p) => p.id === 'yang-tuo-jia-ji'), '应检出非命宫核心宫位的羊陀夹忌');

      // 2. 紫微坐午，府相朝垣（1984-05-31 00:30 早子时，甲子年五月初一）
      const chartFuXiang = buildZiweiAstrolabe({
        solarDate: { year: 1984, month: 5, day: 31 },
        timeIndex: 0,
        gender: 'male',
      });
      const fuXiangPatterns = detectZiweiPatterns(chartFuXiang.palaces, chartFuXiang.birthYearHeavenlyStem);
      const fuXiangHit = fuXiangPatterns.find((p) => p.id === 'fu-xiang-chao-yuan');
      assert.ok(fuXiangHit, '应检出紫微坐午府相朝垣');
      assert.match(fuXiangHit.conditions.join('；'), /别宫次格/);

      // 3. 同层乙干机阴同宫禄忌交战（1985-03-13 00:30 早子时，乙丑年正月廿二）
      const chartJiYin = buildZiweiAstrolabe({
        solarDate: { year: 1985, month: 3, day: 13 },
        timeIndex: 0,
        gender: 'male',
      });
      const sameTierOverlay = buildThreeTierMutagenOverlay(chartJiYin.palaces);
      assert.ok(
        sameTierOverlay.some((item) => item.kind === 'lu-ji-clash' && item.natalPalace === '命宫'),
        '应检出同层生年乙干机阴同宫禄忌交战',
      );

      // 4. 对宫双忌对冲
      const mockPalaces = makeZiweiPalaces(0, {
        0: { majorStars: [{ name: '太阳', mutagen: '忌' }] },
        6: { majorStars: [{ name: '太阴' }] },
      });
      const opposedPlacements: ReturnType<typeof locateScopeMutagens> = [
        { mutagen: '忌', star: '太阴', targetIndex: 6, natalPalace: '迁移', targetBranch: '申', scopePalace: '大限迁移' },
      ];
      const oppOverlay = buildThreeTierMutagenOverlay(mockPalaces, opposedPlacements);
      assert.ok(
        oppOverlay.some((item) => item.label === '对宫双忌对冲'),
        '应检出本命与大限分居对宫的双忌对冲',
      );
      assert.deepEqual(buildThreeTierMutagenOverlay([...mockPalaces].reverse(), opposedPlacements), oppOverlay);

      // 5. buildZiweiStructureHighlights 不再把二吉化夹虚称为「科权禄夹」
      const twoFlankPalaces = makeZiweiPalaces(0, {
        1: { majorStars: [{ name: '天梁', mutagen: '权' }] },
        11: { majorStars: [{ name: '天机', mutagen: '禄' }] },
      }).map((p) => ({ ...p, flyingTransformations: [] }));
      const highlights = buildZiweiStructureHighlights(twoFlankPalaces);
      assert.doesNotMatch(highlights, /科权禄夹命宫/);
      assert.match(highlights, /权禄夹命宫/);
      assert.equal(buildZiweiStructureHighlights([...twoFlankPalaces].reverse()), highlights);

      // 6. formatScopeFlyingHighlights 保留飞入运限核心宫的引动
      const scopePalaceNames = [
        '仆役', '迁移', '疾厄', '财帛', '子女', '夫妻',
        '兄弟', '命宫', '父母', '福德', '田宅', '官禄',
      ];
      const scopeFlyingPalaces = mockPalaces.map((p) => ({
        ...p,
        heavenlyStem: '甲',
        flyingTransformations: p.index === 7
          ? [{ mutagen: '忌', star: '太阳', targetIndex: 5, targetName: '疾厄', targetBranch: '未', relation: 'other' }]
          : [
              { mutagen: '禄', star: '廉贞', targetIndex: 0, targetName: '命宫', targetBranch: '寅', relation: 'other' },
              { mutagen: '权', star: '破军', targetIndex: 1, targetName: '兄弟', targetBranch: '卯', relation: 'other' },
              { mutagen: '科', star: '武曲', targetIndex: 2, targetName: '夫妻', targetBranch: '辰', relation: 'other' },
              { mutagen: '忌', star: '太阳', targetIndex: 3, targetName: '子女', targetBranch: '巳', relation: 'other' },
            ],
      }));
      const scopeHighlights = formatScopeFlyingHighlights(scopeFlyingPalaces, '流年', scopePalaceNames);
      assert.match(scopeHighlights, /流年命宫.*化忌太阳→本命疾厄（流年夫妻）/);

      // 7. 古籍库修正核验
      const maoJia = selectQiongtongExcerpt('甲', '卯', { applicability: '从财格' });
      assert.ok(maoJia);
      assert.match(maoJia.title, /戊/);
      assert.equal(maoJia.provenance?.status, 'editorial');
      assert.match(maoJia.counterCondition ?? '', /从财格/);

      const baziYangRen = selectBaziClassics('甲', '阳刃格');
      assert.ok(baziYangRen.some((e) => e.title === '阳刃格' && (e.counterCondition ?? '').includes('阳刃驾杀')));

      assert.equal(ZIWEI_STAR_CLASSICS['天机'].verse, '天机属木，南斗第三益算之善星也。');
      assert.equal(ZIWEI_STAR_CLASSICS['七杀'].wuxing, '火、金');
      const yangTuoFu = ZIWEI_FU_CLASSICS.find((f) => f.key === 'yang_tuo_jia_ji');
      assert.equal(yangTuoFu?.sourceBook, '紫微斗数全书·卷三·擎羊');

      const ziweiExcerpts = selectZiweiClassics(['天机'], undefined, { hasYangTuoJiaJi: true });
      assert.ok(ziweiExcerpts.some((e) => e.quote.includes('南斗第三益算之善星也')));
      assert.ok(ziweiExcerpts.some((e) => e.book === '紫微斗数全书' && e.chapter === '卷三·擎羊'));
    });
  });
});

describe("bazi synastry candidate comparison", () => {
  const first = { year: 2024, month: 2, day: 4, timezone: 8, clock: { kind: 'shichen', index: 8 }, candidateIndex: 0 };
  const second = { year: 2024, month: 2, day: 4, timezone: 8, clock: { kind: 'shichen', index: 8 }, candidateIndex: 0 };
  const exact = { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } };

  function individualFacts(result: any) {
    const e = result.data.compatibility;
    return [
      { kind: '日主关系', value: e.dayMasterRelation },
      ...e.comparisons.flatMap((pair: any) => pair.relations.map(({ kind: relationKind, ...item }: any) => ({ kind: '跨柱关系', person1Pillar: pair.person1Pillar, person2Pillar: pair.person2Pillar, relationKind, ...item }))),
      ...e.combinations.map((value: any) => ({ kind: '跨盘组合', value })),
      ...e.tenGodMappings.map((value: any) => ({ kind: '双向十神', value })),
    ].map((fact) => JSON.stringify(fact));
  }

  test('全部候选的共同与变化事实和逐组计算一致，包含实际柱位与取值', async () => {
    const input = { question: '问题', person1: first, person2: second, compareCandidates: true };
    const result = await calculate('bazi-synastry', input);
    const aggregate = result.data.candidateComparison;
    assert.ok(aggregate.person1Candidates >= 2 && aggregate.person2Candidates >= 2);
    assert.equal(aggregate.total, aggregate.person1Candidates * aggregate.person2Candidates);
    const expected = new Map<string, number>();
    const examples = new Map<string, Set<string>>();
    for (let a = 0; a < aggregate.person1Candidates; a++) for (let b = 0; b < aggregate.person2Candidates; b++) {
      const individual = await calculate('bazi-synastry', { question: '问题', person1: { ...first, candidateIndex: a }, person2: { ...second, candidateIndex: b } });
      const facts = new Set(individualFacts(individual)); examples.set(`${a}/${b}`, facts);
      for (const key of facts) expected.set(key, (expected.get(key) ?? 0) + 1);
    }
    const all = [...aggregate.common, ...aggregate.variable];
    assert.equal(all.length, expected.size);
    for (const item of all) {
      assert.equal(item.count, expected.get(JSON.stringify(item.fact)));
      assert.equal(item.count === aggregate.total, aggregate.common.includes(item));
      assert.ok(item.example.person1Index >= 0 && item.example.person2Index >= 0);
      assert.ok(examples.get(`${item.example.person1Index}/${item.example.person2Index}`)!.has(JSON.stringify(item.fact)));
    }
    assert.ok(aggregate.common.length > 0); assert.ok(aggregate.variable.length > 0);
    assert.match(result.prompt.text, /组合计数，不按时段长度或出生概率加权/);
    const full = await reprompt({ method: 'bazi-synastry', result: JSON.parse(JSON.stringify(result)), question: '继续', prompt: { detailMode: 'full' } });
    assert.doesNotMatch(full.prompt.text, /另有 \d+ 条变化事实/);
    assert.match(full.prompt.text, /全部候选组合比较/);
    const altered = JSON.parse(JSON.stringify(result)); altered.data.candidateComparison.common[0].count++;
    await assert.rejects(() => reprompt({ method: 'bazi-synastry', result: altered, question: '追问' }), /不一致/);
  });

  test('精确出生按单一候选比较，未请求时不计算汇总', async () => {
    const result = await calculate('bazi-synastry', { question: '问题', person1: exact, person2: exact, compareCandidates: true });
    assert.equal(result.data.candidateComparison.total, 1);
    assert.equal(result.data.candidateComparison.variable.length, 0);
    assert.ok(result.data.candidateComparison.common.every((x: any) => x.example.person1Index === null && x.example.person2Index === null));
    const ordinary = await calculate('bazi-synastry', { question: '问题', person1: exact, person2: exact });
    assert.equal(ordinary.data.candidateComparison, undefined);
  });

  test('组合为空或超过预算时明确拒绝，不返回截断汇总', () => {
    assert.throws(() => aggregateBaziCompatibility([], [{} as any]), /1 至 2048/);
    assert.throws(() => aggregateBaziCompatibility(Array(46).fill({}), Array(45).fill({})), /1 至 2048/);
  });

  test('未选择出生候选时自动比较，不把首个时段当作确定双盘', async () => {
    const { candidateIndex: _a, ...person1 } = first, { candidateIndex: _b, ...person2 } = second;
    const input = { question: '如何合作？', person1, person2, relationship: 'career', prompt: { schools: ['mangpai'] } };
    const result = await calculate('bazi-synastry', input);
    assert.equal(result.data.charts.person1, null); assert.equal(result.data.charts.person2, null);
    assert.equal(result.data.compatibility, null);
    assert.equal(result.data.candidates.person1.length, result.data.candidateComparison.person1Candidates);
    assert.equal(result.data.candidateComparison.total, result.data.candidates.person1.length * result.data.candidates.person2.length);
    assert.ok(result.data.candidates.person1.every((item: any) => item.endExclusive && item.endTimestamp > item.startTimestamp && item.pillars.day));
    assert.match(result.prompt.text, /出生时段尚未全部选定/); assert.match(result.prompt.text, /全部候选组合比较/);
    for (const candidate of result.data.candidates.person1) {
      assert.ok(result.prompt.text.includes(`索引 ${candidate.index}｜`));
      assert.ok(result.prompt.text.includes(candidate.pillars.day));
    }
    assert.match(result.prompt.text, /不是出生概率/); assert.match(result.prompt.text, /盲派/);
    const selected = await calculate('bazi-synastry', { ...input, person1: first, person2: second, compareCandidates: true });
    assert.deepEqual(result.data.candidateComparison, selected.data.candidateComparison);
    const partial = await calculate('bazi-synastry', { ...input, person1: first });
    assert.ok(partial.data.charts.person1); assert.equal(partial.data.charts.person2, null);
    const exactAndUnknown = await calculate('bazi-synastry', { ...input, person1: exact });
    assert.equal(exactAndUnknown.data.candidateComparison.person1Candidates, 1);
    assert.equal(exactAndUnknown.data.charts.person2, null);
    const follow = await reprompt({ method: 'bazi-synastry', result: JSON.parse(JSON.stringify(result)), question: '继续比较', prompt: { detailMode: 'full' } });
    assert.match(follow.prompt.text, /继续比较/); assert.doesNotMatch(follow.prompt.text, /另有 \d+ 条变化事实/);
    const altered = structuredClone(result); altered.data.candidates.person1[0].endTimestamp++;
    await assert.rejects(() => reprompt({ method: 'bazi-synastry', result: altered, question: '追问' }), /不一致/);
    await assert.rejects(() => calculate('bazi-synastry', { ...input, compareCandidates: false }), /candidateIndex/);
    await assert.rejects(() => calculate('bazi-synastry', { ...input, person1: { ...person1, candidateIndex: 999 } }), /候选索引超出范围/);
  });

  test('HTTP 和 MCP 都能直接比较未选定的八字候选并追问', async () => {
    const { candidateIndex: _a, ...person1 } = first, { candidateIndex: _b, ...person2 } = second;
    const input = { question: '问题', person1, person2 };
    const send = workerPost('bazi-synastry');
    const saved = await assertCalculationParity(send, 'bazi-synastry', input);
    const follow = await send('/api/prompt', { method: 'bazi-synastry', result: saved, question: '继续' });
    assert.equal(follow.status, 200); assert.match((await follow.json()).prompt.text, /继续/);
    const pagedInput = { ...input, comparisonPage: { offset: 1, limit: 1 } };
    const pagedHttp = await send('/api/calculate', { method: 'bazi-synastry', input: pagedInput });
    assert.equal(pagedHttp.status, 200); const paged = await pagedHttp.json();
    const pagedMcp = await send('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'bazi-synastry', arguments: pagedInput } });
    assert.deepEqual((await pagedMcp.json()).result.structuredContent.data, paged.data);
    assert.equal(paged.data.candidateComparison.page.offset, 1);
    assert.equal((await send('/api/prompt', { method: 'bazi-synastry', result: paged, question: '继续' })).status, 200);
  });

  test('候选变化事实分页可完整续取，追问只使用保存的页', async () => {
    const person = { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'unknown' } };
    const input = { question: '问题', person1: person, person2: person };
    const firstPage = await calculate('bazi-synastry', input);
    const comparison = firstPage.data.candidateComparison;
    assert.equal(comparison.total, 169); assert.equal(comparison.page.limit, 100);
    assert.ok(comparison.variableTotal > 200); assert.equal(comparison.variable.length, 100);
    assert.equal(comparison.page.nextOffset, 100);
    assert.match(firstPage.prompt.text, /可传翻页偏移 100 查看下一页/);
    const collect = async (limit: number) => {
      const variable = []; let offset: number | null = 0;
      while (offset !== null) {
        const result = await calculate('bazi-synastry', { ...input, comparisonPage: { offset, limit } });
        assert.equal(result.data.candidateComparison.page.offset, offset);
        assert.equal(result.data.candidateComparison.variableTotal, comparison.variableTotal);
        assert.deepEqual(result.data.candidateComparison.common, comparison.common);
        variable.push(...result.data.candidateComparison.variable);
        offset = result.data.candidateComparison.page.nextOffset;
      }
      return variable;
    };
    const small = await collect(23), large = await collect(200);
    assert.deepEqual(small, large); assert.equal(small.length, comparison.variableTotal);
    assert.equal(new Set(small.map((item) => JSON.stringify(item.fact))).size, small.length);
    const second = await calculate('bazi-synastry', { ...input, comparisonPage: { offset: 100, limit: 23 } });
    const follow = await reprompt({ method: 'bazi-synastry', result: JSON.parse(JSON.stringify(second)), question: '继续', prompt: { detailMode: 'full' } });
    assert.match(follow.prompt.text, /当前页 23 \/ 全部/); assert.match(follow.prompt.text, /可传翻页偏移 123 查看下一页/);
    const altered = structuredClone(second); altered.data.candidateComparison.page.nextOffset++;
    await assert.rejects(() => reprompt({ method: 'bazi-synastry', result: altered, question: '追问' }), /不一致/);
    await assert.rejects(() => calculate('bazi-synastry', { ...input, comparisonPage: { offset: 100000 } }), /偏移超出/);
    await assert.rejects(() => calculate('bazi-synastry', { ...input, comparisonPage: { limit: 201 } }));
    await assert.rejects(() => calculate('bazi-synastry', { question: '问题', person1: exact, person2: exact, compareCandidates: false, comparisonPage: {} }));
    const selected = await calculate('bazi-synastry', { question: '问题', person1: exact, person2: exact, comparisonPage: {} });
    assert.equal(selected.data.candidateComparison.total, 1);
    assert.deepEqual(selected.data.candidateComparison.page, { offset: 0, limit: 100, nextOffset: null });
  });

  test('重历日四柱相同的时段仍单独计数，分页事实和逐组计算一致', async () => {
    const range = await calculateUnknownBaziTime({ year: 1969, month: 9, day: 30, timeZoneId: 'Pacific/Kwajalein' });
    const candidates = range.segments.map((segment, index) => ({ index, pillars: segment.pillars }));
    assert.equal(candidates.length, 25);
    assert.ok(new Set(candidates.map((item) => JSON.stringify(item.pillars))).size < candidates.length);
    const expected = new Map<string, number>(), examples = new Map<string, Set<string>>();
    for (const a of candidates) for (const b of candidates) {
      const facts = new Set(individualFacts({ data: { compatibility: buildBaziCompatibility(a.pillars, b.pillars) } }));
      examples.set(`${a.index}/${b.index}`, facts);
      for (const fact of facts) expected.set(fact, (expected.get(fact) ?? 0) + 1);
    }
    const all = []; let offset: number | null = 0, common: unknown[] | undefined;
    while (offset !== null) {
      const result = aggregateBaziCompatibility(candidates, candidates, { offset, limit: 200 });
      assert.equal(result.total, 625);
      if (common) assert.deepEqual(result.common, common); else common = result.common;
      all.push(...result.variable); offset = result.page.nextOffset;
    }
    const facts = [...common!, ...all] as Array<{ fact: unknown; count: number; example: { person1Index: number; person2Index: number } }>;
    assert.equal(facts.length, expected.size);
    for (const item of facts) {
      const key = JSON.stringify(item.fact);
      assert.equal(item.count, expected.get(key));
      assert.ok(examples.get(`${item.example.person1Index}/${item.example.person2Index}`)?.has(key));
    }
  });

  test('双盘逐柱交叉比较保留双向十神、合局来源和取用限制', () => {
    const a = buildPillarFacts({ year: '甲申', month: '丙子', day: '甲寅', hour: '壬午' });
    const b = buildPillarFacts({ year: '壬辰', month: '甲申', day: '丙寅', hour: '戊午' });
    const result = buildBaziCompatibility(a, b);
    assert.equal(result.comparisons.length, 16);
    assert.equal(new Set(result.comparisons.map((item) => `${item.person1Pillar}/${item.person2Pillar}`)).size, 16);
    assert.deepEqual(result.dayMasterRelation, {
      person1Stem: '甲', person1Element: '木', person2Stem: '丙', person2Element: '火',
      person1ToPerson2: '生对方', person2ToPerson1: '受对方生', person2AsPerson1TenGod: '食神', person1AsPerson2TenGod: '偏印',
    });
    const water = result.combinations.find((item) => item.name === '三合局' && item.element === '水');
    assert.ok(water);
    assert.deepEqual(water.members.map((member) => [member.branch, member.sources]), [
      ['申', [{ person: 'person1', pillar: 'year' }, { person: 'person2', pillar: 'month' }]],
      ['子', [{ person: 'person1', pillar: 'month' }]],
      ['辰', [{ person: 'person2', pillar: 'year' }]],
    ]);
    assert.equal(result.tenGodMappings.length, 8);
    assert.equal(result.usefulGodCoverage.status, '待计算');
    assert.match(result.limitation, /不证明成化/);
    const reversed = buildBaziCompatibility(b, a);
    assert.equal(reversed.dayMasterRelation.person1ToPerson2, result.dayMasterRelation.person2ToPerson1);
    assert.equal(reversed.dayMasterRelation.person2AsPerson1TenGod, result.dayMasterRelation.person1AsPerson2TenGod);
  });

  const person1 = {
    name: '甲方',
    gender: 'male' as const,
    year: 1990,
    month: 5,
    day: 15,
    clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
    timezone: 8,
  };

  const person2 = {
    name: '乙方',
    gender: 'female' as const,
    year: 1992,
    month: 8,
    day: 12,
    clock: { kind: 'exact' as const, hour: 9, minute: 0, second: 0 },
    timezone: 8,
  };

  test('general 无明确关系意图时返回空串零开销，marriage/general 完整保留配偶星底盘与夫妻宫专论', async () => {
    const generalRes = await calculate('bazi-synastry', {
      question: '双方如何相处？',
      person1,
      person2,
      relationship: 'general',
    });
    assert.equal(buildBaziSynastryRelationshipBlock(generalRes.data, '双方如何相处？'), '');
    assert.doesNotMatch(generalRes.prompt.text, /【关系专轴计算/);
    assert.match(generalRes.prompt.text, /配偶星底盘/);
    assert.match(generalRes.prompt.text, /夫妻宫（日支）专论/);

    const marriageRes = await calculate('bazi-synastry', {
      question: '双方如何相处？',
      person1,
      person2,
      relationship: 'marriage',
    });
    assert.match(marriageRes.prompt.text, /【关系专轴计算·婚恋合婚】/);
    assert.match(marriageRes.prompt.text, /配偶星底盘/);
    assert.match(marriageRes.prompt.text, /夫妻宫（日支）专论/);
  });

  test('general 场景下问句含明确关系意图可自动触发对应关系专轴，否定问句不误触发', async () => {
    assert.equal(resolveSynastryRelationship('general', '男女朋友适不适合结婚？'), 'marriage');
    assert.equal(resolveSynastryRelationship('general', '不看婚恋，只看双方性格'), 'general');

    const cases: Array<{ q: string; expectedTitle: string }> = [
      { q: '我们一起创业合伙分股权合适吗？', expectedTitle: '【关系专轴计算·创业合伙】' },
      { q: '我和婆婆相处摩擦怎么缓解？', expectedTitle: '【关系专轴计算·姻亲关系】' },
      { q: '和导师导学沟通怎么配合？', expectedTitle: '【关系专轴计算·师生导学】' },
      { q: '闺蜜合租适合吗？', expectedTitle: '【关系专轴计算·友情知己】' },
    ];
    for (const { q, expectedTitle } of cases) {
      const res = await calculate('bazi-synastry', { question: q, person1, person2, relationship: 'general' });
      assert.match(res.prompt.text, new RegExp(expectedTitle));
    }
  });

  test('完整覆盖 9 类关系专轴且位置正确，children 严禁出现婚恋/配偶星/夫妻宫措辞', async () => {
    const expected: Array<[string, string, RegExp]> = [
      ['marriage', '婚恋合婚', /情缘与宫位根基[\s\S]*跨盘贵禄情缘神煞[\s\S]*财库制衡/],
      ['career', '创业合伙', /分工结构\(食伤生财 vs 印比稳盘\)[\s\S]*比劫与权责边界[\s\S]*财库制衡/],
      ['workplace', '职场上下级', /上下级权责\(官杀\/印星\)[\s\S]*执行与同侪\(食伤\/比劫\)[\s\S]*提纲与协作节奏/],
      ['children', '亲子教育', /教养吸收与表达\(印枭\/食伤\)[\s\S]*主见与规则约束\(比劫\/官杀\)[\s\S]*时柱门户与日柱交互/],
      ['parents', '父母长辈', /长幼印财回馈\(印枭\/财星\)[\s\S]*年柱根基与月日交互[\s\S]*财库制衡/],
      ['siblings', '兄弟姐妹', /手足比劫底盘[\s\S]*月柱\(手足提纲\)互动[\s\S]*财库制衡/],
      ['mentor', '师生导学', /受教与启迪\(印枭\/食伤\)[\s\S]*治学规范\(官杀\)[\s\S]*文昌贵禄与步调/],
      ['friendship', '友情知己', /同频与志趣\(比劫\/食伤\)[\s\S]*相处节奏/],
      ['inlaws', '姻亲关系', /两代介入与边界\(印枭\/财官\)[\s\S]*年日与月日交锋[\s\S]*跨盘贵禄与孤寡提示/],
    ];

    for (const [relationship, title, bodyPattern] of expected) {
      const res = await calculate('bazi-synastry', {
        question: relationship === 'children' ? '亲子教育怎么沟通引导？' : '双方如何协作相处？',
        currentTime: '2026-08-18T06:30:00.000Z',
        syncYears: { startYear: 2026, endYear: 2027 },
        person1,
        person2,
        relationship: relationship as any,
        prompt: { detailMode: 'full' },
      });
      const text = res.prompt.text;
      const blockMatch = text.match(new RegExp(`【关系专轴计算·${title}】`));
      assert.ok(blockMatch, `缺少【关系专轴计算·${title}】`);
      assert.match(text, bodyPattern, `${relationship} 专轴正文不匹配`);
      assert.ok(text.indexOf('【双向十神】') < text.indexOf(`【关系专轴计算·${title}】`), `${relationship} 应位于【双向十神】之后`);

      if (relationship === 'children') {
        assert.doesNotMatch(text, /婚恋|配偶星|夫妻宫|妻星|夫星/);
        const childBlock = buildBaziSynastryRelationshipBlock(res.data, '亲子教育怎么沟通引导？');
        assert.doesNotMatch(childBlock, /桃花|红鸾|天喜|孤辰|寡宿/);
      }
    }

    // general + 亲子问句同样触发 children 严格过滤
    const inferredChild = await calculate('bazi-synastry', {
      question: '请问和孩子怎么沟通育儿？',
      currentTime: '2026-08-18T06:30:00.000Z',
      person1,
      person2,
      relationship: 'general',
    });
    assert.match(inferredChild.prompt.text, /【关系专轴计算·亲子教育】/);
    assert.doesNotMatch(inferredChild.prompt.text, /婚恋|配偶星|夫妻宫|妻星|夫星/);
  });

  test('跨盘神煞双向核查准确覆盖天乙贵人/禄神/驿马/桃花/红鸾/天喜/孤辰/寡宿', () => {
    const makeMockChart = (names: { year: string; month: string; day: string; hour: string }) => ({
      pillars: buildPillarFacts(names),
      shensha: { entries: [] },
    } as any);

    // 甲子年 丙寅月 甲寅日 丁卯时 × 戊戌年 乙丑月 己酉日 庚申时
    // 甲日/年干：天乙=丑(乙月)、禄神=寅；子年：桃花=酉(乙日)、红鸾=卯、天喜=酉(乙日)、孤辰=寅、寡宿=戌(乙年)；寅日：驿马=申(乙时)
    const c1 = makeMockChart({ year: '甲子', month: '丙寅', day: '甲寅', hour: '丁卯' });
    const c2 = makeMockChart({ year: '戊戌', month: '乙丑', day: '己酉', hour: '庚申' });
    const cross = analyzeCrossChartShensha(c1, c2);

    const p1HitPairs = new Set(cross.p1InP2.map((h) => `${h.name}@${h.targetPillar}:${h.targetBranch}`));
    assert.ok(p1HitPairs.has('天乙贵人@month:丑'));
    assert.ok(p1HitPairs.has('桃花@day:酉'));
    assert.ok(p1HitPairs.has('天喜@day:酉'));
    assert.ok(p1HitPairs.has('驿马@hour:申'));
    assert.ok(p1HitPairs.has('寡宿@year:戌'));

    // 反向：乙己日干 天乙=子(甲年)/申、禄神=午、戊戌年 驿马=申、桃花=卯(甲时)、红鸾=巳、天喜=亥
    const p2HitPairs = new Set(cross.p2InP1.map((h) => `${h.name}@${h.targetPillar}:${h.targetBranch}`));
    assert.ok(p2HitPairs.has('天乙贵人@year:子'));
    assert.ok(p2HitPairs.has('桃花@hour:卯'));
  });

  test('跨盘财库核查严守木戌/火丑/土辰/金未/水戌，准确识别冲开、刑动与强弱喜忌定性', () => {
    assert.deepEqual(WEALTH_TREASURY_BY_DAY_ELEMENT, {
      木: ['戌'],
      火: ['丑'],
      土: ['辰'],
      金: ['未'],
      水: ['戌'],
    });

    const makeTreasuryChart = (
      names: { year: string; month: string; day: string; hour: string },
      strengthStatus: string,
      favorableWuxing: string[],
      unfavorableWuxing: string[],
    ) => ({
      pillars: buildPillarFacts(names),
      shensha: { entries: [] },
      strength: { status: strengthStatus },
      usefulGod: { favorableWuxing, unfavorableWuxing },
    } as any);

    // 甲木日主(财库=戌)，身强喜土财，被对方辰冲开
    const woodStrong = makeTreasuryChart(
      { year: '甲寅', month: '丁卯', day: '甲戌', hour: '甲寅' },
      '身强',
      ['土', '金'],
      ['木', '水'],
    );
    const partnerWithChen = makeTreasuryChart(
      { year: '戊辰', month: '丙辰', day: '丙午', hour: '戊戌' },
      '身弱',
      ['木', '火'],
      ['土', '金'],
    );
    const res1 = analyzeCrossWealthTreasury(woodStrong, partnerWithChen, { person1: '甲木方', person2: '丙火方' });
    assert.match(res1.person1.summary, /日支戌[^；]*年支辰、月支辰冲开/);
    assert.match(res1.person1.summary, /多冲|冲开/);

    // 丙火日主(财库=丑)，身弱忌金财，被对方未冲开、戌刑动
    const fireWeak = makeTreasuryChart(
      { year: '庚午', month: '己丑', day: '丙寅', hour: '戊子' },
      '身弱',
      ['木', '火'],
      ['金', '水'],
    );
    const partnerWeiXu = makeTreasuryChart(
      { year: '辛未', month: '戊戌', day: '甲申', hour: '己巳' },
      '身强',
      ['土', '火'],
      ['木'],
    );
    const res2 = analyzeCrossWealthTreasury(fireWeak, partnerWeiXu, { person1: '丙火方', person2: '甲木方' });
    assert.match(res2.person1.summary, /月支丑[^；]*年支未冲开\/月支戌\(恃势之刑\)刑动/);
    assert.match(res2.person1.summary, /身弱且忌金|耗泄|承压/);

    // 戊土日主(财库=辰)、庚金日主(财库=未)、壬水日主(财库=戌) 均按日主财库表命中
    const earthChart = makeTreasuryChart({ year: '甲辰', month: '丙寅', day: '戊午', hour: '甲寅' }, '身强', ['水'], ['土']);
    const metalChart = makeTreasuryChart({ year: '乙未', month: '辛巳', day: '庚申', hour: '丁丑' }, '身强', ['木'], ['金']);
    const waterChart = makeTreasuryChart({ year: '甲戌', month: '丙寅', day: '壬申', hour: '庚戌' }, '身强', ['火'], ['水']);
    assert.deepEqual(analyzeCrossWealthTreasury(earthChart, waterChart, { person1: '土', person2: '水' }).person1.treasuryBranches, ['辰']);
    assert.deepEqual(analyzeCrossWealthTreasury(metalChart, earthChart, { person1: '金', person2: '土' }).person1.treasuryBranches, ['未']);
    assert.deepEqual(analyzeCrossWealthTreasury(waterChart, earthChart, { person1: '水', person2: '土' }).person2.treasuryBranches, ['辰']);
  });

  test('bazi-synastry syncYears 支持双人多年流年同步对比与追问校验', async () => {
    const result = await calculate('bazi-synastry', {
      question: '这两三年两人流年节奏是否同步？',
      relationship: 'marriage',
      syncYears: { startYear: 2025, endYear: 2027 },
      person1: {
        name: '甲方',
        gender: 'male',
        year: 1990,
        month: 1,
        day: 15,
        timezone: 8,
        clock: { kind: 'exact', hour: 8, minute: 0, second: 0 },
      },
      person2: {
        name: '乙方',
        gender: 'female',
        year: 1993,
        month: 6,
        day: 20,
        timezone: 8,
        clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
      },
    });

    const sync = (result.data as any).compatibility.annualSync;
    assert.ok(sync, '应生成 annualSync');
    assert.equal(sync.years.length, 3);
    assert.deepEqual(sync.years.map((y: any) => y.year), [2025, 2026, 2027]);
    assert.ok(sync.years.every((y: any) => ['同向顺遂', '一方承压', '同步承压', '中性并行'].includes(y.syncAssessment)));
    assert.match(result.prompt.text, /【双方多年流年同步（2025–2027）】/);

    const reprompted = await reprompt({
      method: 'bazi-synastry',
      result,
      question: '重点看2026年',
    });
    assert.match(reprompted.prompt.text, /2026 丙午年/);
  });
});
