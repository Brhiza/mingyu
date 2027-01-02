import catalog from './data/chart-catalog.json';
import { activeLabels, isQimenScope } from './scope';
import { BEIJING_TIMEZONE_HOURS, getUtcDateTimeParts, shiftUtcTimestampByTimezone } from '../shared/civil-time';
import { SANHE_SHENSHA } from '../shared/shensha-tables';
// 时局计算及证据由 V2 维护；格局和天文证据仍使用旧模块。
import type { QimenData, QimenScope } from './types';
import { getClassicPatterns, type ClassicPattern, type PatternContext } from './classic-patterns';
import type { QimenMethod, QimenCenterPalace, QimenFeipanMode } from './layout';
import { getQimenJuShu, type QimenJuMethod, type QimenJuShuResult, type QimenTermClock } from './jushu';
import { getDivinationTime, getHistoricalBeijingDateTimeParts, getSolarTermName, getVoidBranches, isPreGregorianReformUtc } from '../calendar';
import { getMonthQimenJuShu, getYearQimenJuShu } from './year-month';
import { arrangeJiuGongGe, checkSpecialHourConditions, getDunJiaStem, getZhiFuZhiShiByGanZhi, resolveCenterPalaceTarget } from './layout';
import { getQimenPatternTags, buildPatternDetails, buildPalaceInsights } from './patterns';
import { getStemRelations } from './stem-relations';
import { buildDirectionAdvice } from './directions';
import { estimateYingQiRhythm } from './ying-qi';
import { buildSeasonality } from './seasonality';
import { detectQimenPatternCombos } from './pattern-combos';
import { buildCalculatedQimenEvidence } from './evidence';
import { branchPalaces as diPanPalaces, stemTombs as STEM_TOMB_MAP, hasTianPanStem } from './palace';
import { indexQimenPalaces, type QimenPalaceIndex } from './palace-index';

function resolveQimenBranchPalace(
  branch: string,
  index: QimenPalaceIndex,
): { branch: string; palace: number; name: string } | null {
  const palace = diPanPalaces[branch];
  if (!palace) return null;
  return { branch, palace, name: index.byGong[palace]?.name || `${palace}宫` };
}

function assertQimenScope(scope: QimenScope): void {
  if (!isQimenScope(scope)) {
    throw new Error(`未知的奇门排盘级别: ${String(scope)}`);
  }
}

function mapClassicPatterns(
  patterns: ClassicPattern[],
): Exclude<QimenData['classicPatterns'], undefined> {
  // 检测器本身按传统格局类别依次输出；不再用任意分值重排“影响强度”。
  return patterns.map((p) => ({
    name: p.name,
    type: p.tone,
    summary: p.summary,
    palaces: p.palace ? [p.palace] : [],
  }));
}

function arrangePeriodBoard(
  activeGanZhi: string, ju: { isYangDun: boolean; juShu: number }, method: QimenMethod,
  centerPalace: QimenCenterPalace = 'kun2', feipanMode: QimenFeipanMode = 'star-only',
) {
  const { zhiFu, zhiShi } = getZhiFuZhiShiByGanZhi(
    activeGanZhi, ju, centerPalace, method === 'feipan' ? feipanMode : 'star-only',
  );
  const jiuGongGe = arrangeJiuGongGe(ju.isYangDun, ju.juShu, zhiFu, zhiShi,
    { hour: activeGanZhi }, method, centerPalace, feipanMode);
  const palaceIndex = indexQimenPalaces(
    jiuGongGe,
    method === 'zhuanpan' ? { hostedCenterPalace: resolveCenterPalaceTarget(ju.isYangDun, centerPalace) } : undefined,
  );
  return { zhiFu, zhiShi, jiuGongGe, palaceIndex };
}

/** 流年已按真实立春切分，年家格局只依该三元年和布盘法，不另取代表时刻。 */
export function annualQimenPatterns(
  year: number, yearGanZhi: string, { method, centerPalace, feipanMode }: QimenData,
) {
  const ju = getYearQimenJuShu(yearGanZhi, year);
  const { palaceIndex, ...context } = arrangePeriodBoard(
    yearGanZhi, ju, method ?? 'zhuanpan', centerPalace, feipanMode,
  );
  return mapClassicPatterns(getClassicPatterns({
    ...context, method: method ?? 'zhuanpan', isYangDun: ju.isYangDun, centerPalace, yearGanZhi,
  }, palaceIndex));
}

