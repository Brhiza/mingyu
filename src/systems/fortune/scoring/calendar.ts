import reference from '../data/score-calendar-reference.json';
import { fillTemplate } from '../../shared/declarative';
import calendarData from '../data/scoring-calendar.json';
import { getBranchWuxing, getNayinWuxing, getStemWuxing, isKe, isSheng } from '../../ganzhi-foundation';
import {
  clampRange,
  DAY_OFFICER_ZERO_SCORE,
  isValidTwoCharGanZhi,
  normalizeDayOfficer,
  scoreDayMonthBranchRelation,
  scoreMonthVsYearGanZhi,
  scoreNayinRelation,
  scorePillarFlow,
  TABOO_MEAN_OFFSET,
  TABOO_PENALTY,
  TWELVE_STAR_ZERO_SCORE,
  type DimId,
} from '../calibration';
import { applyEffect, recordFactors, type DimensionEffect, type ScoreState, type ScoringInput } from './state';

const HUANGDAO_STARS = new Set(reference.HUANGDAO_STARS);
const HEIDAO_STARS = new Set(reference.HEIDAO_STARS);

const DUTY_PROFILES: Record<
  string,
  {
    impact: number;
    dims: Partial<Record<DimId, number>>;
    keyword: string;
    detail: string;
    suitable: string[];
    caution: string[];
    plainNote: string;
  }
> = calendarData.dutyProfiles;

export const SOLAR_TERM_CARE: Record<string, string> = calendarData.solarTermCare;

function scoreYearlyNayinHarmony(yearGz: string): number {
  if (!isValidTwoCharGanZhi(yearGz)) return 0;
  const nayinEl = getNayinWuxing(yearGz);
  const branchEl = getBranchWuxing(yearGz[1]!);
  if (nayinEl === branchEl || isSheng(branchEl, nayinEl)) return 1.4;
  if (isSheng(nayinEl, branchEl)) return 0.4;
  if (isKe(branchEl, nayinEl) || isKe(nayinEl, branchEl)) return -1.3;
  return 0;
}

const effects = reference.effects as unknown as Record<keyof typeof reference.effects, DimensionEffect>;

