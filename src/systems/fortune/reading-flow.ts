import { scoreSingleCalendarDay, type MinimalBaziDayContext } from './timeline';
import copy from './data/reading-flow.json';
import { bestByScore, futureCalendarDays, isAwakeHour } from './reading-windows';
import { fillTemplate } from '../shared/declarative';
import type { DailyHourSlice, FortuneCalendarContext, FortuneDimension, FortuneLuckyElements, FortuneScope, FortuneScoreFactor, MonthlyDaySlice, YearlyMonthSlice } from './types';

export interface FortuneFlowInput {
  scope: FortuneScope;
  mode?: 'personalized' | 'general';
  calendar: Pick<FortuneCalendarContext, 'year' | 'month' | 'day' | 'ganzhi'>;
  baziSummary?: MinimalBaziDayContext | null;
  timelineNatal?: MinimalBaziDayContext;
  overview: {
    overallScore: number;
    overallTier: string;
    headline: string;
    scoreFactors: Array<Omit<FortuneScoreFactor, 'category'> & { category: string }>;
    dimensions: Array<Omit<FortuneDimension, 'id' | 'focused'> & { id: string }>;
    actionGuide: { suitable: string[]; caution: string[]; luckyElements: Pick<FortuneLuckyElements, 'wuxing' | 'colors' | 'directions' | 'hours'> };
  };
  timeline: {
    hours?: Omit<DailyHourSlice, 'tenGod'>[];
    days?: Array<Omit<MonthlyDaySlice, 'weekdayIndex' | 'dayOfficer' | 'twelveStar' | 'tenGod'>>;
    months?: Array<Pick<YearlyMonthSlice, 'generalOnly' | 'monthIndex' | 'jieName' | 'startDate' | 'endDate' | 'span' | 'monthGanZhi' | 'score' | 'trend' | 'note'>>;
  };
}

export interface FortuneActionItem {
  key: string;
  badge: '先' | '辅' | '查';
  tone: 'good' | 'accent' | 'caution';
  title: string;
  detail: string;
}

export interface FortuneKeyWindow {
  key: string;
  label: string;
  range: string;
  tone: 'good' | 'caution';
  usage: string;
}

export interface FortuneRhythmCard {
  key: string;
  dateKey?: string;
  title: string;
  subLabel: string;
  status: string;
  tone: 'good' | 'neutral' | 'caution';
  focus: string;
}

export interface FortuneDecisionFlow {
  actionTitle: string;
  actions: FortuneActionItem[];
  windowsTitle: string;
  keyWindows: FortuneKeyWindow[];
  rhythmTitle: string;
  rhythmCards: FortuneRhythmCard[];
  evidenceGroups: {
    support: Array<{ label: string; detail: string }>;
    caution: Array<{ label: string; detail: string }>;
  };
}

function dedupePhrase(text: string, blocked: string[]): string {
  const cleaned = text.trim();
  if (!cleaned) return '';
  for (const b of blocked) {
    const ref = b.trim();
    if (ref && ref.length >= 6 && (cleaned === ref || cleaned.includes(ref))) {
      return '';
    }
  }
  return cleaned;
}

function buildWindowRuns(
  hours: NonNullable<FortuneFlowInput['timeline']['hours']>,
): FortuneKeyWindow[] {
  const windows: FortuneKeyWindow[] = [];
  let startIdx = -1;

  for (let i = 0; i <= hours.length; i += 1) {
    const h = hours[i];
    if (h && h.rating === '吉') {
      if (startIdx === -1) startIdx = i;
    } else if (startIdx !== -1) {
      const first = hours[startIdx]!;
      const last = hours[i - 1]!;
      const label = startIdx === i - 1 ? first.name : `${first.name}–${last.name}`;
      const startTime = first.range.split('-')[0] ?? '';
      const endTime = last.range.split('-')[1] ?? '';
      const range = startTime && endTime ? `${startTime}–${endTime}` : first.range;
      const usage =
        windows.length === 0
          ? `适合谈核心事务、敲定沟通与重点交付（${first.twelveStar}临位）`
          : `处理协作收尾与日常推进（${first.note || '气场顺畅'}）`;
      windows.push({
        key: `good-${first.name}-${last.name}`,
        label,
        range,
        tone: 'good',
        usage,
      });
      startIdx = -1;
    }
  }
  return windows;
}

