import scenariosData from './data/scenarios.json';
import { normalizeDayOfficer } from './calibration';
import { normalizeZiweiPalaceName } from '../ziwei/palace-utils';
import { pickSeeded } from './seed';
import { scoreSingleCalendarDay, type MinimalBaziDayContext } from './timeline';
import { remember } from './cache';
import { indexBy } from '../shared/declarative';
import type { DailyHourSlice, FortuneCalendarContext, FortuneDimension, FortuneOverview, FortuneQimenSummary, FortuneScope, MonthlyDaySlice, YearlyMonthSlice } from './types';
import { bestByScore, futureCalendarDays, isAwakeHour } from './reading-windows';

export type ScenarioKey = FortuneDimension['id'];
type DateKey = { year: number; month: number; day: number; dateKey: string };
type ScenarioTone = 'good' | 'neutral' | 'caution';
export interface ScenarioBestTiming {
  label: string;
  subLabel: string;
  jumpDate?: { scope: 'daily' | 'monthly'; year: number; month: number; day?: number };
}
export interface ScenarioRescheduleTip extends Omit<ScenarioDayPick, 'tag'> { reason: string }

export interface FortuneScenarioVerdict {
  key: ScenarioKey;
  label: string;
  score: number;
  verdict: '推荐推进' | '稳妥可行' | '建议缓行';
  tone: ScenarioTone;
  isPrimary: boolean;
  reason: string;
  doTip: string;
  avoidTip: string;
  checkTip: string;
  bestTiming?: ScenarioBestTiming;
  rescheduleTip?: ScenarioRescheduleTip;
}

export interface ScenarioDayPick extends DateKey {
  label: string;
  score: number;
  tag: string;
}

export interface ScenarioDayFinderResult {
  bestDays: ScenarioDayPick[];
  avoidDay?: ScenarioDayPick;
}

export interface DayPeriodSlice {
  key: 'morning' | 'afternoon' | 'evening';
  label: string;
  range: string;
  score: number;
  status: '旺' | '平' | '谨';
  tone: ScenarioTone;
  highlightHour: string;
  summary: string;
}

export interface SevenDayBarPoint extends DateKey {
  title: string;
  dateLabel: string;
  dayGanZhi: string;
  score: number;
  status: '偏顺' | '平稳' | '宜稳';
  tone: ScenarioTone;
  tag: string;
}

type ScenarioDimension = Pick<FortuneDimension, 'label' | 'score' | 'trend' | 'highlight' | 'actionTip' | 'summary'> & { id: string };
export interface ScenarioInputData {
  scope: FortuneScope;
  calendar: Pick<FortuneCalendarContext, 'year' | 'month' | 'day' | 'dayOfficer' | 'ganzhi'>;
  qimenSummary?: FortuneQimenSummary | null;
  baziSummary?: MinimalBaziDayContext | null;
  overview: Pick<FortuneOverview, 'overallScore'> & {
    dimensions: readonly ScenarioDimension[];
    actionGuide: { suitable: readonly string[]; caution: readonly string[] };
  };
  timeline: {
    hours?: readonly DailyHourSlice[];
    days?: ReadonlyArray<Omit<MonthlyDaySlice, 'weekdayIndex'>>;
    months?: ReadonlyArray<Omit<YearlyMonthSlice, 'sampleTime' | 'wuyunQiStep' | 'wuyunQiRelation' | 'ziweiLunarDate' | 'ziweiMutagens'>>;
  };
}

const order = scenariosData.order as ScenarioKey[];
const meta = indexBy(order.map((key) => ({
  key,
  ...scenariosData[key],
  preferredPalaceKeys: new Set(scenariosData[key].preferredPalaces.map(normalizeZiweiPalaceName)),
})), ({ key }) => key);
const verdicts = scenariosData.scoreVerdicts as Array<Pick<FortuneScenarioVerdict, 'tone' | 'verdict'> & { min: number }>;

