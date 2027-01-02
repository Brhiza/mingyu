import birthPatterns from './birth-patterns.json';
import { civilShichenIndex } from '../systems/shared/shichen';
import { getCivilDateTimeAtFixedOffset, pad2 } from '../systems/shared/fixed-offset-time';
import { formatGenderLabel } from '../systems/shared/declarative';
import { EARTHLY_BRANCHES } from '../systems/shared/ganzhi-constants';

import type { SynastryRelationship } from '../systems/focus-presets';
import { resolveLocationCoordinates, searchLocations, type LocationEntry } from '../systems/location';
import { detectExplicitMethod, normalizeQuery, PILLAR_RE, type MethodId } from './features';
import { stripNegatedMethodClauses } from './feature-intents';
import {
  BIRTH_DATE_PREFIX_TOKENS_SRC, CALENDAR_KEYWORD_SRC, DATE_QUERY_JOIN_TOKENS_SRC, DATE_QUERY_SUFFIX, linkDateQueries,
  DATE_QUERY_PREFIX_SRC, FULL_DAY_PERIOD_SRC, LUNAR_MARKER_RE, SPOKEN_DAY_PERIOD_SRC,
} from './chinese-time-patterns';
import { compilePattern, firstMatch, isRealGregorianDate, parseCalendarNumber, PHONE_NUMBER, PLATE_SRC, replaceChineseYears } from './text-patterns';
import { enrichBirthResultWithSlotNer } from './slot-profile-merger';

export type ExtractedBirthTimeKind = 'exact' | 'range' | 'unknown' | 'invalid';

interface BirthDate {
  year: number;
  month: number;
  day: number;
  calendarType: 'solar' | 'lunar';
  isLeapMonth?: boolean;
}
interface BirthClock {
  hour?: number;
  minute?: number;
  second?: number;
  timeKind: ExtractedBirthTimeKind;
  timeIndex: number | 'unknown';
}
interface BirthLocation {
  birthPlace?: string;
  latitude?: number;
  longitude?: number;
  timezone?: number;
  timeZoneId?: string;
}
export interface ExtractedBirthProfile extends BirthDate, BirthClock, BirthLocation {
  name?: string;
  gender?: 'male' | 'female';
  summary: string;
}

export interface ExtractedStructuredInputs {
  explicitMethod?: MethodId;
  numberEnergy?: string;
  castNumbers?: number[];
  targetName?: string;
  surname?: string;
  hasFourPillarsGanzhi?: boolean;
}

export interface PartnerBirthHint {
  year?: number;
  gender?: 'male' | 'female';
  birthPlace?: string;
  latitude?: number;
  longitude?: number;
  timezone?: number;
  timeZoneId?: string;
}

export interface ExtractedBirthResult {
  profiles: ExtractedBirthProfile[];
  isTwoPerson: boolean;
  relationship?: SynastryRelationship;
  partnerHint?: PartnerBirthHint;
  question?: string;
  structured: ExtractedStructuredInputs;
}

const NAME_PATTERNS = birthPatterns.NAME_PATTERNS.map((pair) => pair.map(compilePattern) as [RegExp, RegExp]);

function detectExplicitName(segment: string): string | undefined {
  for (const [pattern, exclude] of NAME_PATTERNS) {
    const name = pattern.exec(segment)?.[1]?.trim();
    if (name && !exclude.test(name)) return name;
  }
  return undefined;
}

const PLACE_LABEL = /(?:出生地点?|出生地|籍贯|生于|所在城市|坐标)\s*[:：\s]\s*([^\n，,。；;]{2,36})/;
function detectExplicitPlace(segment: string): string | undefined {
  const place = PLACE_LABEL.exec(segment)?.[1].trim();
  return place && !/^(?:公历|农历|阴历|阳历|\d)/.test(place) ? place : undefined;
}

