import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { chinaDstCivilOffsetAt } from '../birth-time';
import { getSolarTermBoundaries, getSolarTermBoundary } from '../calendar';
import { baziDaySegments } from '../daily-range';
import { getYearSixtyCycle, getVoidBranches, isSheng, isStemHe, type EarthRule } from '../ganzhi-foundation';
import { BEIJING_TIMEZONE_HOURS, createTimezoneOffsetReader, createUtcTimestamp, getBeijingYear as beijingYear, getCivilDateTimeAtFixedOffset, parseIsoTimestamp, shiftUtcTimestampByTimezone } from '../shared/civil-time';
import { buildPillarFact, type BaziPillar, type PillarName } from './pillars';
import { branchFormationGroups, branchesClash, comparePillars, halfGroups, stemElementOf } from './natal-facts';
import { pillarPositions } from './pillar-labels';
import { baziAgeBoundaryLabel, intersectBaziFortuneYear, type calculateBaziFortune } from './fortune';
import { baziAgeWindows, yearsInBaziWindow } from './age-windows';
import { baziBeijingTermCut, baziCycleCuts, baziCycleTransitions, baziFlowAtBeijingInstant, baziFlowYearForPillar,
  baziYearWindow, cycleAt, flowYearAtBeijingInstant, type BaziFlowRules } from './flow-boundaries';
import { annualAgeParts, formatBeijingInterval as baziIntervalText, personalFlowScope, splitTimeWindow as splitBaziWindow } from '../shared/flow-window';
import type { PatternRelationsResult } from './pattern-relations';
import type { UsefulGodResult } from './useful-god';
import { inferFortuneScope, type FortuneScope } from '../../router-model/fortune-scope';
import { lunarYearStartBeijing } from '../lunar-calendar';
import {
  annotateBoundStemClashTags,
  applyBranchFormationAvoidPenalty,
  applyYearCycleInteractions,
  collectNatalBoundStems,
  detectStemCompetition,
  evaluateConflictChainTriggers,
  evaluateNatalInteractions,
  evaluateWuxingAlignment,
  TRIPLE_PUNISH_GROUPS,
  type FortuneSignal,
} from './cycle-signals';

type Pillars = Record<PillarName, BaziPillar>;
type Fortune = ReturnType<typeof calculateBaziFortune>;

export type { FortuneSignal };

export interface CompactFortuneDynamicsInput {
  chart: {
    pillars: Pillars;
    basis: { utcTimestamp: number; timezone?: number; timeZoneId?: string; earthRule?: EarthRule };
    input?: { applyChinaDst?: boolean };
    usefulGod: UsefulGodResult;
  };
  fortune: Fortune;
  patternRelations: PatternRelationsResult;
  question?: string;
  referenceTime?: string | number;
  referenceYear?: number;
  flowRules?: BaziFlowRules;
  timingMode?: FortuneTimingMode;
}

export interface CompactFortuneStep extends FortuneSignal {
  index: number;
  startAge: number;
  endAge: number;
  startYear: number;
  endYear: number;
  isCurrent: boolean;
}

export interface CompactFortuneYear extends FortuneSignal { year: number; span?: string; cycleLabel?: string }
export interface CompactFortuneMonth extends CompactFortuneYear { month: number; termStartNote?: string; annualLabel?: string }
export interface CompactFortuneDay extends CompactFortuneMonth { day: number }

export interface CompactFortuneDynamics {
  scope: FortuneScope;
  omittedPeriods: boolean;
  favorableWuxing: string[];
  unfavorableWuxing: string[];
  dayun: CompactFortuneStep[];
  years: CompactFortuneYear[];
  months: CompactFortuneMonth[];
  days: CompactFortuneDay[];
  bestDayun: CompactFortuneStep[];
  cycleTransitions: Array<{ timestamp: number; fromGanZhi: string; toGanZhi: string }>;
}


