import * as React from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Loader2,
  X,
} from 'lucide-react';
import type { FortuneScope } from '../../../systems/fortune/types';
import {
  scoreSingleCalendarDay,
  type MinimalBaziDayContext,
} from '../../../systems/fortune/timeline';
import type { PersonalCase } from '../../../web/workspace/cases-store';
import { Button, Card, Select } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { WEEKDAY_HEADERS, pad2 } from '../../../web/workspace/fortune-storage';

export interface FortuneQuickNavProps {
  scope: FortuneScope;
  targetYear: number;
  targetMonth: number;
  targetDay: number;
  today: { year: number; month: number; day: number };
  isCurrentTarget: boolean;
  computing: boolean;
  baziSummary?: MinimalBaziDayContext | null;
  selectedCase: PersonalCase | null;
  onSelectDate: (year: number, month: number, day: number) => void;
  onSelectMonth: (year: number, month: number) => void;
  onSelectYear: (year: number) => void;
  onStepTarget: (delta: -1 | 1) => void;
  onJumpToday: () => void;
  onOpenCasePicker: () => void;
  onClearCase: () => void;
}

const dotStyles = { 优选: 'bg-(--success-text)', 慎用: 'bg-(--secondary-strong)', 平稳: 'bg-border-contrast' };
type Rating = keyof typeof dotStyles;
const periodOptions = {
  daily: { unit: '天', reset: '回今天' },
  monthly: { unit: '月', reset: '回本月' },
  yearly: { unit: '年', reset: '回今年' },
};
const isAllowedYear = (year: number) => year >= 1900 && year <= 2100;
const years = (start: number, count: number) => Array.from({ length: count }, (_, index) => start + index).filter(isAllowedYear);

function buildWeekStrip(year: number, month: number, day: number, baziSummary?: MinimalBaziDayContext | null) {
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const monday = day - (weekday + 6) % 7;
  return WEEKDAY_HEADERS.map((weekdayShort, index) => {
    const date = new Date(Date.UTC(year, month - 1, monday + index));
    const y = date.getUTCFullYear();
    const m = date.getUTCMonth() + 1;
    const d = date.getUTCDate();
    let rating: Rating | undefined;
    if (isAllowedYear(y)) {
      try {
        const scored = scoreSingleCalendarDay(y, m, d, baziSummary);
        if (!scored.generalOnly) rating = scored.rating;
      } catch {}
    }
    return { year: y, month: m, day: d, dateKey: `${y}-${pad2(m)}-${pad2(d)}`, weekdayShort, rating };
  });
}

