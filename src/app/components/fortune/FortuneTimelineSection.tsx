import * as React from 'react';
import type { FortuneScope } from '../../../systems/fortune/types';
import type { DayPeriodSlice, SevenDayBarPoint } from '../../../systems/fortune/scenarios';
import type { FortuneRhythmCard } from '../../../systems/fortune/reading-flow';
import type { FortuneCalculatedData } from '../../hooks/fortune-cache';
import { Badge, Card, CollapsibleSection } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { WEEKDAY_HEADERS, trendBadgeCls, trendBadgeVariant } from '../../../web/workspace/fortune-storage';

export interface FortuneTimelineSectionProps {
  scope: FortuneScope;
  fortuneData: FortuneCalculatedData;
  dayPeriods: readonly DayPeriodSlice[];
  sevenDayBars: readonly SevenDayBarPoint[];
  weeklyRhythm: readonly FortuneRhythmCard[];
  todayStr: string;
  hiddenOnMobile: boolean;
  className?: string;
  monthDayFilter: 'all' | '优选' | '慎用';
  onChangeMonthDayFilter: (filter: 'all' | '优选' | '慎用') => void;
  onSelectDay: (year: number, month: number, day: number) => void;
  onSelectMonth: (year: number, month: number) => void;
}

const heading = 'm-0 text-[16px] font-semibold tracking-[-0.015em] text-foreground';
const subheading = 'm-0 text-[14px] font-semibold text-foreground';
const divider = 'border-t border-border pt-3.5';
const tile = 'rounded-[10px] border border-border bg-popover';
const clickable = 'cursor-pointer text-left transition-colors hover:border-border-contrast hover:bg-accent';
const barTone = { good: 'bg-(--success-text)', caution: 'bg-secondary', steady: 'bg-primary-strong/70' };
const activeTile = 'border-primary/45 bg-accent';
const hourInfo = { 吉: ['顺', '宜办要事'], 慎: ['缓', '重要先缓'], 平: ['稳', '照常推进'] };
const dayInfo = { 优选: ['推荐', '状态偏顺'], 慎用: ['宜缓', '少做重决定'], 平稳: ['平稳', '节奏平稳'] };

function TimelineHeading({ title, hint, minor }: { title: string; hint?: React.ReactNode; minor?: boolean }) {
  const Tag = minor ? 'h3' : 'h2';
  return <div className="flex flex-wrap items-center justify-between gap-2">
    <Tag className={minor ? subheading : heading}>{title}</Tag>
    {typeof hint === 'string' ? <span className="text-[11px] text-muted-foreground">{hint}</span> : hint}
  </div>;
}

function ScoreBar({ score, tone, label, subtitle, title, current, onClick, narrow, badge }: {
  score: number; tone: keyof typeof barTone; label: string; subtitle: string; title: string;
  current?: boolean; onClick: () => void; narrow?: boolean; badge?: string;
}) {
  const height = Math.round(22 + Math.max(0, Math.min(1, (score - 40) / 56)) * 78);
  return <button type="button" onClick={onClick} title={title} className={cn(
    tile, clickable, 'flex flex-col items-center gap-1 px-1.5 py-2 text-center', current && activeTile,
  )}>
    <span className="font-mono text-[11px] font-semibold text-foreground tabular-nums">{score}</span>
    <div className={cn('flex w-full items-end justify-center px-1', narrow ? 'h-12' : 'h-13.5')}>
      <div className={cn('w-full rounded-t-[4px] transition-all', narrow ? 'max-w-4' : 'max-w-5', barTone[tone])}
        style={{ height: `${height}%` }} />
    </div>
    <strong className="text-[11px] font-semibold leading-tight text-foreground">{label}</strong>
    <span className="text-[11px] leading-none text-muted-foreground">{subtitle}</span>
    {badge && <Badge variant={tone === 'good' ? 'good' : tone === 'caution' ? 'warn' : 'outline'}
      className="max-w-full truncate px-1.5 py-0 text-[11px] leading-tight">{badge}</Badge>}
  </button>;
}

export function FortuneTimelineSection(props: FortuneTimelineSectionProps) {
  const { scope, fortuneData, hiddenOnMobile, className } = props;
  const timeline = fortuneData.timeline;
  return <Card data-testid="fortune-timeline-card"
    className={cn('@container grid gap-4 p-4 sm:p-5', hiddenOnMobile && 'hidden min-[680px]:grid', className)}>
    {scope === 'daily' && <DailyTimeline {...props} />}
    {scope === 'monthly' && timeline.days && <MonthlyTimeline {...props} days={timeline.days} />}
    {scope === 'yearly' && timeline.months && <YearlyTimeline {...props} months={timeline.months} />}
  </Card>;
}

