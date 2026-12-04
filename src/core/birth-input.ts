import { DomainError } from './domain-error';
import { lunarToCivilDate } from '../systems/birth-time';
import { listCivilTimeCandidates } from '../systems/shared/civil-time';
import type { NormalizeToolInputOptions } from './tool-input-normalizer';

const calendarAliases = {
  solar: ['公历', '阳历'], lunar: ['农历', '阴历'],
};

function normalizeCalendar(value: unknown): unknown {
  // Calendar labels are exact. Leading or trailing spaces must reach the strict schema.
  return Object.entries(calendarAliases).find(([, names]) => names.some((name) => name === value))?.[0] ?? value;
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

interface ParsedDateTimeParts {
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

function clockNumber(value: unknown, field: string, max: number): number | undefined {
  if (value === undefined) return undefined;
  const number = birthNumber(value, true);
  if (number === undefined || number < 0 || number > max) {
    const code = number === undefined ? 'invalid_type' : number > max ? 'too_big' : 'too_small';
    normalizationError(`出生时间 ${field} 须为 0 至 ${max} 的整数。`, field.startsWith('timezone') ? 'timezone' : field, code);
  }
  return number;
}

function parseLooseDateTimeString(raw: string): ParsedDateTimeParts | null {
  if (/农历|阴历|\blunar\b/i.test(raw)) {
    normalizationError('出生日期字符串不能使用农历或阴历，请显式提供公历日期，或使用包含 calendar 的结构化输入标注历法。', 'calendar');
  }
  const s = raw.trim().replace(/^(?:公历|阳历)\s*|\s*(?:公历|阳历)$/gi, '');
  const date = /^(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})日?/.exec(s);
  if (!date) return null;
  const [, year, month, day] = date;
  const remainder = s.slice(date[0].length).replace(/^[\sT,，]+/, '');
  const clock = remainder
    ? parseClockString(remainder)
    : undefined;
  if (remainder && !clock) normalizationError('出生时间格式无效。', 'clock');
  return {
    year: Number(year), month: Number(month), day: Number(day),
    ...clock,
  };
}

function parseClockString(raw: string): { hour: number; minute: number; second: number; timezone?: number } | null {
  const s = raw.trim();
  const iso = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.\d+)?)?\s*(Z|([+-])(\d{2}):?(\d{2}))?$/i.exec(s);
  const spoken = iso ? null : /^(\d{1,2})\s*[点时]\s*(半|整|(?:(\d+)\s*分?)?)\s*(?:(\d+)\s*秒)?$/.exec(s);
  if (!iso && !spoken) return null;
  const hour = clockNumber(iso?.[1] ?? spoken?.[1], 'hour', 23)!;
  const minute = clockNumber(iso?.[2] ?? spoken?.[3], 'minute', 59) ?? (spoken?.[2] === '半' ? 30 : 0);
  const second = clockNumber(iso?.[3] ?? spoken?.[4], 'second', 59) ?? 0;
  const timezone = iso?.[4]?.toUpperCase() === 'Z' ? 0 : iso?.[5]
    ? (iso[5] === '-' ? -1 : 1) * (clockNumber(iso[6], 'timezone hour', 23)! + clockNumber(iso[7], 'timezone minute', 59)! / 60)
    : undefined;
  return { hour, minute, second, ...(timezone === undefined ? {} : { timezone }) };
}

function birthNumber(value: unknown, whole = false): number | undefined {
  const pattern = whole ? /^-?\d+$/ : /^-?\d+(?:\.\d+)?$/;
  const number = typeof value === 'string' && pattern.test(value.trim()) ? Number(value) : value;
  const valid = whole ? Number.isSafeInteger : Number.isFinite;
  return typeof number === 'number' && valid(number) ? number : undefined;
}

const clockFields = [['hour', 23], ['minute', 59], ['second', 59]] as const;
const unknownClockText = /^(?:unknown|未知)$/i;

export type BirthShape =
  | { kind: 'clock' }
  | { kind: 'qimen' }
  | { kind: 'astro'; allowLocationName: boolean; clockMode: 'exact' | 'date-only' | 'allow-unknown'; preserveMissingTimezone?: boolean };

function readFlatBirthClock(out: Record<string, unknown>) {
  return {
    hour: clockNumber(out.hour, 'hour', 23),
    minute: clockNumber(out.minute, 'minute', 59),
    second: clockNumber(out.second, 'second', 59),
  };
}

function coerceBirthNumber(out: Record<string, unknown>, key: string) {
  const number = birthNumber(out[key]);
  if (number !== undefined) out[key] = number;
}

function normalizeBirthTimezone(out: Record<string, unknown>, defaultTimezone?: number) {
  if (out.timezone === undefined && out.timeZoneId === undefined) {
    if (defaultTimezone !== undefined) out.timezone = defaultTimezone;
  } else {
    coerceBirthNumber(out, 'timezone');
  }
}