function buildDailyWindows(
  hours: NonNullable<FortuneFlowInput['timeline']['hours']>,
): FortuneKeyWindow[] {
  // 优先筛选白天/晚间清醒时段（07:00-23:00）的吉时与慎时，不拿半夜 01:00 凑数
  const awakeHours = hours.filter((h) => isAwakeHour(h.range));
  const awakeRuns = buildWindowRuns(awakeHours);
  const allRuns = awakeRuns.length > 0 ? awakeRuns : buildWindowRuns(hours);
  const topGood = allRuns.slice(0, 2);

  const cautionHour =
    awakeHours.find((h) => h.rating === '慎') ??
    hours.find((h) => h.rating === '慎');
  if (cautionHour) {
    topGood.push({
      key: `caution-${cautionHour.name}`,
      label: `留意 ${cautionHour.name}`,
      range: cautionHour.range,
      tone: 'caution',
      usage: cautionHour.note || `${cautionHour.twelveStar}值时，重要决定先缓一拍`,
    });
  }
  return topGood;
}

function buildMonthlyWindows(
  days: NonNullable<FortuneFlowInput['timeline']['days']>,
): FortuneKeyWindow[] {
  const good = days.filter(({ rating }) => rating === '优选').sort((a, b) => b.score - a.score).slice(0, 2);
  const caution = bestByScore(days.filter(({ rating }) => rating === '慎用'), ({ score }) => -score);
  const windows: FortuneKeyWindow[] = good.map(({ day, weekday, lunarDate, score, tag }, index) => ({
    key: `m-good-${index + 1}`, label: `${day}日（${weekday}）`, range: `${lunarDate} · ${score}分`, tone: 'good',
    usage: index ? copy.monthSecondary : tag ? fillTemplate(copy.monthPrimary, { tag }) : copy.monthGood,
  }));
  if (caution) windows.push({
    key: 'm-caution', label: `留意 ${caution.day}日（${caution.weekday}）`,
    range: `${caution.lunarDate} · ${caution.score}分`, tone: 'caution',
    usage: caution.tag ? `${caution.tag}，${copy.monthCaution}` : copy.monthCaution,
  });
  return windows;
}

function buildYearlyWindows(months: NonNullable<FortuneFlowInput['timeline']['months']>): FortuneKeyWindow[] {
  const format = (month: typeof months[number], tone: FortuneKeyWindow['tone']): FortuneKeyWindow => ({
    key: `y-${tone}-${month.monthIndex}`, label: `${tone === 'caution' ? '留意 ' : ''}${month.jieName} · ${month.monthGanZhi}月`,
    range: month.span, tone,
    usage: month.note || (tone === 'good' ? copy.yearGood : copy.yearCaution),
  });
  const strongest = months.filter(({ trend }) => trend === '旺').sort((a, b) => b.score - a.score).slice(0, 2);
  const weakest = bestByScore(months.filter(({ trend }) => trend === '谨'), ({ score }) => -score);
  return [...strongest.map((month) => format(month, 'good')), ...(weakest ? [format(weakest, 'caution')] : [])];
}

/**
 * 同步推算自基准日次日起未来 7 天的逐日节律（复用统一单日评分模型，口径与月历完全一致）。
 */
export function computeSevenDayRhythm(
  year: number,
  month: number,
  day: number,
  baziSummary?: FortuneFlowInput['baziSummary'],
): FortuneRhythmCard[] {
  return futureCalendarDays(year, month, day, 7).map(({ y, m, d, dateKey, weekday, title }) => {
    const card = { key: dateKey, dateKey, title, subLabel: `${m}/${d} · ${weekday}` };
    try {
      const scored = scoreSingleCalendarDay(y, m, d, baziSummary);
      const tone = scored.rating === '优选' ? 'good' : scored.rating === '慎用' ? 'caution' : 'neutral';
      const tag = tone === 'neutral' ? `${scored.dayOfficer}日` : scored.tag;
      return { ...card, status: copy.status[tone], tone, focus: `${scored.dayGanZhi} · ${tag}（${scored.score}分），${copy.dayFocus[tone]}` };
    } catch {
      return { ...card, status: '缺资料', tone: 'neutral', focus: '该日历法资料无法计算，未评级。' };
    }
  });
}

