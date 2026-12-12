import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { SolarTerm, SolarTime } from 'tyme4ts';
import { calculateBaziPillars, buildPillarFacts, type BaziPillar, type PillarName, buildPillarFact } from '../../src/systems/bazi/pillars';
import { civilDayHour } from '../../src/systems/shared/divination-clock';
import { getDivinationTime } from '../../src/systems/calendar';
import { getCivilDateTimeAtFixedOffset } from '../../src/systems/shared/civil-time';
import { getMonthCommanderAt } from '../../src/systems/bazi/season';
import { calculateUnknownBaziTime } from '../../src/systems/bazi/unknown-time';
import { buildOrdinaryPattern, summarizePattern } from '../../src/systems/bazi/pattern';
import { buildNatalPatterns, buildNatalDirections } from '../../src/systems/bazi/natal-analysis';
import { buildPatternEvidence, formatPatternEvidence } from '../../src/systems/bazi/pattern-evidence';
import { calculate } from '../../src/calculate.ts';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { buildCongEr } from '../../src/systems/bazi/conger';
import { buildTransformation } from '../../src/systems/bazi/transformation';
import { buildQuzhi, formatQuzhi, buildZhuanwangPattern } from '../../src/systems/bazi/quzhi';
import { buildNatalFacts } from '../../src/systems/bazi/natal-facts';
import { buildExtremePattern, formatExtremePattern } from '../../src/systems/bazi/extreme';
import { detectBaziSpecialPatterns } from '../../src/systems/bazi/special-patterns';
import { ensureClimateRulesLoaded, buildClimateCandidates } from '../../src/systems/bazi/climate';
import { determineUsefulGod, analyzeUsefulGodPlacement, formatUsefulGod } from '../../src/systems/bazi/useful-god';
import {
  buildSchoolConsensusSummary,
  buildTraditionalTriadSynthesis,
  evaluateBaziSchoolAlgorithms,
  evaluateGejuAlgorithm,
  evaluateTiaohouAlgorithm,
  evaluateXinpaiFacts,
  evaluateZipingAlgorithm,
  resolveGejuRule,
} from '../../src/systems/bazi/school-algorithms';
import { reprompt } from '../../src/core';
import { buildUsefulBaseline } from '../../src/systems/bazi/useful-baseline';
import { resolveClimate } from '../../src/systems/bazi/climate-decision';
import { buildDirectionCoverage } from '../../src/systems/bazi/direction-coverage';
import { type buildUsefulStrategy } from '../../src/systems/bazi/useful-strategy';
import { calculateBaziFortune } from '../../src/systems/bazi/fortune';
import { assessClimateRule } from '../../src/systems/bazi/climate-match';
import rules from '../../src/systems/bazi/climate-rules.json';
import { calculateBaziShensha } from '../../src/systems/bazi/shensha';
import worker from '../../src/worker';
import { calculateBaziIndependentData, baziIndependent } from '../../src/systems/bazi';
import { alignBaziZiweiCharts } from '../../src/systems/bazi-ziwei-alignment';
import { buildCompactFortuneDynamics, formatCompactFortuneDynamics } from '../../src/systems/bazi/fortune-compact';
import { calculateFortuneShensha } from '../../src/systems/bazi/fortune-shensha';
import { buildPatternRelations } from '../../src/systems/bazi/pattern-relations';
import { calculateDecadalTimeline } from '../../src/systems/luck';
import { calculateZiweiIndependentData } from '../../src/systems/ziwei';
import { buildBaziDynamicTriggers, formatBaziDynamicTriggers } from '../../src/systems/bazi/dynamic-triggers';
import { AUXILIARY_STAR_BRIGHTNESS, STAR_BRIGHTNESS, STAR_BRIGHTNESS_OVERRIDES } from '../../src/systems/ziwei/constants';
import { buildZiweiAstrolabe } from '../../src/systems/ziwei/index';
import { getStarBrightness } from '../../src/systems/ziwei/stars';
import { buildThreeTierMutagenOverlay } from '../../src/systems/ziwei-flying';

await ensureClimateRulesLoaded();

describe("bazi pillars", () => {
  const keys = ['year', 'month', 'day', 'hour'] as const;

  test('十三个时辰分别对应时支，并明确中点不等于精确出生', async () => {
    const branches = [...'子丑寅卯辰巳午未申酉戌亥子'];
    const hours = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 23];
    for (let index = 0; index < branches.length; index++) {
      const chart = await calculateBaziPillars({ year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index } });
      const exact = await calculateBaziPillars({ year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: hours[index], minute: index === 0 || index === 12 ? 30 : 0, second: 0 } });
      assert.equal(chart.pillars.hour.zhi, branches[index]);
      assert.deepEqual(chart.pillars, exact.pillars);
      assert.equal(chart.basis.precision, 'shichen'); assert.match(chart.basis.limitation!, /不能据此断言/);
    }
  });

  test('闰二月与对应公历同一瞬时盘面相同', async () => {
    const clock = { kind: 'exact', hour: 12, minute: 0, second: 0 } as const;
    const lunar = await calculateBaziPillars({ year: 2023, month: 2, day: 1, calendar: 'lunar', leapMonth: true, clock });
    const solar = await calculateBaziPillars({ year: 2023, month: 3, day: 22, clock });
    assert.equal(lunar.basis.utcTimestamp, solar.basis.utcTimestamp); assert.deepEqual(lunar.pillars, solar.pillars);
  });

  test('全年十二次节气月切换在交节秒前后发生', async () => {
    for (let index = 0; index < 12; index++) {
      const term = SolarTerm.fromIndex(2024, 3).next(index * 2).getJulianDay().getSolarTime();
      const instant = Date.UTC(term.getYear(), term.getMonth() - 1, term.getDay(), term.getHour() - 8, term.getMinute(), term.getSecond());
      const chartAt = async (timestamp: number) => {
        const date = new Date(timestamp + 8 * 3_600_000);
        return calculateBaziPillars({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
          clock: { kind: 'exact', hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds() }, timezone: 8 });
      };
      const before = await chartAt(instant - 1000), at = await chartAt(instant);
      assert.equal(at.basis.utcTimestamp, instant);
      assert.notEqual(before.pillars.month.ganZhi, at.pillars.month.ganZhi, `交节 ${index}`);
    }
  });

  test('纽约夏令时前后和回拨两次当地时间与对应固定时区盘面一致', async () => {
    for (const [month, day, hour, minute, second, timezone] of [[3, 10, 1, 59, 59, -5], [3, 10, 3, 0, 0, -4], [11, 3, 1, 30, 0, -4], [11, 3, 1, 30, 0, -5]]) {
      const birth = { year: 2024, month, day, clock: { kind: 'exact' as const, hour, minute, second }, timezone };
      const local = await calculateBaziPillars({ ...birth, timeZoneId: 'America/New_York' });
      const fixed = await calculateBaziPillars(birth);
      assert.equal(local.basis.utcTimestamp, fixed.basis.utcTimestamp);
      for (const key of keys) assert.equal(local.pillars[key].ganZhi, fixed.pillars[key].ganZhi);
    }
  });

  test('无效日期、缺失经度及夏令时歧义不静默处理', async () => {
    const base = { year: 2024, month: 1, day: 1, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 } };
    await assert.rejects(() => calculateBaziPillars({ ...base, month: 2, day: 30 }));
    await assert.rejects(() => calculateBaziPillars({ ...base, timeStandard: 'true-solar' }));
    await assert.rejects(() => calculateBaziPillars({ ...base, clock: { kind: 'shichen', index: 13 } }));
    await assert.rejects(() => calculateBaziPillars({ ...base, month: 11, day: 3, clock: { kind: 'exact', hour: 1, minute: 30, second: 0 }, timeZoneId: 'America/New_York' }), /歧义/);
  });

  test('1900—2100 年各月及早晚子时的日、时干支与历法入口一致', () => {
    for (let year = 1900; year <= 2100; year++) for (let month = 1; month <= 12; month++) for (const hour of [0, 1, 12, 22, 23]) {
      const timestamp = Date.UTC(year, month - 1, 15, hour, 42, 30);
      const wall = getCivilDateTimeAtFixedOffset(new Date(timestamp), 0);
      const expected = getDivinationTime(new Date(timestamp), 0).ganzhi;
      assert.deepEqual(civilDayHour(wall), { day: expected.day, hour: expected.hour }, `${year}/${month}/${hour}`);
    }
  });

  test('跨日与非整小时时区沿用当地钟表，晚子与次日早子一致', () => {
    for (const timestamp of [Date.parse('2024-02-04T15:59:59Z'), Date.parse('2024-12-31T23:59:59Z')]) {
      for (const minutes of [-720, -300, 0, 345, 840]) {
        const wall = getCivilDateTimeAtFixedOffset(new Date(timestamp), minutes / 60);
        const expected = getDivinationTime(new Date(timestamp), minutes).ganzhi;
        assert.deepEqual(civilDayHour(wall), { day: expected.day, hour: expected.hour }, `${timestamp}/${minutes}`);
      }
    }
    assert.deepEqual(civilDayHour({ year: 2024, month: 12, day: 31, hour: 23 }), civilDayHour({ year: 2025, month: 1, day: 1, hour: 0 }));
  });

  const DAY = 86_400_000;
  function termInstant(year: number, index: number) {
    const t = SolarTerm.fromIndex(year, index).getJulianDay().getSolarTime();
    return Date.UTC(t.getYear(), t.getMonth() - 1, t.getDay(), t.getHour() - 8, t.getMinute(), t.getSecond());
  }

  test('十二月令司权交节及分日覆盖公开整秒边界', () => {
    for (const year of [1900, 1986, 2024, 2100]) for (let index = 1; index < 24; index += 2) {
      const start = termInstant(year, index), nextTerm = SolarTerm.fromIndex(year, index).next(2).getJulianDay().getSolarTime();
      const end = Date.UTC(nextTerm.getYear(), nextTerm.getMonth() - 1, nextTerm.getDay(), nextTerm.getHour() - 8, nextTerm.getMinute(), nextTerm.getSecond());
      for (const days of [0, 3, 5, 7, 9, 10, 12, 14, 15, 19, 20, 28]) for (const delta of [-1000, 0, 1000]) {
        const timestamp = start + days * DAY + delta;
        if (timestamp >= end || timestamp < start - 1000) continue;
        const d = new Date(timestamp + 8 * 3_600_000);
        const solar = SolarTime.fromYmdHms(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
        const monthBranch = solar.getLunarHour().getEightChar().getMonth().getEarthBranch().getName();
        const fact = getMonthCommanderAt(timestamp);
        // 公开的交节整秒即进入新阶段；旧模型对照单独保留。
        if (delta === 0 && timestamp + 1000 < end) assert.equal(fact.stem, getMonthCommanderAt(timestamp + 1000).stem, `${year}/${index}/${days}/整秒`);
        assert.equal(fact.branch, monthBranch);
        assert.ok(fact.startTimestamp <= timestamp && timestamp < fact.endTimestamp);
      }
    }
  });

  test('未知时辰在司权变化秒切分，即使四柱不变', async () => {
    const instant = termInstant(2024, 3) + 7 * DAY;
    const local = new Date(instant + 8 * 3_600_000);
    const result = await calculateUnknownBaziTime({ year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate(), timezone: 8 });
    const before = result.segments.find((segment) => segment.endTimestamp === instant)!;
    const after = result.segments.find((segment) => segment.startTimestamp === instant)!;
    assert.ok(before && after);
    assert.equal(before.monthCommander.stem, '戊'); assert.equal(after.monthCommander.stem, '丙');
    assert.deepEqual(Object.values(before.pillars).map((pillar) => pillar.ganZhi), Object.values(after.pillars).map((pillar) => pillar.ganZhi));
    assert.equal(result.commonMonthCommander, null);
    assert.deepEqual(result.possibleMonthCommanders, ['戊', '丙']);
  });
});

