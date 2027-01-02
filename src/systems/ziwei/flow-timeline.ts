import { getYearSixtyCycle } from '../ganzhi-foundation';
import { sanitizeMinorRomanceWording } from '../minor-guard';
import { formatZiweiWindow } from './window';
import { restoreZiweiFlowClock } from './horoscope-sampler';
export { formatZiweiWindow } from './window';
import type { ZiweiExactData } from '../ziwei';
import { buildThreeTierMutagenOverlay, formatScopeMutagens } from '../ziwei-flying';
import { buildZiweiHoroscopeOverlays, collectScopeHoroscopeStarEntries, formatHoroscopeStarEntries, formatZiweiHoroscopeOverlays } from './index';
import { formatZiweiPalaceNameTag, type ZiweiPromptOptions } from './rules-and-boundary';

export const ZIWEI_SCOPES = ['decadal', 'yearly', 'monthly', 'daily', 'hourly', 'age'] as const;
export const ZIWEI_SCOPE_LABELS = { decadal: '大限', yearly: '流年', monthly: '流月', daily: '流日', hourly: '流时', age: '小限' } as const;

export { buildCompactZiweiFortuneBlock, type ZiweiPromptFlowRuntime } from './compact-fortune';

export function buildZiweiTimelineText(data: ZiweiExactData, isMinor = false): string {
  const zone = data.reference?.yearlyTimeline
    ? restoreZiweiFlowClock(data)?.readCivilOffset ?? data.basis.timezone
    : data.basis.timezone;
  const output = [
    data.decadalTimeline
      ? `【十二大限】所叠本命宫、宫干支与禄权科忌依序列出。\n${data.decadalTimeline.map((step) => `${step.startAge}–${step.endAge}岁：${step.palaceName}${step.heavenlyStem}${step.earthlyBranch}，${step.mutagens.join('·')}`).join('\n')}`
      : '',
    data.reference?.yearlyTimeline
      ? `【当前${data.reference.decadalPeriod.kind === 'childhood' ? '童限' : '大限十年'}流年时间线】\n${data.reference.yearlyTimeline.map((y) => `${y.solarYear}年（虚岁${y.age}岁${y.isReferenceInterval ? '，当前' : ''}）${y.ganZhi}〔${formatZiweiWindow(y.startTimestamp, y.endTimestamp, zone)}〕：流年命宫叠本命${formatZiweiPalaceNameTag(y.natalPalaceName)}，四化${y.mutagen.join('、')}`).join('\n')}`
      : '',
    data.reference?.monthlyTimeline
      ? (() => {
          const decadalLabel = data.reference.decadalPeriod.kind === 'childhood' ? '童限' : '大限';
          const decPlacements = data.reference.layers.decadal.mutagenPlacements;
          const yrPlacements = data.reference.layers.yearly.mutagenPlacements;
          return `【${data.reference.monthsClippedAtBirth ? '流年流月（仅列出生后有交集的月份）' : data.reference.monthlyTimeline.length === 12 ? '流年十二流月' : '流年含闰月的流月'}时间线】\n${data.reference.monthlyTimeline.map((m) => {
            const monthOverlays = buildThreeTierMutagenOverlay(
              data.natal.palaces,
              decPlacements,
              yrPlacements,
              decadalLabel,
              { monthlyPlacements: m.mutagenPlacements, isMinor },
            ).filter((item) => item.hits.some((h) => h.tier === '流月') && (item.kind === 'multi-ji' || item.kind === 'lu-ji-clash'));
            const overlayNote = monthOverlays.length ? `；叠宫警示：${monthOverlays.map((o) => `${o.label}@${o.natalPalace}`).join('、')}` : '';
            return `${m.monthLabel}（${m.heavenlyStem}${m.earthlyBranch}）：流月命宫叠本命${formatZiweiPalaceNameTag(m.natalPalaceName)}；${formatScopeMutagens(m.mutagenPlacements, '流月')}${overlayNote}`;
          }).join('\n')}`;
        })()
      : '',
  ].filter(Boolean).join('\n\n');
  return isMinor ? sanitizeMinorRomanceWording(output) : output;
}

