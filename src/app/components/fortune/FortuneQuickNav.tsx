import * as React from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderOpen,
  Loader2,
  X,
} from 'lucide-react';
import type { FortuneScope } from '../../../systems/fortune/types';
import {
  scoreSingleCalendarDay,
  type MinimalBaziDayContext,
} from '../../../systems/fortune/timeline';
import type { PersonalCase } from '../../../v2-ui/cases-store';
import { Button, Select } from '../../../components/ui';
import { cn } from '../../../lib/utils';
import { WEEKDAY_HEADERS, pad2 } from './fortune-storage';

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
  hasDetails: boolean;
  onSelectDate: (year: number, month: number, day: number) => void;
  onSelectMonth: (year: number, month: number) => void;
  onSelectYear: (year: number) => void;
  onStepTarget: (delta: -1 | 1) => void;
  onJumpToday: () => void;
  onOpenCasePicker: () => void;
  onClearCase: () => void;
  onOpenDetails: () => void;
}

interface WeekDayCell {
  year: number;
  month: number;
  day: number;
  dateKey: string;
  weekdayShort: string;
  rating: '优选' | '平稳' | '慎用';
}

function buildWeekStrip(
  year: number,
  month: number,
  day: number,
  baziSummary?: MinimalBaziDayContext | null,
): WeekDayCell[] {
  const anchor = new Date(Date.UTC(year, month - 1, day));
  const jsDay = anchor.getUTCDay(); // 0=Sun..6=Sat
  const offsetToMon = jsDay === 0 ? -6 : 1 - jsDay;
  const cells: WeekDayCell[] = [];

  for (let i = 0; i < 7; i += 1) {
    const dt = new Date(Date.UTC(year, month - 1, day + offsetToMon + i));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    const dateKey = `${y}-${pad2(m)}-${pad2(d)}`;
    let rating: WeekDayCell['rating'] = '平稳';
    if (y >= 1900 && y <= 2100) {
      try {
        rating = scoreSingleCalendarDay(y, m, d, baziSummary).rating;
      } catch {
        rating = '平稳';
      }
    }
    cells.push({
      year: y,
      month: m,
      day: d,
      dateKey,
      weekdayShort: WEEKDAY_HEADERS[i] ?? '',
      rating,
    });
  }

  return cells;
}