const QUICK_CITIES = birthPatterns.QUICK_CITIES;
const DESTINATION_PREFIX_RE = /(?:去|到|往|搬到|搬去|飞|飞往|留在|定居|调去|调到|外派|出差|旅游|逛|考去|考到|工作在|上班在|想回|回)$/;
const DESTINATION_SUFFIX_RE = /^(?:发展|定居|出差|旅游|玩|买房|工作|上学|读书|留学|面试|跳槽|分公司|落户|打拼|闯荡)/;
const ADDRESS_PATTERN = /([\u4e00-\u9fa5]{2,5}(?:省|自治区))?\s*([\u4e00-\u9fa5]{2,5}(?:市|州|盟))\s*([\u4e00-\u9fa5]{2,5}(?:区|县|旗))?/;
const CITY_PHRASE = /(?:出生在|生在|生于|坐标|来自|老家在?)\s*([\u4e00-\u9fa5A-Za-z]{2,12})/;
function coordinates(province: string, city?: string, district?: string) {
  return resolveLocationCoordinates(province, city, district) ?? resolveLocationCoordinates(province, city);
}

function placeResult(birthPlace: string, entry?: LocationEntry): BirthLocation {
  if (!entry) return { birthPlace };
  const { latitude, longitude, timezone, timeZoneId } = entry;
  return { birthPlace, latitude, longitude, timezone, timeZoneId };
}

function findPlace(explicitPlace: string | undefined, segment: string): BirthLocation {
  if (explicitPlace) {
    const tokens = explicitPlace.split(/[\s,/、-]+/).filter(Boolean);
    const [province, city, district] = tokens;
    let entry = city ? coordinates(province, city, district) : undefined;
    entry ??= searchLocations(explicitPlace.replace(/\s+/g, ''), 5)[0];
    for (let index = tokens.length - 1; !entry && index >= 0; index--) {
      if (tokens[index].length >= 2) entry = searchLocations(tokens[index], 5)[0];
    }
    return placeResult(explicitPlace, entry);
  }
  const address = ADDRESS_PATTERN.exec(segment);
  if (address) {
    const [, province, city, district] = address;
    const full = [province, city, district].filter(Boolean).join(' ');
    const exact = province && coordinates(province, city, district);
    const entry = exact || searchLocations(district ?? city ?? full, 5)[0];
    if (entry) return placeResult(full, entry);
  }
  const candidate = CITY_PHRASE.exec(segment)?.[1]?.replace(/(?:的|人|附近|这边|那边)$/, '');
  if (candidate && candidate.length >= 2 && !/^(?:公历|农历|阴历|阳历|早上|上午|中午|下午|晚上|凌晨)/.test(candidate)) {
    const entry = searchLocations(candidate, 5)[0];
    if (entry) return placeResult(entry.displayName, entry);
  }
  for (const name of QUICK_CITIES) {
    for (let index = segment.indexOf(name); index >= 0; index = segment.indexOf(name, index + name.length)) {
      const prefix = segment.slice(Math.max(0, index - 4), index);
      const suffix = segment.slice(index + name.length, index + name.length + 4);
      if (DESTINATION_PREFIX_RE.test(prefix) || DESTINATION_SUFFIX_RE.test(suffix)) continue;
      const entry = searchLocations(name, 3)[0];
      if (entry) return placeResult(entry.displayName, entry);
    }
  }
  return {};
}

const GENDER_PATTERNS = birthPatterns.GENDER_PATTERNS.map(([gender, pattern]) =>
  [gender as 'male' | 'female', compilePattern(pattern as string[])] as const);
function detectGender(segment: string) {
  return GENDER_PATTERNS.find(([, pattern]) => pattern.test(segment))?.[0];
}

