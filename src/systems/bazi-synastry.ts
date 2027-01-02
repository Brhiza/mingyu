import { pillarPositions as positions } from './bazi/pillar-labels';
import { synastryYearIntervals, synastryYearSignals, synastryYearWindow } from './bazi-synastry-signals';
import tables from './bazi/data/bazi-synastry-tables.json';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import type { z } from 'zod';
import type { baziSynastryIndependentInput } from '../schemas/birth';
import type { RuntimeContext } from '../core/runtime-context';
import { resolveBaziRules } from './defaults';
import { calculateBaziPillars } from './bazi/pillars';
import { calculateBaziFortune, locateBaziFortune } from './bazi/fortune';
import { branchFormationGroups, comparePillars } from './bazi/natal-facts';
import { detectStemCompetition } from './bazi/cycle-signals';
import { buildBaziCompatibility, summarizeUsefulGodCoverage } from './bazi/compatibility';
import { calculateUnknownBaziTime, resolveUnknownBaziSegments } from './bazi/unknown-time';
import { formatCivilDateTime, parseIsoTimestamp } from './shared/civil-time';
import { aggregateBaziCompatibility } from './bazi/compatibility-aggregate';
import { determineUsefulGod } from './bazi/useful-god';
import { buildDirectionCoverage, buildUsefulGodCoverage, evaluateSpousePalaceDeep, evaluateUsefulGodComplementarity } from './bazi/direction-coverage';
import { buildBaziSynastryBalance, classifyGanZhi, type BaziSynastryBalanceResult } from './bazi/synastry-balance';
import { civilYmdFromIso, computeExactAge } from './minor-guard';
import { lunarBirthToCivilDate } from './lunar-birth-date';
import { natalCivilDay } from './shared/natal-age';
import { renderBaziSynastryPrompt } from './bazi-synastry-prompt';

export { buildBaziSynastryBalance, type BaziSynastryBalanceResult };

type Input = z.infer<typeof baziSynastryIndependentInput>;
type Source = Pick<Input, 'person1' | 'person2' | 'relationship' | 'referenceTime' | 'syncYears' | 'compareCandidates' | 'comparisonPage' | 'rules'>;

