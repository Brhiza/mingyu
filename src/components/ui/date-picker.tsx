import * as React from 'react';
import { CalendarDays, Clock, X } from 'lucide-react';
import {
  WheelPickerModal,
  type WheelPickerColumn,
} from '../../app/components/shared/WheelPickerModal';
import { cn } from '../../lib/utils';

const pad2 = (value: number) => String(value).padStart(2, '0');
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
type DateParts = [year: string, month: string, day: string];
type TimeParts = [hour: string, minute: string];

function daysInMonth(year: number, month: number): number {
  if (month !== 2) return [4, 6, 9, 11].includes(month) ? 30 : 31;
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
}

function today(): DateParts {
  const now = new Date();
  return [String(now.getFullYear()), pad2(now.getMonth() + 1), pad2(now.getDate())];
}

function timeNow(): TimeParts {
  const now = new Date();
  return [pad2(now.getHours()), pad2(now.getMinutes())];
}

function parseDate(value: string, minYear: number, maxYear: number, quick = false): DateParts | null {
  const text = value.trim();
  const match = quick
    ? /^(\d{4})(\d{2})(\d{2})$/.exec(text) ?? /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(text)
    : /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (!match) return null;
  const rawYear = Number(match[1]), rawMonth = Number(match[2]), rawDay = Number(match[3]);
  const year = clamp(rawYear, minYear, maxYear), month = clamp(rawMonth, 1, 12);
  const day = clamp(rawDay, 1, daysInMonth(year, month));
  if (quick && (rawYear < minYear || rawYear > maxYear || month !== rawMonth || day !== rawDay)) return null;
  return [String(year), pad2(month), pad2(day)];
}

function parseTime(value: string, quick = false): TimeParts | null {
  const text = value.trim();
  const match = quick
    ? /^(\d{2})(\d{2})$/.exec(text) ?? /^(\d{1,2})[:：时](\d{1,2})分?$/.exec(text)
    : /^(\d{1,2}):(\d{1,2})$/.exec(text);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  return [pad2(Number(match[1])), pad2(Number(match[2]))];
}

interface PickerFieldProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  title?: string;
  clearable?: boolean;
  compact?: boolean;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  className?: string;
}

const pickerKinds = {
  date: { label: '日期', icon: CalendarDays, separator: '-', shortcut: '今天', placeholder: '快捷输入，如 19950812 或 1995-08-12' },
  time: { label: '时间', icon: Clock, separator: ':', shortcut: '此刻', placeholder: '快捷输入，如 14:30 或 1430' },
};

function usePickerDraft<T extends string[]>(initial: () => T, separator: string) {
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState(initial);
  const [quickText, setQuickText] = React.useState('');
  function select(next: T) {
    setDraft(next);
    setQuickText(next.join(separator));
  }
  return {
    open, draft, quickText, select, setDraft, setQuickText,
    openFor(value: string) {
      const next = initial();
      setDraft(next);
      setQuickText(value ? next.join(separator) : '');
      setOpen(true);
    },
    close: () => setOpen(false),
  };
}

function PickerField<T extends string[]>({
  kind, columns, picker, displayLabel, parseQuick, normalize, finish, shortcut, ...props
}: PickerFieldProps & {
  kind: keyof typeof pickerKinds;
  columns: WheelPickerColumn[];
  picker: ReturnType<typeof usePickerDraft<T>>;
  displayLabel?: string;
  parseQuick: (value: string) => T | null;
  normalize: (parts: string[]) => T;
  finish: (parts: T) => string;
  shortcut?: () => T;
}) {
  const { value, disabled, onChange, id, ariaLabel, className, clearable, compact } = props;
  const { label, icon: Icon, placeholder: quickPlaceholder, shortcut: shortcutLabel } = pickerKinds[kind];
  const { title = `选择${label}`, placeholder = `选择${label}` } = props;
  const commit = (value: string) => {
    onChange(value);
    picker.close();
  };
  const valueAttr = kind === 'date' ? { 'data-date-value': value } : { 'data-time-value': value };

  return <>
    <div className={cn('ui-date-field-wrap', className)}>
      <button id={id} type="button" disabled={disabled} aria-label={ariaLabel ?? title} {...valueAttr}
        onClick={() => { if (!disabled) picker.openFor(value); }}
        className={cn('workspace-ui-control ui-date-trigger', compact && 'is-compact',
          !displayLabel && 'is-empty', clearable && Boolean(value) && 'has-clear')}>
        <span className="ui-date-trigger-main">
          <Icon className="ui-date-trigger-icon" aria-hidden="true" />
          <span className="ui-date-trigger-text">{displayLabel || placeholder}</span>
        </span>
      </button>
      {clearable && value && !disabled ? (
        <button type="button" className="ui-date-clear-btn" aria-label={`清除${ariaLabel ?? label}`} title="清除"
          onClick={(event) => {
            event.stopPropagation();
            onChange('');
          }}>
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      ) : null}
    </div>
    <WheelPickerModal open={picker.open} title={title} columns={columns} value={picker.draft}
      onChange={(values) => {
        const next = normalize(values);
        if (next.some((value, index) => value !== picker.draft[index])) picker.select(next);
      }}
      onCancel={picker.close} onConfirm={(values) => commit(finish(normalize(values)))}
      headerExtra={
        <div className="ui-picker-quickbar">
          <input type="text" value={picker.quickText} aria-label={`${title}快捷输入`}
            placeholder={quickPlaceholder} className="ui-picker-quick-input"
            onChange={(event) => {
              const text = event.target.value;
              picker.setQuickText(text);
              const parsed = parseQuick(text);
              if (parsed) picker.setDraft(parsed);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              const parts = parseQuick(picker.quickText) ?? picker.draft;
              commit(finish(kind === 'date' ? normalize(parts) : parts));
            }} />
          {shortcut ? (
            <button type="button" className="ui-picker-quick-btn" onClick={() => picker.select(shortcut())}>{shortcutLabel}</button>
          ) : null}
          {clearable ? (
            <button type="button" className="ui-picker-quick-btn" onClick={() => commit('')}>清空</button>
          ) : null}
        </div>
      }
    />
  </>;
}

