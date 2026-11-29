import * as React from 'react';
import { CalendarDays, Clock, X } from 'lucide-react';
import {
  WheelPickerModal,
  type WheelPickerColumn,
} from '../../app/components/shared/WheelPickerModal';
import { cn } from '../../lib/utils';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return isLeap ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

function getTodayYmd(): [string, string, string] {
  const now = new Date();
  return [String(now.getFullYear()), pad2(now.getMonth() + 1), pad2(now.getDate())];
}

function getNowHm(): [string, string] {
  const now = new Date();
  return [pad2(now.getHours()), pad2(now.getMinutes())];
}

function parseYmd(
  raw: string,
  minYear: number,
  maxYear: number,
): [string, string, string] | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw.trim());
  if (!m) return null;
  const y = Math.max(minYear, Math.min(maxYear, Number(m[1])));
  const mo = Math.max(1, Math.min(12, Number(m[2])));
  const dMax = daysInMonth(y, mo);
  const d = Math.max(1, Math.min(dMax, Number(m[3])));
  return [String(y), pad2(mo), pad2(d)];
}

function parseQuickYmdInput(
  raw: string,
  minYear: number,
  maxYear: number,
): [string, string, string] | null {
  const text = raw.trim();
  let yNum = 0;
  let mNum = 0;
  let dNum = 0;

  const compactMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (compactMatch) {
    yNum = Number(compactMatch[1]);
    mNum = Number(compactMatch[2]);
    dNum = Number(compactMatch[3]);
  } else {
    const sepMatch = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(text);
    if (!sepMatch) return null;
    yNum = Number(sepMatch[1]);
    mNum = Number(sepMatch[2]);
    dNum = Number(sepMatch[3]);
  }

  if (yNum < minYear || yNum > maxYear) return null;
  if (mNum < 1 || mNum > 12) return null;
  const maxD = daysInMonth(yNum, mNum);
  if (dNum < 1 || dNum > maxD) return null;
  return [String(yNum), pad2(mNum), pad2(dNum)];
}

function parseHm(raw: string): [string, string] | null {
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(raw.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return [pad2(h), pad2(min)];
}

function parseQuickHmInput(raw: string): [string, string] | null {
  const text = raw.trim();
  const compactMatch = /^(\d{2})(\d{2})$/.exec(text);
  if (compactMatch) {
    return parseHm(`${compactMatch[1]}:${compactMatch[2]}`);
  }
  const colonMatch = /^(\d{1,2})[:：时](\d{1,2})分?$/.exec(text);
  if (colonMatch) {
    return parseHm(`${colonMatch[1]}:${colonMatch[2]}`);
  }
  return null;
}

export interface DateFieldProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  title?: string;
  minYear?: number;
  maxYear?: number;
  minDate?: string;
  defaultPickerValue?: string;
  clearable?: boolean;
  showTodayAction?: boolean;
  compact?: boolean;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  className?: string;
}