async function buildData(input: Source, context?: RuntimeContext) {
  const unselected = [input.person1, input.person2].some((person) => person.clock.kind !== 'exact' && person.candidateIndex === undefined);
  const source = {
    person1: input.person1,
    person2: input.person2,
    relationship: input.relationship ?? 'general' as const,
    ...(input.referenceTime ? { referenceTime: input.referenceTime } : {}),
    ...(input.syncYears ? { syncYears: input.syncYears } : {}),
    ...(input.rules ? { rules: input.rules } : {}),
    ...(input.compareCandidates || unselected || input.comparisonPage ? { compareCandidates: true } : {}),
    ...(input.comparisonPage ? { comparisonPage: input.comparisonPage } : {}),
  };
  const rules = resolveBaziRules(source.rules);
  const segmentInput = (person: Input['person1']) => {
    const { name: _name, candidateIndex: _candidate, gender: _gender, clock, ...birth } = person;
    return { ...birth, ...(clock.kind === 'shichen' ? { shichenIndex: clock.index } : {}) };
  };
  let firstSegments: Awaited<ReturnType<typeof resolveUnknownBaziSegments>> | undefined;
  let secondSegments: typeof firstSegments;
  if (context?.checkCandidatePairs && source.compareCandidates && source.person1.clock.kind !== 'exact' && source.person2.clock.kind !== 'exact') {
    [firstSegments, secondSegments] = await Promise.all([
      resolveUnknownBaziSegments(segmentInput(source.person1), rules),
      resolveUnknownBaziSegments(segmentInput(source.person2), rules),
    ]);
    context.checkCandidatePairs(firstSegments.states.length, secondSegments.states.length);
  }
  const calculatePerson = async (person: Input['person1'], prepared?: typeof firstSegments) => {
    const { name: _name, candidateIndex, gender, ...birth } = person;
    if (birth.clock.kind === 'exact') {
      const baseChart = await calculateBaziPillars({ ...birth, clock: birth.clock }, gender, rules, context?.staticDataset);
      const chart = { ...baseChart, usefulGod: determineUsefulGod(baseChart), candidate: null };
      const fortune = gender ? calculateBaziFortune(chart, gender, rules) : null;
      const located = source.referenceTime && fortune
        ? locateBaziFortune(chart, fortune, parseIsoTimestamp(source.referenceTime), rules)
        : null;
      return { chart, exactChart: chart, fortune, located, gender, variants: [{ index: null, pillars: chart.pillars }], candidates: [] };
    }
    const { clock: _clock, ...day } = birth;
    const range = await calculateUnknownBaziTime(segmentInput(person), gender, context?.staticDataset, rules, prepared);
    const candidates = range.segments.map((item, index) => ({
      index,
      startTimestamp: item.startTimestamp,
      endTimestamp: item.endTimestamp,
      endExclusive: true as const,
      timezone: item.timezone,
      pillars: Object.fromEntries(positions.map((position) => [position, item.pillars[position].ganZhi])),
      monthCommander: item.monthCommander.stem,
    }));
    const variants = range.segments.map((item, index) => ({ index, pillars: item.pillars }));
    if (candidateIndex === undefined) return { chart: null, exactChart: null, fortune: null, located: null, gender, variants, candidates };
    if (!range.segments[candidateIndex]) throw inputError(`出生时段候选索引超出范围：共有 ${range.segments.length} 个候选。`);
    const { startTimestamp, endTimestamp, endExclusive, timezone, localStart, ...facts } = range.segments[candidateIndex];
    const total = range.segments.length;
    const chart = {
      input: birth,
      basis: {
        precision: 'candidate' as const,
        localDateTime: formatCivilDateTime(localStart),
        timezone,
        ...(day.timeZoneId ? { timeZoneId: day.timeZoneId } : {}),
        timeStandard: day.timeStandard ?? 'civil',
      },
      ...facts,
      candidate: {
        index: candidateIndex,
        total,
        nextIndex: candidateIndex + 1 < total ? candidateIndex + 1 : null,
        startTimestamp,
        endTimestamp,
        endExclusive,
        source: range.source,
        candidates,
      },
    };
    return { chart, exactChart: null, fortune: null, located: null, gender, variants, candidates };
  };
  const [first, second] = await Promise.all([calculatePerson(source.person1, firstSegments), calculatePerson(source.person2, secondSegments)]);
  const person1 = first.chart, person2 = second.chart;
  if (!person1 || !person2) {
    return {
      input: source,
      charts: { person1, person2 },
      candidates: { person1: first.candidates, person2: second.candidates },
      compatibility: null,
      candidateComparison: aggregateBaziCompatibility(first.variants, second.variants, source.comparisonPage),
    };
  }
  const fortuneComparison = source.referenceTime && first.exactChart && second.exactChart && first.fortune && second.fortune && first.located && second.located ? (() => {
    const loc1 = first.located;
    const loc2 = second.located;
    const summarize = (located: typeof loc1, usefulGod: typeof person1.usefulGod) => {
      const { cycle, year } = located;
      return {
        stage: cycle ? '大运' as const : '童限' as const,
        dayun: cycle ? { startTimestamp: cycle.startTimestamp, endTimestamp: cycle.endTimestamp, ...classifyGanZhi(cycle.ganZhi, usefulGod) } : null,
        yearTendency: classifyGanZhi(year.ganZhi, usefulGod),
      };
    };
    const crossDayunRelations = loc1.cycle && loc2.cycle ? comparePillars(loc1.cycle.pillar, loc2.cycle.pillar) : [];
    return {
      referenceTime: source.referenceTime,
      sharedYear: loc1.year.ganZhi,
      sharedMonth: loc1.month.ganZhi,
      person1: summarize(loc1, person1.usefulGod),
      person2: summarize(loc2, person2.usefulGod),
      crossDayunRelations,
    };
  })() : undefined;
  const annualSync = source.syncYears && first.exactChart && second.exactChart && first.fortune && second.fortune ? (() => {
    const f1 = first.fortune;
    const f2 = second.fortune;
    const marriageWindows: string[] = [];
    const clashWindows: string[] = [];
    const periods = Array.from({ length: source.syncYears!.endYear - source.syncYears!.startYear + 1 }, (_, i) => {
      const year = source.syncYears!.startYear + i;
      const parts = synastryYearIntervals(year, f1, f2, rules);
      return parts.length ? parts : [{ year, reason: tables.annualNoOverlap }];
    }).flat();
    const years = periods.map(part => {
      if ('reason' in part) return part;
      const loc1 = locateBaziFortune(first.exactChart, f1, part.startTimestamp, rules);
      const loc2 = locateBaziFortune(second.exactChart, f2, part.startTimestamp, rules);
      const p1 = synastryYearSignals(loc1.year, loc1.cycle, first.exactChart!, first.gender);
      const p2 = synastryYearSignals(loc2.year, loc2.cycle, second.exactChart!, second.gender);
      const { syncAssessment, resonanceWindow } = synastryYearWindow(p1, p2);
      const p1Branches = new Set(positions.map((pos) => first.exactChart!.pillars[pos].zhi));
      const p2Branches = new Set(positions.map((pos) => second.exactChart!.pillars[pos].zhi));
      const allBranches = new Set([...p1Branches, ...p2Branches, loc1.year.zhi]);
      const crossFormations: string[] = [];
      for (const group of branchFormationGroups) {
        const ms = [...group.members];
        if (ms.includes(loc1.year.zhi) && !ms.every((b) => p1Branches.has(b)) && !ms.every((b) => p2Branches.has(b)) && ms.every((b) => allBranches.has(b))) {
          crossFormations.push(`跨盘${group.members}${group.name}${group.element}`);
        }
      }
      if (['辰', '戌', '丑', '未'].includes(loc1.year.zhi)
        && ['辰', '戌', '丑', '未'].every((b) => allBranches.has(b))
        && !['辰', '戌', '丑', '未'].every((b) => new Set([...p1Branches, ...p2Branches]).has(b))) {
        crossFormations.push('跨盘辰戌丑未四库齐冲');
      }
      const yearStemPool = [
        ...positions.map((pos) => ({ label: `甲${pos}`, stem: first.exactChart!.pillars[pos].gan })),
        ...positions.map((pos) => ({ label: `乙${pos}`, stem: second.exactChart!.pillars[pos].gan })),
      ];
      for (const comp of detectStemCompetition(yearStemPool, loc1.year.gan, '流年')) {
        crossFormations.push(comp.text);
      }
      if (resonanceWindow === '同步动婚引动') marriageWindows.push(part.span);
      if (resonanceWindow === '同步冲克高压') clashWindows.push(part.span);
      return {
        ...part,
        yearGanZhi: loc1.year.ganZhi,
        person1: p1.evidence,
        person2: p2.evidence,
        crossDayunRelations: loc1.cycle && loc2.cycle ? comparePillars(loc1.cycle.pillar, loc2.cycle.pillar).map((r) => r.name) : [],
        ...(crossFormations.length ? { crossFormations } : {}),
        syncAssessment,
        ...(resonanceWindow ? { resonanceWindow } : {}),
      };
    });
    const windowSummaryParts = [
      marriageWindows.length ? `同步动婚引动期：${marriageWindows.join('、')}` : '',
      clashWindows.length ? `同步冲克高压期：${clashWindows.join('、')}` : '',
    ].filter(Boolean);
    return {
      startYear: source.syncYears!.startYear,
      endYear: source.syncYears!.endYear,
      years,
      ...(windowSummaryParts.length ? { syncWindowsSummary: windowSummaryParts.join('；') } : {}),
      limitation: tables.annualLimit,
    };
  })() : undefined;

  const baseCompatibility = buildBaziCompatibility(person1.pillars, person2.pillars);
  const directionCoverage = {
    person1FromPerson2: buildDirectionCoverage(person1.usefulStrategy, person2.pillars),
    person2FromPerson1: buildDirectionCoverage(person2.usefulStrategy, person1.pillars),
  };
  const finalUsefulGodCoverage = {
    person1FromPerson2: buildUsefulGodCoverage(person1.usefulGod, person2.pillars),
    person2FromPerson1: buildUsefulGodCoverage(person2.usefulGod, person1.pillars),
  };
  const usefulGodCoverage = summarizeUsefulGodCoverage(finalUsefulGodCoverage);
  const spousePalaceDeep = evaluateSpousePalaceDeep(person1.pillars, person2.pillars);
  const usefulGodComplementarity = evaluateUsefulGodComplementarity(person1.usefulGod, person1.pillars, person2.usefulGod, person2.pillars);
  const synastryBalance = buildBaziSynastryBalance({
    person1,
    person2,
    comparisons: baseCompatibility.comparisons,
    combinations: baseCompatibility.combinations,
    spousePalaceDeep,
    usefulGodComplementarity,
  });
  const p1Chart = first.fortune ? { ...person1, fortune: first.fortune, ...(first.located ? { located: first.located } : {}) } : person1;
  const p2Chart = second.fortune ? { ...person2, fortune: second.fortune, ...(second.located ? { located: second.located } : {}) } : person2;
  return {
    input: source,
    charts: { person1: p1Chart, person2: p2Chart },
    compatibility: {
      ...baseCompatibility,
      directionCoverage,
      usefulGodCoverage,
      finalUsefulGodCoverage,
      spousePalaceDeep,
      usefulGodComplementarity,
      synastryBalance,
      ...(fortuneComparison ? { fortuneComparison } : {}),
      ...(annualSync ? { annualSync } : {}),
    },
    ...(source.compareCandidates ? { candidateComparison: aggregateBaziCompatibility(first.variants, second.variants, source.comparisonPage) } : {}),
  };
}

