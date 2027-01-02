import { DomainError } from './domain-error-base';

const calendarAliases = {
  solar: ['公历', '阳历'], lunar: ['农历', '阴历'],
};

export function normalizeCalendar(value: unknown): unknown {
  // Calendar labels are exact. Leading or trailing spaces must reach the strict schema.
  return Object.entries(calendarAliases).find(([, names]) => names.some((name) => name === value))?.[0] ?? value;
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export interface ParsedDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour?: number;
  minute?: number;
  second?: number;
  timezone?: number;
}

export function normalizationError(message: string, path: string, code = 'custom'): never {
  throw new DomainError('INPUT_VALIDATION_ERROR', message, { path, issues: [{ path, message, code }] });
}

export function normalizeBirthAt<T>(path: string, normalize: () => T): T {
  try {
    return normalize();
  } catch (cause) {
    if (!(cause instanceof DomainError)) throw cause;
    const prefix = (field?: string) => field ? `${path}.${field}` : path;
    throw new DomainError(cause.code, cause.message, { path: prefix(cause.path), cause,
      issues: cause.issues?.map((issue) => ({ ...issue, path: prefix(issue.path) })) });
  }
}

export function birthNumber(value: unknown, whole = false): number | undefined {
  const pattern = whole ? /^-?\d+$/ : /^-?\d+(?:\.\d+)?$/;
  const number = typeof value === 'string' && pattern.test(value.trim()) ? Number(value) : value;
  const valid = whole ? Number.isSafeInteger : Number.isFinite;
  return typeof number === 'number' && valid(number) ? (number === 0 ? 0 : number) : undefined;
}

export function clockNumber(value: unknown, field: string, max: number): number | undefined {
  if (value === undefined) return undefined;
  const number = birthNumber(value, true);
  if (number === undefined || number < 0 || number > max) {
    const code = number === undefined ? 'invalid_type' : number > max ? 'too_big' : 'too_small';
    normalizationError(`出生时间 ${field} 须为 0 至 ${max} 的整数。`, field.startsWith('timezone') ? 'timezone' : field, code);
  }
  return number;
}

export const clockFields = [['hour', 23], ['minute', 59], ['second', 59]] as const;
export const unknownClockText = /^(?:unknown|未知)$/i;

export function parseClockString(raw: string): { hour: number; minute: number; second?: number; timezone?: number } | null {
  const s = raw.trim();
  const iso = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.\d+)?)?\s*(Z|([+-])(\d{2}):?(\d{2}))?$/i.exec(s);
  const spoken = iso ? null : /^(\d{1,2})\s*[点时]\s*(?:(半|整)|(\d+)$|(?:(\d+)\s*分)?\s*(?:(\d+)\s*秒)?)$/.exec(s);
  if (!iso && !spoken) return null;
  const hour = clockNumber(iso?.[1] ?? spoken?.[1], 'hour', 23)!;
  const minute = clockNumber(iso?.[2] ?? spoken?.[3] ?? spoken?.[4], 'minute', 59) ?? (spoken?.[2] === '半' ? 30 : 0);
  const rawSecond = iso?.[3] ?? spoken?.[5];
  const second = rawSecond === undefined ? undefined : clockNumber(rawSecond, 'second', 59)!;
  let timezone = iso?.[4]?.toUpperCase() === 'Z' ? 0 : iso?.[5]
    ? (iso[5] === '-' ? -1 : 1) * (clockNumber(iso[6], 'timezone hour', 23)! + clockNumber(iso[7], 'timezone minute', 59)! / 60)
    : undefined;
  if (timezone !== undefined) {
    if (timezone < -12 || timezone > 14) {
      normalizationError('timezone 需在 UTC-12 到 UTC+14 之间。', 'timezone', timezone > 14 ? 'too_big' : 'too_small');
    }
    if (timezone === 0) timezone = 0;
  }
  return {
    hour, minute,
    ...(second === undefined ? {} : { second }),
    ...(timezone === undefined ? {} : { timezone }),
  };
}

export function parseLooseDateTimeString(raw: string): ParsedDateTimeParts | null {
  if (/农历|阴历|\blunar\b/i.test(raw)) {
    normalizationError('出生日期字符串不能使用农历或阴历，请显式提供公历日期，或使用包含 calendar 的结构化输入标注历法。', 'calendar');
  }
  const s = raw.trim().replace(/^(?:公历|阳历)\s*|\s*(?:公历|阳历)$/gi, '');
  const date = /^(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})日?/.exec(s);
  if (!date) return null;
  const [, year, month, day] = date;
  const remainder = s.slice(date[0].length).replace(/^[\sTt,，]+/, '');
  const clock = remainder && !unknownClockText.test(remainder)
    ? parseClockString(remainder)
    : undefined;
  if (remainder && !unknownClockText.test(remainder) && !clock) normalizationError('出生时间格式无效。', 'clock');
  return {
    year: Number(year), month: Number(month), day: Number(day),
    ...clock,
  };
}

export function parseStrictYmdHm(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return undefined;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const parsed = new Date(`${date}T${time}:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.getUTCDate() !== day || hour > 23) return undefined;
  return { year, month, day, hour, minute, second: 0 };
}