/** Keep requested calendar dates fixed while anchoring the annual context to the active pillar year. */
export function annualYearsForCivilScope(scope: FortuneScope, annualYear: number, maxYear = 2100) {
  // 今明两年仍从本派现行年柱补月窗背景；远期或历史月则只用目标月份自己的年份。
  const separateMonths = scope.explicitMonths?.some(({ year }) => year < scope.referenceYear || year > scope.referenceYear + 1);
  const targeted = scope.calendarPeriods || scope.springFestival || separateMonths || scope.focus === 'explicit-years'
    || scope.focus === 'explicit-dates' || (scope.granularity === 'day' && scope.years[0] !== scope.referenceYear);
  if (targeted || annualYear === scope.referenceYear || !scope.years.length) return [...new Set(scope.years)];
  const clamp = (year: number) => Math.min(maxYear, Math.max(1900, year));
  // 背景流年从本派当前流年起排；公历日、月已定位，额外并入原年，不能挤掉中间流年。
  const years = new Set(scope.years.map((_, offset) => clamp(annualYear + offset)));
  for (const point of [...scope.dates, ...scope.months]) years.add(point.year);
  return [...years].sort((a, b) => a - b);
}

export function resolveCompactFortuneWindow(input: Omit<CompactFortuneDynamicsInput, 'patternRelations'>) {
  const { chart, fortune, question = '', referenceTime } = input;
  const parsed = typeof referenceTime === 'string' ? parseIsoTimestamp(referenceTime) : NaN;
  const refTimestamp = typeof referenceTime === 'number' ? referenceTime : Number.isFinite(parsed) ? parsed : Date.now();
  const refYear = input.referenceYear ?? flowYearAtBeijingInstant(refTimestamp, input.flowRules);
  const { timeZoneId, timezone = BEIJING_TIMEZONE_HOURS } = chart.basis;
  const offsetAt = timeZoneId ? createTimezoneOffsetReader(timeZoneId) : (timestamp: number) =>
    chart.input?.applyChinaDst ? chinaDstCivilOffsetAt(timestamp) : timezone;
  const civilAnchor = shiftUtcTimestampByTimezone(refTimestamp, offsetAt(refTimestamp) - BEIJING_TIMEZONE_HOURS);
  const civilYear = beijingYear(civilAnchor);
  const birth = getCivilDateTimeAtFixedOffset(new Date(fortune.birthTimestamp), offsetAt(fortune.birthTimestamp));
  const civilScope = personalFlowScope(
    inferFortuneScope(question, civilYear, civilAnchor, birth.year, input.timingMode),
    getCivilDateTimeAtFixedOffset(new Date(fortune.birthTimestamp), BEIJING_TIMEZONE_HOURS), '北京',
  );
  const scope = { ...civilScope, years: annualYearsForCivilScope(civilScope, refYear) };
  if (scope.dates.length) {
    const years = new Set(scope.years);
    for (const date of scope.dates) {
      const start = createUtcTimestamp(date.year, date.month - 1, date.day, -BEIJING_TIMEZONE_HOURS);
      const window = { startTimestamp: Math.max(start, fortune.birthTimestamp), endTimestamp: start + 86_400_000 };
      if (window.endTimestamp > window.startTimestamp) {
        for (const year of yearsInBaziWindow(window, input.flowRules)) years.add(year);
      }
    }
    scope.years = [...years].sort((a, b) => a - b);
  }
  const full = scope.explicitAgeSystem === 'fullYears';
  const ageWindows = (scope.explicitAges ?? []).flatMap(age =>
    baziAgeWindows(age, full, birth, { timezone, timeZoneId, applyChinaDst: chart.input?.applyChinaDst },
      fortune.birthTimestamp, chart.pillars.year.ganZhi, input.flowRules)
      .map(span => ({ ...span, ageLabel: `${age}${full ? '周岁' : '虚岁'}` })));
  if (scope.explicitAges?.length) {
    scope.reason += full ? '，周岁按出生地公历生日换岁' : `，虚岁按原盘${baziAgeBoundaryLabel(input.flowRules?.yearBoundary)}换岁`;
    scope.years = [...new Set([...scope.explicitYears, ...ageWindows.flatMap(span => yearsInBaziWindow(span, input.flowRules))])].sort((a, b) => a - b);
  }
  return { refTimestamp, scope, ageWindows, birthFlowYear: baziFlowYearForPillar(birth.year, chart.pillars.year.ganZhi) };
}