export function buildZiweiDedupedFlowLines(params: {
  data: ZiweiExactData;
  scope: string;
  selected: readonly (typeof ZIWEI_SCOPES)[number][];
  hasDynamicScope: boolean;
  decadalLabel: '大限' | '童限';
  compactBlock: string;
  isDetailedFlow: boolean;
  isMinor?: boolean;
  options?: ZiweiPromptOptions;
}): string {
  const { data, scope, selected, hasDynamicScope, decadalLabel, compactBlock, isDetailedFlow, isMinor, options } = params;
  if (!data.reference) return '';
  const palaces = data.natal.palaces;
  const compactFlow = Boolean(compactBlock && !isDetailedFlow);
  const skipCompactDupes = Boolean(compactBlock && (scope === 'full' || scope === 'decadal'));
  const decadalLayer = data.reference.layers.decadal;
  const yearlyLayer = data.reference.layers.yearly;
  const decadalStarEntries = decadalLayer
    ? (data.reference.horoscopeStars?.decadal ?? collectScopeHoroscopeStarEntries(palaces, decadalLayer, 'decadal'))
    : [];
  const yearlyStarEntries = yearlyLayer
    ? (data.reference.horoscopeStars?.yearly ?? collectScopeHoroscopeStarEntries(palaces, yearlyLayer, 'yearly'))
    : [];
  const decadalStarNote = decadalStarEntries.length
    ? `运曜（按${decadalLayer.heavenlyStem}干·运马依限支${decadalLayer.earthlyBranch}三合）：${formatHoroscopeStarEntries(decadalStarEntries)}`
    : '';
  const yearlyStarNote = yearlyStarEntries.length
    ? `流曜（按${yearlyLayer.heavenlyStem}${yearlyLayer.earthlyBranch}）：${formatHoroscopeStarEntries(yearlyStarEntries)}`
    : '';
  const decadalSupplement = !skipCompactDupes && hasDynamicScope && !selected.includes('decadal') && decadalLayer
    ? (() => {
        const range = data.reference!.decadalPeriod.range;
        const rangeTag = range ? `${range[0]}–${range[1]}岁` : '';
        const mutText = formatScopeMutagens(decadalLayer.mutagenPlacements, decadalLabel);
        const palaceTag = formatZiweiPalaceNameTag(palaces[decadalLayer.index]?.name);
        const starPart = decadalStarNote ? `；${decadalStarNote}` : '';
        return compactFlow && !options?.schools?.includes('zhongzhou')
          ? `当前${decadalLabel}（${rangeTag}·本命${palaceTag}）：${decadalLayer.heavenlyStem}${decadalLayer.earthlyBranch}，${decadalLabel}四化：${mutText}${starPart}。`
          : `当前${decadalLabel}（${rangeTag}）：${decadalLayer.heavenlyStem}${decadalLayer.earthlyBranch}，叠本命${palaceTag}；${mutText}${starPart}。`;
      })()
    : '';
  const overlays = (selected.includes('decadal') || selected.includes('yearly') || hasDynamicScope) && decadalLayer
    ? (data.reference.horoscopeOverlays ?? buildZiweiHoroscopeOverlays({
        palaces,
        decadal: decadalLayer,
        yearly: yearlyLayer,
        decadalLabel,
      }))
    : [];
  const overlayText = overlays.length ? `运限叠宫：${formatZiweiHoroscopeOverlays(overlays, true)}` : '';
  const text = [
    decadalSupplement,
    ...selected.map((key) => {
      if (skipCompactDupes && key === 'decadal') return decadalStarNote;
      if (skipCompactDupes && key === 'yearly') return yearlyStarNote;
      const layer = data.reference!.layers[key];
      const label = key === 'decadal' ? layer.name : ZIWEI_SCOPE_LABELS[key];
      const scopeTag = key === 'decadal' ? decadalLabel : ZIWEI_SCOPE_LABELS[key];
      const natalPalTag = formatZiweiPalaceNameTag(palaces[layer.index]?.name);
      if (compactFlow && (key === 'decadal' || key === 'yearly') && !options?.schools?.includes('zhongzhou')) {
        const gz = `${layer.heavenlyStem}${layer.earthlyBranch}`;
        const natalName = palaces[layer.index]?.name ?? '';
        const civilYear = Number(data.reference!.localDateTime.split('-')[0]);
        const preSpringNote = key === 'yearly' && Number.isFinite(civilYear) && getYearSixtyCycle(civilYear) !== gz
          ? `（按${data.basis.rules.horoscopeDivide === 'exact' ? '立春交节瞬时' : '排盘日农历正月初一'}换年，参考时刻属${gz}年）`
          : '';
        const extraStars = key === 'yearly' && yearlyStarNote ? `；${yearlyStarNote}` : key === 'decadal' && decadalStarNote ? `；${decadalStarNote}` : '';
        return `${label}（${gz}·叠本命${natalName}）四化${preSpringNote}：${formatScopeMutagens(layer.mutagenPlacements, scopeTag)}${extraStars}。`;
      }
      const layerGanZhi = 'calendarGanZhi' in layer && typeof layer.calendarGanZhi === 'string' && layer.calendarGanZhi !== `${layer.heavenlyStem}${layer.earthlyBranch}`
        ? `${layer.calendarGanZhi}（落${layer.earthlyBranch}宫）`
        : `${layer.heavenlyStem}${layer.earthlyBranch}`;
      const core = `${label}：${key === 'monthly' ? `${data.reference!.monthLabel}，` : ''}${layerGanZhi}，叠本命${natalPalTag}${layer.nominalAge === undefined ? '' : `，虚岁${layer.nominalAge}岁`}；${formatScopeMutagens(layer.mutagenPlacements, scopeTag)}${key === 'monthly' ? '（注：月建干依流年五虎遁起四化，非流月命宫落宫宫干）' : ''}`;
      if (!isDetailedFlow) {
        const inlineStars = key === 'yearly' && yearlyStarNote ? `；${yearlyStarNote}` : key === 'decadal' && decadalStarNote ? `；${decadalStarNote}` : '';
        return `${core}${inlineStars}。`;
      }
      if (key === 'decadal' || key === 'yearly') {
        const starLine = key === 'decadal' ? decadalStarNote : yearlyStarNote;
        return `${core}。\n  - 十二宫序：${layer.palaceNames.join('、')}${starLine ? `\n  - ${starLine}` : ''}`;
      }
      const starText = layer.stars?.map((stars, index) => stars.length ? `${palaces[index].earthlyBranch}宫${stars.map((s) => s.name).join('、')}` : '').filter(Boolean).join('；');
      return `${core}。\n  - 十二宫序：${layer.palaceNames.join('、')}${starText ? `\n  - 流曜：${starText}` : ''}`;
    }),
    overlayText,
  ].filter(Boolean).join('\n');
  return isMinor ? sanitizeMinorRomanceWording(text) : text;
}