function dayReason(rating: MonthlyDaySlice['rating'], key?: ScenarioKey) {
  const copy = scenariosData.dayCopy;
  return rating === '优选' ? copy.good[key ?? 'general'] : rating === '慎用' ? copy.caution : copy.neutral;
}

type ScoredCalendarDay = ReturnType<typeof scoreSingleCalendarDay>;
type ScoreDay = (year: number, month: number, day: number) => ScoredCalendarDay | null;

function pickScenarioBestHour(key: ScenarioKey, hours: readonly DailyHourSlice[]): ScenarioBestTiming | undefined {
  const { preferredTenGods } = meta.get(key)!;
  const awake = hours.filter(({ range }) => isAwakeHour(range));
  const best = bestByScore(awake.length ? awake : hours, ({ score, rating, tenGod }) =>
    (score ?? scenariosData.hours[rating].score) + (tenGod && preferredTenGods.includes(tenGod) ? 5 : 0));
  return best && { label: `最佳时段：${best.range.replace('-', '–')}`, subLabel: scenariosData.hours[best.rating].copy };
}

function calendarDayScorer(bazi?: MinimalBaziDayContext | null): ScoreDay {
  return (year, month, day) => {
    try {
      return scoreSingleCalendarDay(year, month, day, bazi);
    } catch {
      return null;
    }
  };
}

/** 扫描未来 N 天，为特定生活场景选出最值得安排的 3 天和最应避开的 1 天 */
export function findBestDaysForScenario(
  key: ScenarioKey,
  year: number,
  month: number,
  day: number,
  bazi?: MinimalBaziDayContext | null,
  days = 14,
): ScenarioDayFinderResult {
  return rankScenarioDays(key, year, month, day, days, calendarDayScorer(bazi));
}

function rankScenarioDays(
  key: ScenarioKey, year: number, month: number, day: number, days: number, scoreDay: ScoreDay,
): ScenarioDayFinderResult {
  const profile = meta.get(key);
  if (!profile) return { bestDays: [] };
  const candidates: Array<{ pick: ScenarioDayPick; weighted: number }> = [];

  for (const { y, m, d, offset, title, weekday } of futureCalendarDays(year, month, day, days)) {
    const evaluated = scoreDay(y, m, d);
    if (!evaluated) continue;
    const officer = normalizeDayOfficer(evaluated.dayOfficer);
    const officerBonus = profile.preferredOfficers.includes(officer) ? 5 : 0;
    const tenGodBonus = evaluated.tenGod && profile.preferredTenGods.includes(evaluated.tenGod) ? 4 : 0;
    const label = offset < 3 ? `${title} ${m}/${d} ${weekday}` : `${m}月${d}日 ${weekday}`;
    candidates.push({
      weighted: evaluated.score + officerBonus + tenGodBonus,
      pick: {
        year: y,
        month: m,
        day: d,
        dateKey: evaluated.date,
        label,
        score: evaluated.score,
        tag: `${scenariosData.dayCopy.tag[evaluated.rating]} · ${dayReason(evaluated.rating, key)}`,
      },
    });
  }

  const byBest = [...candidates].sort((a, b) => b.weighted - a.weighted);
  const avoidCandidate = bestByScore(candidates, ({ weighted }) => -weighted);

  return {
    bestDays: byBest.slice(0, 3).map((x) => x.pick),
    ...(avoidCandidate && avoidCandidate.pick.score < 63 ? { avoidDay: avoidCandidate.pick } : {}),
  };
}

function findRescheduleDay(
  key: ScenarioKey,
  year: number,
  month: number,
  day: number,
  currentScore: number,
  scoreDay: ScoreDay,
): ScenarioRescheduleTip | undefined {
  const found = rankScenarioDays(key, year, month, day, 7, scoreDay);
  const top = found.bestDays[0];
  if (!top || top.score < Math.max(74, currentScore + 5)) return;
  const rating = top.score >= 78 ? '优选' : top.score <= 60 ? '慎用' : '平稳';
  const { tag, ...date } = top;
  return { ...date, reason: dayReason(rating, key) };
}

