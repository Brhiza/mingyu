import data from './data/timeline.json';
import { lunarDateDiscrepancy } from '../birth-time';
import { weekdays } from './reading-windows';
import { splitTimeWindow, formatBeijingInterval } from '../shared/flow-window';
import { addCivilDays, BEIJING_TIMEZONE_HOURS, civilDateTimeToUtcTimestamp, civilShichenHours, formatCivilDateTime, HOUR_MS } from '../shared/civil-time';
import { dailyShichenFacts, isHuangdaoStar } from '../shichen-facts';
import { getSolarTermBoundary, getSolarTermPillarsAt, getLichunYearBoundaries } from '../calendar';
import { baziBeijingTermCut, baziFlowAtBeijingInstant, baziYearWindow, flowYearAtBeijingInstant } from '../bazi/flow-boundaries';
import { baziDayHourFromCivilDay } from '../bazi/day-hour';
import {
  classifySanheRelation,
  getYearSixtyCycle,
  isLiuhai,
  isLiupo,
  isLiuhe,
  isSanxing,
} from '../ganzhi-foundation';
import { findLiuqiStepAt, type LiuqiStep } from '../wuyun/index';
import type { ZiweiMonthlySegment } from '../ziwei';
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
  type MinimalBaziDayContext,
} from './timeline-match';
import type {
  DailyHourSlice,
  FortuneTrend,
  MonthlyDaySegment,
  MonthlyDaySlice,
  PersonalBaziSummary,
  YearlyMonthSegment,
  YearlyMonthSlice,
} from './types';

export type { MinimalBaziDayContext } from './timeline-match';

const generalDayScale = computeEffectiveScale([5.8], SCOPE_RHO.daily);
const exactBaziDayScale = computeEffectiveScale([5.8, 5.2], SCOPE_RHO.daily);
const approximateBaziDayScale = computeEffectiveScale([5.8, 4.4], SCOPE_RHO.daily);

/** 在实际区间起点重取流年。月历、跨周、立春节月及日内时段都可能跨过个人换年点。 */
function sampleBaziAt(source: MinimalBaziDayContext | null | undefined, timestamp: number) {
  if (!source || (source.validFromTimestamp !== undefined && timestamp < source.validFromTimestamp)) return null;
  if (!source.flowYearGanZhi) return source;
  const flowYearGanZhi = getYearSixtyCycle(flowYearAtBeijingInstant(timestamp, source.flowRules));
  return source.flowYearGanZhi === flowYearGanZhi ? source : { ...source, flowYearGanZhi };
}

function durationWeightedScore(parts: readonly { score: number; startTimestamp: number; endTimestamp: number }[]) {
  const total = parts.reduce((sum, p) => sum + (p.endTimestamp - p.startTimestamp), 0);
  if (total <= 0) return parts[0]?.score ?? 0;
  return Math.round(parts.reduce((sum, p) => sum + (p.endTimestamp - p.startTimestamp) * p.score, 0) / total);
}

export function dayRating(score: number): MonthlyDaySlice['rating'] {
  return score >= 78 ? '优选' : score >= 60 ? '平稳' : '慎用';
}

function personalYearCuts(year: number, natal?: MinimalBaziDayContext | null, validFrom = natal?.validFromTimestamp) {
  if (!natal) return [];
  const { startTimestamp, endTimestamp } = baziYearWindow(year, year + 1, natal.flowRules);
  return validFrom === undefined ? [startTimestamp, endTimestamp] : [startTimestamp, endTimestamp, validFrom];
}

