import { SIXTY_CYCLE } from '../../systems/shared/ganzhi-constants';

export interface BaziReversePillars {
  year: string;
  month: string;
  day: string;
  hour: string;
}

export interface BaziReverseSource {
  pillars: BaziReversePillars;
  intervalStart: string;
  intervalEnd: string;
  startTimestamp?: number;
  endTimestamp?: number;
  endExclusive?: true;
  timezone?: 8;
  representativeYear?: number;
  representativeMonth?: number;
  representativeDay?: number;
  representativeHour?: number;
  representativeMinute?: number;
  representativeSecond?: number;
}

const reversePillars = new Set<string>(SIXTY_CYCLE);

function parseReverseEndpoint(value: unknown): number {
  if (typeof value !== 'string') return NaN;
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(Z|[+-]\d{2}:\d{2})?$/.exec(value.trim());
  if (!match) return NaN;
  const civil = `${match[1]}T${match[2]}`;
  const date = new Date(`${civil}Z`);
  if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(`${civil}.`)) return NaN;
  return Date.parse(civil + (match[3] ?? '+08:00'));
}

export function decodeBaziReverseSource(raw: unknown): BaziReverseSource | null {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const { pillars, intervalStart, intervalEnd, startTimestamp, endTimestamp, endExclusive, timezone, offsetHours } = value;
    if (!pillars || !(['year', 'month', 'day', 'hour'] as const).every((key) => reversePillars.has(pillars[key]))) return null;
    const start = parseReverseEndpoint(intervalStart);
    const end = parseReverseEndpoint(intervalEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return null;
    if ((startTimestamp !== undefined && !Number.isSafeInteger(startTimestamp)) ||
        (endTimestamp !== undefined && !Number.isSafeInteger(endTimestamp)) ||
        (startTimestamp !== undefined && endTimestamp !== undefined && startTimestamp >= endTimestamp) ||
        (endExclusive !== undefined && endExclusive !== true) ||
        (timezone !== undefined && timezone !== 8 && timezone !== 'Asia/Shanghai') ||
        (offsetHours !== undefined && offsetHours !== 8)) return null;
    // V1 labeled its fixed Beijing offset with the IANA name.
    return timezone === 'Asia/Shanghai' ? { ...value, timezone: 8 } : value as BaziReverseSource;
  } catch {
    return null;
  }
}

export function readCaseReverseSources(obj: Record<string, unknown>, input: Record<string, unknown>): unknown[] {
  const sources = obj === input
    ? [obj.reverseSource, obj.birthReverseSource]
    : [obj.reverseSource, input.reverseSource, obj.birthReverseSource, input.birthReverseSource];
  return sources.filter((value) => value != null && (typeof value !== 'string' || value.trim()));
}

export interface TimeReverseBirthRange {
  startTimestamp: number;
  endTimestamp: number;
  endExclusive: true;
  timeStandard: 'civil' | 'true-solar';
  timezone?: number;
  timeZoneId?: string;
  longitude?: number;
}

export function isValidIanaTimeZoneId(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim() || /^[+-]/.test(value.trim())) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value.trim() });
    return true;
  } catch {
    return false;
  }
}

export function hasInvalidCaseTimeZone(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const person = raw as Record<string, unknown>;
  return [person, person.input].some((source) => {
    if (!source || typeof source !== 'object') return false;
    const { timeZoneId, timeReverseBirthRange } = source as Record<string, unknown>;
    const rangeZone = (timeReverseBirthRange as Partial<TimeReverseBirthRange> | undefined)?.timeZoneId;
    return [timeZoneId, rangeZone].some((zone) => zone !== undefined && !isValidIanaTimeZoneId(zone));
  });
}

export function decodeTimeReverseBirthRange(raw: unknown): TimeReverseBirthRange | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { startTimestamp, endTimestamp, endExclusive, timeStandard, timezone, timeZoneId, longitude } =
    raw as TimeReverseBirthRange;
  if (![startTimestamp, endTimestamp].every((value) => Number.isSafeInteger(value) && value % 1000 === 0 && Number.isFinite(new Date(value).getTime())) ||
      endExclusive !== true || (timeStandard !== 'civil' && timeStandard !== 'true-solar') ||
      endTimestamp <= startTimestamp ||
      // Allow the engine's three-second tolerance for apparent solar time.
      endTimestamp - startTimestamp > (timeStandard === 'true-solar' ? 7_203_000 : 7_200_000) ||
      (timeZoneId !== undefined
        ? typeof timeZoneId !== 'string' || !timeZoneId.trim() || timezone !== undefined
        : typeof timezone !== 'number' || !Number.isFinite(timezone) || timezone < -12 || timezone > 14) ||
      (timeStandard === 'true-solar'
        ? typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180
        : longitude !== undefined)) return;
  return { startTimestamp, endTimestamp, endExclusive, timeStandard, timezone, timeZoneId, longitude };
}

export function timeReverseRangePayload(range: TimeReverseBirthRange) {
  const { startTimestamp, endTimestamp, endExclusive: _endExclusive, ...basis } = range;
  return { ...basis, start: new Date(startTimestamp).toISOString(), end: new Date(endTimestamp).toISOString() };
}
