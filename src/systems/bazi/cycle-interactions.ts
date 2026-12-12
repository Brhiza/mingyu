import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { resolveChinaDstCandidateClock } from '../birth-time';
import { getNoonGregorianDaySixtyCycle, getSolarTermBoundaries, getSolarTermPillarsAt } from '../calendar';
import { getYearMonthGanZhi, getYearSixtyCycle, getVoidBranches, isStemHe, type EarthRule } from '../ganzhi-foundation';
import { BEIJING_TIMEZONE_HOURS, createTimezoneOffsetReader, getCivilDateTimeAtFixedOffset, HOUR_MS, parseIsoTimestamp } from '../shared/civil-time';
import { buildPillarFact, type BaziPillar, type PillarName } from './pillars';
import { branchFormationGroups, branchesClash, comparePillars, halfGroups, stemElementOf } from './natal-facts';
import { pillarPositions } from './pillar-labels';
import type { calculateBaziFortune } from './fortune';
import type { PatternRelationsResult } from './pattern-relations';
import type { UsefulGodResult } from './useful-god';
import { inferFortuneScope, type FortuneScope } from '../../router-model/fortune-scope';
import {
  annotateBoundStemClashTags,
  applyBranchFormationAvoidPenalty,
  applyYearCycleInteractions,
  collectNatalBoundStems,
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

export interface CompactFortuneYear extends FortuneSignal { year: number }
export interface CompactFortuneMonth extends CompactFortuneYear { month: number; termStartNote?: string }
export interface CompactFortuneDay extends CompactFortuneMonth { day: number }

export interface CompactFortuneDynamics {
  scope: FortuneScope;
  favorableWuxing: string[];
  unfavorableWuxing: string[];
  dayun: CompactFortuneStep[];
  years: CompactFortuneYear[];
  months: CompactFortuneMonth[];
  days: CompactFortuneDay[];
  bestDayun: CompactFortuneStep[];
  cycleTransitions: Array<{ year: number; month: number; fromGanZhi: string; toGanZhi: string }>;
}

const BEIJING_OFFSET_MS = BEIJING_TIMEZONE_HOURS * HOUR_MS;
const getGregorianMidMonthGanZhi = (year: number, month: number) =>
  month === 1 ? getYearMonthGanZhi(year - 1, 11) : getYearMonthGanZhi(year, month - 2);
const beijingYear = (timestamp: number) => new Date(timestamp + BEIJING_OFFSET_MS).getUTCFullYear();

/** Keep requested calendar dates fixed while anchoring the annual context to the active pillar year. */
export function annualYearsForCivilScope(scope: FortuneScope, annualYear: number, maxYear = 2100) {
  const targeted = scope.focus === 'explicit-years' || scope.focus === 'explicit-dates' || scope.focus === 'full-month-days';
  if (targeted || annualYear === scope.referenceYear || !scope.years.length) return [...new Set(scope.years)];
  const clamp = (year: number) => Math.min(maxYear, Math.max(1900, year));
  const monthYears = scope.months.map(({ year }) => year);
  const thirdYear = clamp(scope.referenceYear + 2);
  const context = scope.focus === 'month-term'
    ? [scope.referenceYear, clamp(scope.referenceYear + 1),
      ...(scope.years.includes(thirdYear) && !monthYears.includes(thirdYear) ? [thirdYear] : [])]
    : scope.years;
  const years = context.map((year) => clamp(annualYear + year - scope.referenceYear));
  return [...new Set([...years, ...monthYears, ...scope.dates.map(({ year }) => year)])].sort((a, b) => a - b);
}

export function resolveCompactFortuneWindow(input: Omit<CompactFortuneDynamicsInput, 'patternRelations'>) {
  const { chart, fortune, question = '', referenceTime } = input;
  const parsed = typeof referenceTime === 'string' ? parseIsoTimestamp(referenceTime) : NaN;
  const refTimestamp = typeof referenceTime === 'number' ? referenceTime : Number.isFinite(parsed) ? parsed : Date.now();
  const refYear = input.referenceYear ?? getSolarTermPillarsAt(refTimestamp).solarTermYear;
  const { timeZoneId, timezone = BEIJING_TIMEZONE_HOURS } = chart.basis;
  const offsetAt = timeZoneId ? createTimezoneOffsetReader(timeZoneId) : (timestamp: number) =>
    chart.input?.applyChinaDst && resolveChinaDstCandidateClock(timestamp).usedChinaDstCorrection ? 9 : timezone;
  const civilAnchor = refTimestamp + (offsetAt(refTimestamp) - BEIJING_TIMEZONE_HOURS) * HOUR_MS;
  const civilYear = beijingYear(civilAnchor);
  const civilBirthYear = new Date(fortune.birthTimestamp + offsetAt(fortune.birthTimestamp) * HOUR_MS).getUTCFullYear();
  const civilScope = inferFortuneScope(question, civilYear, civilAnchor, civilBirthYear, input.timingMode);
  const scope = { ...civilScope, years: annualYearsForCivilScope(civilScope, refYear) };
  return { refTimestamp, scope };
}

export function buildCompactFortuneDynamics(input: CompactFortuneDynamicsInput): CompactFortuneDynamics {
  const { chart, fortune, patternRelations } = input;
  const { refTimestamp, scope } = resolveCompactFortuneWindow(input);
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

  const currentIdx = fortune.cycles.findIndex((cycle) => cycle.startTimestamp <= refTimestamp && refTimestamp < cycle.endTimestamp);
  const dayunLimit = currentIdx >= 8 ? Math.min(fortune.cycles.length, currentIdx + 2) : 8;
  const dayun = fortune.cycles.slice(0, dayunLimit).map((cycle): CompactFortuneStep => {
    const startYear = beijingYear(cycle.startTimestamp);
    const endYear = beijingYear(cycle.endTimestamp);
    const startAge = fortune.startAge.years + cycle.index * 10;
    const isCurrent = cycle.startTimestamp <= refTimestamp && refTimestamp < cycle.endTimestamp;
    const isCurrentOrNext = isCurrent || (currentIdx >= 0 && cycle.index === currentIdx + 1);
    const { ganZhi, ...signal } = evaluate(cycle.ganZhi, cycle.pillar, true, isCurrentOrNext, true);
    signal.clashTags = annotateBoundStemClashTags(cycle.pillar, chart.pillars, boundStems, fav, unfav, signal.clashTags);
    return { index: cycle.index, ganZhi, startAge, endAge: startAge + 9, startYear, endYear, isCurrent, ...signal };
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

  const years = scope.years.map((year): CompactFortuneYear => {
    const yearGz = getYearSixtyCycle(year);
    const yearPillar = buildPillarFact(yearGz, dayMaster, false, chart.basis.earthRule);
    const base = evaluate(yearGz, yearPillar, true, true);
    base.clashTags = annotateBoundStemClashTags(yearPillar, chart.pillars, boundStems, fav, unfav, base.clashTags);
    if (dayVoids.has(yearPillar.zhi) && !base.clashTags.includes('日空')) base.clashTags.push('日空');
    if (soleVisibleSupport && isStemHe(yearPillar.gan, soleVisibleSupport.gan)) {
      const godLabel = soleVisibleSupport.tenGod.includes('印') ? '印' : '比';
      base.clashTags.push(`合去唯${godLabel}(辨假从)`);
    }
    const midTs = Date.UTC(year, 5, 15);
    const coveringCycle = fortune.cycles.find((c) => c.startTimestamp <= midTs && midTs < c.endTimestamp);
    if (coveringCycle) {
      applyYearCycleInteractions(base, yearPillar, coveringCycle.pillar, coveringCycle.ganZhi, chart.pillars, fav, unfav);
      const isWeak = fav.has(dmElement) && !unfav.has(dmElement);
      const isStrong = unfav.has(dmElement) && !fav.has(dmElement);
      const supportEls = new Set([dmElement, ...pillarPositions.map((p) => chart.pillars[p]).filter((p) => p.tenGod.includes('印')).map((p) => p.stemElement)]);
      let supportDelta = 0;
      let drainDelta = 0;
      for (const p of [coveringCycle.pillar, yearPillar]) {
        const stemW = 1;
        const branchW = 1.5;
        if (supportEls.has(p.stemElement)) supportDelta += stemW;
        else drainDelta += stemW;
        if (supportEls.has(p.branchElement)) supportDelta += branchW;
        else drainDelta += branchW;
      }
      if (isWeak && supportDelta - drainDelta >= 2) {
        base.clashTags.push('岁运印比重助');
      } else if (isStrong && drainDelta - supportDelta >= 2) {
        base.clashTags.push('岁运重泄');
      }
    }
    return { year, ...base };
  });

  const cycleTransitions: CompactFortuneDynamics['cycleTransitions'] = [];
  if (years.length) {
    const minTs = Date.UTC(years[0]!.year, 0, 1);
    const maxTs = Date.UTC(years.at(-1)!.year, 11, 31, 23, 59, 59);
    for (let i = 1; i < fortune.cycles.length; i++) {
      const c = fortune.cycles[i]!;
      if (c.startTimestamp >= minTs && c.startTimestamp <= maxTs) {
        const d = new Date(c.startTimestamp + BEIJING_OFFSET_MS);
        cycleTransitions.push({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, fromGanZhi: fortune.cycles[i - 1]!.ganZhi, toGanZhi: c.ganZhi });
      }
    }
  }

  const isAutoSingleYearMonths = !scope.months.length
    && scope.focus === 'explicit-years'
    && scope.explicitYears.length === 1
    && scope.explicitYears[0] !== scope.referenceYear;
  const effectiveMonths = scope.months.length
    ? scope.months
    : (isAutoSingleYearMonths ? Array.from({ length: 12 }, (_, idx) => ({ year: scope.explicitYears[0]!, month: idx + 1 })) : []);
  const allMonths = effectiveMonths.map(({ year, month }): CompactFortuneMonth => {
    const mgz = getGregorianMidMonthGanZhi(year, month);
    const mp = buildPillarFact(mgz, dayMaster, false, chart.basis.earthRule);
    const base = evaluate(mgz, mp, true, true, false);
    const solarYear = month === 1 ? year - 1 : year;
    const fyGz = getYearSixtyCycle(solarYear);
    const fyPillar = buildPillarFact(fyGz, dayMaster, false, chart.basis.earthRule);
    const cycleMidTs = Date.UTC(year, month - 1, 15);
    const activeJie = getSolarTermBoundaries(cycleMidTs, 'jie').active;
    const termStartNote = activeJie
      ? (() => {
          const c = getCivilDateTimeAtFixedOffset(new Date(activeJie.utcTimestamp), BEIJING_TIMEZONE_HOURS);
          return `${c.month}/${c.day}${activeJie.term.getName()}`;
        })()
      : undefined;
    const coveringCycle = fortune.cycles.find((c) => c.startTimestamp <= cycleMidTs && cycleMidTs < c.endTimestamp);
    const natalBranchesOnly = new Set(pillarPositions.map((p) => chart.pillars[p].zhi));
    const natalAndFlow = new Set([...natalBranchesOnly, fyPillar.zhi, ...(coveringCycle ? [coveringCycle.pillar.zhi] : [])]);
    const combinedMonth = new Set([...natalAndFlow, mp.zhi]);
    const yearMonthRels: string[] = [];
    if (month === 1) yearMonthRels.push(`属${solarYear}腊月`);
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
          !new RegExp(`半合[喜忌]?${group.element}`).test(tag)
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
    const stemHePool = [
      ...pillarPositions.map((p) => chart.pillars[p].gan),
      fyPillar.gan,
      ...(coveringCycle ? [coveringCycle.pillar.gan] : []),
    ].filter((s) => isStemHe(s, mp.gan));
    const stemCounts = new Map<string, number>();
    for (const s of stemHePool) stemCounts.set(s, (stemCounts.get(s) ?? 0) + 1);
    for (const [s, count] of stemCounts) {
      if (count >= 2) {
        const sEl = stemElementOf(s);
        monthPriorityRels.push(`两${s}争合流月${mp.gan}${fav.has(sEl) ? `(合绊喜${sEl})` : ''}`);
      }
    }
    base.clashTags = annotateBoundStemClashTags(mp, chart.pillars, boundStems, fav, unfav, base.clashTags);
    const natalHourTags = base.clashTags.filter((t) => /时|日/.test(t));
    const hasHighTierMulti = monthPriorityRels.some((t) => /三刑|四库齐冲|三会/u.test(t))
      || yearMonthRels.some((t) => /三刑|三会/u.test(t));
    const rawMerged = [...new Set([...monthPriorityRels, ...yearMonthRels, ...natalHourTags, ...base.clashTags])];
    const prunedMerged = hasHighTierMulti
      ? rawMerged.filter((t) => !/^(?:刑[年月日时](?:\(缺[^)]+\))?|害[年月日时]|同支[年月日时])$/u.test(t))
      : rawMerged;
    base.clashTags = prunedMerged.slice(0, 8);
    applyBranchFormationAvoidPenalty(base, mp, fav, unfav);
    return { year, month, ...(termStartNote ? { termStartNote } : {}), ...base };
  });

  const months = isAutoSingleYearMonths
    ? allMonths
        .map((m) => ({ m, priority: m.clashTags.length * 3 + Math.abs(m.favorableScore) + (m.triggersPathogen || m.triggersRemedy ? 2 : 0) }))
        .sort((a, b) => b.priority - a.priority || a.m.month - b.m.month)
        .slice(0, 4)
        .map((x) => x.m)
        .sort((a, b) => a.month - b.month)
    : allMonths;
  const days = scope.dates.map(({ year, month, day }) => {
    const res = evaluate(getNoonGregorianDaySixtyCycle(year, month, day), undefined, true, true);
    return { year, month, day, ...res, clashTags: res.clashTags.slice(0, 4) };
  });

  const bestDayun = dayun.filter((step) => step.favorableScore > 0)
    .sort((a, b) => b.favorableScore - a.favorableScore || a.index - b.index).slice(0, 2);
  return { scope, favorableWuxing: [...chart.usefulGod.favorableWuxing], unfavorableWuxing: [...chart.usefulGod.unfavorableWuxing], dayun, years, months, days, bestDayun, cycleTransitions };
}