const UNKNOWN_CLOCK = { timeKind: 'unknown', timeIndex: 'unknown' } as const;
const INVALID_CLOCK = { ...UNKNOWN_CLOCK, timeKind: 'invalid' } as const;
const PM_PERIOD = /^(?:下午|傍晚|晚上|夜里|中午)$/;
const CLOCK_PATTERN_GLOBAL = new RegExp(String.raw`(${SPOKEN_DAY_PERIOD_SRC})?\s*(?<!\d[.-])(\d+)\s*([:：.])\s*(\d+)(?:\s*[:：]\s*(\d+))?(?![\d.-])`, 'g');
const DOTTED_UNIT_SUFFIX_RE = /^\s*(?:元|块|毛|角|万|亿|千|米|厘米|毫米|分米|公里|千米|公斤|千克|斤|克|吨|磅|盎司|平(?:方米)?|平米|㎡|m²|度|℃|℉|%|％|倍|岁|帧|秒(?!钟)|km|cm|mm|kg|mg|lb|m(?![a-z])|g(?![a-z])|usd|cny|rmb)/i;
const DOTTED_NUMBER_PREFIX_RE = /(?:身高|体重|金额|价格|费用|花了|月薪|年薪|薪资|工资|售价|单价|总价|得分|评分|温度|体温|利率|汇率|版本|v)\s*$/i;
const HOUR_RANGE_PATTERN = new RegExp(String.raw`(${SPOKEN_DAY_PERIOD_SRC})?\s*(?<!\d)(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*[点时]?\s*(?:[-–—~～]|到|至)\s*(${SPOKEN_DAY_PERIOD_SRC})?\s*(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*[点时]`);
const TWO_HOUR_PATTERN = new RegExp(String.raw`(${SPOKEN_DAY_PERIOD_SRC})?\s*([一二两三四五六七八九])\s*([二三四五六七八九十])\s*[点时]`);
const SPOKEN_CLOCK = new RegExp(String.raw`(${SPOKEN_DAY_PERIOD_SRC})?\s*(\d+|[零一二两三四五六七八九十]{1,3})\s*[点时]\s*(半|整|(\d+|[零一二三四五六七八九十]{1,3})\s*分?)?(?:\s*(\d+|[零一二三四五六七八九十]{1,3})\s*秒)?`);
const SHICHEN = EARTHLY_BRANCHES.map((branch, index) => [`${branch}时`, 2 * index] as const);
const APPROXIMATE_CLOCKS = birthPatterns.APPROXIMATE_CLOCKS.map(([pattern, hour]) =>
  [compilePattern(pattern as string[]), hour as number] as const);

function clock(hour: number, minute = 0, second = 0, timeKind: 'exact' | 'range' = 'exact'): BirthClock {
  if (!(hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && second >= 0 && second <= 59)) {
    return INVALID_CLOCK;
  }
  // 档案保存的是当地日内的时段，晚子时不能折回当天早子。
  return { hour, minute, ...(second && { second }), timeKind, timeIndex: civilShichenIndex(hour) };
}

function clockHour(hour: number, period = '', isRange = false): number {
  if (hour >= 1 && hour <= 11 && PM_PERIOD.test(period)) return hour + 12;
  return !isRange && period === '凌晨' && hour === 12 ? 0 : hour;
}