function normalizeNestedBirthClock(out: Record<string, unknown>) {
  const flat = readFlatBirthClock(out);
  if (out.clock === undefined) {
    const clock = exactClockFromParts(flat);
    if (clock) out.clock = { kind: 'exact', ...clock };
  } else if (typeof out.clock === 'string') {
    if (unknownClockText.test(out.clock.trim())) {
      out.clock = { kind: 'unknown' };
    } else {
      const parsedClock = parseClockString(out.clock);
      if (!parsedClock) normalizationError('出生时间格式无效。', 'clock');
      const { timezone, ...time } = parsedClock;
      out.clock = { kind: 'exact', ...time };
      if (out.timezone === undefined && out.timeZoneId === undefined && timezone !== undefined) out.timezone = timezone;
    }
  } else if (isPlainRecord(out.clock)) {
    const c: Record<string, unknown> = { ...out.clock };
    if (c.kind === undefined) {
      if (c.hour !== undefined || c.minute !== undefined || c.second !== undefined) c.kind = 'exact';
      else if (birthNumber(c.index, true) !== undefined) c.kind = 'shichen';
      else c.kind = 'unknown';
    }
    if (c.kind === 'exact') {
      const { hour, minute, second } = normalizeBirthAt('clock', () => readFlatBirthClock(c));
      if (hour !== undefined) c.hour = hour;
      c.minute = minute ?? 0;
      c.second = second ?? 0;
    }
    out.clock = c;
  }

  for (const [key] of clockFields) delete out[key];
  delete out.latitude;
  delete out.locationName;
}

function exactClockFromParts({ hour, minute, second }: ReturnType<typeof readFlatBirthClock>) {
  if (hour !== undefined) return { hour, minute: minute ?? 0, second: second ?? 0 };
  if (minute !== undefined || second !== undefined) normalizationError('出生时间缺少 hour。', 'hour');
}

function mergeFlatBirthClock(out: Record<string, unknown>, shape: Extract<BirthShape, { kind: 'qimen' | 'astro' }>) {
  const clock = out.clock;
  const qimen = shape.kind === 'qimen';
  const allowUnknown = shape.kind === 'astro' && shape.clockMode !== 'exact';
  const hasFlatTime = clockFields.some(([key]) => out[key] !== undefined);

  if (isPlainRecord(clock)) {
    if (clock.kind === 'unknown' || clock.kind === 'shichen') {
      if (qimen) {
        normalizationError('奇门终身局需要精确的出生时分秒，无法将未知时间或时辰范围换算为确切时间。', 'clock.kind');
      }
      if (!allowUnknown || clock.kind === 'shichen' || hasFlatTime || clockFields.some(([key]) => clock[key] !== undefined)) {
        normalizationError('此方法无法将未知时间或时辰范围换算为确切出生时间。', 'clock.kind');
      }
    } else if (clock.kind !== undefined && clock.kind !== 'exact') {
      normalizationError('出生时间 clock.kind 无效。', 'clock.kind');
    }
    for (const [key, max] of clockFields) {
      if (out[key] === undefined) out[key] = normalizeBirthAt('clock', () => clockNumber(clock[key], key, max));
    }
  } else if (typeof clock === 'string') {
    if (unknownClockText.test(clock.trim())) {
      if (qimen) normalizationError('奇门终身局需要精确的出生时分秒，无法将未知时间换算为确切时间。', 'clock');
      if (!allowUnknown || hasFlatTime) {
        normalizationError('此方法无法将未知时间或时辰范围换算为确切出生时间。', 'clock');
      }
    } else {
      const parsed = parseClockString(clock);
      if (!parsed) normalizationError(qimen ? '出生时间格式无效。' : '此方法需要有效的公历出生时间。', 'clock');
      for (const [key] of clockFields) {
        if (out[key] === undefined) out[key] = parsed[key];
      }
      if (out.timezone === undefined && out.timeZoneId === undefined && (!qimen || parsed.timezone !== undefined)) {
        out.timezone = parsed.timezone;
      }
    }
  }
  delete out.clock;
}

function normalizeQimenBirthClock(out: Record<string, unknown>) {
  delete out.latitude;
  delete out.locationName;
  delete out.coordinateAccuracy;
  Object.assign(out, exactClockFromParts(readFlatBirthClock(out)));
}