function adaptCopyForScope(text: string, scope: FortuneScope): string {
  if (scope === 'daily' || !text) return text;
  for (const [from, to] of scenariosData.scopeReplacements) text = text.replace(from, to);
  return text.replace(/今日|今天/g, scenariosData.scopes[scope]);
}

export function buildScenarioVerdicts(input: ScenarioInputData): FortuneScenarioVerdict[] {
  const { scope, calendar, qimenSummary, baziSummary, overview, timeline } = input;
  const dimMap = indexBy(overview.dimensions, ({ id }) => id);

  const primaryKey = overview.dimensions.find(({ highlight }) => highlight === 'best')?.id
    ?? bestByScore(overview.dimensions, ({ score }) => score)?.id ?? 'career';
  const { year, month, day } = calendar;
  const dateSeed = `${scope}:${year}-${month}-${day}:${calendar.ganzhi.day}:${qimenSummary?.zhiShi ?? ''}:${baziSummary?.dayMaster ?? ''}`;
  const scoreDay = calendarDayScorer(baziSummary);
  const scoredDays = new Map<number, ScoredCalendarDay | null>();
  const sharedDayScore: ScoreDay = (year, month, day) =>
    remember(scoredDays, Date.UTC(year, month - 1, day), 7, () => scoreDay(year, month, day));

  return order.map((key, idx) => {
    const profile = meta.get(key)!;
    const dim = dimMap.get(key);
    const score = dim?.score ?? overview.overallScore;
    const { verdict, tone } = verdicts.find(({ min }) => score >= min) ?? verdicts[2];
    const seed = `${dateSeed}:${key}`;

    const rawSummary = (dim?.summary ?? '').replace(/；建议[^。]*。?$/u, '').replace(/。+$/u, '');
    const avoid = tone === 'caution' && (key === 'health' || key === 'decision') && qimenSummary?.avoidDirection;
    const reason = adaptCopyForScope(
      (rawSummary || `${profile.label}${scenariosData.scopes[scope]}处于${verdict}区间`) + (avoid ? `（尽量少往${avoid}方远行或折腾）` : ''),
      scope,
    );
    const pool = profile.variants[tone], algoTip = dim?.actionTip?.trim();
    const useAlgoTip = algoTip && tone === 'good' && !scenariosData.defaultTips.includes(algoTip);
    const doTip = adaptCopyForScope(useAlgoTip ? algoTip : pickSeeded(pool.dos, seed, idx), scope);
    const avoidTip = adaptCopyForScope(pickSeeded(pool.avoids, seed, idx + 3), scope);
    const checkTip = adaptCopyForScope(pickSeeded(pool.checks, seed, idx + 7), scope);
    let bestTiming: ScenarioBestTiming | undefined;
    let rescheduleTip: ScenarioRescheduleTip | undefined;
    if (scope === 'daily') {
      bestTiming = pickScenarioBestHour(key, timeline.hours ?? []);
      if (score < 70) rescheduleTip = findRescheduleDay(key, year, month, day, score, sharedDayScore);
    } else if (scope === 'monthly' && timeline.days?.length) {
      const bestDay = bestByScore(timeline.days, ({ dayOfficer, tenGod, score }) => {
        const officerBonus = profile.preferredOfficers.includes(normalizeDayOfficer(dayOfficer)) ? 4 : 0;
        const tenGodBonus = tenGod && profile.preferredTenGods.includes(tenGod) ? 4 : 0;
        return score + officerBonus + tenGodBonus;
      })!;
      bestTiming = {
        label: `本月最佳：${Number(bestDay.date.slice(5, 7))}月${bestDay.day}日 ${bestDay.weekday}（${bestDay.score}分）`,
        subLabel: dayReason(bestDay.rating, key),
        jumpDate: {
          scope: 'daily',
          year: Number(bestDay.date.slice(0, 4)),
          month: Number(bestDay.date.slice(5, 7)),
          day: bestDay.day,
        },
      };
    } else if (scope === 'yearly' && timeline.months?.length) {
      const bestMonth = bestByScore(timeline.months, ({ tenGod, ziweiPalace, score }) => {
        const tenGodBonus = tenGod && profile.preferredTenGods.includes(tenGod) ? 4 : 0;
        const palaceBonus = ziweiPalace && profile.preferredPalaceKeys.has(normalizeZiweiPalaceName(ziweiPalace)) ? 3 : 0;
        return score + tenGodBonus + palaceBonus;
      })!;
      const ym = /^(\d{4})-(\d{2})/.exec(bestMonth.startDate);
      const monthNumLabel = ym ? `${Number(ym[2])}月` : bestMonth.jieName;
      bestTiming = {
        label: `全年最佳：${monthNumLabel}（${bestMonth.jieName}后 · ${bestMonth.score}分）`,
        subLabel:
          bestMonth.trend === '旺'
            ? `${bestMonth.startDate.slice(5)} ~ ${bestMonth.endDate.slice(5)} · 全年机会最集中的发力月，适合重点推进`
            : `${bestMonth.startDate.slice(5)} ~ ${bestMonth.endDate.slice(5)} · 全年节奏相对较稳的推进月`,
        ...(ym ? { jumpDate: { scope: 'monthly' as const, year: Number(ym[1]), month: Number(ym[2]) } } : {}),
      };
    }

    return {
      key,
      label: profile.label,
      score,
      verdict,
      tone,
      isPrimary: key === primaryKey,
      reason,
      doTip,
      avoidTip,
      checkTip,
      ...(bestTiming ? { bestTiming } : {}),
      ...(rescheduleTip ? { rescheduleTip } : {}),
    };
  });
}