export function scoreCalendar({ scope, calendar, monthlyDays, yearlyMonths }: ScoringInput, state: ScoreState) {
  const officerClean = normalizeDayOfficer(calendar.dayOfficer);
  const dutyProfile = DUTY_PROFILES[officerClean];
  const { keywords, activeSigmas, addDimReason, pushDimPolar } = state;
  const addFactor = recordFactors(state);
  // 2. 周期基础历法气场（严格零均值）
  let calDelta = 0;
  if (scope === 'daily') {
    if (dutyProfile) {
      const dutyScore = DAY_OFFICER_ZERO_SCORE[officerClean] ?? dutyProfile.impact;
      calDelta += dutyScore;
      pushDimPolar(dutyProfile.dims, 0.9);
      for (const [k, delta] of Object.entries(dutyProfile.dims) as Array<[DimId, number]>) {
        addDimReason(k, Math.abs(delta) + 1, dutyProfile.plainNote, dutyProfile.suitable[0]);
      }
      keywords.add(`${calendar.dayOfficer}日·${dutyProfile.keyword}`);
      addFactor(
        'almanac', `建除「${calendar.dayOfficer}」值日`,
        dutyScore, dutyScore > 0 ? 'positive' : dutyScore < 0 ? 'caution' : 'neutral',
        dutyProfile.detail,
      );
    }

    const twelveScore = TWELVE_STAR_ZERO_SCORE[calendar.twelveStar] ?? 0;
    calDelta += twelveScore;
    if (HUANGDAO_STARS.has(calendar.twelveStar)) {
      applyEffect(state, effects.huangdao);
      addFactor('almanac', `十二值神「${calendar.twelveStar}」黄道`, twelveScore, 'positive', '黄道值日气场通达，沟通接洽与出门办事更易顺手。');
    } else if (HEIDAO_STARS.has(calendar.twelveStar)) {
      applyEffect(state, effects.heidao);
      addFactor('almanac', `十二值神「${calendar.twelveStar}」黑道`, twelveScore, 'caution', '黑道值日主琐事偏多，重在留足缓冲、减少情绪摩擦。');
    }

    if (calendar.twentyEightStarLuck === '吉') {
      calDelta += 1.8;
      applyEffect(state, effects.auspiciousMansion);
      addFactor(
        'almanac', `星宿「${calendar.twentyEightStar}宿」吉度`,
        1.8, 'positive',
        `二十八宿「${calendar.twentyEightStar}宿」值日偏吉，日常出行与推进事务较平顺。`,
      );
    } else if (calendar.twentyEightStarLuck === '凶') {
      calDelta -= 2.1;
      applyEffect(state, effects.inauspiciousMansion);
      addFactor(
        'almanac', `星宿「${calendar.twentyEightStar}宿」提醒`,
        -2.1, 'caution',
        `「${calendar.twentyEightStar}宿」值日，重大开工或远行宜提前核对天气与行程细节。`,
      );
    }

    const goodGodCount = calendar.goodGods?.length ?? 0;
    const goodGodNet = clampRange((goodGodCount - 1.56) * 1.2, -2.5, 3.8);
    calDelta += goodGodNet;
    if (goodGodCount >= 3) {
      applyEffect(state, effects.gatheringOfGods);
      addFactor(
        'almanac', `吉神聚会（${calendar.goodGods!.slice(0, 3).join('、')}）`,
        Math.round(goodGodNet * 10) / 10, 'positive',
        '正统吉神照临，做事较易遇顺风助力或良性沟通。',
      );
    }

    const dayBranch = calendar.ganzhi.day[1] ?? '子';
    const monthBranch = calendar.ganzhi.month[1] ?? '寅';
    const dmRel = scoreDayMonthBranchRelation(dayBranch, monthBranch);
    const dedupeDayMonthClash = officerClean === '破' && dmRel.delta < 0;
    const effectiveDmDelta = dedupeDayMonthClash ? 0 : dmRel.delta;
    calDelta += effectiveDmDelta;
    if (dmRel.relationLabel) {
      addFactor(
        'almanac', `岁时月建「${dmRel.relationLabel}${dedupeDayMonthClash ? '（归并破日计）' : ''}」`,
        effectiveDmDelta, dedupeDayMonthClash ? 'neutral' : dmRel.delta > 0 ? 'positive' : 'caution',
        dmRel.delta > 0
          ? '日支与当月节令地支相合相助，顺势推进更容易拿结果。'
          : '日支受月令相冲（月破气机，不与破日重复扣分），重大签约与变轨宜缓行。',
      );
    }

    calDelta += scorePillarFlow(calendar.ganzhi.day, 1.0);
    calDelta += scoreNayinRelation(calendar.ganzhi.day, calendar.ganzhi.month, 0.9);

    calDelta += TABOO_MEAN_OFFSET;
    const tabooGods = calendar.gods.filter((g) => g.luck === '凶' && Object.hasOwn(TABOO_PENALTY, g.name));
    if (tabooGods.length > 0) {
      const scoredTaboos = officerClean === '破' ? tabooGods.filter((g) => g.name !== '月破') : tabooGods;
      const penalty = scoredTaboos.length
        ? Math.max(-7.5, scoredTaboos.reduce((sum, g) => sum + (TABOO_PENALTY[g.name] ?? -2.0), 0))
        : 0;
      calDelta += penalty;
      if (scoredTaboos.length > 0) applyEffect(state, effects.taboos);
      addFactor(
        'almanac', `民俗神煞提示（${tabooGods.map((g) => g.name).join('、')}${scoredTaboos.length < tabooGods.length ? '·月破归并破日不重扣' : ''}）`,
        penalty, penalty < 0 ? 'caution' : 'neutral',
        '传统择日避忌临日，重大签约、大额支出或搬迁事宜建议谨慎或延后。',
      );
    }

  } else if (scope === 'monthly') {
    const monthCal = scoreMonthVsYearGanZhi(calendar.ganzhi.month, calendar.ganzhi.year);
    const contribution = monthCal.delta * 0.55;
    calDelta += contribution;
    if (monthCal.tags.length > 0) {
      addFactor(
        'almanac', `流月气机「${monthCal.tags[0]}」`,
        Math.round(contribution * 10) / 10, contribution > 0 ? 'positive' : contribution < 0 ? 'caution' : 'neutral',
        `流月干支与太岁关系：${monthCal.tags.join('、')}。`,
      );
    }

  } else {
    calDelta += scorePillarFlow(calendar.ganzhi.year, 1.3);
    calDelta += scoreYearlyNayinHarmony(calendar.ganzhi.year);
  }
  if (scope !== 'daily') {
    const timeline = scope === 'monthly' ? monthlyDays : yearlyMonths;
    if (timeline?.length) {
      let good = 0, bad = 0;
      for (const item of timeline) {
        if ('rating' in item) {
          if (item.rating === '优选') good++;
          if (item.rating === '慎用') bad++;
        } else {
          if (item.trend === '旺') good++;
          if (item.trend === '谨') bad++;
        }
      }
      const profile = reference.longPeriods[scope];
      const offset = clampRange((good - bad - profile.bias) * profile.weight, -profile.cap, profile.cap);
      calDelta += offset;
      const band = offset > 0 && good >= profile.fav ? 'good' : offset < 0 && bad >= profile.caut ? 'bad' : 'neutral';
      const copy = profile[band], values = { good, bad, total: timeline.length };
      if ('dims' in copy) {
        pushDimPolar(copy.dims, 0.75);
        addDimReason(copy.dim as DimId, 4, fillTemplate(copy.reason, values), copy.tip);
      }
      addFactor(profile.category as 'almanac' | 'bazi', fillTemplate(copy.label, values), Math.round(offset * 10) / 10,
        offset > 0 ? 'positive' : offset < 0 ? 'caution' : 'neutral', fillTemplate(copy.detail, values));
    }
  }
  state.totalDelta += calDelta;
  activeSigmas.push(scope === 'daily' ? 6.2 : scope === 'monthly' ? 4.8 : 4);

  // 干支五行天然五维极化（保证任意模式/周期都有明确生活侧重）
  const activeGzForPolar =
    scope === 'daily' ? calendar.ganzhi.day : scope === 'monthly' ? calendar.ganzhi.month : calendar.ganzhi.year;
  const activeBranchEl = getBranchWuxing(activeGzForPolar[1] ?? '子');
  const activeStemEl = getStemWuxing(activeGzForPolar[0] ?? '甲');
  const elDimMap: Record<string, DimId> = reference.elDimMap as Record<string, DimId>;
  pushDimPolar({ [elDimMap[activeBranchEl] ?? 'career']: 3.0 }, 1.0);
  pushDimPolar({ [elDimMap[activeStemEl] ?? 'decision']: 2.0 }, 1.0);
  return { officerClean, dutyProfile };
}