function column(key: string, label: string, length: number, start: number, flex = 1): WheelPickerColumn {
  return {
    key, label, flex,
    options: Array.from({ length }, (_, index) => {
      const value = key === 'year' ? String(start + index) : pad2(start + index);
      return { value, label: value + label };
    }),
  };
}

export interface DateFieldProps extends PickerFieldProps {
  minYear?: number;
  maxYear?: number;
  minDate?: string;
  defaultPickerValue?: string;
  showTodayAction?: boolean;
}

export function DateField({ minYear = 1900, maxYear = 2100, minDate, defaultPickerValue, showTodayAction, ...props }: DateFieldProps) {
  const parsed = parseDate(props.value, minYear, maxYear);
  const picker = usePickerDraft(() => parsed ?? parseDate(defaultPickerValue ?? '', minYear, maxYear) ?? today(), '-');
  const [draftYear, draftMonth] = picker.draft;
  const dayCount = daysInMonth(Number(draftYear) || 1995, Number(draftMonth) || 1);
  const columns = React.useMemo(() => [
    column('year', '年', maxYear - minYear + 1, minYear, 1.2),
    column('month', '月', 12, 1), column('day', '日', dayCount, 1),
  ], [minYear, maxYear, dayCount]);

  function normalize(parts: string[]): DateParts {
    const y = Number(parts[0] ?? draftYear) || 1995;
    const m = Number(parts[1] ?? draftMonth) || 1;
    const day = clamp(Number(parts[2] ?? picker.draft[2]) || 1, 1, daysInMonth(y, m));
    return [String(y), pad2(m), pad2(day)];
  }
  function finish(parts: DateParts) {
    const value = parts.join('-');
    return minDate && /^\d{4}-\d{2}-\d{2}$/.test(minDate) && value < minDate ? minDate : value;
  }
  const displayLabel = parsed && `${parsed[0]}年${parsed[1]}月${parsed[2]}日`;
  return <PickerField {...props} kind="date" columns={columns} picker={picker} displayLabel={displayLabel ?? undefined}
    parseQuick={(value) => parseDate(value, minYear, maxYear, true)} normalize={normalize} finish={finish}
    shortcut={showTodayAction ? today : undefined} />;
}

export interface TimeFieldProps extends PickerFieldProps { showNowAction?: boolean }

const timeColumns = [column('hour', '时', 24, 0), column('minute', '分', 60, 0)];

export function TimeField({ showNowAction, ...props }: TimeFieldProps) {
  const parsed = parseTime(props.value);
  const picker = usePickerDraft(() => parsed ?? timeNow(), ':');
  function normalize(parts: string[]): TimeParts {
    return [pad2(Number(parts[0] ?? picker.draft[0]) || 0), pad2(Number(parts[1] ?? picker.draft[1]) || 0)];
  }
  return <PickerField {...props} kind="time" columns={timeColumns} picker={picker} displayLabel={parsed?.join(':')}
    parseQuick={(value) => parseTime(value, true)} normalize={normalize} finish={(parts) => parts.join(':')}
    shortcut={showNowAction ? timeNow : undefined} />;
}
