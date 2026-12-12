import type { WheelPickerColumn } from '../../app/components/shared/WheelPickerModal';

export type DateParts = [year: string, month: string, day: string];
export type TimeParts = [hour: string, minute: string];
export type DateTimeParts = [year: string, month: string, day: string, hour: string, minute: string];

export const pad2 = (value: number) => String(value).padStart(2, '0');
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function daysInMonth(year: number, month: number): number {
  if (month !== 2) return [4, 6, 9, 11].includes(month) ? 30 : 31;
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
}

export function todayParts(): DateParts {
  const now = new Date();
  return [String(now.getFullYear()), pad2(now.getMonth() + 1), pad2(now.getDate())];
}

export function timeNowParts(): TimeParts {
  const now = new Date();
  return [pad2(now.getHours()), pad2(now.getMinutes())];
}

export function clampDateYmd(value: string, minDate?: string, maxDate?: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (minDate && /^\d{4}-\d{2}-\d{2}$/.test(minDate) && value < minDate) return minDate;
  if (maxDate && /^\d{4}-\d{2}-\d{2}$/.test(maxDate) && value > maxDate) return maxDate;
  return value;
}

export function isDateOutOfBounds(value: string, minDate?: string, maxDate?: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  if (minDate && /^\d{4}-\d{2}-\d{2}$/.test(minDate) && value < minDate) return true;
  if (maxDate && /^\d{4}-\d{2}-\d{2}$/.test(maxDate) && value > maxDate) return true;
  return false;
}

export function shiftDateTimeByMinutes(dateStr: string, timeStr: string, deltaMinutes: number): { date: string; time: string } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const base = new Date(Date.UTC(y || 2000, (m || 1) - 1, d || 1, hh || 0, (mm || 0) + deltaMinutes));
  return {
    date: `${String(base.getUTCFullYear()).padStart(4, '0')}-${pad2(base.getUTCMonth() + 1)}-${pad2(base.getUTCDate())}`,
    time: `${pad2(base.getUTCHours())}:${pad2(base.getUTCMinutes())}`,
  };
}

/**
 * Parse a quick date input (`YYYYMMDD`, `YYYY-MM-DD`, `YYYY.M.D`, `YYYY年M月D日`, etc.) for solar or lunar wheels.
 */
export function parseQuickDateYmd(
  raw: string,
  { minYear = 1900, maxYear = 2100, isLunar = false, padded = true }: {
    minYear?: number; maxYear?: number; isLunar?: boolean; padded?: boolean;
  } = {},
): DateParts | null {
  const text = raw.trim();
  const match =
    /^(\d{4})(\d{2})(\d{2})$/.exec(text) ??
    /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(text);
  if (!match) return null;
  const rawYear = Number(match[1]);
  const rawMonth = Number(match[2]);
  const rawDay = Number(match[3]);
  if (rawYear < minYear || rawYear > maxYear || rawMonth < 1 || rawMonth > 12) return null;
  const maxDay = isLunar ? 30 : daysInMonth(rawYear, rawMonth);
  if (rawDay < 1 || rawDay > maxDay) return null;
  return padded
    ? [String(rawYear), pad2(rawMonth), pad2(rawDay)]
    : [String(rawYear), String(rawMonth), String(rawDay)];
}

export function parseDateParts(value: string, minYear: number, maxYear: number, quick = false): DateParts | null {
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

export function parseTimeParts(value: string, quick = false): TimeParts | null {
  const text = value.trim();
  const match = quick
    ? /^(\d{2})(\d{2})$/.exec(text) ?? /^(\d{1,2})[:：时](\d{1,2})分?$/.exec(text)
    : /^(\d{1,2}):(\d{1,2})$/.exec(text);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  return [pad2(Number(match[1])), pad2(Number(match[2]))];
}

/**
 * Parse a compact or delimited date+time quick input string (`YYYY-MM-DD HH:mm`, `YYYYMMDDHHmm`, etc.).
 */
export function parseQuickDateTime(
  value: string,
  minYear = 1900,
  maxYear = 2100,
): DateTimeParts | null {
  const text = value.trim();
  const match =
    /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(text) ??
    /^(\d{4})(\d{2})(\d{2})\s+(\d{2})(\d{2})$/.exec(text) ??
    /^(\d{4})(\d{2})(\d{2})\s+(\d{1,2})[:：时](\d{1,2})分?$/.exec(text) ??
    /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:\s+|T)(\d{1,2})[:：时](\d{1,2})分?$/.exec(text);
  if (!match) return null;
  const rawYear = Number(match[1]);
  const rawMonth = Number(match[2]);
  const rawDay = Number(match[3]);
  const rawHour = Number(match[4]);
  const rawMinute = Number(match[5]);
  if (
    rawYear < minYear ||
    rawYear > maxYear ||
    rawMonth < 1 ||
    rawMonth > 12 ||
    rawDay < 1 ||
    rawDay > daysInMonth(rawYear, rawMonth) ||
    rawHour < 0 ||
    rawHour > 23 ||
    rawMinute < 0 ||
    rawMinute > 59
  ) {
    return null;
  }
  return [String(rawYear), pad2(rawMonth), pad2(rawDay), pad2(rawHour), pad2(rawMinute)];
}

export function buildWheelColumn(key: string, label: string, length: number, start: number, flex = 1): WheelPickerColumn {
  return {
    key,
    label,
    flex,
    options: Array.from({ length }, (_, index) => {
      const value = key === 'year' ? String(start + index) : pad2(start + index);
      return { value, label: value + label };
    }),
  };
}
