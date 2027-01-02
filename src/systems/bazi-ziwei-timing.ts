import tables from './bazi/data/bazi-ziwei-corroboration-tables.json';
import { buildLocatedBaziDynamicTriggers } from './bazi/fortune';
import { formatBaziDynamicTriggers } from './bazi/dynamic-triggers';
import { buildThreeTierMutagenOverlay } from './ziwei-flying';
import { buildZiweiHoroscopeOverlays, collectScopeHoroscopeStarEntries } from './ziwei/horoscope-overlay';
import type { ZiweiExactData } from './ziwei';
import type { BaziDataForTiming } from './bazi-ziwei-corroboration-types';

const POSITIVE_OVERLAY_KINDS = new Set(['double-lu', 'lu-ma-chariot']);
const KEY_HOROSCOPE_STAR_RE = /^(?:运|流)(?:禄|马|羊|陀|魁|钺|鸾|喜)$/;
const KEY_PALACE_NAMES = new Set(['命宫', '身宫', '财帛', '官禄', '夫妻', '迁移', '福德', '田宅']);

function resolveOverlayRelation(positiveOverlay: boolean, favScore: number, advScore: number): string {
  const matches = positiveOverlay ? favScore : advScore;
  const diverges = positiveOverlay ? advScore : favScore;
  if (matches === 0 && diverges === 0) return '互补';
  if (matches > 0 && diverges > 0 && Math.abs(matches - diverges) <= 1) return '喜忌并见';
  return matches > diverges ? '同向' : '有张力';
}

