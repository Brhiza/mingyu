/**
 * 面向站内 Agent、MCP Router 与 CLI 的宽松工具入参自动归一化层（G1）。
 *
 * 设计原则：
 * 1. 不改动底层 `calculate()` 的严格 Zod 校验契约，仅在 Agent / 工具适配层做无损纠偏；
 * 2. 专门化解在线大模型调用 术数工具时最高频的 6 类参数格式失误：
 *    - 性别中文/简写（男/女/乾造/坤造/M/F -> male/female）
 *    - 自然日期时间字符串（"1992-05-12 10:30" / "1992年5月12日10点半" -> 标准 birth 对象）
 *    - 东方命盘（clock 对象）与星占命盘（扁平 hour/minute + 经纬度）的双向格式互转
 *    - 缺省 timezone / second / latitude / longitude / question 自动补齐
 *    - 七政四余传了 gender 但未传 flow 时自动剥离多余 gender（避免触发 refine 拒绝）
 *    - `bazi-synastry` / `ziwei-synastry` / `astrolabe-synastry` 自动兼容双人入参简写
 *    - 顶层误放 `includeClassics` 时自动移入 `prompt.includeClassics`
 */
import { z } from 'zod';
import { inputSchemas, methodPromptSchema, type Method } from './schema';
import { DomainError } from './domain-error';
import { NON_CLASSICS_METHODS } from './method-registry';

export interface NormalizeToolInputOptions {
  defaultLongitude?: number;
  defaultLatitude?: number;
  defaultTimezone?: number;
}

const FLAT_ASTRO_BIRTH_METHODS: ReadonlySet<Method> = new Set<Method>([
  'astrolabe',
  'astrolabe-range',
  'qizheng',
  'qizheng-range',
  'vedic',
  'human-design',
]);

const CLOCK_BIRTH_METHODS: ReadonlySet<Method> = new Set<Method>([
  'bazi',
  'ziwei',
  'bazi-ziwei',
  'minglu',
  'fortune',
  'chinese-name',
  'chinese-naming',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeGenderValue(value: unknown): 'male' | 'female' | unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim().toLowerCase();
  if (['male', 'm', 'man', 'boy', '男', '男性', '乾', '乾造'].includes(trimmed)) return 'male';
  if (['female', 'f', 'woman', 'girl', '女', '女性', '坤', '坤造'].includes(trimmed)) return 'female';
  return value;
}

export function normalizeRelationshipValue(value: unknown): string | unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim().toLowerCase();
  if (['general', '通用', '综合', '通用综合', '不限', '默认'].includes(trimmed)) return 'general';
  if (['marriage', 'love', 'couple', 'partner', '婚恋', '合婚', '感情', '恋爱', '夫妻', '伴侣', '恋爱合婚'].includes(trimmed)) {
    return 'marriage';
  }
  if (['career', 'business', 'partnership', '合伙', '商业', '创业', '合作', '共事', '事业合伙'].includes(trimmed)) {
    return 'career';
  }
  if (['workplace', 'work', 'colleague', 'boss', 'manager', '同事', '上下级', '领导', '下属', '上司', '老板', '职场', '上下级/同事'].includes(trimmed)) {
    return 'workplace';
  }
  if (['friendship', 'friend', '朋友', '友情', '闺蜜', '知己', '交友', '友人知己'].includes(trimmed)) return 'friendship';
  if (['parents', 'parent', '父母', '长辈', '父母长辈'].includes(trimmed)) return 'parents';
  if (['children', 'child', '亲子', '子女', '孩子', '亲子育儿'].includes(trimmed)) return 'children';
  if (['siblings', 'sibling', '兄弟姐妹', '手足', '同胞', '同胞手足'].includes(trimmed)) return 'siblings';
  if (['mentor', 'teacher', 'student', '师生', '导师', '老师', '学生', '师徒', '导学', '师生导学'].includes(trimmed)) return 'mentor';
  if (['inlaws', 'in-laws', '姻亲', '婆媳', '公婆', '岳父母', '岳父', '岳母', '亲家', '姻亲长辈'].includes(trimmed)) return 'inlaws';
  return value;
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

function normalizationError(message: string, path: string, code = 'custom'): never {
  throw new DomainError('INPUT_VALIDATION_ERROR', message, { path, issues: [{ path, message, code }] });
}

function normalizeBirthAt<T>(path: string, normalize: () => T): T {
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
  const number = toFiniteInt(value);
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

function toFiniteInt(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isSafeInteger(v)) return v;
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim()) && Number.isSafeInteger(Number(v))) return Number(v);
  return undefined;
}

