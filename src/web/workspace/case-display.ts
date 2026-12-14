import { EARTHLY_BRANCHES } from '../../systems/shared/ganzhi-constants';
import { civilShichenHours, civilShichenIndex } from '../../systems/shared/shichen';
import { asRecord } from '../../lib/record-coerce';
import { optionalString } from '../browser-storage';
import type { PersonalCase } from './case-codec';

export interface ShichenOption {
  index: number;
  branch: string;
  label: string;
  range: string;
  hour: number;
  minute: number;
}

const clockLabel = (hour: number) => String(hour).padStart(2, '0');

export const BIRTH_TIME_OPTIONS: readonly ShichenOption[] = Object.freeze(
  ([...EARTHLY_BRANCHES, '子'] as const).map((branch, index) => {
    const early = index === 0;
    const late = index === 12;
    const { startHour: start, endHour } = civilShichenHours(index);
    const hour = endHour - 1;
    return {
      index, branch, hour, minute: early || late ? 30 : 0,
      label: `${early ? '早' : late ? '晚' : ''}${branch}时`,
      range: `${clockLabel(start)}:00-${clockLabel(hour)}:59`,
    };
  }),
);

export interface BirthTimeDropdownOption {
  value: string;
  label: string;
}

export function getBirthTimeDropdownOptions(allowUnknownTime = true): BirthTimeDropdownOption[] {
  return [
    { value: '', label: '请选择时辰' },
    ...BIRTH_TIME_OPTIONS.map((item) => ({
      value: String(item.index),
      label: `${item.label}（${item.range}）`,
    })),
    ...(allowUnknownTime ? [{ value: 'unknown', label: '未知时辰' }] : []),
  ];
}

export function getTimeIndexFromClock(hour: number, minute = 0): number {
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59 || hour < 0 || hour > 24) return -1;
  if (hour === 24 && minute !== 0) return -1;
  return civilShichenIndex(hour);
}

export function getTrueSolarTimeHintLabel(
  birthHour: number | string | undefined,
  birthMinute: number | string | undefined,
): string {
  if (birthHour === '' || birthHour === undefined || birthMinute === '' || birthMinute === undefined) {
    return '';
  }
  const hour = Number(birthHour);
  const minute = Number(birthMinute);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return '';
  }
  const idx = getTimeIndexFromClock(hour, minute);
  const matched = BIRTH_TIME_OPTIONS[idx];
  return matched ? `当前对应时辰：${matched.label}（${matched.range}）` : '';
}

export type TimeIndexValue = number | 'unknown' | '';

export interface CaseLifeEvent {
  year: number;
  summary: string;
}

export function normalizeCaseLifeEvents(raw: unknown): CaseLifeEvent[] {
  const events: CaseLifeEvent[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const event = asRecord(item);
    const year = Number(event?.year);
    const summary = optionalString(event?.summary)?.trim();
    if (Number.isInteger(year) && year >= 1900 && year <= 2199 && summary) {
      events.push({ year, summary });
    }
  }
  return events.slice(0, 30);
}

export function formatCaseLifeEventsForPrompt(events: readonly CaseLifeEvent[] | undefined): string {
  if (!events?.length) return '';
  return `【已验证人生大事】\n${events.map((e) => `${e.year}年：${e.summary}`).join('；')}`;
}

export function normalizeTimeIndex(raw: unknown): TimeIndexValue {
  if (raw === 'unknown' || raw === -1 || raw === '-1') return 'unknown';
  if (raw === '' || raw === null || raw === undefined) return '';
  const num = Number(raw);
  if (Number.isInteger(num) && num >= 0 && num <= 12) return num;
  return '';
}

export function buildBirthText(person: Pick<PersonalCase, 'year' | 'month' | 'day'>): string {
  const y = String(person.year || '').trim();
  const m = String(person.month || '').trim();
  const d = String(person.day || '').trim();
  if (!y || !m || !d) return '日期未完整';
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

export function formatBirthTimeText(person: Partial<PersonalCase>): string {
  if (person.reverseSource) {
    const { intervalStart, intervalEnd } = person.reverseSource;
    return `北京时间 ${intervalStart} 至 ${intervalEnd}（不含终点）`;
  }
  if (person.useTrueSolarTime || (person.birthHour !== '' && person.birthHour !== undefined && person.birthMinute !== '' && person.birthMinute !== undefined)) {
    if (person.birthHour === '' || person.birthHour === undefined || person.birthMinute === '' || person.birthMinute === undefined) {
      return '时间待补充';
    }
    const hh = String(person.birthHour).padStart(2, '0');
    const mm = String(person.birthMinute).padStart(2, '0');
    return `${hh}:${mm}${person.birthTimeKind === 'candidate-midpoint' || person.timeReverseBirthRange ? '（候选区间中点）' : ''}`;
  }
  if (person.timeIndex === 'unknown') return '未知时辰';
  if (person.timeIndex === '' || person.timeIndex === undefined) return '时辰待补充';
  return BIRTH_TIME_OPTIONS[Number(person.timeIndex)]?.label ?? '时辰待补充';
}

export function formatCaseBirthSummary(person: Partial<PersonalCase>): string {
  const calendar = person.calendar === 'lunar' ? '农历' : '公历';
  const date = person.year && person.month && person.day
    ? `${person.year}-${String(person.month).padStart(2, '0')}-${String(person.day).padStart(2, '0')}`
    : '日期待补';
  return `${calendar} ${date} · ${formatBirthTimeText(person)}`;
}

export function formatCaseSummary(person: Partial<PersonalCase>): string {
  const calLabel = person.reverseSource
    ? '四柱日期'
    : person.calendar === 'lunar'
      ? `农历${person.isLeapMonth ? '闰' : ''}`
      : '公历';
  const datePart = buildBirthText({
    year: String(person.year ?? ''),
    month: String(person.month ?? ''),
    day: String(person.day ?? ''),
  });
  const timePart = formatBirthTimeText(person);
  const placePart = person.birthPlace?.trim() ? ` · ${person.birthPlace.trim()}` : '';
  return `${calLabel} ${datePart} · ${timePart}${placePart}`;
}

const CASE_NUMERIC_LIMITS = {
  month: 12,
  day: 31,
  birthHour: 23,
  birthMinute: 59,
  birthSecond: 59,
} as const;

export function clampNumericField(
  key: 'year' | 'month' | 'day' | 'birthHour' | 'birthMinute' | 'birthSecond',
  rawValue: string,
): string {
  const digits = rawValue.replace(/\D+/g, '');
  if (key === 'year') return digits.slice(0, 4);
  const sliced = digits.slice(0, 2);
  const limit = CASE_NUMERIC_LIMITS[key];
  return Number(sliced) > limit ? String(limit) : sliced;
}