function buildWeeklyRhythm(
  days: NonNullable<FortuneFlowInput['timeline']['days']>,
): FortuneRhythmCard[] {
  const cards: FortuneRhythmCard[] = [];
  for (let start = 0; start < days.length; start += 7) {
    const chunk = days.slice(start, start + 7).filter(d => !d.generalOnly);
    if (!chunk.length) continue;
    const weekNum = Math.floor(start / 7) + 1;
    const first = chunk[0]!;
    const last = chunk[chunk.length - 1]!;
    const avg = Math.round(chunk.reduce((s, d) => s + d.score, 0) / chunk.length);
    const goodCount = chunk.filter((d) => d.rating === '优选').length;
    const cautionCount = chunk.filter((d) => d.rating === '慎用').length;
    const tone = avg >= 77 || (goodCount >= 2 && !cautionCount) ? 'good' : avg < 64 || cautionCount >= 2 ? 'caution' : 'neutral';
    const focus = tone === 'caution'
      ? (cautionCount ? fillTemplate(copy.weekFocus.caution, { count: cautionCount }) : copy.weekFocus.neutral)
      : tone === 'good'
        ? (goodCount ? fillTemplate(copy.weekFocus.good, { count: goodCount }) : copy.weekFocus.neutral)
        : goodCount && cautionCount
          ? `含 ${goodCount} 个优选日与 ${cautionCount} 个慎用日，择优推进、慎日复核`
          : goodCount ? fillTemplate(copy.weekFocus.good, { count: goodCount })
            : cautionCount ? fillTemplate(copy.weekFocus.caution, { count: cautionCount }) : copy.weekFocus.neutral;
    cards.push({ key: `week-${weekNum}`, title: `第 ${weekNum} 周`, subLabel: `${first.day}日–${last.day}日 · 均分${avg}`,
      status: copy.status[tone], tone, focus });
  }
  return cards;
}

function buildSeasonalRhythm(
  months: NonNullable<FortuneFlowInput['timeline']['months']>,
): FortuneRhythmCard[] {
  return copy.seasons.map((title, index) => ({ title, slice: months.slice(index * 3, index * 3 + 3).filter(m => !m.generalOnly) }))
    .filter((b) => b.slice.length > 0)
    .map((b, idx) => {
      const avg = Math.round(b.slice.reduce((s, m) => s + m.score, 0) / b.slice.length);
      const peak = bestByScore(b.slice, ({ score }) => score)!;
      const tone: FortuneRhythmCard['tone'] = avg >= 77 ? 'good' : avg < 64 ? 'caution' : 'neutral';
      const status = copy.status[tone];
      return {
        key: `season-${idx}`,
        title: b.title,
        subLabel: `${b.slice.map((m) => m.jieName).join('·')} · 均分${avg}`,
        status,
        tone,
        focus: `${peak.jieName}月（${peak.monthGanZhi}）相对突出：${peak.note}`,
      };
    });
}