function detectTime(segment: string): BirthClock {
  if (/不知道时辰|时辰不详|时辰未知|忘了几点|不清楚几点|忘记时辰|不知时辰/.test(segment)) return UNKNOWN_CLOCK;
  let sawInvalidColonClock = false;
  for (const precise of segment.matchAll(CLOCK_PATTERN_GLOBAL)) {
    const [, period, hour, sep, minute, second = '0'] = precise;
    if (sep === '.') {
      const before = segment.slice(Math.max(0, precise.index - 8), precise.index);
      const after = segment.slice(precise.index + precise[0].length, precise.index + precise[0].length + 8);
      if (DOTTED_UNIT_SUFFIX_RE.test(after) || DOTTED_NUMBER_PREFIX_RE.test(before)) continue;
    }
    const parsed = clock(clockHour(Number(hour), period), Number(minute), Number(second));
    if (parsed.timeKind !== 'invalid') return parsed;
    if (sep !== '.') sawInvalidColonClock = true;
  }
  const range = HOUR_RANGE_PATTERN.exec(segment);
  if (range) {
    const [, period, first, endPeriod, last] = range;
    const startRaw = parseCalendarNumber(first);
    const endRaw = parseCalendarNumber(last);
    const start = clockHour(startRaw, period, true);
    let end: number;
    if (endPeriod) {
      end = clockHour(endRaw, endPeriod, true);
    } else if (PM_PERIOD.test(period ?? '') && endRaw < startRaw && endRaw >= 1 && endRaw <= 11) {
      end = endRaw;
    } else if (PM_PERIOD.test(period ?? '') && period !== '中午' && endRaw === 12) {
      end = 24;
    } else {
      end = clockHour(endRaw, period, true);
    }
    if (!(start >= 0 && start <= 23 && end >= 0 && end <= 24)) return INVALID_CLOCK;
    if (end < start && start >= 20 && end <= 6) end += 24;
    if (!(start < end)) return INVALID_CLOCK;
    const firstIndex = civilShichenIndex(start);
    const lastIndex = civilShichenIndex((end - 1) % 24);
    return { ...clock(start, 0, 0, 'range'), timeIndex: firstIndex === lastIndex ? firstIndex : 'unknown' };
  }
  const approximate = TWO_HOUR_PATTERN.exec(segment);
  if (approximate) {
    const [, period, first, last] = approximate;
    const start = parseCalendarNumber(first);
    if (parseCalendarNumber(last) !== start + 1) return INVALID_CLOCK;
    const hour = clockHour(start, period, true);
    const result = clock(hour, 30, 0, 'range');
    return hour % 2 ? result : { ...result, timeIndex: 'unknown' };
  }
  const spoken = SPOKEN_CLOCK.exec(segment);
  if (spoken) {
    const [, period, hour, minuteWord, minute = '0', second = '0'] = spoken;
    const trailing = segment.slice(spoken.index + spoken[0].length);
    return clock(clockHour(parseCalendarNumber(hour), period),
      minuteWord === '半' ? 30 : parseCalendarNumber(minute), parseCalendarNumber(second),
      /^\s*(?:左右|前后|多|许)/.test(trailing) ? 'range' : 'exact');
  }
  const zi = /([早晚夜])子时/u.exec(segment);
  if (zi) return clock(zi[1] === '早' ? 0 : 23, 0, 0, 'range');
  const branch = SHICHEN.find(([label]) => segment.includes(label));
  if (branch) return clock(branch[1], 0, 0, 'range');

  const compact = /(?:时间\s*[:：\s]?|[\s,，])([01]\d|2[0-3])([0-5]\d)(?!\d)/.exec(segment);
  if (compact && !/^(?:19|20)$/.test(compact[1])) return clock(Number(compact[1]), Number(compact[2]));
  if (sawInvalidColonClock) return INVALID_CLOCK;
  const fallback = APPROXIMATE_CLOCKS.find(([pattern]) => pattern.test(segment));
  return fallback ? clock(fallback[1], 0, 0, 'range') : UNKNOWN_CLOCK;
}

const RELATIONSHIP_PATTERNS = birthPatterns.RELATIONSHIP_PATTERNS.map(([relationship, pattern]) =>
  [relationship as SynastryRelationship, compilePattern(pattern as string[])] as const);

const NUMBER_PATTERNS = [
  new RegExp(String.raw`(?<!\d)(${PHONE_NUMBER})(?!\d)`),
  new RegExp(String.raw`(${PLATE_SRC})`, 'i'),
];
const CAST_PATTERNS = birthPatterns.CAST_PATTERNS.map(compilePattern);
const TARGET_NAME_PATTERNS = birthPatterns.TARGET_NAME_PATTERNS.map(compilePattern);

function detectStructuredInputs(text: string): ExtractedStructuredInputs {
  const targetName = firstMatch(text, TARGET_NAME_PATTERNS)?.[1];
  const explicitMethod = detectExplicitMethod(text) ?? (targetName ? 'chinese-name' : undefined);
  const numberEnergy = firstMatch(text, NUMBER_PATTERNS)?.[1] ??
    (/(?:数字能量|号码|门牌号|工号|微信号|QQ号)/.test(text) ? /(?<!\d)\d{4,12}(?!\d)/.exec(text)?.[0] : undefined);
  const cast = firstMatch(text, CAST_PATTERNS);
  const surname = /(?:姓|父姓|宝宝姓)\s*[:：\s]?\s*([\u4e00-\u9fa5]{1,2})/.exec(text)?.[1];
  return {
    ...(explicitMethod && { explicitMethod }), ...(numberEnergy && { numberEnergy }),
    ...((text.match(PILLAR_RE)?.length ?? 0) >= 4 && { hasFourPillarsGanzhi: true }),
    ...(cast && { castNumbers: cast.slice(1).filter(Boolean).map(Number) }),
    ...(targetName && { targetName }), ...(surname && { surname }),
  };
}

interface RawDateHit {
  start: number;
  end: number;
  date: BirthDate;
}

