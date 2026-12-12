import { kvLines } from '../shared/declarative';
import descriptorData from './data/evidence-descriptors.json';
import type { QimenData, QimenJiuGongGe } from './types';
import { KE_MAP, SHENG_MAP } from '../ganzhi-foundation';
import { getDunJiaStem } from './layout';
import { formatTianPanStars, formatTianPanStems, hasTianPanStar, hasTianPanStem } from './palace';
import { PALACE_FACT_LIMITATION, PALACE_INSIGHT_FACT_LIMITATION, STEM_RELATION_FACT_LIMITATION } from './evidence-types';
import type { QimenCandidateSource, QimenPalaceEvidence, QimenPalaceFact, QimenPalaceInsightFact, QimenStemRelationFact, QimenPatternEvidenceFact } from './evidence-types';
import { formatQimenPatternBasis } from './evidence-patterns';

const GENERATING: Record<string, string> = SHENG_MAP;
const CONTROLLING: Record<string, string> = KE_MAP;

export function describeRelation(from: QimenJiuGongGe, to: QimenJiuGongGe) {
  if (from.element === to.element) {
    return {
      relation: '比和',
      status: '已归类' as const,
      meaning: `${from.name}与${to.name}同属${from.element}，可作同类并行证据`,
    };
  }
  const fromLabel = from.name + from.element;
  const toLabel = to.name + to.element;
  const fromGenerates = GENERATING[from.element] === to.element;
  const toGenerates = GENERATING[to.element] === from.element;
  const action = fromGenerates || toGenerates ? '生' : '克';
  const forward = fromGenerates || (!toGenerates && CONTROLLING[from.element] === to.element);
  if (forward || toGenerates || CONTROLLING[to.element] === from.element) {
    return {
      relation: forward ? `前宫${action}后宫` : `后宫${action}前宫`,
      status: '已归类' as const,
      meaning: forward ? fromLabel + action + toLabel : toLabel + action + fromLabel,
    };
  }
  return {
    relation: '五行平势',
    status: '未归类' as const,
    meaning: `${from.name}与${to.name}未形成显性生克，按各自宫内星门神仪直断`,
  };
}