export function generateQimen(
  customDate: Date,
  method: QimenMethod = 'zhuanpan',
  scope: QimenScope = 'hour',
  juMethod: QimenJuMethod = 'chaibu',
  referenceDate?: Date,
  timezoneOffsetMinutes = 480,
  timeZoneId?: string,
  options?: { evidence?: boolean; seasonality?: boolean; centerPalace?: QimenCenterPalace; feipanMode?: QimenFeipanMode; termClock?: QimenTermClock },
): QimenData & { jiuGongGe: ReturnType<typeof arrangeJiuGongGe> } {
  if (options?.seasonality === false && options.evidence !== false) throw new Error('跳过节令背景时不能生成完整证据。');
  assertQimenScope(scope);
  const centerPalace: QimenCenterPalace = options?.centerPalace ?? 'kun2';
  const feipanMode: QimenFeipanMode = options?.feipanMode ?? 'star-only';
  // The calendar reader accepts whole minutes. Apply the remaining seconds only to its wall clock.
  const clockMinutes = Math.trunc(timezoneOffsetMinutes);
  const offsetMs = Math.round(timezoneOffsetMinutes * 60_000);
  const residualMs = offsetMs - clockMinutes * 60_000;
  const timestamp = customDate.getTime();
  const corrected = getDivinationTime(residualMs ? new Date(timestamp + residualMs) : customDate, clockMinutes);
  const reference = !referenceDate && timezoneOffsetMinutes === 480
    ? corrected : getDivinationTime(referenceDate ?? customDate);
  const ganzhi = { ...corrected.ganzhi, year: reference.ganzhi.year, month: reference.ganzhi.month };
  const localBeijingEquivalent = shiftUtcTimestampByTimezone(timestamp, timezoneOffsetMinutes / 60 - BEIJING_TIMEZONE_HOURS);
  const solar = isPreGregorianReformUtc(localBeijingEquivalent)
    ? getHistoricalBeijingDateTimeParts(localBeijingEquivalent)
    : getUtcDateTimeParts(new Date(timestamp + offsetMs));
  const referenceSolar = isPreGregorianReformUtc(reference.timestamp)
    ? getHistoricalBeijingDateTimeParts(reference.timestamp)
    : getUtcDateTimeParts(new Date(reference.timestamp + 8 * 3_600_000));
  const jieQi = getSolarTermName(reference.timestamp);
  const activeGanZhi = ganzhi[scope];
  const isYearOrMonth = scope === 'year' || scope === 'month';

  const rawJushuResult = isYearOrMonth
    ? getPeriodJu(scope, ganzhi.year, ganzhi.month, solar.year, jieQi, juMethod)
    : getQimenJuShu(solar, juMethod, referenceSolar, timezoneOffsetMinutes, timeZoneId, options?.termClock, reference.timestamp);
  const jushuResult: QimenJuShuResult = scope === 'day'
    ? {
        ...rawJushuResult,
        juMethodNote: `${rawJushuResult.juMethodNote ? `${rawJushuResult.juMethodNote}；` : ''}日家排盘沿用时家二十四节气定局并以日干支定位符使（注：传统《奇门遁甲统宗》日家奇门另以冬至后阳一七四、夏至后阴九三六六十日一元排局）`,
      }
    : rawJushuResult;
  const { isYangDun, yuan, actualJieQi, jieQi: juTerm } = jushuResult;
  const { zhiFu, zhiShi, jiuGongGe, palaceIndex } =
    arrangePeriodBoard(activeGanZhi, jushuResult, method, centerPalace, feipanMode);
  const specialConditions = scope === 'hour'
    ? checkSpecialHourConditions(activeGanZhi, ganzhi.day)
    : { isLiuJiaHour: false, isLiuGuiHour: false, isShiGanRuMu: false, isWuBuYuShi: false, description: '' };

  if (scope === 'day') checkDayRuMu(ganzhi.day, palaceIndex, specialConditions);
  enrichLiuGuiTianWang(specialConditions, palaceIndex);

  const activeZhi = activeGanZhi.charAt(1);
  const activeGanForFind = getDunJiaStem(activeGanZhi);

  const voidBranches = getVoidBranches(activeGanZhi) || [];
  const voidPalaces = voidBranches
    .map((branch: string) => resolveQimenBranchPalace(branch, palaceIndex))
    .filter((item): item is { branch: string; palace: number; name: string } => Boolean(item));

  const horseBranch = SANHE_SHENSHA[activeZhi]?.yima ?? '';
  const horsePalace = horseBranch ? resolveQimenBranchPalace(horseBranch, palaceIndex) : null;

  const zhiFuLandingPalace = palaceIndex.byStar[zhiFu]?.gong;
  if (zhiFuLandingPalace === undefined) {
    throw new Error(`找不到值符星 "${zhiFu}" 落宫。`);
  }
  const zhiShiLandingPalace = palaceIndex.byDoor[zhiShi]?.gong;
  if (zhiShiLandingPalace === undefined) throw new Error(`找不到值使门 "${zhiShi}" 落宫。`);

  const patternTags = getQimenPatternTags({
    zhiFu,
    zhiShi,
    zhiFuLandingPalace,
    zhiShiLandingPalace,
    jiuGongGe,
    activeGanForFind,
    activeGanLabel: activeLabels[scope],
    horsePalace: horsePalace?.palace,
    horsePalaceName: horsePalace?.name,
  }, palaceIndex);

  const patternDetails = buildPatternDetails(patternTags);

  const localDay = scope === 'day' || scope === 'hour';
  const day = localDay ? { dayGanZhi: ganzhi.day, dayStem: ganzhi.day[0], dayBranch: ganzhi.day[1] } : {};
  const hour = scope === 'hour' ? { hourGanZhi: ganzhi.hour, hourStem: ganzhi.hour[0], hourBranch: ganzhi.hour[1] } : {};
  const classicPatternContext: PatternContext = {
    jiuGongGe, zhiFu, zhiShi, method, isYangDun, centerPalace, yearGanZhi: ganzhi.year,
    ...(scope !== 'year' ? { monthGanZhi: ganzhi.month } : {}), ...day, ...hour,
  };
  const classicPatternsRaw = getClassicPatterns(classicPatternContext, palaceIndex);
  const classicPatterns = mapClassicPatterns(classicPatternsRaw);

  const stemRelations = getStemRelations(jiuGongGe);

  const seasonality = options?.seasonality === false ? undefined : buildSeasonality(ganzhi, customDate, referenceDate, timezoneOffsetMinutes);

  const palaceInsights = buildPalaceInsights({
    jiuGongGe,
    zhiFu,
    zhiShi,
    patternTags,
  });

  const directions = buildDirectionAdvice(
    jiuGongGe,
    voidBranches,
    classicPatternsRaw,
    specialConditions,
  );

  const isFuyin = patternTags.some((t) => t.includes('伏吟'));
  const isFanyin = patternTags.some((t) => t.includes('反吟'));
  const yingQiVoidBranches = voidPalaces
    .filter((item) => item.palace === zhiFuLandingPalace)
    .map((item) => item.branch);
  const hasVoid = yingQiVoidBranches.length > 0;
  const hasHorse = horsePalace?.palace === zhiFuLandingPalace || horsePalace?.palace === zhiShiLandingPalace;
  // 未按具体事项选定用神时，第二参数保持省略，让应期结果明确标为值符通用参考，
  // 同时避免把值符宫作为“用神”再重复计入一次。
  const yingQi = estimateYingQiRhythm({
    isFuyin,
    isFanyin,
    hasHorse,
    hasVoid,
    isYangDun,
    zhiFuLandingPalace,
    zhiShiLandingPalace,
    classicPatterns: classicPatternsRaw,
    voidBranches: yingQiVoidBranches,
    ganzhi,
  });

  const patternCombos = detectQimenPatternCombos({
    classicPatterns: classicPatternsRaw,
    patternTags,
    voidPalaces,
    // 仅在驿马同落值符或值使宫时触发静中藏动/动荡翻滚，避免每盘必有驿马导致组合失去区分度。
    horseStar: hasHorse ? horsePalace || undefined : undefined,
    activeGanZhi,
    zhiFu,
    zhiShi,
    yearBranch: ganzhi.year[1],
    ...day,
    ...(scope !== 'year' ? { monthBranch: ganzhi.month[1] } : {}),
    solarTerm: juTerm || jieQi,
    actualSolarTerm: actualJieQi || jieQi,
    epoch: yuan,
    ...hour,
    jiuGongGe,
  }, palaceIndex);

  const result: QimenData & { jiuGongGe: typeof jiuGongGe } = {
    timezoneOffsetMinutes,
    ...(referenceDate ? { termReferenceTimestamp: reference.timestamp } : {}),
    method,
    ...(method === 'feipan' && feipanMode === 'all-fly' ? { feipanMode } : {}),
    scope,
    ...(!isYearOrMonth ? { juMethod: jushuResult.juMethod } : {}),
    ...(centerPalace === 'yang-gen8-yin-kun2' ? { centerPalace } : {}),
    timeInfo: {
      solarTerm: actualJieQi || jieQi,
      epoch: jushuResult.yuan,
      ...(!isYearOrMonth
        ? {
            juTerm: juTerm || jieQi,
            juMethod: jushuResult.juMethod,
            ...(jushuResult.fuTou ? { fuTou: jushuResult.fuTou } : {}),
            ...(jushuResult.fuTouDate ? { fuTouDate: jushuResult.fuTouDate } : {}),
            ...(jushuResult.chaoShenOrJieQi
              ? { chaoShenOrJieQi: jushuResult.chaoShenOrJieQi }
              : {}),
            ...(jushuResult.isZhiRun !== undefined
              ? { isZhiRun: String(jushuResult.isZhiRun) }
              : {}),
          }
        : {}),
      ...(jushuResult.juMethodNote ? { juMethodNote: jushuResult.juMethodNote } : {}),
    },
    ganzhi,
    isYangDun: jushuResult.isYangDun,
    juShu: jushuResult.juShu,
    zhiFu,
    zhiShi,
    patternTags,
    patternDetails,
    palaceInsights,
    voidBranches,
    voidPalaces,
    horseStar: horsePalace ? { ...horsePalace, sourceBranch: activeZhi } : undefined,
    specialConditions,
    seasonality,
    jiuGongGe,
    classicPatterns,
    stemRelations,
    patternCombos,
    directions,
    yingQi,
    timestamp,
  };
  if (options?.evidence !== false) result.evidenceAnalysis = buildCalculatedQimenEvidence(result);
  return result;
}

