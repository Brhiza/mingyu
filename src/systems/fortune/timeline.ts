import data from './data/timeline.json';
import { weekdays } from './reading-windows';
import { indexBy } from '../shared/declarative';
import calendarReference from './data/score-calendar-reference.json';
import { SolarDay, SolarTime } from 'tyme4ts';
import { collectFolkTabooGods, getAlmanacSolarDayGods } from '../almanac/gods';
import { getDayDuty, getDayTwelveStar, getDayTwentyEightStar } from '../almanac/rules';
import { dailyShichenFacts } from '../shichen-facts';
import { getSolarTermTime, getDivinationTime, getLichunYearBoundaries } from '../calendar';
import {
  classifySanheRelation,
  getBranchWuxing,
  getLifeStage,
  getTenStar,
  isLiuchong,
  isLiuhai,
  isLiuhe,
  isSanxing,
  isStemHe,
} from '../ganzhi-foundation';
import { findLiuqiStepAt, type LiuqiStep } from '../wuyun/index';
import type { ZiweiMonthlySample } from '../ziwei';
import { chinaParts } from '../luck';
import { remember } from './cache';
import {
  CHANGSHENG_ZERO_SCORE,
  normalizeDayOfficer,
  clampRange,
  computeEffectiveScale,
  DAY_OFFICER_ZERO_SCORE,
  isValidTwoCharGanZhi,
  mapZScoreToScore,
  SCOPE_RHO,
  scoreBaziWuxingDebiased,
  scoreDayMonthBranchRelation,
  scoreMonthVsYearGanZhi,
  scoreNayinRelation,
  scorePillarFlow,
  scoreTenGodWithTone,
  scoreZiweiLayerZeroMean,
  TABOO_MEAN_OFFSET,
  TABOO_PENALTY,
  TWELVE_STAR_ZERO_SCORE,
  WUYUN_STEP_ZERO_SCORE,
} from './calibration';
import type {
  DailyHourSlice,
  FortuneTrend,
  MonthlyDaySlice,
  PersonalBaziSummary,
  YearlyMonthSlice,
} from './types';

const HUANGDAO_TWELVE = new Set(calendarReference.HUANGDAO_STARS);

