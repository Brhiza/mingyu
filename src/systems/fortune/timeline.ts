import { SolarDay, SolarTerm, SolarTime } from 'tyme4ts';
import { collectFolkTabooGods, getAlmanacSolarDayGods } from '../almanac/gods';
import { getDayDuty, getDayTwelveStar, getDayTwentyEightStar, getHourTwelveStar } from '../almanac/rules';
import { getSolarTermTime, getDivinationTime } from '../calendar';
import {
  getLifeStage,
  getTenStar,
  isLiuchong,
  isLiuhai,
  isLiuhe,
  isSanxing,
  isStemHe,
  stepSixtyCycle,
} from '../ganzhi-foundation';
import { findLiuqiStepAt, type LiuqiStep } from '../wuyun/index';
import type { ZiweiMonthlySample } from '../ziwei';
import { chinaParts, chinaTimestamp } from '../luck';
import {
  CHANGSHENG_ZERO_SCORE,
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

const HOUR_RANGES = [
  '00:00-01:00',
  '01:00-03:00',
  '03:00-05:00',
  '05:00-07:00',
  '07:00-09:00',
  '09:00-11:00',
  '11:00-13:00',
  '13:00-15:00',
  '15:00-17:00',
  '17:00-19:00',
  '19:00-21:00',
  '21:00-23:00',
  '23:00-24:00',
];

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const HUANGDAO_TWELVE = new Set(['青龙', '明堂', '金匮', '天德', '玉堂', '司命']);

/** 五不遇时对照表（日干 → 时干支：时干七杀克日干） */
const WUBUYU_HOUR_GANZHI: Record<string, string> = {
  甲: '庚午',
  乙: '辛巳',
  丙: '壬辰',
  丁: '癸卯',
  戊: '甲寅',
  己: '乙丑',
  庚: '丙子',
  辛: '丁酉',
  壬: '戊申',
  癸: '己未',
};

export interface MinimalBaziDayContext {
  dayMaster?: string;
  favorableWuxing?: readonly string[];
  unfavorableWuxing?: readonly string[];
  natalPillars?: {
    year?: string;
    month?: string;
    day?: string;
    hour?: string;
  };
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

function isHalfSanheBranchPair(b1: string, b2: string): boolean {
  const groups = [
    ['申', '子', '辰'],
    ['亥', '卯', '未'],
    ['寅', '午', '戌'],
    ['巳', '酉', '丑'],
  ];
  return b1 !== b2 && groups.some((g) => g.includes(b1) && g.includes(b2));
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
  const dayGz = bazi.natalPillars?.day;
  const monthGz = bazi.natalPillars?.month;
  const yearGz = bazi.natalPillars?.year;

  if (isValidTwoCharGanZhi(dayGz)) {
    if (isLiuchong(branch, dayGz[1]!)) {
      delta -= wx.branchTone === 'unfav' ? 1.8 : 4.2;
      clashNotes.push('冲日支');
    } else if (isLiuhe(branch, dayGz[1]!)) {
      delta += 2.6;
      harmonyNotes.push('合日支');
    }
    if (isStemHe(stem, dayGz[0]!)) {
      delta += 1.8;
      harmonyNotes.push('合日干');
    }
  }
  if (isValidTwoCharGanZhi(yearGz) && isLiuchong(branch, yearGz[1]!)) {
    delta -= 2.6;
    clashNotes.push('冲年支');
  }
  if (isValidTwoCharGanZhi(monthGz) && isLiuchong(branch, monthGz[1]!)) {
    delta -= 3.2;
    clashNotes.push('冲月支');
  }
  if (clashNotes.length === 0 && harmonyNotes.length === 0) {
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

  const officerClean = dayOfficer.replace(/[日值神]/g, '').slice(0, 1);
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
  let facts = dailyFacts.get(key);
  if (!facts) {
    facts = calculateDailyCalendarFacts(year, month, day);
    if (dailyFacts.size >= 384) dailyFacts.delete(dailyFacts.keys().next().value!);
    dailyFacts.set(key, facts);
  }
  return facts;
}

/** 统一单日日运打分核心函数：供月历逐日与未来 7 天节律共用，避免同一天两套评分打架 */
export function scoreSingleCalendarDay(
  year: number,
  month: number,
  day: number,
  bazi?: MinimalBaziDayContext | null,
): MonthlyDaySlice & { solarTermInfo?: { name: string; date: string; time: string } } {
  const { utcDay, lunarDate, dayGanZhi, monthGanZhi, dayOfficer, twelveStar, calDelta, tabooNames, solarTermInfo } = dailyCalendarFacts(year, month, day);
  const match = evaluatePillarMatch(dayGanZhi, bazi, monthGanZhi);
  const sigmas = [5.8];
  if (bazi) {
    const hasExactHour = isValidTwoCharGanZhi(bazi.natalPillars?.hour);
    sigmas.push(hasExactHour ? 5.2 : 4.4);
  }
  const effectiveScale = computeEffectiveScale(sigmas, SCOPE_RHO.daily);
  const z = (calDelta + match.scoreDelta) / effectiveScale;
  const clamped = mapZScoreToScore(z, 'daily');

  const rating: MonthlyDaySlice['rating'] = clamped >= 78 ? '优选' : clamped >= 60 ? '平稳' : '慎用';
  const tag = match.clashNotes.length
    ? match.clashNotes[0]!
    : tabooNames.length
      ? tabooNames[0]!
      : match.harmonyNotes.length
        ? match.harmonyNotes[0]!
        : match.favHit
          ? '喜用日'
          : HUANGDAO_TWELVE.has(twelveStar)
            ? twelveStar
            : `${dayOfficer}日`;

  return {
    date: formatDateYmd(year, month, day),
    day,
    weekday: WEEKDAYS[utcDay]!,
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

export function buildDailyHoursTimeline(
  year: number,
  month: number,
  day: number,
  bazi?: PersonalBaziSummary | null,
  dayBaselineZ?: number,
): DailyHourSlice[] {
  const lunar = SolarDay.fromYmd(year, month, day).getLunarDay();
  const dayGanZhi = lunar.getSixtyCycle().getName();
  const dayStem = dayGanZhi[0] ?? '甲';
  const dayBranch = dayGanZhi[1] ?? '子';
  const wubuyuTarget = WUBUYU_HOUR_GANZHI[dayStem];
  const hours = lunar.getHours();

  const sigmas = [4.3];
  if (bazi) sigmas.push(3.6);
  const effectiveScale = computeEffectiveScale(sigmas, SCOPE_RHO.daily);

  return hours.map((hour, index) => {
    const ganzhi = hour.getSixtyCycle().getName();
    const branch = ganzhi[1] ?? '子';
    const effectiveDayBranch = index === 12 ? stepSixtyCycle(dayGanZhi, 1)[1]! : dayBranch;
    const twelveStar = getHourTwelveStar(effectiveDayBranch, branch);
    const isHuangdao = HUANGDAO_TWELVE.has(twelveStar);
    const isWuBuYu = ganzhi === wubuyuTarget;

    let hourDelta = TWELVE_STAR_ZERO_SCORE[twelveStar] ?? 0;
    if (isLiuchong(branch, effectiveDayBranch)) {
      hourDelta -= 3.5;
    } else if (isLiuhe(branch, effectiveDayBranch)) {
      hourDelta += 2.8;
    } else if (isHalfSanheBranchPair(branch, effectiveDayBranch)) {
      hourDelta += 2.0;
    } else if (branch !== effectiveDayBranch && isSanxing(branch, effectiveDayBranch)) {
      hourDelta -= 2.0;
    } else if (isLiuhai(branch, effectiveDayBranch)) {
      hourDelta -= 1.8;
    } else {
      hourDelta += 0.15;
    }

    hourDelta += isWuBuYu ? -5.5 : 0.46;
    hourDelta += scorePillarFlow(ganzhi, 0.9);
    hourDelta += scoreNayinRelation(ganzhi, dayGanZhi, 0.8);

    const match = evaluatePillarMatch(ganzhi, bazi);
    const baziHourDelta = bazi ? match.scoreDelta * 0.72 : 0;

    const zHour = (hourDelta + baziHourDelta) / effectiveScale;
    const zFinal = dayBaselineZ !== undefined ? 0.9 * zHour + 0.32 * dayBaselineZ : zHour;
    const clampedScore = mapZScoreToScore(zFinal, 'daily');

    const rating: DailyHourSlice['rating'] = isWuBuYu
      ? '慎'
      : clampedScore >= 78
        ? '吉'
        : clampedScore >= 62
          ? '平'
          : '慎';

    const noteParts: string[] = [];
    if (isWuBuYu) {
      noteParts.push('五不遇时 · 大事不宜');
    } else {
      noteParts.push(isHuangdao ? `${twelveStar}黄道` : twelveStar);
    }
    if (match.tenGod) noteParts.push(match.tenGod);
    if (match.clashNotes.length) noteParts.push(match.clashNotes.join('、'));
    else if (match.harmonyNotes.length) noteParts.push(match.harmonyNotes.join('、'));
    else if (match.favHit) noteParts.push('喜用助力');
    else if (!isWuBuYu && rating === '吉') noteParts.push('宜沟通推进');
    else if (!isWuBuYu && rating === '慎') noteParts.push('大事先缓');

    return {
      name: index === 0 ? '早子时' : index === 12 ? '晚子时' : `${branch}时`,
      range: HOUR_RANGES[index] ?? '',
      ganzhi,
      twelveStar,
      ...(match.tenGod ? { tenGod: match.tenGod } : {}),
      score: clampedScore,
      rating,
      note: noteParts.join(' · '),
    };
  });
}

export function buildMonthlyTimeline(
  year: number,
  month: number,
  bazi?: PersonalBaziSummary | null,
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

export function getYearlyMonthWindows(year: number) {
  const first = SolarTerm.fromIndex(year, 3); // 立春
  const terms = Array.from({ length: 13 }, (_, index) => {
    const term = first.next(index * 2);
    const t = getSolarTermTime(term);
    const ts = chinaTimestamp({
      year: t.getYear(),
      month: t.getMonth(),
      day: t.getDay(),
      hour: t.getHour(),
      minute: t.getMinute(),
      second: t.getSecond(),
    });
    return { name: term.getName(), timestamp: ts };
  });

  return terms.slice(0, -1).map(({ name: jieName, timestamp: startTs }, idx) => {
    const endTs = terms[idx + 1].timestamp;
    const midTs = Math.floor((startTs + endTs) / 2000) * 1000;
    return { jieName, startTs, endTs, midTs };
  });
}

export function buildYearlyMonthsTimeline(
  windows: ReturnType<typeof getYearlyMonthWindows>,
  bazi?: PersonalBaziSummary | null,
  ziweiMonthly?: readonly ZiweiMonthlySample[],
  qiSteps?: readonly LiuqiStep[],
): YearlyMonthSlice[] {
  const ziweiByTimestamp = new Map(ziweiMonthly?.map((sample) => [sample.sampleTimestamp, sample]));
  return windows.map(({ jieName, startTs, endTs, midTs }, idx) => {
    const startParts = chinaParts(startTs);
    const endParts = chinaParts(endTs);
    const gz = getDivinationTime(new Date(midTs)).ganzhi;
    const yearGanZhi = gz.year;
    const monthGanZhi = gz.month;

    const monthCalendar = scoreMonthVsYearGanZhi(monthGanZhi, yearGanZhi);
    let totalDelta = monthCalendar.delta;

    const qiStep = qiSteps && findLiuqiStepAt(qiSteps, midTs);
    const wuyunKind = qiStep?.hostGuestRelation.kind;
    if (wuyunKind) {
      totalDelta += WUYUN_STEP_ZERO_SCORE[wuyunKind] ?? 0;
    }

    const match = evaluatePillarMatch(monthGanZhi, bazi);
    totalDelta += match.scoreDelta;

    const zw = ziweiByTimestamp.get(midTs);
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
    if (bazi) {
      const hasExactHour = isValidTwoCharGanZhi(bazi.natalPillars?.hour);
      sigmas.push(hasExactHour ? 5.6 : 4.4);
    }
    if (zw) sigmas.push(3.5);

    const effectiveScale = computeEffectiveScale(sigmas, SCOPE_RHO.monthly);
    const z = totalDelta / effectiveScale;
    const clamped = mapZScoreToScore(z, 'monthly');
    const trend: FortuneTrend = clamped >= 78 ? '旺' : clamped >= 63 ? '平' : '谨';

    const noteParts: string[] = [];
    if (match.tenGod) noteParts.push(`${match.tenGod}月`);
    if (match.favHit) noteParts.push('喜用临月');
    if (monthCalendar.tags.length) noteParts.push(monthCalendar.tags[0]!);
    if (qiStep) noteParts.push(`${qiStep.label}（${wuyunKind}）`);
    if (match.clashNotes.length) noteParts.push(match.clashNotes.join('、'));
    else if (match.harmonyNotes.length) noteParts.push(match.harmonyNotes.join('、'));
    if (zw) noteParts.push(`紫微采样日${zw.lunarDate}，流月叠${zw.natalPalaceName}`);
    if (!noteParts.length) noteParts.push(`${jieName}节令，流月${monthGanZhi}`);
    const mid = chinaParts(midTs);
    const sampleTime = `${formatDateYmd(mid.year, mid.month, mid.day)}T${pad2(mid.hour)}:${pad2(mid.minute)}:${pad2(mid.second)}+08:00`;
    noteParts.push(`节气月中点采样 ${sampleTime}`);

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
      note: noteParts.join(' · '),
    };
  });
}