/** 黄历日期本身依正午定月令。叠加个人八字时逐段算岁、月、日柱，月历和未来七天共用。 */
export function scoreSingleCalendarDay(
  year: number,
  month: number,
  day: number,
  natal?: MinimalBaziDayContext | null,
  validFrom = natal?.validFromTimestamp,
): MonthlyDaySlice & { solarTermInfo?: { name: string; date: string; time: string } } {
  const lunarDateWarning = lunarDateDiscrepancy({ year, month, day });
  const { utcDay, lunarDate, dayGanZhi, dayOfficer, twelveStar, calDelta, tabooNames, solarTermInfo } = dailyCalendarFacts(year, month, day);
  const startTimestamp = civilDateTimeToUtcTimestamp({ year, month, day }, BEIJING_TIMEZONE_HOURS);
  const cuts = personalYearCuts(year, natal, validFrom);
  if (natal) {
    if (natal.flowRules?.ziHourMode !== 'split-zi') cuts.push(startTimestamp + 23 * HOUR_MS);
    if (natal.flowRules?.solarTermMode !== 'civil-day') cuts.push(getSolarTermBoundary(year, month * 2 - 1).utcTimestamp);
  }
  const segments = splitTimeWindow({ startTimestamp, endTimestamp: startTimestamp + 24 * HOUR_MS }, cuts).map((part): MonthlyDaySegment => {
  const bazi = validFrom !== undefined && part.startTimestamp < validFrom ? null : sampleBaziAt(natal, part.startTimestamp);
  const personal = bazi ? baziFlowAtBeijingInstant(part.startTimestamp, bazi.flowRules) : undefined;
  const match = evaluatePillarMatch(personal?.day ?? dayGanZhi, bazi, personal?.month);
  const effectiveScale = bazi
    ? isValidTwoCharGanZhi(bazi.natalPillars?.hour) ? exactBaziDayScale : approximateBaziDayScale
    : generalDayScale;
  const z = (calDelta + match.scoreDelta) / effectiveScale;
  const clamped = mapZScoreToScore(z, 'daily');

  const tag = match.clashNotes[0] ?? tabooNames[0] ?? match.harmonyNotes[0]
    ?? (match.favHit ? '喜用日' : isHuangdaoStar(twelveStar) ? twelveStar : `${dayOfficer}日`);

  return {
    ...part, span: formatBeijingInterval(part), rating: dayRating(clamped), score: clamped, tag,
    ...(match.tenGod ? { tenGod: match.tenGod } : {}),
    ...(personal ? { personalYearGanZhi: personal.year, personalMonthGanZhi: personal.month, personalDayGanZhi: personal.day }
      : natal ? { generalOnly: true } : {}),
  };
  });
  const usable = segments.filter(s => !s.generalOnly);
  const parts = usable.length ? usable : segments;
  const score = durationWeightedScore(parts);
  const tenGod = parts.every(p => p.tenGod === parts[0]!.tenGod) ? parts[0]!.tenGod : undefined;
  return {
    segments,
    date: formatDateYmd(year, month, day),
    day,
    weekday: weekdays[utcDay],
    weekdayIndex: utcDay,
    lunarDate,
    ...(lunarDateWarning ? { lunarDateWarning } : {}),
    dayGanZhi,
    dayOfficer,
    twelveStar,
    ...(tenGod ? { tenGod } : {}),
    ...(!usable.length ? { generalOnly: true } : {}),
    score,
    rating: dayRating(score),
    tag: (!usable.length ? '仅通用·' : usable.length < segments.length ? '仅生后·' : '') + [...new Set(parts.map(p => p.tag))].join('/'),
    ...(solarTermInfo ? { solarTermInfo: { ...solarTermInfo } } : {}),
  };
}

const generalHourScale = computeEffectiveScale([4.3], SCOPE_RHO.daily);
const personalHourScale = computeEffectiveScale([4.3, 3.6], SCOPE_RHO.daily);

