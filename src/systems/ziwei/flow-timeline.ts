import { getSolarTermPillarsAt } from '../calendar';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import { getLunarDayAt, getLunarDayForSolarDate } from '../lunar-calendar';
import { parseSolarDate } from './calendar';
import { parseIsoTimestamp } from '../shared/civil-time';
import { sanitizeMinorRomanceWording } from '../minor-guard';
import { formatCivilDateTime, getCivilDateTimeAtFixedOffset } from '../shared/fixed-offset-time';
import type { ZiweiExactData } from '../ziwei';
import { buildThreeTierMutagenOverlay, formatScopeMutagens, formatThreeTierMutagenOverlay, locateScopeMutagens, } from '../ziwei-flying';
import { buildZiweiHoroscopeOverlays, collectScopeHoroscopeStarEntries, formatHoroscopeStarEntries, formatZiweiHoroscopeOverlays, getMutagensByStem, getPalaceNames, type HeavenlyStem } from './index';
import { formatZiweiPalaceNameTag, type ZiweiPromptOptions } from './rules-and-boundary';

export const ZIWEI_SCOPES = ['decadal', 'yearly', 'monthly', 'daily', 'hourly', 'age'] as const;
export const ZIWEI_SCOPE_LABELS = { decadal: '大限', yearly: '流年', monthly: '流月', daily: '流日', hourly: '流时', age: '小限' } as const;

export function formatZiweiWindow(startTs: number, endTs: number, timezone: number): string {
  const start = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(startTs), timezone)).replace('T', ' ');
  const end = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(endTs), timezone)).replace('T', ' ');
  const span = start.endsWith(':00') && end.endsWith(':00')
    ? (start.slice(0, 10) === end.slice(0, 10) ? `${start.slice(0, 16)}–${end.slice(11, 16)}` : `${start.slice(0, 16)}–${end.slice(0, 16)}`)
    : `${start} 至 ${end}`;
  return `${span}（UTC${timezone >= 0 ? '+' : ''}${timezone}，终点不含）`;
}

export { buildCompactZiweiFortuneBlock, type ZiweiPromptFlowRuntime } from './compact-fortune';

export function buildZiweiTimelineText(data: ZiweiExactData): string {
  return [
    data.decadalTimeline
      ? `【十二大限】\n${data.decadalTimeline.map((step) => `${step.startAge}–${step.endAge}岁：${step.palaceName}（${step.heavenlyStem}${step.earthlyBranch}，叠本命${formatZiweiPalaceNameTag(data.natal.palaces[step.index]?.name)}，禄权科忌：${step.mutagens.join('·')}）`).join('\n')}`
      : '',
    data.reference?.yearlyTimeline
      ? `【当前${data.reference.decadalPeriod.kind === 'childhood' ? '童限' : '大限十年'}流年时间线】\n${data.reference.yearlyTimeline.map((y) => `${y.solarYear}年（虚岁${y.age}岁${y.isReferenceInterval ? '，当前' : ''}）${y.ganZhi}〔${formatZiweiWindow(y.startTimestamp, y.endTimestamp, data.basis.timezone)}〕：流年命宫叠本命${formatZiweiPalaceNameTag(y.natalPalaceName)}，四化${y.mutagen.join('、')}`).join('\n')}`
      : '',
    data.reference?.monthlyTimeline
      ? `【${data.reference.monthlyTimeline.length === 12 ? '流年十二流月' : '流年含闰月的流月'}时间线】\n${data.reference.monthlyTimeline.map((m) => `${m.monthLabel}（${m.heavenlyStem}${m.earthlyBranch}）：流月命宫叠本命${formatZiweiPalaceNameTag(m.natalPalaceName)}；${formatScopeMutagens(m.mutagenPlacements, '流月')}`).join('\n')}`
      : '',
  ].filter(Boolean).join('\n\n');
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
          ? `（参考日未过春节，流年仍属${gz}年）`
          : '';
        const extraStars = key === 'yearly' && yearlyStarNote ? `；${yearlyStarNote}` : key === 'decadal' && decadalStarNote ? `；${decadalStarNote}` : '';
        return `${label}（${gz}·叠本命${natalName}）四化${preSpringNote}：${formatScopeMutagens(layer.mutagenPlacements, scopeTag)}${extraStars}。`;
      }
      const core = `${label}：${key === 'monthly' ? `${data.reference!.monthLabel}，` : ''}${layer.heavenlyStem}${layer.earthlyBranch}，叠本命${natalPalTag}${layer.nominalAge === undefined ? '' : `，虚岁${layer.nominalAge}岁`}；${formatScopeMutagens(layer.mutagenPlacements, scopeTag)}${key === 'monthly' ? '（注：月建干依流年五虎遁起四化，非流月命宫落宫宫干）' : ''}`;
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

