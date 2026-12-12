import reference from './data/fortune-reference.json';
import { fillTemplate, indexBy, matchRules } from '../shared/declarative';
import type { RuntimeContext } from '../../core/runtime-context';
import {
  getBranchWuxing,
  getLifeStage,
  getStemWuxing,
  getTenStar,
  getVoidBranches,
  isLiuchong,
  isLiuhai,
  isLiuhe,
  isSanxing,
  isStemChong,
  isStemHe,
} from '../ganzhi-foundation';
import { isValidTwoCharGanZhi as isValidGanZhi } from './calibration';
import type { getFortuneCalendar } from './calendar';
import type { FortuneSource } from '../fortune';
import type { BaziPillarHit, FortuneScope, PersonalBaziSummary } from './types';

const LAYER_LABELS: Record<string, string> = reference.LAYER_LABELS;
const scopeLayer = { daily: 'day', monthly: 'month', yearly: 'year' } as const;
const pillarLabels = reference.pillarLabels;
const natalLayers = Object.keys(pillarLabels) as BaziPillarHit['layer'][];
const flowLabel = (scope: FortuneScope) => LAYER_LABELS[scopeLayer[scope]];
const flowPillars = ({ year, month, day }: { year: string; month: string; day: string }) =>
  ({ flowYearGanZhi: year, flowMonthGanZhi: month, flowDayGanZhi: day });

function evalPillarElementMatch(
  ganzhi: string | null | undefined,
  favorable: readonly string[],
  unfavorable: readonly string[],
): 'fav' | 'unfav' | 'neutral' {
  if (!isValidGanZhi(ganzhi ?? undefined)) return 'neutral';
  const stemEl = getStemWuxing(ganzhi![0]!);
  const branchEl = getBranchWuxing(ganzhi![1]!);
  const score =
    (favorable.includes(stemEl) ? 1 : unfavorable.includes(stemEl) ? -1 : 0) +
    (favorable.includes(branchEl) ? 1 : unfavorable.includes(branchEl) ? -1 : 0);
  return score > 0 ? 'fav' : score < 0 ? 'unfav' : 'neutral';
}

export function enrichPersonalBaziSummary(
  summary: PersonalBaziSummary,
  scope: FortuneScope,
): PersonalBaziSummary {
  const activePillar = scope === 'daily' ? summary.flowDayGanZhi
    : scope === 'monthly' ? summary.flowMonthGanZhi : summary.flowYearGanZhi;
  const scopeLabel = flowLabel(scope);
  const activeChangSheng = summary.dayMaster && isValidGanZhi(activePillar)
    ? getLifeStage(summary.dayMaster, activePillar[1]!)
    : undefined;
  const isKongWang = isValidGanZhi(activePillar) && isValidGanZhi(summary.natalPillars.day)
    ? getVoidBranches(summary.natalPillars.day).includes(activePillar[1]! as ReturnType<typeof getVoidBranches>[number])
    : undefined;
  return {
    ...summary,
    ...(activeChangSheng ? { activeChangSheng } : {}),
    ...(isKongWang !== undefined ? { isKongWang } : {}),
    dayunElementMatch: evalPillarElementMatch(summary.dayunGanZhi, summary.favorableWuxing, summary.unfavorableWuxing),
    flowMonthElementMatch: evalPillarElementMatch(summary.flowMonthGanZhi, summary.favorableWuxing, summary.unfavorableWuxing),
    pillarHits: summary.pillarHits ?? collectPillarHits(summary.natalPillars, activePillar, scopeLabel),
  };
}

