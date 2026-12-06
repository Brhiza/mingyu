import reference from './data/fortune-reference.json';
import { fillTemplate, indexBy, matchRules } from '../shared/declarative';
import type { RuntimeContext } from '../../core/runtime-context';
import type { resolveBirthClock } from '../birth-time';
import type { ZiweiMonthlySample } from '../ziwei';
import {
  getBranchWuxing,
  getLifeStage,
  getStemWuxing,
  getTenStar,
  getVoidBranches,
  isKe,
  isLiuchong,
  isLiuhai,
  isLiuhe,
  isSanxing,
  isSheng,
  isStemChong,
  isStemHe,
} from '../ganzhi-foundation';
import { remember } from './cache';
import { isValidTwoCharGanZhi as isValidGanZhi } from './calibration';
import type { getFortuneCalendar } from './calendar';
import type { getYearlyMonthWindows } from './timeline';
import type { FortuneSource } from '../fortune';
import type {
  BaziPillarHit,
  FortuneQimenSummary,
  FortuneScope,
  PersonalAstrolabeSummary,
  PersonalBaziSummary,
  PersonalZiweiSummary,
} from './types';

const LAYER_LABELS: Record<string, string> = reference.LAYER_LABELS;
const doorElementMap: Record<string, string> = reference.doorElementMap;
const scopeLayer = { daily: 'day', monthly: 'month', yearly: 'year' } as const;
const pillarLabels = reference.pillarLabels;
const natalLayers = Object.keys(pillarLabels) as BaziPillarHit['layer'][];
const flowLabel = (scope: FortuneScope) => LAYER_LABELS[scopeLayer[scope]];

async function calculateFortuneQimen(scope: FortuneScope, anchorIso: string): Promise<FortuneQimenSummary | null> {
  try {
    const { generateQimen } = await import('../qimen/chart');
    const qScope = scopeLayer[scope];
    const qData = generateQimen(
      new Date(anchorIso),
      'zhuanpan',
      qScope,
      qScope === 'day' ? 'chaibu' : undefined,
      undefined,
      480,
      undefined,
      { evidence: false },
    );
    const zhiShiPalace = qData.jiuGongGe.find((p) => p.renPan.door === qData.zhiShi);
    const voidSet = new Set((qData.voidPalaces ?? []).map((v) => v.palace));
    const countPalaces = (level: '有利' | '风险') => new Set(
      qData.palaceInsights?.filter((item) => item.gong !== 5 && item.level === level).map(({ gong }) => gong),
    ).size;
    const goodPatterns = qData.classicPatterns?.filter(({ type }) => type === 'good') ?? [];
    const badPatterns = qData.classicPatterns?.filter(({ type }) => type === 'bad') ?? [];
    const el = doorElementMap[qData.zhiShi];
    const palaceEl = zhiShiPalace?.element;
    const relation = palaceEl && el
      ? el === palaceEl ? '比和'
        : isSheng(palaceEl, el) ? '宫生门' : isSheng(el, palaceEl) ? '门生宫' : isKe(el, palaceEl) ? '门迫' : '宫克门'
      : undefined;

    const { getDunJiaStem } = await import('../qimen/layout');
    const activeStem = getDunJiaStem(qData.ganzhi[qScope]);
    const stemPalace = qData.jiuGongGe.find(
      (p) => p.gong !== 5 && (p.tianPan.stem === activeStem || p.tianPan.companionStem === activeStem),
    );
    const stemDoorEl = stemPalace && doorElementMap[stemPalace.renPan.door];
    const stemPalaceLevel = stemPalace && qData.palaceInsights?.find(({ gong }) => gong === stemPalace.gong)?.level;
    const fields = {
      topGoodPattern: goodPatterns[0]?.name,
      topBadPattern: badPatterns[0]?.name,
      goodDirection: qData.directions?.goodDirections?.[0]?.direction,
      avoidDirection: qData.directions?.avoidDirections?.[0]?.direction,
      horseDirection: qData.horseStar?.name,
      lunarPhase: qData.seasonality?.lunarPhase,
      seasonRelation: qData.seasonality?.seasonRelation,
    };

    return {
      juLabel: `${qData.isYangDun ? '阳' : '阴'}${qData.juShu}局`,
      zhiFu: qData.zhiFu,
      zhiShi: qData.zhiShi,
      zhiShiPalace: zhiShiPalace?.name ?? '',
      zhiShiDirection: zhiShiPalace?.direction ?? '',
      zhiShiGod: zhiShiPalace?.shenPan.god ?? '',
      zhiShiVoid: zhiShiPalace ? voidSet.has(zhiShiPalace.gong) : false,
      ...(relation ? { doorPalaceRelation: relation } : {}),
      ...(stemPalaceLevel ? { stemPalaceLevel } : {}),
      ...(stemPalace ? { stemPalaceVoid: voidSet.has(stemPalace.gong), stemPalaceMenPo: Boolean(stemDoorEl && isKe(stemDoorEl, stemPalace.element)) } : {}),
      goodPalaceCount: countPalaces('有利'),
      riskPalaceCount: countPalaces('风险'),
      goodPatternCount: goodPatterns.filter(({ name }) => name !== '宫生门' && name !== '门生宫').length,
      badPatternCount: badPatterns.filter(({ name }) => name !== '门迫').length,
      ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value)),
    };
  } catch {
    return null;
  }
}