export function buildCompactFortuneDynamics(input: CompactFortuneDynamicsInput): CompactFortuneDynamics {
  const { chart, fortune, patternRelations } = input;
  const { refTimestamp, scope, ageWindows, birthFlowYear } = resolveCompactFortuneWindow(input);
  const fav = new Set(chart.usefulGod.favorableWuxing);
  const unfav = new Set(chart.usefulGod.unfavorableWuxing);
  const dayMaster = chart.pillars.day.gan;
  const boundStems = collectNatalBoundStems(chart.pillars);

  const evaluate = (
    ganZhi: string,
    pillar = buildPillarFact(ganZhi, dayMaster, false, chart.basis.earthRule),
    includeYearHour = true,
    isAnnualOrCycle = false,
    isCycle = false,
  ): FortuneSignal => {
    const { tag, score } = evaluateWuxingAlignment(pillar, fav, unfav);
    const chain = evaluateConflictChainTriggers(pillar, patternRelations.conflictChains);
    const clashTags = evaluateNatalInteractions(pillar, chart.pillars, fav, unfav, includeYearHour, isAnnualOrCycle, isCycle);
    const signal: FortuneSignal = {
      ganZhi,
      ...(pillar.tenGod && pillar.tenGod !== '日主' ? { tenGod: pillar.tenGod } : {}),
      wuxingTag: tag,
      favorableScore: score + (chain.triggersRemedy ? 1.5 : 0) - (chain.triggersPathogen ? 1.5 : 0),
      ...chain, clashTags,
    };
    applyBranchFormationAvoidPenalty(signal, pillar, fav, unfav);
    return signal;
  };

  // 各步换运和年界独立，十年运程可能与十一条流年相交。
  const dayun = fortune.cycles.map((cycle): CompactFortuneStep => {
    const startYear = flowYearAtBeijingInstant(cycle.startTimestamp, input.flowRules);
    const endYear = flowYearAtBeijingInstant(cycle.endTimestamp - 1, input.flowRules);
    const startAge = Math.max(1, startYear - birthFlowYear + 1);
    const endAge = Math.max(1, endYear - birthFlowYear + 1);
    const isCurrent = cycle.startTimestamp <= refTimestamp && refTimestamp < cycle.endTimestamp;
    const { ganZhi, ...signal } = evaluate(cycle.ganZhi, cycle.pillar, true, true, true);
    signal.clashTags = annotateBoundStemClashTags(cycle.pillar, chart.pillars, boundStems, fav, unfav, signal.clashTags);
    const cycleStemComp = detectStemCompetition(
      pillarPositions.map((pos) => ({ label: pos, stem: chart.pillars[pos].gan })),
      cycle.pillar.gan,
      '大运',
      fav,
    );
    for (const hit of cycleStemComp) signal.clashTags.push(hit.text);
    return { index: cycle.index, ganZhi, startAge, endAge, startYear, endYear, isCurrent, ...signal };
  });

  const dmElement = chart.pillars.day.stemElement;
  const hasBranchSameQi = pillarPositions.some((pos) =>
    chart.pillars[pos].hiddenStems.some((h) => stemElementOf(h.stem) === dmElement),
  );
  const soleVisibleSupport = chart.usefulGod.tradeoffAnalysis?.followEdgeAssessment?.kind === '扶抑近从边界' && !hasBranchSameQi
    ? (() => {
        const supports = (['year', 'month', 'hour'] as const)
          .map((pos) => chart.pillars[pos])
          .filter((p) => p.tenGod === '正印' || p.tenGod === '偏印' || p.tenGod === '比肩' || p.tenGod === '劫财');
        return supports.length === 1 ? supports[0]! : undefined;
      })()
    : undefined;
  const dayVoids = new Set<string>(getVoidBranches(chart.pillars.day.ganZhi));

  // 岁运、节月、流日均取北京时间半开区间。边界由年法、节法、子时法与个人交运各自决定。
  const { yearBoundary, solarTermMode } = input.flowRules ?? {};
  const cycleCuts = baziCycleCuts(fortune.cycles);
  const lastEnd = fortune.cycles.at(-1)!.endTimestamp;
  let omittedPeriods = ageWindows.some(window => window.endTimestamp > lastEnd)
    || Boolean(scope.explicitAges?.length && !ageWindows.length);
  const clip = (start: number, end: number) => {
    const startTimestamp = Math.max(start, fortune.birthTimestamp);
    const endTimestamp = Math.min(end, lastEnd);
    if (start !== startTimestamp || end !== endTimestamp) omittedPeriods = true;
    return { startTimestamp, endTimestamp };
  };
  const yearWindows = scope.years.flatMap(year => {
    const interval = intersectBaziFortuneYear(year, [fortune], yearBoundary, solarTermMode);
    if (!interval) { omittedPeriods = true; return []; }
    return annualAgeParts({ year, ...interval }, ageWindows, !scope.explicitAges?.length || scope.explicitYears.includes(year));
  });
  const annualSlices = yearWindows.flatMap(window => {
    const full = baziYearWindow(window.year, window.year + 1, input.flowRules);
    return splitBaziWindow(window, cycleCuts).map(segment => ({
      year: window.year,
      coveringCycle: cycleAt(fortune.cycles, segment.startTimestamp),
      span: !window.ageLabel && segment.startTimestamp === full.startTimestamp && segment.endTimestamp === full.endTimestamp
        ? '' : window.ageLabel + baziIntervalText(segment),
    }));
  });
  const years = annualSlices.map(({ year, coveringCycle, span }): CompactFortuneYear => {
    const yearGz = getYearSixtyCycle(year);
    const yearPillar = buildPillarFact(yearGz, dayMaster, false, chart.basis.earthRule);
    const base = evaluate(yearGz, yearPillar, true, true);
    base.clashTags = annotateBoundStemClashTags(yearPillar, chart.pillars, boundStems, fav, unfav, base.clashTags);
    if (dayVoids.has(yearPillar.zhi) && !base.clashTags.includes('日空')) base.clashTags.push('日空');
    if (soleVisibleSupport && isStemHe(yearPillar.gan, soleVisibleSupport.gan)) {
      const godLabel = soleVisibleSupport.tenGod.includes('印') ? '印' : '比';
      base.clashTags.push(`合去唯${godLabel}(辨假从)`);
    }
    if (coveringCycle) {
      applyYearCycleInteractions(base, yearPillar, coveringCycle.pillar, coveringCycle.ganZhi, chart.pillars, fav, unfav);
      // 岁运可以自带原局未透的印星。喜比与忌比只作取用条件，不能据此反推强弱。
      const favorsCompanion = fav.has(dmElement) && !unfav.has(dmElement);
      const avoidsCompanion = unfav.has(dmElement) && !fav.has(dmElement);
      const supports = (element: string) => element === dmElement || isSheng(element, dmElement);
      let supportDelta = 0;
      let drainDelta = 0;
      for (const p of [coveringCycle.pillar, yearPillar]) {
        const stemW = 1;
        const branchW = 1.5;
        if (supports(p.stemElement)) supportDelta += stemW;
        else drainDelta += stemW;
        if (supports(p.branchElement)) supportDelta += branchW;
        else drainDelta += branchW;
      }
      if (favorsCompanion && supportDelta - drainDelta >= 2) {
        base.clashTags.push('岁运印比重助');
      } else if (avoidsCompanion && drainDelta - supportDelta >= 2) {
        base.clashTags.push('岁运克泄耗偏重');
      }
    }
    const yearStemComp = detectStemCompetition(
      [
        ...pillarPositions.map((pos) => ({ label: pos, stem: chart.pillars[pos].gan })),
        ...(coveringCycle ? [{ label: 'dayun', stem: coveringCycle.pillar.gan }] : []),
      ],
      yearPillar.gan,
      '流年',
      fav,
    );
    for (const hit of yearStemComp) {
      if (!base.clashTags.includes(hit.text)) base.clashTags.push(hit.text);
    }
    return { year, span, cycleLabel: coveringCycle ? `运${coveringCycle.ganZhi}` : '未起运', ...base };
  });

  const cycleTransitions = baziCycleTransitions(fortune.cycles, yearWindows).map(({ previous, current }) =>
    ({ timestamp: current.startTimestamp, fromGanZhi: previous.ganZhi, toGanZhi: current.ganZhi }));

  const isAutoSingleYearMonths = !scope.months.length
    && scope.focus === 'explicit-years'
    && scope.explicitYears.length === 1
    && scope.explicitYears[0] !== scope.referenceYear;
  const effectiveMonths = scope.months.length
    ? scope.months
    : (isAutoSingleYearMonths ? Array.from({ length: 12 }, (_, idx) => ({ year: scope.explicitYears[0]!, month: idx + 1 })) : []);
  const festival = scope.springFestival;
  const festivalStart = festival ? lunarYearStartBeijing(festival.year) : undefined;
  const midnight = (year: number, month: number, day = 1) => createUtcTimestamp(year, month - 1, day, -BEIJING_TIMEZONE_HOURS);
  const monthSegments = effectiveMonths.flatMap(({ year, month }) => {
    const from = Math.max(midnight(year, month), festival?.side === 'after' && festivalStart !== undefined ? festivalStart : -Infinity);
    const until = Math.min(midnight(year, month + 1), festival?.side === 'before' && festivalStart !== undefined ? festivalStart : Infinity);
    if (from >= until) return [];
    const jie = baziBeijingTermCut(getSolarTermBoundary(year, month * 2 - 1).utcTimestamp, input.flowRules);
    const annual = baziYearWindow(year, year + 1, input.flowRules);
    const cuts = [jie, annual.startTimestamp, annual.endTimestamp, ...cycleCuts];
    const ranges = scope.calendarPeriods?.ranges.map(({ start, end }) => ({
      first: Math.max(from, midnight(start.year, start.month, start.day)),
      last: Math.min(until, midnight(end.year, end.month, end.day + 1)),
    })) ?? [{ first: from, last: until }];
    return ranges.flatMap(({ first, last }) => first >= last ? [] :
      splitBaziWindow(clip(first, last), cuts).map(part => ({ year, month, ...part })));
  });
  const months = monthSegments.map((part): CompactFortuneMonth => {
    const { year, month, startTimestamp } = part;
    // 起寅仍依立春节年，参与刑合的流年依所选年界，两者不可混用。
    const { termTs, month: mgz, flowYear: annualYear, year: fyGz } = baziFlowAtBeijingInstant(startTimestamp, input.flowRules);
    const mp = buildPillarFact(mgz, dayMaster, false, chart.basis.earthRule);
    const base = evaluate(mgz, mp, true, true, false);
    const fyPillar = buildPillarFact(fyGz, dayMaster, false, chart.basis.earthRule);
    const activeJie = getSolarTermBoundaries(termTs, 'jie').active;
    const termStartNote = activeJie
      ? (() => {
          const c = getCivilDateTimeAtFixedOffset(new Date(activeJie.utcTimestamp), BEIJING_TIMEZONE_HOURS);
          return `${c.month}/${c.day}${activeJie.term.getName()}`;
        })()
      : undefined;
    const coveringCycle = cycleAt(fortune.cycles, startTimestamp);
    const natalBranchesOnly = new Set(pillarPositions.map((p) => chart.pillars[p].zhi));
    const natalAndFlow = new Set([...natalBranchesOnly, fyPillar.zhi, ...(coveringCycle ? [coveringCycle.pillar.zhi] : [])]);
    const combinedMonth = new Set([...natalAndFlow, mp.zhi]);
    const yearMonthRels: string[] = [];
    const annualLabel = `流年${annualYear}${fyGz}`;
    const fyRels = comparePillars(mp, fyPillar);
    const hasTKDChongFy = fyRels.some((r) => r.kind === 'tiankediChong');
    const hasTriplePunishOn = (b1: string, b2: string) => TRIPLE_PUNISH_GROUPS.some((tp) =>
      tp.members.includes(b1) && tp.members.includes(b2) && tp.members.every((b) => combinedMonth.has(b)));
    const fyHasXing = fyRels.some((r) => r.kind === 'xing');
    for (const rel of fyRels) {
      if (rel.kind === 'tiankediChong') yearMonthRels.push(fyHasXing && !hasTriplePunishOn(mp.zhi, fyPillar.zhi) ? `天克地冲兼刑流年${fyGz}(岁破)` : `天克地冲流年${fyGz}(岁破)`);
      else if (rel.kind === 'liuchong' && !hasTKDChongFy) yearMonthRels.push(`冲流年${fyGz}(岁破)`);
      else if (rel.kind === 'fuyin') yearMonthRels.push(`伏吟流年${fyGz}`);
      else if (rel.kind === 'xing' && !hasTKDChongFy && !hasTriplePunishOn(mp.zhi, fyPillar.zhi)) yearMonthRels.push(`刑流年${fyGz}`);
      else if (rel.kind === 'tianchong' && !hasTKDChongFy) yearMonthRels.push(`干冲流年${fyGz}`);
      else if (rel.kind === 'tianhe') yearMonthRels.push(`干合流年${fyGz}`);
      else if (rel.kind === 'liuhe') yearMonthRels.push(`合流年${fyGz}`);
      else if (rel.kind === 'liuhai') yearMonthRels.push(`害流年${fyGz}`);
    }
    if (coveringCycle) {
      const cycleRels = comparePillars(mp, coveringCycle.pillar);
      const hasTKDChongCycle = cycleRels.some((r) => r.kind === 'tiankediChong');
      for (const rel of cycleRels) {
        if (rel.kind === 'tiankediChong') yearMonthRels.push(`天克地冲运${coveringCycle.ganZhi}`);
        else if (rel.kind === 'liuchong' && !hasTKDChongCycle) yearMonthRels.push(`冲运${coveringCycle.ganZhi}`);
        else if (rel.kind === 'fuyin') yearMonthRels.push(`伏吟运${coveringCycle.ganZhi}`);
        else if (rel.kind === 'xing' && !hasTKDChongCycle && !hasTriplePunishOn(mp.zhi, coveringCycle.pillar.zhi)) yearMonthRels.push(`刑运${coveringCycle.ganZhi}`);
        else if (rel.kind === 'tianchong' && !hasTKDChongCycle) yearMonthRels.push(`干冲运${coveringCycle.ganZhi}`);
        else if (rel.kind === 'tianhe') yearMonthRels.push(`干合运${coveringCycle.ganZhi}`);
        else if (rel.kind === 'liuhe') yearMonthRels.push(`合运${coveringCycle.ganZhi}`);
        else if (rel.kind === 'liuhai') yearMonthRels.push(`害运${coveringCycle.ganZhi}`);
      }
    }
    const formedMonthEls = new Set<string>();
    for (const group of branchFormationGroups) {
      const members = [...group.members];
      if (members.includes(mp.zhi) && !members.every((b) => natalBranchesOnly.has(b)) && members.every((b) => combinedMonth.has(b))) {
        const sense = fav.has(group.element) ? '喜' : unfav.has(group.element) ? '忌' : '';
        const prefix = members.every((b) => natalAndFlow.has(b)) ? '引动' : '';
        yearMonthRels.push(`${prefix}${group.members}${group.name}${sense}${group.element}`);
        formedMonthEls.add(group.element);
        base.clashTags = base.clashTags.filter((tag) =>
          !(tag.includes(`半合${group.element}`) || tag.includes(`半合喜${group.element}`) || tag.includes(`半合忌${group.element}`))
          && !(prefix && tag.startsWith(`${group.members}${group.name}`)));
      }
    }
    for (const half of halfGroups) {
      if (formedMonthEls.has(half.element)) continue;
      if (mp.zhi !== fyPillar.zhi && half.members.includes(mp.zhi) && half.members.includes(fyPillar.zhi)) {
        const sense = fav.has(half.element) ? '喜' : unfav.has(half.element) ? '忌' : '';
        yearMonthRels.push(`${half.members}半合${sense}${half.element}(合流年)`);
      } else if (coveringCycle && mp.zhi !== coveringCycle.pillar.zhi && half.members.includes(mp.zhi) && half.members.includes(coveringCycle.pillar.zhi)) {
        const sense = fav.has(half.element) ? '喜' : unfav.has(half.element) ? '忌' : '';
        yearMonthRels.push(`${half.members}半合${sense}${half.element}(合运)`);
      }
    }
    const monthPriorityRels: string[] = [];
    const allFourTreasuries = ['辰', '戌', '丑', '未'];
    if (allFourTreasuries.includes(mp.zhi) && !allFourTreasuries.every((b) => natalAndFlow.has(b)) && allFourTreasuries.every((b) => combinedMonth.has(b))) {
      monthPriorityRels.push('辰戌丑未四库齐冲（土库激荡/根基变动）');
    }
    for (const tp of TRIPLE_PUNISH_GROUPS) {
      if (tp.members.includes(mp.zhi) && !tp.members.every((b) => natalAndFlow.has(b)) && tp.members.every((b) => combinedMonth.has(b))) {
        monthPriorityRels.push(tp.label);
      }
    }
    for (const group of branchFormationGroups) {
      const members = [...group.members];
      if (!members.every((b) => natalBranchesOnly.has(b)) && members.every((b) => natalAndFlow.has(b)) && members.some((b) => branchesClash(mp.zhi, b))) {
        monthPriorityRels.push(`冲破${group.members}${group.name}`);
      }
    }
    if (dayVoids.has(mp.zhi)) monthPriorityRels.push('日空');
    const monthStemComp = detectStemCompetition(
      [
        ...pillarPositions.map((p) => ({ label: p, stem: chart.pillars[p].gan })),
        { label: 'year', stem: fyPillar.gan },
        ...(coveringCycle ? [{ label: 'dayun', stem: coveringCycle.pillar.gan }] : []),
      ],
      mp.gan,
      '流月',
      fav,
    );
    for (const hit of monthStemComp) monthPriorityRels.push(hit.text);
    base.clashTags = annotateBoundStemClashTags(mp, chart.pillars, boundStems, fav, unfav, base.clashTags);
    const natalHourTags = base.clashTags.filter((t) => /时|日/.test(t));
    const hasHighTierMulti = monthPriorityRels.some((t) => /三刑|四库齐冲|三会/u.test(t))
      || yearMonthRels.some((t) => /三刑|三会/u.test(t));
    const rawMerged = [...new Set([...monthPriorityRels, ...yearMonthRels, ...natalHourTags, ...base.clashTags])];
    const prunedMerged = hasHighTierMulti
      ? rawMerged.filter((t) => !/^(?:刑[年月日时](?:\(缺[^)]+\))?|害[年月日时]|同支[年月日时])$/u.test(t))
      : rawMerged;
    base.clashTags = prunedMerged;
    applyBranchFormationAvoidPenalty(base, mp, fav, unfav);
    return { year, month, span: baziIntervalText(part), cycleLabel: coveringCycle ? `运${coveringCycle.ganZhi}` : '未起运',
      annualLabel, ...(termStartNote ? { termStartNote } : {}), ...base };
  });

  const days = scope.dates.flatMap(({ year, month, day }) => {
    const parts = baziDaySegments({ year, month, day }, input.flowRules, fortune.birthTimestamp, lastEnd);
    omittedPeriods ||= parts.some(p => !p.covered);
    return parts.filter(p => p.covered).map(({ ganZhi, span }) => {
      const evaluated = evaluate(ganZhi, undefined, true, true);
      const dayComp = detectStemCompetition(
        pillarPositions.map((p) => ({ label: p, stem: chart.pillars[p].gan })),
        ganZhi[0]!,
        '日干',
        fav,
      );
      for (const hit of dayComp) evaluated.clashTags.push(hit.text);
      return { year, month, day, span, ...evaluated };
    });
  });

  const bestDayun = dayun.filter((step) => step.favorableScore > 0)
    .sort((a, b) => b.favorableScore - a.favorableScore || a.index - b.index).slice(0, 2);
  return { scope, omittedPeriods, favorableWuxing: [...chart.usefulGod.favorableWuxing], unfavorableWuxing: [...chart.usefulGod.unfavorableWuxing], dayun, years, months, days, bestDayun, cycleTransitions };
}