function toFiniteNum(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v.trim())) return Number(v.trim());
  return undefined;
}

const clockFields = [['hour', 23], ['minute', 59], ['second', 59]] as const;
const unknownClockText = /^(?:unknown|未知)$/i;

type BirthShape =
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
  const number = toFiniteNum(out[key]);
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
  // Handle clock specified as string or incomplete object or flat hour/minute
  const { hour: flatHour, minute: flatMinute, second: flatSecond } = readFlatBirthClock(out);

  if (out.clock === undefined) {
    if (flatHour === undefined && (flatMinute !== undefined || flatSecond !== undefined)) normalizationError('出生时间缺少 hour。', 'hour');
    if (flatHour !== undefined) {
      out.clock = {
        kind: 'exact',
        hour: flatHour,
        minute: flatMinute ?? 0,
        second: flatSecond ?? 0,
      };
    }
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
      else if (toFiniteInt(c.index) !== undefined) c.kind = 'shichen';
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

  delete out.hour;
  delete out.minute;
  delete out.second;

  // Strip astro-only fields if not allowed by baziBirth strict schema
  delete out.latitude;
  delete out.locationName;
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
  const { hour, minute, second } = readFlatBirthClock(out);
  if (hour === undefined && (minute !== undefined || second !== undefined)) {
    normalizationError('出生时间缺少 hour。', 'hour');
  }
  if (hour !== undefined) {
    out.hour = hour;
    out.minute = minute ?? 0;
    out.second = second ?? 0;
  }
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

  let filledDefaultCoord = false;
  if (out.latitude === undefined) {
    out.latitude = opts.defaultLatitude ?? 39.9042;
    filledDefaultCoord = true;
  } else {
    coerceBirthNumber(out, 'latitude');
  }
  if (out.longitude === undefined) {
    out.longitude = opts.defaultLongitude ?? 116.4074;
    filledDefaultCoord = true;
  } else {
    coerceBirthNumber(out, 'longitude');
  }
  if (filledDefaultCoord && allowLocationName && (out.coordinateAccuracy === undefined || out.coordinateAccuracy === 'user-provided')) {
    out.coordinateAccuracy = 'unspecified';
  }
  normalizeBirthTimezone(out, preserveMissingTimezone ? undefined : opts.defaultTimezone ?? 8);
}