export function buildDailyHoursTimeline(
  year: number,
  month: number,
  day: number,
  natal?: PersonalBaziSummary | null,
  latestBirth?: number,
): DailyHourSlice[] {
  const { dayOfficer, dayGanZhi } = dailyCalendarFacts(year, month, day);
  const next = addCivilDays({ year, month, day }, 1);
  const nextDayOfficer = dailyCalendarFacts(next.year, next.month, next.day).dayOfficer;
  const midnight = civilDateTimeToUtcTimestamp({ year, month, day }, BEIJING_TIMEZONE_HOURS);
  const nayinScores: Record<string, number> = data.nayin;
  const cuts = personalYearCuts(year, natal, latestBirth);
  return dailyShichenFacts(dayGanZhi).flatMap((hour, index) => {
    const { name, range: shichenRange, ganzhi, branch, effectiveDayGanZhi, twelveStar, huangdao, wuBuYu, dayBreak, nayin } = hour;
    const { startHour, endHour } = civilShichenHours(index);
    const interval = { startTimestamp: midnight + startHour * HOUR_MS, endTimestamp: midnight + endHour * HOUR_MS };
    const clock = (ts: number) => ts === midnight + 24 * HOUR_MS ? '24:00' : formatCivilDateTime(chinaParts(ts)).slice(11).replace(/^(\d\d:\d\d):00$/, '$1');
    return splitTimeWindow(interval, cuts).map(({ startTimestamp: timestamp, endTimestamp }): DailyHourSlice => {
    const range = `${clock(timestamp)}-${clock(endTimestamp)}`;
    const generalOnly = natal && latestBirth !== undefined && timestamp < latestBirth;
    const bazi = generalOnly ? null : sampleBaziAt(natal, timestamp);
    const effectiveScale = bazi ? personalHourScale : generalHourScale;
    const dayBranch = effectiveDayGanZhi[1];
    const sanhe = classifySanheRelation([branch, dayBranch]);
    const isSelfXingDay = branch === dayBranch && isSanxing(branch, dayBranch);
    const relation = dayBreak ? 'dayBreak' : isLiuhe(branch, dayBranch) ? 'harmony'
      : sanhe ? (sanhe.kind === '拱合' ? 'arch' : 'half')
      : isSanxing(branch, dayBranch) ? 'punish'
      : isLiupo(branch, dayBranch) || isLiuhai(branch, dayBranch) ? 'harm'
      : 'ordinary';
    let hourDelta = TWELVE_STAR_ZERO_SCORE[twelveStar] ?? 0;
    hourDelta += data.hourBranch[relation];
    if (!huangdao && (relation === 'harm' || relation === 'punish')) hourDelta -= 3.2;
    hourDelta += wuBuYu ? -5.5 : 0.46;
    hourDelta += scorePillarFlow(ganzhi, 0.9);
    hourDelta += (nayinScores[nayin.relation] ?? -1.3) * 0.8;
    const personal = bazi && startHour === 23 ? baziDayHourFromCivilDay(dayGanZhi, startHour, bazi.flowRules) : undefined;
    const match = evaluatePillarMatch(personal?.hour ?? ganzhi, bazi);
    const baziHourDelta = bazi ? match.scoreDelta * 0.72 : 0;

    const zFinal = (hourDelta + baziHourDelta) / effectiveScale;
    const rawHourScore = mapZScoreToScore(zFinal, 'daily');
    const { natalClashCount } = match;
    const heavyPunish = isSelfXingDay || match.selfXingCount >= 2 || match.poCount >= 2;
    const lateZi = effectiveDayGanZhi !== dayGanZhi;
    const effectiveDayOfficer = lateZi ? nextDayOfficer : dayOfficer;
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
    const lateZiNote = !lateZi ? '' : `黄历23:00已换次日(${effectiveDayGanZhi})起时`
      + (personal && personal.day !== effectiveDayGanZhi ? `，个人八字按${personal.day}日${personal.hour}时` : '');
    const note = [
      wuBuYu ? flags.unavailable : dayBreak ? `${huangdao ? `${twelveStar}黄道` : twelveStar}·日破时宜慎` : huangdao ? `${twelveStar}黄道` : `${twelveStar}黑道`,
      generalOnly && '仅通用',
      lateZiNote,
      match.tenGod,
      [...match.clashNotes, ...match.harmonyNotes].join('、') ||
        (match.favHit ? flags.favored : wuBuYu ? '' : rating === '吉' ? flags.good : rating === '慎' ? flags.bad : ''),
    ].filter(Boolean).join(' · ');
    return {
      name,
      shichenRange,
      durationSeconds: (endTimestamp - timestamp) / 1000,
      ...(generalOnly ? { generalOnly: true } : {}),
      range,
      ganzhi,
      ...(personal && personal.hour !== ganzhi ? { personalGanZhi: personal.hour } : {}),
      twelveStar,
      ...(match.tenGod ? { tenGod: match.tenGod } : {}),
      score: clampedScore,
      rating,
      note,
    };
    });
  });
}

export function buildMonthlyTimeline(
  year: number,
  month: number,
  bazi?: PersonalBaziSummary | null,
  latestBirth?: number,
): {
  solarTerms: Array<{ name: string; date: string; time: string }>;
  days: MonthlyDaySlice[];
} {
  const totalDays = daysInGregorianMonth(year, month);
  const solarTerms: Array<{ name: string; date: string; time: string }> = [];
  const seenTerms = new Set<string>();

  const days: MonthlyDaySlice[] = Array.from({ length: totalDays }, (_, idx) => {
    const day = idx + 1;
    const { solarTermInfo, ...slice } = scoreSingleCalendarDay(year, month, day, bazi, latestBirth);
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
    return { jieName, startTs, endTs };
  });
}

const yearlyWindows = new Map<number, ReturnType<typeof calculateYearlyMonthWindows>>();

export function getYearlyMonthWindows(year: number) {
  return remember(yearlyWindows, year, 16, () => calculateYearlyMonthWindows(year))
    .map((window) => ({ ...window }));
}