export interface MinimalBaziDayContext {
  dayMaster?: string | null;
  favorableWuxing?: readonly string[];
  unfavorableWuxing?: readonly string[];
  natalPillars?: Partial<PersonalBaziSummary['natalPillars']>;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateYmd(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function daysInGregorianMonth(year: number, month: number): number {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return month === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function evaluatePillarMatch(
  ganzhi: string,
  bazi?: MinimalBaziDayContext | null,
  monthGanZhi?: string,
): {
  scoreDelta: number;
  tenGod?: string;
  clashNotes: string[];
  harmonyNotes: string[];
  favHit: boolean;
  unfavHit: boolean;
} {
  if (!bazi) {
    return { scoreDelta: 0, clashNotes: [], harmonyNotes: [], favHit: false, unfavHit: false };
  }
  const stem = ganzhi[0] ?? '甲';
  const branch = ganzhi[1] ?? '子';
  const tenGod = bazi.dayMaster ? getTenStar(bazi.dayMaster, stem) : undefined;
  const favorable = bazi.favorableWuxing ?? [];
  const unfavorable = bazi.unfavorableWuxing ?? [];

  const wx = scoreBaziWuxingDebiased(ganzhi, favorable, unfavorable);
  const favHit = wx.stemTone === 'fav' || wx.branchTone === 'fav';
  const unfavHit = wx.stemTone === 'unfav' || wx.branchTone === 'unfav';

  const toneForTenGod = wx.stemTone !== 'neutral' ? wx.stemTone : wx.overallTone;
  let delta = wx.delta + scoreTenGodWithTone(tenGod, toneForTenGod);

  if (bazi.dayMaster) {
    const stage = getLifeStage(bazi.dayMaster, branch);
    delta += (CHANGSHENG_ZERO_SCORE[stage] ?? 0) * 0.45;
  }

  const clashNotes: string[] = [];
  const harmonyNotes: string[] = [];
  const natal = bazi.natalPillars;
  const layers = ['day', 'year', 'month'] as const;
  for (const layer of layers) {
    const gz = natal?.[layer];
    if (!isValidTwoCharGanZhi(gz)) continue;
    const clash = isLiuchong(branch, gz[1]);
    if (clash) {
      const rule = data.natalClash[layer];
      const natalBranchEl = getBranchWuxing(gz[1]!);
      const natalBranchTone = favorable.includes(natalBranchEl) ? 'fav' : unfavorable.includes(natalBranchEl) ? 'unfav' : 'neutral';
      delta += natalBranchTone === 'unfav'
        ? Math.round(rule.score * 0.55 * 10) / 10
        : natalBranchTone === 'fav'
          ? rule.score - 0.4
          : rule.score;
      clashNotes.push(rule.tag);
    } else if (layer === 'day' && isLiuhe(branch, gz[1])) {
      delta += 2.6;
      harmonyNotes.push('合日支');
    }
    if (layer === 'day' && isStemHe(stem, gz[0])) {
      delta += 1.8;
      harmonyNotes.push('合日干');
    }
  }
  if (!clashNotes.length && !harmonyNotes.length && layers.every((layer) => !natal?.[layer] || isValidTwoCharGanZhi(natal[layer]))) {
    delta += 0.25;
  }

  if (monthGanZhi && isValidTwoCharGanZhi(monthGanZhi)) {
    const monthWx = scoreBaziWuxingDebiased(monthGanZhi, favorable, unfavorable);
    delta += clampRange(monthWx.delta * 0.35, -2.0, 2.0);
  }

  return { scoreDelta: delta, tenGod, clashNotes, harmonyNotes, favHit, unfavHit };
}

function calculateDailyCalendarFacts(year: number, month: number, day: number) {
  const solarDay = SolarDay.fromYmd(year, month, day);
  const lunar = solarDay.getLunarDay();
  const noon = SolarTime.fromYmdHms(year, month, day, 12, 0, 0);
  const cycleDay = noon.getSixtyCycleHour().getSixtyCycleDay();
  const monthGanZhi = cycleDay.getMonth().getName();
  const monthBranch = cycleDay.getMonth().getEarthBranch().getName();
  const dayGanZhi = cycleDay.getSixtyCycle().getName();
  const dayBranch = dayGanZhi[1]!;
  const dayOfficer = getDayDuty(monthBranch, dayBranch);
  const twelveStar = getDayTwelveStar(monthBranch, dayBranch);
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const star28 = getDayTwentyEightStar(utcDay, dayBranch);

  let solarTermInfo: { name: string; date: string; time: string } | undefined;
  const term = solarDay.getTerm();
  const termTime = getSolarTermTime(term);
  if (termTime.getYear() === year && termTime.getMonth() === month && termTime.getDay() === day) {
    solarTermInfo = {
      name: term.getName(),
      date: formatDateYmd(year, month, day),
      time: `${pad2(termTime.getHour())}:${pad2(termTime.getMinute())}`,
    };
  }

  const officerClean = normalizeDayOfficer(dayOfficer);
  let calDelta = 0;
  calDelta += DAY_OFFICER_ZERO_SCORE[officerClean] ?? 0;
  calDelta += TWELVE_STAR_ZERO_SCORE[twelveStar] ?? 0;
  calDelta += star28.luck === '吉' ? 1.8 : -2.1;
  calDelta += scoreDayMonthBranchRelation(dayBranch, monthBranch).delta;
  calDelta += scorePillarFlow(dayGanZhi, 1.0);
  calDelta += scoreNayinRelation(dayGanZhi, monthGanZhi, 0.9);

  calDelta += TABOO_MEAN_OFFSET;
  const gods = [
    ...getAlmanacSolarDayGods(solarDay, noon),
    ...collectFolkTabooGods(lunar.getMonth(), lunar.getDay(), dayGanZhi),
  ];
  const tabooNames = gods
    .filter((g) => g.luck === '凶' && Object.hasOwn(TABOO_PENALTY, g.name))
    .map((g) => g.name);
  if (tabooNames.length > 0) {
    const penalty = tabooNames.reduce((sum, name) => sum + (TABOO_PENALTY[name] ?? -2.0), 0);
    calDelta += Math.max(-7.5, penalty);
  }

  return { utcDay, lunarDate: lunar.toString(), dayGanZhi, monthGanZhi, dayOfficer, twelveStar, calDelta, tabooNames, solarTermInfo };
}

const dailyFacts = new Map<number, ReturnType<typeof calculateDailyCalendarFacts>>();
function dailyCalendarFacts(year: number, month: number, day: number) {
  const key = year * 512 + month * 32 + day;
  return remember(dailyFacts, key, 384, () => calculateDailyCalendarFacts(year, month, day));
}

const generalDayScale = computeEffectiveScale([5.8], SCOPE_RHO.daily);
const exactBaziDayScale = computeEffectiveScale([5.8, 5.2], SCOPE_RHO.daily);
const approximateBaziDayScale = computeEffectiveScale([5.8, 4.4], SCOPE_RHO.daily);

/** 统一单日日运打分核心函数：供月历逐日与未来 7 天节律共用，避免同一天两套评分打架 */
export function scoreSingleCalendarDay(
  year: number,
  month: number,
  day: number,
  bazi?: MinimalBaziDayContext | null
): MonthlyDaySlice & { solarTermInfo?: { name: string; date: string; time: string } } {
  const { utcDay, lunarDate, dayGanZhi, monthGanZhi, dayOfficer, twelveStar, calDelta, tabooNames, solarTermInfo } = dailyCalendarFacts(year, month, day);
  const match = evaluatePillarMatch(dayGanZhi, bazi, monthGanZhi);
  const effectiveScale = bazi
    ? isValidTwoCharGanZhi(bazi.natalPillars?.hour) ? exactBaziDayScale : approximateBaziDayScale
    : generalDayScale;
  const z = (calDelta + match.scoreDelta) / effectiveScale;
  const clamped = mapZScoreToScore(z, 'daily');

  const rating: MonthlyDaySlice['rating'] = clamped >= 78 ? '优选' : clamped >= 60 ? '平稳' : '慎用';
  const tag = match.clashNotes[0] ?? tabooNames[0] ?? match.harmonyNotes[0]
    ?? (match.favHit ? '喜用日' : HUANGDAO_TWELVE.has(twelveStar) ? twelveStar : `${dayOfficer}日`);

  return {
    date: formatDateYmd(year, month, day),
    day,
    weekday: weekdays[utcDay],
    weekdayIndex: utcDay,
    lunarDate,
    dayGanZhi,
    dayOfficer,
    twelveStar,
    ...(match.tenGod ? { tenGod: match.tenGod } : {}),
    score: clamped,
    rating,
    tag,
    ...(solarTermInfo ? { solarTermInfo: { ...solarTermInfo } } : {}),
  };
}

const generalHourScale = computeEffectiveScale([4.3], SCOPE_RHO.daily);
const personalHourScale = computeEffectiveScale([4.3, 3.6], SCOPE_RHO.daily);

export function buildDailyHoursTimeline(
  year: number,
  month: number,
  day: number,
  bazi?: PersonalBaziSummary | null,
  dayBaselineZ?: number
): DailyHourSlice[] {
  const lunar = SolarDay.fromYmd(year, month, day).getLunarDay();
  const dayGanZhi = lunar.getSixtyCycle().getName();
  const effectiveScale = bazi ? personalHourScale : generalHourScale;
  const nayinScores: Record<string, number> = data.nayin;
  return dailyShichenFacts(dayGanZhi).map((hour) => {
    const { name, range, ganzhi, branch, effectiveDayGanZhi, twelveStar, huangdao, wuBuYu, dayBreak, nayin } = hour;
    const dayBranch = effectiveDayGanZhi[1];
    const sanhe = classifySanheRelation([branch, dayBranch]);
    const relation = dayBreak ? 'dayBreak' : isLiuhe(branch, dayBranch) ? 'harmony'
      : sanhe ? (sanhe.kind === '拱合' ? 'arch' : 'half')
      : branch !== dayBranch && isSanxing(branch, dayBranch) ? 'punish' : isLiuhai(branch, dayBranch) ? 'harm' : 'ordinary';
    let hourDelta = TWELVE_STAR_ZERO_SCORE[twelveStar] ?? 0;
    hourDelta += data.hourBranch[relation];
    hourDelta += wuBuYu ? -5.5 : 0.46;
    hourDelta += scorePillarFlow(ganzhi, 0.9);
    hourDelta += (nayinScores[nayin.relation] ?? -1.3) * 0.8;
    const match = evaluatePillarMatch(ganzhi, bazi);
    const baziHourDelta = bazi ? match.scoreDelta * 0.72 : 0;

    const zHour = (hourDelta + baziHourDelta) / effectiveScale;
    const zFinal = dayBaselineZ !== undefined ? 0.9 * zHour + 0.32 * dayBaselineZ : zHour;
    const clampedScore = mapZScoreToScore(zFinal, 'daily');

    const rating: DailyHourSlice['rating'] = wuBuYu ? '慎' : clampedScore >= 78 ? '吉' : clampedScore >= 62 ? '平' : '慎';
    const flags = data.hourNotes;
    const note = [
      wuBuYu ? flags.unavailable : huangdao ? `${twelveStar}黄道` : twelveStar,
      match.tenGod,
      match.clashNotes.join('、') || match.harmonyNotes.join('、') ||
        (match.favHit ? flags.favored : wuBuYu ? '' : rating === '吉' ? flags.good : rating === '慎' ? flags.bad : ''),
    ].filter(Boolean).join(' · ');
    return {
      name,
      range,
      ganzhi,
      twelveStar,
      ...(match.tenGod ? { tenGod: match.tenGod } : {}),
      score: clampedScore,
      rating,
      note,
    };
  });
}

export function buildMonthlyTimeline(
  year: number,
  month: number,
  bazi?: PersonalBaziSummary | null
): {
  solarTerms: Array<{ name: string; date: string; time: string }>;
  days: MonthlyDaySlice[];
} {
  const totalDays = daysInGregorianMonth(year, month);
  const solarTerms: Array<{ name: string; date: string; time: string }> = [];
  const seenTerms = new Set<string>();

  const days: MonthlyDaySlice[] = Array.from({ length: totalDays }, (_, idx) => {
    const day = idx + 1;
    const { solarTermInfo, ...slice } = scoreSingleCalendarDay(year, month, day, bazi);
    if (solarTermInfo && !seenTerms.has(solarTermInfo.name)) {
      seenTerms.add(solarTermInfo.name);
      solarTerms.push(solarTermInfo);
    }
    return slice;
  });

  return { solarTerms, days };
}

function calculateYearlyMonthWindows(year: number) {
  const terms = getLichunYearBoundaries(year);

  return terms.slice(0, -1).map(({ name: jieName, timestamp: startTs }, idx) => {
    const endTs = terms[idx + 1].timestamp;
    const midTs = Math.floor((startTs + endTs) / 2000) * 1000;
    return { jieName, startTs, endTs, midTs };
  });
}

const yearlyWindows = new Map<number, ReturnType<typeof calculateYearlyMonthWindows>>();

export function getYearlyMonthWindows(year: number) {
  return remember(yearlyWindows, year, 16, () => calculateYearlyMonthWindows(year))
    .map((window) => ({ ...window }));
}

function calculateYearlyMidpoint(midTs: number) {
  const { ganzhi } = getDivinationTime(new Date(midTs));
  const mid = chinaParts(midTs);
  const sampleTime = `${formatDateYmd(mid.year, mid.month, mid.day)}T${pad2(mid.hour)}:${pad2(mid.minute)}:${pad2(mid.second)}+08:00`;
  return {
    monthGanZhi: ganzhi.month,
    monthCalendar: scoreMonthVsYearGanZhi(ganzhi.month, ganzhi.year),
    sampleTime,
  };
}

const yearlyMidpoints = new Map<number, ReturnType<typeof calculateYearlyMidpoint>>();

export function buildYearlyMonthsTimeline(
  windows: ReturnType<typeof getYearlyMonthWindows>,
  bazi?: PersonalBaziSummary | null,
  ziweiMonthly?: readonly ZiweiMonthlySample[],
  qiSteps?: readonly LiuqiStep[]
): YearlyMonthSlice[] {
  const ziweiByTimestamp = ziweiMonthly && indexBy(ziweiMonthly, (sample) => sample.sampleTimestamp);
  const baziSigma = bazi ? (isValidTwoCharGanZhi(bazi.natalPillars?.hour) ? 5.6 : 4.4) : undefined;
  return windows.map(({ jieName, startTs, endTs, midTs }, idx) => {
    const startParts = chinaParts(startTs);
    const endParts = chinaParts(endTs);
    const { monthGanZhi, monthCalendar, sampleTime } = remember(yearlyMidpoints, midTs, 192, () => calculateYearlyMidpoint(midTs));
    let totalDelta = monthCalendar.delta;

    const qiStep = qiSteps && findLiuqiStepAt(qiSteps, midTs);
    const wuyunKind = qiStep?.hostGuestRelation.kind;
    if (wuyunKind) {
      totalDelta += WUYUN_STEP_ZERO_SCORE[wuyunKind] ?? 0;
    }

    const match = evaluatePillarMatch(monthGanZhi, bazi);
    totalDelta += match.scoreDelta;

    const zw = ziweiByTimestamp?.get(midTs);
    const ziweiMutagens = zw?.mutagenPlacements?.map(
      (p) => `${p.star}化${p.mutagen}→${p.natalPalace}`,
    );
    if (zw) {
      const mutagens = (zw.mutagenPlacements ?? []).map((p) => ({
        mutagen: p.mutagen,
        star: p.star,
        targetPalace: p.natalPalace,
      }));
      const zwScore = scoreZiweiLayerZeroMean({
        activePalace: zw.natalPalaceName,
        mutagens,
      });
      totalDelta += zwScore.delta;
    }

    const sigmas = [5.8];
    if (wuyunKind) sigmas.push(2.0);
    if (baziSigma !== undefined) sigmas.push(baziSigma);
    if (zw) sigmas.push(3.5);

    const effectiveScale = computeEffectiveScale(sigmas, SCOPE_RHO.monthly);
    const z = totalDelta / effectiveScale;
    const clamped = mapZScoreToScore(z, 'monthly');
    const trend: FortuneTrend = clamped >= 78 ? '旺' : clamped >= 62 ? '平' : '谨';

    const notes = [
      match.tenGod && `${match.tenGod}月`, match.favHit && '喜用临月', monthCalendar.tags[0],
      qiStep && `${qiStep.label}（${wuyunKind}）`,
      match.clashNotes.join('、') || match.harmonyNotes.join('、'),
      zw && `紫微采样日${zw.lunarDate}，流月叠${zw.natalPalaceName}`,
    ].filter(Boolean);
    if (!notes.length) notes.push(`${jieName}节令，流月${monthGanZhi}`);
    notes.push(`节气月中点采样 ${sampleTime}`);

    return {
      monthIndex: idx + 1,
      jieName,
      sampleTime,
      ...(qiStep ? { wuyunQiStep: qiStep.label, wuyunQiRelation: qiStep.hostGuestRelation.kind } : {}),
      ...(zw ? { ziweiLunarDate: zw.lunarDate } : {}),
      startDate: formatDateYmd(startParts.year, startParts.month, startParts.day),
      endDate: formatDateYmd(endParts.year, endParts.month, endParts.day),
      monthGanZhi,
      ...(match.tenGod ? { tenGod: match.tenGod } : {}),
      ...(zw?.natalPalaceName ? { ziweiPalace: zw.natalPalaceName } : {}),
      ...(ziweiMutagens?.length ? { ziweiMutagens } : {}),
      score: clamped,
      trend,
      note: notes.join(' · '),
    };
  });
}