export type BaziSynastryData = Awaited<ReturnType<typeof buildData>>;

export function buildBaziSynastryPromptMeta(data: BaziSynastryData, hasAutoTiming = false, currentTime?: string): PromptMeta {
  const page = data.candidateComparison?.page;
  const uncertainTime = Boolean(
    (data.input?.person1?.clock?.kind && data.input.person1.clock.kind !== 'exact')
    || (data.input?.person2?.clock?.kind && data.input.person2.clock.kind !== 'exact'),
  );
  const reference = data.input?.referenceTime ?? currentTime
    ?? (data.input?.syncYears ? `${data.input.syncYears.startYear}-06-15T12:00:00+08:00` : undefined);
  const hasRefTime = Boolean(reference && /[T ]/.test(reference));
  const ages: number[] = [];
  for (const id of ['person1', 'person2'] as const) {
    const person = data.input?.[id];
    if (!person) continue;
    const chart = data.charts?.[id];
    const ref = hasRefTime ? natalCivilDay(reference!, person) : civilYmdFromIso(reference, true);
    if (!ref) continue;
    const timestamps = chart?.candidate
      ? [chart.candidate.startTimestamp, chart.candidate.endTimestamp - 1000]
      : chart && 'utcTimestamp' in chart.basis
        ? [chart.basis.utcTimestamp]
        : data.candidates?.[id]?.length
          ? [data.candidates[id][0]!.startTimestamp, data.candidates[id].at(-1)!.endTimestamp - 1000]
          : [];
    if (timestamps.length) {
      for (const ts of timestamps) {
        const age = computeExactAge(natalCivilDay(ts, person), ref);
        if (age >= 0) ages.push(age);
      }
      continue;
    }
    let birthDay: { year: number; month?: number; day?: number } | undefined = person;
    if (person.calendar === 'lunar') {
      try {
        birthDay = lunarBirthToCivilDate(person.year, person.month, person.day, person.leapMonth);
      } catch {
        birthDay = undefined;
      }
    }
    if (birthDay && Number.isFinite(birthDay.year)) {
      const age = computeExactAge(birthDay, ref);
      if (age >= 0) ages.push(age);
    }
  }
  return {
    uncertainTime,
    hasTiming: Boolean(hasAutoTiming || data.compatibility?.fortuneComparison || data.compatibility?.annualSync?.years.some(row => !('reason' in row))),
    isPaginated: Boolean(page && ((page.offset ?? 0) > 0 || page.nextOffset !== null)),
    hasExactCrossBalance: false,
    subjectAge: ages.length ? Math.min(...ages) : null,
  };
}