export function buildDayPeriodRhythm(
  hours?: NonNullable<ScenarioInputData['timeline']['hours']>,
): DayPeriodSlice[] {
  if (!hours?.length) return [];

  return scenariosData.dayPeriods.map(({ key, label, range, matchRanges }) => {
    const slice = hours.filter((h) => matchRanges.includes(h.range));
    const scores = slice.map((h) => h.score ?? (h.rating === '吉' ? 80 : h.rating === '平' ? 70 : 56));
    const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 70;
    const status: DayPeriodSlice['status'] = avg >= 77 ? '旺' : avg >= 62 ? '平' : '谨';
    const tone: DayPeriodSlice['tone'] = status === '旺' ? 'good' : status === '谨' ? 'caution' : 'neutral';

    const bestHour = [...slice].sort(
      (a, b) => (b.score ?? (b.rating === '吉' ? 78 : 65)) - (a.score ?? (a.rating === '吉' ? 78 : 65)),
    )[0];
    const cautionHour = slice.find((h) => h.rating === '慎');

    const bestRange = bestHour?.range.replace('-', '–');
    const cautionRange = cautionHour?.range.replace('-', '–');
    const highlightHour =
      tone === 'caution' && cautionRange
        ? `${cautionRange} 宜缓`
        : bestRange
          ? `${bestRange} 最顺`
          : range;

    return { key: key as DayPeriodSlice['key'], label, range, score: avg, status, tone, highlightHour,
      summary: scenariosData.periodSummaries[tone] };
  });
}

export function buildSevenDayBarPoints(
  year: number,
  month: number,
  day: number,
  baziSummary?: MinimalBaziDayContext | null,
): SevenDayBarPoint[] {
  const score = calendarDayScorer(baziSummary);
  return futureCalendarDays(year, month, day, 7).map(({ y, m, d, title, dateKey }) => {
    const scored = score(y, m, d);
    const appearance = scored ? scenariosData.dayAppearance[scored.rating] : { tone: 'neutral', status: '平稳', tag: '平稳' };
    return {
      dateKey: scored?.date ?? dateKey, year: y, month: m, day: d, title, dateLabel: `${m}/${d}`,
      dayGanZhi: scored?.dayGanZhi ?? '', score: scored?.score ?? 68, ...appearance,
      tone: appearance.tone as SevenDayBarPoint['tone'], status: appearance.status as SevenDayBarPoint['status'],
    };
  });
}