export function buildZiweiImplOverlayText(params: {
  data: ZiweiExactData;
  threeTierOverlayText: string;
  compactBlock: string;
  referenceTime?: string;
  isMinor: boolean;
}): string {
  const { data, threeTierOverlayText, compactBlock, referenceTime, isMinor } = params;
  if (threeTierOverlayText || data.reference || !compactBlock || data.input.birth.clock.kind !== 'exact') return '';
  const refIsoTs = parseIsoTimestamp(referenceTime ?? '');
  if (!Number.isFinite(refIsoTs)) return '';
  const palaces = data.natal.palaces;
  const birthCivil = parseSolarDate(data.basis.localDateTime.slice(0, 10));
  const refCivil = getCivilDateTimeAtFixedOffset(new Date(refIsoTs), data.basis.timezone);
  const lunarRefYear = getLunarDayAt(refIsoTs, data.basis.timezone).getYear();
  const by = data.basis.rules.ageDivide === 'birthday'
    ? birthCivil.year
    : getLunarDayForSolarDate(parseSolarDate(data.basis.effectiveDate)).getYear();
  const ry = data.basis.rules.ageDivide === 'birthday' ? refCivil.year : lunarRefYear;
  const passedBirthday = refCivil.month > birthCivil.month || (refCivil.month === birthCivil.month && refCivil.day >= birthCivil.day);
  const rawNomAge = ry - by + (data.basis.rules.ageDivide === 'birthday' && !passedBirthday ? 0 : 1);
  const nomAge = Number.isFinite(by) && Number.isFinite(ry) ? Math.max(1, rawNomAge) : NaN;
  const decPal = Number.isFinite(nomAge)
    ? palaces.find((pal) => pal.decadal?.range?.length === 2 && nomAge >= pal.decadal.range[0] && nomAge <= pal.decadal.range[1])
    : undefined;
  if (!decPal) return '';
  try {
    const decMut = getMutagensByStem(decPal.heavenlyStem as HeavenlyStem, data.basis.rules.mutagenSchool);
    const decLayer = locateScopeMutagens(palaces, {
      name: '大限',
      heavenlyStem: decPal.heavenlyStem,
      mutagen: decMut,
      palaceNames: getPalaceNames(decPal.index),
    });
    const yrCycle = data.basis.rules.horoscopeDivide === 'exact'
      ? getSolarTermPillarsAt(refIsoTs).year
      : getYearSixtyCycle(lunarRefYear);
    const yrPal = palaces.find((p) => p.earthlyBranch === yrCycle[1]);
    const yrStem = yrCycle[0] as HeavenlyStem;
    const yrLayer = yrPal
      ? locateScopeMutagens(palaces, {
          name: '流年',
          heavenlyStem: yrStem,
          mutagen: getMutagensByStem(yrStem, data.basis.rules.mutagenSchool),
          palaceNames: getPalaceNames(yrPal.index),
        })
      : undefined;
    return formatThreeTierMutagenOverlay(buildThreeTierMutagenOverlay(palaces, decLayer, yrLayer, '大限', { isMinor }));
  } catch {
    return '';
  }
}