function normalizeAstroBirth(
  out: Record<string, unknown>,
  opts: NormalizeToolInputOptions,
  shape: Extract<BirthShape, { kind: 'astro' }>,
) {
  if (out.calendar === 'lunar' || out.calendar === '农历' || out.calendar === '阴历' || out.leapMonth === true) {
    normalizationError('此方法需要公历出生日期。', 'calendar');
  }

  const { allowLocationName, clockMode, preserveMissingTimezone } = shape;
  const unknownClock = typeof out.clock === 'string' ? unknownClockText.test(out.clock.trim())
    : isPlainRecord(out.clock) && out.clock.kind === 'unknown';
  const requireExactClock = clockMode !== 'date-only' && !unknownClock;
  mergeFlatBirthClock(out, shape);
  delete out.calendar;
  delete out.leapMonth;
  if (!allowLocationName) delete out.locationName;

  const allowImplicitZeroMinute = clockMode === 'allow-unknown';
  for (const [key, max] of clockFields) {
    const value = clockNumber(out[key], key, max);
    if (requireExactClock && value === undefined && (key === 'hour' || (key === 'minute' && !allowImplicitZeroMinute))) {
      normalizationError(`精确出生时间缺少 ${key}。`, key);
    }
    if (value !== undefined || requireExactClock) out[key] = value ?? 0;
    else delete out[key];
  }

  const filledDefaultCoord = out.latitude === undefined || out.longitude === undefined;
  for (const [key, fallback] of [['latitude', opts.defaultLatitude ?? 39.9042], ['longitude', opts.defaultLongitude ?? 116.4074]] as const) {
    if (out[key] === undefined) out[key] = fallback;
    else coerceBirthNumber(out, key);
  }
  if (filledDefaultCoord && allowLocationName && (out.coordinateAccuracy === undefined || out.coordinateAccuracy === 'user-provided')) {
    out.coordinateAccuracy = 'unspecified';
  }
  normalizeBirthTimezone(out, preserveMissingTimezone ? undefined : opts.defaultTimezone ?? 8);
}

export function parseLooseBirth(raw: unknown, opts: NormalizeToolInputOptions, shape: BirthShape): unknown {
  if (typeof raw === 'string') {
    const parsed = parseLooseDateTimeString(raw);
    if (!parsed) return raw;
    if (shape.kind === 'qimen' && parsed.hour === undefined) {
      normalizationError('奇门终身局需要精确的出生时分秒，日期字符串须包含具体时刻（如 "1990-05-15 10:30"）。', 'hour');
    }
    raw = shape.kind === 'clock' && parsed.hour === undefined ? { ...parsed, clock: { kind: 'unknown' } } : parsed;
  }
  if (!isPlainRecord(raw)) return raw;

  const out = { ...raw };
  for (const key of ['year', 'month', 'day'] as const) {
    const number = birthNumber(out[key], true);
    if (number !== undefined) out[key] = number;
  }

  if (shape.kind === 'astro') {
    normalizeAstroBirth(out, opts, shape);
    return out;
  }
  if (shape.kind === 'clock') {
    normalizeNestedBirthClock(out);
  } else {
    mergeFlatBirthClock(out, shape);
    normalizeQimenBirthClock(out);
  }
  normalizeBirthTimezone(out, opts.defaultTimezone ?? 8);
  coerceBirthNumber(out, 'longitude');
  if (out.calendar !== undefined) out.calendar = normalizeCalendar(out.calendar);
  return out;
}

export const dualBirthFields = ['year', 'month', 'day', 'hour', 'minute', 'second', 'clock', 'calendar', 'leapMonth',
  'timezone', 'timeZoneId', 'latitude', 'longitude', 'locationName', 'coordinateAccuracy',
  'applyChinaDst', 'timeStandard', 'useTrueSolarTime'] as const;

function explicitBirthFields(value: Record<string, unknown>) {
  const fields = { ...value };
  let embeddedTimezone: number | undefined;
  if (typeof fields.clock === 'string') {
    if (unknownClockText.test(fields.clock.trim())) fields.clock = { kind: 'unknown' };
    else {
      const parsed = parseClockString(fields.clock);
      if (parsed) {
        const { timezone, ...time } = parsed;
        embeddedTimezone = timezone;
        fields.clock = { kind: 'exact', ...time };
        if (timezone !== undefined) {
          if (fields.timezone !== undefined && birthNumber(fields.timezone) !== timezone) {
            normalizationError('clock 内的 UTC 偏移与显式 timezone 冲突。', 'timezone');
          }
          fields.timezone = timezone;
        }
      }
    }
  }
  if (fields.calendar !== undefined) fields.calendar = normalizeCalendar(fields.calendar);
  return { fields, embeddedTimezone };
}