export function buildFortuneDecisionFlow(
  data: FortuneFlowInput,
  options: { isCurrentTarget: boolean },
): FortuneDecisionFlow {
  const { scope, overview, timeline, calendar, baziSummary } = data;
  const text = copy[scope];
  const titleIndex = options.isCurrentTarget ? 0 : 1;

  const dimsSorted = [...overview.dimensions].sort((a, b) => b.score - a.score);
  const topDim = dimsSorted[0];
  const lowDim = dimsSorted[dimsSorted.length - 1];
  const blockedPhrases = [overview.headline];

  // 关键窗口先算出，方便行动建议精准引用清醒时段
  const keyWindows = {
    daily: () => buildDailyWindows(timeline.hours?.filter(sample => !sample.generalOnly) ?? []),
    monthly: () => buildMonthlyWindows(timeline.days?.filter(sample => !sample.generalOnly) ?? []),
    yearly: () => buildYearlyWindows(timeline.months?.filter(sample => !sample.generalOnly) ?? []),
  }[scope]();

  const joinPhrases = (parts: ReadonlyArray<string | false | undefined>) => parts
    .map((part) => part ? part.trim().replace(/[。；;]+$/u, '') : '').filter(Boolean).join('；');
  const { actionGuide, scoreFactors, overallTier } = overview;
  const act = copy.actions;
  const action = ({ key, badge, tone }: typeof act[keyof typeof act], title: string, detail: string): FortuneActionItem =>
    ({ key, badge: badge as FortuneActionItem['badge'], tone: tone as FortuneActionItem['tone'], title, detail });
  const plan = (rule: typeof act.first, dim: typeof topDim, window: string | undefined, options: readonly string[]) => {
    const tip = dedupePhrase(dim?.actionTip ?? '', blockedPhrases);
    const advice = options.slice(0, 2).join('、');
    const detail = joinPhrases([tip, window, advice && (!tip || !advice.includes(tip)) && rule.preamble + advice]);
    const title = dim ? fillTemplate(rule.title, { label: dim.label }) : rule.emptyTitle;
    return action(rule, title, detail || fillTemplate(rule.fallback, { tier: overallTier }));
  };

  const primary = keyWindows.find(({ tone }) => tone === 'good');
  const firstItem = plan(act.first, topDim, primary ? `借 ${primary.label}（${primary.range}）推进` : '', actionGuide.suitable);
  blockedPhrases.push(firstItem.detail);
  const colors = actionGuide.luckyElements.colors.slice(0, 2).join('/');
  const dirs = actionGuide.luckyElements.directions.slice(0, 2).join('/');
  const supportFactor = scoreFactors.find(({ sentiment }) => sentiment === 'positive');
  const secondItem = action(act.support, act.support.title, joinPhrases([
    [colors && `穿戴/桌面点缀${colors}`, dirs && `工位或约谈朝向${dirs}方`].filter(Boolean).join('，'),
    supportFactor ? `${supportFactor.label}加持，重要沟通宜主动先声对齐` : '分段专注推进，减少多线切换损耗',
  ]) || act.support.fallback);
  blockedPhrases.push(secondItem.detail);
  const cautionWin = keyWindows.find(({ tone }) => tone === 'caution');
  const cautionFactor = scoreFactors.find(({ sentiment }) => sentiment === 'caution');
  const cautionMessage = cautionWin ? `${cautionWin.label}少做重大承诺` : cautionFactor?.label ? `留意${cautionFactor.label}` : '';
  const checkItem = plan(act.check, lowDim, cautionMessage, actionGuide.caution);

  // 后续节奏
  const rhythmCards = {
    daily: () => computeSevenDayRhythm(calendar.year, calendar.month, calendar.day, data.timelineNatal ?? baziSummary),
    monthly: () => buildWeeklyRhythm(timeline.days ?? []),
    yearly: () => buildSeasonalRhythm(timeline.months ?? []),
  }[scope]();
  const support = overview.scoreFactors
    .filter(({ sentiment, impact }) => sentiment === 'positive' || (sentiment === 'neutral' && impact > 0))
    .slice(0, 4).map(({ label, detail }) => ({ label, detail }));
  const caution = overview.scoreFactors
    .filter(({ sentiment, impact }) => sentiment === 'caution' || impact < 0)
    .slice(0, 4).map(({ label, detail }) => ({ label, detail }));

  return {
    actionTitle: text.action[titleIndex],
    actions: [firstItem, secondItem, checkItem],
    windowsTitle: text.windows,
    keyWindows,
    rhythmTitle: text.rhythm[titleIndex],
    rhythmCards,
    evidenceGroups: {
      support:
        support.length > 0
          ? support
          : [{ label: `${calendar.ganzhi.day}岁时底色`, detail: '当日干支气势平稳，无明显偏倚。' }],
      caution:
        caution.length > 0
          ? caution
          : [{ ...copy.cautionEvidence }],
    },
  };
}