function collectPillarHits(natal: PersonalBaziSummary['natalPillars'], active: string, label: string): BaziPillarHit[] {
  if (!isValidGanZhi(active)) return [];
  const [aStem, aBranch] = active;
  return natalLayers.flatMap((layer): BaziPillarHit[] => {
    const gz = natal[layer];
    const pillarLabel = pillarLabels[layer];
    if (!isValidGanZhi(gz)) return [];
    const [stem, branch] = gz;
    const clash = isLiuchong(aBranch, branch);
    const stemHe = isStemHe(aStem, stem);
    const subject = `${label}${active}`;
    const natalPillar = `${pillarLabel}${gz}`;
    const hits = matchRules<undefined, [BaziPillarHit['kind'], string]>(undefined, [
      { when: () => active === gz, produce: ['fuyin', `${subject}与本命${natalPillar}伏吟`] },
      { when: () => clash, produce: ['clash', `${subject}六冲${natalPillar}`] },
      { when: () => !clash && isLiuhe(aBranch, branch), produce: ['harmony', `${subject}六合${natalPillar}`] },
      { when: () => isSanxing(aBranch, branch), produce: ['punish', `${subject}相刑${natalPillar}`] },
      { when: () => isLiuhai(aBranch, branch), produce: ['harm', `${subject}相害${natalPillar}`] },
      { when: () => stemHe, produce: ['stem-he', `${label}天干${aStem}五合${pillarLabel}${stem}`] },
      { when: () => !stemHe && isStemChong(aStem, stem), produce: ['stem-chong', `${label}天干${aStem}冲克${pillarLabel}${stem}`] },
    ]);
    return hits.map(([kind, detail]) => ({ layer, pillarLabel, kind, detail }));
  });
}

function unanimous<T>(values: readonly T[]): T | null {
  return values.length && values.every((value) => value === values[0]) ? values[0] : null;
}

function commonItems<T>(lists: readonly T[][]): T[] {
  return (lists[0] ?? []).filter((item) => lists.every((list) => list.includes(item)));
}

function summarizeBranchRelation(
  targetLabel: string,
  targetGz: string,
  natalLabel: string,
  natalGz: string,
): string[] {
  const b1 = targetGz[1] ?? '';
  const b2 = natalGz[1] ?? '';
  const hits: string[] = [];
  if (isLiuchong(b1, b2)) hits.push(`${targetLabel}${targetGz}与${natalLabel}${natalGz}六冲`);
  if (isLiuhe(b1, b2)) hits.push(`${targetLabel}${targetGz}与${natalLabel}${natalGz}六合`);
  if (isLiuhai(b1, b2)) hits.push(`${targetLabel}${targetGz}与${natalLabel}${natalGz}相害`);
  if (isSanxing(b1, b2)) hits.push(`${targetLabel}${targetGz}与${natalLabel}${natalGz}相刑`);
  return hits;
}

function natalBaziFacts(chart: NonNullable<Awaited<ReturnType<typeof import('../bazi')['calculateBaziIndependentData']>>['chart']>) {
  return {
    dayMaster: chart.pillars.day.gan,
    dayMasterElement: chart.pillars.day.stemElement,
    strengthStatus: chart.strength.status,
    pattern: chart.patternOverview.pattern,
    useful: chart.usefulGod.useful,
    favorableWuxing: [...chart.usefulGod.favorableWuxing],
    unfavorableWuxing: [...chart.usefulGod.unfavorableWuxing],
    natalPillars: {
      year: chart.pillars.year.ganZhi,
      month: chart.pillars.month.ganZhi,
      day: chart.pillars.day.ganZhi,
      hour: chart.pillars.hour.ganZhi,
    },
  };
}

