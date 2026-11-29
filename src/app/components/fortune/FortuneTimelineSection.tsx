import * as React from 'react';
import type { FortuneScope } from '../../../systems/fortune/types';
import type { DayPeriodSlice, SevenDayBarPoint } from '../../../systems/fortune/scenarios';
import type { FortuneRhythmCard } from '../../../systems/fortune/reading-flow';
import type { FortuneCalculatedData } from '../../hooks/fortune-cache';
import { Badge, Card, CollapsibleSection } from '../../../components/ui';
import { cn } from '../../../lib/utils';
import { WEEKDAY_HEADERS, trendBadgeCls, trendBadgeVariant } from './fortune-storage';

export interface FortuneTimelineSectionProps {
  scope: FortuneScope;
  fortuneData: FortuneCalculatedData;
  dayPeriods: readonly DayPeriodSlice[];
  sevenDayBars: readonly SevenDayBarPoint[];
  weeklyRhythm: readonly FortuneRhythmCard[];
  todayStr: string;
  hiddenOnMobile: boolean;
  monthDayFilter: 'all' | '优选' | '慎用';
  onChangeMonthDayFilter: (filter: 'all' | '优选' | '慎用') => void;
  onSelectDay: (year: number, month: number, day: number) => void;
  onSelectMonth: (year: number, month: number) => void;
}

function barHeightPct(score: number): number {
  const normalized = Math.max(0, Math.min(1, (score - 40) / 56));
  return Math.round(22 + normalized * 78);
}