describe("bazi pattern", () => {
  describe('bazi pattern', () => {
    const positions = ['year', 'month', 'day', 'hour'] as const;
    const from = (...names: string[]) => buildPillarFacts(Object.fromEntries(positions.map((key, i) => [key, names[i]])) as Record<typeof positions[number], string>);

    test('月令藏干、司权透干和禄刃优先级保留各自依据', () => {
      for (const [names, commander, expected] of [
        [['壬午', '庚戌', '壬子', '辛亥'], '戊', '杂气正印格'],
        [['壬午', '庚戌', '癸丑', '辛酉'], '戊', '杂气偏印格'],
        [['壬申', '壬寅', '壬子', '丙午'], '甲', '偏财格'],
        [['辛酉', '戊戌', '壬子', '辛亥'], '戊', '七杀格'],
        [['戊辰', '丙寅', '甲子', '庚午'], '戊', '建禄格'],
        [['庚辰', '辛巳', '丁酉', '庚子'], '庚', '劫财格'],
        [['戊辰', '乙卯', '丙子', '庚午'], '甲', '正印格'],
      ] as const) {
        const pillars = from(...names), result = buildOrdinaryPattern(pillars, commander);
        assert.equal(result.candidate, expected);
        assert.ok(result.limitation.includes('候选'));
        assert.deepEqual(result.monthHiddenStems.map((item) => item.stem), pillars.month.hiddenStems.map((item) => item.stem));
        assert.ok(result.monthHiddenStems.every((item) => item.positions.every((position) => pillars[position].gan === item.stem)));
      }
      const seasonal = buildOrdinaryPattern(from('戊辰', '乙卯', '丙子', '庚午'), '甲');
      assert.equal(seasonal.commander.isMonthHidden, false);
      assert.equal(seasonal.monthPrincipal.stem, '乙');
    });

    test('财格救应成立后仍须检查身承财；特殊格不套用普通模型', () => {
      const pillars = buildPillarFacts({ year: '丁丑', month: '癸巳', day: '丙子', hour: '庚午' });
      const pattern = { pattern: '偏财格', source: '普通月令取格候选', limitation: '' };
      const strong = buildPatternEvidence(pillars, pattern, '戊', '身强').decision!;
      assert.equal(strong.status, '破而复成');
      assert.equal(strong.breakers[0].label, '比劫夺财');
      assert.equal(strong.breakers[0].repairStatus, '满足');
      const weak = buildPatternEvidence(pillars, pattern, '戊', '身弱').decision!;
      assert.equal(weak.status, '格成待扶承财');
      assert.equal(weak.wealthBearing, '不满足');
      assert.match(weak.reason, /须岁运比印扶身承财/);
      assert.equal(buildPatternEvidence(pillars, { ...pattern, source: '从财优先条件模型' }, '戊', '身弱').decision, null);
    });

    test('无破冲的合绊与外干冲破分开，月令同神和司权均可提供门槛', () => {
      const pillars = buildPillarFacts({ year: '壬申', month: '癸丑', day: '甲午', hour: '癸酉' });
      const value = buildPatternEvidence(pillars, { pattern: '正印格', source: '普通月令取格候选', limitation: '' }, '己');
      assert.equal(value.monthGate?.status, '满足');
      assert.equal(value.visible.find((item) => item.position === 'month')?.effective, false);
      assert.equal(value.visible.find((item) => item.position === 'hour')?.effective, true);
    });

    test('特殊格不自动套用普通制化路径，提示词保留成败未裁定的边界', () => {
      const pillars = buildPillarFacts({ year: '壬申', month: '癸丑', day: '甲午', hour: '癸酉' });
      const value = buildPatternEvidence(pillars, { pattern: '从财格', source: '从财优先条件模型', limitation: '' }, '己');
      assert.deepEqual(value.paths, []);
      assert.match(formatPatternEvidence(value), /终局喜忌并见用神层/);
    });

    test('印化杀须由同一柱位的印星承接，成立时保留中间干', () => {
      const check = (names: Record<typeof positions[number], string>) => {
        const pillars = buildPillarFacts(names);
        return buildPatternEvidence(pillars, { pattern: '七杀格', source: '普通月令取格候选', limitation: '' }, pillars.month.hiddenStems[0].stem);
      };
      const connected = check({ year: '丙子', month: '己酉', day: '庚戌', hour: '丙寅' });
      const chain = connected.paths.find((path) => path.key === '印化杀')!;
      assert.equal(chain.status, '满足');
      assert.deepEqual(chain.pairs[0].via, { position: 'month', stem: '己', tenGod: '正印' });
      assert.match(formatPatternEvidence(connected), /年柱丙→月柱己→日柱庚/);
      const disconnected = check({ year: '庚戌', month: '己卯', day: '癸丑', hour: '庚寅' });
      const broken = disconnected.paths.find((path) => path.key === '印化杀')!;
      assert.equal(broken.status, '不满足');
      assert.match(broken.reason, /未由同一柱位的中间干承接/);
    });

    async function calcByPillars(pillars: { year: string; month: string; day: string; hour: string }, gender: 'male' | 'female' = 'male') {
      const rev = await calculate('bazi-reverse', { pillars, startYear: 1900, endYear: 2050 });
      const start = rev.data?.candidates?.[0]?.start;
      assert.ok(start, `应能反推出四柱 ${JSON.stringify(pillars)}`);
      const m = start.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)!;
      return calculate('bazi', {
        birth: { year: +m[1], month: +m[2], day: +m[3], clock: { kind: 'exact', hour: +m[4], minute: +m[5] + 15, second: 0 }, timezone: 8 },
        gender,
        question: '格局与关系核查',
      });
    }

    test('bazi-pattern-relations: 土重金埋（印重身强）自动剔除生印官杀火，并输出印重成病救应链', async () => {
      const res = await calcByPillars({ year: '己巳', month: '戊辰', day: '辛酉', hour: '己亥' });
      const ug = res.data.chart!.usefulGod;
      assert.ok(!ug.favorableWuxing.includes('火'), '土重金埋绝不可把生土之火列为喜用');
      assert.ok(ug.unfavorableWuxing.includes('火'));
      assert.match(res.prompt.text, /【格局组合与互制关系】/);
      assert.match(res.prompt.text, /印重成病/);
    });

    test('bazi-pattern-relations: 偏印格显性枭神夺食自动剔除生枭官杀水、优先金财制枭', async () => {
      const res = await calcByPillars({ year: '乙亥', month: '己卯', day: '丁巳', hour: '乙巳' });
      const ug = res.data.chart!.usefulGod;
      assert.equal(ug.favorableWuxing[0], '金', '枭神夺食第一救命药神必为金财');
      assert.ok(!ug.favorableWuxing.includes('水'), '重枭夺食不可把生木之水列为喜用');
      assert.match(res.prompt.text, /「枭神夺食」→ 病灶/);
    });

    test('bazi-pattern-relations: 丙寅日主自坐本气长生印根不误判从儿格，回归伤官格佩印', async () => {
      const res = await calcByPillars({ year: '己丑', month: '辛未', day: '丙寅', hour: '己丑' });
      assert.equal(res.data.chart!.patternOverview.pattern, '伤官格');
      assert.ok(res.data.chart!.usefulGod.favorableWuxing.includes('木'));
      assert.ok(res.data.chart!.usefulGod.favorableWuxing.includes('火'));
      assert.match(res.prompt.text, /「伤官佩印」\[成格协同\]/);
    });

    test('bazi-pattern-relations: 曲直专旺格识别食伤顺势泄秀协同关系，不把食伤判作反向气机', async () => {
      const res = await calcByPillars({ year: '甲寅', month: '丁卯', day: '甲辰', hour: '丙寅' });
      assert.equal(res.data.chart!.patternOverview.pattern, '曲直格');
      assert.match(res.prompt.text, /「曲直格·食伤顺势泄秀」\[成格协同\]/);
      const syn = res.data.chart!.usefulGod.tradeoffAnalysis?.synthesis || '';
      assert.equal(syn.includes('丁伤官'), false, '专旺格不可把丁火伤官误标为反向气机');
      assert.equal(syn.includes('丙食神'), false, '专旺格不可把丙火食神误标为反向气机');
    });

    test('从儿存在反证时可取成立的通用从势格', () => {
      const { strength, conger, extreme, patternOverview } = buildNatalPatterns(from('庚子', '乙酉', '戊子', '癸亥'), '辛', 'standard');
      assert.equal(strength.status, '极弱');
      assert.equal(conger?.route, '月建食伤当权');
      assert.equal(conger.status, '存在反证');
      assert.equal(extreme?.competingStructure, false);
      assert.equal(extreme?.status, '条件成立');
      assert.equal(patternOverview.pattern, '从势格');
    });

    test('金会专旺允许食伤泄秀，并独立核验官杀和财星', () => {
      const output = buildNatalPatterns(from('戊申', '壬戌', '辛酉', '戊子'), '戊', 'standard');
      assert.equal(output.strength.status, '身强');
      assert.deepEqual(output.strength.tendencies, { month: '扶身', root: '扶身', structure: '扶身' });
      assert.equal(output.extreme?.specializedName, '从革格');
      assert.equal(output.extreme?.status, '条件成立');
      assert.equal(output.patternOverview.pattern, '专旺格');

      const officer = buildNatalPatterns(from('戊申', '壬戌', '辛酉', '丙子'), '戊', 'standard');
      assert.equal(officer.strength.status, '身强');
      assert.equal(officer.extreme?.status, '存在反证');
      const wealth = buildNatalPatterns(from('甲申', '壬戌', '辛酉', '乙未'), '戊', 'standard');
      assert.equal(wealth.strength.status, '身强');
      assert.equal(wealth.extreme?.status, '存在反证');
    });
  });

  describe('bazi conger', () => {
    const positions = ['year', 'month', 'day', 'hour'] as const;
    const chart = (names: readonly string[]) => buildPillarFacts(Object.fromEntries(positions.map((p, i) => [p, names[i]])) as Record<typeof positions[number], string>);
    const evaluate = (names: readonly string[], commander = '甲') => { const pillars = chart(names); return buildCongEr(pillars, buildDayMasterStrength(pillars, commander), commander); };

    test('顺局及从财优先案例分别保留路线、根气与反证', () => {
      const examples = [
        [['丁卯', '壬寅', '癸卯', '丙辰'], '三会食伤成气'],
        [['丁巳', '癸卯', '癸卯', '丙辰'], '月建食伤当权'],
        [['己未', '丁丑', '丙戌', '戊戌'], '月建食伤当权'],
        [['己未', '辛未', '丙戌', '戊戌'], '月建食伤当权'],
        [['甲午', '丁丑', '甲午', '丙寅'], '食伤并透坐支同气'],
        [['辛丑', '辛丑', '戊申', '壬子'], '食伤并透坐支同气'],
        [['庚子', '庚辰', '戊申', '辛酉'], '食伤并透坐支同气'],
        [['壬寅', '辛亥', '辛亥', '壬辰'], '月建食伤当权'],
        [['壬子', '辛亥', '辛卯', '辛卯'], '月建食伤当权'],
      ] as const;
      for (const [names, route] of examples) { const result = evaluate(names)!; assert.equal(result.route, route, names.join(' ')); assert.equal(result.status, '条件成立', names.join(' ')); }
      assert.equal(evaluate(['戊戌', '丙辰', '乙未', '丙戌'])?.competingWealth, '四支本气皆财');
      assert.equal(evaluate(['壬寅', '壬寅', '庚寅', '戊寅'])?.competingWealth, '四支本气皆财');
      assert.equal(evaluate(['丙寅', '庚寅', '壬午', '乙巳'])?.competingWealth, '食伤当令而财归日时');
      const rescued = evaluate(['丁巳', '辛卯', '癸卯', '乙巳'])!;
      assert.equal(rescued.status, '条件成立');
      assert.ok(rescued.resolutions?.some((item) => item.includes('财星有根')));
      assert.equal(evaluate(['丁丑', '辛卯', '癸卯', '乙亥'])?.status, '存在反证');
      assert.equal(evaluate(['丙午', '辛卯', '癸丑', '乙卯'])?.status, '条件成立');
      assert.equal(evaluate(['丙午', '辛卯', '癸丑', '甲寅'])?.status, '存在反证');
    });

    test('从儿局部丁壬合木后，丁火退出财气承接与财制印', () => {
      const noOtherWealth = evaluate(['甲辰', '丁卯', '壬子', '庚子'], '乙');
      assert.ok(noOtherWealth?.route);
      assert.ok(noOtherWealth.resolutions.some((item) => item.includes('紧贴合木')));
      assert.deepEqual(noOtherWealth.visibleWealth, []);
      assert.equal(noOtherWealth.wealthFlow, false);
      assert.equal(noOtherWealth.status, '存在反证');

      const rootedWealth = evaluate(['庚申', '丁卯', '壬午', '乙巳'], '乙');
      assert.ok(rootedWealth?.route);
      assert.equal(rootedWealth.wealthFlow, true, '支中火财仍可承接');
      assert.ok(rootedWealth.activeResources.some(({ stem }) => stem === '庚'));
      assert.ok(!rootedWealth.resolutions.some((item) => item.includes('财星有根')));
    });
  });

  describe('bazi quzhi', () => {
    const positions = ['year', 'month', 'day', 'hour'] as const;
    const chart = (names: readonly string[]) => buildPillarFacts(Object.fromEntries(positions.map((p, i) => [p, names[i]])) as Record<typeof positions[number], string>);

    function overview(pillars: ReturnType<typeof chart>) {
      const commander = pillars.month.hiddenStems[0].stem;
      const strength = buildDayMasterStrength(pillars, commander);
      return summarizePattern(buildOrdinaryPattern(pillars, commander), buildTransformation(pillars, strength), buildQuzhi(pillars));
    }

    test('曲直两条路线、火土透出和庚辛冲局反证分开保留', () => {
      for (const [names, route, status] of [
        [['癸亥', '乙卯', '乙卯', '癸未'], '亥卯未木局', '条件成立'],
        [['癸亥', '戊午', '乙卯', '癸未'], '亥卯未木局', '条件成立'],
        [['甲寅', '戊辰', '乙卯', '癸亥'], '寅卯辰东方', '条件成立'],
        [['辛亥', '乙卯', '乙卯', '癸未'], '亥卯未木局', '存在反证'],
        [['甲戌', '乙卯', '乙亥', '癸未'], '亥卯未木局', '存在反证'],
        [['己酉', '乙卯', '乙亥', '癸未'], '亥卯未木局', '存在反证'],
      ] as const) {
        const pillars = chart(names), result = buildQuzhi(pillars)!;
        assert.equal(result.route, route); assert.equal(result.status, status);
        assert.ok(formatQuzhi(result).includes(result.route));
        if (status === '条件成立') assert.equal(overview(pillars).pattern, '曲直格');
        else assert.notEqual(overview(pillars).source, '曲直条件模型');
      }
      const fire = buildQuzhi(chart(['癸亥', '乙卯', '乙卯', '丁未']))!;
      assert.deepEqual(fire.visibleOutput.map((item) => item.stem), ['丁']);
      const earth = buildQuzhi(chart(['甲寅', '乙卯', '甲子', '戊辰']))!;
      assert.deepEqual(earth.visibleWealth.map((item) => item.stem), ['戊']);
      assert.ok(buildQuzhi(chart(['甲戌', '乙卯', '乙亥', '癸未']))!.hiddenMetal.some((item) => item.stem === '辛'));
      assert.ok(buildQuzhi(chart(['己酉', '乙卯', '乙亥', '癸未']))!.externalClashes.some((item) => item.branch === '酉' && item.targets.includes('卯')));
    });
  });

  describe('bazi transformation', () => {
    const positions = ['year', 'month', 'day', 'hour'] as const;
    const chart = (names: readonly string[]) => buildPillarFacts(Object.fromEntries(positions.map((key, i) => [key, names[i]])) as Record<typeof positions[number], string>);
    const evaluate = (names: readonly string[]) => { const pillars = chart(names); return buildTransformation(pillars, buildDayMasterStrength(pillars, pillars.month.hiddenStems[0].stem)); };

    test('五合化气明确裁定成化、假化与合绊并给出理由与反证', () => {
      const cases = [
        [['戊辰', '己未', '甲午', '丁酉'], '土', '成化'],
        [['己酉', '癸酉', '乙丑', '庚戌'], '金', '成化'],
        [['癸酉', '甲子', '丙申', '辛酉'], '水', '成化'],
        [['甲戌', '丁卯', '壬寅', '甲辰'], '木', '成化'],
        [['甲午', '庚午', '癸未', '戊午'], '火', '成化'],
        [['丁酉', '己丑', '甲午', '丁酉'], '土', '假化（合而不化偏化气）'],
        [['己酉', '丙午', '甲子', '丁巳'], '土', '合绊（合而不化）'],
        [['乙巳', '己丑', '甲子', '丙寅'], '土', '合绊（合而不化）'],
        [['庚申', '己丑', '甲子', '丁卯'], '土', '合绊（合而不化）'],
      ] as const;
      for (const [names, element, status] of cases) {
        const result = evaluate(names)!;
        assert.equal(result.element, element, names.join(' '));
        assert.equal(result.status, status, names.join(' '));
        assert.ok(result.verdictReason.length > 0, names.join(' '));
        assert.ok(result.limitation.includes('模型'));
      }
      const fakeTransform = evaluate(['丁酉', '己丑', '甲午', '丁酉'])!;
      assert.match(fakeTransform.verdictReason, /假化偏化气/);
      assert.ok(evaluate(['己酉', '丙午', '甲子', '丁巳'])!.blockers.includes('日干与配干隔位'));
      assert.ok(evaluate(['乙巳', '己丑', '甲子', '丙寅'])!.jealous.some((item) => item.stem === '乙'));
      assert.ok(evaluate(['庚申', '己丑', '甲子', '丁卯'])!.clashes.some((item) => item.stem === '庚'));
    });

    test('根气受冲按旺衰对比细化为具体减力裁定，不再笼统标为待核', () => {
      // 午月火旺水囚，日支子水受月支午火冲 → 衰逢旺冲，根气大损
      const weakHit = buildDayMasterStrength(chart(['庚申', '壬午', '壬子', '丙午']), '丁');
      const ziRoot = weakHit.roots.find((root) => root.branch === '子');
      assert.ok(ziRoot);
      assert.equal(ziRoot.clashStatus, '受冲减力（衰逢旺冲，根气大损）');

      // 酉月金旺木死，年支寅木受日支申金冲 → 衰逢旺冲，根气大损
      const woodHit = buildDayMasterStrength(chart(['甲寅', '癸酉', '甲申', '丁卯']), '辛');
      const yinRoot = woodHit.roots.find((root) => root.branch === '寅');
      assert.ok(yinRoot);
      assert.equal(yinRoot.clashStatus, '受冲减力（衰逢旺冲，根气大损）');
    });
  });


  const positions = ['year', 'month', 'day', 'hour'] as const;
  const from = (names: readonly [string, string, string, string]) =>
    buildPillarFacts(Object.fromEntries(positions.map((p, i) => [p, names[i]])) as Record<typeof positions[number], string>);

  test('V5 假从扩展：天干虚浮唯一印比遭紧贴五合或强克而地支无可用实根识别，且严守防误伤守卫', () => {
    // 1. 虚浮唯一比肩遭年干紧贴五合绊住，地支全火土无实根（己巳 甲戌 甲午 己巳）
    const comboBound = buildNatalPatterns(from(['己巳', '甲戌', '甲午', '己巳']), '戊', 'standard');
    assert.equal(comboBound.extreme?.status, '假从候选（虚浮独干受合克制）');
    assert.equal(comboBound.extreme?.candidate, '假从财格');
    assert.match(comboBound.extreme?.fakeFollowHint ?? '', /紧贴五合绊住.*见印比通根扶身则返正格/);
    assert.match(formatExtremePattern(comboBound.extreme!), /假从提示：/);
    assert.equal(comboBound.patternOverview.source, '普通月令取格候选');

    // 2. 虚浮唯一比肩遭月干庚金强克，地支无木水实根（甲午 庚午 甲戌 己巳）
    const stemControlled = buildNatalPatterns(from(['甲午', '庚午', '甲戌', '己巳']), '丁', 'standard');
    assert.equal(stemControlled.extreme?.status, '假从候选（虚浮独干受合克制）');
    assert.equal(stemControlled.extreme?.candidate, '假从儿格');
    assert.match(stemControlled.extreme?.fakeFollowHint ?? '', /紧贴强克/);

    // 2b. 虚浮唯一劫财坐支酉金截脚强克，地支无木水实根（乙酉 丙戌 甲午 己巳）
    const seatControlled = buildNatalPatterns(from(['乙酉', '丙戌', '甲午', '己巳']), '戊', 'standard');
    assert.equal(seatControlled.extreme?.status, '假从候选（虚浮独干受合克制）');
    assert.match(seatControlled.extreme?.fakeFollowHint ?? '', /坐支酉本气截脚强克/);

    // 3. 虚浮唯一比肩丙火遭年干壬水紧贴强克（壬申 丙午? 不，申中无火，日时全金水土无木火：壬申 丙申 丙申 戊子 -> 申中壬水不克丙? 丙为火，壬为水，申无木火）
    const waterControlsFire = buildNatalPatterns(from(['壬申', '丙申', '丙申', '戊子']), '庚', 'standard');
    assert.equal(waterControlsFire.extreme?.status, '假从候选（虚浮独干受合克制）');
    assert.match(waterControlsFire.extreme?.fakeFollowHint ?? '', /紧贴强克/);

    // 4. 严格防误伤守卫 A：普通正格身弱见虚浮癸水正印，得年干月干金相生且无合克（庚申 辛酉 甲午 癸酉）-> 不得误判假从
    const ordinaryWeakSeal = buildNatalPatterns(from(['庚申', '辛酉', '甲午', '癸酉']), '辛', 'standard');
    assert.ok(!ordinaryWeakSeal.extreme?.status.startsWith('假从候选'), '普通身弱得印生扶不得误判假从');

    // 5. 严格防误伤守卫 B：时支辰中藏可用乙木余气实根（甲午 庚午 甲戌 戊辰? 辰戌冲! 改月午日申无冲: 甲午 庚午 甲申 戊辰）-> 不得误判假从
    const withUsableResidualRoot = buildNatalPatterns(from(['甲午', '庚午', '甲申', '戊辰']), '丁', 'standard');
    assert.ok(!withUsableResidualRoot.extreme?.status.startsWith('假从候选'), '地支有未冲实根时不得误判假从');

    // 6. 严格防误伤守卫 C：纯食伤无财官不得误判假从（壬子 壬子 庚子 壬子）
    const pureOutput = buildNatalPatterns(from(['壬子', '壬子', '庚子', '壬子']), '癸', 'standard');
    assert.notEqual(pureOutput.extreme?.status, '条件成立');
    assert.ok(!pureOutput.extreme?.status.startsWith('假从候选'));
  });

  test('V5 化气格深核：三合化局免误伤、争合妒合隔柱遥合、不当令与配干强根边界', () => {
    const evalTrans = (names: readonly [string, string, string, string]) => {
      const p = from(names);
      return buildTransformation(p, buildDayMasterStrength(p, p.month.hiddenStems[0].stem));
    };

    // 1. 乙庚化金兼巳酉丑三合金局：巳火融入金局不作克金破化论
    const yiGengSanhe = evalTrans(['癸巳', '癸酉', '乙丑', '庚戌'])!;
    assert.equal(yiGengSanhe.element, '金');
    assert.equal(yiGengSanhe.status, '成化');

    // 2. 丙辛化水兼申子辰三合水局：辰土融入水局不作克水破化论
    const bingXinSanhe = evalTrans(['庚辰', '辛酉', '丙子', '庚申'])!;
    assert.equal(bingXinSanhe.element, '水');
    assert.equal(bingXinSanhe.status, '成化');

    // 3. 两干争合（年己、时己并争，或月己、时己争合日甲）：合绊
    const competing = evalTrans(['戊辰', '己未', '甲午', '己巳'])!;
    assert.equal(competing.status, '合绊（合而不化）');
    assert.ok(competing.blockers.includes('配合天干重复或争合'));

    // 4. 隔柱遥合：年己合日甲，中间隔月丙
    const remote = evalTrans(['己酉', '丙午', '甲子', '丁巳'])!;
    assert.equal(remote.status, '合绊（合而不化）');
    assert.ok(remote.blockers.includes('日干与配干隔位'));

    // 5. 配干坐当令强根且化神不当令（卯月乙木当令，庚金囚令）：不得误判假化金
    const partnerStrong = evalTrans(['戊申', '乙卯', '庚申', '癸未'])!;
    assert.equal(partnerStrong.status, '合绊（合而不化）');
    assert.ok(partnerStrong.blockers.some((b) => b.includes('配干有可用强根')));

    // 6. 化神不当令且无独立可用结构根（酉月休土，无土根无土局）：不得仅凭虚浮透干误判假化
    const offSeasonRootless = evalTrans(['戊申', '己酉', '甲午', '丙子'])!;
    assert.equal(offSeasonRootless.status, '合绊（合而不化）');
  });

  test('V5 五专旺与杂格边界：三会重财破专旺、两神成象异行六冲与戊戌魁罡核查', () => {
    // 1. 三会西方金局见两透财星（甲、乙）破专旺
    const sanhuiWealthBroken = buildZhuanwangPattern(from(['甲申', '庚戌', '辛酉', '乙酉']))!;
    assert.equal(sanhuiWealthBroken.pattern, '从革格');
    assert.equal(sanhuiWealthBroken.status, '存在反证');
    assert.ok(sanhuiWealthBroken.blockers.some((b) => b.includes('财星重透')));

    // 2. 三会东方木局见两透戊己财星破曲直
    const quzhiSanhuiBroken = buildQuzhi(from(['戊寅', '己卯', '甲辰', '戊辰']))!;
    assert.equal(quzhiSanhuiBroken.status, '存在反证');

    // 3. 两神成象：水火既济见子午异行六冲激战 -> 成中有破
    const waterFireClash = detectBaziSpecialPatterns(from(['壬子', '丙午', '壬子', '丙午']))
      .find((m) => m.id === 'liang-shen-cheng-xiang')!;
    assert.equal(waterFireClash.status, '成中有破');
    assert.ok(waterFireClash.breakingFactors.some((f) => f.includes('异行地支六冲交战')));

    // 4. 两神成象：土水相激同气辰戌冲不按异行六冲误判（戊辰 壬子 戊戌 壬子）
    const earthWater = detectBaziSpecialPatterns(from(['戊辰', '壬子', '戊戌', '壬子']))
      .find((m) => m.id === 'liang-shen-cheng-xiang')!;
    assert.equal(earthWater.status, '条件成立');

    // 5. 戊戌魁罡透官杀/财星破格核查
    const wuxuClean = detectBaziSpecialPatterns(from(['戊戌', '戊午', '戊戌', '丙辰']))
      .find((m) => m.id === 'kui-gang')!;
    assert.ok(wuxuClean.breakingFactors.some((f) => f.includes('六冲')));

    const wuxuOfficerWealth = detectBaziSpecialPatterns(from(['甲寅', '癸酉', '戊戌', '丙午']))
      .find((m) => m.id === 'kui-gang')!;
    assert.equal(wuxuOfficerWealth.status, '成中有破');
    assert.ok(wuxuOfficerWealth.breakingFactors.some((f) => f.includes('戊戌魁罡透官杀')));
    assert.ok(wuxuOfficerWealth.breakingFactors.some((f) => f.includes('戊戌魁罡透财星')));
  });

  test('V5 八字流派拆瘦重导出兼容，并正式接入 storehouseProfile / clarityProfile / mingGongCalibers', async () => {
    // 校验重导出函数可用
    assert.equal(typeof evaluateZipingAlgorithm, 'function');
    assert.equal(typeof evaluateGejuAlgorithm, 'function');
    assert.equal(typeof evaluateTiaohouAlgorithm, 'function');
    assert.equal(typeof evaluateXinpaiFacts, 'function');
    assert.equal(typeof buildTraditionalTriadSynthesis, 'function');
    assert.equal(typeof buildSchoolConsensusSummary, 'function');
    assert.equal(typeof resolveGejuRule, 'function');

    // 1990-05-15 14:30 男（庚午 辛巳 庚辰 癸未）：包含辰/未四库、clarityProfile 与三口径命宫
    const res = await calculate('bazi', {
      question: '综合评估五流派格局、四库与三垣口径',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      prompt: { schools: ['ziping', 'geju', 'tiaohou', 'mangpai', 'xinpai'], detailMode: 'full' },
    });
    const chart = res.data.chart!;
    assert.ok(chart.usefulGod.clarityProfile, '应具备 clarityProfile');
    assert.ok(chart.usefulGod.storehouseProfile, '应具备 storehouseProfile');
    assert.ok(chart.extraPalaces?.mingGongCalibers, '应具备 mingGongCalibers');

    const evals = evaluateBaziSchoolAlgorithms(chart, ['ziping', 'geju', 'tiaohou', 'mangpai', 'xinpai']);
    const byId = Object.fromEntries(evals.map((e) => [e.school, e]));

    assert.match(byId.ziping.findings.join('\n'), /用神成色（真假\/清浊\/制忌）：/);
    assert.match(byId.ziping.findings.join('\n'), /四库开闭（扶抑库墓）：/);
    assert.match(byId.ziping.findings.join('\n'), /三垣三口径参验：.*古法.*过宫.*紫微同步/);

    assert.match(byId.geju.findings.join('\n'), /格神与用神清浊：/);
    assert.match(byId.geju.findings.join('\n'), /四库开闭与格局护神：/);
    assert.match(byId.geju.findings.join('\n'), /三垣命宫三口径参考：/);

    assert.match(byId.tiaohou.findings.join('\n'), /调候与用神真假清浊：/);
    assert.match(byId.mangpai.findings.join('\n'), /四库开闭深核：/);
    assert.match(byId.xinpai.findings.join('\n'), /用神真假与制忌参验：/);

    // 提示词文本中应真正渲染出上述流派深核证据
    assert.match(res.prompt.text, /用神成色（真假\/清浊\/制忌）/);
    assert.match(res.prompt.text, /四库开闭深核：/);
    assert.match(res.prompt.text, /三垣三口径参验：/);
  });
});

