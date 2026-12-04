import reference from './fortune/data/fortune-reference.json';
import report from './fortune/data/fortune-report.json';
import { bulletList, formatSections, indexBy, kvLines, matchRules, fillTemplate } from './shared/declarative';
import type { z } from 'zod';
import { sameJsonValue } from '../core/json-value';
import type { RuntimeContext } from '../core/runtime-context';
import type { fortuneInput } from '../schemas/birth';
import { resolveBirthClock } from './birth-time';
import type { ZiweiMonthlySample } from './ziwei';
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
  isSheng,
  isKe,
  isStemChong,
  isStemHe,
} from './ganzhi-foundation';
import { chinaParts } from './luck';
import { getFortuneCalendar, getMonthlyWuyunStep, getYearlyWuyun } from './fortune/calendar';
import { buildFortuneOverview } from './fortune/scoring';
import { remember } from './fortune/cache';
import { isValidTwoCharGanZhi as isValidGanZhi } from './fortune/calibration';

import { buildDailyHoursTimeline, buildMonthlyTimeline, buildYearlyMonthsTimeline, getYearlyMonthWindows } from './fortune/timeline';
import type {
  BaziPillarHit,
  FortuneQimenSummary,
  FortuneScope,
  FortuneTopic,
  PersonalAstrolabeSummary,
  PersonalBaziSummary,
  PersonalZiweiSummary,
} from './fortune/types';

type Input = z.infer<typeof fortuneInput>;
export type FortuneSource = Omit<Input, 'question' | 'prompt'>;

const SCOPE_LABELS: Record<FortuneScope, string> = reference.SCOPE_LABELS;
const TOPIC_LABELS: Record<FortuneTopic, string> = reference.TOPIC_LABELS;
const LAYER_LABELS: Record<string, string> = reference.LAYER_LABELS;

const pad2 = (n: number) => String(n).padStart(2, '0');