const fortuneQimen = new Map<string, ReturnType<typeof calculateFortuneQimen>>();
export async function fortuneQimenAt(scope: FortuneScope, anchorIso: string) {
  const key = `${scope}:${anchorIso}`;
  const pending = remember(fortuneQimen, key, 128, () => calculateFortuneQimen(scope, anchorIso));
  const summary = await pending;
  if (summary) return { ...summary };
  if (fortuneQimen.get(key) === pending) fortuneQimen.delete(key);
  return null;
}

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
  if (score > 0) return 'fav';
  if (score < 0) return 'unfav';
  return 'neutral';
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

type AstrolabeCalculator = typeof import('../astrolabe')['calculateFortuneAstrolabeData'];
const astrolabeTransits = new Map<string, ReturnType<AstrolabeCalculator>>();

async function fortuneAstrolabeAt(birth: Parameters<AstrolabeCalculator>[0], flow: Parameters<AstrolabeCalculator>[1]) {
  const key = JSON.stringify([birth, flow]);
  const pending = remember(astrolabeTransits, key, 96, async () =>
    (await import('../astrolabe')).calculateFortuneAstrolabeData(birth, flow));
  try {
    // The saved payload exposes aspect rows and any return highlights.
    return structuredClone(await pending);
  } catch (error) {
    if (astrolabeTransits.get(key) === pending) astrolabeTransits.delete(key);
    throw error;
  }
}

const flowPillars = ({ year, month, day }: { year: string; month: string; day: string }) =>
  ({ flowYearGanZhi: year, flowMonthGanZhi: month, flowDayGanZhi: day });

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
          summarizeBranchRelation(LAYER_LABELS[layer], flow[layer], '日柱', natal.natalPillars.day)),
        shenshaHits: [],
        precisionNote: reference.precision.fallback,
      } satisfies PersonalBaziSummary;
    }
    const interactions = loc.evidence.comparisons.flatMap((pair) => {
      if (!pair.relations.length) return [];
      const src = `${LAYER_LABELS[pair.source] ?? pair.source}${pair.sourceGanZhi}`;
      const dst = `${LAYER_LABELS[pair.target] ?? pair.target}${pair.targetGanZhi}`;
      return [`${src}与${dst}：${pair.relations.map(({ name }) => name).join('、')}`];
    });
    interactions.push(...loc.evidence.formations.map((f) => `构成${f.branches.join('')}${f.name}${f.element}`));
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