describe("bazi useful god", () => {
  test('格局裁定限制庚时，透干与藏干都退出喜用落位', async () => {
    const result = await calculate('bazi', {
      birth: { year: 1990, month: 3, day: 8, clock: { kind: 'exact', hour: 14, minute: 0, second: 0 }, timezone: 8 },
      gender: 'male', question: '喜用落位',
    });
    const { usefulGod } = result.data.chart!;
    assert.ok(usefulGod.conditionalUnfavorableStems?.includes('庚'));
    assert.ok(usefulGod.favorableWuxing.includes('金'));
    assert.deepEqual(usefulGod.placement.items.filter(({ stem }) => stem === '庚').map(({ status }) => status), ['忌神干透出', '忌神干藏支']);
    assert.equal(usefulGod.placement.favorableCount, 2);
  });

  function runDetermine(
    names: { year: string; month: string; day: string; hour: string },
    commanderStem: string,
    overrides?: {
      strengthStatus?: string;
      patternOverview?: ReturnType<typeof summarizePattern>;
      transformation?: ReturnType<typeof buildTransformation>;
    },
  ) {
    const pillars = buildPillarFacts(names);
    const strength = {
      ...buildDayMasterStrength(pillars, commanderStem),
      ...(overrides?.strengthStatus ? { status: overrides.strengthStatus } : {}),
    };
    const ordinaryPattern = buildOrdinaryPattern(pillars, commanderStem);
    const transformation = overrides?.transformation ?? buildTransformation(pillars, strength);
    const quzhi = buildQuzhi(pillars);
    const conger = buildCongEr(pillars, strength, commanderStem);
    const extreme = buildExtremePattern(pillars, strength, commanderStem, quzhi, conger);
    const patternOverview = overrides?.patternOverview ?? summarizePattern(ordinaryPattern, transformation, quzhi, conger, extreme);
    const patternEvidence = buildPatternEvidence(pillars, patternOverview, commanderStem, strength.status);
    const usefulBaseline = buildUsefulBaseline(pillars, strength, patternOverview, transformation);
    const climate = buildClimateCandidates(pillars, strength, patternOverview);
    const climateDecision = resolveClimate(climate.candidates, usefulBaseline);
    return determineUsefulGod({
      pillars,
      strength,
      patternOverview,
      patternEvidence,
      transformation,
      climate,
      climateDecision,
      monthCommander: { stem: commanderStem },
    });
  }

  test('普通身强、身弱与中和分别裁定扶抑用神与中和流通调候方向', () => {
    const names = { year: '甲寅', month: '丙寅', day: '甲寅', hour: '丁卯' };
    const strong = runDetermine(names, '甲', {
      strengthStatus: '身强',
      patternOverview: { pattern: '比肩格', source: '普通月令取格候选', limitation: '' },
    });
    assert.deepEqual(strong.favorableWuxing, ['火', '土', '金']);
    assert.deepEqual(strong.unfavorableWuxing, ['水', '木']);
    assert.equal(strong.incrementStatus, '已判定');
    assert.equal(strong.useful, '食伤');
    assert.equal(strong.avoid, '比劫');

    const weak = runDetermine(names, '甲', {
      strengthStatus: '身弱',
      patternOverview: { pattern: '比肩格', source: '普通月令取格候选', limitation: '' },
    });
    assert.deepEqual(weak.favorableWuxing, ['木', '水']);
    assert.deepEqual(weak.unfavorableWuxing, ['火', '土', '金']);
    assert.equal(weak.incrementStatus, '已判定');
    assert.equal(weak.primaryReason, '司令');
    assert.equal(weak.useful, '比劫');
    assert.equal(weak.avoid, '食伤');

    const neutral = runDetermine(names, '甲', {
      strengthStatus: '中和',
      patternOverview: { pattern: '比肩格', source: '普通月令取格候选', limitation: '' },
    });
    assert.ok(neutral.favorableWuxing.length > 0);
    assert.equal(neutral.incrementStatus, '部分判定');
    assert.equal(neutral.primaryReason, '中和调候');
    assert.equal(neutral.useful, '食伤');
    assert.ok(neutral.tradeoffAnalysis?.neutralGuidance?.dynamicTrigger);

    // 冬月中和命局优先取火暖局调候
    const winterNeutral = runDetermine(
      { year: '戊戌', month: '癸亥', day: '丙午', hour: '己丑' },
      '壬',
      {
        strengthStatus: '中和',
        patternOverview: { pattern: '正官格', source: '普通月令取格候选', limitation: '' },
      },
    );
    assert.ok(winterNeutral.favorableWuxing.length > 0);
    assert.equal(winterNeutral.incrementStatus, '部分判定');
    assert.match(winterNeutral.primaryReason, /中和调候|调候/);
  });

  test('特殊格局与成化化气分别按顺势规则裁定用神', () => {
    const names = { year: '甲寅', month: '丙寅', day: '甲寅', hour: '丁卯' };
    const quzhi = runDetermine(names, '甲', {
      patternOverview: { pattern: '曲直格', source: '曲直条件模型', limitation: '' },
    });
    assert.deepEqual(quzhi.favorableWuxing, ['水', '木', '火']);
    assert.deepEqual(quzhi.unfavorableWuxing, ['金']);
    assert.equal(quzhi.primaryReason, '曲直顺势泄秀');
    assert.equal(quzhi.incrementStatus, '部分判定');

    const conger = runDetermine(names, '甲', {
      patternOverview: { pattern: '从儿格', source: '从儿条件模型', limitation: '' },
    });
    assert.deepEqual(conger.favorableWuxing, ['土', '火']);
    assert.deepEqual(conger.unfavorableWuxing, ['水', '金']);
    assert.equal(conger.primaryReason, '从儿顺局');

    const transformed = runDetermine(
      { year: '甲子', month: '丙子', day: '甲子', hour: '己巳' },
      '癸',
      {
        patternOverview: { pattern: '甲己化土格', source: '五合化气条件模型', limitation: '' },
        transformation: {
          pattern: '甲己化土格',
          pair: ['甲', '己'],
          dayStem: '甲',
          partner: '己',
          partnerPosition: 'hour',
          element: '土',
          status: '成化',
          verdictReason: '化气真纯成格',
          adjacent: false,
          monthSupported: false,
          formations: [],
          visibleTransform: [],
          transformRoots: [],
          dayRoots: [],
          resourceElement: '水',
          resourceApplicable: true,
          resourceRoots: [],
          controlsFound: [],
          repetition: [],
          jealous: [],
          clashes: [],
          blockers: [],
          pending: [],
          limitation: '',
        },
      },
    );
    assert.deepEqual(transformed.favorableWuxing, ['火', '土']);
    assert.deepEqual(transformed.unfavorableWuxing, ['木']);
    assert.equal(transformed.primaryReason, '化神顺势');
  });

  test('用神落位登记四柱透藏喜忌、中性与喜忌冲突', () => {
    const pillars = buildPillarFacts({ year: '甲子', month: '丙寅', day: '庚辰', hour: '辛巳' });
    const normal = analyzeUsefulGodPlacement(pillars, ['火', '土'], ['水', '木']);
    assert.equal(normal.summary, '用神落点分析');
    assert.ok(normal.favorableCount > 0);
    assert.ok(normal.unfavorableCount > 0);
    assert.ok(normal.items.some((item) => item.pillar === 'month' && item.stem === '丙' && item.status === '喜用五行透出'));
    assert.ok(normal.items.some((item) => item.pillar === 'year' && item.stem === '甲' && item.status === '忌神五行透出'));
    assert.ok(normal.items.some((item) => item.pillar === 'day' && item.stem === '庚' && item.status === '中性'));

    const conflict = analyzeUsefulGodPlacement(pillars, ['火'], ['火']);
    assert.ok(conflict.items.some((item) => item.pillar === 'month' && item.stem === '丙' && item.status === '喜忌冲突'));
  });

  test('独立八字输出【用神裁定与落位】，追问校验并拒绝篡改 usefulGod', async () => {
    const input = {
      question: '事业与用神如何？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male' as const,
    };
    const result = await calculate('bazi', input);
    assert.ok(result.data.chart.usefulGod);
    assert.match(result.prompt.text, /【用神裁定与落位】/);
    assert.ok(result.prompt.text.includes(result.data.chart.usefulGod.primaryReason));

    const saved = JSON.parse(JSON.stringify(result));
    const next = await reprompt({ method: 'bazi', result: saved, question: '补充看财运' });
    assert.match(next.prompt.text, /【用神裁定与落位】/);

    const tamperedReason = structuredClone(saved);
    tamperedReason.data.chart.usefulGod.primaryReason = '伪造';
    await assert.rejects(() => reprompt({ method: 'bazi', result: tamperedReason, question: '继续问' }), /不一致/);

    const tamperedPlacement = structuredClone(saved);
    tamperedPlacement.data.chart.usefulGod.placement.favorableCount = 99;
    await assert.rejects(() => reprompt({ method: 'bazi', result: tamperedPlacement, question: '继续问' }), /不一致/);
  });

  const pillar = (gan: string, zhi: string, stemElement: string, branchElement: string, hidden: string[]) =>
    ({ gan, zhi, stemElement, branchElement, hiddenStems: hidden.map((stem) => ({ stem, tenGod: '' })) }) as BaziPillar;
  const pillars: Record<PillarName, BaziPillar> = {
    year: pillar('甲', '丑', '木', '土', ['己', '癸', '辛']),
    month: pillar('乙', '寅', '木', '木', ['甲', '丙', '戊']),
    day: pillar('丙', '辰', '火', '土', ['戊', '乙', '癸']),
    hour: pillar('丁', '午', '火', '火', ['丁', '己']),
  };
  const strategy = (changes: Partial<ReturnType<typeof buildUsefulStrategy>>) => ({
    favorable: [], unfavorable: [], conditionalFavorableStems: [], conditionalUnfavorableStems: [], ...changes,
  }) as ReturnType<typeof buildUsefulStrategy>;

  test('条件层按双方五行与具体天干分别核对，保留全部柱位和藏干来源', () => {
    const value = buildDirectionCoverage(strategy({ favorable: ['木', '金', '木'], unfavorable: ['木', '水'], conditionalFavorableStems: ['甲', '壬'], conditionalUnfavorableStems: ['乙'] }), pillars);
    assert.equal(value.status, '条件候选');
    assert.deepEqual(value.favorable.map((item) => item.element), ['木', '金']);
    assert.deepEqual(value.favorable[0].sources.map((item) => [item.pillar, item.layer, item.value]), [['year', '天干', '甲'], ['month', '天干', '乙'], ['month', '地支', '寅'], ['month', '藏干', '甲'], ['day', '藏干', '乙']]);
    assert.deepEqual(value.favorable[1].sources.map((item) => item.value), ['辛']);
    assert.deepEqual(value.unfavorable[0].sources, value.favorable[0].sources);
    assert.deepEqual(value.favorableStems[0].sources.map((item) => [item.pillar, item.layer, item.value]), [['year', '天干', '甲'], ['month', '藏干', '甲']]);
    assert.deepEqual(value.favorableStems[1].sources, []);
    assert.deepEqual(value.unfavorableStems[0].sources.map((item) => item.value), ['乙', '乙']);
    assert.equal(buildDirectionCoverage(strategy({}), pillars).status, '均衡无偏');
    assert.match(value.limitation, /不等同最终喜忌/);
  });

  test('双盘在提示词展示双向条件来源，追问校验结果', async () => {
    const person1 = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const person2 = { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 };
    const result = await calculate('bazi-synastry', { question: '双方如何相处', person1, person2, prompt: { detailMode: 'full' } });
    const { charts, compatibility } = result.data;
    assert.deepEqual(compatibility.directionCoverage.person1FromPerson2, buildDirectionCoverage(charts.person1.usefulStrategy, charts.person2.pillars));
    assert.deepEqual(compatibility.directionCoverage.person2FromPerson1, buildDirectionCoverage(charts.person2.usefulStrategy, charts.person1.pillars));
    assert.equal(compatibility.usefulGodCoverage.status, compatibility.finalUsefulGodCoverage.person1FromPerson2.status);
    assert.equal(compatibility.usefulGodCoverage.status, '已判定');
    assert.match(result.prompt.text, /【双方条件候选与对方盘面】/);
    assert.match(result.prompt.text, /不等同最终喜忌/);
    const saved = JSON.parse(JSON.stringify(result));
    const next = await reprompt({ method: 'bazi-synastry', result: saved, question: '继续问', prompt: { detailMode: 'full' } });
    assert.match(next.prompt.text, /【双方条件候选与对方盘面】/);
    saved.data.compatibility.directionCoverage.person1FromPerson2.status = '伪造';
    await assert.rejects(() => reprompt({ method: 'bazi-synastry', result: saved, question: '继续问' }), /不一致/);
  });

  test('本命关系保留重复柱位、直接冲的来源和日主不计透出', async () => {
    const pillars = buildPillarFacts({ year: '甲子', month: '丙午', day: '甲子', hour: '庚午' });
    const facts = buildNatalFacts(pillars);
    assert.equal(facts.relations.filter((x) => x.name === '六冲').length, 4);
    assert.ok(facts.relations.some((x) => x.name === '天干相冲' && x.positions.join() === 'year,hour'));
    const source = facts.roots[1].sources.find((x) => x.position === 'month' && x.stem === '丁')!;
    assert.deepEqual(source.clashSources.map((x) => x.position), ['year', 'day']);
    assert.deepEqual(facts.tenGodDistribution.find((x) => x.tenGod === '比肩')!.visible, ['year']);
    const chart = await calculateBaziPillars({ year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } });
    assert.deepEqual(chart.natalFacts, buildNatalFacts(chart.pillars, chart.monthCommander.stem));
    assert.match(chart.natalFacts.limitation, /须另行分析/);
  });
});