function DailyTimeline({ fortuneData: { timeline: { hours } }, dayPeriods, sevenDayBars, onSelectDay }: FortuneTimelineSectionProps) {
  return <>
    {dayPeriods.length > 0 && <section className="grid gap-2">
      <TimelineHeading title="今日早午晚节律" />
      <div className="grid grid-cols-1 gap-2 @[520px]:grid-cols-3">
        {dayPeriods.map((period) => <div key={period.key} className="grid gap-2 rounded-xl border border-border bg-popover p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-1.5">
              <strong className="text-[13px] font-semibold text-foreground">{period.label}</strong>
              <span className="font-mono text-[11px] text-muted-foreground">{period.range}</span>
            </div>
            <Badge variant={trendBadgeVariant(period.status)}>{period.status} · {period.score}</Badge>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className={cn('h-full rounded-full transition-all', period.tone === 'good' ? barTone.good
              : period.tone === 'caution' ? barTone.caution : 'bg-primary-strong')} style={{ width: `${period.score}%` }} />
          </div>
          <div className="text-pretty text-xs leading-[1.5] text-content-secondary">
            <strong className="font-semibold text-foreground">{period.highlightHour}</strong>
            <span aria-hidden="true" className="mx-1 text-muted-foreground">·</span>{period.summary}
          </div>
        </div>)}
      </div>
    </section>}
    {sevenDayBars.length > 0 && <section className={cn('grid gap-2', divider)}>
      <TimelineHeading minor title="未来 7 天走势" />
      <div className="grid grid-cols-7 gap-1 @[460px]:gap-2">
        {sevenDayBars.map((point) => <ScoreBar key={point.dateKey} score={point.score}
          tone={point.tone === 'good' || point.tone === 'caution' ? point.tone : 'steady'}
          label={point.title} subtitle={point.dateLabel} badge={point.status}
          title={`${point.dateLabel} · ${point.tag}（${point.score}分）`} onClick={() => onSelectDay(point.year, point.month, point.day)} />)}
      </div>
    </section>}
    {hours && <CollapsibleSection title="全天分时段参考"
      meta={`偏顺 ${hours.filter((hour) => hour.rating === '吉').length} · 宜缓 ${hours.filter((hour) => hour.rating === '慎').length}`}
      expandLabel="展开全天" collapseLabel="收起" className="border-t border-border pt-2.5">
      <div className="grid grid-cols-2 gap-1.5 @[420px]:grid-cols-3 @[620px]:grid-cols-6">
        {hours.map(({ name, range, rating }, index) => {
          const trailing = index === hours.length - 1 && hours.length % 2 === 1;
          const [label, text] = hourInfo[rating as keyof typeof hourInfo] ?? hourInfo.平;
          return <div key={name} className={cn(tile, 'grid gap-1 px-2.5 py-2 whitespace-nowrap',
            trailing && 'col-span-full flex items-center justify-between gap-2', rating === '吉' && 'border-(--success-text)/30')}>
            <div className="flex items-center justify-between gap-1">
              <strong className="font-mono text-[11px] font-semibold text-foreground">{range.replace('-', '–')}</strong>
              {trailing && <span className="text-[11px] text-muted-foreground">{name}</span>}
              {!trailing && <TrendLabel tone={rating}>{label}</TrendLabel>}
            </div>
            <div className="flex items-center justify-between gap-1 text-[11px]">
              {!trailing && <span className="text-muted-foreground">{name}</span>}
              <span className="text-content-secondary">{text}</span>
              {trailing && <TrendLabel tone={rating}>{label}</TrendLabel>}
            </div>
          </div>;
        })}
      </div>
    </CollapsibleSection>}
  </>;
}

function TrendLabel({ tone, children }: { tone: Parameters<typeof trendBadgeCls>[0]; children: React.ReactNode }) {
  return <span className={cn('shrink-0 rounded-full border px-1.5 py-0.5 text-[11px] font-semibold leading-none', trendBadgeCls(tone))}>{children}</span>;
}