function daysInSolarMonth(year: number, month: number): number {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return month === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function resolveTargetDate(
  scope: FortuneScope,
  target: Input['target'],
  currentTimeIso: string,
): { year: number; month: number; day: number; anchorIso: string; targetLabel: string } {
  const parsedNow = Date.parse(currentTimeIso);
  const baseTs = Number.isFinite(parsedNow) ? parsedNow : Date.now();
  const nowParts = chinaParts(baseTs);

  const year = target?.year ?? nowParts.year;
  const month = scope === 'yearly' ? (target?.month ?? 6) : (target?.month ?? nowParts.month);
  const rawDay = scope === 'daily' ? (target?.day ?? nowParts.day) : 15;

  const maxDay = daysInSolarMonth(year, month);
  if (rawDay < 1 || rawDay > maxDay) {
    throw new Error(`${year}年${month}月没有第 ${rawDay} 日，请检查目标日期。`);
  }

  const day = rawDay;
  const anchorIso = `${year}-${pad2(month)}-${pad2(day)}T12:00:00+08:00`;
  const targetLabel =
    scope === 'daily'
      ? `${year}年${month}月${day}日`
      : scope === 'monthly'
        ? `${year}年${month}月`
        : `${year}年`;
  return { year, month, day, anchorIso, targetLabel };
}

const doorElementMap: Record<string, string> = reference.doorElementMap;

async function calculateFortuneQimen(scope: FortuneScope, anchorIso: string): Promise<FortuneQimenSummary | null> {
  try {
    const { generateQimen } = await import('./qimen/chart');
    const qScope = scopeLayer[scope];
    const qData = generateQimen(new Date(anchorIso), 'zhuanpan', qScope,
      qScope === 'day' ? 'chaibu' : undefined, undefined, 480, undefined, { evidence: false });
    const zhiShiPalace = qData.jiuGongGe.find((p) => p.renPan.door === qData.zhiShi);
    const voidSet = new Set((qData.voidPalaces ?? []).map((v) => v.palace));
    const countPalaces = (level: '有利' | '风险') => new Set(
      qData.palaceInsights?.filter((item) => item.gong !== 5 && item.level === level).map(({ gong }) => gong),
    ).size;
    const goodPatterns = qData.classicPatterns?.filter(({ type }) => type === 'good') ?? [];
    const badPatterns = qData.classicPatterns?.filter(({ type }) => type === 'bad') ?? [];
    const el = doorElementMap[qData.zhiShi], palaceEl = zhiShiPalace?.element;
    const relation = palaceEl && el ? el === palaceEl ? '比和'
      : isSheng(palaceEl, el) ? '宫生门' : isSheng(el, palaceEl) ? '门生宫' : isKe(el, palaceEl) ? '门迫' : '宫克门' : undefined;

    const { getDunJiaStem } = await import('./qimen/layout');
    const activeStem = getDunJiaStem(qData.ganzhi[qScope]);
    const stemPalace = qData.jiuGongGe.find(
      (p) => p.gong !== 5 && (p.tianPan.stem === activeStem || p.tianPan.companionStem === activeStem),
    );
    const stemDoorEl = stemPalace && doorElementMap[stemPalace.renPan.door];
    const stemPalaceLevel = stemPalace && qData.palaceInsights?.find(({ gong }) => gong === stemPalace.gong)?.level;
    const fields = {
      topGoodPattern: goodPatterns[0]?.name, topBadPattern: badPatterns[0]?.name,
      goodDirection: qData.directions?.goodDirections?.[0]?.direction, avoidDirection: qData.directions?.avoidDirections?.[0]?.direction,
      horseDirection: qData.horseStar?.name, lunarPhase: qData.seasonality?.lunarPhase, seasonRelation: qData.seasonality?.seasonRelation,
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
      goodPalaceCount: countPalaces('有利'), riskPalaceCount: countPalaces('风险'),
      goodPatternCount: goodPatterns.filter(({ name }) => name !== '宫生门' && name !== '门生宫').length,
      badPatternCount: badPatterns.filter(({ name }) => name !== '门迫').length,
      ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value)),
    };
  } catch {
    return null;
  }
}