describe("bazi school depth and tradeoff", () => {
  function buildTestChart(
    names: { year: string; month: string; day: string; hour: string },
    commanderStem: string,
    overrides?: {
      strengthStatus?: string;
      patternOverview?: ReturnType<typeof summarizePattern>;
      currentJieqi?: string;
    },
  ) {
    const pillars = buildPillarFacts(names);
    const natalFacts = buildNatalFacts(pillars, commanderStem);
    const strength = {
      ...buildDayMasterStrength(pillars, commanderStem),
      ...(overrides?.strengthStatus ? { status: overrides.strengthStatus } : {}),
    };
    const ordinaryPattern = buildOrdinaryPattern(pillars, commanderStem);
    const transformation = buildTransformation(pillars, strength);
    const quzhi = buildQuzhi(pillars);
    const conger = buildCongEr(pillars, strength, commanderStem);
    const extreme = buildExtremePattern(pillars, strength, commanderStem, quzhi, conger);
    const patternOverview = overrides?.patternOverview ?? summarizePattern(ordinaryPattern, transformation, quzhi, conger, extreme);
    const patternEvidence = buildPatternEvidence(pillars, patternOverview, commanderStem, strength.status);
    const usefulBaseline = buildUsefulBaseline(pillars, strength, patternOverview, transformation);
    const climate = buildClimateCandidates(pillars, strength, patternOverview, overrides?.currentJieqi);
    const climateDecision = resolveClimate(climate.candidates, usefulBaseline);
    const usefulGod = determineUsefulGod({
      pillars,
      strength,
      patternOverview,
      patternEvidence,
      transformation,
      climate,
      climateDecision,
      monthCommander: { stem: commanderStem },
    });
    return {
      pillars,
      monthCommander: { branch: pillars.month.zhi, stem: commanderStem },
      natalFacts,
      strength,
      ordinaryPattern,
      patternOverview,
      patternEvidence,
      climate,
      usefulGod,
    };
  }

  test('盲派深度推演：识别冲开墓库得财官、制用/合用/化用与主位得用断语', () => {
    // 壬日主的辰为比劫库，戌为财库；辰戌冲开主位财库，寅卯木食伤与丙丁火财星构成食伤生财化用
    const chart = buildTestChart({ year: '丙寅', month: '戊辰', day: '壬戌', hour: '丁卯' }, '戊');
    const [mangpai] = evaluateBaziSchoolAlgorithms(chart, ['mangpai']);
    const joined = mangpai.findings.join('\n');

    assert.equal(mangpai.school, 'mangpai');
    assert.match(joined, /做功方式与墓库/);
    assert.match(joined, /开库.*财库.*开库得财官/);
    assert.match(joined, /化用.*食伤生财/);
    assert.match(joined, /盲派断语要点：做功效率「(高|中)」；主位得用判断/);
  });

  test('新派深度推演：月令落日空改以年支论旺衰、紧贴三字喜忌与虚实反断提示', () => {
    // 甲子日旬空戌、亥；月柱乙亥（月支亥落日空），年柱丙寅（寅木助身），时干庚金无根虚浮
    const chart = buildTestChart({ year: '丙寅', month: '乙亥', day: '甲子', hour: '庚午' }, '壬');
    const [xinpai] = evaluateBaziSchoolAlgorithms(chart, ['xinpai']);
    const joined = xinpai.findings.join('\n');

    assert.equal(xinpai.school, 'xinpai');
    assert.match(joined, /紧贴三字喜忌：月干乙.*日支子.*时干庚/);
    assert.match(joined, /月支亥落日空：新派以月令空亡不决定旺衰，改以年支寅/);
    assert.match(joined, /反断提示/);
    assert.match(joined, /虚干.*时干庚/);
  });

  test('调候与扶抑冲突：本地权衡与子平/调候/格局三派同步给出冲突优先级说明', () => {
    // 庚金生于午月（夏燥），日主身弱（无强根），《穷通》夏金需壬癸水润局，而身弱扶抑忌食伤水泄身
    const chart = buildTestChart(
      { year: '丙午', month: '甲午', day: '庚寅', hour: '丁亥' },
      '丁',
      { strengthStatus: '身弱', currentJieqi: '芒种' },
    );
    const tradeoff = chart.usefulGod.tradeoffAnalysis;
    assert.ok(tradeoff);
    assert.equal(tradeoff.climateVsBalance.status, '冲突');
    assert.ok(tradeoff.scenarioTags.includes('调候与扶抑冲突'));
    assert.match(tradeoff.climateVsBalance.priorityAdvice, /冬夏急候先顾调候/);

    const evals = evaluateBaziSchoolAlgorithms(chart, ['ziping', 'tiaohou', 'geju']);
    const zipingText = evals.find((e) => e.school === 'ziping')!.findings.join('\n');
    const tiaohouText = evals.find((e) => e.school === 'tiaohou')!.findings.join('\n');
    const gejuText = evals.find((e) => e.school === 'geju')!.findings.join('\n');

    assert.match(zipingText, /扶抑·调候·格局三线权衡.*张力/);
    assert.match(tiaohouText, /调候与扶抑权衡.*\[冲突\]/);
    assert.match(gejuText, /格局与扶抑调候权衡/);
  });

  test('中和命局：给出明确一级主选方向（调候/流通），同时输出中和动态取用指南', () => {
    const chart = buildTestChart(
      { year: '甲寅', month: '丙寅', day: '甲寅', hour: '丁卯' },
      '甲',
      {
        strengthStatus: '中和',
        patternOverview: { pattern: '比肩格', source: '普通月令取格候选', limitation: '' },
      },
    );
    assert.ok(chart.usefulGod.favorableWuxing.length > 0);
    assert.equal(chart.usefulGod.incrementStatus, '部分判定');
    assert.notEqual(chart.usefulGod.useful, '待判');
    assert.ok(chart.usefulGod.tradeoffAnalysis?.neutralGuidance);
    assert.ok(chart.usefulGod.tradeoffAnalysis.scenarioTags.includes('中和动态取用'));
    assert.match(formatUsefulGod(chart.usefulGod), /中和动态取用：/);
  });

  test('真假从格边缘：区分假从杂气与扶抑近从边界，提示岁运切换风险', () => {
    // 假曲直格（带丙丁火等泄秀与异党杂气）
    const fakeFollow = buildTestChart(
      { year: '甲寅', month: '戊寅', day: '甲寅', hour: '丁卯' },
      '甲',
      {
        patternOverview: { pattern: '曲直格', source: '曲直条件模型', limitation: '' },
      },
    );
    assert.equal(fakeFollow.usefulGod.tradeoffAnalysis?.followEdgeAssessment?.kind, '假从/从格边缘');
    assert.ok(fakeFollow.usefulGod.tradeoffAnalysis?.scenarioTags.includes('真假从格边缘'));
    assert.match(formatUsefulGod(fakeFollow.usefulGod), /从格边界提示：/);

    // 普通身弱无根且印比极微：扶抑近从边界
    const nearFollow = buildTestChart(
      { year: '戊戌', month: '丙辰', day: '甲午', hour: '庚午' },
      '戊',
      { strengthStatus: '身弱' },
    );
    assert.equal(nearFollow.usefulGod.tradeoffAnalysis?.followEdgeAssessment?.kind, '扶抑近从边界');
  });

  test('病药通关路径：区分身强/身弱给出财印相战与官杀混杂的差异化化解方案', () => {
    // 甲日主，月干己（正财）与时干壬（偏印）显性明透财印相战，年干庚（七杀）与月支酉（正官）官杀混杂
    const weakChart = buildTestChart(
      { year: '庚申', month: '己酉', day: '甲午', hour: '壬申' },
      '辛',
      { strengthStatus: '身弱' },
    );
    const weakPaths = weakChart.usefulGod.tradeoffAnalysis?.mediationPaths ?? [];
    const weakWealthResource = weakPaths.find((p) => p.conflictType === '财印相战');
    const weakOfficerMix = weakPaths.find((p) => p.conflictType === '官杀混杂');
    assert.ok(weakWealthResource);
    assert.equal(weakWealthResource.severity, '显性明透');
    assert.match(weakWealthResource.primaryRemedy, /比劫.*制财护印/);
    assert.ok(weakOfficerMix);
    assert.match(weakOfficerMix.primaryRemedy, /印星.*化杀生身/);

    // 同样结构但在身强条件下：财印相战优先官杀通关，官杀混杂优先食伤制杀留官
    const strongChart = buildTestChart(
      { year: '庚申', month: '己酉', day: '甲午', hour: '壬申' },
      '辛',
      { strengthStatus: '身强' },
    );
    const strongPaths = strongChart.usefulGod.tradeoffAnalysis?.mediationPaths ?? [];
    const strongWealthResource = strongPaths.find((p) => p.conflictType === '财印相战');
    const strongOfficerMix = strongPaths.find((p) => p.conflictType === '官杀混杂');
    assert.ok(strongWealthResource);
    assert.match(strongWealthResource.primaryRemedy, /官杀.*通关/);
    assert.ok(strongOfficerMix);
    assert.match(strongOfficerMix.primaryRemedy, /食伤.*制杀留官/);
    assert.match(formatUsefulGod(strongChart.usefulGod), /病药通关路径：/);
  });

  test('端到端八字五流派排盘与追问校验通过且包含新增深度推演内容', async () => {
    const result = await calculate('bazi', {
      question: '综合看事业与财运做功',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      prompt: { schools: ['ziping', 'mangpai', 'xinpai', 'tiaohou', 'geju'] },
    });
    const text = result.prompt.text;
    assert.match(text, /权衡要点：/);
    assert.match(text, /做功方式与墓库：/);
    assert.match(text, /盲派断语要点：/);
    assert.match(text, /紧贴三字喜忌：/);
    assert.match(text, /扶抑·调候·格局三线权衡：/);
    assert.match(text, /调候与扶抑权衡：/);
    assert.match(text, /格局与扶抑调候权衡：/);

    const saved = JSON.parse(JSON.stringify(result));
    const followed = await reprompt({
      method: 'bazi',
      result: saved,
      question: '请重点展开盲派和新派断语',
      prompt: { schools: ['mangpai', 'xinpai'] },
    });
    assert.match(followed.prompt.text, /盲派断语要点：/);
    assert.match(followed.prompt.text, /紧贴三字喜忌：/);
  });

  test('yearBoundary 口径：lichun、lunar-new-year 与 dongzhi 分别按立春、正月初一和冬至换年', async () => {
    // 2025-01-30：正月初一（2025-01-29）之后，立春（2025-02-03 22:10）之前
    const afterLnyBeforeLichun = { year: 2025, month: 1, day: 30, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 }, timezone: 8 };
    const lichun = await calculateBaziPillars(afterLnyBeforeLichun);
    const lny = await calculateBaziPillars(afterLnyBeforeLichun, undefined, { yearBoundary: 'lunar-new-year' });
    assert.equal(lichun.pillars.year.ganZhi, '甲辰');
    assert.equal(lny.pillars.year.ganZhi, '乙巳');

    // 2025-01-28：除夕，正月初一之前
    const beforeLny = { year: 2025, month: 1, day: 28, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 }, timezone: 8 };
    assert.equal((await calculateBaziPillars(beforeLny, undefined, { yearBoundary: 'lunar-new-year' })).pillars.year.ganZhi, '甲辰');

    // 2024-12-20（冬至前） vs 2024-12-22（冬至后、立春前）
    const beforeDongzhi = { year: 2024, month: 12, day: 20, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 }, timezone: 8 };
    const afterDongzhi = { year: 2024, month: 12, day: 22, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 }, timezone: 8 };
    assert.equal((await calculateBaziPillars(beforeDongzhi, undefined, { yearBoundary: 'dongzhi' })).pillars.year.ganZhi, '甲辰');
    assert.equal((await calculateBaziPillars(afterDongzhi, undefined, { yearBoundary: 'dongzhi' })).pillars.year.ganZhi, '乙巳');
  });

  test('ziHourMode 与 nightZiStemMode 口径：23:00 换次日 vs split-zi 晚子时保留当日日柱并支持次日/当日日干五鼠遁', async () => {
    const lateZi = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 23, minute: 30, second: 0 }, timezone: 8 };
    const defaultMode = await calculateBaziPillars(lateZi);
    const splitZiNextDay = await calculateBaziPillars(lateZi, undefined, { ziHourMode: 'split-zi' });
    const splitZiNextDayExplicit = await calculateBaziPillars(lateZi, undefined, { ziHourMode: 'split-zi', nightZiStemMode: 'next-day' });
    const splitZiCurrentDay = await calculateBaziPillars(lateZi, undefined, { ziHourMode: 'split-zi', nightZiStemMode: 'current-day' });
    assert.equal(defaultMode.pillars.day.ganZhi, '辛巳');
    assert.equal(defaultMode.pillars.hour.ganZhi, '戊子');
    assert.equal(splitZiNextDay.pillars.day.ganZhi, '庚辰');
    assert.equal(splitZiNextDay.pillars.hour.ganZhi, '戊子');
    assert.equal(splitZiNextDayExplicit.pillars.day.ganZhi, '庚辰');
    assert.equal(splitZiNextDayExplicit.pillars.hour.ganZhi, '戊子');
    assert.equal(splitZiCurrentDay.pillars.day.ganZhi, '庚辰');
    assert.equal(splitZiCurrentDay.pillars.hour.ganZhi, '丙子');
  });

  test('solarTermMode 口径：exact-instant 按交节瞬时，civil-day 按交节当日整日换月', async () => {
    // 2025-02-03 22:10 交立春；10:00 处于交节前但同一公历日
    const lichunDayMorning = { year: 2025, month: 2, day: 3, clock: { kind: 'exact' as const, hour: 10, minute: 0, second: 0 }, timezone: 8 };
    const exactInstant = await calculateBaziPillars(lichunDayMorning);
    const civilDay = await calculateBaziPillars(lichunDayMorning, undefined, { solarTermMode: 'civil-day' });
    assert.equal(exactInstant.pillars.year.ganZhi, '甲辰');
    assert.equal(exactInstant.pillars.month.ganZhi, '丁丑');
    assert.equal(civilDay.pillars.year.ganZhi, '乙巳');
    assert.equal(civilDay.pillars.month.ganZhi, '戊寅');
  });

  test('patternMode 口径：standard、main-qi-first 与 special-first 正确切换格局排序', async () => {
    const quzhiBirth = { year: 1983, month: 3, day: 28, clock: { kind: 'exact' as const, hour: 14, minute: 0, second: 0 }, timezone: 8 };
    const standard = await calculateBaziPillars(quzhiBirth, undefined, { patternMode: 'standard' });
    const mainQiFirst = await calculateBaziPillars(quzhiBirth, undefined, { patternMode: 'main-qi-first' });
    const specialFirst = await calculateBaziPillars(quzhiBirth, undefined, { patternMode: 'special-first' });
    assert.equal(standard.patternOverview.pattern, '曲直格');
    assert.equal(mainQiFirst.patternOverview.pattern, mainQiFirst.ordinaryPattern.monthPrincipal.pattern);
    assert.equal(mainQiFirst.patternOverview.source, '普通月令取格候选');
    assert.equal((mainQiFirst.patternOverview as { mode?: string }).mode, 'main-qi-first');
    assert.equal(specialFirst.patternOverview.pattern, '曲直格');
    assert.equal((specialFirst.patternOverview as { mode?: string }).mode, 'special-first');
  });

  test('extraPalaces 与 mingGongMethod：默认计算命宫身宫胎元胎息，支持关闭及太阳过宫校正', async () => {
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const withPalaces = await calculateBaziPillars(birth);
    assert.equal(withPalaces.extraPalaces?.mingGong.ganZhi, '辛巳');
    assert.equal(withPalaces.extraPalaces?.shenGong.ganZhi, '己丑');
    assert.equal(withPalaces.extraPalaces?.taiYuan.ganZhi, '壬申');
    assert.equal(withPalaces.extraPalaces?.taiXi.ganZhi, '乙酉');

    const withoutPalaces = await calculateBaziPillars(birth, undefined, { includeExtraPalaces: false });
    assert.equal(withoutPalaces.extraPalaces, undefined);

    // 立春后、雨水前（太阳未过双鱼宫，traditional 与 solar-position 命宫地支差一位）
    const beforeYushui = { year: 2025, month: 2, day: 10, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 }, timezone: 8 };
    const trad = await calculateBaziPillars(beforeYushui, undefined, { mingGongMethod: 'traditional' });
    const solarPos = await calculateBaziPillars(beforeYushui, undefined, { mingGongMethod: 'solar-position' });
    assert.notEqual(trad.extraPalaces?.mingGong.zhi, solarPos.extraPalaces?.mingGong.zhi);

    // 雨水后、惊蛰前（太阳已过宫，两种口径一致）
    const afterYushui = { year: 2025, month: 2, day: 25, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 }, timezone: 8 };
    const tradAfter = await calculateBaziPillars(afterYushui, undefined, { mingGongMethod: 'traditional' });
    const solarAfter = await calculateBaziPillars(afterYushui, undefined, { mingGongMethod: 'solar-position' });
    assert.equal(tradAfter.extraPalaces?.mingGong.ganZhi, solarAfter.extraPalaces?.mingGong.ganZhi);
  });

  test('独立八字 API 渲染辅助宫位与排盘口径，追问保留 rules 并拒绝篡改', async () => {
    const input = {
      question: '事业如何？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 23, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male' as const,
      rules: {
        yearBoundary: 'lichun' as const,
        ziHourMode: 'split-zi' as const,
        nightZiStemMode: 'current-day' as const,
        solarTermMode: 'exact-instant' as const,
        patternMode: 'standard' as const,
        includeExtraPalaces: true,
        mingGongMethod: 'traditional' as const,
        kongWangMode: 'day-and-year' as const,
        fortuneRule: 'round-day' as const,
      },
    };
    const result = JSON.parse(JSON.stringify(await calculate('bazi', input)));
    assert.equal(result.data.chart.pillars.day.ganZhi, '庚辰');
    assert.equal(result.data.chart.pillars.hour.ganZhi, '丙子');
    assert.ok(result.data.chart.extraPalaces);
    assert.doesNotMatch(result.prompt.text, /【辅助宫位（命宫\/身宫\/胎元\/胎息）】/);
    assert.match(result.prompt.text, /排盘口径：.*子时=早晚子分日，晚子时干=当日干.*旬空=年日互换，起运=三天折一年（取整）/);
    assert.match(result.prompt.text, /日柱旬空 .*；年柱旬空 /);
    assert.equal(result.data.fortune.startAge.hours, 0);
    assert.equal(result.data.fortune.startAge.minutes, 0);

    const next = await reprompt({ method: 'bazi', result, question: '命宫怎么看？', prompt: { detailMode: 'full' } });
    assert.match(next.prompt.text, /【辅助宫位（命宫\/身宫\/胎元\/胎息）】/);
    assert.match(next.prompt.text, /子时=早晚子分日，晚子时干=当日干.*旬空=年日互换，起运=三天折一年（取整）/);
    assert.match(next.prompt.text, /日柱旬空 .*；年柱旬空 /);

    const tamperedPalace = structuredClone(result);
    tamperedPalace.data.chart.extraPalaces.mingGong.ganZhi = '甲子';
    await assert.rejects(() => reprompt({ method: 'bazi', result: tamperedPalace, question: '继续问' }), /不一致/);

    const tamperedRule = structuredClone(result);
    tamperedRule.data.input.rules.ziHourMode = '23:00';
    await assert.rejects(() => reprompt({ method: 'bazi', result: tamperedRule, question: '继续问' }), /不一致/);

    const tamperedFortuneRule = structuredClone(result);
    tamperedFortuneRule.data.input.rules.fortuneRule = 'exact-3days';
    await assert.rejects(() => reprompt({ method: 'bazi', result: tamperedFortuneRule, question: '继续问' }), /不一致/);
  });

  test('kongWangMode 口径：day 仅按日柱查旬空，day-and-year 兼示年柱旬空', async () => {
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const dayOnly = await calculate('bazi', { question: '旬空怎么看？', birth, gender: 'male' });
    const dayAndYear = await calculate('bazi', { question: '旬空怎么看？', birth, gender: 'male', rules: { kongWangMode: 'day-and-year' } });
    assert.doesNotMatch(dayOnly.prompt.text, /旬空查法（年日互换）/);
    assert.match(dayAndYear.prompt.text, /旬空查法（年日互换）：日柱旬空 申、酉；年柱旬空 戌、亥。/);
  });

  test('fortuneRule 口径：exact-3days 精确到分秒 vs round-day 按整日取整折算', async () => {
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const chart = await calculateBaziPillars(birth, 'male');
    const exact = calculateBaziFortune(chart, 'male');
    const exactExplicit = calculateBaziFortune(chart, 'male', { fortuneRule: 'exact-3days' });
    const roundDay = calculateBaziFortune(chart, 'male', { fortuneRule: 'round-day' });

    assert.deepEqual(exact, exactExplicit);
    assert.ok(exact.startAge.hours > 0 || exact.startAge.minutes > 0);

    // 1990-05-15 14:30:00 至 1990-06-06 06:46:18 约 21.68 天 -> 四舍五入 22 天 -> 7 年 4 月 0 日 0 时 0 分
    assert.deepEqual(roundDay.startAge, { years: 7, months: 4, days: 0, hours: 0, minutes: 0 });
    assert.equal(roundDay.firstTimestamp, Date.UTC(1997, 8, 15, 14 - 8, 30, 0));
    assert.equal(roundDay.cycles[0].startTimestamp, roundDay.firstTimestamp);
    assert.match(roundDay.rule, /四舍五入取整日/);
  });

  test('solarTermMode civil-day 与 yearBoundary 配合大运计算：按实际排盘年月柱推算顺逆与十二步大运', async () => {
    // 2025-02-03 10:00 处于立春交节瞬时前：civil-day 下按乙巳年、戊寅月排盘并推算大运
    const lichunDayMorning = { year: 2025, month: 2, day: 3, clock: { kind: 'exact' as const, hour: 10, minute: 0, second: 0 }, timezone: 8 };
    const result = await calculate('bazi', {
      question: '大运如何？',
      birth: lichunDayMorning,
      gender: 'male',
      rules: { solarTermMode: 'civil-day' },
    });
    assert.equal(result.data.chart!.pillars.year.ganZhi, '乙巳');
    assert.equal(result.data.chart!.pillars.month.ganZhi, '戊寅');
    // 乙年男命（阴男）逆行，戊寅月逆推第一步大运为丁丑
    assert.equal(result.data.fortune!.direction, 'backward');
    assert.equal(result.data.fortune!.cycles[0].ganZhi, '丁丑');
  });

  test('yangRenMode 与 commanderMode 口径：支持子平阳干羊刃、五阴干冠带刃及渊海子平月令分日表', async () => {
    // 1990-05-15 14:30 日柱为庚辰（阳干），测试阴干日主：1990-05-16 14:30 日柱为辛巳（阴干）
    const yinDayBirth = { year: 1990, month: 5, day: 16, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const allStems = await calculateBaziPillars(yinDayBirth, 'female', { yangRenMode: 'all-stems' });
    const yangOnly = await calculateBaziPillars(yinDayBirth, 'female', { yangRenMode: 'yang-only' });
    const guandai = await calculateBaziPillars(yinDayBirth, 'female', { yangRenMode: 'all-stems-guandai' });
    assert.equal(allStems.pillars.day.gan, '辛');
    // 辛日时柱乙未，带申为逆帝旺刃，带戌为顺冠带刃；测试辛日遇申/戌
    const xinWithShenAndXu = { year: 1994, month: 8, day: 15, clock: { kind: 'exact' as const, hour: 16, minute: 0, second: 0 }, timezone: 8 };
    const cAll = await calculateBaziPillars(xinWithShenAndXu, 'male', { yangRenMode: 'all-stems' });
    const cYangOnly = await calculateBaziPillars(xinWithShenAndXu, 'male', { yangRenMode: 'yang-only' });
    const cGuandai = await calculateBaziPillars(xinWithShenAndXu, 'male', { yangRenMode: 'all-stems-guandai' });
    if (['乙', '丁', '己', '辛', '癸'].includes(cAll.pillars.day.gan)) {
      assert.equal(cYangOnly.shensha.entries.some((e) => e.name === '羊刃'), false);
    }
    assert.match(yangOnly.shensha.rule, /羊刃仅取五阳干/);
    assert.match(guandai.shensha.rule, /羊刃阳干取帝旺、阴干顺取冠带位/);
    assert.ok(cGuandai.shensha.rule.includes('冠带'));

    // 巳月立夏后第 6 天：standard 为庚金（戊5庚9丙16），yuanhai 为戊土（戊7庚5丙18）
    const lixiaDay6 = { year: 2024, month: 5, day: 11, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 }, timezone: 8 };
    const stdCmd = await calculateBaziPillars(lixiaDay6, 'male', { commanderMode: 'standard' });
    const yhCmd = await calculateBaziPillars(lixiaDay6, 'male', { commanderMode: 'yuanhai' });
    assert.equal(stdCmd.monthCommander.stem, '庚');
    assert.equal(yhCmd.monthCommander.stem, '戊');
  });

  test('civil-day 交节当日交节前出生：顺排取下月节气起运约10年、逆排钳位为0岁起运；yearBoundary=dongzhi 同步小运虚岁', async () => {
    // 2024-02-04 10:00（立春 16:27 前）：civil-day 排为甲辰年丙寅月
    const lichunMorning = { year: 2024, month: 2, day: 4, clock: { kind: 'exact' as const, hour: 10, minute: 0, second: 0 }, timezone: 8 };
    const maleRes = await calculate('bazi', {
      question: '大运起运',
      birth: lichunMorning,
      gender: 'male',
      rules: { solarTermMode: 'civil-day' },
    });
    // 甲年男命顺排，已入丙寅月应顺数至惊蛰（约 30 天 -> 9岁多/10年左右），绝不能倒数立春成 0 岁
    assert.equal(maleRes.data.fortune!.direction, 'forward');
    assert.equal(maleRes.data.fortune!.term.name, '惊蛰');
    assert.ok(maleRes.data.fortune!.startAge.years >= 9);

    const femaleRes = await calculate('bazi', {
      question: '女命逆排',
      birth: lichunMorning,
      gender: 'female',
      rules: { solarTermMode: 'civil-day' },
    });
    // 甲年女命逆排，已入丙寅月逆数立春，未过立春瞬时故钳位为 0 年起运，绝不能倒数小寒成 9 年
    assert.equal(femaleRes.data.fortune!.direction, 'backward');
    assert.equal(femaleRes.data.fortune!.term.name, '立春');
    assert.deepEqual(femaleRes.data.fortune!.startAge, { years: 0, months: 0, days: 0, hours: 0, minutes: 0 });

    // yearBoundary: dongzhi 下，1990-12-25 出生即按辛未(1991)年算，1991-06-15 参考时刻虚岁应为 1 岁而非 2 岁
    const dzBirth = { year: 1990, month: 12, day: 25, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 }, timezone: 8 };
    const dzRes = await calculate('bazi', {
      question: '冬至换年小运',
      birth: dzBirth,
      gender: 'male',
      referenceTime: '1991-06-15T04:00:00Z',
      rules: { yearBoundary: 'dongzhi' },
    });
    assert.equal(dzRes.data.chart!.pillars.year.ganZhi, '辛未');
    assert.equal(dzRes.data.located!.smallFortune.nominalAge, 1);
    assert.equal(dzRes.data.located!.flowYear, 1991);
  });


  const pattern = { pattern: '正官格', source: '普通月令取格候选', limitation: '' };

  test('真实规则候选保留来源，修改返回值不污染规则', () => {
    const pillars = buildPillarFacts({ year: '壬子', month: '戊子', day: '甲子', hour: '壬申' });
    const strength = buildDayMasterStrength(pillars, '癸');
    const build = () => buildClimateCandidates(pillars, strength, pattern, '冬至');
    const first = build();
    const item = first.candidates.find((candidate) => candidate.id === 'jia-zi-ren-repeated-no-fire');
    assert.equal(item?.status, '满足'); assert.equal(item?.mode, 'conditional');
    assert.match(first.limitation, /不可直接作为最终用神/);
    assert.ok(item?.source && item.effects);
    const original = structuredClone(build());
    item!.source!.title = '伪造'; item!.effects![0].stem = '伪造';
    assert.deepEqual(build(), original);
    const special = buildClimateCandidates(pillars, strength, { ...pattern, source: '曲直条件模型' }, '冬至');
    assert.equal(special.applicability, '特殊格暂不套用普通调候'); assert.deepEqual(special.candidates, []);
  });

  test('全部日干和月份的预筛选与逐条评估一致，缺失节气仍保留待核候选', () => {
    const positions = ['year', 'month', 'day', 'hour'] as const;
    const stems = [...'甲乙丙丁戊己庚辛壬癸'], branches = [...'子丑寅卯辰巳午未申酉戌亥'];
    for (const [stemIndex, stem] of stems.entries()) for (const [branchIndex, branch] of branches.entries()) {
      const pillars = buildPillarFacts({ year: '壬子', month: `${branchIndex % 2 ? '乙' : '甲'}${branch}`,
        day: `${stem}${stemIndex % 2 ? '丑' : '子'}`, hour: '壬申' });
      const strength = buildDayMasterStrength(pillars, '癸');
      const visibleStemSources = positions.map((pillar) => ({ pillar, stem: pillars[pillar].gan }));
      const hiddenStemSources = positions.map((pillar) => ({ pillar, branch: pillars[pillar].zhi, stems: pillars[pillar].hiddenStems.map((item) => item.stem) }));
      const wuxingCounts = Object.fromEntries(['木', '火', '土', '金', '水'].map((element) => [element,
        positions.reduce((sum, position) => sum + Number(pillars[position].stemElement === element) + Number(pillars[position].branchElement === element), 0)]));
      for (const currentJieqi of [undefined, '冬至']) {
        const context = { strengthStatus: strength.status, yearStem: pillars.year.gan, monthBranch: pillars.month.zhi, hourBranch: pillars.hour.zhi,
          dayMaster: pillars.day.stemElement, dayStem: pillars.day.gan, currentJieqi,
          visibleStems: visibleStemSources.map((item) => item.stem), visibleStemSources,
          hiddenStems: hiddenStemSources.flatMap((item) => item.stems), hiddenStemSources,
          formationWuxings: [...new Set(strength.formations.filter((item) => item.established).map((item) => item.element))], wuxingCounts };
        const expected = rules.map((rule) => ({ rule, assessment: assessClimateRule(rule, context) }))
          .filter(({ assessment }) => assessment.status !== '不满足')
          .sort((a, b) => (b.rule.priority || 0) - (a.rule.priority || 0))
          .map(({ rule, assessment }) => ({ id: rule.id, status: assessment.status, missingInputs: assessment.missingInputs }));
        const actual = buildClimateCandidates(pillars, strength, pattern, currentJieqi).candidates
          .map(({ id, status, missingInputs }) => ({ id, status, missingInputs }));
        assert.deepEqual(actual, expected, `${stem}/${branch}/${currentJieqi ?? '未提供节气'}`);
      }
    }
  });

  test('缺失输入不等于空集合，未知条件不静默通过', () => {
    assert.equal(assessClimateRule({ id: 'example', forbiddenVisibleStems: ['丙'] }, {}).status, '资料不足');
    assert.equal(assessClimateRule({ id: 'example', forbiddenVisibleStems: ['丙'] }, { visibleStems: [] }).status, '满足');
    assert.throws(() => assessClimateRule({ id: 'example', unsupportedCondition: true }, {}), /未知调候规则条件/);
  });


  test('同权限不同作用冲突时不采用，互不冲突的主干并列', () => {
    const sample = buildPillarFacts({ year: '壬子', month: '戊子', day: '甲子', hour: '壬申' });
    const baseline = buildUsefulBaseline(sample, buildDayMasterStrength(sample, '癸'), pattern, null);
    const original = buildClimateCandidates(sample, buildDayMasterStrength(sample, '癸'), pattern, '冬至').candidates.find((item) => item.id === 'jia-zi-ren-repeated-no-fire')!;
    const conflict = structuredClone(original); conflict.id = 'conflict'; conflict.effects![0].role = '冲突';
    const outcome = resolveClimate([original, conflict], baseline);
    assert.deepEqual(outcome.conflicts, [original.id, 'conflict']); assert.deepEqual(outcome.applied, []);
    const other = structuredClone(original); other.id = 'other'; other.effects![0].stem = '丁';
    const both = resolveClimate([original, other], baseline);
    assert.deepEqual(both.applied, [original.id, 'other']); assert.deepEqual(both.conditionalFavorableStems, ['丙', '丁']);
  });
});