export function evaluateBaziZiweiTiming(
  bazi: Pick<BaziDataForTiming, 'chart' | 'located'>,
  ziwei: Pick<ZiweiExactData, 'natal' | 'reference'>,
) {
  const { chart, located } = bazi;
  const reference = ziwei.reference;
  if (!chart || !located || reference?.utcTimestamp !== located.timestamp) return undefined;
  const { favorableWuxing, unfavorableWuxing } = chart.usefulGod;
  const condition = (element: string) => (favorableWuxing.includes(element) ? '喜' : unfavorableWuxing.includes(element) ? '忌' : '中性');
  const active = ([['大运', located.cycle?.pillar], ['流年', located.year]] as const).flatMap(([layer, pillar]) =>
    pillar ? [{ layer, ganzhi: pillar.ganZhi, stem: condition(pillar.stemElement), branch: condition(pillar.branchElement) }] : []);
  const triggers = buildLocatedBaziDynamicTriggers(chart, located);
  const triggerText = formatBaziDynamicTriggers(triggers, 1);
  const decadalTierLabel = reference.decadalPeriod.kind === 'childhood' ? '童限' : '大限';
  const overlay = buildThreeTierMutagenOverlay(
    ziwei.natal.palaces,
    reference.layers.decadal.mutagenPlacements,
    reference.layers.yearly.mutagenPlacements,
    decadalTierLabel,
  ).filter((item) => item.kind === 'multi-lu' || item.kind === 'multi-ji' || item.kind === 'lu-ji-clash');

  // 按 流年支(4) > 大运支(3) > 流年干(2) > 大运干(1) 加权净势，避免次要天干把偏倾岁运一律折成「喜忌并见」。
  const layerWeights: Record<string, { stem: number; branch: number }> = {
    流年: { stem: 2, branch: 4 },
    大运: { stem: 1, branch: 3 },
  };
  let favScore = 0;
  let advScore = 0;
  for (const layer of active) {
    const w = layerWeights[layer.layer] ?? { stem: 1, branch: 2 };
    if (layer.stem === '喜') favScore += w.stem;
    else if (layer.stem === '忌') advScore += w.stem;
    if (layer.branch === '喜') favScore += w.branch;
    else if (layer.branch === '忌') advScore += w.branch;
  }
  if (triggers.pillarPairs.some((item) => item.layer !== 'month' && item.fanyin)) advScore += 3;
  const isBalancedMix = favScore > 0 && advScore > 0 && Math.abs(favScore - advScore) <= 1;

  const comparisons = overlay.map((item) => {
    if (item.kind === 'lu-ji-clash') {
      return { ...item, relation: isBalancedMix ? '喜忌并见' : '有张力' };
    }
    return { ...item, relation: resolveOverlayRelation(item.kind === 'multi-lu', favScore, advScore) };
  });

  const horoscopeOverlays = reference.horoscopeOverlays ?? buildZiweiHoroscopeOverlays({
    palaces: ziwei.natal.palaces,
    decadal: reference.layers.decadal,
    yearly: reference.layers.yearly,
    decadalLabel: decadalTierLabel,
  });
  const horoscopeComparisons = horoscopeOverlays.map((item) => ({
    kind: item.kind,
    label: item.label,
    natalPalace: item.natalPalace,
    detail: item.detail,
    relation: resolveOverlayRelation(POSITIVE_OVERLAY_KINDS.has(item.kind), favScore, advScore),
  }));

  const decStars = reference.horoscopeStars?.decadal
    ?? collectScopeHoroscopeStarEntries(ziwei.natal.palaces, reference.layers.decadal, 'decadal');
  const yrStars = reference.horoscopeStars?.yearly
    ?? collectScopeHoroscopeStarEntries(ziwei.natal.palaces, reference.layers.yearly, 'yearly');
  const decNatalPalace = ziwei.natal.palaces[reference.layers.decadal.index]?.name;
  const yrNatalPalace = ziwei.natal.palaces[reference.layers.yearly.index]?.name;
  const horoscopeStarHighlights = [...decStars, ...yrStars]
    .filter((entry) => KEY_HOROSCOPE_STAR_RE.test(entry.name)
      && (KEY_PALACE_NAMES.has(entry.natalPalace) || entry.natalPalace === decNatalPalace || entry.natalPalace === yrNatalPalace))
    .map((entry) => `${entry.name}@${entry.natalPalace}(${entry.branch})`);

  const depthParts: string[] = [];
  const clarity = chart.usefulGod.clarityProfile;
  if (clarity) {
    const activeFavRevealed = clarity.truthStatus === '藏而有底'
      && active.some((item) => item.stem === '喜');
    depthParts.push(`成色:${clarity.truthStatus}·${clarity.clarityStatus}${activeFavRevealed ? '(岁运透喜引根)' : ''}`);
  }
  const storeClashes = triggers.storehouseClashes.flatMap((item) =>
    item.contributions.filter((entry) => entry.layer !== 'month').map((entry) => ({ item, entry })));
  const storeEntries = chart.usefulGod.storehouseProfile?.entries ?? [];
  if (storeClashes.length) {
    const clashSummaries = storeClashes.map(({ item: sc, entry }) => {
      const matched = storeEntries.find((e) => e.position === sc.position);
      const roleTone = matched ? `${matched.wuxingTone}${matched.role}` : `${sc.storehouseElement}库`;
      return `${entry.layer === 'dayun' ? '大运' : '流年'}${entry.branch}${entry.relation === '六冲' ? '冲' : '刑'}${sc.storehouse}(${roleTone})`;
    });
    depthParts.push(`四库引动:${clashSummaries.join('、')}`);
  } else if (storeEntries.length) {
    const activeFavStores = storeEntries.filter((e) => e.wuxingTone === '喜用');
    if (activeFavStores.length) depthParts.push(`四库:${activeFavStores.map(e => `${e.branch}${e.tenGodRole}(${e.openState})`).join('、')}`);
  }
  const baziDepthNote = depthParts.join('｜');

  return {
    timestamp: located.timestamp,
    timezone: chart.basis.civilTimezone ?? chart.basis.timezone,
    ...(chart.basis.timeZoneId ? { timeZoneId: chart.basis.timeZoneId } : {}),
    active,
    triggerText,
    comparisons,
    ...(horoscopeComparisons.length ? { horoscopeComparisons } : {}),
    ...(horoscopeStarHighlights.length ? { horoscopeStarHighlights } : {}),
    ...(baziDepthNote ? { baziDepthNote } : {}),
    boundary: tables.timingBoundary,
  };
}
