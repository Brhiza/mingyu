import * as React from 'react';
import { dateFieldYears, type DateFieldProps } from './date-field';
import { PickerDialog, usePickerDraft } from './picker-dialog';
import { buildWheelColumn, clamp, clampDateYmd, daysInMonth, isDateOutOfBounds, pad2, parseDateParts, todayParts, type DateParts } from './date-picker-utils';

export function DateFieldDialog({ onClose, ...props }: DateFieldProps & { onClose: () => void }) {
  const { minDate, maxDate, defaultPickerValue, showTodayAction } = props;
  const [safeMinYear, safeMaxYear] = dateFieldYears(props);
  const parsed = parseDateParts(props.value, safeMinYear, safeMaxYear);
  const picker = usePickerDraft(() => {
    const base = parsed ?? parseDateParts(defaultPickerValue ?? '', safeMinYear, safeMaxYear) ?? todayParts();
    const clamped = clampDateYmd(base.join('-'), minDate, maxDate);
    return parseDateParts(clamped, safeMinYear, safeMaxYear) ?? base;
  }, '-', true, props.value);
  const [draftYear, draftMonth] = picker.draft;
  const dayCount = daysInMonth(Number(draftYear) || 1995, Number(draftMonth) || 1);
  const columns = React.useMemo(() => [
    buildWheelColumn('year', '年', safeMaxYear - safeMinYear + 1, safeMinYear, 1.2),
    buildWheelColumn('month', '月', 12, 1),
    buildWheelColumn('day', '日', dayCount, 1),
  ], [safeMinYear, safeMaxYear, dayCount]);

  function normalize(parts: string[]): DateParts {
    const y = clamp(Number(parts[0] ?? draftYear) || 1995, safeMinYear, safeMaxYear);
    const m = clamp(Number(parts[1] ?? draftMonth) || 1, 1, 12);
    const day = clamp(Number(parts[2] ?? picker.draft[2]) || 1, 1, daysInMonth(y, m));
    return [String(y), pad2(m), pad2(day)];
  }
  function finish(parts: DateParts) {
    return clampDateYmd(parts.join('-'), minDate, maxDate);
  }
  const validateQuick = (_raw: string, matched: DateParts | null): string | null => {
    if (!matched) return `请输入 ${safeMinYear}–${safeMaxYear} 年有效日期（如 19950812 或 1995-08-12）`;
    const candidate = matched.join('-');
    if (isDateOutOfBounds(candidate, minDate, maxDate)) {
      if (minDate && maxDate) return `日期须在 ${minDate} 至 ${maxDate} 之间`;
      if (minDate) return `日期不能早于 ${minDate}`;
      if (maxDate) return `日期不能晚于 ${maxDate}`;
    }
    return null;
  };
  const shortcutToday = (): DateParts => {
    const clamped = clampDateYmd(todayParts().join('-'), minDate, maxDate);
    return parseDateParts(clamped, safeMinYear, safeMaxYear) ?? todayParts();
  };
  return <PickerDialog {...props} kind="date" columns={columns} picker={picker} onClose={onClose}
    parseQuick={(val) => parseDateParts(val, safeMinYear, safeMaxYear, true)} validateQuick={validateQuick}
    normalize={normalize} finish={finish} shortcut={showTodayAction ? shortcutToday : undefined} />;
}