describe("bazi shensha", () => {
  test('本命神煞记录起例及命中柱，年支和日支可共同作为依据', () => {
    const pillars = buildPillarFacts({ year: '甲子', month: '丙寅', day: '丙申', hour: '己亥' });
    const result = calculateBaziShensha(pillars);
    assert.deepEqual(result.entries.find((entry) => entry.position === 'month' && entry.name === '驿马'), {
      name: '驿马', position: 'month', branch: '寅', targetKind: '支', target: '寅', basis: [
        { pillar: 'year', kind: '支', value: '子', target: '寅' },
        { pillar: 'day', kind: '支', value: '申', target: '寅' },
      ],
    });
    assert.deepEqual(result.entries.find((entry) => entry.position === 'hour' && entry.name === '天乙贵人')?.basis,
      [{ pillar: 'day', kind: '干', value: '丙', target: '亥' }]);
    assert.match(result.limitation, /仅列69项/);
  });

  test('天德查天干或地支时保留实际命中位置，福星贵人不混入年支福星', () => {
    const stems = buildPillarFacts({ year: '乙亥', month: '己亥', day: '乙丑', hour: '庚申' });
    const entries = calculateBaziShensha(stems).entries;
    assert.deepEqual(entries.find((item) => item.name === '天德贵人' && item.position === 'year'), {
      name: '天德贵人', position: 'year', branch: '亥', targetKind: '干', target: '乙',
      basis: [{ pillar: 'month', kind: '支', value: '亥', target: '乙' }],
    });
    assert.equal(entries.some((item) => item.name === '福星贵人' && item.position === 'hour'), false);
    const branches = calculateBaziShensha(buildPillarFacts({ year: '甲子', month: '丁卯', day: '丙申', hour: '己亥' })).entries;
    const branch = branches.find((item) => item.name === '天德贵人' && item.position === 'day');
    assert.equal(branch?.targetKind, '支'); assert.equal(branch?.target, '申');
  });

  test('整局神煞按真实四柱顺序记录；未提供性别不猜测元辰', () => {
    const ordered = buildPillarFacts({ year: '甲子', month: '戊寅', day: '庚辰', hour: '己亥' });
    const noGender = calculateBaziShensha(ordered);
    assert.equal(noGender.included.length, 69);
    assert.deepEqual(noGender.unavailable, [
      { name: '元辰', reason: '该查法需要性别，未提供时不推测。' },
      { name: '铁扫帚', reason: '该查法需要性别，未提供时不推测。' },
    ]);
    assert.deepEqual(noGender.global.find((item) => item.name === '三奇贵人')?.basis.map((item) => item.pillar), ['year', 'month', 'day']);
    const genderPillars = buildPillarFacts({ year: '甲子', month: '己巳', day: '庚午', hour: '癸未' });
    const male = calculateBaziShensha(genderPillars, 'male');
    const female = calculateBaziShensha(genderPillars, 'female');
    assert.equal(male.included.length, 71); assert.deepEqual(male.unavailable, []);
    // 阳男（甲子）冲前一辰为未；阳女冲后一辰为巳
    assert.equal(male.entries.find((item) => item.name === '元辰')?.target, '未');
    assert.equal(female.entries.find((item) => item.name === '元辰')?.target, '巳');
    const yinYearPillars = buildPillarFacts({ year: '乙丑', month: '戊寅', day: '丙午', hour: '庚申' });
    const yinMale = calculateBaziShensha(yinYearPillars, 'male');
    const yinFemale = calculateBaziShensha(yinYearPillars, 'female');
    // 阴男（乙丑）冲后一辰为午，阴女冲前一辰为申
    assert.equal(yinMale.entries.find((item) => item.name === '元辰')?.target, '午');
    assert.equal(yinFemale.entries.find((item) => item.name === '元辰')?.target, '申');
    // 四组三合局亡神、劫煞逐一核对：申子辰(亡亥劫巳)、亥卯未(亡寅劫申)、寅午戌(亡巳劫亥)、巳酉丑(亡申劫寅)
    const trineCases = [
      { year: '甲子', month: '乙亥', day: '丙寅', hour: '癸巳', wangshen: '亥', jiesha: '巳' },
      { year: '乙卯', month: '戊寅', day: '丙子', hour: '丙申', wangshen: '寅', jiesha: '申' },
      { year: '丙午', month: '癸巳', day: '甲子', hour: '乙亥', wangshen: '巳', jiesha: '亥' },
      { year: '癸酉', month: '甲寅', day: '丙子', hour: '丙申', wangshen: '申', jiesha: '寅' },
    ] as const;
    for (const item of trineCases) {
      const res = calculateBaziShensha(buildPillarFacts({ year: item.year, month: item.month, day: item.day, hour: item.hour }));
      const wang = res.entries.find((e) => e.name === '亡神' && e.basis.some((b) => b.pillar === 'year'));
      const jie = res.entries.find((e) => e.name === '劫煞' && e.basis.some((b) => b.pillar === 'year'));
      assert.equal(wang?.target, item.wangshen, `${item.year} 亡神应为 ${item.wangshen}`);
      assert.equal(jie?.target, item.jiesha, `${item.year} 劫煞应为 ${item.jiesha}`);
    }
    const gonglu = calculateBaziShensha(buildPillarFacts({ year: '甲戌', month: '丙寅', day: '癸亥', hour: '癸丑' }));
    assert.deepEqual(gonglu.global.find((item) => item.name === '拱禄')?.basis.map((item) => item.value), ['癸亥', '癸丑']);
  });

  test('精确和未知时辰可查看神煞并追问，HTTP 与 MCP 返回相同数据', async () => {
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const input = { birth, gender: 'female', question: '事业如何？' };
    const result = await calculate('bazi', input);
    assert.match(result.prompt.text, /【本命神煞】/);
    assert.equal(result.data.chart!.shensha.included.length, 71);
    const follow = await reprompt({ method: 'bazi', result, question: '继续问' });
    assert.match(follow.prompt.text, /【本命神煞】/);
    const altered = structuredClone(result); altered.data.chart!.shensha.entries.pop();
    await assert.rejects(() => reprompt({ method: 'bazi', result: altered, question: '继续问' }), /不一致/);
    const uncertain = await calculate('bazi', { ...input, birth: { ...birth, clock: { kind: 'unknown' } } });
    assert.ok(uncertain.data.unknown!.segments.every((segment) => segment.shensha.included.length === 71));
    assert.match(uncertain.prompt.text, /煞列差异项/);
    const withoutGender = await calculate('bazi', { birth, question: '问题' });
    assert.deepEqual(withoutGender.data.chart!.shensha.unavailable.map((item) => item.name), ['元辰', '铁扫帚']);
    assert.match(withoutGender.prompt.text, /元辰、铁扫帚因未提供性别未计算/);
    const first = uncertain.data.unknown!.segments[0];
    assert.deepEqual(first.shensha, calculateBaziShensha(first.pillars, 'female'));
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'bazi' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const http = await send('/api/calculate', { method: 'bazi', input });
    assert.equal(http.status, 200);
    const httpValue: any = await http.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'bazi', arguments: input } });
    const mcpValue: any = await mcp.json();
    assert.deepEqual(httpValue.data.chart.shensha, mcpValue.result.structuredContent.data.chart.shensha);
  });

  test('kongWangMode 与 yangRenMode 口径在本命神煞与岁运神煞中完全同步', async () => {
    // 1990-05-15 14:30: 庚午 辛巳 庚辰 癸未；庚午年空戌亥，庚辰日空申酉
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const ref = '2026-06-15T04:00:00Z';
    const dayOnly = await calculate('bazi', { birth, gender: 'female', referenceTime: ref, question: '测试' });
    assert.match(dayOnly.data.chart!.shensha.rule, /空亡仅采用日柱旬空/);
    assert.ok(dayOnly.data.chart!.shensha.entries.filter((e) => e.name === '空亡').every((e) => e.basis.every((b) => b.pillar === 'day')));

    const dayAndYear = await calculate('bazi', { birth, gender: 'female', referenceTime: ref, rules: { kongWangMode: 'day-and-year' }, question: '测试' });
    assert.match(dayAndYear.data.chart!.shensha.rule, /空亡同时采用年柱与日柱旬空/);

    // 阴干日主（1990-05-16 14:30 辛巳日）测试 yang-only 同步至岁运神煞
    const yinBirth = { year: 1990, month: 5, day: 16, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const yangOnly = await calculate('bazi', { birth: yinBirth, gender: 'female', referenceTime: ref, rules: { yangRenMode: 'yang-only' }, question: '测试' });
    assert.equal(yangOnly.data.chart!.shensha.entries.some((e) => e.name === '羊刃'), false);
    const fortuneHasYangRen = yangOnly.data.located!.shensha.layers.some((layer) => layer.entries.some((e) => e.name === '羊刃'));
    assert.equal(fortuneHasYangRen, false);
  });

  test('多流派神煞口径：学堂词馆（含丁酉学堂）、起例基准柱、天乙贵人、红艳煞与童子煞准确区分且默认保持最主流', async () => {
    // 1. 学堂与词馆多流派：甲子年(海中金，纳音学堂在巳、词馆在申)、丁酉日(丁干长生在酉、临官在午)、庚午时
    const xuetangPillars = buildPillarFacts({ year: '甲子', month: '乙巳', day: '丁酉', hour: '庚午' });
    // 默认 nayin：月支巳为纳音学堂；日支酉不是纳音学堂
    const xtDefault = calculateBaziShensha(xuetangPillars);
    assert.deepEqual(
      xtDefault.entries.filter((e) => e.name === '学堂').map((e) => `${e.position}:${e.target}`),
      ['month:巳'],
    );
    // stem-changsheng：丁酉日自坐丁干长生酉为学堂，时支午为丁干临官词馆
    const xtStem = calculateBaziShensha(xuetangPillars, undefined, undefined, { xueTangMode: 'stem-changsheng' });
    assert.ok(xtStem.entries.some((e) => e.name === '学堂' && e.position === 'day' && e.target === '酉'));
    assert.ok(xtStem.entries.some((e) => e.name === '词馆' && e.position === 'hour' && e.target === '午'));
    assert.match(xtStem.rule, /十天干十二长生/);

    // zheng-xuetang：甲子金命正学堂在辛巳、正词馆在壬申；普通乙巳不命中正学堂
    const xtZhengMiss = calculateBaziShensha(xuetangPillars, undefined, undefined, { xueTangMode: 'zheng-xuetang' });
    assert.equal(xtZhengMiss.entries.some((e) => e.name === '学堂'), false);
    const zhengHitPillars = buildPillarFacts({ year: '甲子', month: '辛巳', day: '壬申', hour: '丙午' });
    const xtZhengHit = calculateBaziShensha(zhengHitPillars, undefined, undefined, { xueTangMode: 'zheng-xuetang' });
    assert.deepEqual(
      xtZhengHit.entries.filter((e) => e.name === '学堂').map((e) => `${e.position}:${e.target}`),
      ['month:辛巳'],
    );
    assert.deepEqual(
      xtZhengHit.entries.filter((e) => e.name === '词馆').map((e) => `${e.position}:${e.target}`),
      ['day:壬申'],
    );

    // nayin-and-stem：同时命中月支巳（纳音）与日支酉（天干长生）
    const xtBoth = calculateBaziShensha(xuetangPillars, undefined, undefined, { xueTangMode: 'nayin-and-stem' });
    assert.deepEqual(
      xtBoth.entries.filter((e) => e.name === '学堂').map((e) => `${e.position}:${e.target}`),
      ['month:巳', 'day:酉'],
    );

    // 2. 起例基准柱（shenshaBaseMode）：甲子年(甲天乙丑未，申子辰桃花酉) 丙寅月 丁卯日(丁天乙亥酉，亥卯未桃花子) 己酉时
    const basePillars = buildPillarFacts({ year: '甲子', month: '丙寅', day: '丁卯', hour: '己酉' });
    const baseDayOnly = calculateBaziShensha(basePillars, undefined, undefined, { shenshaBaseMode: 'day-only' });
    const baseYearOnly = calculateBaziShensha(basePillars, undefined, undefined, { shenshaBaseMode: 'year-only' });
    // 时支酉：按年支子为桃花、按日干丁为天乙贵人
    assert.equal(baseDayOnly.entries.some((e) => e.name === '桃花' && e.position === 'hour'), false);
    assert.equal(baseDayOnly.entries.some((e) => e.name === '天乙贵人' && e.position === 'hour'), true);
    assert.equal(baseYearOnly.entries.some((e) => e.name === '桃花' && e.position === 'hour'), true);
    assert.equal(baseYearOnly.entries.some((e) => e.name === '天乙贵人' && e.position === 'hour'), false);

    // 3. 天乙贵人口诀（tianYiMode）：庚日见丑未 vs 庚日见寅午
    const tyPillars = buildPillarFacts({ year: '丙子', month: '己丑', day: '庚寅', hour: '壬午' });
    const tyStd = calculateBaziShensha(tyPillars, undefined, undefined, { shenshaBaseMode: 'day-only', tianYiMode: 'standard' });
    const tyClassical = calculateBaziShensha(tyPillars, undefined, undefined, { shenshaBaseMode: 'day-only', tianYiMode: 'classical-geng-yinwu' });
    assert.deepEqual(tyStd.entries.filter((e) => e.name === '天乙贵人').map((e) => e.branch), ['丑']);
    assert.deepEqual(tyClassical.entries.filter((e) => e.name === '天乙贵人').map((e) => e.branch), ['寅', '午']);

    // 4. 红艳煞（hongYanMode）：乙日见午(默认) vs 乙日见申(古诀) vs 年日同查
    const validHyPillars = buildPillarFacts({ year: '丙子', month: '壬午', day: '乙亥', hour: '甲申' });
    const hyStd = calculateBaziShensha(validHyPillars);
    const hyYiShen = calculateBaziShensha(validHyPillars, undefined, undefined, { hongYanMode: 'yi-shen' });
    const hyYearDay = calculateBaziShensha(buildPillarFacts({ year: '丙子', month: '庚寅', day: '乙亥', hour: '壬午' }), undefined, undefined, { hongYanMode: 'year-and-day' });
    assert.deepEqual(hyStd.entries.filter((e) => e.name === '红艳煞').map((e) => e.branch), ['午']);
    assert.deepEqual(hyYiShen.entries.filter((e) => e.name === '红艳煞').map((e) => e.branch), ['申']);
    assert.deepEqual(hyYearDay.entries.filter((e) => e.name === '红艳煞').map((e) => e.branch), ['寅', '午']);

    // 5. 童子煞（tongZiMode）：甲子年(金命，纳音童子午卯) 丁卯月(春，季节童子寅子) 庚子日(仅中季节) 辛卯时(仅中纳音)
    const tzPillars = buildPillarFacts({ year: '甲子', month: '丁卯', day: '庚子', hour: '辛卯' });
    const tzStd = calculateBaziShensha(tzPillars);
    const tzHourOnly = calculateBaziShensha(tzPillars, undefined, undefined, { tongZiMode: 'hour-only' });
    const tzStrictMiss = calculateBaziShensha(tzPillars, undefined, undefined, { tongZiMode: 'strict-both' });
    assert.deepEqual(tzStd.entries.filter((e) => e.name === '童子煞').map((e) => e.position), ['day', 'hour']);
    assert.deepEqual(tzHourOnly.entries.filter((e) => e.name === '童子煞').map((e) => e.position), ['hour']);
    assert.deepEqual(tzStrictMiss.entries.filter((e) => e.name === '童子煞'), []);
    // 夏月(巳午未)季节童子卯未辰 + 金命纳音童子午卯 => 卯为季节与纳音同中（真童子）
    const tzStrictHit = calculateBaziShensha(buildPillarFacts({ year: '甲子', month: '己巳', day: '辛卯', hour: '甲午' }), undefined, undefined, { tongZiMode: 'strict-both' });
    assert.deepEqual(tzStrictHit.entries.filter((e) => e.name === '童子煞').map((e) => `${e.position}:${e.branch}`), ['day:卯']);

    // 6. 端到端 calculate('bazi') 同步至本命与岁运神煞及提示词规则摘要
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const e2e = await calculate('bazi', {
      birth,
      gender: 'female',
      referenceTime: '2026-06-15T04:00:00Z',
      rules: { xueTangMode: 'stem-changsheng', tianYiMode: 'classical-geng-yinwu', shenshaBaseMode: 'day-only' },
      question: '测试多流派神煞',
    });
    assert.match(e2e.prompt.text, /学堂=天干长生/);
    assert.match(e2e.prompt.text, /天乙=古诀甲戊丑未庚辛寅午/);
    assert.match(e2e.prompt.text, /神煞基准=仅以日柱起例/);
    // 1990-05-15 为庚辰日，庚干长生在巳，月柱为辛巳 -> stem-changsheng 下月支巳必中天干学堂
    assert.ok(e2e.data.chart!.shensha.entries.some((e) => e.name === '学堂' && e.position === 'month' && e.basis.some((b) => b.kind === '干' && b.value === '庚')));
    // 2026 丙午流年，classical-geng-yinwu 下庚日见午必中岁运天乙贵人
    const yearLayer = e2e.data.located!.shensha.layers.find((l) => l.id === 'year');
    assert.ok(yearLayer?.entries.some((e) => e.name === '天乙贵人' && e.target === '午'));

    // 7. 岁煞（三煞之一）：年支辰、月支未必中岁煞（申子辰见未、亥卯未见戌、寅午戌见丑、巳酉丑见辰）
    const suishaCases = [
      { year: '庚辰', month: '癸未', expectedBranch: '未' },
      { year: '乙亥', month: '丙戌', expectedBranch: '戌' },
      { year: '丙寅', month: '己丑', expectedBranch: '丑' },
      { year: '己巳', month: '戊辰', expectedBranch: '辰' },
    ];
    for (const item of suishaCases) {
      const res = calculateBaziShensha(buildPillarFacts({ year: item.year, month: item.month, day: '甲子', hour: '甲子' }));
      assert.ok(
        res.entries.some((e) => e.name === '岁煞' && e.position === 'month' && e.branch === item.expectedBranch),
        `${item.year}年${item.month}月应命中岁煞`,
      );
    }
  });

  test('新增 15 项高实用神煞：暗禄、天官贵人双流派、日德日贵、进神、六厄、太岁十二神、铁扫帚与隔角煞', async () => {
    // 1. 暗禄（甲日禄寅合亥）、日德（甲寅日）、隔角煞（日支寅隔一位见时支辰）
    const p1 = buildPillarFacts({ year: '庚申', month: '丁亥', day: '甲寅', hour: '戊辰' });
    const r1 = calculateBaziShensha(p1, 'male');
    assert.ok(r1.entries.some((e) => e.name === '暗禄' && e.position === 'month' && e.branch === '亥'));
    assert.ok(r1.entries.some((e) => e.name === '日德' && e.position === 'day' && e.target === '甲寅'));
    assert.ok(r1.entries.some((e) => e.name === '隔角煞' && e.position === 'hour' && e.branch === '辰'));

    // 2. 日贵（丁酉日）、进神（己卯时）
    const p2 = buildPillarFacts({ year: '甲子', month: '丙寅', day: '丁酉', hour: '己卯' });
    const r2 = calculateBaziShensha(p2, 'male');
    assert.ok(r2.entries.some((e) => e.name === '日贵' && e.position === 'day' && e.target === '丁酉'));
    assert.ok(r2.entries.some((e) => e.name === '进神' && e.position === 'hour' && e.target === '己卯'));
    // 甲子年（申子辰）见卯为六厄，见寅(正月)男命犯铁扫帚
    assert.ok(r2.entries.some((e) => e.name === '六厄' && e.position === 'hour' && e.branch === '卯'));
    assert.ok(r2.entries.some((e) => e.name === '铁扫帚' && e.position === 'month' && e.branch === '寅'));
    // 同盘女命正月寅不犯铁扫帚，十二月丑才犯铁扫帚
    const r2Female = calculateBaziShensha(p2, 'female');
    assert.equal(r2Female.entries.some((e) => e.name === '铁扫帚'), false);
    const r2FemaleHit = calculateBaziShensha(buildPillarFacts({ year: '甲子', month: '丁丑', day: '丁酉', hour: '己卯' }), 'female');
    assert.ok(r2FemaleHit.entries.some((e) => e.name === '铁扫帚' && e.position === 'month' && e.branch === '丑'));

    // 3. 天官贵人双流派：丁干标准版见寅、五行精纪别本见酉
    const tgStd = calculateBaziShensha(p2, 'male', undefined, { shenshaBaseMode: 'day-only', tianGuanMode: 'standard' });
    const tgJingji = calculateBaziShensha(p2, 'male', undefined, { shenshaBaseMode: 'day-only', tianGuanMode: 'jingji-variant' });
    assert.deepEqual(tgStd.entries.filter((e) => e.name === '天官贵人').map((e) => e.branch), ['寅']);
    assert.deepEqual(tgJingji.entries.filter((e) => e.name === '天官贵人').map((e) => e.branch), ['酉']);

    // 4. 太岁十二神（子年基准：+4辰官符、+6午岁破、+7未龙德/紫微、+8申白虎、+9酉福德、+11亥病符）
    const pTaisuiA = buildPillarFacts({ year: '甲子', month: '戊辰', day: '庚午', hour: '癸未' });
    const rTaisuiA = calculateBaziShensha(pTaisuiA, 'male');
    assert.ok(rTaisuiA.entries.some((e) => e.name === '官符' && e.position === 'month' && e.branch === '辰'));
    assert.ok(rTaisuiA.entries.some((e) => e.name === '岁破' && e.position === 'day' && e.branch === '午'));
    assert.ok(rTaisuiA.entries.some((e) => e.name === '龙德' && e.position === 'hour' && e.branch === '未'));
    assert.ok(rTaisuiA.entries.some((e) => e.name === '紫微' && e.position === 'hour' && e.branch === '未'));

    const pTaisuiB = buildPillarFacts({ year: '甲子', month: '壬申', day: '癸酉', hour: '癸亥' });
    const rTaisuiB = calculateBaziShensha(pTaisuiB, 'male');
    assert.ok(rTaisuiB.entries.some((e) => e.name === '白虎' && e.position === 'month' && e.branch === '申'));
    assert.ok(rTaisuiB.entries.some((e) => e.name === '福德' && e.position === 'day' && e.branch === '酉'));
    assert.ok(rTaisuiB.entries.some((e) => e.name === '病符' && e.position === 'hour' && e.branch === '亥'));

    // 5. 岁运同步验证：1990庚午年(年支午，2026丙午不冲；改查2020庚子流年则子午冲命中岁破！)
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const flow = await calculate('bazi', {
      birth,
      gender: 'female',
      referenceTime: '2020-06-15T04:00:00Z',
      rules: { tianGuanMode: 'jingji-variant' },
      question: '测试新增神煞岁运同步',
    });
    assert.match(flow.prompt.text, /天官=五行精纪别本/);
    const yearLayer = flow.data.located!.shensha.layers.find((l) => l.id === 'year');
    assert.ok(yearLayer?.entries.some((e) => e.name === '岁破' && e.target === '子'));
  });

  test('回归校验：亥月血刃不自中、德秀贵人须德与秀对同见、水土冠带羊刃、隔角煞双向及无性别岁运神煞', async () => {
    // 1. 亥月本命月柱不自中血刃，但岁运逢亥仍正常命中血刃
    const haiMonth = buildPillarFacts({ year: '甲子', month: '乙亥', day: '丙寅', hour: '戊辰' });
    const haiNatal = calculateBaziShensha(haiMonth);
    assert.equal(haiNatal.entries.some((e) => e.name === '血刃' && e.position === 'month'), false);
    const haiFlow = calculateBaziShensha(haiMonth, 'male', buildPillarFact('丁亥', '丙'));
    assert.ok(haiFlow.entries.some((e) => e.name === '血刃' && e.branch === '亥'));

    // 2. 德秀贵人：strict 模式下申子辰月单见德/单支干不误中；见德(壬)+秀对(丙辛)方命中，岁运补齐有效且不依赖时柱
    const shenNoXiuPair = buildPillarFacts({ year: '甲子', month: '壬申', day: '丙寅', hour: '戊辰' });
    assert.equal(calculateBaziShensha(shenNoXiuPair, undefined, undefined, { deXiuMode: 'strict' }).entries.some((e) => e.name === '德秀贵人'), false);
    const shenWithXiuPair = buildPillarFacts({ year: '丙子', month: '壬申', day: '辛卯', hour: '庚寅' });
    const dxHits = calculateBaziShensha(shenWithXiuPair, undefined, undefined, { deXiuMode: 'strict' }).entries.filter((e) => e.name === '德秀贵人');
    assert.deepEqual(dxHits.map((e) => `${e.position}:${e.target}`), ['year:丙', 'month:壬', 'day:辛']);
    // 岁运补齐秀对（月壬日丙，流年辛补齐丙辛对），且替换时干不影响
    const shenNeedXinA = buildPillarFacts({ year: '甲子', month: '壬申', day: '丙寅', hour: '辛卯' });
    const shenNeedXinB = buildPillarFacts({ year: '甲子', month: '壬申', day: '丙寅', hour: '戊辰' });
    const dxFlowA = calculateBaziShensha(shenNeedXinA, 'male', buildPillarFact('辛丑', '丙'), { deXiuMode: 'strict' });
    const dxFlowB = calculateBaziShensha(shenNeedXinB, 'male', buildPillarFact('辛丑', '丙'), { deXiuMode: 'strict' });
    assert.ok(dxFlowA.entries.some((e) => e.name === '德秀贵人' && e.target === '辛'));
    assert.deepEqual(dxFlowA.entries, dxFlowB.entries);

    // 3. 水土同宫 + 阴干冠带羊刃：己未日(follow-water 己冠带在丑) 见丑支命中羊刃、未支不误中
    const jiWater = buildPillarFacts({ year: '甲子', month: '丁丑', day: '己未', hour: '癸酉' }, 'follow-water');
    const yrWater = calculateBaziShensha(jiWater, 'female', undefined, { earthRule: 'follow-water', yangRenMode: 'all-stems-guandai' });
    assert.deepEqual(yrWater.entries.filter((e) => e.name === '羊刃').map((e) => `${e.position}:${e.branch}`), ['month:丑']);

    // 4. 隔角煞双向（day.zhi ± 2）：寅日辰时（+2）与辰日寅时（-2）均命中
    const gejiaoBackward = calculateBaziShensha(buildPillarFacts({ year: '甲子', month: '丙寅', day: '戊辰', hour: '甲寅' }));
    assert.ok(gejiaoBackward.entries.some((e) => e.name === '隔角煞' && e.position === 'hour' && e.branch === '寅'));

    // 5. 红艳煞古诀乙见申与无性别岁运神煞
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const hyRes = await calculate('bazi', { birth, gender: 'female', rules: { hongYanMode: 'yi-shen' }, question: '红艳文案' });
    assert.match(hyRes.prompt.text, /红艳=古诀乙见申/);
    const { calculateFortuneShensha } = await import('../../src/systems/bazi/fortune-shensha');
    const noGenderFortune = calculateFortuneShensha(haiMonth, [{ id: 'year', pillar: buildPillarFact('丙午', '丙') }]);
    assert.ok(!noGenderFortune.layers[0].entries.some((e) => e.name === '元辰'));
  });

  test('神煞分歧口径开关：德秀贵人、天罗地网、三奇贵人与孤辰寡宿', async () => {
    // 1. 德秀贵人：默认 single-stem（与主流排盘一致）vs strict（古法严论）
    const dxPillars = buildPillarFacts({ year: '甲子', month: '庚寅', day: '戊申', hour: '庚申' });
    const dxDefault = calculateBaziShensha(dxPillars, 'male');
    assert.deepEqual(
      dxDefault.entries.filter((e) => e.name === '德秀贵人').map((e) => `${e.position}:${e.target}`),
      ['day:戊'],
    );
    const dxDefaultFlow = calculateBaziShensha(dxPillars, 'male', buildPillarFact('丁亥', '戊'));
    assert.ok(dxDefaultFlow.entries.some((e) => e.name === '德秀贵人' && e.target === '丁'));
    const dxStrict = calculateBaziShensha(dxPillars, 'male', undefined, { deXiuMode: 'strict' });
    assert.equal(dxStrict.entries.some((e) => e.name === '德秀贵人'), false);

    // 2. 天罗地网：standard（年/日支互见）vs nayin（火命戌亥/水土命辰巳）vs any-pair（四柱任意互见）
    const monthHourPair = buildPillarFacts({ year: '甲子', month: '戊辰', day: '乙卯', hour: '辛巳' });
    assert.equal(calculateBaziShensha(monthHourPair).entries.some((e) => e.name === '天罗地网'), false);
    const tlAnyPair = calculateBaziShensha(monthHourPair, undefined, undefined, { tianLuoMode: 'any-pair' });
    assert.deepEqual(
      tlAnyPair.entries.filter((e) => e.name === '天罗地网').map((e) => `${e.position}:${e.branch}`),
      ['month:辰', 'hour:巳'],
    );
    const tlAnyFlow = calculateBaziShensha(monthHourPair, undefined, buildPillarFact('己巳', '乙'), { tianLuoMode: 'any-pair' });
    assert.ok(tlAnyFlow.entries.some((e) => e.name === '天罗地网' && e.branch === '巳'));

    // 甲戌（山头火）：火命见戌亥
    const fireNayin = buildPillarFacts({ year: '甲戌', month: '丙寅', day: '丁亥', hour: '庚子' });
    const tlFireNayin = calculateBaziShensha(fireNayin, undefined, undefined, { tianLuoMode: 'nayin' });
    assert.deepEqual(
      tlFireNayin.entries.filter((e) => e.name === '天罗地网').map((e) => `${e.position}:${e.branch}`),
      ['year:戌', 'day:亥'],
    );
    // 戊寅（城头土）：土命见辰巳；甲子（海中金）：金命不入罗网
    const earthNayin = buildPillarFacts({ year: '戊寅', month: '甲辰', day: '乙巳', hour: '丙戌' });
    assert.deepEqual(
      calculateBaziShensha(earthNayin, undefined, undefined, { tianLuoMode: 'nayin' }).entries
        .filter((e) => e.name === '天罗地网').map((e) => `${e.position}:${e.branch}`),
      ['month:辰', 'day:巳'],
    );
    assert.equal(calculateBaziShensha(monthHourPair, undefined, undefined, { tianLuoMode: 'nayin' }).entries.some((e) => e.name === '天罗地网'), false);
    const tlFireFlow = calculateBaziShensha(fireNayin, undefined, buildPillarFact('辛亥', '丁'), { tianLuoMode: 'nayin' });
    assert.ok(tlFireFlow.entries.some((e) => e.name === '天罗地网' && e.branch === '亥'));

    // 3. 三奇贵人：standard（含辛壬癸）vs strict-order（不含辛壬癸）vs any-order（逆排/隔位）
    const xinRenGui = buildPillarFacts({ year: '辛丑', month: '壬辰', day: '癸巳', hour: '甲寅' });
    assert.equal(calculateBaziShensha(xinRenGui).global.find((g) => g.name === '三奇贵人')?.basis[0].target, '辛壬癸');
    assert.equal(calculateBaziShensha(xinRenGui, undefined, undefined, { sanQiMode: 'strict-order' }).global.some((g) => g.name === '三奇贵人'), false);
    const renGuiXin = buildPillarFacts({ year: '壬寅', month: '癸卯', day: '辛巳', hour: '甲午' });
    assert.equal(calculateBaziShensha(renGuiXin, undefined, undefined, { sanQiMode: 'strict-order' }).global.find((g) => g.name === '三奇贵人')?.basis[0].target, '壬癸辛');

    const reverseSanQi = buildPillarFacts({ year: '庚子', month: '戊寅', day: '甲辰', hour: '丙寅' });
    assert.equal(calculateBaziShensha(reverseSanQi).global.some((g) => g.name === '三奇贵人'), false);
    assert.equal(calculateBaziShensha(reverseSanQi, undefined, undefined, { sanQiMode: 'any-order' }).global.find((g) => g.name === '三奇贵人')?.basis.length, 3);
    const gappedSanQi = buildPillarFacts({ year: '甲子', month: '己巳', day: '戊寅', hour: '庚午' });
    assert.deepEqual(
      calculateBaziShensha(gappedSanQi, undefined, undefined, { sanQiMode: 'any-order' }).global.find((g) => g.name === '三奇贵人')?.basis.map((b) => b.pillar),
      ['year', 'day', 'hour'],
    );

    // 4. 孤辰寡宿：year-only（默认仅年支）vs year-and-day（年日同查）
    const guChenPillars = buildPillarFacts({ year: '甲午', month: '丁卯', day: '甲子', hour: '丙寅' });
    assert.equal(calculateBaziShensha(guChenPillars).entries.some((e) => e.name === '孤辰' || e.name === '寡宿'), false);
    const gcYearAndDay = calculateBaziShensha(guChenPillars, undefined, undefined, { guChenMode: 'year-and-day' });
    assert.deepEqual(gcYearAndDay.entries.filter((e) => e.name === '孤辰').map((e) => `${e.position}:${e.branch}`), ['hour:寅']);
    const gcFlow = calculateBaziShensha(guChenPillars, undefined, buildPillarFact('戊戌', '甲'), { guChenMode: 'year-and-day' });
    assert.ok(gcFlow.entries.some((e) => e.name === '寡宿' && e.branch === '戌'));

    // 5. 端到端参数透传与规则摘要一致性
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const customRules = { deXiuMode: 'strict' as const, tianLuoMode: 'nayin' as const, sanQiMode: 'any-order' as const, guChenMode: 'year-and-day' as const };
    const res = await calculate('bazi', { birth, gender: 'female', rules: customRules, question: '神煞口径验证' });
    assert.match(res.prompt.text, /德秀=德秀同见/);
    assert.match(res.prompt.text, /天罗地网=纳音/);
    assert.match(res.prompt.text, /三奇=不限顺序/);
    assert.match(res.prompt.text, /孤辰寡宿=年日并查/);
  });
});

