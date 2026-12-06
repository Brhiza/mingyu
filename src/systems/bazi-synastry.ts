import { pillarPositions as positions, pillarLabels as labels } from './bazi/pillar-labels';
import { fillTemplate } from './shared/declarative';
import tables from './bazi/data/bazi-synastry-tables.json';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import type { z } from 'zod';
import { baziSynastryIndependentInput } from '../schemas/birth';
import { asRecord } from '../lib/record-coerce';
import type { RuntimeContext } from '../core/runtime-context';
import { resolveBaziRules } from './defaults';
import { calculateBaziPillars, type PillarName } from './bazi/pillars';
import { calculateBaziFortune, intersectBaziFortuneYear, locateBaziFortune } from './bazi/fortune';
import { getBranchWuxing } from './ganzhi-foundation';
import { comparePillars, stemElementOf, type PillarRelationKind } from './bazi/natal-facts';
import { buildBaziCompatibility, summarizeUsefulGodCoverage } from './bazi/compatibility';
import { calculateUnknownBaziTime, resolveUnknownBaziSegments } from './bazi/unknown-time';
import { formatCivilDateTime, parseIsoTimestamp } from './shared/civil-time';
import { aggregateBaziCompatibility } from './bazi/compatibility-aggregate';
import { resolveSyncYearSampleTimestamp } from './shared/candidate-aggregate';
import { determineUsefulGod } from './bazi/useful-god';
import { buildDirectionCoverage, buildUsefulGodCoverage, evaluateSpousePalaceDeep, evaluateUsefulGodComplementarity } from './bazi/direction-coverage';
import { renderBaziSynastryPrompt } from './bazi-synastry-prompt';

type Input = z.infer<typeof baziSynastryIndependentInput>;
type Source = Pick<Input, 'person1' | 'person2' | 'relationship' | 'referenceTime' | 'syncYears' | 'compareCandidates' | 'comparisonPage' | 'rules'>;

const isBranchClash = ({ kind }: { kind: PillarRelationKind }) => kind === 'liuchong' || kind === 'xing' || kind === 'liuhai';
const isClash = (relation: { kind: PillarRelationKind }) => relation.kind === 'tianchong' || isBranchClash(relation);
const isHarmony = ({ kind }: { kind: PillarRelationKind }) => kind === 'tianhe' || kind === 'liuhe';

function classifyGanZhi(ganZhi: string, usefulGod: ReturnType<typeof determineUsefulGod>) {
  const stemElement = stemElementOf(ganZhi[0]);
  const branchElement = getBranchWuxing(ganZhi[1]);
  const scoreElement = (element: string) => usefulGod.favorableWuxing.includes(element) ? 1
    : usefulGod.unfavorableWuxing.includes(element) ? -1 : 0;
  const stemScore = scoreElement(stemElement);
  const branchScore = scoreElement(branchElement);
  const stemTendency = stemScore > 0 ? '喜用' : stemScore < 0 ? '忌神' : '中性';
  const branchTendency = branchScore > 0 ? '喜用' : branchScore < 0 ? '忌神' : '中性';
  const combinedScore = stemScore + branchScore * 1.5;
  const overallTendency = combinedScore >= 1 ? '喜用' : combinedScore <= -1 ? '忌神' : '中性';
  return { ganZhi, stemElement, stemTendency, branchElement, branchTendency, overallTendency } as const;
}

