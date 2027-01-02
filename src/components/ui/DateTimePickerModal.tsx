import * as React from 'react';
import { WheelPickerModal } from '../../app/components/shared/WheelPickerModal';
import { cn } from '../../lib/utils';
import {
  hourToShichenIndex,
  resolveGlobalZoneOffsetAtDate,
  SHICHEN_PICKER_OPTIONS,
  shichenIndexToClockRange,
  toWallClockPartsFromDate,
} from '../../web/global-time';
import {
  DateTimeGlobalLocationBar,
  type DateTimeGlobalLocationConfig,
  type DateTimeGlobalLocationValue,
} from './DateTimeGlobalLocationBar';
import { SegmentedControl } from './segmented-control';
import {
  buildWheelColumn,
  clamp,
  clampDateYmd,
  daysInMonth,
  isDateOutOfBounds,
  pad2,
  parseDateParts,
  parseQuickDateTime,
  parseTimeParts,
  timeNowParts,
  todayParts,
  type DateTimeParts,
} from './date-picker-utils';

export type { DateTimeGlobalLocationConfig, DateTimeGlobalLocationValue };

export interface DateTimeQuickAction {
  label: string;
  onSelect: () => { date: string; time: string; offset?: number };
}

export interface DateTimeShichenSelection {
  date: string;
  shichenIndex: number;
  label: string;
  startTime: string;
  endDate: string;
  endTime: string;
  midpointTime: string;
  location?: DateTimeGlobalLocationValue;
}

export interface DateTimePickerModalProps {
  open: boolean;
  title?: string;
  date: string;
  time: string;
  minYear?: number;
  maxYear?: number;
  minDate?: string;
  maxDate?: string;
  showNowAction?: boolean;
  allowShichen?: boolean;
  initialPrecision?: 'minute' | 'shichen';
  quickActions?: ReadonlyArray<DateTimeQuickAction>;
  globalLocation?: DateTimeGlobalLocationConfig;
  onSelectNow?: () => void;
  onCancel: () => void;
  onConfirm: (nextDate: string, nextTime: string, nextLocation?: DateTimeGlobalLocationValue) => void;
  onConfirmShichen?: (selection: DateTimeShichenSelection) => void;
}

const HOUR_COLUMN = buildWheelColumn('hour', '时', 24, 0, 0.95);
const MINUTE_COLUMN = buildWheelColumn('minute', '分', 60, 0, 0.95);
const SHICHEN_COLUMN = {
  key: 'shichen',
  label: '时辰',
  options: SHICHEN_PICKER_OPTIONS.map((item) => ({ value: item.value, label: item.label })),
  flex: 1.65,
};

function extractLocValue(cfg: DateTimeGlobalLocationConfig): DateTimeGlobalLocationValue {
  return {
    region: cfg.region,
    placeDisplayName: cfg.placeDisplayName,
    placeLongitude: cfg.placeLongitude,
    placeLatitude: cfg.placeLatitude,
    placeTimezone: cfg.placeTimezone,
    placeTimeZoneId: cfg.placeTimeZoneId,
    useTrueSolar: cfg.useTrueSolar,
  };
}

/**
 * 统一日期时间选择器弹窗：支持精确时分 / 只选时辰切换，以及国内（默认）与国外时区、DST 歧义和真太阳时联动设置。
 */