function mergeBirthFields(outer: unknown, inner: unknown, field: string): unknown {
  if (outer === undefined) return inner;
  if (inner === undefined) return outer;
  if (isPlainRecord(outer) && isPlainRecord(inner)) {
    const merged = { ...outer };
    for (const [key, value] of Object.entries(inner)) {
      merged[key] = mergeBirthFields(outer[key], value, `${field}.${key}`);
    }
    return merged;
  }
  const comparable = (value: unknown) => typeof value === 'string' ? birthNumber(value) ?? value.trim() : value;
  if (comparable(outer) === comparable(inner)) return inner;
  return normalizationError(`内外两层的出生字段 ${field} 冲突，请统一后重试。`, `birth.${field}`);
}

function liftFlatBirthClock(fields: Record<string, unknown>) {
  if (fields.clock !== undefined && !isPlainRecord(fields.clock)) return;
  const flat = Object.fromEntries(clockFields.flatMap(([key]) => fields[key] === undefined ? [] : [[key, fields[key]]]));
  if (!Object.keys(flat).length) return;
  fields.clock = mergeBirthFields(flat, fields.clock, 'clock');
  for (const [key] of clockFields) delete fields[key];
}

function validateBirthTimezone(birth: Record<string, unknown>, path: string) {
  const timezone = birthNumber(birth.timezone);
  const timeZoneId = birth.timeZoneId;
  if (timezone === undefined || typeof timeZoneId !== 'string') return;
  const clock = isPlainRecord(birth.clock) ? birth.clock : birth;
  const year = birthNumber(birth.year, true), month = birthNumber(birth.month, true), day = birthNumber(birth.day, true), hour = birthNumber(clock.hour, true);
  if (year === undefined || month === undefined || day === undefined || hour === undefined) return;
  let matches: ReturnType<typeof listCivilTimeCandidates>;
  try {
    const date = birth.calendar === 'lunar' ? lunarToCivilDate(year, month, day, birth.leapMonth === true) : { year, month, day };
    matches = listCivilTimeCandidates({ ...date, hour, minute: birthNumber(clock.minute, true) ?? 0,
      second: birthNumber(clock.second, true) ?? 0, timeZoneId });
  } catch {
    // Invalid dates and IANA identifiers are checked by the method's normal validation.
    return;
  }
  if (!matches.some(({ offset }) => Math.abs(offset - timezone) <= 1 / 3600)) {
    normalizationError('timezone 与 timeZoneId 冲突：在当地出生时刻的偏移不一致。', path);
  }
}

export function mergeDualPersonBirth(person: Record<string, unknown>, clockBirth = false) {
  const { birth, ...outer } = person;
  if (birth === undefined) {
    const { fields, embeddedTimezone } = explicitBirthFields(person);
    if (embeddedTimezone !== undefined) {
      liftFlatBirthClock(fields);
      validateBirthTimezone(fields, 'timezone');
    }
    return fields;
  }
  const parsed = typeof birth === 'string' ? normalizeBirthAt('birth', () => parseLooseDateTimeString(birth)) : birth;
  if (!isPlainRecord(parsed)) return birth;
  const { fields: inner, embeddedTimezone } = normalizeBirthAt('birth', () => explicitBirthFields(parsed));
  const { fields: outerFields, embeddedTimezone: outerTimezone } = explicitBirthFields(outer);
  if (inner.clock !== undefined || outerFields.clock !== undefined) {
    liftFlatBirthClock(inner);
    liftFlatBirthClock(outerFields);
  }
  const merged = { ...inner };
  for (const field of dualBirthFields) {
    const value = mergeBirthFields(outerFields[field], inner[field], field);
    if (value !== undefined) merged[field] = value;
  }
  if (embeddedTimezone !== undefined || outerTimezone !== undefined ||
      (outerFields.timezone !== undefined && inner.timeZoneId !== undefined) ||
      (outerFields.timeZoneId !== undefined && inner.timezone !== undefined)) {
    validateBirthTimezone(merged, 'birth.timezone');
  }
  if (clockBirth && typeof birth === 'string' && merged.clock === undefined && merged.hour === undefined) {
    merged.clock = { kind: 'unknown' };
  }
  return merged;
}

export function normalizeDatePerson(raw: unknown, options: NormalizeToolInputOptions, method: 'suyao' | 'maya'): unknown {
  const birth = isPlainRecord(raw) ? mergeDualPersonBirth(raw) : raw;
  const person = parseLooseBirth(birth ?? raw, options, {
    kind: 'astro', allowLocationName: false, clockMode: 'date-only', preserveMissingTimezone: method === 'maya',
  });
  if (!isPlainRecord(person)) return raw;
  const name = isPlainRecord(raw) ? raw.name ?? person.name : person.name;
  const { year, month, day } = person;
  const date: Record<string, unknown> = { ...(name !== undefined ? { name } : {}), year, month, day };
  for (const field of ['hour', 'minute', 'second', 'timezone', 'timeZoneId']) {
    if (person[field] !== undefined) date[field] = person[field];
  }
  return date;
}