export function FortuneQuickNav({
  scope, targetYear, targetMonth, targetDay, today, isCurrentTarget, computing, baziSummary, selectedCase,
  onSelectDate, onSelectMonth, onSelectYear, onStepTarget, onJumpToday, onOpenCasePicker, onClearCase,
}: FortuneQuickNavProps) {
  const daily = scope === 'daily';
  const monthly = scope === 'monthly';
  const monthKey = `${targetYear}-${pad2(targetMonth)}`;
  const selectedKey = `${monthKey}-${pad2(targetDay)}`;
  const todayKey = `${today.year}-${pad2(today.month)}-${pad2(today.day)}`;
  const monthLabel = `${targetYear}年${pad2(targetMonth)}月`;
  const period = periodOptions[scope];
  const weekCells = React.useMemo(() => daily ? buildWeekStrip(targetYear, targetMonth, targetDay, baziSummary) : [],
    [daily, targetYear, targetMonth, targetDay, baziSummary]);
  const showingWeek = daily && weekCells.length === 7;
  const strip = showingWeek ? { testId: 'fortune-week-strip', label: '本周快捷选日' }
    : monthly ? { testId: 'fortune-month-strip', label: '全年月份快捷切换' }
      : { testId: 'fortune-year-strip', label: '前后年份快捷切换' };

  function move(direction: -1 | 1) {
    const Icon = direction < 0 ? ChevronLeft : ChevronRight;
    return <Button variant="secondary" size="xs" aria-label={`${direction < 0 ? '上' : '下'}一${period.unit}`}
      className="h-7 w-7 shrink-0 rounded-[8px] px-0 sm:h-8 sm:w-auto sm:px-2" onClick={() => onStepTarget(direction)}>
      <Icon className="size-3.5" />
    </Button>;
  }

  function selectDate(value: string) {
    const pattern = daily ? /^(\d{4})-(\d{2})-(\d{2})$/ : /^(\d{4})-(\d{2})$/;
    const match = pattern.exec(value);
    if (!match) return;
    const [, year, month, day] = match;
    if (daily) onSelectDate(Number(year), Number(month), Number(day));
    else onSelectMonth(Number(year), Number(month));
  }

  return <Card className="grid gap-2.5 p-3 sm:gap-3 sm:px-4 sm:py-3.5">
    <div data-testid="fortune-top-toolbar" className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
      <div className="flex min-w-0 items-center gap-1.5">
        {move(-1)}
        {scope === 'yearly' ? <Select aria-label="选择年份" value={targetYear}
          onChange={(event) => onSelectYear(Number(event.target.value))}
          className="h-7 w-auto min-w-20 rounded-[8px] text-xs font-medium sm:h-8 sm:min-w-24">
          {years(today.year - 10, 41).map((year) => <option key={year} value={year}>{year} 年</option>)}
        </Select> : <label className="relative inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] border border-border bg-popover px-2.5 text-xs font-medium text-foreground transition-colors hover:border-border-contrast focus-within:border-ring focus-within:ring-2 focus-within:ring-ring-soft sm:h-8">
          <Calendar className="size-3.5 shrink-0 text-primary-strong" aria-hidden="true" />
          {daily && <span className="whitespace-nowrap tabular-nums min-[680px]:hidden">{pad2(targetMonth)}月{pad2(targetDay)}日</span>}
          <span className={cn('whitespace-nowrap tabular-nums', daily && 'hidden min-[680px]:inline')}>
            {monthLabel}{daily && `${pad2(targetDay)}日`}
          </span>
          <input type={daily ? 'date' : 'month'} aria-label={daily ? '选择日期' : '选择月份'}
            value={daily ? selectedKey : monthKey} min={daily ? '1900-01-01' : '1900-01'} max={daily ? '2100-12-31' : '2100-12'}
            onClick={(event) => event.currentTarget.showPicker?.()} onChange={(event) => selectDate(event.target.value)}
            className="absolute inset-0 size-full cursor-pointer opacity-0" />
        </label>}
        {move(1)}
        {!isCurrentTarget && <Button variant="ghost" size="xs" className="h-7 shrink-0 rounded-[8px] px-2 text-xs font-medium text-primary-strong sm:h-8"
          onClick={onJumpToday}>{period.reset}</Button>}
        {computing && <Loader2 className="size-3.5 shrink-0 animate-spin text-primary-strong" aria-label="计算中" />}
      </div>
      <div className="flex min-w-0 shrink-0 items-center gap-1.5">
        {selectedCase ? <span className="inline-flex h-7 max-w-28 items-center gap-1 rounded-full border border-primary/35 bg-accent pr-1 pl-2.5 text-xs font-semibold text-accent-foreground sm:h-8 sm:max-w-none">
          <span className="truncate">{selectedCase.name || '未命名'}</span>
          <button type="button" aria-label="切换回通用运势" title="切换回通用运势" onClick={onClearCase}
            className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-muted">
            <X className="size-3" aria-hidden="true" />
          </button>
        </span> : <Button variant="secondary" size="xs" className="h-7 shrink-0 rounded-[8px] px-2.5 text-xs sm:h-8" onClick={onOpenCasePicker}>
          <FolderOpen className="size-3.5" aria-hidden="true" />
          <span className="min-[680px]:hidden">测个人</span><span className="hidden min-[680px]:inline">选档案更准</span>
        </Button>}
      </div>
    </div>

    <div data-testid={strip.testId} className={cn('grid gap-1', monthly ? 'grid-cols-6 sm:grid-cols-12' : 'grid-cols-7')}
      role="group" aria-label={strip.label}>
      {showingWeek ? weekCells.map((cell) => {
        const active = cell.dateKey === selectedKey;
        return <StripButton key={cell.dateKey} active={active} daily disabled={!isAllowedYear(cell.year)}
          onClick={() => onSelectDate(cell.year, cell.month, cell.day)}>
          <span className={cn('text-[11px] leading-none', active ? 'font-semibold text-primary-deep' : 'text-muted-foreground')}>
            {cell.dateKey === todayKey ? '今' : cell.weekdayShort}
          </span>
          <strong className="font-mono text-[14px] font-semibold leading-tight tabular-nums">{cell.day}</strong>
          <span className={cn('size-1.5 rounded-full', cell.rating && dotStyles[cell.rating])} aria-label={cell.rating ?? '未评级'} />
        </StripButton>;
      }) : (monthly ? Array.from({ length: 12 }, (_, index) => index + 1) : years(targetYear - 3, 7)).map((value) => {
        const current = monthly ? targetYear === today.year && value === today.month : value === today.year;
        return <StripButton key={value} active={value === (monthly ? targetMonth : targetYear)}
          onClick={() => monthly ? onSelectMonth(targetYear, value) : onSelectYear(value)}>
          <span className={cn('text-xs leading-tight tabular-nums', !monthly && 'font-mono')}>{monthly ? `${value}月` : value}</span>
          {current && <span className="mt-0.5 size-1 rounded-full bg-primary-strong" aria-label={monthly ? '本月' : '今年'} />}
        </StripButton>;
      })}
    </div>
  </Card>;
}

function StripButton({ active, daily, disabled, onClick, children }: {
  active: boolean; daily?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode;
}) {
  return <button type="button" aria-pressed={active} disabled={disabled} onClick={onClick} className={cn(
    'flex cursor-pointer flex-col items-center justify-center rounded-[10px] border py-1.5 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-40',
    daily && 'relative gap-0.5',
    active ? 'border-primary/45 bg-accent font-semibold text-accent-foreground' : 'border-border bg-popover text-foreground hover:border-border-contrast',
  )}>{children}</button>;
}