export function DateTimePickerModal({
  open,
  title = '选择日期与时间',
  date,
  time,
  minYear = 1900,
  maxYear = 2100,
  minDate,
  maxDate,
  showNowAction = true,
  allowShichen = false,
  initialPrecision = 'minute',
  quickActions,
  globalLocation,
  onSelectNow,
  onCancel,
  onConfirm,
  onConfirmShichen,
}: DateTimePickerModalProps) {
  const buildInitial = React.useCallback((): DateTimeParts => {
    const dParts = parseDateParts(date, minYear, maxYear) ?? todayParts();
    const tParts = parseTimeParts(time) ?? timeNowParts();
    return [...dParts, ...tParts];
  }, [date, time, minYear, maxYear]);

  const [precision, setPrecision] = React.useState<'minute' | 'shichen'>(allowShichen ? initialPrecision : 'minute');
  const [draft, setDraft] = React.useState<DateTimeParts>(buildInitial);
  const [shichenIdx, setShichenIdx] = React.useState<number>(() => hourToShichenIndex(Number(buildInitial()[3]) || 0));
  const [quickText, setQuickText] = React.useState(() => {
    const init = buildInitial();
    return `${init[0]}-${init[1]}-${init[2]} ${init[3]}:${init[4]}`;
  });
  const [locDraft, setLocDraft] = React.useState<DateTimeGlobalLocationValue | null>(() =>
    globalLocation ? extractLocValue(globalLocation) : null,
  );
  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    const opening = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!opening) return;
    const init = buildInitial();
    setDraft(init);
    setShichenIdx(hourToShichenIndex(Number(init[3]) || 0));
    setPrecision(allowShichen ? initialPrecision : 'minute');
    setQuickText(`${init[0]}-${init[1]}-${init[2]} ${init[3]}:${init[4]}`);
    setLocDraft(globalLocation ? extractLocValue(globalLocation) : null);
  }, [open, buildInitial, allowShichen, initialPrecision, globalLocation]);

  const draftDateStr = `${draft[0]}-${draft[1]}-${draft[2]}`;
  const draftTimeStr = `${draft[3]}:${draft[4]}`;
  const dayCount = daysInMonth(Number(draft[0]) || 1995, Number(draft[1]) || 1);

  const columns = React.useMemo(() => {
    const base = [
      buildWheelColumn('year', '年', maxYear - minYear + 1, minYear, 1.3),
      buildWheelColumn('month', '月', 12, 1, 0.9),
      buildWheelColumn('day', '日', dayCount, 1, 0.9),
    ];
    return precision === 'shichen'
      ? [...base, SHICHEN_COLUMN]
      : [...base, HOUR_COLUMN, MINUTE_COLUMN];
  }, [minYear, maxYear, dayCount, precision]);

  function normalizeParts(parts: readonly string[]): DateTimeParts {
    const y = clamp(Number(parts[0] ?? draft[0]) || 1995, minYear, maxYear);
    const m = clamp(Number(parts[1] ?? draft[1]) || 1, 1, 12);
    const d = clamp(Number(parts[2] ?? draft[2]) || 1, 1, daysInMonth(y, m));
    const h = clamp(Number(parts[3] ?? draft[3]) || 0, 0, 23);
    const min = clamp(Number(parts[4] ?? draft[4]) || 0, 0, 59);
    return [String(y), pad2(m), pad2(d), pad2(h), pad2(min)];
  }

  function applyDraft(next: DateTimeParts) {
    setDraft(next);
    setShichenIdx(hourToShichenIndex(Number(next[3]) || 0));
    setQuickText(`${next[0]}-${next[1]}-${next[2]} ${next[3]}:${next[4]}`);
  }

  function commitLocation() {
    if (globalLocation && locDraft) globalLocation.onChange(locDraft);
  }

  function commitWheelValues(values: readonly string[]) {
    commitLocation();
    if (precision === 'shichen') {
      const [y, m, d] = normalizeParts([values[0] ?? draft[0], values[1] ?? draft[1], values[2] ?? draft[2], draft[3], draft[4]]);
      const boundedDate = clampDateYmd(`${y}-${m}-${d}`, minDate, maxDate);
      const idx = clamp(Number(values[3] ?? shichenIdx) || 0, 0, 12);
      const sel = shichenIndexToClockRange(boundedDate, idx);
      if (onConfirmShichen) onConfirmShichen({ ...sel, location: locDraft ?? undefined });
      else onConfirm(sel.date, sel.midpointTime, locDraft ?? undefined);
      return;
    }
    const [y, m, d, h, min] = normalizeParts(values);
    const boundedDate = clampDateYmd(`${y}-${m}-${d}`, minDate, maxDate);
    onConfirm(boundedDate, `${h}:${min}`, locDraft ?? undefined);
  }

  const switchPrecision = (next: 'minute' | 'shichen') => {
    if (next === precision) return;
    if (next === 'shichen') {
      setShichenIdx(hourToShichenIndex(Number(draft[3]) || 0));
    } else {
      const mid = shichenIndexToClockRange(draftDateStr, shichenIdx).midpointTime.split(':');
      applyDraft([draft[0], draft[1], draft[2], mid[0] ?? '12', mid[1] ?? '00']);
    }
    setPrecision(next);
  };

  const applyCurrentClock = () => {
    if (locDraft) {
      const now = new Date();
      const offset = resolveGlobalZoneOffsetAtDate(now, {
        timeZoneId: locDraft.placeTimeZoneId, timezone: locDraft.placeTimezone,
      });
      setLocDraft({ ...locDraft, placeTimezone: offset });
      const nowParts = toWallClockPartsFromDate(now, offset);
      const d = parseDateParts(nowParts.dateStr, minYear, maxYear) ?? todayParts();
      applyDraft([...d, pad2(nowParts.hour), pad2(nowParts.minute)]);
      return;
    }
    applyDraft([...todayParts(), ...timeNowParts()]);
  };

  const exampleYear = new Date().getFullYear();
  const trimmedQuick = quickText.trim();
  const parsedQuick = precision === 'minute' && trimmedQuick ? parseQuickDateTime(trimmedQuick, minYear, maxYear) : null;
  const quickOutOfRange = parsedQuick ? isDateOutOfBounds(`${parsedQuick[0]}-${parsedQuick[1]}-${parsedQuick[2]}`, minDate, maxDate) : false;
  const quickError = precision === 'minute' && trimmedQuick && (!parsedQuick || quickOutOfRange)
    ? (quickOutOfRange ? `日期须在允许范围内（${minDate ?? minYear} ~ ${maxDate ?? maxYear}）` : `格式支持 ${exampleYear}-12-08 14:30 或 ${exampleYear}12081430`)
    : null;

  const wheelValue = precision === 'shichen'
    ? [draft[0], draft[1], draft[2], String(shichenIdx)]
    : draft;

  return (
    <WheelPickerModal
      open={open}
      title={title}
      columns={columns}
      value={wheelValue}
      onChange={(values) => {
        if (precision === 'shichen') {
          const [y, m, d] = normalizeParts([values[0] ?? draft[0], values[1] ?? draft[1], values[2] ?? draft[2], draft[3], draft[4]]);
          const nextIdx = clamp(Number(values[3] ?? shichenIdx) || 0, 0, 12);
          const mid = shichenIndexToClockRange(`${y}-${m}-${d}`, nextIdx).midpointTime.split(':');
          setShichenIdx(nextIdx);
          setDraft([y, m, d, mid[0] ?? '12', mid[1] ?? '00']);
          setQuickText(`${y}-${m}-${d} ${mid[0] ?? '12'}:${mid[1] ?? '00'}`);
          return;
        }
        const next = normalizeParts(values);
        if (next.some((val, idx) => val !== draft[idx])) applyDraft(next);
      }}
      onCancel={onCancel}
      onConfirm={commitWheelValues}
      headerExtra={
        <>
          <div className="ui-picker-quickbar flex-wrap gap-1.5">
            {allowShichen ? (
              <SegmentedControl<'minute' | 'shichen'>
                size="sm"
                value={precision}
                options={[
                  { value: 'minute', label: '精确时分' },
                  { value: 'shichen', label: '只选时辰' },
                ]}
                onChange={switchPrecision}
              />
            ) : null}
            {precision === 'minute' ? (
              <input
                type="text"
                value={quickText}
                aria-label={`${title}快捷输入`}
                aria-invalid={Boolean(quickError)}
                placeholder={`如 ${exampleYear}-12-08 14:30 或 ${exampleYear}12081430`}
                className={cn('ui-picker-quick-input', quickError && 'border-destructive focus:border-destructive')}
                onChange={(event) => {
                  const text = event.target.value;
                  setQuickText(text);
                  const parsed = parseQuickDateTime(text, minYear, maxYear);
                  if (parsed) {
                    setDraft(parsed);
                    setShichenIdx(hourToShichenIndex(Number(parsed[3]) || 0));
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  commitWheelValues(parseQuickDateTime(quickText, minYear, maxYear) ?? wheelValue);
                }}
              />
            ) : (
              <span className="flex-1 text-[11px] text-muted-foreground">
                将按所选时辰范围排盘（跨 23:00 晚子自动入次日 00:00）
              </span>
            )}
            {quickActions?.map((action) => (
              <button
                key={action.label}
                type="button"
                className="ui-picker-quick-btn"
                onClick={() => {
                  const picked = action.onSelect();
                  const location = locDraft && picked.offset !== undefined
                    ? { ...locDraft, placeTimezone: picked.offset } : locDraft;
                  if (location) globalLocation?.onChange(location);
                  onConfirm(picked.date, picked.time, location ?? undefined);
                }}
              >
                {action.label}
              </button>
            ))}
            {showNowAction ? (
              <button
                type="button"
                className="ui-picker-quick-btn"
                onClick={() => {
                  if (onSelectNow) {
                    commitLocation();
                    onSelectNow();
                  } else {
                    applyCurrentClock();
                  }
                }}
              >
                此刻
              </button>
            ) : null}
          </div>
          {quickError ? (
            <p role="status" className="mt-1 mb-0 text-[11px] font-medium text-destructive">{quickError}</p>
          ) : null}
          {globalLocation && locDraft ? (
            <DateTimeGlobalLocationBar
              dateStr={draftDateStr}
              timeStr={draftTimeStr}
              value={locDraft}
              showTrueSolarToggle={globalLocation.showTrueSolarToggle}
              onChange={setLocDraft}
              onOpenPlacePicker={globalLocation.onOpenPlacePicker}
            />
          ) : null}
        </>
      }
    />
  );
}