// Each format claims its matches before the next format looks for dates.
const DATE_PATTERNS = birthPatterns.DATE_PATTERNS.map(compilePattern);
const LUNAR_MARKER = LUNAR_MARKER_RE;
const SOLAR_MARKER_RE = /公历|阳历|新历|国历/;
const NON_BIRTH_ID_PREFIX_RE = /(?:订单|运单|快递|单号|编号|工号|学号|卡号|房号|门牌号?|尾号|账号|货号|票号|流水号|序列号|型号|代号|批号|案号|券号|手机|电话|代码)\s*[:：#]?\s*$|(?:order|tracking|id|no\.?|code)\s*[:：#]?\s*$/i;
const BIRTH_ELDER_CONTEXT_RE = /(?:出生|生于|生人|生日|生辰|八字|紫微|命盘|星盘|合盘|爷爷|奶奶|外公|外婆|老人|长辈|父亲|母亲)/u;

function splitCompactDate(digits: string): [number, number] {
  if (digits.length === 2) return [Number(digits[0]), Number(digits[1])];
  const month = Number(digits.slice(0, 2));
  const day = Number(digits[2]);
  if (month >= 10 && month <= 12 && day >= 1) return [month, day];
  const alternateDay = Number(digits.slice(1));
  return [Number(digits[0]), alternateDay >= 10 ? alternateDay : 0];
}

function findDateHits(rawText: string): RawDateHit[] {
  const text = replaceChineseYears(rawText, true);
  const hits: RawDateHit[] = [];
  const today = getCivilDateTimeAtFixedOffset(new Date(), 8);
  const maxBirthYear = today.year;
  const cur2 = today.year % 100;
  const hasBirthOrElderContext = BIRTH_ELDER_CONTEXT_RE.test(rawText);
  for (const pattern of DATE_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      if (pattern !== DATE_PATTERNS[0] && hits.some((hit) => start < hit.end && end > hit.start)) continue;
      if ((pattern === DATE_PATTERNS[3] || pattern === DATE_PATTERNS[4]) &&
          NON_BIRTH_ID_PREFIX_RE.test(text.slice(Math.max(0, start - 8), start))) continue;

      const [, yearText, first, second, chineseMonth, chineseDay] = match;
      const chinese = pattern === DATE_PATTERNS[0];
      let year = Number(yearText);
      if (year < 100) {
        year += year <= cur2 ? 2000 : year <= cur2 + 5 && !hasBirthOrElderContext ? 2000 : 1900;
      }
      const [month, day] = chinese ? [parseCalendarNumber(chineseMonth, true), parseCalendarNumber(chineseDay, true)] :
        pattern === DATE_PATTERNS[4] ? splitCompactDate(first) : [Number(first), Number(second)];
      if (!(year <= maxBirthYear && month >= 1 && month <= 12 && day >= 1 && day <= 31)) continue;
      const leap = chinese && Boolean(second);
      const lookbehind = text.slice(Math.max(0, start - 10), start);
      const explicitSolar = (chinese && SOLAR_MARKER_RE.test(first ?? '')) ||
        /(?:公历|阳历|新历|国历)(?:\s*的)?\s*$/.test(lookbehind);
      const lookbehindLunar = !explicitSolar && LUNAR_MARKER.test(lookbehind.split(SOLAR_MARKER_RE).pop() ?? '');
      const lunar = (chinese && (leap || /^初|^廿/.test(chineseDay) || LUNAR_MARKER.test(first ?? '') ||
        (!explicitSolar && /^[正冬腊]$/.test(chineseMonth)))) || lookbehindLunar;
      if (!lunar) {
        if (!isRealGregorianDate(year, month, day)) continue;
        if (year === today.year && (month > today.month || (month === today.month && day > today.day))) continue;
      }
      const date: BirthDate = { year, month, day, calendarType: lunar ? 'lunar' : 'solar' };
      if (leap) date.isLeapMonth = true;
      hits.push({ start, end, date });
    }
  }
  return hits.sort((a, b) => a.start - b.start);
}