async function buildData(input: Source, context?: RuntimeContext) {
  const unselected = [input.person1, input.person2].some((person) => person.clock.kind !== 'exact' && person.candidateIndex === undefined);
  const source = { person1: input.person1, person2: input.person2, relationship: input.relationship ?? 'general' as const,
    ...(input.referenceTime ? { referenceTime: input.referenceTime } : {}),
    ...(input.syncYears ? { syncYears: input.syncYears } : {}),
    ...(input.rules ? { rules: input.rules } : {}),
    ...(input.compareCandidates || unselected || input.comparisonPage ? { compareCandidates: true } : {}), ...(input.comparisonPage ? { comparisonPage: input.comparisonPage } : {}) };
  const rules = resolveBaziRules(source.rules);
  const segmentInput = (person: Input['person1']) => {
    const { name: _name, candidateIndex: _candidate, gender: _gender, clock, ...birth } = person;
    return { ...birth, ...(clock.kind === 'shichen' ? { shichenIndex: clock.index } : {}) };
  };
  let firstSegments: Awaited<ReturnType<typeof resolveUnknownBaziSegments>> | undefined;
  let secondSegments: typeof firstSegments;
  if (context?.checkCandidatePairs && source.compareCandidates && source.person1.clock.kind !== 'exact' && source.person2.clock.kind !== 'exact') {
    [firstSegments, secondSegments] = await Promise.all([
      resolveUnknownBaziSegments(segmentInput(source.person1), rules), resolveUnknownBaziSegments(segmentInput(source.person2), rules),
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
    const candidates = range.segments.map((item, index) => ({ index, startTimestamp: item.startTimestamp, endTimestamp: item.endTimestamp, endExclusive: true as const, timezone: item.timezone,
      pillars: Object.fromEntries(positions.map((position) => [position, item.pillars[position].ganZhi])), monthCommander: item.monthCommander.stem }));
    const variants = range.segments.map((item, index) => ({ index, pillars: item.pillars }));
    if (candidateIndex === undefined) return { chart: null, exactChart: null, fortune: null, located: null, gender, variants, candidates };
    if (!range.segments[candidateIndex]) throw inputError(`出生时段候选索引超出范围：共有 ${range.segments.length} 个候选。`);
    const { startTimestamp, endTimestamp, endExclusive, timezone, localStart, ...facts } = range.segments[candidateIndex];
    const total = range.segments.length;
    const chart = {
      input: birth,
      basis: { precision: 'candidate' as const, localDateTime: formatCivilDateTime(localStart), timezone,
        ...(day.timeZoneId ? { timeZoneId: day.timeZoneId } : {}), timeStandard: day.timeStandard ?? 'civil' },
      ...facts,
      candidate: { index: candidateIndex, total, nextIndex: candidateIndex + 1 < total ? candidateIndex + 1 : null,
        startTimestamp, endTimestamp, endExclusive, source: range.source, candidates },
    };
    return { chart, exactChart: null, fortune: null, located: null, gender, variants, candidates };
  };
  const [first, second] = await Promise.all([calculatePerson(source.person1, firstSegments), calculatePerson(source.person2, secondSegments)]);
  const person1 = first.chart, person2 = second.chart;
  if (!person1 || !person2) return { input: source, charts: { person1, person2 }, candidates: { person1: first.candidates, person2: second.candidates }, compatibility: null,
    candidateComparison: aggregateBaziCompatibility(first.variants, second.variants, source.comparisonPage) };
  const fortuneComparison = source.referenceTime && first.exactChart && second.exactChart && first.fortune && second.fortune && first.located && second.located ? (() => {
    const loc1 = first.located;
    const loc2 = second.located;
    const summarize = (located: typeof loc1, usefulGod: typeof person1.usefulGod) => {
      const { cycle, year } = located;
      return {
        stage: cycle ? '大运' as const : '童限' as const,
        dayun: cycle ? { startTimestamp: cycle.startTimestamp, endTimestamp: cycle.endTimestamp,
          ...classifyGanZhi(cycle.ganZhi, usefulGod) } : null,
        yearTendency: classifyGanZhi(year.ganZhi, usefulGod),
      };
    };
    const crossDayunRelations = loc1.cycle && loc2.cycle
      ? comparePillars(loc1.cycle.pillar, loc2.cycle.pillar)
      : [];
    return {
      referenceTime: source.referenceTime,
      sharedYear: loc1.year.ganZhi,
      sharedMonth: loc1.month.ganZhi,
      person1: summarize(loc1, person1.usefulGod), person2: summarize(loc2, person2.usefulGod),
      crossDayunRelations,
    };
  })() : undefined;
  const annualSync = source.syncYears && first.exactChart && second.exactChart && first.fortune && second.fortune ? (() => {
    const f1 = first.fortune;
    const f2 = second.fortune;
    const years = Array.from({ length: source.syncYears!.endYear - source.syncYears!.startYear + 1 }, (_, i) => {
      const year = source.syncYears!.startYear + i;
      const overlap = intersectBaziFortuneYear(year, [f1, f2]);
      if (!overlap) return { year, sampleTimestamp: null, reason: tables.annualNoOverlap };
      const sampleTs = resolveSyncYearSampleTimestamp(year, overlap.startTimestamp, overlap.endTimestamp, 'clamp');
      const loc1 = locateBaziFortune(first.exactChart, f1, sampleTs, rules);
      const loc2 = locateBaziFortune(second.exactChart, f2, sampleTs, rules);
      const summarize = (located: typeof loc1, natal: NonNullable<typeof first.exactChart>) => {
        const relations = comparePillars(located.year, natal.pillars.day);
        const { overallTendency } = classifyGanZhi(located.year.ganZhi, natal.usefulGod);
        return {
          clash: relations.some(({ kind }) => ['tiankediChong', 'tianchong', 'liuchong', 'xing'].includes(kind)),
          evidence: { dayun: located.cycle?.ganZhi ?? '童限', yearTendency: overallTendency,
            spousePalaceRelations: relations.map(({ name }) => name) },
        };
      };
      const p1 = summarize(loc1, first.exactChart!), p2 = summarize(loc2, second.exactChart!);
      const underPressure = [p1, p2].filter(({ clash, evidence }) => clash || evidence.yearTendency === '忌神').length;
      const syncAssessment = underPressure === 2 ? '同步承压' as const : underPressure === 1 ? '一方承压' as const
        : p1.evidence.yearTendency === '喜用' && p2.evidence.yearTendency === '喜用' ? '同向顺遂' as const : '中性并行' as const;
      return {
        year,
        sampleTimestamp: sampleTs,
        yearGanZhi: loc1.year.ganZhi,
        person1: p1.evidence, person2: p2.evidence,
        crossDayunRelations: loc1.cycle && loc2.cycle ? comparePillars(loc1.cycle.pillar, loc2.cycle.pillar).map((r) => r.name) : [],
        syncAssessment,
      };
    });
    return {
      startYear: source.syncYears!.startYear,
      endYear: source.syncYears!.endYear,
      years,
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
  return { input: source, charts: { person1: p1Chart, person2: p2Chart }, compatibility: { ...baseCompatibility, directionCoverage, usefulGodCoverage, finalUsefulGodCoverage, spousePalaceDeep, usefulGodComplementarity, synastryBalance,
    ...(fortuneComparison ? { fortuneComparison } : {}),
    ...(annualSync ? { annualSync } : {}) },
    ...(source.compareCandidates ? { candidateComparison: aggregateBaziCompatibility(first.variants, second.variants, source.comparisonPage) } : {}) };
}
type BaseCompatibility = ReturnType<typeof buildBaziCompatibility>;
type SpousePalaceDeep = ReturnType<typeof evaluateSpousePalaceDeep>;
type UsefulGodComp = ReturnType<typeof evaluateUsefulGodComplementarity>;
type ChartLike = {
  pillars: Record<PillarName, { gan: string; zhi: string; ganZhi: string; stemElement: string; branchElement: string }>;
  usefulGod: ReturnType<typeof determineUsefulGod>;
};

export interface BaziSynastryBalanceResult {
  usefulDirection: '双向互补' | '单向补益（第一人补第二人）' | '单向补益（第二人补第一人）' | '未见有效互补' | '用神未完整裁定';
  usefulSummary: string;
  usefulTensions: string[];
  dayPillarPattern:
    | '天地德合'
    | '天克地冲'
    | '日柱合刑并见'
    | '合中有冲（外合内冲）'
    | '克中有合（外克内合）'
    | '日柱合和'
    | '日干相冲（支平）'
    | '日柱冲刑害'
    | '日支相破'
    | '日柱平和';
  dayPillarRelations: string[];
  monthPillarRelations: string[];
  crossPillarModulations: string[];
  harmonyCount: number;
  clashHarmCount: number;
  overallBalanceTag: '合多于冲' | '冲刑多于合' | '合冲并见' | '干支平和';
}

function collectElementCounts(pillars: ChartLike['pillars'], targets: readonly string[]): Array<{ element: string; count: number }> {
  const counts = new Map<string, number>();
  for (const el of targets) counts.set(el, 0);
  for (const pos of positions) {
    const p = pillars[pos];
    if (counts.has(p.stemElement)) counts.set(p.stemElement, (counts.get(p.stemElement) ?? 0) + 1);
    if (counts.has(p.branchElement)) counts.set(p.branchElement, (counts.get(p.branchElement) ?? 0) + 1);
  }
  return [...counts.entries()].map(([element, count]) => ({ element, count }));
}

export function buildBaziSynastryBalance(input: {
  person1: ChartLike;
  person2: ChartLike;
  comparisons: BaseCompatibility['comparisons'];
  combinations: BaseCompatibility['combinations'];
  spousePalaceDeep: SpousePalaceDeep;
  usefulGodComplementarity: UsefulGodComp;
}): BaziSynastryBalanceResult {
  const { person1, person2, comparisons, combinations, spousePalaceDeep, usefulGodComplementarity } = input;
  const complete = usefulGodComplementarity.dataStatus === '完整';
  const sides = [
    { owner: '第一人', other: '第二人', natal: person1, partner: person2,
      covered: usefulGodComplementarity.person1CoveredByPerson2Count, avoidCount: usefulGodComplementarity.person1AvoidCountInPerson2 },
    { owner: '第二人', other: '第一人', natal: person2, partner: person1,
      covered: usefulGodComplementarity.person2CoveredByPerson1Count, avoidCount: usefulGodComplementarity.person2AvoidCountInPerson1 },
  ].map((side) => ({
    ...side,
    favorable: side.natal.usefulGod.favorableWuxing ?? [],
    partnerAvoid: side.partner.usefulGod.unfavorableWuxing ?? [],
  }));
  const [first, second] = sides;
  const usefulDirection: BaziSynastryBalanceResult['usefulDirection'] = !complete ? '用神未完整裁定'
    : first.covered > 0 && second.covered > 0 ? '双向互补'
    : second.covered > 0 && first.covered === 0 ? '单向补益（第一人补第二人）'
    : first.covered > 0 && second.covered === 0 ? '单向补益（第二人补第一人）'
    : '未见有效互补';
  const usefulSummary = !complete
    ? `用神数据状态「${usefulGodComplementarity.dataStatus}」，待补齐后核定单向/双向互补`
    : `${usefulDirection}：${sides.map(({ owner, other, favorable, partner, avoidCount }) => {
        const hits = collectElementCounts(partner.pillars, favorable).filter(({ count }) => count > 0)
          .map(({ element, count }) => `${element}${count}处`).join('、') || '无主气命中';
        return `${owner}喜用（${favorable.join('、')}）得${other}主气补益［${hits}］（兼带${owner}忌神${avoidCount}处）`;
      }).join('；')}`;
  const usefulTensions = [
    ...sides.flatMap(({ owner, other, favorable, partnerAvoid }) => {
      const clash = favorable.filter((element) => partnerAvoid.includes(element)).join('、');
      return clash ? [`喜忌对冲：${owner}喜用「${clash}」为${other}忌神（同环境/流年旺${clash}时一顺一压）`] : [];
    }),
    ...sides.filter(({ covered, avoidCount }) => complete && avoidCount > covered).map(
      ({ owner, other, covered, avoidCount }) => `补喜兼带忌：${other}盘中${owner}忌神（${avoidCount}处）多于喜用（${covered}处），助力与压力并存`),
  ];

  const dayPair = comparisons.find((pair) => pair.person1Pillar === 'day' && pair.person2Pillar === 'day');
  const monthPair = comparisons.find((pair) => pair.person1Pillar === 'month' && pair.person2Pillar === 'month');
  const dayRels = dayPair?.relations ?? [];
  const monthRels = (monthPair?.relations ?? []).map((r) => (r.subtype ? `${r.name}（${r.subtype}）` : r.name));

  const dayHasStemHe = dayRels.some((r) => r.kind === 'tianhe');
  const dayHasStemChong = dayRels.some((r) => r.kind === 'tianchong');
  const dayHasBranchHe = dayRels.some((r) => r.kind === 'liuhe');
  const branchClash = isBranchClash;
  const dayHasBranchClash = dayRels.some(branchClash);
  const dayHasBranchBreak = dayRels.some((r) => r.kind === 'po');
  const stemConflict = spousePalaceDeep.stemConflict;

  const pattern = dayHasBranchHe && dayHasBranchClash ? 'combinedAndClashing'
    : spousePalaceDeep.isTianDeHe ? 'tianDe' : spousePalaceDeep.isTianKeDiChong ? 'tianKeDiChong'
    : dayHasStemHe && dayHasBranchClash ? 'stemHeBranchClash' : stemConflict && dayHasBranchHe ? 'stemClashBranchHe'
    : dayHasBranchBreak ? 'branchBreak'
    : dayHasStemHe || dayHasBranchHe ? 'harmonious' : !dayHasBranchClash && dayHasStemChong ? 'stemClash'
    : dayHasBranchClash ? 'branchClash' : 'neutral';
  const dayPillarPattern = tables.dayPatterns[pattern] as BaziSynastryBalanceResult['dayPillarPattern'];

  const crossPillarModulations: string[] = [];
  const d1Zhi = person1.pillars.day.zhi;
  const d2Zhi = person2.pillars.day.zhi;

  if (dayHasBranchHe && dayHasBranchClash) {
    crossPillarModulations.push(`日支${d1Zhi}/${d2Zhi}同见合与刑冲（如巳申合兼刑）：吸引力与摩擦张力同源并存`);
  } else if (!dayHasBranchClash && !dayHasBranchBreak && dayHasStemChong) {
    crossPillarModulations.push('日柱天干相冲而地支平和：外在观念或表层互动易有直面碰撞');
  }

  const otherDayPairs = comparisons.filter(({ person1Pillar, person2Pillar }) =>
    (person1Pillar === 'day') !== (person2Pillar === 'day'));
  if (dayHasBranchClash) {
    const relievingPairs = otherDayPairs.filter((pair) => pair.relations.some(({ kind }) => kind === 'liuhe'));
    const relievingGroups = combinations.filter((group) =>
      group.members.some((m) => m.sources.some((s) => s.pillar === 'day')),
    );
    const buffers: string[] = [
      ...relievingPairs.map((pair) => `第一人${labels[pair.person1Pillar]}${pair.person1GanZhi}与第二人${labels[pair.person2Pillar]}${pair.person2GanZhi}地支六合`),
      ...relievingGroups.map((g) => `跨盘${g.members.map((m) => m.branch).join('')}${g.name}${g.element}`),
    ];
    if (buffers.length) {
      crossPillarModulations.push(`冲中有合（贪合减冲）：日支${d1Zhi}/${d2Zhi}虽见冲刑害，但别柱见${buffers.slice(0, 2).join('、')}，形成合解缓冲条件`);
    } else {
      crossPillarModulations.push(`日支${d1Zhi}/${d2Zhi}冲刑害无别柱六合或跨盘合局直接化解，须待岁运合支调和`);
    }
  }

  // 检查“合中有冲”：双方日支六合或天地德合时，别柱是否冲刑日支
  if (dayHasBranchHe || dayHasStemHe) {
    const disruptingPairs = otherDayPairs.filter((pair) => pair.relations.some(branchClash));
    if (disruptingPairs.length) {
      const items = disruptingPairs
        .slice(0, 2)
        .map((pair) => `第一人${labels[pair.person1Pillar]}${pair.person1GanZhi}与第二人${labels[pair.person2Pillar]}${pair.person2GanZhi}（${pair.relations.filter(isBranchClash).map((r) => r.name).join('、')}）`);
      crossPillarModulations.push(`合中有冲（别柱牵制）：日柱虽见合和，但别柱${items.join('；')}对日支构成冲刑害牵制`);
    }
  }

  const monthHasHe = monthPair?.relations.some(isHarmony);
  const monthHasClash = monthPair?.relations.some(isClash);
  const monthBalance = monthHasHe && monthHasClash ? 'mixed' : monthHasHe && dayHasBranchClash ? 'relieves'
    : monthHasClash && (dayHasBranchHe || dayHasStemHe) ? 'disrupts'
    : monthHasClash ? 'clashes' : monthHasHe ? 'harmonizes' : undefined;
  if (monthBalance) crossPillarModulations.push(fillTemplate(tables.monthBalance[monthBalance], { relations: monthRels.join('、') }));

  let harmonyCount = combinations.length;
  let clashHarmCount = 0;
  for (const pair of comparisons) {
    for (const rel of pair.relations) {
      if (isHarmony(rel)) harmonyCount++;
      else if (isClash(rel)) clashHarmCount++;
    }
  }

  const overallBalanceTag: BaziSynastryBalanceResult['overallBalanceTag'] =
    harmonyCount === 0 && clashHarmCount === 0 ? '干支平和'
    : harmonyCount > clashHarmCount ? '合多于冲'
    : clashHarmCount > harmonyCount ? '冲刑多于合' : '合冲并见';

  return {
    usefulDirection,
    usefulSummary,
    usefulTensions,
    dayPillarPattern,
    dayPillarRelations: dayRels.map((r) => r.subtype ? `${r.name}（${r.subtype}）` : r.name),
    monthPillarRelations: monthRels,
    crossPillarModulations,
    harmonyCount,
    clashHarmCount,
    overallBalanceTag,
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

export async function baziSynastryIndependent(input: Input, context?: RuntimeContext) {
  const data = await buildData(input, context);
  return {
    data,
    summary: {
      title: '八字双人合盘',
      lines: data.compatibility && data.charts.person1 && data.charts.person2
        ? [`第一人日柱：${data.charts.person1.pillars.day.ganZhi}`, `第二人日柱：${data.charts.person2.pillars.day.ganZhi}`]
        : [`双方出生候选共 ${data.candidateComparison!.total} 组`, '尚未选定完整双盘。'],
    },
    prompt: renderBaziSynastryPrompt(data, input.question, input.prompt),
    promptMeta: buildBaziSynastryPromptMeta(data),
  };
}
export async function promptForSavedBaziSynastryIndependent(data: unknown, input: Source, question: string, options: Input['prompt'], context?: RuntimeContext) {
  const savedRules = asRecord(asRecord(data)?.input)?.rules;
  const rules = input.rules ?? baziSynastryIndependentInput.shape.rules.parse(savedRules);
  const expected = await buildData({ ...input, rules }, context);
  assertSavedSnapshotMatch(data, expected, '八字双盘结果与双方出生资料不一致。', 1e-9);
  return { ...renderBaziSynastryPrompt(expected, question, options), promptMeta: buildBaziSynastryPromptMeta(expected) };
}