export async function computePersonalBazi(
  source: FortuneSource,
  scope: FortuneScope,
  calendar: ReturnType<typeof getFortuneCalendar>,
  anchorIso: string,
  useReferenceTime: boolean,
  context?: RuntimeContext,
): Promise<PersonalBaziSummary | null> {
  const { calculateBaziIndependentData } = await import('../bazi');
  const baziData = await calculateBaziIndependentData({
    ...(source.birth ? { birth: source.birth } : {}),
    ...(source.birthRange ? { birthRange: source.birthRange } : {}),
    ...(source.gender ? { gender: source.gender } : {}),
    ...(useReferenceTime ? { referenceTime: anchorIso } : {}),
  }, context);

  if (baziData.chart) {
    const { chart, located: loc } = baziData;
    const natal = natalBaziFacts(chart);
    const flow = loc ? { year: loc.year.ganZhi, month: loc.month.ganZhi, day: loc.day.ganZhi } : calendar.ganzhi;
    if (!loc) {
      const tenGod = (pillar: string) => getTenStar(chart.pillars.day.gan, pillar[0] ?? '甲');
      return {
        ...natal,
        dayunGanZhi: null,
        ...flowPillars(flow),
        flowTenGods: { year: tenGod(flow.year), month: tenGod(flow.month), day: tenGod(flow.day) },
        interactions: (['year', 'month', 'day'] as const).flatMap((layer) =>
          (['year', 'month', 'day', 'hour'] as const).flatMap((pos) =>
            summarizeBranchRelation(LAYER_LABELS[layer], flow[layer], { year: '年柱', month: '月柱', day: '日柱', hour: '时柱' }[pos], natal.natalPillars[pos]))),
        shenshaHits: [],
        precisionNote: reference.precision.fallback,
      } satisfies PersonalBaziSummary;
    }
    const scopePriority = scope === 'daily'
      ? { day: 0, month: 1, year: 2, dayun: 3 }
      : scope === 'monthly'
        ? { month: 0, day: 1, year: 2, dayun: 3 }
        : { year: 0, dayun: 1, month: 2, day: 3 };
    const allowedFlowLayers = scope === 'daily'
      ? new Set(['year', 'month', 'day', 'dayun'])
      : scope === 'monthly'
        ? new Set(['year', 'month', 'dayun'])
        : new Set(['year', 'dayun']);
    const scopedComparisons = loc.evidence.comparisons.filter(
      (p) => (String(p.source).startsWith('natal') || allowedFlowLayers.has(p.source))
        && (String(p.target).startsWith('natal') || allowedFlowLayers.has(p.target)),
    );
    const sortedComparisons = [...scopedComparisons].sort((a, b) => {
      const pa = Math.min(scopePriority[a.source as keyof typeof scopePriority] ?? 9, scopePriority[a.target as keyof typeof scopePriority] ?? 9);
      const pb = Math.min(scopePriority[b.source as keyof typeof scopePriority] ?? 9, scopePriority[b.target as keyof typeof scopePriority] ?? 9);
      return pa - pb;
    });
    const formatComp = (pair: (typeof sortedComparisons)[number]) => {
      if (!pair.relations.length) return '';
      const src = `${LAYER_LABELS[pair.source] ?? pair.source}${pair.sourceGanZhi}`;
      const dst = `${LAYER_LABELS[pair.target] ?? pair.target}${pair.targetGanZhi}`;
      return `${src}与${dst}：${pair.relations.map(({ name }) => name).join('、')}`;
    };
    const activeBranch = flow[scopeLayer[scope]]?.[1] ?? '';
    const primaryComps = sortedComparisons
      .filter((p) => (p.source === scopeLayer[scope] || p.target === scopeLayer[scope]) && p.relations.length)
      .map(formatComp)
      .filter(Boolean);
    const otherComps = sortedComparisons
      .filter((p) => p.source !== scopeLayer[scope] && p.target !== scopeLayer[scope] && p.relations.length)
      .map(formatComp)
      .filter(Boolean);
    const activeFormations = loc.evidence.formations
      .filter((f) => activeBranch && f.branches.includes(activeBranch))
      .map((f) => `构成${f.branches.join('')}${f.name}${f.element}`);
    const otherFormations = loc.evidence.formations
      .filter((f) => !activeBranch || !f.branches.includes(activeBranch))
      .map((f) => `构成${f.branches.join('')}${f.name}${f.element}`);
    const interactions = [...primaryComps, ...activeFormations, ...otherComps, ...otherFormations];
    const scopeShenshaLayer = loc.shensha.layers.find((layer) => layer.id === scopeLayer[scope]);
    const shenshaHits = [...new Set((scopeShenshaLayer?.entries ?? []).map(({ name }) => name))];
    return {
      ...natal,
      dayunGanZhi: loc.cycle?.ganZhi ?? null,
      ...flowPillars(flow),
      flowTenGods: {
        ...(loc.cycle ? { dayun: loc.cycle.pillar.tenGod } : {}),
        year: loc.year.tenGod,
        month: loc.month.tenGod,
        day: loc.day.tenGod,
      },
      interactions,
      shenshaHits,
    } satisfies PersonalBaziSummary;
  }
  if (!baziData.unknown) return null;
  const { segments, common, commonStrength, commonOrdinaryPattern } = baziData.unknown;
  const dayMaster = unanimous(segments.map(({ pillars }) => pillars.day.gan));
  const commonFav = commonItems(segments.map(({ usefulGod }) => usefulGod.favorableWuxing));
  const commonUnfav = commonItems(segments.map(({ usefulGod }) => usefulGod.unfavorableWuxing));
  const flow = calendar.ganzhi;
  const flowLayer = scopeLayer[scope];
  const candidateHits = segments.map(({ pillars }) => collectPillarHits({
    year: pillars.year.ganZhi,
    month: pillars.month.ganZhi,
    day: pillars.day.ganZhi,
    hour: pillars.hour.ganZhi,
  }, flow[flowLayer], LAYER_LABELS[flowLayer]));
  const relationKey = ({ layer, kind }: BaziPillarHit) => `${layer}:${kind}`;
  const hitIndexes = candidateHits.map((hits) => indexBy(hits, relationKey));
  const relationNames: Record<BaziPillarHit['kind'], string> = reference.relationNames;
  const sharedRelations = new Set<string>();
  const pillarHits = (candidateHits[0] ?? []).flatMap((hit) => {
    const key = relationKey(hit);
    if (!hitIndexes.every((index) => index.has(key))) return [];
    sharedRelations.add(key);
    const detail = unanimous(hitIndexes.map((index) => index.get(key)?.detail));
    return [{ ...hit, detail: detail ?? `${LAYER_LABELS[flowLayer]}${flow[flowLayer]}与各候选本命${hit.pillarLabel}均有${relationNames[hit.kind]}` }];
  });
  const unresolvedPillarRelations = [...new Set(candidateHits.flatMap((hits) => hits
    .filter((hit) => !sharedRelations.has(relationKey(hit))).map(({ layer }) => layer)))];
  const interactions = commonItems(segments.map(({ pillars }) => [
    ...summarizeBranchRelation('流日', flow.day, '日柱', pillars.day.ganZhi),
    ...summarizeBranchRelation('流日', flow.day, '年柱', pillars.year.ganZhi),
    ...summarizeBranchRelation('流月', flow.month, '日柱', pillars.day.ganZhi),
    ...summarizeBranchRelation('流年', flow.year, '日柱', pillars.day.ganZhi),
  ]));
  const flowTenGod = (ganzhi: string) => unanimous(segments.map(({ pillars }) => getTenStar(pillars.day.gan, ganzhi[0]!)));
  const voidBranch = unanimous(segments.map(({ pillars }) =>
    getVoidBranches(pillars.day.ganZhi).some((branch) => branch === flow[flowLayer][1])));
  return {
    dayMaster,
    dayMasterElement: dayMaster ? getStemWuxing(dayMaster) : null,
    strengthStatus: commonStrength ?? '时辰未定（按多候选参考）',
    pattern: commonOrdinaryPattern ?? '时辰未定',
    useful: commonFav.length ? `各候选共同喜${commonFav.join('、')}` : '因出生时辰未定，喜用随候选时段变化',
    favorableWuxing: commonFav,
    unfavorableWuxing: commonUnfav,
    natalPillars: {
      year: common.year ?? '多候选交界',
      month: common.month ?? '多候选交界',
      day: common.day ?? '多候选交界',
      hour: common.hour ?? '未知时辰',
    },
    dayunGanZhi: null,
    ...flowPillars(flow),
    flowTenGods: { year: flowTenGod(flow.year), month: flowTenGod(flow.month), day: flowTenGod(flow.day) },
    pillarHits,
    unresolvedPillarRelations,
    ...(voidBranch !== null ? { isKongWang: voidBranch } : {}),
    interactions,
    shenshaHits: [],
    precisionNote: fillTemplate(reference.precision.unknown, {
      count: segments.length,
      unresolved: unresolvedPillarRelations.length
        ? `本命${unresolvedPillarRelations.map((layer) => LAYER_LABELS[`natal-${layer}`]).join('、')}与当前流运柱的部分关系未定。` : '',
    }),
  } satisfies PersonalBaziSummary;
}