const APPROXIMATE_TIME_LABELS = { range: '约略时段', invalid: '出生时间无效', unknown: '时辰待定' };
function formatProfileSummary(
  fields: Pick<
    ExtractedBirthProfile,
    'name' | 'gender' | 'year' | 'month' | 'day' | 'calendarType' | 'isLeapMonth' | 'hour' | 'minute' | 'timeKind' | 'birthPlace'
  >,
  roleIndex?: number,
): string {
  const genderLabel = formatGenderLabel(fields.gender) || '性别待定';
  const role = roleIndex === undefined ? undefined : fields.gender ? `${genderLabel}方` : roleIndex === 0 ? '命主一' : '命主二';
  const name = fields.name ?? role;
  const calendar = fields.calendarType === 'solar' ? '公历' : fields.isLeapMonth ? '农历闰' : '农历';
  const dateLabel = `${calendar} ${fields.year}-${pad2(fields.month)}-${pad2(fields.day)}`;
  const timeLabel = fields.timeKind === 'exact' ? `${pad2(fields.hour!)}:${pad2(fields.minute!)}` :
    APPROXIMATE_TIME_LABELS[fields.timeKind];
  return [name, genderLabel, dateLabel, timeLabel, fields.birthPlace].filter(Boolean).join(' · ');
}

function birthProfile(date: BirthDate, before: string, after: string, roleIndex?: number): ExtractedBirthProfile {
  const gender = detectGender(before) ?? detectGender(after);
  const genderLabel = formatGenderLabel(gender) || '性别待定';
  const role = roleIndex === undefined ? undefined : gender ? `${genderLabel}方` : roleIndex === 0 ? '命主一' : '命主二';
  const name = detectExplicitName(before) ?? detectExplicitName(after) ?? role;
  const clock = detectTime(after);
  const explicitPlace = detectExplicitPlace(after) ?? detectExplicitPlace(before);
  let place = findPlace(explicitPlace, after);
  if (!place.birthPlace) place = findPlace(undefined, before);

  const fields = { ...date, ...clock, ...place, ...(name && { name }), ...(gender && { gender }) };
  return { ...fields, summary: formatProfileSummary(fields, roleIndex) };
}

const PARTNER_BOUNDARY_RE = /(?:对方|对象|伴侣|另一半|男方|女方|男朋友|女朋友|男友|女友|老公|老婆|丈夫|妻子|(?<![A-Za-z])TA(?![A-Za-z]))/i;
const PARTNER_BOUNDARY_GLOBAL_RE = new RegExp(PARTNER_BOUNDARY_RE.source, 'gi');
const ROLE_BOUNDARY = /(?:^|\n)\s*(?=(?:男方|女方|命主[一二12]|甲方|乙方|本人|自己|对方|对象|伴侣|男友|女友|老公|老婆)\s*[:：\s])/;
const QUESTION_LABEL = /(?:^|\n)\s*(?:问题|想问|所问之事|咨询问题|求测事项)\s*[:：\s]\s*([\s\S]+)$/;
const TWO_PERSON_HINT = /合盘|合婚|双人配对/;
const TWO_PERSON_NO_DATES = /合盘|合婚|配对|两个人|双方|我和(?:他|她|对象|伴侣|男友|女友)/;
const DATE_QUERY_PREFIX = new RegExp(`${DATE_QUERY_PREFIX_SRC}$`);
const DATE_QUERY_JOIN = new RegExp(String.raw`^[\s，,、]*(?:${DATE_QUERY_JOIN_TOKENS_SRC}|[，,、])\s*${CALENDAR_KEYWORD_SRC}?\s*$`, 'i');
const BIRTH_DATE_PREFIX = new RegExp(String.raw`(?:${BIRTH_DATE_PREFIX_TOKENS_SRC}|男方|女方|命主[一二12]|甲方|乙方)[\s，,：:]*${CALENDAR_KEYWORD_SRC}?\s*$`);
const DATE_CLOCK_PREFIX = new RegExp(String.raw`^\s*(?:T(?=\d)|${FULL_DAY_PERIOD_SRC}|\d{1,2}\s*[:：点时–—~～到至-])`);
const BIRTH_DATE_SUFFIX = /^[^，,。；;！？!?\n]{0,24}?(?:出生|生人|生的)/;
const RECENT_YEAR_BIRTH_CUE = /(?:出生|生于|生在|生人|生的|生日|生辰|宝宝|婴儿|孩子|男命|女命|男孩|女孩|乾造|坤造|八字|紫微|星盘|合盘|命盘)/;