export function FortuneQuickNav({
  scope,
  targetYear,
  targetMonth,
  targetDay,
  today,
  isCurrentTarget,
  computing,
  baziSummary,
  selectedCase,
  hasDetails,
  onSelectDate,
  onSelectMonth,
  onSelectYear,
  onStepTarget,
  onJumpToday,
  onOpenCasePicker,
  onClearCase,
  onOpenDetails,
}: FortuneQuickNavProps) {
  const dateInputVal = `${targetYear}-${pad2(targetMonth)}-${pad2(targetDay)}`;
  const monthInputVal = `${targetYear}-${pad2(targetMonth)}`;
  const todayKey = `${today.year}-${pad2(today.month)}-${pad2(today.day)}`;
  const selectedKey = dateInputVal;

  const weekCells = React.useMemo(() => {
    if (scope !== 'daily') return [];
    return buildWeekStrip(targetYear, targetMonth, targetDay, baziSummary);
  }, [scope, targetYear, targetMonth, targetDay, baziSummary]);

  const yearStrip = React.useMemo(
    () => Array.from({ length: 7 }, (_, i) => targetYear - 3 + i).filter((y) => y >= 1900 && y <= 2100),
    [targetYear],
  );

  return (
    <div className="grid gap-2 rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-base)] p-2.5 sm:gap-2.5 sm:px-4 sm:py-3">
      {/* 顶部控制行：快速翻期 + 直达日期选择 + 档案开关 + 专业依据 */}
      <div
        data-testid="fortune-top-toolbar"
        className="flex items-center justify-between gap-1.5 sm:gap-2"
      >
        <div className="flex min-w-0 items-center gap-1 sm:gap-1.5">
          <Button
            variant="secondary"
            size="xs"
            aria-label={scope === 'daily' ? '上一天' : scope === 'monthly' ? '上一月' : '上一年'}
            className="h-7 w-7 shrink-0 px-0 sm:w-auto sm:px-2"
            onClick={() => onStepTarget(-1)}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>

          {scope === 'daily' ? (
            <label className="relative inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-2 text-[11.5px] font-semibold text-[var(--text-strong)] transition-colors hover:border-[var(--border-contrast)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)] sm:h-8 sm:gap-1.5 sm:px-2.5 sm:text-xs">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
              <span className="tabular-nums whitespace-nowrap min-[680px]:hidden">
                {`${pad2(targetMonth)}月${pad2(targetDay)}日`}
              </span>
              <span className="hidden tabular-nums whitespace-nowrap min-[680px]:inline">
                {`${targetYear}年${pad2(targetMonth)}月${pad2(targetDay)}日`}
              </span>
              <input
                type="date"
                aria-label="选择日期"
                value={dateInputVal}
                min="1900-01-01"
                max="2100-12-31"
                onClick={(e) => {
                  (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
                }}
                onChange={(e) => {
                  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(e.target.value);
                  if (!m) return;
                  onSelectDate(Number(m[1]), Number(m[2]), Number(m[3]));
                }}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          ) : scope === 'monthly' ? (
            <label className="relative inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-2 text-[11.5px] font-semibold text-[var(--text-strong)] transition-colors hover:border-[var(--border-contrast)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)] sm:h-8 sm:gap-1.5 sm:px-2.5 sm:text-xs">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
              <span className="tabular-nums whitespace-nowrap">
                {`${targetYear}年${pad2(targetMonth)}月`}
              </span>
              <input
                type="month"
                aria-label="选择月份"
                value={monthInputVal}
                min="1900-01"
                max="2100-12"
                onClick={(e) => {
                  (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
                }}
                onChange={(e) => {
                  const m = /^(\d{4})-(\d{2})$/.exec(e.target.value);
                  if (!m) return;
                  onSelectMonth(Number(m[1]), Number(m[2]));
                }}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          ) : (
            <Select
              aria-label="选择年份"
              value={targetYear}
              onChange={(e) => onSelectYear(Number(e.target.value))}
              className="h-7 w-auto min-w-[80px] text-[11.5px] font-semibold sm:h-8 sm:min-w-[96px] sm:text-xs"
            >
              {Array.from({ length: 41 }, (_, i) => today.year - 10 + i)
                .filter((y) => y >= 1900 && y <= 2100)
                .map((y) => (
                  <option key={y} value={y}>
                    {y} 年
                  </option>
                ))}
            </Select>
          )}

          <Button
            variant="secondary"
            size="xs"
            aria-label={scope === 'daily' ? '下一天' : scope === 'monthly' ? '下一月' : '下一年'}
            className="h-7 w-7 shrink-0 px-0 sm:w-auto sm:px-2"
            onClick={() => onStepTarget(1)}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>

          {!isCurrentTarget ? (
            <Button
              variant="ghost"
              size="xs"
              className="h-7 shrink-0 px-2 text-[11.5px] font-semibold text-[var(--accent-strong)] sm:text-xs"
              onClick={onJumpToday}
            >
              {scope === 'daily' ? '回今天' : scope === 'monthly' ? '回本月' : '回今年'}
            </Button>
          ) : null}

          {computing ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-strong)]" aria-label="计算中" />
          ) : null}
        </div>

        <div className="flex min-w-0 shrink-0 items-center gap-1 sm:gap-1.5">
          {selectedCase ? (
            <span className="inline-flex h-7 max-w-[112px] items-center gap-0.5 rounded-full border border-[var(--accent-strong)] bg-[var(--state-selected-surface)] pl-2 pr-1 text-[11.5px] font-bold text-[var(--state-selected-text)] sm:max-w-none sm:gap-1 sm:pl-2.5 sm:text-xs">
              <span className="truncate">{selectedCase.name || '未命名'}</span>
              <button
                type="button"
                aria-label="切换回通用运势"
                title="切换回通用运势"
                onClick={onClearCase}
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-[var(--state-selected-text)] cursor-pointer hover:bg-[var(--state-selected-surface-strong)]"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          ) : (
            <Button
              variant="secondary"
              size="xs"
              className="h-7 shrink-0 px-2 text-[11.5px] sm:px-2.5 sm:text-xs"
              onClick={onOpenCasePicker}
            >
              <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="min-[680px]:hidden">测个人</span>
              <span className="hidden min-[680px]:inline">选档案更准</span>
            </Button>
          )}

          {hasDetails ? (
            <button
              type="button"
              aria-label="查看专业依据"
              title="查看专业依据"
              onClick={onOpenDetails}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] text-[var(--text-muted)] transition-colors cursor-pointer hover:border-[var(--border-contrast)] hover:text-[var(--accent-strong)]"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {/* 单击快捷条：周日历条 / 12 月格 / 7 年带 */}
      {scope === 'daily' && weekCells.length === 7 ? (
        <div
          data-testid="fortune-week-strip"
          className="grid grid-cols-7 gap-1"
          role="group"
          aria-label="本周快捷选日"
        >
          {weekCells.map((cell) => {
            const isSelected = cell.dateKey === selectedKey;
            const isToday = cell.dateKey === todayKey;
            const dotCls =
              cell.rating === '优选'
                ? 'bg-[var(--success-text)]'
                : cell.rating === '慎用'
                  ? 'bg-[var(--secondary-strong)]'
                  : 'bg-[var(--border-contrast)]';
            return (
              <button
                key={cell.dateKey}
                type="button"
                disabled={cell.year < 1900 || cell.year > 2100}
                onClick={() => onSelectDate(cell.year, cell.month, cell.day)}
                aria-pressed={isSelected}
                className={cn(
                  'relative flex flex-col items-center justify-center gap-0.5 rounded-xl border py-1.5 text-center transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                  isSelected
                    ? 'border-[var(--accent-strong)] bg-[var(--state-selected-surface)] shadow-xs'
                    : 'border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] hover:border-[var(--border-contrast)]',
                )}
              >
                <span
                  className={cn(
                    'text-[10px] font-medium leading-none',
                    isSelected ? 'text-[var(--accent-deep)] font-bold' : 'text-[var(--text-muted)]',
                  )}
                >
                  {isToday ? '今' : cell.weekdayShort}
                </span>
                <strong
                  className={cn(
                    'font-mono text-[13.5px] font-bold leading-tight tabular-nums',
                    isSelected ? 'text-[var(--state-selected-text)]' : 'text-[var(--text-strong)]',
                  )}
                >
                  {cell.day}
                </strong>
                <span className={cn('size-1.5 rounded-full', dotCls)} aria-label={cell.rating} />
              </button>
            );
          })}
        </div>
      ) : scope === 'monthly' ? (
        <div
          data-testid="fortune-month-strip"
          className="grid grid-cols-6 gap-1 sm:grid-cols-12"
          role="group"
          aria-label="全年月份快捷切换"
        >
          {Array.from({ length: 12 }, (_, idx) => {
            const m = idx + 1;
            const isSelected = m === targetMonth;
            const isThisMonth = targetYear === today.year && m === today.month;
            return (
              <button
                key={m}
                type="button"
                onClick={() => onSelectMonth(targetYear, m)}
                aria-pressed={isSelected}
                className={cn(
                  'flex flex-col items-center justify-center rounded-lg border py-1.5 text-center transition-colors cursor-pointer',
                  isSelected
                    ? 'border-[var(--accent-strong)] bg-[var(--state-selected-surface)] font-bold text-[var(--state-selected-text)]'
                    : 'border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] text-[var(--text-primary)] hover:border-[var(--border-contrast)]',
                )}
              >
                <span className="text-[11.5px] tabular-nums leading-tight">{m}月</span>
                {isThisMonth ? (
                  <span className="mt-0.5 size-1 rounded-full bg-[var(--accent-strong)]" aria-label="本月" />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : (
        <div
          data-testid="fortune-year-strip"
          className="grid grid-cols-7 gap-1"
          role="group"
          aria-label="前后年份快捷切换"
        >
          {yearStrip.map((y) => {
            const isSelected = y === targetYear;
            const isThisYear = y === today.year;
            return (
              <button
                key={y}
                type="button"
                onClick={() => onSelectYear(y)}
                aria-pressed={isSelected}
                className={cn(
                  'flex flex-col items-center justify-center rounded-lg border py-1.5 text-center transition-colors cursor-pointer',
                  isSelected
                    ? 'border-[var(--accent-strong)] bg-[var(--state-selected-surface)] font-bold text-[var(--state-selected-text)]'
                    : 'border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] text-[var(--text-primary)] hover:border-[var(--border-contrast)]',
                )}
              >
                <span className="font-mono text-[11.5px] tabular-nums leading-tight">{y}</span>
                {isThisYear ? (
                  <span className="mt-0.5 size-1 rounded-full bg-[var(--accent-strong)]" aria-label="今年" />
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
