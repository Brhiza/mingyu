import { asArray, asNumber, asRecord, asString, type UnknownRecord } from '../../../../lib/record-coerce';
import {
  BEIJING_TIMEZONE_HOURS,
  formatCandidateInterval,
  formatCivilDateTime,
  getUtcDateTimeParts,
  shiftUtcTimestampByTimezone,
  type CivilDateTimeParts,
} from '../../../../systems/shared/fixed-offset-time';

export { asArray, asNumber, asRecord, asString, type UnknownRecord } from '../../../../lib/record-coerce';

export function records(value: unknown): UnknownRecord[] {
  return asArray(value).map(asRecord).filter((item) => item !== undefined);
}

export function strings(value: unknown): string[] {
  return asArray(value).map(asString).filter((item) => item !== undefined);
}

export function recordLabels(value: unknown, ...fields: string[]): string[] {
  return records(value).flatMap((row) => {
    const label = fields.map((field) => asString(row[field])).find(Boolean);
    return label === undefined ? [] : [label];
  });
}

export function joinText(values: readonly unknown[], separator = ' · ') {
  return values.map(asString).filter(Boolean).join(separator);
}

export function readFields<T, const Fields extends readonly string[]>(
  row: UnknownRecord | undefined, convert: (value: unknown) => T, ...fields: Fields
): { [Index in keyof Fields]: T } {
  return fields.map((field) => convert(row?.[field])) as { [Index in keyof Fields]: T };
}

export function formatAge(age?: {
  years?: number; months?: number; days?: number;
} | null) {
  const { years, months, days } = age ?? {};
  return `${years ?? 0}岁${months ? `${months}月` : ''}${days ? `${days}天` : ''}`;
}

export function formatGanzhi(
  ganzhi?: { year?: unknown; month?: unknown; day?: unknown; hour?: unknown },
  separator = ' ',
) {
  return joinText([ganzhi?.year, ganzhi?.month, ganzhi?.day, ganzhi?.hour], separator);
}

export interface BoardComponentProps {
  method: string;
  data: unknown;
  result: unknown;
  personName?: string;
}

export function formatPersonalBoardTitle(
  defaultTitle: string,
  personName?: string,
  subjectLabel = defaultTitle,
): string {
  const name = personName?.trim();
  return name ? `${name} 的${subjectLabel}` : defaultTitle;
}

export function unwrapBoardData(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if ('data' in record && record.data && typeof record.data === 'object') {
    return record.data as Record<string, unknown>;
  }
  return record;
}

export function resolveBoardPayload(
  method: string,
  value: unknown,
): { effectiveMethod: string; data: unknown; result: unknown } {
  const rec = asRecord(value);
  const rawData = rec && 'data' in rec ? rec.data : value;
  const dataRec = asRecord(rawData);
  const selected = method === 'random-divination' ? asString(dataRec?.selectedMethod) : undefined;
  if (selected && dataRec) {
    const result = dataRec.result ?? value;
    const child = asRecord(result);
    return {
      effectiveMethod: selected,
      data: child && 'data' in child ? child.data : result,
      result,
    };
  }
  return { effectiveMethod: method, data: rawData, result: value };
}

export function formatCandidateClock(
  timestamp: unknown,
  timezone: unknown,
  localStart?: unknown,
  includeDate = false,
): string {
  const local = asRecord(localStart);
  let clock: string | undefined;
  if (local && ['year', 'month', 'day', 'hour', 'minute', 'second'].every((key) => Number.isInteger(local[key]))) {
    const formatted = formatCivilDateTime(local as unknown as CivilDateTimeParts);
    const date = new Date(`${formatted}Z`);
    if (Number.isFinite(date.getTime()) && date.toISOString() === `${formatted}.000Z`) clock = formatted;
  }

  if (!clock) {
    const instant = asNumber(timestamp);
    if (instant === undefined || !Number.isFinite(new Date(instant).getTime())) return '—';
    const offset = asNumber(timezone) ?? BEIJING_TIMEZONE_HOURS;
    const shifted = new Date(shiftUtcTimestampByTimezone(instant, offset));
    if (!Number.isFinite(shifted.getTime())) return '—';
    clock = formatCivilDateTime(getUtcDateTimeParts(shifted));
  }
  return includeDate ? clock.replace('T', ' ') : clock.slice(-8, -3);
}

export function candidateWindows(rows: readonly {
  startTimestamp?: unknown; endTimestamp?: unknown; timezone?: unknown; localStart?: unknown;
}[]) {
  const mixedOffsets = rows.some((row) => row.timezone !== rows[0]?.timezone);
  return rows.map((row) => {
    const { startTime, endTime } = formatCandidateInterval(
      formatCandidateClock(row.startTimestamp, row.timezone, row.localStart, true),
      formatCandidateClock(row.endTimestamp, row.timezone, undefined, true),
    );
    const tz = asNumber(row.timezone);
    const offset = mixedOffsets && tz !== undefined ? ` UTC${tz >= 0 ? '+' : ''}${tz}` : '';
    return { startTime, endTime, label: startTime + offset, span: `${startTime}–${endTime}${offset}` };
  });
}
