import data from './data/timeline.json';
import { weekdays } from './reading-windows';
import { indexBy } from '../shared/declarative';
import { SolarDay } from 'tyme4ts';
import { dailyShichenFacts } from '../shichen-facts';
import { getDivinationTime, getLichunYearBoundaries } from '../calendar';
import {
  classifySanheRelation,
  isLiuhai,
  isLiupo,
  isLiuhe,
  isSanxing,
} from '../ganzhi-foundation';
import { findLiuqiStepAt, type LiuqiStep } from '../wuyun/index';
import type { ZiweiMonthlySample } from '../ziwei';
import { chinaParts } from '../luck';
import { remember } from './cache';
import {
  computeEffectiveScale,
  isValidTwoCharGanZhi,
  mapZScoreToScore,
  SCOPE_RHO,
  scoreMonthVsYearGanZhi,
  scorePillarFlow,
  scoreZiweiLayerZeroMean,
  TWELVE_STAR_ZERO_SCORE,
  WUYUN_STEP_ZERO_SCORE,
} from './calibration';
import {
  dailyCalendarFacts,
  daysInGregorianMonth,
  evaluatePillarMatch,
  formatDateYmd,
  HUANGDAO_TWELVE,
  pad2,
  type MinimalBaziDayContext,
} from './timeline-match';
import type {
  DailyHourSlice,
  FortuneTrend,
  MonthlyDaySlice,
  PersonalBaziSummary,
  YearlyMonthSlice,
} from './types';

export type { MinimalBaziDayContext } from './timeline-match';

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
): DailyHourSlice[] {
  const { dayOfficer } = dailyCalendarFacts(year, month, day);
  const lunar = SolarDay.fromYmd(year, month, day).getLunarDay();
  const nextSolar = lunar.next(1).getSolarDay();
  const nextDayOfficer = dailyCalendarFacts(nextSolar.getYear(), nextSolar.getMonth(), nextSolar.getDay()).dayOfficer;
  const dayGanZhi = lunar.getSixtyCycle().getName();
  const effectiveScale = bazi ? personalHourScale : generalHourScale;
  const nayinScores: Record<string, number> = data.nayin;
  return dailyShichenFacts(dayGanZhi).map((hour) => {
    const { name, range, ganzhi, branch, effectiveDayGanZhi, twelveStar, huangdao, wuBuYu, dayBreak, nayin } = hour;
    const dayBranch = effectiveDayGanZhi[1];
    const sanhe = classifySanheRelation([branch, dayBranch]);
    const isSelfXingDay = branch === dayBranch && isSanxing(branch, dayBranch);
    const relation = dayBreak ? 'dayBreak' : isLiuhe(branch, dayBranch) ? 'harmony'
      : sanhe ? (sanhe.kind === '拱合' ? 'arch' : 'half')
      : isSanxing(branch, dayBranch) ? 'punish'
      : isLiupo(branch, dayBranch) ? 'harm'
      : isLiuhai(branch, dayBranch) ? 'harm'
      : 'ordinary';
    let hourDelta = TWELVE_STAR_ZERO_SCORE[twelveStar] ?? 0;
    hourDelta += data.hourBranch[relation];
    if (!huangdao && (relation === 'harm' || relation === 'punish')) hourDelta -= 3.2;
    hourDelta += wuBuYu ? -5.5 : 0.46;
    hourDelta += scorePillarFlow(ganzhi, 0.9);
    hourDelta += (nayinScores[nayin.relation] ?? -1.3) * 0.8;
    const match = evaluatePillarMatch(ganzhi, bazi);
    const baziHourDelta = bazi ? match.scoreDelta * 0.72 : 0;

    const zFinal = (hourDelta + baziHourDelta) / effectiveScale;
    const rawHourScore = mapZScoreToScore(zFinal, 'daily');
    const natalClashCount = match.clashNotes.filter((n) => n.startsWith('冲')).length;
    const heavyPunish = isSelfXingDay || match.selfXingCount >= 2 || match.poCount >= 2;
    const effectiveDayOfficer = effectiveDayGanZhi !== dayGanZhi || name === '晚子时' ? nextDayOfficer : dayOfficer;
    const poDayBlackCaution = effectiveDayOfficer === '破' && !huangdao
      && (match.tenGod === '七杀' || match.unfavHit || twelveStar === '白虎' || twelveStar === '天刑' || twelveStar === '天牢' || twelveStar === '朱雀');
    const blackHarmOrPunish = !huangdao && (relation === 'harm' || relation === 'punish' || match.hasUnfavCombo || (!match.favHit && match.unfavHit) || poDayBlackCaution);
    const baseMaxScoreCap = dayBreak ? 58 : (natalClashCount >= 2 || heavyPunish) ? 61 : blackHarmOrPunish ? 60 : (natalClashCount >= 1 || match.selfXingCount >= 1) ? 74 : 100;
    const maxScoreCap = !huangdao ? Math.min(baseMaxScoreCap, 75) : baseMaxScoreCap;
    const clampedScore = Math.min(rawHourScore, maxScoreCap);

    const blackCautionStars = !huangdao && (twelveStar === '天刑' || twelveStar === '白虎');
    const cleanHuangdaoFloor = huangdao && !wuBuYu && !dayBreak && natalClashCount === 0 && !heavyPunish && !(match.selfXingCount >= 1 && match.poCount >= 1);
    const rating: DailyHourSlice['rating'] = (wuBuYu || dayBreak || natalClashCount >= 2 || heavyPunish || blackHarmOrPunish || (blackCautionStars && natalClashCount >= 1))
      ? '慎'
      : clampedScore >= 78 && effectiveDayOfficer !== '破' ? '吉' : (clampedScore >= 62 || cleanHuangdaoFloor) ? '平' : '慎';
    const flags = data.hourNotes;
    const lateZiNote = effectiveDayGanZhi !== dayGanZhi || name === '晚子时' ? `23:00已换次日(${effectiveDayGanZhi})起时` : '';
    const note = [
      wuBuYu ? flags.unavailable : dayBreak ? `${huangdao ? `${twelveStar}黄道` : twelveStar}·日破时宜慎` : huangdao ? `${twelveStar}黄道` : `${twelveStar}黑道`,
      lateZiNote,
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
    let zwDelta = 0;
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
      zwDelta = zwScore.delta;
      totalDelta += zwDelta;
    }

    const sigmas = [5.8];
    if (wuyunKind) sigmas.push(2.0);
    if (baziSigma !== undefined) sigmas.push(baziSigma);
    if (zw) sigmas.push(3.5);

    const effectiveScale = computeEffectiveScale(sigmas, SCOPE_RHO.monthly);
    const z = totalDelta / effectiveScale;
    const clamped = mapZScoreToScore(z, 'monthly');
    const trend: FortuneTrend = clamped >= 78 ? '旺' : clamped >= 62 ? '平' : '谨';
    const hasDivergence = Boolean(bazi && zw && ((match.scoreDelta >= 2 && zwDelta <= -2) || (match.scoreDelta <= -2 && zwDelta >= 2)));

    const notes = [
      match.tenGod && `${match.tenGod}月`, match.favHit && '喜用临月', monthCalendar.tags[0],
      qiStep && `${qiStep.label}（${wuyunKind}）`,
      match.clashNotes.join('、') || match.harmonyNotes.join('、'),
      zw && `紫微采样日${zw.lunarDate}，流月叠${zw.natalPalaceName}`,
      hasDivergence && '体系分歧预警(八字与紫微一吉一阻·防单边波动)',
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