function parseLooseBirth(raw: unknown, opts: NormalizeToolInputOptions, shape: BirthShape): unknown {
  if (typeof raw === 'string') {
    const parsed = parseLooseDateTimeString(raw);
    if (!parsed) return raw;
    if (shape.kind === 'clock') {
      const { year, month, day, hour, minute = 0, second = 0, timezone } = parsed;
      return {
        year, month, day, timezone: timezone ?? opts.defaultTimezone ?? 8,
        clock: hour === undefined ? { kind: 'unknown' } : { kind: 'exact', hour, minute, second },
      };
    }
    if (shape.kind === 'qimen' && parsed.hour === undefined) {
      normalizationError('奇门终身局需要精确的出生时分秒，日期字符串须包含具体时刻（如 "1990-05-15 10:30"）。', 'hour');
    }
    raw = parsed;
  }
  if (!isPlainRecord(raw)) return raw;

  const out = { ...raw };
  for (const key of ['year', 'month', 'day'] as const) {
    const number = toFiniteInt(out[key]);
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
  if (out.calendar === '公历' || out.calendar === '阳历') out.calendar = 'solar';
  if (out.calendar === '农历' || out.calendar === '阴历') out.calendar = 'lunar';
  return out;
}

function normalizeDatePerson(raw: unknown, options: NormalizeToolInputOptions, method: 'suyao' | 'maya'): unknown {
  const nested = isPlainRecord(raw) ? raw.birth : undefined;
  const person = parseLooseBirth(nested ?? raw, options, {
    kind: 'astro', allowLocationName: false, clockMode: 'date-only', preserveMissingTimezone: method === 'maya',
  });
  if (!isPlainRecord(person)) return raw;
  const { year, month, day, hour, minute, second, timezone, timeZoneId } = person;
  const name = isPlainRecord(raw) ? raw.name ?? person.name : person.name;
  const date = { ...(name !== undefined ? { name } : {}), year, month, day };
  return {
    ...date,
    ...(hour !== undefined ? { hour } : {}),
    ...(minute !== undefined ? { minute } : {}),
    ...(second !== undefined ? { second } : {}),
    ...(timezone !== undefined ? { timezone } : {}),
    ...(timeZoneId !== undefined ? { timeZoneId } : {}),
  };
}

function normalizeIsoTime(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  // "2026-06-15 12:00:00" -> "2026-06-15T12:00:00+08:00"
  const localMatch = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (localMatch) {
    return `${localMatch[1]}T${localMatch[2]}:${localMatch[3] ?? '00'}+08:00`;
  }
  return trimmed;
}

/**
 * 宽松参数归一化主入口：把大模型常见简写或轻微错位参数自动修正为标准 V2 Schema。
 * 返回新对象，不修改入参原对象。
 */
export function normalizeAgentToolInput(
  method: Method,
  rawInput: unknown,
  options: NormalizeToolInputOptions = {},
): Record<string, unknown> {
  if (!isPlainRecord(rawInput)) return {};
  const next: Record<string, unknown> = { ...rawInput };

  // 1. 通用顶层字段：question / gender / relationship / referenceTime / outputLanguage
  if (!Object.hasOwn(next, 'question')) {
    next.question = '请结合盘面核心结构与当前重点给出清晰分析与建议。';
  }
  if (next.outputLanguage === undefined) {
    const alias = typeof next.lang === 'string' && next.lang.trim()
      ? next.lang.trim()
      : typeof next.language === 'string' && next.language.trim()
        ? next.language.trim()
        : undefined;
    if (alias) next.outputLanguage = alias;
  }
  delete next.lang;
  delete next.language;
  if ('gender' in next) {
    next.gender = normalizeGenderValue(next.gender);
  }
  if ('relationship' in next) {
    next.relationship = normalizeRelationshipValue(next.relationship);
  }
  if ('referenceTime' in next) {
    next.referenceTime = normalizeIsoTime(next.referenceTime);
  }
  // currentTime is a shared protocol field and must keep its explicit UTC offset.
  // 2. 顶层误放 includeClassics 时自动归位到 prompt.includeClassics
  if ('includeClassics' in next && typeof next.includeClassics === 'boolean') {
    const flag = next.includeClassics;
    delete next.includeClassics;
    const schema = methodPromptSchema(method)?.unwrap();
    if (!NON_CLASSICS_METHODS.has(method) && schema instanceof z.ZodObject && 'includeClassics' in schema.shape) {
      const existingPrompt = isPlainRecord(next.prompt) ? { ...next.prompt } : {};
      if (existingPrompt.includeClassics === undefined) {
        existingPrompt.includeClassics = flag;
      }
      next.prompt = existingPrompt;
    }
  }

  // 3. 单人东方命盘 birth 归一化
  if (method === 'qimen-lifetime' && 'birth' in next) {
    next.birth = normalizeBirthAt('birth', () => parseLooseBirth(next.birth, options, { kind: 'qimen' }));
  } else if (CLOCK_BIRTH_METHODS.has(method) && 'birth' in next) {
    next.birth = normalizeBirthAt('birth', () => parseLooseBirth(next.birth, options, { kind: 'clock' }));
  }

  // 4. 星占命盘 birth 与可选 birth2 归一化
  if (FLAT_ASTRO_BIRTH_METHODS.has(method)) {
    const allowBirth2 = method === 'vedic' || method === 'human-design';
    const allowLocationName = allowBirth2 || method === 'astrolabe' || method === 'astrolabe-range';
    for (const key of (allowBirth2 ? ['birth', 'birth2'] : ['birth'])) {
      if (!(key in next)) continue;
      next[key] = normalizeBirthAt(key, () => parseLooseBirth(next[key], options, {
        kind: 'astro', allowLocationName, clockMode: allowBirth2 ? 'allow-unknown' : 'exact',
      }));
    }
    if ((method === 'qizheng' || method === 'qizheng-range') && next.gender && !next.flow) {
      // 七政 schema 规定：未传 flow 时不允许单独传 gender
      delete next.gender;
    }
  }

  if (method === 'suyao' || method === 'maya') {
    for (const key of ['person1', 'person2'] as const) {
      if (!(key in next)) continue;
      const person = normalizeBirthAt(key, () => normalizeDatePerson(next[key], options, method));
      if (method === 'maya' && isPlainRecord(person)) {
        // 玛雅的严格输入 schema 接受到分钟，宽松输入中的秒已在上一步校验。
        const { second: _second, ...mayaPerson } = person;
        next[key] = mayaPerson;
      } else {
        next[key] = person;
      }
    }
  }

  // 5. 双人合盘归一化
  if (method === 'bazi-synastry') {
    for (const key of ['person1', 'person2'] as const) {
      const person = next[key];
      if (isPlainRecord(person)) {
        // 兼容模型把 person1 写成 { name, gender, birth: {...} | "YYYY-MM-DD HH:MM" }（紫微风格）而非扁平结构
        const rawBirthSource =
          isPlainRecord(person.birth) || typeof person.birth === 'string'
            ? person.birth
            : person;
        const normalizedBirth = normalizeBirthAt(key, () => parseLooseBirth(rawBirthSource, options, { kind: 'clock' }));
        if (isPlainRecord(normalizedBirth)) {
          delete normalizedBirth.birth;
          if (person.name !== undefined) normalizedBirth.name = person.name;
          if (person.gender !== undefined) normalizedBirth.gender = normalizeGenderValue(person.gender);
          if (person.candidateIndex !== undefined) normalizedBirth.candidateIndex = person.candidateIndex;
          next[key] = normalizedBirth;
        }
      } else if (typeof person === 'string') {
        next[key] = normalizeBirthAt(key, () => parseLooseBirth(person, options, { kind: 'clock' }));
      }
    }
  }

  if (method === 'ziwei-synastry') {
    for (const key of ['person1', 'person2'] as const) {
      const person = next[key];
      if (isPlainRecord(person)) {
        const copy: Record<string, unknown> = { ...person };
        if ('gender' in copy) copy.gender = normalizeGenderValue(copy.gender);
        if ('birth' in copy) {
          copy.birth = normalizeBirthAt(`${key}.birth`, () => parseLooseBirth(copy.birth, options, { kind: 'clock' }));
        } else if ('year' in copy && 'month' in copy && 'day' in copy) {
          // 模型把紫微合盘写成了八字扁平风格，自动收进 birth
          const { name, gender, candidateIndex, rules, ...restBirth } = copy;
          next[key] = {
            ...(name !== undefined ? { name } : {}),
            ...(gender !== undefined ? { gender: normalizeGenderValue(gender) } : {}),
            ...(candidateIndex !== undefined ? { candidateIndex } : {}),
            ...(rules !== undefined ? { rules } : {}),
            birth: normalizeBirthAt(`${key}.birth`, () => parseLooseBirth(restBirth, options, { kind: 'clock' })),
          };
          continue;
        }
        next[key] = copy;
      }
    }
  }

  if ((method === 'bazhai' || method === 'residential') && isPlainRecord(next.person) && 'gender' in next.person) {
    next.person = { ...next.person, gender: normalizeGenderValue(next.person.gender) };
  }

  if (method === 'astrolabe-synastry') {
    for (const key of ['person1', 'person2'] as const) {
      const person = next[key];
      if (isPlainRecord(person) && (isPlainRecord(person.birth) || typeof person.birth === 'string')) {
        const normalized = normalizeBirthAt(key, () => parseLooseBirth(person.birth, options, { kind: 'astro', allowLocationName: true, clockMode: 'exact' }));
        if (isPlainRecord(normalized)) {
          if (person.name !== undefined) normalized.name = person.name;
          if (person.gender !== undefined) normalized.gender = normalizeGenderValue(person.gender);
          next[key] = normalized;
        }
      } else if (person !== undefined) {
        const normalized = normalizeBirthAt(key, () => parseLooseBirth(person, options, { kind: 'astro', allowLocationName: true, clockMode: 'exact' }));
        if (isPlainRecord(normalized) && 'gender' in normalized) {
          normalized.gender = normalizeGenderValue(normalized.gender);
        }
        next[key] = normalized;
      }
    }
  }

  // 6. 奇门/大六壬/六爻常见时点简写归一化
  const shape = inputSchemas[method].shape;
  for (const field of ['at', 'divinationTime'] as const) {
    if (field in shape && field in next) next[field] = normalizeIsoTime(next[field]);
  }

  return next;
}