export function unique(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

export const SCOPE_LABELS = descriptorData.SCOPE_LABELS;

export type QimenEvidenceScope = NonNullable<QimenData['scope']>;

const ACTIVE_SOURCE_BY_SCOPE = descriptorData.ACTIVE_SOURCE_BY_SCOPE as Record<QimenEvidenceScope, QimenCandidateSource>;

export function getActiveSource(data: QimenData): QimenCandidateSource {
  return ACTIVE_SOURCE_BY_SCOPE[data.scope ?? 'hour'];
}

export function getActiveGanZhi(data: QimenData): string {
  switch (data.scope) {
    case 'year':
      return data.ganzhi.year;
    case 'month':
      return data.ganzhi.month;
    case 'day':
      return data.ganzhi.day;
    default:
      return data.ganzhi.hour;
  }
}

export function collectCandidateSources(data: QimenData) {
  const sourceMap = new Map<number, QimenCandidateSource[]>();
  const add = (gong: number | undefined, source: QimenCandidateSource) => {
    if (gong === undefined) return;
    const sources = sourceMap.get(gong);
    if (!sources) sourceMap.set(gong, [source]);
    else if (!sources.includes(source)) sources.push(source);
  };
  const activeGanZhi = getActiveGanZhi(data);
  const activeStem = getDunJiaStem(activeGanZhi);
  const activeSource = getActiveSource(data);
  const scope = data.scope ?? 'hour';
  const dayStem = scope === 'day' || scope === 'hour' ? getDunJiaStem(data.ganzhi.day) : undefined;
  const hourStem = scope === 'hour' ? getDunJiaStem(data.ganzhi.hour) : undefined;
  data.jiuGongGe.forEach((palace) => {
    if (hasTianPanStar(palace, data.zhiFu)) add(palace.gong, '值符落宫');
    if (palace.renPan.door === data.zhiShi) add(palace.gong, '值使落宫');
    if (dayStem && (hasTianPanStem(palace, dayStem) || palace.diPan.stem === dayStem))
      add(palace.gong, '日干落宫');
    if (hourStem && (hasTianPanStem(palace, hourStem) || palace.diPan.stem === hourStem))
      add(palace.gong, '时干落宫');
    if (hasTianPanStem(palace, activeStem) || palace.diPan.stem === activeStem)
      add(palace.gong, activeSource);
  });
  data.palaceInsights?.forEach((item) => add(item.gong, '盘面洞察'));
  data.classicPatterns?.forEach((item) => item.palaces.forEach((gong) => add(gong, '经典格局')));
  return sourceMap;
}

export function appendToGroup<K, T>(groups: Map<K, T[]>, key: K, item: T): void {
  const group = groups.get(key);
  if (group) group.push(item);
  else groups.set(key, [item]);
}

function groupByPalace<T>(items: readonly T[] | undefined, palaceOf: (item: T) => number) {
  const groups = new Map<number, T[]>();
  for (const item of items ?? []) appendToGroup(groups, palaceOf(item), item);
  return groups;
}

export function indexPalaceEvidence(data: QimenData) {
  return {
    voids: groupByPalace(data.voidPalaces, (item) => item.palace),
    stems: groupByPalace(data.stemRelations, (item) => item.gong),
    insights: groupByPalace(data.palaceInsights, (item) => item.gong),
  };
}

type PalaceEvidenceIndex = ReturnType<typeof indexPalaceEvidence>;

export function buildPalaceEvidence(
  data: QimenData,
  palace: QimenJiuGongGe,
  sources: QimenCandidateSource[],
  palacePatternFacts: readonly QimenPatternEvidenceFact[],
  facts: PalaceEvidenceIndex,
): QimenPalaceEvidence {
  const isVoid = facts.voids.has(palace.gong);
  const hasHorse = data.horseStar?.palace === palace.gong;
  const formatPatternFact = (item: QimenPatternEvidenceFact) => {
    const basis = formatQimenPatternBasis(item);
    return basis === item.name ? item.name : `${item.name}：${basis}`;
  };
  const patterns = unique(
    palacePatternFacts
      .filter((item) => item.kind !== '复合格局')
      .map((item) => item.name),
  );
  const stemRelations = unique(
    (facts.stems.get(palace.gong) ?? [])
      .map((item) =>
        item.relation === '命名格局' && item.pattern
          ? `${item.heavenStem}+${item.earthStem}（${item.pattern.replace(/。$/u, '')}）`
          : `${item.heavenStem}+${item.earthStem}（${item.relation}）`,
      ),
  );
  const insights = facts.insights.get(palace.gong) ?? [];
  const hasRiskPattern = palacePatternFacts.some((pattern) => pattern.traditionalTone === '风险');
  const candidateInsights = insights.filter(
    (item) =>
      !(
        item.level === '风险' &&
        (item.summary.includes('门迫') || item.summary.startsWith('该宫带有')) &&
        hasRiskPattern
      ),
  );
  const support = unique([
    ...candidateInsights.filter((item) => item.level === '有利').map((item) => item.summary),
    ...palacePatternFacts.filter((item) => item.traditionalTone === '有利').map(formatPatternFact),
  ]);
  const constraints = unique([
    isVoid ? '宫位逢空（待填实或冲实）' : '',
    ...candidateInsights.filter((item) => item.level === '风险').map((item) => item.summary),
    ...palacePatternFacts.filter((item) => item.traditionalTone === '风险').map((item) => item.name),
  ]);
  return {
    gong: palace.gong,
    palaceFactKey: `九宫:${palace.gong}:${palace.name}`,
    name: palace.name,
    direction: palace.direction,
    element: palace.element,
    sources,
    palace,
    patterns,
    stemRelations,
    support,
    constraints,
    isVoid,
    hasHorse,
  };
}

export function buildPalaceFact(
  data: QimenData,
  palace: QimenJiuGongGe,
  evidence: QimenPalaceEvidence,
  patternFacts: readonly QimenPatternEvidenceFact[],
  facts: PalaceEvidenceIndex,
): QimenPalaceFact {
  const { palaceFactKey, sources: candidateSources } = evidence;
  const voidBranches = unique(
    (facts.voids.get(palace.gong) ?? []).map((item) => item.branch),
  );
  const insights: QimenPalaceInsightFact[] = (facts.insights.get(palace.gong) ?? [])
    .map((item, index) => ({
      key: `qimen:palace-insight:${palace.gong}:${index + 1}`,
      ownerPalaceFactKey: palaceFactKey,
      level: item.level,
      status: '已命中',
      originalText: item.summary,
      promptText: item.summary,
      sources: [...descriptorData.sources.insights],
      limitation: PALACE_INSIGHT_FACT_LIMITATION,
    }));
  const stemRelationFacts: QimenStemRelationFact[] = (facts.stems.get(palace.gong) ?? [])
    .map((item, index) => ({
      key: `qimen:stem-relation:${palace.gong}:${index + 1}`,
      ownerPalaceFactKey: palaceFactKey,
      gong: palace.gong,
      heavenStem: item.heavenStem,
      earthStem: item.earthStem,
      relation: item.relation,
      pattern: item.pattern ?? null,
      status: '已计算',
      promptText: `${item.heavenStem}临${item.earthStem}为${item.relation}${item.pattern ? `，见${item.pattern}` : ''}`,
      sources: [...descriptorData.sources.stemRelationFacts],
      limitation: STEM_RELATION_FACT_LIMITATION,
    }));
  const patternFactKeys = patternFacts.map((item) => item.key);
  const focalSources = candidateSources.filter(
    (s) => s !== '盘面洞察' && s !== '经典格局',
  );
  const promptText = [
    `${palace.name}（${palace.direction}，五行${palace.element}）：天盘干${formatTianPanStems(palace) || '无干'}，九星${formatTianPanStars(palace) || '无星'}，地盘${palace.diPan.stem || '无干'}，人盘${palace.renPan.door || '无门'}，神盘${palace.shenPan.god || '无神'}`,
    ...kvLines([['干克应', evidence.stemRelations.join('；')], ['格局', evidence.patterns.join('、')]]),
    evidence.isVoid ? `空亡${voidBranches.join('、') || '命中'}` : '',
    evidence.hasHorse ? `马星${data.horseStar?.branch ?? ''}（${data.horseStar?.sourceBranch || '未列'}支起）` : '',
    focalSources.length ? `焦点：${focalSources.join('、')}` : '',
  ]
    .filter(Boolean)
    .join('；');
  return {
    key: palaceFactKey,
    status: '已计算',
    gong: palace.gong,
    name: palace.name,
    direction: palace.direction,
    element: palace.element,
    tianPan: palace.tianPan,
    diPan: palace.diPan,
    renPan: palace.renPan,
    shenPan: palace.shenPan,
    candidateSources,
    isVoid: evidence.isVoid,
    voidBranches,
    hasHorse: evidence.hasHorse,
    horseSourceBranch: evidence.hasHorse ? data.horseStar?.sourceBranch : undefined,
    patterns: [...evidence.patterns],
    patternFactKeys,
    stemRelations: [...evidence.stemRelations],
    stemRelationFacts,
    insights,
    support: [...evidence.support],
    constraints: [...evidence.constraints],
    promptText,
    sources: [...descriptorData.sources.palaceFact],
    limitation: PALACE_FACT_LIMITATION,
  };
}