describe("bazi accuracy regressions", () => {
  const birth = (year: number, month: number, day: number, hour: number) => ({
    year, month, day, timezone: 8,
    clock: { kind: 'exact' as const, hour, minute: 0, second: 0 },
  });

  test('古代大运以真实瞬时取年月柱，覆盖儒略闰日与历法跳日', () => {
    for (const [instant, month, firstCycle] of [
      ['1500-03-01T04:00:00Z', '戊寅', '己卯'],
      ['1500-03-10T04:00:00Z', '己卯', '庚辰'],
      ['1582-10-08T04:00:00Z', '己酉', '庚戌'],
    ]) {
      const timestamp = Date.parse(instant);
      const result = calculateDecadalTimeline(timestamp, 'male');
      assert.equal(result.monthPillar, month, instant);
      assert.equal(result.cycles[0].ganZhi, firstCycle, instant);
      assert.deepEqual(calculateDecadalTimeline(timestamp, 'male', { monthPillar: month }), result);
    }
  });

  test('拱贵五组分别注明官贵与兼拱天乙', () => {
    for (const [day, hour, officer, includesTianyi] of [
      ['甲申', '甲戌', '酉中辛金', false], ['乙未', '乙酉', '申中庚金', true],
      ['甲寅', '甲子', '丑中辛金', true], ['戊申', '戊午', '未中乙木', true], ['辛丑', '辛卯', '寅中丙火', true],
    ] as const) {
      const match = detectBaziSpecialPatterns(buildPillarFacts({ year: '甲子', month: '丙寅', day, hour }))
        .find(({ id }) => id === 'gong-gui');
      assert.ok(match?.basis.includes(`${officer}正官贵`));
      assert.equal(match.basis.includes('天乙'), includesTianyi, day);
    }
  });

  test('普通格局保留年时遥合事实，有根年干仍可用', async () => {
    const { chart } = await calculateBaziIndependentData({ birth: birth(1984, 1, 12, 3) });
    assert.ok(chart);
    const { harmonies, visible, decision } = chart.patternEvidence;
    const harmony = harmonies.find(({ participants }) => participants.map(({ position }) => position).join() === 'year,hour');
    assert.deepEqual(harmony?.participants.map(({ stem }) => stem), ['癸', '戊']);
    assert.equal(harmony.adjacent, false);
    assert.equal(harmony.blocked, false);
    assert.equal(visible.find(({ position }) => position === 'year')?.effective, true);
    assert.equal(decision?.targetCondition, '满足');

    const adjacentPillars = buildPillarFacts({ year: '戊子', month: '癸亥', day: '乙巳', hour: '戊寅' });
    const adjacentEvidence = buildPatternEvidence(adjacentPillars, chart.patternOverview, '壬');
    assert.ok(adjacentEvidence.harmonies.some(({ adjacent, blocked }) => adjacent && blocked));
    const adjacentGui = adjacentEvidence.visible.find(({ position }) => position === 'month');
    assert.equal(adjacentGui?.actionable, true);
    assert.equal(adjacentGui.effective, false);
  });

  test('盲派按墓库所藏之气判十神，甲日的辰为水印库、戌为火食伤库', async () => {
    const { chart } = await calculateBaziIndependentData({ birth: birth(1984, 11, 6, 12) });
    assert.ok(chart);
    const [result] = evaluateBaziSchoolAlgorithms(chart, ['mangpai']);
    const findings = result.findings.join('\n');
    assert.match(findings, /日支辰\(主位水库\/印库\)逢六冲开库引动/);
    assert.match(findings, /月支戌\(宾位火库\/食伤库\)逢六冲开库引动/);
    assert.doesNotMatch(findings, /主位开财官库做功/);
  });

  test('月令本气优先时格局派按偏财格与己土取格', async () => {
    const { chart } = await calculateBaziIndependentData({ birth: birth(1984, 1, 12, 3), rules: { patternMode: 'main-qi-first' } });
    assert.ok(chart);
    assert.match(chart.ordinaryPattern.candidate, /偏印格/);
    assert.match(chart.patternOverview.pattern, /偏财格/);
    const [result] = evaluateBaziSchoolAlgorithms(chart, ['geju']);
    assert.match(result.structuredVerdict.stance, /偏财格（顺用）/);
    assert.match(result.findings.join('\n'), /偏财格（月令本气·己；顺用）/);
    assert.doesNotMatch(result.findings.join('\n'), /偏印格/);
  });

  test('小运虚岁与流年、流月均按指定 yearBoundary / solarTermMode 边界一致换年换月', async () => {
    for (const [yearBoundary, before, after] of [
      ['lunar-new-year', '2025-01-28T12:00:00+08:00', '2025-01-30T12:00:00+08:00'],
      ['dongzhi', '2024-12-20T12:00:00+08:00', '2024-12-22T12:00:00+08:00'],
    ] as const) {
      const source = { birth: birth(2024, 6, 15, 12), gender: 'male' as const, rules: { yearBoundary } };
      const first = await calculateBaziIndependentData({ ...source, referenceTime: before });
      const second = await calculateBaziIndependentData({ ...source, referenceTime: after });
      assert.equal(first.located?.smallFortune.nominalAge, 1);
      assert.equal(first.located?.flowYear, 2024);
      assert.equal(first.located?.year.ganZhi, '甲辰');
      assert.equal(second.located?.smallFortune.nominalAge, 2);
      assert.equal(second.located.smallFortune.pillar.ganZhi, '甲申');
      assert.equal(second.located.flowYear, 2025);
      assert.equal(second.located.year.ganZhi, '乙巳');
    }

    // 2025-02-03 22:10 交立春；civil-day 模式下当日 10:00 流年、流月与虚岁同步切换为乙巳年戊寅月
    const civilDay = await calculateBaziIndependentData({
      birth: birth(2024, 6, 15, 12),
      gender: 'male',
      referenceTime: '2025-02-03T10:00:00+08:00',
      rules: { solarTermMode: 'civil-day' },
    });
    assert.equal(civilDay.located?.flowYear, 2025);
    assert.equal(civilDay.located?.year.ganZhi, '乙巳');
    assert.equal(civilDay.located?.month.ganZhi, '戊寅');
    assert.equal(civilDay.located?.smallFortune.nominalAge, 2);
  });

  test('拱禄拱位见于年支或月支即填实，本命神煞不计命中', () => {
    const names = { year: '丙戌', month: '庚寅', day: '癸亥', hour: '癸丑' };
    const unfilled = calculateBaziShensha(buildPillarFacts(names));
    assert.ok(unfilled.global.some(({ name }) => name === '拱禄'));
    for (const filled of [{ ...names, year: '丙子' }, { ...names, month: '庚子' }]) {
      const pillars = buildPillarFacts(filled);
      assert.ok(!calculateBaziShensha(pillars).global.some(({ name }) => name === '拱禄'));
      assert.match(detectBaziSpecialPatterns(pillars).find(({ id }) => id === 'gong-lu')!.breakingFactors.join('、'), /子字填实/);
    }
  });

  test('岁运元辰缺性别时从所核对项目中排除', () => {
    const pillars = buildPillarFacts({ year: '甲子', month: '乙亥', day: '丙寅', hour: '戊辰' });
    const layers = [{ id: 'year' as const, pillar: buildPillarFact('己未', '丙') }];
    const unknown = calculateFortuneShensha(pillars, layers);
    const male = calculateFortuneShensha(pillars, layers, 'male');
    assert.equal(unknown.included.length, 49);
    assert.deepEqual(unknown.included, male.included.filter((name) => name !== '元辰'));
    assert.match(unknown.limitation, /元辰因未提供性别未计算/);
    assert.ok(male.layers[0].entries.some(({ name }) => name === '元辰'));
  });

  test('调候十神去重计数只剔除日干，保留他柱同字', () => {
    const rule = { id: 'companions', minTenGodCategoryVisibleDistinctCounts: { 比劫: 2 } };
    const visibleStems = ['甲', '甲', '乙', '庚'];
    const visibleStemSources = [
      { pillar: 'day' as const, stem: '甲' }, { pillar: 'year' as const, stem: '甲' },
      { pillar: 'month' as const, stem: '乙' }, { pillar: 'hour' as const, stem: '庚' },
    ];
    assert.equal(assessClimateRule(rule, { dayStem: '甲', visibleStems }).status, '满足');
    assert.equal(assessClimateRule(rule, { dayStem: '甲', visibleStems, visibleStemSources }).status, '满足');
    assert.equal(assessClimateRule(rule, { dayStem: '甲', visibleStems: ['甲', '乙', '庚'] }).status, '不满足');
  });

  test('同一流年可同时触发补药与病灶并显示两项', async () => {
    const { chart, fortune } = await calculateBaziIndependentData({ birth: birth(1984, 1, 12, 3), gender: 'male' });
    assert.ok(chart && fortune && chart.basis.precision === 'exact');
    const dynamics = buildCompactFortuneDynamics({
      chart, fortune, patternRelations: buildPatternRelations(chart), question: '2024年运势',
      referenceTime: '2024-06-15T04:00:00Z', referenceYear: 2024,
    });
    const year = dynamics.years.find(({ ganZhi }) => ganZhi === '甲辰');
    assert.ok(year?.triggersRemedy && year.triggersPathogen);
    assert.equal(year.remedyTag, '补药护印');
    assert.equal(year.pathogenTag, '引动坏印');
    assert.match(formatCompactFortuneDynamics(dynamics), /甲辰[^\n]*补药护印[^\n]*引动坏印/);
  });

  test('八字格神失效且无救应链时，合参仍保留破格结论', async () => {
    const { data } = await calculate('bazi-ziwei', { birth: birth(1990, 3, 7, 5), gender: 'male', question: '格局如何' });
    assert.equal(data.charts.bazi.chart?.patternEvidence.decision?.status, '破格');
    const balance = data.corroboration?.crossSystemBalance;
    assert.ok(balance);
    assert.ok(!balance.resonances.some(({ baziSignal }) => baziSignal.includes('清纯无破格病灶')));
    assert.ok([...balance.resonances, ...balance.tensions].some(({ baziSignal }) => baziSignal.includes('正财格破格：格神条件不满足')));
  });

  test('未知时辰合参校验时制及真太阳时经度，缺省民用时仍可对齐', async () => {
    const day = { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'unknown' as const } };
    const solar = { ...day, timeStandard: 'true-solar' as const, longitude: 75 };
    const [baziSolar, baziCivil, ziweiSolar, ziweiCivil] = await Promise.all([
      calculateBaziIndependentData({ birth: solar }), calculateBaziIndependentData({ birth: day }),
      calculateZiweiIndependentData({ birth: solar, gender: 'male' }), calculateZiweiIndependentData({ birth: day, gender: 'male' }),
    ]);
    assert.equal(baziSolar.unknown?.source.timeStandard, 'true-solar');
    assert.equal(baziSolar.unknown.source.longitude, 75);
    assert.equal(alignBaziZiweiCharts(baziSolar, ziweiSolar).kind, 'candidates');
    assert.equal(alignBaziZiweiCharts(baziCivil, ziweiCivil).kind, 'candidates');
    for (const result of [alignBaziZiweiCharts(baziSolar, ziweiCivil), alignBaziZiweiCharts(baziCivil, ziweiSolar)]) {
      assert.equal(result.kind, 'incompatible');
      assert.equal(result.code, 'unknown-range-mismatch');
    }
    assert.ok('unknown' in ziweiSolar);
    const { startTimestamp, endTimestamp, excludedSeconds } = ziweiSolar.unknown.source;
    const legacyZiwei = { ...ziweiSolar, unknown: { ...ziweiSolar.unknown, source: { startTimestamp, endTimestamp, excludedSeconds } } };
    assert.equal(alignBaziZiweiCharts(baziSolar, legacyZiwei).kind, 'candidates');
    const differentLongitude = { ...legacyZiwei, unknown: { ...legacyZiwei.unknown, source: { ...legacyZiwei.unknown.source, longitude: 76 } } };
    assert.deepEqual(alignBaziZiweiCharts(baziSolar, differentLongitude), {
      kind: 'incompatible', code: 'unknown-range-mismatch', reason: '八字与紫微采用的真太阳时经度不一致。',
    });
  });

  test('八字合盘日柱总览保留子酉相破', async () => {
    const { data } = await calculate('bazi-synastry', {
      person1: birth(2024, 1, 13, 12), person2: birth(2024, 2, 15, 12), question: '日柱关系如何',
    });
    const balance = data.compatibility?.synastryBalance;
    assert.equal(balance?.dayPillarPattern, '日支相破');
    assert.ok(balance.dayPillarRelations.some((relation) => relation.includes('相破')));
  });

  test('P0/P1 八字领域精度回归：格局派破格待救、冬令中和不取水、七杀救贪财坏印、纯食伤不误判从势、井栏叉日支与填实、合盘透传排盘口径', async () => {
    const climateRules = await ensureClimateRulesLoaded();

    // 1. P0 #1: 格局派未救破格（repairStatus === '不满足'）必须定为「破格待救」而非「破格有救」
    {
      const pillars = buildPillarFacts({ year: '丁卯', month: '辛酉', day: '甲午', hour: '癸酉' });
      const nat = buildNatalPatterns(pillars, '辛', 'standard');
      const ev = buildPatternEvidence(pillars, nat.patternOverview, '辛', nat.strength.status);
      const dir = buildNatalDirections(pillars, nat, '辛', '秋分', climateRules);
      const ug = determineUsefulGod({ pillars, ...nat, ...dir, patternEvidence: ev, monthCommander: { stem: '辛' } });
      assert.equal(ev.decision?.status, '破格');
      const [geju] = evaluateBaziSchoolAlgorithms({
        pillars, ...nat, ...dir, patternEvidence: ev, usefulGod: ug,
        monthCommander: { stem: '辛', branch: '酉' }, natalFacts: buildNatalFacts(pillars, '辛'),
      }, ['geju']);
      assert.equal(geju.structuredVerdict?.signals?.patternGrade, '破格待救');
    }

    // 2. P0 #2: 冬令中和庚金（丙戌 丙子 庚申 戊戌）先取火木调候流通，不可反以冬水作首选并清空忌神
    {
      const pillars = buildPillarFacts({ year: '丙戌', month: '丙子', day: '庚申', hour: '戊戌' });
      const nat = buildNatalPatterns(pillars, '癸', 'standard');
      const ev = buildPatternEvidence(pillars, nat.patternOverview, '癸', nat.strength.status);
      const dir = buildNatalDirections(pillars, nat, '癸', '冬至', climateRules);
      const ug = determineUsefulGod({ pillars, ...nat, ...dir, patternEvidence: ev, monthCommander: { stem: '癸' } });
      assert.equal(nat.strength.status, '中和');
      assert.equal(ug.favorableWuxing[0], '火');
      assert.ok(!ug.favorableWuxing.includes('水'));
      assert.ok(ug.unfavorableWuxing.includes('水'));
    }

    // 3. P1 #8: 贪财坏印有明透七杀通关时，evidence 须明确给出七杀通关而非“缺比劫或官星护印”
    {
      const pillars = buildPillarFacts({ year: '戊申', month: '庚申', day: '甲子', hour: '癸酉' });
      const nat = buildNatalPatterns(pillars, '庚', 'standard');
      const ev = buildPatternEvidence(pillars, nat.patternOverview, '庚', nat.strength.status);
      const dir = buildNatalDirections(pillars, nat, '庚', '白露', climateRules);
      const ug = determineUsefulGod({ pillars, ...nat, ...dir, patternEvidence: ev, monthCommander: { stem: '庚' } });
      const rel = buildPatternRelations({
        pillars, strength: nat.strength, patternOverview: nat.patternOverview,
        ordinaryPattern: nat.ordinaryPattern, usefulGod: ug,
      });
      const chain = rel.conflictChains.find((c) => c.conflict === '贪财坏印');
      assert.ok(chain);
      assert.equal(chain.rescueStatus, '原局明透已救');
      assert.match(chain.evidence, /明透.*七杀.*通关/);
    }

    // 4. P1 #9: 纯食伤无财（壬子 壬子 庚子 壬子）不得落入从势格（条件成立）
    {
      const pillars = buildPillarFacts({ year: '壬子', month: '壬子', day: '庚子', hour: '壬子' });
      const nat = buildNatalPatterns(pillars, '癸', 'standard');
      assert.equal(nat.conger?.status, '存在反证');
      assert.notEqual(nat.extreme?.status, '条件成立');
      assert.notEqual(nat.patternOverview.pattern, '从势格');
    }

    // 5. P1 #10: 井栏叉格须为庚申/庚子/庚辰日，且寅/戌填实须判成中有破
    {
      const wrongDay = detectBaziSpecialPatterns(buildPillarFacts({ year: '壬申', month: '壬子', day: '庚寅', hour: '庚辰' }));
      assert.ok(!wrongDay.some((m) => m.id === 'jing-lan-cha'));
      const filled = detectBaziSpecialPatterns(buildPillarFacts({ year: '壬寅', month: '壬子', day: '庚申', hour: '庚辰' }));
      const jlc = filled.find((m) => m.id === 'jing-lan-cha');
      assert.ok(jlc);
      assert.equal(jlc.status, '成中有破');
      assert.ok(jlc.breakingFactors.some((b) => b.includes('寅') && b.includes('填实')));
    }

    // 6. P1 #7: 八字合盘大运起运须透传 fortuneRule 与 solarTermMode，与单盘完全一致
    {
      const p1 = { ...birth(1990, 2, 4, 8), gender: 'male' as const };
      const p2 = { ...birth(1992, 6, 15, 12), gender: 'female' as const };
      const rules = { fortuneRule: 'round-day' as const, solarTermMode: 'civil-day' as const };
      const [solo, syn] = await Promise.all([
        calculateBaziIndependentData({ birth: birth(1990, 2, 4, 8), gender: 'male', rules }),
        calculate('bazi-synastry', { person1: p1, person2: p2, rules, question: '合盘大运校验' }),
      ]);
      assert.deepEqual((syn.data.charts.person1 as { fortune?: { startAge: unknown } }).fortune?.startAge, solo.fortune?.startAge);
    }

    // 7. P2 #21: 岁运德秀贵人保留本命时干，不因替换 target 漏检（strict 与默认 single-stem 均命中）
    {
      // 寅月德为丙丁，秀为戊癸；原局年丙（德）+ 时戊（秀之一），岁运癸补齐戊癸秀对
      const pillars = buildPillarFacts({ year: '丙寅', month: '庚寅', day: '甲子', hour: '戊辰' });
      const layers = [{ id: 'year' as const, pillar: buildPillarFact('癸亥', '甲') }];
      const fsStrict = calculateFortuneShensha(pillars, layers, 'male', { deXiuMode: 'strict' });
      assert.ok(fsStrict.layers[0].entries.some((e) => e.name === '德秀贵人'));
      const fsDefault = calculateFortuneShensha(pillars, layers, 'male');
      assert.ok(fsDefault.layers[0].entries.some((e) => e.name === '德秀贵人'));
    }
  });

  describe('bazi accuracy', async () => {
    const climateRules = await ensureClimateRulesLoaded();

    function evaluateChart(
      names: { year: string; month: string; day: string; hour: string },
      commanderStem: string,
      currentJieqi: string,
    ) {
      const pillars = buildPillarFacts(names);
      const nat = buildNatalPatterns(pillars, commanderStem, 'standard');
      const patternEvidence = buildPatternEvidence(pillars, nat.patternOverview, commanderStem, nat.strength.status);
      const dir = buildNatalDirections(pillars, nat, commanderStem, currentJieqi, climateRules);
      const usefulGod = determineUsefulGod({
        pillars,
        ...nat,
        ...dir,
        patternEvidence,
        monthCommander: { stem: commanderStem },
      });
      return { pillars, ...nat, ...dir, patternEvidence, usefulGod };
    }

    test('调候规则保量 368 条且批量升级为结构化 conditional / within-balance 裁决', () => {
      assert.equal(climateRules.length, 368);
      const conditionalRules = climateRules.filter((r) => r.policy?.mode === 'conditional');
      const withinBalanceRules = climateRules.filter((r) => r.policy?.mode === 'within-balance');
      assert.ok(conditionalRules.length >= 30, `conditional 规则数应 >= 30，实际 ${conditionalRules.length}`);
      assert.ok(withinBalanceRules.length >= 135, `within-balance 规则数应 >= 135，实际 ${withinBalanceRules.length}`);

      // 冬夏极端条件规则生效：午月乙木芒种金水多先丙、亥月壬水无戊丙、巳月辛金火局无水取土
      const yiMangzhong = evaluateChart({ year: '庚申', month: '壬午', day: '乙亥', hour: '癸未' }, '丁', '芒种');
      assert.ok(yiMangzhong.climateDecision.applied.includes('wu-month-yi-mangzhong-metal-water-fire-first'));
      assert.ok(yiMangzhong.usefulGod.conditionalFavorableStems?.includes('丙'));

      const renHai = evaluateChart({ year: '丁卯', month: '癸亥', day: '壬子', hour: '辛亥' }, '壬', '立冬');
      assert.ok(renHai.climateDecision.applied.includes('hai-month-ren-no-wu-bing'));
      assert.ok(renHai.usefulGod.conditionalFavorableStems?.includes('戊'));

      // 强金冬月（庚日丑月缺丙，baseline 原为 水/木/火）：conditional 应将丙火入条件有利干并解除火忌而不破坏扶抑主序
      const strongGengWinter = evaluateChart({ year: '戊申', month: '乙丑', day: '庚申', hour: '庚辰' }, '己', '小寒');
      assert.ok(strongGengWinter.climateDecision.applied.includes('geng-chou-missing-bing-thaw'));
      assert.ok(strongGengWinter.climateDecision.conditionalFavorableStems.includes('丙'));
      assert.ok(!strongGengWinter.climateDecision.unfavorable.includes('火'));

      // 春秋 within-balance：甲木酉月丁火为先，身弱不破扶抑忌火但身强可顺排火先
      const youJiaStrong = evaluateChart({ year: '甲寅', month: '癸酉', day: '甲寅', hour: '丙寅' }, '辛', '秋分');
      assert.ok(youJiaStrong.climateDecision.applied.includes('you-month-jia-fire-forge'));
      assert.equal(youJiaStrong.climateDecision.favorable[0], '火');

      // climate-match: minCompanionVisibleCount 与 visibleStemSources 口径一致
      assert.equal(
        assessClimateRule(
          { id: 'c-check', minCompanionVisibleCount: 1 },
          { dayStem: '甲', visibleStems: ['甲', '乙', '丙', '丁'], visibleStemSources: [
            { pillar: 'year', stem: '乙' }, { pillar: 'month', stem: '丙' },
            { pillar: 'day', stem: '甲' }, { pillar: 'hour', stem: '丁' },
          ] },
        ).status,
        '满足',
      );
      // climate-decision: within-balance 在已兼容集合内排序
      const wbTest = resolveClimate(
        [
          {
            id: 'wb-1', label: 'test', priority: 120, status: '满足', missingInputs: [],
            mode: 'within-balance', usefulElement: '火', favorableOrder: ['火', '水'],
            recommendationStems: ['丙'], hint: 'h',
          },
        ],
        { favorable: ['木', '火'], unfavorable: ['金', '土'] },
      );
      assert.deepEqual(wbTest.favorable, ['火', '木']);
    });

    test('专旺五格（曲直/炎上/稼穑/从革/润下）完整路线与破格反证核验', () => {
      // 1. 炎上格（寅午戌火局成立 vs 见壬破格）
      const yanshangOk = evaluateChart({ year: '甲寅', month: '丙午', day: '丙戌', hour: '甲午' }, '丁', '夏至');
      assert.equal(yanshangOk.extreme?.specializedName, '炎上格');
      assert.equal(yanshangOk.extreme?.status, '条件成立');
      assert.equal(yanshangOk.patternOverview.pattern, '专旺格');

      const yanshangBroken = buildZhuanwangPattern(buildPillarFacts({ year: '壬寅', month: '丙午', day: '丙戌', hour: '甲午' }));
      assert.equal(yanshangBroken?.pattern, '炎上格');
      assert.equal(yanshangBroken?.status, '存在反证');
      assert.ok(yanshangBroken?.blockers.includes('壬癸透干'));

      // 2. 稼穑格（辰戌丑未四库成立，不被辰未余气乙或四库互冲误破；见甲木破格）
      const jiaseOk = evaluateChart({ year: '戊辰', month: '己未', day: '戊戌', hour: '己丑' }, '己', '大暑');
      assert.equal(jiaseOk.extreme?.specializedName, '稼穑格');
      assert.equal(jiaseOk.extreme?.status, '条件成立');
      assert.equal(jiaseOk.patternOverview.pattern, '专旺格');

      const jiaseBroken = evaluateChart({ year: '甲辰', month: '己未', day: '戊戌', hour: '己丑' }, '己', '大暑');
      assert.equal(jiaseBroken.extreme?.specializedName, '稼穑格');
      assert.equal(jiaseBroken.extreme?.status, '存在反证');
      assert.notEqual(jiaseBroken.patternOverview.pattern, '专旺格');

      // 3. 从革格（巳酉丑金局成立，不被巳中合从丙火误破；见丙透破格）
      const conggeOk = evaluateChart({ year: '己巳', month: '癸酉', day: '庚申', hour: '辛巳' }, '辛', '秋分');
      assert.equal(conggeOk.extreme?.status, '存在反证'); // 缺丑未成局且有巳火反证
      const conggeSanhe = evaluateChart({ year: '己巳', month: '癸酉', day: '庚申', hour: '己丑' }, '辛', '秋分');
      // 巳酉丑三全（年巳、月酉、时丑）
      const zwSanhe = buildZhuanwangPattern(buildPillarFacts({ year: '己巳', month: '癸酉', day: '庚申', hour: '己丑' }));
      assert.equal(zwSanhe?.pattern, '从革格');
      assert.equal(zwSanhe?.route, '巳酉丑金局');
      assert.equal(zwSanhe?.status, '条件成立');
      assert.equal(conggeSanhe.extreme?.status, '条件成立');

      // 4. 润下格（申子辰水局成立，不被辰中戊土误破；见戊透破格）
      const runxiaOk = evaluateChart({ year: '壬申', month: '壬子', day: '壬辰', hour: '辛亥' }, '癸', '冬至');
      assert.equal(runxiaOk.extreme?.specializedName, '润下格');
      assert.equal(runxiaOk.extreme?.status, '条件成立');
      assert.equal(runxiaOk.patternOverview.pattern, '专旺格');

      const runxiaBroken = evaluateChart({ year: '戊申', month: '壬子', day: '壬辰', hour: '辛亥' }, '癸', '冬至');
      assert.equal(runxiaBroken.extreme?.status, '存在反证');
    });

    test('天干真化气格、假化与日干合绊准确反哺旺衰、用神与流派裁定', () => {
      // 1. 真化气格（乙庚化金格，原日主乙木虽弱但真化为金，不再按原身弱扶抑论）
      const trueTransform = evaluateChart({ year: '己酉', month: '癸酉', day: '乙丑', hour: '庚戌' }, '辛', '秋分');
      assert.equal(trueTransform.transformation?.status, '成化');
      assert.equal(trueTransform.strength.transformationFeedback?.mode, '成化');
      assert.equal(trueTransform.strength.transformationFeedback?.transformedElement, '金');
      assert.equal(trueTransform.usefulGod.primaryReason, '化神顺势');
      assert.deepEqual(trueTransform.usefulGod.favorableWuxing, ['金', '土']);
      const [ziping] = evaluateBaziSchoolAlgorithms({
        ...trueTransform,
        monthCommander: { branch: trueTransform.pillars.month.zhi, stem: '辛' },
        natalFacts: buildNatalFacts(trueTransform.pillars, '辛'),
      }, ['ziping']);
      assert.match(ziping.findings[0]!, /已真化成格（乙庚化金格），舍原身扶抑而从化神顺势/);

      // 2. 假化（丁酉 己丑 甲午 丁酉）
      const fakeTransform = evaluateChart({ year: '丁酉', month: '己丑', day: '甲午', hour: '丁酉' }, '癸', '小寒');
      assert.equal(fakeTransform.transformation?.status, '假化（合而不化偏化气）');
      assert.equal(fakeTransform.strength.transformationFeedback?.mode, '假化');
      assert.equal(fakeTransform.usefulGod.tradeoffAnalysis?.followEdgeAssessment?.kind, '假从/从格边缘');
      assert.ok(fakeTransform.usefulGod.tradeoffAnalysis?.scenarioTags.includes('假化偏化气'));

      // 3. 日干紧贴合绊（戊子 辛酉 丙寅 己亥）：保持正格扶抑主线同时，子平流派与岁运均标出合绊与冲开解绊
      const adjacentBind = evaluateChart({ year: '戊子', month: '辛酉', day: '丙寅', hour: '己亥' }, '辛', '秋分');
      assert.equal(adjacentBind.transformation?.status, '合绊（合而不化）');
      const [zipingBind] = evaluateBaziSchoolAlgorithms({
        ...adjacentBind,
        monthCommander: { branch: adjacentBind.pillars.month.zhi, stem: '辛' },
        natalFacts: buildNatalFacts(adjacentBind.pillars, '辛'),
      }, ['ziping']);
      assert.match(zipingBind.findings[0]!, /合而不化形成合绊/);
      assert.ok(zipingBind.structuredVerdict.riskSignals.some((s) => /合绊牵制待解/.test(s)));
    });

    test('岁运干支深层交互：三刑全见 vs 缺一待刑、合冲并发、异阴阳天克地冲大运与墓库开闭', async () => {
      // 1990-05-15 14:30 男（庚午 辛巳 庚辰 癸未）
      const baseChart = await calculateBaziPillars(
        { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
        'male',
      );
      const chart = { ...baseChart, usefulGod: determineUsefulGod(baseChart) };
      const fortune = calculateBaziFortune(chart, 'male');
      const patternRelations = buildPatternRelations({
        pillars: chart.pillars,
        strength: chart.strength,
        patternOverview: chart.patternOverview,
        ordinaryPattern: chart.ordinaryPattern,
        usefulGod: chart.usefulGod,
      });

      // 缺一待刑：2028 戊申，申与原局巳相刑且原局无寅（甲申大运在2027/8交脱至乙酉，故2028处乙酉运无寅） -> 刑月(缺寅待刑)
      const dyn2028 = buildCompactFortuneDynamics({
        chart,
        fortune,
        patternRelations,
        question: '2028年运势',
        referenceTime: '2028-06-15T04:00:00Z',
        referenceYear: 2028,
      });
      const y2028 = dyn2028.years.find((y) => y.year === 2028)!;
      assert.ok(y2028.clashTags.some((t) => /缺寅待刑/.test(t)), `2028 应标缺寅待刑: ${y2028.clashTags.join(',')}`);

      // 异阴阳天克地冲大运（甲寅流年 vs 戊申大运）：甲木克戊土 + 寅申六冲
      const mockChart = { ...chart, pillars: buildPillarFacts({ year: '丙子', month: '丁丑', day: '甲午', hour: '己巳' }) };
      const dynTKDC = buildCompactFortuneDynamics({
        chart: mockChart,
        fortune: {
          ...fortune,
          cycles: fortune.cycles.map((c, idx) => idx === 3 ? { ...c, ganZhi: '戊申', pillar: buildPillarFact('戊申', '甲') } : c),
        },
        patternRelations,
        question: '2034年运势',
        referenceTime: '2034-06-15T04:00:00Z',
        referenceYear: 2034,
      });
      const y2034 = dynTKDC.years.find((y) => y.year === 2034)!;
      assert.ok(y2034.clashTags.includes('天克地冲大运戊申'), `甲寅流年应识别天克地冲大运戊申: ${y2034.clashTags.join(',')}`);

      // 三刑全见（原局巳 + 2026丙午所处甲申大运申 + 2022壬寅流年寅 -> 寅巳申三刑并剪除单支刑）
      const dyn2022 = buildCompactFortuneDynamics({
        chart,
        fortune,
        patternRelations,
        question: '2022年运势',
        referenceTime: '2022-06-15T04:00:00Z',
        referenceYear: 2022,
      });
      const y2022 = dyn2022.years.find((y) => y.year === 2022)!;
      assert.ok(y2022.clashTags.includes('寅巳申三刑'), `2022应标寅巳申三刑: ${y2022.clashTags.join(',')}`);
      assert.ok(!y2022.clashTags.some((t) => /^刑[年月日时]/.test(t)), '三刑全见后应剪除冗余单支刑标签');

      // dynamic-triggers: 墓库相刑开库 vs 六冲开库与原局开闭区分
      const closedNatal = buildPillarFacts({ year: '甲子', month: '丙寅', day: '甲戌', hour: '壬午' });
      const xingOpen = buildBaziDynamicTriggers(closedNatal, { year: buildPillarFact('乙丑', '甲') });
      assert.equal(xingOpen.storehouseClashes.length, 1);
      assert.equal(xingOpen.storehouseClashes[0]!.openMode, '相刑开库');
      assert.equal(xingOpen.storehouseClashes[0]!.natalOpened, false);
      assert.match(formatBaziDynamicTriggers(xingOpen, 1), /丑戌相刑/);

      // 盲派自刑（辰辰）不误标开库得财官
      const selfPunishNatal = evaluateChart({ year: '丙辰', month: '壬辰', day: '甲子', hour: '戊辰' }, '戊', '谷雨');
      const [mangpai] = evaluateBaziSchoolAlgorithms({
        ...selfPunishNatal,
        monthCommander: { branch: '辰', stem: '戊' },
        natalFacts: buildNatalFacts(selfPunishNatal.pillars, '戊'),
      }, ['mangpai']);
      assert.doesNotMatch(mangpai.findings.join('\n'), /逢相刑开库引动/);
    });

    test('合盘枚举契约与运势评分契约保持严格兼容', async () => {
      const [syn, ft] = await Promise.all([
        calculate('bazi-synastry', {
          person1: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8, gender: 'male' },
          person2: { year: 1992, month: 8, day: 20, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8, gender: 'female' },
          question: '合盘契约校验',
        }),
        calculate('fortune', {
          scope: 'daily',
          target: { year: 2026, month: 12, day: 5 },
          birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
          gender: 'male',
          question: '今日运势',
        }),
      ]);
      const balance = (syn.data as any).compatibility.synastryBalance;
      assert.ok(['双向互补', '单向补益（第一人补第二人）', '单向补益（第二人补第一人）', '未见有效互补', '用神未完整裁定'].includes(balance.usefulDirection));
      assert.ok(['合多于冲', '冲刑多于合', '合冲并见', '干支平和'].includes(balance.overallBalanceTag));
      const score = (ft.data as any).overview.overallScore;
      assert.ok(typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 100);
    });

    test('P0/P1 治本回归：八字无性别/藏干归党/格局/神煞/合盘/运势/命录契约与未成年人隔离', async () => {
      const [noGenderBazi, exactBaziFull, unknownBazi, syn, minorFortune, minorMinglu, all10Compact] = await Promise.all([
        calculate('bazi', {
          birth: { calendar: 'solar', year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
          currentTime: '2026-06-15T04:00:00Z',
          question: '看看2026年运势',
        }),
        calculate('bazi', {
          birth: { calendar: 'solar', year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
          gender: 'male',
          prompt: { detailMode: 'full' },
          question: '全面看命局',
        }),
        calculate('bazi', {
          birth: { calendar: 'solar', year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
          gender: 'male',
          currentTime: '2026-06-15T04:00:00Z',
          question: '看看2026年运势',
        }),
        calculate('bazi-synastry', {
          person1: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8, gender: 'male' },
          person2: { year: 1992, month: 8, day: 20, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8, gender: 'female' },
          referenceTime: '2026-06-15T04:00:00Z',
          question: '双方流年合盘',
        }),
        calculate('fortune', {
          scope: 'daily',
          target: { year: 2026, month: 12, day: 5 },
          birth: { year: 2015, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
          gender: 'female',
          question: '今日学习心情与伙伴相处',
        }),
        calculate('minglu', {
          birth: { calendar: 'solar', year: 2015, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
          gender: 'female',
          location: { longitude: 116.4, latitude: 39.9, locationName: '北京' },
          include: { all: true },
          currentTime: '2026-06-15T04:00:00Z',
          question: '看看学业和人际性格',
          prompt: { detailMode: 'compact' },
        }),
        calculate('minglu', {
          birth: { calendar: 'solar', year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
          gender: 'male',
          location: { longitude: 116.4, latitude: 39.9, locationName: '北京' },
          include: { all: true },
          currentTime: '2026-06-15T04:00:00Z',
          question: '综合看未来三年运势与事业财运感情',
          prompt: { detailMode: 'compact' },
        }),
      ]);

      assert.match(noGenderBazi.prompt.text, /未提供性别，仅列流年流月干支互动，未起大运顺逆/u);
      assert.doesNotMatch(noGenderBazi.prompt.text, /不得虚构流年、流月/u);

      const shenshaBlock = exactBaziFull.prompt.text.match(/【本命神煞[^\n]*】[\s\S]*?(?=\n\n【)/u)?.[0] ?? '';
      assert.match(shenshaBlock, /时柱：天乙贵人/u);
      assert.doesNotMatch(shenshaBlock, /时柱[甲乙丙丁戊己庚辛壬癸]：/u);
      assert.doesNotMatch(exactBaziFull.prompt.text, /未列候选/u);
      assert.doesNotMatch(exactBaziFull.prompt.text, /月辰\(本戊\)|时亥\(本壬\)/u);
      assert.doesNotMatch(unknownBazi.prompt.text, /未列候选/u);

      assert.doesNotMatch(syn.prompt.text, /天干天干冲|三会局火局|2026-06-15T04:00:00Z/u);

      assert.match(minorFortune.prompt.text, /实龄 11 岁（未成年）/u);
      assert.doesNotMatch(minorFortune.prompt.text, /伤门门|破日\/大局封顶锚定|夫妻宫|婚恋|配偶/u);

      assert.doesNotMatch(minorMinglu.prompt.text, /夫妻宫|配偶|婚恋|姻缘|夫星|妻星|八字\(null\)|波符波符/u);
      assert.doesNotMatch(all10Compact.prompt.text, /八字\(null\)|波符波符/u);
      assert.ok(all10Compact.prompt.text.length <= 7000, `ADV_minglu_all10 compact len=${all10Compact.prompt.text.length}`);
    });
  });

  test('八字旺衰：辰月湿土蓄水、丑辰湿土晦火、贴身三字近贴权重与六合增力合绊', () => {
    // 1. 辰月湿土蓄水：癸水司权时，月令由死地制身升为相持并随司权判扶身
    const chenWater = buildPillarFacts({ year: '丙午', month: '壬辰', day: '壬子', hour: '丁未' });
    const chenWaterRes = buildDayMasterStrength(chenWater, '癸');
    assert.equal(chenWaterRes.tendencies.month, '扶身');

    // 2. 丑辰月湿土晦火：水旺火孤无木助，月令按湿土晦火制身论
    const chouDimFire = buildPillarFacts({ year: '壬子', month: '癸丑', day: '丁亥', hour: '庚子' });
    assert.equal(buildDayMasterStrength(chouDimFire, '己').tendencies.month, '制身');
    const chenDimFire = buildPillarFacts({ year: '壬子', month: '甲辰', day: '丙子', hour: '戊子' });
    assert.equal(buildDayMasterStrength(chenDimFire, '戊').tendencies.month, '制身');

    // 3. 贴身三字（月干戊、日支辰、时干己）打破 4v4 平局
    const proxGold = buildPillarFacts({ year: '丁巳', month: '戊午', day: '庚辰', hour: '己丑' });
    assert.equal(buildDayMasterStrength(proxGold, '丁').tendencies.structure, '扶身');

    // 4. 邻支六合成化增力：辛亥 丙寅 乙未 庚辰（辛庚皆虚透无实根，寅亥合木成化将 3v3 推升为 4>3 扶身）
    const liuheBoost = buildPillarFacts({ year: '辛亥', month: '丙寅', day: '乙未', hour: '庚辰' });
    assert.equal(buildDayMasterStrength(liuheBoost, '甲').tendencies.structure, '扶身');

    // 5. 非月令克合合绊减力：甲子 乙巳 甲申 丁卯（日支申受月支巳克合牵制，4 > 3.65）
    const liuheBind = buildPillarFacts({ year: '甲子', month: '乙巳', day: '甲申', hour: '丁卯' });
    assert.equal(buildDayMasterStrength(liuheBind, '丙').tendencies.structure, '扶身');
  });

  test('八字极弱与从格边界：非日支未受冲本气实根阻断真从成立', () => {
    // 构造极弱边界：日主丙火在午时无木火强根，但若某非日支带未受冲本气印/比仍不得误判真从条件成立
    const pillars = buildPillarFacts({ year: '辛卯', month: '庚子', day: '丙申', hour: '壬辰' });
    const strength = buildDayMasterStrength(pillars, '癸');
    // 直接将 strength.status 设为极弱以隔离检验 extreme.ts 对非日支本气印星（年支卯）的拦截
    const extreme = buildExtremePattern(
      pillars,
      { ...strength, status: '极弱' },
      '癸',
      buildQuzhi(pillars, strength, '癸'),
      buildCongEr(pillars, strength, '癸'),
    );
    assert.ok(extreme);
    assert.notEqual(extreme.status, '条件成立');
  });

  test('八字调候规则：冬夏极端缺调候原位升级 conditional 裁决准确生效且保持 368 条基线', () => {
    assert.equal(rules.length, 368);
    const cases: Array<{
      pillars: { year: string; month: string; day: string; hour: string };
      commander: string;
      jieqi: string;
      expectedId: string;
      expectedStem: string;
    }> = [
      { pillars: { year: '壬子', month: '辛亥', day: '辛亥', hour: '癸亥' }, commander: '壬', jieqi: '小雪', expectedId: 'hai-month-xin-water-many-no-wu-bing', expectedStem: '丙' },
      { pillars: { year: '乙亥', month: '壬子', day: '辛卯', hour: '丁酉' }, commander: '癸', jieqi: '大雪', expectedId: 'zi-month-xin-ren-many-no-wu-bing', expectedStem: '丙' },
      { pillars: { year: '乙亥', month: '壬子', day: '辛卯', hour: '甲午' }, commander: '癸', jieqi: '大雪', expectedId: 'zi-month-xin-ren-many-jia-yi-heavy-no-bing', expectedStem: '丙' },
      { pillars: { year: '壬子', month: '辛丑', day: '辛卯', hour: '丁酉' }, commander: '己', jieqi: '小寒', expectedId: 'chou-month-xin-ren-only-no-bing', expectedStem: '丙' },
      { pillars: { year: '丙寅', month: '甲午', day: '癸巳', hour: '甲戌' }, commander: '丁', jieqi: '夏至', expectedId: 'wu-month-gui-fire-formation-no-ren-monastic', expectedStem: '壬' },
      { pillars: { year: '癸未', month: '戊午', day: '辛巳', hour: '癸巳' }, commander: '丁', jieqi: '夏至', expectedId: 'wu-month-xin-fire-formation-gui-heavy-no-ren', expectedStem: '壬' },
      { pillars: { year: '壬子', month: '丙午', day: '己未', hour: '丁卯' }, commander: '丁', jieqi: '夏至', expectedId: 'si-wu-wei-month-ji-no-gui-ren-allowed', expectedStem: '壬' },
    ];

    for (const item of cases) {
      const pillars = buildPillarFacts(item.pillars);
      const strength = buildDayMasterStrength(pillars, item.commander);
      const pattern = summarizePattern(pillars, item.commander);
      const climate = buildClimateCandidates(pillars, strength, pattern, item.jieqi, rules as never);
      const decision = resolveClimate(climate.candidates, { favorable: ['火', '木'], unfavorable: ['水', '金'] });
      assert.ok(decision.applied.includes(item.expectedId), `${item.expectedId} 应进入 applied: ${decision.applied.join(',')}`);
      assert.ok(decision.conditionalFavorableStems.includes(item.expectedStem));
    }
  });

  test('八字合盘：中和等部分判定用神时 balance.usefulDirection 与方向覆盖一致', async () => {
    const res = await calculate('bazi-synastry', {
      person1: { year: 1990, month: 6, day: 2, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8, gender: 'male' },
      person2: { year: 1995, month: 9, day: 12, clock: { kind: 'exact', hour: 16, minute: 30, second: 0 }, timezone: 8, gender: 'female' },
      question: '二人用神是否互补？',
    });
    const data = res.data as {
      compatibility: {
        usefulGodComplementarity: { dataStatus: string };
        synastryBalance: { usefulDirection: string; usefulSummary: string };
      };
    };
    const { usefulGodComplementarity, synastryBalance } = data.compatibility;
    assert.match(usefulGodComplementarity.dataStatus, /部分判定/);
    assert.notEqual(synastryBalance.usefulDirection, '用神未完整裁定');
    assert.ok(synastryBalance.usefulSummary.includes(synastryBalance.usefulDirection));
    assert.doesNotMatch(synastryBalance.usefulSummary, /待补齐后核定/);
  });

  test('紫微斗数：28 星完整亮度体系、流派差异校勘与实盘辅星亮度挂载', () => {
    assert.equal(Object.keys(STAR_BRIGHTNESS).length, 20);
    assert.equal(Object.keys(AUXILIARY_STAR_BRIGHTNESS).length, 8);
    for (const [star, row] of Object.entries(AUXILIARY_STAR_BRIGHTNESS)) {
      assert.equal(row.length, 12, `${star} 应为 12 宫亮度数组`);
    }
    // 禄存四墓空、天马仅四马有亮度
    for (const idx of [2, 5, 8, 11]) assert.equal(getStarBrightness('禄存', idx), '');
    for (const idx of [0, 3, 6, 9]) assert.notEqual(getStarBrightness('天马', idx), '');
    for (const idx of [1, 2, 4, 5, 7, 8, 10, 11]) assert.equal(getStarBrightness('天马', idx), '');

    // quanshu / zhongzhou 流派差异校勘
    assert.equal(getStarBrightness('紫微', 6, 'quanshu'), '庙');
    assert.equal(getStarBrightness('天同', 5, 'quanshu'), '陷');
    assert.equal(getStarBrightness('左辅', 9, 'quanshu'), '平');
    assert.equal(getStarBrightness('文昌', 7, 'zhongzhou'), '利');
    assert.equal(getStarBrightness('天府', 1, 'zhongzhou'), '平');
    assert.equal(getStarBrightness('天相', 11, 'zhongzhou'), '得');
    assert.ok(STAR_BRIGHTNESS_OVERRIDES.quanshu['太阴']);

    const chart = buildZiweiAstrolabe({
      solarDate: '1990-05-15',
      timeIndex: 7,
      gender: 'male',
    });
    const allMinorStars = chart.palaces.flatMap((palace) => palace.minorStars);
    for (const name of ['左辅', '右弼', '天魁', '天钺', '地空', '地劫', '禄存', '天马']) {
      const found = allMinorStars.find((star) => star.name === name);
      assert.ok(found, `命盘应包含 ${name}`);
      assert.ok(Boolean(found.brightness), `${name} 应挂载庙旺亮度`);
    }
  });

  test('紫微三代叠宫：单层双忌不误报跨层叠忌，权科遇单层忌不误标双忌叠冲', () => {
    const branches = ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'];
    const names = ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '仆役', '官禄', '田宅', '福德', '父母'];
    const palaces = branches.map((earthlyBranch, index) => ({
      index,
      name: names[index],
      earthlyBranch,
      majorStars: index === 0
        ? [
            { name: '紫微', mutagen: '权' },
            { name: '廉贞', mutagen: '忌' },
            { name: '破军', mutagen: '忌' },
          ]
        : [],
      minorStars: [],
    }));
    const overlay = buildThreeTierMutagenOverlay(
      palaces,
      [{ mutagen: '科', star: '武曲', targetIndex: 0, natalPalace: '命宫', targetBranch: '寅', scopePalace: '大限命宫' }],
      [],
    );
    assert.equal(overlay.some((item) => item.kind === 'multi-ji'), false);
    const boost = overlay.find((item) => item.kind === 'quan-ke-boost');
    assert.ok(boost);
    assert.equal(boost.label, '权科叠加');
  });

  test('Layer 3: 中国夏令时 civil-day 模式起运节气与月柱口径一致', async () => {
    // 1990-05-06 00:30:00 DST (+9) = 1990-05-05 23:30:00 BJ (+8)
    const chart = await calculateBaziPillars({
      year: 1990,
      month: 5,
      day: 6,
      clock: { kind: 'exact', hour: 0, minute: 30, second: 0 },
      applyChinaDst: true,
    }, 'male', { solarTermMode: 'civil-day' });
    assert.equal(chart.basis.civilTimezone, 9);
    assert.equal(chart.pillars.month.ganZhi, '辛巳');

    const fortune = calculateBaziFortune(chart, 'male', { solarTermMode: 'civil-day' });
    assert.equal(fortune.term.name, '芒种');
    assert.ok(fortune.startAge.years >= 9);
  });

  test('Layer 3: split-zi 晚子时分歧提示词与排盘口径一致', async () => {
    const res = await baziIndependent({
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 23, minute: 30, second: 0 } },
      gender: 'male',
      rules: { ziHourMode: 'split-zi', nightZiStemMode: 'current-day' },
      question: '分析命盘',
    });
    assert.ok(res.prompt.text.includes('夜子时不换日/五鼠遁仍从当日日干起时'));
    assert.ok(!res.prompt.text.includes('当前按23:00子初换次日排盘'));
  });

  test('Layer 3: 天罗地网 any-pair 模式传入 target 时只计年月柱而不取时柱', () => {
    const pillars = {
      year: buildPillarFact('甲子', '甲', false),
      month: buildPillarFact('丙辰', '甲', false),
      day: buildPillarFact('甲午', '甲', true),
      hour: buildPillarFact('甲戌', '甲', false),
    };
    const target = buildPillarFact('乙巳', '甲', false);
    const hits = calculateBaziShensha(pillars, undefined, target, { tianLuoMode: 'any-pair' }).entries
      .filter((entry) => entry.name === '天罗地网');
    assert.equal(hits.length, 1);
    assert.ok(hits[0].basis.some((b) => b.pillar === 'month' && b.value === '辰'));

    const hourOnlyTarget = buildPillarFact('乙亥', '甲', false);
    const hourHits = calculateBaziShensha(pillars, undefined, hourOnlyTarget, { tianLuoMode: 'any-pair' }).entries
      .filter((entry) => entry.name === '天罗地网');
    assert.equal(hourHits.length, 0);
  });

  test('Layer 3: 传统派调候库气动静仅收录水/火/首选五行之墓库', async () => {
    // 午月调候首选水，丑为金库且己透干自开，不应混入调候库气动静
    const res = await baziIndependent({
      birth: { year: 1989, month: 6, day: 15, clock: { kind: 'exact', hour: 2, minute: 0, second: 0 } },
      gender: 'male',
      question: '分析调候',
    });
    const storeLine = res.prompt.text.split('\n').find((line) => line.includes('调候库气动静：'));
    if (storeLine) {
      assert.ok(!storeLine.includes('(金'));
      assert.ok(!storeLine.includes('(木'));
    }
  });
});