function monthTrend(score: number): FortuneTrend {
  return score >= 78 ? '旺' : score >= 62 ? '平' : '谨';
}

function intervalLunarWarning(start: number, end: number) {
  for (let ts = start; ts < end; ts += 86_400_000) {
    const warning = lunarDateDiscrepancy(chinaParts(ts));
    if (warning) return warning;
  }
  return lunarDateDiscrepancy(chinaParts(end - 1000));
}

export function buildYearlyMonthsTimeline(
  windows: ReturnType<typeof getYearlyMonthWindows>,
  natal?: PersonalBaziSummary | null,
  ziweiMonthly?: readonly ZiweiMonthlySegment[],
  qiSteps?: readonly LiuqiStep[],
  latestBirth?: number,
): YearlyMonthSlice[] {
  const commonCuts = [
    ...(latestBirth !== undefined ? [latestBirth] : []),
    ...(qiSteps ?? []).flatMap(step => step.boundaryTime
      ? [step.boundaryTime.startTimestamp, step.boundaryTime.endTimestampExclusive] : []),
    ...(ziweiMonthly ?? []).flatMap(part => [part.startTimestamp, part.endTimestamp]),
  ];
  return windows.map(({ jieName, startTs, endTs }, idx) => {
    const interval = { startTimestamp: startTs, endTimestamp: endTs };
    const cuts = [...commonCuts];
    if (natal) {
      const y = chinaParts(startTs).year;
      const annual = baziYearWindow(y, y + 1, natal.flowRules);
      cuts.push(annual.startTimestamp, annual.endTimestamp, baziBeijingTermCut(endTs, natal.flowRules));
    }
    const { month: monthGanZhi, year: yearGanZhi } = getSolarTermPillarsAt(startTs);
    const monthCalendar = scoreMonthVsYearGanZhi(monthGanZhi, yearGanZhi);
    const segments = splitTimeWindow(interval, cuts).map((part): YearlyMonthSegment => {
    const ts = part.startTimestamp;
    const generalOnly = !!(natal || ziweiMonthly?.length) && latestBirth !== undefined && ts < latestBirth;
    const bazi = generalOnly ? null : natal;
    const baziSigma = bazi ? (isValidTwoCharGanZhi(bazi.natalPillars?.hour) ? 5.6 : 4.4) : undefined;
    const startParts = chinaParts(ts);
    const endParts = chinaParts(part.endTimestamp);
    const lunarDateWarning = intervalLunarWarning(ts, part.endTimestamp);
    let totalDelta = monthCalendar.delta;

    const qiStep = qiSteps && findLiuqiStepAt(qiSteps, ts);
    const wuyunKind = qiStep?.hostGuestRelation.kind;
    if (wuyunKind) {
      totalDelta += WUYUN_STEP_ZERO_SCORE[wuyunKind] ?? 0;
    }

    const personal = sampleBaziAt(bazi, ts);
    const personalMonth = personal?.flowRules?.solarTermMode === 'civil-day' ? baziFlowAtBeijingInstant(ts, personal.flowRules).month : monthGanZhi;
    const match = evaluatePillarMatch(personalMonth, personal);
    totalDelta += match.scoreDelta;

    const zw = generalOnly ? undefined : ziweiMonthly?.find(p => p.startTimestamp <= ts && ts < p.endTimestamp);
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
    const trend = monthTrend(clamped);
    const hasDivergence = Boolean(bazi && zw && ((match.scoreDelta >= 2 && zwDelta <= -2) || (match.scoreDelta <= -2 && zwDelta >= 2)));

    const notes = [
      match.tenGod && `${match.tenGod}月`, match.favHit && '喜用临月', monthCalendar.tags[0],
      qiStep && `${qiStep.label}（${wuyunKind}）`,
      [...match.clashNotes, ...match.harmonyNotes].join('、'),
      personal && `八字${personal.flowYearGanZhi ? personal.flowYearGanZhi + '年' : ''}${personalMonth}月`,
      zw && `紫微流月叠${zw.natalPalaceName}（${ziweiMutagens?.join('、')}）`,
      hasDivergence && '体系分歧预警(八字与紫微一吉一阻·防单边波动)',
    ].filter(Boolean);
    if (!notes.length) notes.push(`${jieName}节令，流月${monthGanZhi}`);

    return {
      monthIndex: idx + 1,
      ...(generalOnly ? { generalOnly: true } : {}),
      jieName,
      ...part,
      span: formatBeijingInterval(part),
      ...(personal ? { personalMonthGanZhi: personalMonth, personalYearGanZhi: personal.flowYearGanZhi } : {}),
      ...(lunarDateWarning ? { lunarDateWarning } : {}),
      ...(qiStep ? { wuyunQiStep: qiStep.label, wuyunQiRelation: qiStep.hostGuestRelation.kind } : {}),
      startDate: formatDateYmd(startParts.year, startParts.month, startParts.day),
      endDate: formatDateYmd(endParts.year, endParts.month, endParts.day),
      monthGanZhi,
      ...(match.tenGod ? { tenGod: match.tenGod } : {}),
      ...(zw?.natalPalaceName ? { ziweiPalace: zw.natalPalaceName } : {}),
      ...(ziweiMutagens?.length ? { ziweiMutagens } : {}),
      score: clamped,
      trend,
      note: (generalOnly ? '仅通用 · ' : '') + notes.join(' · '),
    };
    });
    return yearlyMonthSummary(segments);
  });
}