const fortuneQimen = new Map<string, ReturnType<typeof calculateFortuneQimen>>();
async function fortuneQimenAt(scope: FortuneScope, anchorIso: string) {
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

function enrichPersonalBaziSummary(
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

const scopeLayer = { daily: 'day', monthly: 'month', yearly: 'year' } as const;
const pillarLabels = reference.pillarLabels;
const natalLayers = Object.keys(pillarLabels) as BaziPillarHit['layer'][];
const flowLabel = (scope: FortuneScope) => LAYER_LABELS[scopeLayer[scope]];

function collectPillarHits(natal: PersonalBaziSummary['natalPillars'], active: string, label: string): BaziPillarHit[] {
  if (!isValidGanZhi(active)) return [];
  const [aStem, aBranch] = active;
  return natalLayers.flatMap((layer): BaziPillarHit[] => {
    const gz = natal[layer], pillarLabel = pillarLabels[layer];
    if (!isValidGanZhi(gz)) return [];
    const [stem, branch] = gz;
    const clash = isLiuchong(aBranch, branch), stemHe = isStemHe(aStem, stem);
    const subject = `${label}${active}`, natalPillar = `${pillarLabel}${gz}`;
    const hits = matchRules<undefined, [BaziPillarHit['kind'], string]>(undefined, [
      { when: () => active === gz, produce: ['fuyin', `${subject}与本命${natalPillar}伏吟`] },
      { when: () => clash, produce: ['clash', `${subject}六冲${natalPillar}`] },
      { when: () => !clash && isLiuhe(aBranch, branch), produce: ['harmony', `${subject}六合${natalPillar}`] },
      { when: () => aBranch !== branch && isSanxing(aBranch, branch), produce: ['punish', `${subject}相刑${natalPillar}`] },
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
  if (b1 !== b2 && isSanxing(b1, b2)) hits.push(`${targetLabel}${targetGz}与${natalLabel}${natalGz}相刑`);
  return hits;
}

function natalBaziFacts(chart: NonNullable<Awaited<ReturnType<typeof import('./bazi')['calculateBaziIndependentData']>>['chart']>) {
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

type AstrolabeCalculator = typeof import('./astrolabe')['calculateFortuneAstrolabeData'];
const astrolabeTransits = new Map<string, ReturnType<AstrolabeCalculator>>();

async function fortuneAstrolabeAt(birth: Parameters<AstrolabeCalculator>[0], flow: Parameters<AstrolabeCalculator>[1]) {
  const key = JSON.stringify([birth, flow]);
  const pending = remember(astrolabeTransits, key, 96, async () =>
    (await import('./astrolabe')).calculateFortuneAstrolabeData(birth, flow));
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

async function computeFortune(
  source: FortuneSource,
  effectiveTimeIso: string,
  context?: RuntimeContext,
) {
  const scope: FortuneScope = source.scope ?? 'daily';
  const { year, month, day, anchorIso, targetLabel } = resolveTargetDate(scope, source.target, effectiveTimeIso);
  const calendar = getFortuneCalendar(year, month, day), anchorTs = Date.parse(anchorIso);
  const yearlyMonthWindows = scope === 'yearly' ? getYearlyMonthWindows(year) : undefined;
  const yearlyWuyun = scope === 'yearly' ? getYearlyWuyun(year) : undefined;
  const { summary: wuyunSummary = null, facts: wuyunFacts = null, qiSteps } = yearlyWuyun ?? {};
  const wuyunMonthStepKind = scope === 'monthly' ? getMonthlyWuyunStep(year, anchorTs) : null;

  const hasCase = Boolean(source.birth || source.birthRange);
  const omitted: Array<{ system: string; reason: string }> = [];

  let baziSummary: PersonalBaziSummary | null = null;
  let ziweiSummary: PersonalZiweiSummary | null = null;
  let ziweiMonthlySamples: ZiweiMonthlySample[] | undefined;
  let ziweiMajorStars: string[] = [];
  let astrolabeSummary: PersonalAstrolabeSummary | null = null;

  const qimenTask = fortuneQimenAt(scope, anchorIso);

  if (hasCase) {
    const birth = source.birth;
    const resolvedBirth = birth?.clock.kind === 'exact'
      ? resolveBirthClock({ ...birth, ...birth.clock })
      : undefined;
    const canAttachExactRef = resolvedBirth !== undefined && source.gender !== undefined;
    const useReferenceTime = canAttachExactRef && anchorTs >= resolvedBirth.utcTimestamp;
    if (canAttachExactRef && !useReferenceTime) omitted.push({ system: '流运大运对比', reason: reference.omissions.beforeBirth });

    const baziTask = (async () => {
      const { calculateBaziIndependentData } = await import('./bazi');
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
            shenshaHits: [], precisionNote: reference.precision.fallback,
          } satisfies PersonalBaziSummary;
        }
        const interactions = loc.evidence.comparisons.flatMap((pair) => {
          if (!pair.relations.length) return [];
          const src = `${LAYER_LABELS[pair.source] ?? pair.source}${pair.sourceGanZhi}`;
          const dst = `${LAYER_LABELS[pair.target] ?? pair.target}${pair.targetGanZhi}`;
          return [`${src}与${dst}：${pair.relations.map(({ name }) => name).join('、')}`];
        });
        interactions.push(...loc.evidence.formations.map((f) => `构成${f.branches.join('')}${f.name}${f.element}`));
        return {
          ...natal,
          dayunGanZhi: loc.cycle?.ganZhi ?? null,
          ...flowPillars(flow),
          flowTenGods: { ...(loc.cycle ? { dayun: loc.cycle.pillar.tenGod } : {}),
            year: loc.year.tenGod, month: loc.month.tenGod, day: loc.day.tenGod },
          interactions, shenshaHits: [...new Set(loc.shensha.layers.flatMap(({ entries }) => entries.map(({ name }) => name)))],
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
        year: pillars.year.ganZhi, month: pillars.month.ganZhi, day: pillars.day.ganZhi, hour: pillars.hour.ganZhi,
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
          count: segments.length, unresolved: unresolvedPillarRelations.length
            ? `本命${unresolvedPillarRelations.map((layer) => LAYER_LABELS[`natal-${layer}`]).join('、')}与当前流运柱的部分关系未定。` : '',
        }),
      } satisfies PersonalBaziSummary;
    })();

    const ziweiTask = (async (): Promise<{
      summary: PersonalZiweiSummary | null;
      majorStars: string[];
      monthlySamples?: ZiweiMonthlySample[];
      omittedReason?: string;
    }> => {
      if (!source.birth || !source.gender) {
        return { summary: null, majorStars: [], omittedReason: source.birth ? reference.omissions.ziweiGender : reference.omissions.ziweiRange };
      }
      try {
        const { collectZiweiMajorStars, calculateZiweiIndependentData } = await import('./ziwei');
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
              yearlyPalace: palace('yearly'), yearlyMutagens: mutagens('yearly'),
              monthlyPalace: palace('monthly'), monthlyMutagens: mutagens('monthly'),
              dailyPalace: palace('daily'), dailyMutagens: mutagens('daily'),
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
    })();

    const astroTask = (async (): Promise<{
      summary: PersonalAstrolabeSummary | null;
      omittedReason?: string;
    }> => {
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
    })();

    const [baziOutcome, ziweiOutcome, astroOutcome] = await Promise.all([baziTask, ziweiTask, astroTask]);
    baziSummary = baziOutcome ? enrichPersonalBaziSummary(baziOutcome, scope) : null;
    ziweiSummary = ziweiOutcome.summary;
    ziweiMajorStars = ziweiOutcome.majorStars;
    ziweiMonthlySamples = ziweiOutcome.monthlySamples;
    astrolabeSummary = astroOutcome.summary;
    for (const [system, reason] of [['紫微流运', ziweiOutcome.omittedReason], ['西洋星盘行运', astroOutcome.omittedReason]]) {
      if (reason) omitted.push({ system: system!, reason });
    }
  }

  const qimenSummary = await qimenTask;

  // 构建时间轴（日运13时辰 / 月运全月日历 / 年运12流月）
  const dailyHours = scope === 'daily' ? buildDailyHoursTimeline(year, month, day, baziSummary) : undefined;
  const monthlyTimeline = scope === 'monthly' ? buildMonthlyTimeline(year, month, baziSummary) : undefined;
  const yearlyMonths = yearlyMonthWindows ? buildYearlyMonthsTimeline(yearlyMonthWindows, baziSummary, ziweiMonthlySamples, qiSteps) : undefined;

  const overview = buildFortuneOverview({
    scope,
    calendar,
    qimen: qimenSummary,
    bazi: baziSummary,
    ziwei: ziweiSummary,
    astrolabe: astrolabeSummary,
    wuyunSummary,
    wuyunRelation: yearlyWuyun?.relation ?? null,
    wuyunMonthStepKind,
    hours: dailyHours,
    monthlyDays: monthlyTimeline?.days,
    yearlyMonths,
  });

  return {
    input: { ...source, scope, target: { year, month, day } },
    scope,
    scopeLabel: SCOPE_LABELS[scope],
    targetLabel,
    mode: hasCase ? ('personalized' as const) : ('general' as const),
    caseName: source.caseName ?? null,
    calendar,
    qimenSummary,
    wuyunSummary,
    wuyunFacts,
    baziSummary,
    ziweiSummary,
    ziweiMajorStars,
    astrolabeSummary,
    omitted,
    overview,
    timeline: {
      ...(dailyHours ? { hours: dailyHours } : {}),
      ...monthlyTimeline,
      ...(yearlyMonths ? { months: yearlyMonths } : {}),
    },
  };
}

type ComputedFortune = Awaited<ReturnType<typeof computeFortune>>;

const renderMd = (entries: ReadonlyArray<readonly [string, string | false | undefined | null]>) =>
  bulletList(kvLines(entries.map(([label, value]) => [`**${label}**`, value || undefined]))).join('\n');

function personalFacts(computed: ComputedFortune, full: boolean, dayCounts: Record<'优选' | '平稳' | '慎用', number>,
  monthCounts: Record<'旺' | '平' | '谨', number>, terms: string) {
  const { baziSummary: bazi, calendar: cal, qimenSummary: qimen, ziweiSummary: ziwei,
    astrolabeSummary: astro, wuyunSummary: wuyun, scope } = computed;
  const copy = reference.baziFacts;
  const qimenLine = qimen && fillTemplate(copy.qimen, {
    juLabel: qimen.juLabel, zhiFu: qimen.zhiFu, zhiShi: qimen.zhiShi,
    zhiShiPalace: qimen.zhiShiPalace, zhiShiGod: qimen.zhiShiGod, void: bazi && qimen.zhiShiVoid ? '·空亡' : '',
  });
  if (bazi) {
    const layers = (['year', 'month', 'day'] as const).slice(0, scope === 'yearly' ? 1 : scope === 'monthly' ? 2 : 3);
    const layerPillars = { year: bazi.flowYearGanZhi, month: bazi.flowMonthGanZhi, day: bazi.flowDayGanZhi };
    const flow = layers.map((layer) => `${LAYER_LABELS[layer]} ${layerPillars[layer]}（${bazi.flowTenGods[layer] ?? '十神未定'}）`);
    if (bazi.dayunGanZhi) flow.unshift(`大运 ${bazi.dayunGanZhi}（${bazi.flowTenGods.dayun}）`);
    const effects = ziwei ? layers.flatMap((layer) => {
      const prefix = layer === 'day' ? 'daily' : layer === 'month' ? 'monthly' : 'yearly';
      const palace = ziwei[`${prefix}Palace`];
      const mutagens = ziwei[`${prefix}Mutagens`];
      return palace ? [`${LAYER_LABELS[layer]}入${palace}（${mutagens.map((m) => `${m.star}化${m.mutagen}→${m.targetPalace}`).join('、')}）`] : [];
    }) : [];
    return renderMd([
      ['八字主干', fillTemplate(copy.natal, { ...bazi.natalPillars,
        master: bazi.dayMaster ? bazi.dayMaster + bazi.dayMasterElement : '未定', strength: bazi.strengthStatus, pattern: bazi.pattern })],
      ['喜忌方向', fillTemplate(copy.elements, { useful: bazi.useful,
        good: bazi.favorableWuxing.join('、') || '中和随运调衡', bad: bazi.unfavorableWuxing.join('、') || '随岁运偏颇防忌' })],
      ['流运层', flow.join(' · ')],
      ['干支互动', bazi.interactions.slice(0, full ? 12 : 5).join('；')],
      ['岁运神煞', bazi.shenshaHits.join('、')], ['紫微流运', effects.join('；')],
      ['西洋行运', astro && fillTemplate(copy.astro, { sun: astro.sunSign, moon: astro.moonSign, asc: astro.ascSign,
        aspects: astro.topAspects.map((a) => `${a.movingName}${a.aspectLabel}${a.natalName}(${a.strength}%)`).join('、') || '无明显紧相位' })],
      ['奇门局象', qimenLine], ['精度提示', bazi.precisionNote],
    ]);
  }
  if (scope === 'daily') return renderMd([
    ['建除与值神', `${cal.dayOfficer}日 · ${cal.twelveStar} · ${cal.twentyEightStar}宿 · ${cal.nineStar}`],
    ['吉神方位', `喜神${cal.dailyDirections.joy} · 财神${cal.dailyDirections.wealth} · 福神${cal.dailyDirections.mascot} · ${cal.clash}`],
    ['奇门局象', qimenLine],
    ['黄历宜忌', `宜「${cal.recommends.slice(0, 6).join('、') || '常规事务'}」｜忌「${cal.avoids.slice(0, 6).join('、') || '过度折腾'}」`],
    ['五运六气', wuyun],
  ]);
  if (scope === 'monthly') return renderMd([
    ['流月基准', `${cal.ganzhi.year}年 · ${cal.ganzhi.month}月（纳音 ${cal.nayin.month}） · ${cal.nineStar}`],
    ['月度节气', terms || cal.solarTerm],
    ['全月节奏', `优选 ${dayCounts.优选} 天、平稳 ${dayCounts.平稳} 天、慎用 ${dayCounts.慎用} 天`], ['岁运底色', wuyun],
  ]);
  return renderMd([
    ['流年基准', `${cal.ganzhi.year}年（纳音 ${cal.nayin.year}） · ${cal.nineStar}`], ['五运六气', wuyun],
    ['全年流月', `旺月 ${monthCounts.旺} 个、平稳 ${monthCounts.平} 个、谨慎 ${monthCounts.谨} 个`],
  ]);
}

function buildFortuneSections(computed: ComputedFortune, detailMode: 'compact' | 'full' = 'compact') {
  const { overview, calendar: cal, scope, timeline, targetLabel, wuyunSummary } = computed;
  const scopeTitle = targetLabel + computed.scopeLabel;
  const personal = computed.mode === 'personalized';
  const subjectLabel = personal ? `定制案例「${computed.caseName || '当前命主'}」` : report.subject;
  const terms = timeline.solarTerms?.map((s) => `${s.name}（${s.date} ${s.time}）`).join('、') ?? '';
  const shortTerms = timeline.solarTerms?.map((s) => `${s.name} ${s.date}`).join('、') ?? '';
  const calendarLine = scope === 'daily'
    ? `${cal.targetDate}（${cal.lunarDate} · ${cal.weekday} · ${cal.solarTerm}）｜干支 ${cal.ganzhi.year}年 ${cal.ganzhi.month}月 ${cal.ganzhi.day}日`
    : scope === 'monthly'
      ? `${targetLabel}（${cal.ganzhi.year}年 · 节气月参考 ${cal.ganzhi.month}月）${shortTerms ? `｜交节：${shortTerms}` : ''}`
      : `${targetLabel}（流年干支 ${cal.ganzhi.year} · 纳音 ${cal.nayin.year}）${wuyunSummary ? `｜${wuyunSummary}` : ''}`;
  const dayCounts = { 优选: 0, 平稳: 0, 慎用: 0 }, monthCounts = { 旺: 0, 平: 0, 谨: 0 };
  for (const { rating } of timeline.days ?? []) dayCounts[rating]++;
  for (const { trend } of timeline.months ?? []) monthCounts[trend]++;
  const overviewMd = [
    `**${overview.headline}**`, '',
    ...bulletList(kvLines([['综合趋势', `**${overview.overallTier}（${overview.overallScore} / 100）**`],
      ['关键词', overview.keywords.join(' · ')], ['历法基准', calendarLine]])),
    '', '### 五维本地评估', ...overview.dimensions.map((d) => `- **${d.label}**（${d.trend} · ${d.score}分）：${d.summary}`),
  ].join('\n');
  const factorsMd = overview.scoreFactors.map((f) => `- **${f.label}**（${f.impact > 0 ? '+' : ''}${f.impact}）：${f.detail}`).join('\n')
    || reference.summaryFallback;
  const personalMd = personalFacts(computed, detailMode === 'full', dayCounts, monthCounts, terms);
  const dayExamples = (kind: '优选' | '慎用', limit: number) => timeline.days?.filter((d) => d.rating === kind)
    .slice(0, limit).map((d) => `${d.day}日(${d.dayGanZhi}/${d.tag})`).join('、');
  const timelineMd = timeline.hours ? timeline.hours.map((h) => `- **${h.name}（${h.range} · ${h.ganzhi}）**：【${h.rating}】${h.note}`).join('\n')
    : timeline.days ? renderMd([
      ['本月节气', terms], ['优选日参考', dayExamples('优选', 8) || '整体均衡'], ['慎用留意日', dayExamples('慎用', 6) || '无显著高危日'],
    ]) : timeline.months?.map((m) =>
      `- **第${m.monthIndex}流月 ${m.monthGanZhi}（${m.jieName} ${m.startDate}~${m.endDate}）**：【${m.trend} · ${m.score}分】${m.note}`).join('\n') ?? '';
  const sections = [
    { id: 'overview', title: `一、${scopeTitle}总览（${subjectLabel}）`, markdown: overviewMd },
    { id: 'basis', title: personal ? report.personalBasis : report.generalBasis, markdown: personalMd },
    { id: 'factors', title: report.factors, markdown: factorsMd },
    { id: 'timeline', title: reference.reportScope[scope].timeline, markdown: timelineMd },
  ];
  return {
    scopeTitle, subjectLabel, factorsMd, personalMd, timelineMd, dayCounts, monthCounts, terms,
    data: { ...computed, sections, markdown: sections.map(({ title, markdown }) => `## ${title}\n\n${markdown}`).join('\n\n') },
  };
}

async function buildSectionsAndPrompt(
  computed: ComputedFortune,
  question: string,
  options?: Input['prompt'],
) {
  const topic: FortuneTopic = options?.topic ?? 'general';
  const detailMode = options?.detailMode ?? 'compact';
  const { overview, calendar, baziSummary } = computed;
  const rendered = buildFortuneSections(computed, detailMode);
  const { scopeTitle, subjectLabel, factorsMd, personalMd, timelineMd, dayCounts, monthCounts, terms, data } = rendered;

  const [classics, { buildMethodSituationDigest }] = await Promise.all([
    options?.includeClassics ? import('./classics/index') : undefined,
    import('./situation-digest'),
  ]);
  let classicsText = '';
  if (classics) {
    const yearStem = calendar.ganzhi.year[0];
    const yearlyMovementFactors: Record<string, string> = reference.yearlyMovementFactor;
    const movement = computed.scope === 'yearly' && computed.wuyunSummary && yearlyMovementFactors[yearStem];
    const excerpts = [
      ...(computed.scope === 'daily' ? classics.selectAlmanacClassics([calendar.dayOfficer]) : []),
      ...(baziSummary ? classics.selectBaziClassics(baziSummary.dayMaster ?? '', baziSummary.pattern) : []),
      ...(computed.ziweiMajorStars.length ? classics.selectZiweiClassics(computed.ziweiMajorStars) : []),
      ...(movement ? classics.selectWuyunClassics([movement]) : []),
    ];
    classicsText = classics.formatClassicExcerpts(classics.dedupeExcerpts(excerpts), report.classics, { showEmptyNote: true });
  }

  const { scope, targetLabel, wuyunSummary, wuyunFacts } = computed;
  const copy = reference.reportScope[scope];
  const cal = calendar;
  const calendarValues = {
    target: targetLabel, date: cal.targetDate, lunar: cal.lunarDate, weekday: cal.weekday, term: cal.solarTerm,
    ...cal.ganzhi, yearNayin: cal.nayin.year, monthNayin: cal.nayin.month, dayNayin: cal.nayin.day,
    officer: cal.dayOfficer, star: cal.twelveStar, mansion: cal.twentyEightStar, nineStar: cal.nineStar, clash: cal.clash,
    solarTerms: terms || cal.solarTerm, wuyun: wuyunSummary ? `\n五运六气：${wuyunSummary}` : '',
    good: scope === 'yearly' ? monthCounts.旺 : dayCounts.优选, flat: scope === 'yearly' ? monthCounts.平 : dayCounts.平稳,
    caution: scope === 'yearly' ? monthCounts.谨 : dayCounts.慎用,
  };
  const { suitable, caution, luckyElements: lucky } = overview.actionGuide;
  const text = formatSections([
    { title: `运势定制任务 · ${scopeTitle}`, lines: kvLines([
      ['分析主体', subjectLabel], ['关注主题', TOPIC_LABELS[topic]], ['详略要求', detailMode === 'full' ? '深度详尽版' : '精炼实用版'],
    ]) },
    { title: '局势要点', lines: buildMethodSituationDigest('fortune', computed, question) },
    { title: copy.calendar, lines: reference.calendarPrompt[scope].map((line) => fillTemplate(line, calendarValues)) },
    { title: computed.mode === 'personalized' ? report.personalFacts : report.generalFacts, lines: [personalMd] },
    { title: report.wuyun, lines: [detailMode === 'full' && wuyunFacts] },
    { title: report.scoring, lines: [overview.headline,
      `五维趋势：${overview.dimensions.map((d) => `${d.label}${d.score}分(${d.trend})`).join('；')}`, '关键命中因子：', factorsMd] },
    { title: report.timeline, lines: [timelineMd] },
    { title: report.actions, lines: [`宜：${suitable.join('、')}`, `忌：${caution.join('、')}`,
      `参考元素：五行${lucky.wuxing.join('、')}｜色系${lucky.colors.join('、')}｜方位${lucky.directions.join('、')}`] },
    { title: report.boundaries, lines: bulletList(kvLines(computed.omitted.map(({ system, reason }) => [system, reason]))) },
    { lines: [classicsText] },
    { title: report.aiFormat, lines: reference.formatReport.map((line) => fillTemplate(line, { ...copy, title: scopeTitle, topic: TOPIC_LABELS[topic] })) },
    { lines: [`【用户具体问题】\n${question}`] },
  ]);
  return { data, prompt: { text } };
}

/** 仅供前端首页与运势卡片轻量直算结构化盘面数据，跳过全量 Zod Schema 与大型 AI 摘要构建。 */
export async function fortuneDataOnly(
  source: FortuneSource,
  _question: string,
  currentTime?: string,
  context?: RuntimeContext,
) {
  const effectiveTime = currentTime ?? new Date().toISOString();
  const computed = await computeFortune(source, effectiveTime, context);
  return buildFortuneSections(computed, 'compact').data;
}

export async function fortune(input: Input, context?: RuntimeContext) {
  const { question, currentTime, prompt: options, ...source } = input;
  const effectiveTime = currentTime ?? new Date().toISOString();
  const computed = await computeFortune(source, effectiveTime, context);
  const rendered = await buildSectionsAndPrompt(computed, question, options);
  const tags = [
    computed.scopeLabel,
    computed.mode === 'personalized' ? `案例：${computed.caseName || '已选档案'}` : '通用运势',
    `${computed.overview.overallTier} ${computed.overview.overallScore}分`,
  ];
  return {
    data: rendered.data,
    summary: {
      title: `${computed.targetLabel}${computed.scopeLabel}`,
      tags,
      lines: [
        computed.overview.headline,
        ...computed.overview.dimensions.map((d) => `${d.label}：${d.trend}（${d.score}分）— ${d.summary}`),
      ],
    },
    prompt: rendered.prompt,
  };
}

export async function promptForSavedFortune(
  data: unknown,
  source: FortuneSource,
  question: string,
  options?: Input['prompt'],
  currentTime?: string,
  context?: RuntimeContext,
) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('运势结果格式无效。');
  }
  const saved = data as Record<string, unknown>;
  const effectiveTime = currentTime ?? new Date().toISOString();
  const computed = await computeFortune(source, effectiveTime, context);
  const expected = await buildSectionsAndPrompt(computed, question, options);
  const keys = reference.savedFields as (keyof ComputedFortune)[];
  if (keys.every((key) => sameJsonValue(saved[key], expected.data[key]))) return expected.prompt;
  throw new Error('运势结果与保存的输入资料不一致。');
}
