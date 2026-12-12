import { pillarPositions as positions } from './bazi/pillar-labels';
import { getSpouseTenGods } from './bazi/natal-facts';
import tables from './bazi/data/bazi-synastry-tables.json';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import type { z } from 'zod';
import { baziSynastryIndependentInput } from '../schemas/birth';
import { asRecord } from '../lib/record-coerce';
import type { RuntimeContext } from '../core/runtime-context';
import { resolveBaziRules } from './defaults';
import { calculateBaziPillars, type BaziPillar } from './bazi/pillars';
import { calculateBaziFortune, intersectBaziFortuneYear, locateBaziFortune } from './bazi/fortune';
import { comparePillars } from './bazi/natal-facts';
import { buildBaziCompatibility, summarizeUsefulGodCoverage } from './bazi/compatibility';
import { calculateUnknownBaziTime, resolveUnknownBaziSegments } from './bazi/unknown-time';
import { formatCivilDateTime, parseIsoTimestamp } from './shared/civil-time';
import { aggregateBaziCompatibility } from './bazi/compatibility-aggregate';
import { resolveSyncYearSampleTimestamp } from './shared/candidate-aggregate';
import { determineUsefulGod } from './bazi/useful-god';
import { buildDirectionCoverage, buildUsefulGodCoverage, evaluateSpousePalaceDeep, evaluateUsefulGodComplementarity } from './bazi/direction-coverage';
import { buildBaziSynastryBalance, classifyGanZhi, type BaziSynastryBalanceResult } from './bazi/synastry-balance';
import { renderBaziSynastryPrompt } from './bazi-synastry-prompt';

export { buildBaziSynastryBalance, type BaziSynastryBalanceResult };

type Input = z.infer<typeof baziSynastryIndependentInput>;
type Source = Pick<Input, 'person1' | 'person2' | 'relationship' | 'referenceTime' | 'syncYears' | 'compareCandidates' | 'comparisonPage' | 'rules'>;