function yearlyMonthSummary(segments: YearlyMonthSegment[]): YearlyMonthSlice {
  const usable = segments.filter(p => !p.generalOnly);
  const parts = usable.length ? usable : segments;
  const first = parts[0]!, last = parts.at(-1)!;
  const interval = { startTimestamp: first.startTimestamp, endTimestamp: last.endTimestamp };
  const score = durationWeightedScore(parts);
  const shared = <K extends keyof YearlyMonthSegment>(key: K) =>
    parts.every(p => p[key] === first[key]) ? first[key] : undefined;
  const ziweiMutagens = parts.every(p => p.ziweiMutagens?.join('|') === first.ziweiMutagens?.join('|')) ? first.ziweiMutagens : undefined;
  return {
    ...interval, segments, score, trend: monthTrend(score), span: formatBeijingInterval(interval),
    monthIndex: first.monthIndex, jieName: first.jieName, monthGanZhi: first.monthGanZhi,
    startDate: first.startDate, endDate: last.endDate, generalOnly: first.generalOnly,
    lunarDateWarning: segments.find(p => p.lunarDateWarning)?.lunarDateWarning,
    personalYearGanZhi: shared('personalYearGanZhi'), personalMonthGanZhi: shared('personalMonthGanZhi'), tenGod: shared('tenGod'),
    wuyunQiStep: shared('wuyunQiStep'), wuyunQiRelation: shared('wuyunQiRelation'), ziweiPalace: shared('ziweiPalace'), ziweiMutagens,
    note: segments.length === 1 ? first.note : `${usable.length && usable.length !== segments.length ? '仅出生后' : ''}按有效时长统计，详见各段。`,
  };
}

export interface FortuneStreakWindow {
  kind: 'favorable' | 'caution';
  startLabel: string;
  endLabel: string;
  length: number;
  avgScore: number;
}

/** 扫描月/年时间轴上的最长连续优选/旺期段、连续慎用/谨期段及峰谷极值点。 */
export function detectStreakWindows<T extends { score: number; generalOnly?: boolean }>(
  items: readonly T[],
  labelOf: (item: T) => string,
  isFavorable: (item: T) => boolean,
  isCaution: (item: T) => boolean,
): { streaks: FortuneStreakWindow[]; peak?: { label: string; score: number }; trough?: { label: string; score: number } } {
  const usable = items.filter((item) => !item.generalOnly);
  if (!usable.length) return { streaks: [] };
  let peak = usable[0]!;
  let trough = usable[0]!;
  for (const item of usable) {
    if (item.score > peak.score) peak = item;
    if (item.score < trough.score) trough = item;
  }
  const longest = (kind: 'favorable' | 'caution', pred: (item: T) => boolean): FortuneStreakWindow | undefined => {
    let best: T[] = [];
    let cur: T[] = [];
    for (const item of usable) {
      if (pred(item)) {
        cur.push(item);
        if (cur.length > best.length) best = cur;
      } else {
        cur = [];
      }
    }
    if (best.length < 2) return undefined;
    const avgScore = Math.round(best.reduce((s, x) => s + x.score, 0) / best.length);
    return { kind, startLabel: labelOf(best[0]!), endLabel: labelOf(best.at(-1)!), length: best.length, avgScore };
  };
  const streaks = [longest('favorable', isFavorable), longest('caution', isCaution)]
    .filter((x): x is FortuneStreakWindow => Boolean(x));
  return {
    streaks,
    peak: { label: labelOf(peak), score: peak.score },
    trough: { label: labelOf(trough), score: trough.score },
  };
}
