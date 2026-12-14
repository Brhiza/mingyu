import { SIXTY_CYCLE } from '../../systems/shared/ganzhi-constants';
import type { z } from 'zod';
import type { baziBirthRange } from '../../schemas/shared';

export type BaziReverseRangeRules = z.input<typeof baziBirthRange>['rules'];

export interface BaziReversePillars {
  year: string;
  month: string;
  day: string;
  hour: string;
}

export interface BaziReverseSource {
  pillars: BaziReversePillars;
  rules?: BaziReverseRangeRules;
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
    if ((startTimestamp !== undefined && startTimestamp !== start) ||
        (endTimestamp !== undefined && endTimestamp !== end) ||
        end - start > 7_200_000 ||
        (endExclusive !== undefined && endExclusive !== true) ||
        (timezone !== undefined && timezone !== 8 && timezone !== 'Asia/Shanghai') ||
        (offsetHours !== undefined && offsetHours !== 8)) return null;
    const { offsetHours: _legacyOffset, ...source } = value;
    return timezone === 'Asia/Shanghai' || offsetHours === 8 ? { ...source, timezone: 8 } : source as BaziReverseSource;
  } catch {
    return null;
  }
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

type CaseReverseRange = TimeReverseBirthRange & { pillars?: BaziReversePillars; rules?: BaziReverseRangeRules };

type ReverseProfile = {
  reverseSource?: BaziReverseSource | null;
  timeReverseBirthRange?: TimeReverseBirthRange;
};

export function caseReverseRange(person: ReverseProfile): CaseReverseRange | undefined {
  const source = person.reverseSource;
  if (!source) return person.timeReverseBirthRange;
  return {
    startTimestamp: parseReverseEndpoint(source.intervalStart),
    endTimestamp: parseReverseEndpoint(source.intervalEnd),
    endExclusive: true, timeStandard: 'civil', timezone: 8,
    pillars: source.pillars, rules: source.rules,
  };
}

export function describeCaseRange(person?: ReverseProfile) {
  if (!person) return '';
  const range = caseReverseRange(person);
  if (!range) return '';
  const { start, end } = caseRangeEndpoints(range);
  return `[${start}, ${end})`;
}

function caseRangeEndpoints(range: CaseReverseRange) {
  const iso = (ts: number) => range.pillars
    ? new Date(ts + 8 * 3600_000).toISOString().replace('.000Z', '+08:00')
    : new Date(ts).toISOString().replace('.000Z', 'Z');
  return { start: iso(range.startTimestamp), end: iso(range.endTimestamp) };
}

export function timeReverseRangePayload(range: CaseReverseRange) {
  if (range.pillars && !range.rules) throw new RangeError('四柱候选缺少换年和换日口径，请重新反推并选择区间。');
  const { startTimestamp: _start, endTimestamp: _end, endExclusive: _exclusive, ...basis } = range;
  return { ...basis, ...caseRangeEndpoints(range) };
}