export async function baziSynastryIndependent(input: Input, context?: RuntimeContext, currentTime?: string) {
  const data = await buildData(input, context);
  const { hasAutoTiming, ...prompt } = renderBaziSynastryPrompt(data, input.question, input.prompt, currentTime);
  return {
    data,
    summary: {
      title: '八字双人合盘',
      lines: data.compatibility && data.charts.person1 && data.charts.person2
        ? [`第一人日柱：${data.charts.person1.pillars.day.ganZhi}`, `第二人日柱：${data.charts.person2.pillars.day.ganZhi}`]
        : [`双方出生候选共 ${data.candidateComparison!.total} 组`, '尚未选定完整双盘。'],
    },
    prompt,
    promptMeta: buildBaziSynastryPromptMeta(data, hasAutoTiming, currentTime),
  };
}

export async function promptForSavedBaziSynastryIndependent(
  data: unknown,
  input: Source,
  question: string,
  options: Input['prompt'],
  context?: RuntimeContext,
  currentTime?: string,
) {
  const expected = await buildData(input, context);
  assertSavedSnapshotMatch(data, expected, '八字双盘结果与双方出生资料不一致，请重新排盘。', 1e-9);
  const { hasAutoTiming, ...prompt } = renderBaziSynastryPrompt(expected, question, options, currentTime);
  return { ...prompt, promptMeta: buildBaziSynastryPromptMeta(expected, hasAutoTiming, currentTime) };
}