function getPeriodJu(
  scope: 'year' | 'month', year: string, month: string, solarYear: number, jieQi: string, juMethod: QimenJuMethod,
): QimenJuShuResult {
  const period = scope === 'year' ? getYearQimenJuShu(year, solarYear) : getMonthQimenJuShu(month, year);
  return { ...period, jieQi, juMethod, isZhiRun: false,
    juMethodNote: scope === 'year' ? '《奇门遁甲统宗》年家三元阴遁定局' : '《奇门遁甲统宗》月家五年三元阴遁定局' };
}

function checkDayRuMu(
  dayGanZhi: string,
  index: QimenPalaceIndex,
  conditions: Exclude<QimenData['specialConditions'], undefined>,
): void {
  const dayGan = dayGanZhi.charAt(0);
  const activeStem = getDunJiaStem(dayGanZhi);
  const ruMuInfo = STEM_TOMB_MAP[activeStem];
  if (!ruMuInfo) return;
  const palace = index.byGong[ruMuInfo.palace];
  if (!palace || !hasTianPanStem(palace, activeStem)) return;
  conditions.isRiGanRuMu = true;
  const stemLabel =
    dayGan === activeStem ? `日干${dayGan}` : `日干${dayGan}（${dayGanZhi}遁${activeStem}）`;
  conditions.description += `${stemLabel}落${palace.name}入墓（墓支${ruMuInfo.branch}），大势迟滞，宜静不宜动；`;
}

// 《奇门遁甲统宗》以一至五为低网，六至九为高网；《奇门宝鉴御定》另列四宫入墓与六宫触冠。
function enrichLiuGuiTianWang(conditions: QimenData['specialConditions'], index: QimenPalaceIndex): void {
  const palace = index.byHeavenStem.癸;
  if (!conditions?.isLiuGuiHour || !palace) return;
  const note = catalog.tianWangByGong[palace.gong] || catalog.tianWangHigh;
  conditions.description += `天盘癸落${palace.name}，${note}`;
}