function selectBirthDateHits(text: string, hits: RawDateHit[]): RawDateHit[] {
  const refYear = getCivilDateTimeAtFixedOffset(new Date(), 8).year;
  const evidence = hits.map(({ start, end, date }, index) => {
    const before = text.slice(hits[index - 1]?.end ?? 0, start);
    const after = text.slice(end, hits[index + 1]?.start);
    // “甲日出生，乙日的运势”中的出生修饰甲日，不能同时作为乙日的前缀。
    const prefix = index > 0 && BIRTH_DATE_SUFFIX.test(before) ? before.replace(/^[^，,]*[，,]/, '') : before;
    const birth = BIRTH_DATE_PREFIX.test(prefix) || BIRTH_DATE_SUFFIX.test(after) ||
      (DATE_CLOCK_PREFIX.test(after) && detectTime(after).timeKind !== 'unknown');
    const recentUnmarked = !birth && date.year >= refYear - 1 && !RECENT_YEAR_BIRTH_CUE.test(`${before}${after}`);
    const query = recentUnmarked || (!birth && (DATE_QUERY_PREFIX.test(before) || DATE_QUERY_SUFFIX.test(after)));
    return { birth, query, joined: DATE_QUERY_JOIN.test(before) };
  });
  linkDateQueries(evidence);
  return hits.filter((_, index) => !evidence[index]!.query);
}

export function extractBirthProfiles(text: string): ExtractedBirthResult {
  const clean = text.trim();
  const relationship = RELATIONSHIP_PATTERNS.find(([, pattern]) => pattern.test(clean))?.[0];
  const structured = detectStructuredInputs(clean);
  if (!clean) return { profiles: [], isTwoPerson: false, relationship, structured };

  const questionMatch = QUESTION_LABEL.exec(clean);
  const question = questionMatch?.[1].trim();
  const source = questionMatch ? clean.slice(0, questionMatch.index).trim() : clean;
  const context = { relationship, ...(question && { question }), structured };
  const blocks = source.split(ROLE_BOUNDARY).map((block) => block.trim()).filter(Boolean);
  const hooks = { detectTime, detectGender, findPlace, formatSummary: formatProfileSummary };
  if (blocks.length >= 2) {
    const profiles: ExtractedBirthProfile[] = [];
    for (const block of blocks) {
      const hit = selectBirthDateHits(block, findDateHits(block))[0];
      if (hit) profiles.push(birthProfile(hit.date, block.slice(0, hit.start), block.slice(hit.end), profiles.length));
      if (profiles.length === 2) return enrichBirthResultWithSlotNer({ profiles, isTwoPerson: true, ...context }, clean, hooks);
    }
  }
  const rawHits = findDateHits(source);
  const selectedHits = selectBirthDateHits(source, rawHits);
  const selectedSet = new Set(selectedHits);
  const rejectedDateRanges = rawHits
    .filter((hit) => !selectedSet.has(hit))
    .map(({ start, end }) => ({ start, end }));
  const hits = selectedHits.slice(0, 2);
  const profiles = hits.map(({ date, start, end }, index) => {
    const hitIndex = rawHits.findIndex((hit) => hit.start === start);
    const previous = rawHits[hitIndex - 1];
    const next = rawHits[hitIndex + 1];
    let before = source.slice(Math.max(previous?.end ?? 0, start - (index ? 24 : 64)), start);
    let after = source.slice(end, Math.min(next?.start ?? source.length, end + (next ? 42 : 80)));
    if (index === 0) {
      const partnerCut = PARTNER_BOUNDARY_RE.exec(after);
      if (partnerCut) after = after.slice(0, partnerCut.index);
    } else {
      let lastPartnerStart = -1;
      for (const m of before.matchAll(PARTNER_BOUNDARY_GLOBAL_RE)) lastPartnerStart = m.index;
      if (lastPartnerStart >= 0) before = before.slice(lastPartnerStart);
    }
    return birthProfile(date, before, after, hits.length > 1 ? index : undefined);
  });
  const hint = profiles.length ? TWO_PERSON_HINT : TWO_PERSON_NO_DATES;
  const affirmativeText = stripNegatedMethodClauses(normalizeQuery(clean));
  return enrichBirthResultWithSlotNer(
    { profiles, isTwoPerson: profiles.length >= 2 || hint.test(affirmativeText), ...context },
    clean,
    { ...hooks, rejectedDateRanges },
  );
}