export async function computePersonalZiwei(
  source: FortuneSource,
  anchorIso: string,
  useReferenceTime: boolean,
  yearlyMonthWindows?: ReturnType<typeof getYearlyMonthWindows>,
): Promise<{
  summary: PersonalZiweiSummary | null;
  majorStars: string[];
  monthlySamples?: ZiweiMonthlySample[];
  omittedReason?: string;
}> {
  if (!source.birth || !source.gender) {
    return { summary: null, majorStars: [], omittedReason: source.birth ? reference.omissions.ziweiGender : reference.omissions.ziweiRange };
  }
  try {
    const { collectZiweiMajorStars, calculateZiweiIndependentData } = await import('../ziwei');
    const zwData = await calculateZiweiIndependentData({
      birth: source.birth,
      gender: source.gender,
      ...(useReferenceTime ? { referenceTime: anchorIso } : {}),
    }, yearlyMonthWindows?.map(({ midTs }) => midTs), undefined, undefined);
    if (!('unknown' in zwData) && zwData.reference) {
      const majorStars = collectZiweiMajorStars(zwData.natal.palaces);
      const layers = zwData.reference.layers;
      const palace = (layer: keyof Pick<typeof layers, 'yearly' | 'monthly' | 'daily'>) => zwData.natal.palaces[layers[layer].index]?.name;
      const mutagens = (layer: Parameters<typeof palace>[0]) => layers[layer].mutagenPlacements.map(
        ({ mutagen, star, natalPalace }) => ({ mutagen, star, targetPalace: natalPalace }),
      );
      return {
        summary: {
          natalMingPalace: zwData.natal.soulBranch,
          yearlyPalace: palace('yearly'),
          yearlyMutagens: mutagens('yearly'),
          monthlyPalace: palace('monthly'),
          monthlyMutagens: mutagens('monthly'),
          dailyPalace: palace('daily'),
          dailyMutagens: mutagens('daily'),
        },
        majorStars,
        monthlySamples: zwData.monthlySamples,
      };
    }
    return 'unknown' in zwData
      ? { summary: null, majorStars: [], omittedReason: reference.omissions.ziweiClock }
      : { summary: null, majorStars: [], monthlySamples: zwData.monthlySamples, omittedReason: reference.omissions.ziweiBeforeBirth };
  } catch (err) {
    return { summary: null, majorStars: [], omittedReason: err instanceof Error ? err.message : reference.omissions.ziweiFallback };
  }
}

export async function computePersonalAstrolabe(
  source: FortuneSource,
  resolvedBirth: ReturnType<typeof resolveBirthClock> | undefined,
  scope: FortuneScope,
  year: number,
  month: number,
  day: number,
): Promise<{
  summary: PersonalAstrolabeSummary | null;
  omittedReason?: string;
}> {
  const birth = source.birth;
  if (!birth || !resolvedBirth) {
    return { summary: null, omittedReason: reference.omissions.astroClock };
  }
  if (!source.location) {
    return { summary: null, omittedReason: reference.omissions.astroLocation };
  }
  if (birth.timezone === undefined && !birth.timeZoneId && !birth.applyChinaDst) {
    return { summary: null, omittedReason: reference.omissions.astroZone };
  }
  try {
    const flowRef =
      scope === 'daily'
        ? ({ kind: 'day', year, month, day } as const)
        : scope === 'monthly'
          ? ({ kind: 'month', year, month } as const)
          : ({ kind: 'year', year } as const);
    const summary = await fortuneAstrolabeAt({
      ...resolvedBirth.localTime,
      latitude: source.location.latitude,
      longitude: source.location.longitude,
      timezone: resolvedBirth.timezone,
      ...(resolvedBirth.timeZoneId && !('usedChinaDstCorrection' in resolvedBirth && resolvedBirth.usedChinaDstCorrection)
        ? { timeZoneId: resolvedBirth.timeZoneId }
        : {}),
    }, {
      reference: flowRef,
      techniques: scope === 'yearly' ? ['transit', 'solar-return'] : ['transit'],
    });
    return { summary };
  } catch (err) {
    return { summary: null, omittedReason: err instanceof Error ? err.message : reference.omissions.astroFallback };
  }
}