export function DateField({
  value,
  onChange,
  placeholder = '选择日期',
  title = '选择日期',
  minYear = 1900,
  maxYear = 2100,
  minDate,
  defaultPickerValue,
  clearable = false,
  showTodayAction = false,
  compact = false,
  disabled = false,
  id,
  ariaLabel,
  className,
}: DateFieldProps) {
  const [open, setOpen] = React.useState(false);
  const [quickText, setQuickText] = React.useState('');
  const [draftTriple, setDraftTriple] = React.useState<[string, string, string]>(() => {
    return (
      parseYmd(value, minYear, maxYear) ??
      parseYmd(defaultPickerValue ?? '', minYear, maxYear) ??
      getTodayYmd()
    );
  });

  const openModal = () => {
    if (disabled) return;
    const initial =
      parseYmd(value, minYear, maxYear) ??
      parseYmd(defaultPickerValue ?? '', minYear, maxYear) ??
      getTodayYmd();
    setDraftTriple(initial);
    setQuickText(value ? initial.join('-') : '');
    setOpen(true);
  };

  const draftYearNum = Number(draftTriple[0]) || 1995;
  const draftMonthNum = Number(draftTriple[1]) || 1;
  const maxDayCount = daysInMonth(draftYearNum, draftMonthNum);

  const columns = React.useMemo<WheelPickerColumn[]>(() => {
    const years = Array.from({ length: maxYear - minYear + 1 }, (_, idx) => {
      const yr = String(minYear + idx);
      return { value: yr, label: `${yr}年` };
    });
    const months = Array.from({ length: 12 }, (_, idx) => {
      const m = pad2(idx + 1);
      return { value: m, label: `${m}月` };
    });
    const days = Array.from({ length: maxDayCount }, (_, idx) => {
      const d = pad2(idx + 1);
      return { value: d, label: `${d}日` };
    });
    return [
      { key: 'year', label: '年', options: years, flex: 1.2 },
      { key: 'month', label: '月', options: months, flex: 1 },
      { key: 'day', label: '日', options: days, flex: 1 },
    ];
  }, [minYear, maxYear, maxDayCount]);

  const clampConfirmDate = (vals: string[]) => {
    const rawY = Number(vals[0] ?? draftTriple[0]) || 1995;
    const rawM = Number(vals[1] ?? draftTriple[1]) || 1;
    const maxD = daysInMonth(rawY, rawM);
    const rawD = Math.min(maxD, Math.max(1, Number(vals[2] ?? draftTriple[2]) || 1));
    let nextStr = `${rawY}-${pad2(rawM)}-${pad2(rawD)}`;
    if (minDate && /^\d{4}-\d{2}-\d{2}$/.test(minDate) && nextStr < minDate) {
      nextStr = minDate;
    }
    return nextStr;
  };

  const parsedDisplay = parseYmd(value, minYear, maxYear);
  const displayLabel = parsedDisplay
    ? `${parsedDisplay[0]}年${parsedDisplay[1]}月${parsedDisplay[2]}日`
    : '';

  return (
    <>
      <div className={cn('ui-date-field-wrap', className)}>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-label={ariaLabel ?? title}
          data-date-value={value}
          onClick={openModal}
          className={cn(
            'workspace-ui-control ui-date-trigger',
            compact && 'is-compact',
            !displayLabel && 'is-empty',
            clearable && Boolean(value) && 'has-clear',
          )}
        >
          <span className="ui-date-trigger-main">
            <CalendarDays className="ui-date-trigger-icon" aria-hidden="true" />
            <span className="ui-date-trigger-text">{displayLabel || placeholder}</span>
          </span>
        </button>
        {clearable && value && !disabled ? (
          <button
            type="button"
            className="ui-date-clear-btn"
            aria-label={`清除${ariaLabel ?? '日期'}`}
            title="清除"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <WheelPickerModal
        open={open}
        title={title}
        columns={columns}
        value={draftTriple}
        headerExtra={
          <div className="ui-picker-quickbar">
            <input
              type="text"
              value={quickText}
              aria-label={`${title}快捷输入`}
              placeholder="快捷输入，如 19950812 或 1995-08-12"
              className="ui-picker-quick-input"
              onChange={(e) => {
                const text = e.target.value;
                setQuickText(text);
                const parsed = parseQuickYmdInput(text, minYear, maxYear);
                if (parsed) {
                  setDraftTriple(parsed);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const parsed = parseQuickYmdInput(quickText, minYear, maxYear);
                  const confirmed = clampConfirmDate(parsed ?? draftTriple);
                  onChange(confirmed);
                  setOpen(false);
                }
              }}
            />
            {showTodayAction ? (
              <button
                type="button"
                className="ui-picker-quick-btn"
                onClick={() => {
                  const today = getTodayYmd();
                  setDraftTriple(today);
                  setQuickText(today.join('-'));
                }}
              >
                今天
              </button>
            ) : null}
            {clearable ? (
              <button
                type="button"
                className="ui-picker-quick-btn"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
              >
                清空
              </button>
            ) : null}
          </div>
        }
        onChange={(vals) => {
          const yNum = Number(vals[0] ?? draftTriple[0]) || 1995;
          const mNum = Number(vals[1] ?? draftTriple[1]) || 1;
          const maxD = daysInMonth(yNum, mNum);
          const dNum = Math.min(maxD, Math.max(1, Number(vals[2] ?? draftTriple[2]) || 1));
          const next: [string, string, string] = [String(yNum), pad2(mNum), pad2(dNum)];
          if (
            next[0] !== draftTriple[0] ||
            next[1] !== draftTriple[1] ||
            next[2] !== draftTriple[2]
          ) {
            setDraftTriple(next);
            setQuickText(next.join('-'));
          }
        }}
        onCancel={() => setOpen(false)}
        onConfirm={(vals) => {
          onChange(clampConfirmDate(vals));
          setOpen(false);
        }}
      />
    </>
  );
}

export interface TimeFieldProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  title?: string;
  clearable?: boolean;
  showNowAction?: boolean;
  compact?: boolean;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  className?: string;
}

export function TimeField({
  value,
  onChange,
  placeholder = '选择时间',
  title = '选择时间',
  clearable = false,
  showNowAction = false,
  compact = false,
  disabled = false,
  id,
  ariaLabel,
  className,
}: TimeFieldProps) {
  const [open, setOpen] = React.useState(false);
  const [quickText, setQuickText] = React.useState('');
  const [draftPair, setDraftPair] = React.useState<[string, string]>(() => {
    return parseHm(value) ?? getNowHm();
  });

  const openModal = () => {
    if (disabled) return;
    const initial = parseHm(value) ?? getNowHm();
    setDraftPair(initial);
    setQuickText(value ? `${initial[0]}:${initial[1]}` : '');
    setOpen(true);
  };

  const columns = React.useMemo<WheelPickerColumn[]>(() => {
    const hours = Array.from({ length: 24 }, (_, idx) => {
      const h = pad2(idx);
      return { value: h, label: `${h}时` };
    });
    const minutes = Array.from({ length: 60 }, (_, idx) => {
      const m = pad2(idx);
      return { value: m, label: `${m}分` };
    });
    return [
      { key: 'hour', label: '时', options: hours, flex: 1 },
      { key: 'minute', label: '分', options: minutes, flex: 1 },
    ];
  }, []);

  const parsedDisplay = parseHm(value);
  const displayLabel = parsedDisplay ? `${parsedDisplay[0]}:${parsedDisplay[1]}` : '';

  return (
    <>
      <div className={cn('ui-date-field-wrap', className)}>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-label={ariaLabel ?? title}
          data-time-value={value}
          onClick={openModal}
          className={cn(
            'workspace-ui-control ui-date-trigger',
            compact && 'is-compact',
            !displayLabel && 'is-empty',
            clearable && Boolean(value) && 'has-clear',
          )}
        >
          <span className="ui-date-trigger-main">
            <Clock className="ui-date-trigger-icon" aria-hidden="true" />
            <span className="ui-date-trigger-text">{displayLabel || placeholder}</span>
          </span>
        </button>
        {clearable && value && !disabled ? (
          <button
            type="button"
            className="ui-date-clear-btn"
            aria-label={`清除${ariaLabel ?? '时间'}`}
            title="清除"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <WheelPickerModal
        open={open}
        title={title}
        columns={columns}
        value={draftPair}
        headerExtra={
          <div className="ui-picker-quickbar">
            <input
              type="text"
              value={quickText}
              aria-label={`${title}快捷输入`}
              placeholder="快捷输入，如 14:30 或 1430"
              className="ui-picker-quick-input"
              onChange={(e) => {
                const text = e.target.value;
                setQuickText(text);
                const parsed = parseQuickHmInput(text);
                if (parsed) setDraftPair(parsed);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const parsed = parseQuickHmInput(quickText);
                  const pair = parsed ?? draftPair;
                  onChange(`${pair[0]}:${pair[1]}`);
                  setOpen(false);
                }
              }}
            />
            {showNowAction ? (
              <button
                type="button"
                className="ui-picker-quick-btn"
                onClick={() => {
                  const nowHm = getNowHm();
                  setDraftPair(nowHm);
                  setQuickText(`${nowHm[0]}:${nowHm[1]}`);
                }}
              >
                此刻
              </button>
            ) : null}
            {clearable ? (
              <button
                type="button"
                className="ui-picker-quick-btn"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
              >
                清空
              </button>
            ) : null}
          </div>
        }
        onChange={(vals) => {
          const next: [string, string] = [
            pad2(Number(vals[0] ?? draftPair[0]) || 0),
            pad2(Number(vals[1] ?? draftPair[1]) || 0),
          ];
          if (next[0] !== draftPair[0] || next[1] !== draftPair[1]) {
            setDraftPair(next);
            setQuickText(`${next[0]}:${next[1]}`);
          }
        }}
        onCancel={() => setOpen(false)}
        onConfirm={(vals) => {
          const h = pad2(Number(vals[0] ?? draftPair[0]) || 0);
          const m = pad2(Number(vals[1] ?? draftPair[1]) || 0);
          onChange(`${h}:${m}`);
          setOpen(false);
        }}
      />
    </>
  );
}