export function FortuneTimelineSection({
  scope,
  fortuneData,
  dayPeriods,
  sevenDayBars,
  weeklyRhythm,
  todayStr,
  hiddenOnMobile,
  monthDayFilter,
  onChangeMonthDayFilter,
  onSelectDay,
  onSelectMonth,
}: FortuneTimelineSectionProps) {
  return (
    <Card
      data-testid="fortune-timeline-card"
      className={cn('grid gap-3.5 bg-[var(--surface-base)] p-3 sm:gap-4 sm:p-5', hiddenOnMobile && 'hidden min-[680px]:grid')}
    >
      {/* 日运：早 / 午 / 晚三段能量 + 未来 7 天柱状走势图 + 可折叠十三时辰 */}
      {scope === 'daily' ? (
        <>
          {dayPeriods.length > 0 ? (
            <div className="grid gap-2">
              <h2 className="m-0 text-[14.5px] font-black text-[var(--text-strong)]">
                今日早午晚节律
              </h2>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {dayPeriods.map((period) => {
                  const barColor =
                    period.tone === 'good'
                      ? 'bg-[var(--success-text)]'
                      : period.tone === 'caution'
                        ? 'bg-[var(--secondary)]'
                        : 'bg-[var(--accent-strong)]';
                  return (
                    <div
                      key={period.key}
                      className="grid gap-1.5 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-baseline gap-1.5">
                          <strong className="text-[13px] font-bold text-[var(--text-strong)]">
                            {period.label}
                          </strong>
                          <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                            {period.range}
                          </span>
                        </div>
                        <Badge variant={trendBadgeVariant(period.status)}>
                          {period.status} · {period.score}
                        </Badge>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-soft)]">
                        <div
                          className={cn('h-full rounded-full transition-all duration-300', barColor)}
                          style={{ width: `${period.score}%` }}
                        />
                      </div>
                      <div className="text-[11.5px] leading-snug text-[var(--text-secondary)] [text-wrap:pretty]">
                        <strong className="text-[var(--text-strong)]">{period.highlightHour}</strong>
                        <span className="mx-1 text-[var(--text-muted)]" aria-hidden="true">·</span>
                        <span>{period.summary}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {sevenDayBars.length > 0 ? (
            <div className="grid gap-2 border-t border-[var(--border-soft)] pt-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="m-0 text-[13.5px] font-extrabold text-[var(--text-strong)]">
                  未来 7 天走势
                </h3>
                <span className="text-[11px] text-[var(--text-muted)]">点击柱条可切到当日</span>
              </div>
              <div className="grid grid-cols-7 gap-1 sm:gap-2">
                {sevenDayBars.map((pt) => {
                  const barCls =
                    pt.tone === 'good'
                      ? 'bg-[var(--success-text)]'
                      : pt.tone === 'caution'
                        ? 'bg-[var(--secondary)]'
                        : 'bg-[var(--accent-strong)]/70';
                  return (
                      <button
                      key={pt.dateKey}
                      type="button"
                      onClick={() => onSelectDay(pt.year, pt.month, pt.day)}
                      title={`${pt.dateLabel} · ${pt.tag}（${pt.score}分）`}
                      className="group flex flex-col items-center gap-1 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-1 py-2 text-center transition-colors cursor-pointer hover:border-[var(--accent-strong)] hover:bg-[var(--state-selected-surface)]"
                    >
                      <span className="font-mono text-[10.5px] font-bold text-[var(--text-strong)] tabular-nums">
                        {pt.score}
                      </span>
                      <div className="flex h-[54px] w-full items-end justify-center px-1.5">
                        <div
                          className={cn('w-full max-w-[20px] rounded-t-md transition-all', barCls)}
                          style={{ height: `${barHeightPct(pt.score)}%` }}
                        />
                      </div>
                      <strong className="text-[11px] font-bold text-[var(--text-strong)] leading-tight">
                        {pt.title}
                      </strong>
                      <span className="text-[9.5px] text-[var(--text-muted)] leading-none">
                        {pt.dateLabel}
                      </span>
                      <span
                        className={cn(
                          'mt-0.5 truncate max-w-full rounded px-1 py-0.5 text-[9px] font-bold leading-none',
                          pt.tone === 'good'
                            ? 'bg-[color-mix(in_srgb,var(--success-text)_12%,transparent)] text-[var(--success-text)]'
                            : pt.tone === 'caution'
                              ? 'bg-[color-mix(in_srgb,var(--secondary)_14%,transparent)] text-[var(--secondary-strong)]'
                              : 'bg-[var(--surface-soft)] text-[var(--text-muted)]',
                        )}
                      >
                        {pt.status}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {fortuneData.timeline.hours ? (() => {
            const hours = fortuneData.timeline.hours;
            const goodCount = hours.filter((h) => h.rating === '吉').length;
            const cautionCount = hours.filter((h) => h.rating === '慎').length;
            return (
              <CollapsibleSection
                title="全天分时段参考"
                meta={`偏顺 ${goodCount} · 宜缓 ${cautionCount}`}
                expandLabel="展开全天"
                collapseLabel="收起"
                className="border-t border-[var(--border-soft)] pt-2.5"
              >
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-6">
                  {hours.map((h, idx, arr) => {
                    const isOddTrailing = idx === arr.length - 1 && arr.length % 2 === 1;
                    const plainBadge = h.rating === '吉' ? '顺' : h.rating === '慎' ? '缓' : '稳';
                    const plainNote =
                      h.rating === '吉'
                        ? '宜办要事'
                        : h.rating === '慎'
                          ? '重要先缓'
                          : '照常推进';
                    const rangeText = h.range.replace('-', '–');
                    return (
                      <div
                        key={h.name}
                        className={cn(
                          'rounded-[10px] border px-2.5 py-1.5 text-[11px]',
                          isOddTrailing
                            ? 'col-span-full flex items-center justify-between gap-2'
                            : 'grid gap-1',
                          h.rating === '吉'
                            ? 'border-[color-mix(in_srgb,var(--success-text)_28%,var(--border-soft))] bg-[color-mix(in_srgb,var(--success-text)_5%,var(--surface-elevated-strong))]'
                            : 'border-[var(--border-soft)] bg-[var(--surface-elevated-strong)]',
                        )}
                      >
                        {isOddTrailing ? (
                          <>
                            <div className="flex items-center gap-2">
                              <strong className="font-mono text-[11px] text-[var(--text-strong)] whitespace-nowrap">
                                {rangeText}
                              </strong>
                              <span className="text-[10.5px] text-[var(--text-muted)] whitespace-nowrap">
                                {h.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-[10.5px] text-[var(--text-secondary)] whitespace-nowrap">
                                {plainNote}
                              </span>
                              <span className={cn('shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-bold leading-none', trendBadgeCls(h.rating))}>
                                {plainBadge}
                              </span>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="flex items-center justify-between gap-1">
                              <strong className="font-mono text-[11px] text-[var(--text-strong)] whitespace-nowrap">
                                {rangeText}
                              </strong>
                              <span className={cn('shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-bold leading-none', trendBadgeCls(h.rating))}>
                                {plainBadge}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-1 text-[10.5px]">
                              <span className="text-[var(--text-muted)] whitespace-nowrap">{h.name}</span>
                              <span className="text-[var(--text-secondary)] whitespace-nowrap">{plainNote}</span>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </CollapsibleSection>
            );
          })() : null}
        </>
      ) : null}

      {/* 月运：分周节奏条 + 逐日黄历 */}
      {scope === 'monthly' && fortuneData.timeline.days ? (() => {
        const allDays = fortuneData.timeline.days;
        const filteredDays =
          monthDayFilter === 'all' ? allDays : allDays.filter((d) => d.rating === monthDayFilter);
        const firstWeekdayIdx = allDays[0]?.weekdayIndex ?? 1;
        const leadingEmpty = monthDayFilter === 'all' ? (firstWeekdayIdx + 6) % 7 : 0;
        const goodCount = allDays.filter((d) => d.rating === '优选').length;
        const cautionCount = allDays.filter((d) => d.rating === '慎用').length;
        return (
          <>
            {weeklyRhythm.length > 0 ? (
              <div className="grid gap-2">
                <h2 className="m-0 text-[14.5px] font-black text-[var(--text-strong)]">
                  本月分周节奏
                </h2>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                  {weeklyRhythm.map((w) => (
                    <div
                      key={w.key}
                      className="grid gap-1 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] p-2.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <strong className="text-[12px] font-bold text-[var(--text-strong)]">{w.title}</strong>
                        <Badge variant={trendBadgeVariant(w.status as '旺' | '平' | '谨')}>
                          {w.status}
                        </Badge>
                      </div>
                      <span className="text-[10.5px] text-[var(--text-muted)]">{w.subLabel}</span>
                      <span className="text-[11px] leading-snug text-[var(--text-secondary)]">{w.focus}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="grid gap-2.5 border-t border-[var(--border-soft)] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 text-[13.5px] font-extrabold text-[var(--text-strong)]">
                  本月每日参考
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['all', '优选', '慎用'] as const).map((filterOpt) => (
                    <button
                      key={filterOpt}
                      type="button"
                      onClick={() => onChangeMonthDayFilter(filterOpt)}
                      className={cn(
                        'rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer',
                        monthDayFilter === filterOpt
                          ? 'border-[var(--accent-strong)] bg-[var(--state-selected-surface-strong)] text-[var(--state-selected-text)] font-bold'
                          : 'border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] text-[var(--text-secondary)] hover:border-[var(--border-contrast)]',
                      )}
                    >
                      {filterOpt === 'all'
                        ? `全部(${allDays.length})`
                        : filterOpt === '优选'
                          ? `推荐(${goodCount})`
                          : `宜缓(${cautionCount})`}
                    </button>
                  ))}
                </div>
              </div>
              {monthDayFilter === 'all' ? (
                <div className="hidden md:grid md:grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-[var(--text-muted)]">
                  {WEEKDAY_HEADERS.map((w) => (
                    <span key={w} className="py-0.5">
                      周{w}
                    </span>
                  ))}
                </div>
              ) : null}
              {filteredDays.length === 0 ? (
                <div className="rounded-[12px] border border-dashed border-[var(--border-soft)] py-6 text-center text-xs text-[var(--text-muted)]">
                  本月暂无「{monthDayFilter === '优选' ? '推荐' : '宜缓'}」日期
                </div>
              ) : (
                <div
                  className={cn(
                    'grid gap-1.5',
                    monthDayFilter === 'all'
                      ? 'grid-cols-3 sm:grid-cols-5 md:grid-cols-7'
                      : 'grid-cols-2 sm:grid-cols-4 md:grid-cols-5',
                  )}
                >
                  {leadingEmpty > 0
                    ? Array.from({ length: leadingEmpty }, (_, idx) => (
                        <div key={`empty-${idx}`} className="hidden md:block" aria-hidden="true" />
                      ))
                    : null}
                  {filteredDays.map((d) => {
                    const isToday = d.date === todayStr;
                    const ratingLabel = d.rating === '优选' ? '推荐' : d.rating === '慎用' ? '宜缓' : '平稳';
                    const plainTag = d.rating === '优选' ? '状态偏顺' : d.rating === '慎用' ? '少做重决定' : '节奏平稳';
                    return (
                      <button
                        key={d.date}
                        type="button"
                        onClick={() =>
                          onSelectDay(Number(d.date.slice(0, 4)), Number(d.date.slice(5, 7)), d.day)
                        }
                        className={cn(
                          'group grid gap-0.5 rounded-[10px] border p-2 text-left transition-colors cursor-pointer hover:border-[var(--accent-strong)] hover:bg-[var(--state-selected-surface)]',
                          isToday
                            ? 'border-[var(--accent-strong)] bg-[var(--state-selected-surface)]'
                            : 'border-[var(--border-soft)] bg-[var(--surface-elevated-strong)]',
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1">
                            <strong className="font-mono text-xs text-[var(--text-strong)]">{d.day}日</strong>
                            {isToday ? (
                              <span className="rounded bg-[var(--accent-strong)] px-1 text-[9px] font-bold text-[var(--accent-contrast)]">
                                今
                              </span>
                            ) : null}
                          </span>
                          <span className={cn('rounded border px-1 py-0.5 text-[9.5px] font-bold leading-none', trendBadgeCls(d.rating))}>
                            {ratingLabel}
                          </span>
                        </div>
                        <span className="truncate text-[10.5px] font-semibold text-[var(--text-secondary)]">
                          {d.lunarDate}
                        </span>
                        <span className="truncate text-[10px] text-[var(--text-muted)]">
                          {plainTag} · {d.score}分
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        );
      })() : null}

      {/* 年运：全年 12 个月走势柱图 + 月度参考 */}
      {scope === 'yearly' && fortuneData.timeline.months ? (
        <>
          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="m-0 text-[14.5px] font-black text-[var(--text-strong)]">
                全年各月走势
              </h2>
              <span className="text-[11px] text-[var(--text-muted)]">点击月份切入当月详情</span>
            </div>
            <div className="grid grid-cols-6 gap-1 sm:grid-cols-12 sm:gap-1.5">
              {fortuneData.timeline.months.map((m) => {
                const isCurrentSolarMonth = todayStr >= m.startDate && todayStr <= m.endDate;
                const ym = /^(\d{4})-(\d{2})/.exec(m.startDate);
                const monthTitle = ym ? `${Number(ym[2])}月` : m.jieName;
                const barCls =
                  m.trend === '旺'
                    ? 'bg-[var(--success-text)]'
                    : m.trend === '谨'
                      ? 'bg-[var(--secondary)]'
                      : 'bg-[var(--accent-strong)]/70';
                return (
                  <button
                    key={m.monthIndex}
                    type="button"
                    onClick={() => {
                      if (ym) onSelectMonth(Number(ym[1]), Number(ym[2]));
                    }}
                    title={`${monthTitle}（${m.jieName}后 · ${m.score}分）`}
                    className={cn(
                      'flex flex-col items-center gap-1 rounded-xl border px-1 py-2 text-center transition-colors cursor-pointer hover:border-[var(--accent-strong)] hover:bg-[var(--state-selected-surface)]',
                      isCurrentSolarMonth
                        ? 'border-[var(--accent-strong)] bg-[var(--state-selected-surface)]'
                        : 'border-[var(--border-soft)] bg-[var(--surface-elevated-strong)]',
                    )}
                  >
                    <span className="font-mono text-[10px] font-bold text-[var(--text-strong)] tabular-nums">
                      {m.score}
                    </span>
                    <div className="flex h-[48px] w-full items-end justify-center px-1">
                      <div
                        className={cn('w-full max-w-[16px] rounded-t-sm', barCls)}
                        style={{ height: `${barHeightPct(m.score)}%` }}
                      />
                    </div>
                    <strong className="text-[10.5px] font-bold text-[var(--text-strong)] leading-none">
                      {monthTitle}
                    </strong>
                    <span className="text-[9.5px] text-[var(--text-muted)] leading-none">
                      {m.jieName}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 border-t border-[var(--border-soft)] pt-3 sm:grid-cols-2 lg:grid-cols-3">
            {fortuneData.timeline.months.map((m) => {
              const isCurrentSolarMonth = todayStr >= m.startDate && todayStr <= m.endDate;
              const ym = /^(\d{4})-(\d{2})/.exec(m.startDate);
              const monthTitle = ym ? `${Number(ym[2])}月` : m.jieName;
              const plainSummary =
                m.trend === '旺'
                  ? '机会集中，适合推进大事'
                  : m.trend === '谨'
                    ? '波动偏多，留足缓冲余地'
                    : '走势平稳，适合按计划稳推';
              const trendText = m.trend === '旺' ? '发力月' : m.trend === '谨' ? '宜稳月' : '平稳月';
              return (
                <button
                  key={`card-${m.monthIndex}`}
                  type="button"
                  onClick={() => {
                    if (ym) {
                      onSelectMonth(Number(ym[1]), Number(ym[2]));
                    }
                  }}
                  className={cn(
                    'group grid gap-1 rounded-[10px] border px-3 py-2 text-left transition-colors cursor-pointer hover:border-[var(--accent-strong)] hover:bg-[var(--state-selected-surface)]',
                    isCurrentSolarMonth
                      ? 'border-[var(--accent-strong)] bg-[var(--state-selected-surface)]'
                      : 'border-[var(--border-soft)] bg-[var(--surface-elevated-strong)]',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <strong className="text-[12.5px] font-bold text-[var(--text-strong)]">
                        {monthTitle}（{m.jieName}后）
                      </strong>
                      {isCurrentSolarMonth ? <Badge variant="accent">当月</Badge> : null}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] font-bold text-[var(--text-strong)]">
                        {m.score}分
                      </span>
                      <Badge variant={trendBadgeVariant(m.trend)}>{trendText}</Badge>
                    </div>
                  </div>
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    {m.startDate.slice(5)} ~ {m.endDate.slice(5)} · {plainSummary}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : null}
    </Card>
  );
}