function detectSpouseResonanceSignals(
  located: ReturnType<typeof locateBaziFortune>,
  natalDay: BaziPillar,
  gender: 'male' | 'female' | undefined,
  relations: ReturnType<typeof comparePillars>,
) {
  const spouseGods = getSpouseTenGods(gender);
  const yearHasSpouseStar = spouseGods.includes(located.year.tenGod)
    || spouseGods.includes(located.year.hiddenStems[0]?.tenGod ?? '');
  const cycleHasSpouseStar = Boolean(located.cycle && (
    spouseGods.includes(located.cycle.pillar.tenGod)
    || spouseGods.includes(located.cycle.pillar.hiddenStems[0]?.tenGod ?? '')
  ));
  const dayPalaceHarmony = relations.some(({ kind }) => kind === 'liuhe' || kind === 'tianhe' || kind === 'fuyin');
  const dayPalaceClash = relations.some(({ kind }) => ['tiankediChong', 'tianchong', 'liuchong', 'xing'].includes(kind));
  const isTreasuryDayBranch = '辰戌丑未'.includes(natalDay.zhi);
  const opensTreasury = isTreasuryDayBranch && relations.some(({ kind }) => kind === 'liuchong' || kind === 'xing');
  const marriageTrigger = (yearHasSpouseStar && (dayPalaceHarmony || opensTreasury || cycleHasSpouseStar))
    || (dayPalaceHarmony && !dayPalaceClash);
  return { marriageTrigger, dayPalaceClash };
}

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
      const fortune = gender ? calculateBaziFortune(chart, gender, { fortuneRule: rules.fortuneRule, solarTermMode: rules.solarTermMode }) : null;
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
    const marriageWindows: number[] = [];
    const clashWindows: number[] = [];
    const years = Array.from({ length: source.syncYears!.endYear - source.syncYears!.startYear + 1 }, (_, i) => {
      const year = source.syncYears!.startYear + i;
      const overlap = intersectBaziFortuneYear(year, [f1, f2], rules?.yearBoundary, rules?.solarTermMode);
      if (!overlap) return { year, sampleTimestamp: null, reason: tables.annualNoOverlap };
      const sampleTs = resolveSyncYearSampleTimestamp(year, overlap.startTimestamp, overlap.endTimestamp, 'clamp');
      const loc1 = locateBaziFortune(first.exactChart, f1, sampleTs, rules);
      const loc2 = locateBaziFortune(second.exactChart, f2, sampleTs, rules);
      const summarize = (located: typeof loc1, natal: NonNullable<typeof first.exactChart>, gender: 'male' | 'female' | undefined) => {
        const relations = comparePillars(located.year, natal.pillars.day);
        const { overallTendency } = classifyGanZhi(located.year.ganZhi, natal.usefulGod);
        const signals = detectSpouseResonanceSignals(located, natal.pillars.day, gender, relations);
        return {
          clash: signals.dayPalaceClash,
          marriageTrigger: signals.marriageTrigger,
          evidence: {
            dayun: located.cycle?.ganZhi ?? '童限',
            yearTendency: overallTendency,
            spousePalaceRelations: relations.map(({ name }) => name),
          },
        };
      };
      const p1 = summarize(loc1, first.exactChart!, first.gender);
      const p2 = summarize(loc2, second.exactChart!, second.gender);
      const underPressure = [p1, p2].filter(({ clash, evidence }) => clash || evidence.yearTendency === '忌神').length;
      const syncAssessment = underPressure === 2 ? '同步承压' as const : underPressure === 1 ? '一方承压' as const
        : p1.evidence.yearTendency === '喜用' && p2.evidence.yearTendency === '喜用' ? '同向顺遂' as const : '中性并行' as const;
      const resonanceWindow = p1.marriageTrigger && p2.marriageTrigger && underPressure < 2
        ? '同步动婚引动' as const
        : (p1.clash && p2.clash) || underPressure === 2
          ? '同步冲克高压' as const
          : (p1.marriageTrigger || p2.marriageTrigger)
            ? '单边婚动引动' as const
            : undefined;
      if (resonanceWindow === '同步动婚引动') marriageWindows.push(year);
      if (resonanceWindow === '同步冲克高压') clashWindows.push(year);
      return {
        year,
        sampleTimestamp: sampleTs,
        yearGanZhi: loc1.year.ganZhi,
        person1: p1.evidence,
        person2: p2.evidence,
        crossDayunRelations: loc1.cycle && loc2.cycle ? comparePillars(loc1.cycle.pillar, loc2.cycle.pillar).map((r) => r.name) : [],
        syncAssessment,
        ...(resonanceWindow ? { resonanceWindow } : {}),
      };
    });
    const windowSummaryParts = [
      marriageWindows.length ? `同步动婚引动期：${marriageWindows.join('、')}年` : '',
      clashWindows.length ? `同步冲克高压期：${clashWindows.join('、')}年` : '',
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

export function buildBaziSynastryPromptMeta(data: BaziSynastryData): PromptMeta {
  const page = data.candidateComparison?.page;
  const uncertainTime = Boolean(
    (data.input?.person1?.clock?.kind && data.input.person1.clock.kind !== 'exact')
    || (data.input?.person2?.clock?.kind && data.input.person2.clock.kind !== 'exact'),
  );
  return {
    uncertainTime,
    hasTiming: Boolean(data.compatibility?.annualSync || data.input.referenceTime || data.input.syncYears),
    isPaginated: Boolean(page && ((page.offset ?? 0) > 0 || page.nextOffset !== null)),
    hasExactCrossBalance: false,
  };
}

export async function baziSynastryIndependent(input: Input, context?: RuntimeContext, currentTime?: string) {
  const data = await buildData(input, context);
  return {
    data,
    summary: {
      title: '八字双人合盘',
      lines: data.compatibility && data.charts.person1 && data.charts.person2
        ? [`第一人日柱：${data.charts.person1.pillars.day.ganZhi}`, `第二人日柱：${data.charts.person2.pillars.day.ganZhi}`]
        : [`双方出生候选共 ${data.candidateComparison!.total} 组`, '尚未选定完整双盘。'],
    },
    prompt: renderBaziSynastryPrompt(data, input.question, input.prompt, currentTime),
    promptMeta: buildBaziSynastryPromptMeta(data),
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
  const savedRules = asRecord(asRecord(data)?.input)?.rules;
  const rules = input.rules ?? baziSynastryIndependentInput.shape.rules.parse(savedRules);
  const expected = await buildData({ ...input, rules }, context);
  assertSavedSnapshotMatch(data, expected, '八字双盘结果与双方出生资料不一致。', 1e-9);
  return { ...renderBaziSynastryPrompt(expected, question, options, currentTime), promptMeta: buildBaziSynastryPromptMeta(expected) };
}