type Timeline = FortuneCalculatedData['timeline'];
function MonthlyTimeline({ days, weeklyRhythm, monthDayFilter, onChangeMonthDayFilter, todayStr, onSelectDay }:
  FortuneTimelineSectionProps & { days: NonNullable<Timeline['days']> }) {
  const all = monthDayFilter === 'all';
  const visible = all ? days : days.filter(({ rating }) => rating === monthDayFilter);
  const leading = all ? ((days[0]?.weekdayIndex ?? 1) + 6) % 7 : 0;
  const filters = [['all', '全部'], ['优选', '推荐'], ['慎用', '宜缓']] as const;
  const countByRating = new Map<string, number>();
  for (const { rating } of days) countByRating.set(rating, (countByRating.get(rating) ?? 0) + 1);

  return <>
    {weeklyRhythm.length > 0 && <section className="grid gap-2">
      <TimelineHeading title="本月分周节奏" />
      <div className="grid grid-cols-2 gap-1.5 @[520px]:grid-cols-5">
        {weeklyRhythm.map((week) => <div key={week.key} className={cn(tile, 'grid gap-1 p-2.5')}>
          <div className="flex items-center justify-between gap-1"><strong className="text-xs font-semibold text-foreground">{week.title}</strong>
            <Badge variant={trendBadgeVariant(week.status as '旺' | '平' | '谨')}>{week.status}</Badge>
          </div>
          <span className="text-[11px] text-muted-foreground">{week.subLabel}</span>
          <span className="text-xs leading-snug text-content-secondary">{week.focus}</span>
        </div>)}
      </div>
    </section>}
    <section className={cn('grid gap-2.5', divider)}>
      <TimelineHeading minor title="本月每日参考" hint={<div className="flex flex-wrap items-center gap-1.5">
        {filters.map(([filter, label]) => <button key={filter} type="button" onClick={() => onChangeMonthDayFilter(filter)}
          className={cn('cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
            monthDayFilter === filter ? 'border-primary/45 bg-accent font-semibold text-accent-foreground' : 'border-border bg-popover text-content-secondary hover:border-border-contrast')}>
          {label}({filter === 'all' ? days.length : countByRating.get(filter) ?? 0})
        </button>)}
      </div>} />
      {all && <div className="hidden grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-muted-foreground md:grid">
        {WEEKDAY_HEADERS.map((weekday) => <span key={weekday} className="py-0.5">周{weekday}</span>)}
      </div>}
      {!visible.length ? <div className="rounded-[10px] border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
        本月暂无「{monthDayFilter === '优选' ? '推荐' : '宜缓'}」日期
      </div> : <div className={cn('grid gap-1.5', all ? 'grid-cols-3 sm:grid-cols-5 md:grid-cols-7' : 'grid-cols-2 sm:grid-cols-4 md:grid-cols-5')}>
        {Array.from({ length: leading }, (_, index) => <div key={index} className="hidden md:block" aria-hidden="true" />)}
        {visible.map(({ date, day, rating, score, lunarDate }) => {
          const today = date === todayStr;
          const [label, text] = dayInfo[rating as keyof typeof dayInfo] ?? dayInfo.平稳;
          return <button key={date} type="button" onClick={() => onSelectDay(Number(date.slice(0, 4)), Number(date.slice(5, 7)), day)}
            className={cn(tile, clickable, 'grid gap-0.5 p-2', today && activeTile)}>
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1">
                <strong className="font-mono text-xs font-semibold text-foreground">{day}日</strong>
                {today && <span className="rounded-[4px] bg-primary-strong px-1 text-[10px] font-semibold text-primary-foreground">今</span>}
              </span>
              <TrendLabel tone={rating}>{label}</TrendLabel>
            </div>
            <span className="truncate text-[11px] font-medium text-content-secondary">{lunarDate}</span>
            <span className="truncate text-[11px] text-muted-foreground">{text} · {score}分</span>
          </button>;
        })}
      </div>}
    </section>
  </>;
}

function YearlyTimeline({ months, todayStr, onSelectMonth }: FortuneTimelineSectionProps & { months: NonNullable<Timeline['months']> }) {
  const entries = months.map((month) => {
    const date = /^(\d{4})-(\d{2})/.exec(month.startDate);
    return {
      ...month, title: date ? `${Number(date[2])}月` : month.jieName,
      current: todayStr >= month.startDate && todayStr <= month.endDate,
      open: () => { if (date) onSelectMonth(Number(date[1]), Number(date[2])); },
    };
  });
  return (
    <section className="grid gap-2">
      <TimelineHeading title="全年各月走势" />
      <div className="grid grid-cols-6 gap-1 @[560px]:grid-cols-12 @[560px]:gap-1.5">
        {entries.map((entry) => <ScoreBar key={entry.monthIndex} label={entry.title} subtitle={entry.jieName}
          tone={entry.trend === '旺' ? 'good' : entry.trend === '谨' ? 'caution' : 'steady'} narrow
          title={`${entry.title}（${entry.jieName}后 · ${entry.score}分）`}
          score={entry.score} current={entry.current} onClick={entry.open} />)}
      </div>
    </section>
  );
}
