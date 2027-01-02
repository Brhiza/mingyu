import { getBeijingYear, getCivilDateTimeAtFixedOffset } from '../systems/shared/fixed-offset-time';
import { getSlotExtractor, type ExtractedSlotSpan } from './runtime-hook';
import { DATE_QUERY_SUFFIX, LUNAR_MARKER_RE } from './chinese-time-patterns';
import { isRealGregorianDate, parseCalendarNumber, replaceChineseYears } from './text-patterns';
import type { ExtractedBirthProfile, ExtractedBirthResult, ExtractedBirthTimeKind, PartnerBirthHint } from './birth-extractor';

interface MergerHooks {
  detectTime: (segment: string) => {
    hour?: number;
    minute?: number;
    second?: number;
    timeKind: ExtractedBirthTimeKind;
    timeIndex: number | 'unknown';
  };
  detectGender: (segment: string) => 'male' | 'female' | undefined;
  findPlace: (
    explicitPlace: string | undefined,
    segment: string,
  ) => {
    birthPlace?: string;
    latitude?: number;
    longitude?: number;
    timezone?: number;
    timeZoneId?: string;
  };
  formatSummary: (
    fields: Pick<
      ExtractedBirthProfile,
      'name' | 'gender' | 'year' | 'month' | 'day' | 'calendarType' | 'isLeapMonth' | 'hour' | 'minute' | 'timeKind' | 'birthPlace'
    >,
    roleIndex?: number,
  ) => string;
  rejectedDateRanges?: ReadonlyArray<{ start: number; end: number }>;
}

interface PersonSlotGroup {
  role?: string;
  date?: string;
  time?: string;
  loc?: string;
  gender?: string;
  relAge?: string;
  name?: string;
}

const SOLAR_FESTIVALS: readonly [RegExp, number, number][] = [
  [/国庆/, 10, 1],
  [/元旦/, 1, 1],
  [/儿童/, 6, 1],
  [/圣诞/, 12, 25],
  [/五一|劳动/, 5, 1],
  [/情人/, 2, 14],
];

const LUNAR_FESTIVALS: readonly [RegExp, number, number][] = [
  [/春节|大年初一|过年/, 1, 1],
  [/元宵/, 1, 15],
  [/端午/, 5, 5],
  [/七夕/, 7, 7],
  [/中秋/, 8, 15],
  [/重阳/, 9, 9],
  [/腊八/, 12, 8],
  [/除夕|大年三十/, 12, 30],
];

const PARTNER_ROLE_RE = /对象|伴侣|男友|男朋友|女友|女朋友|老公|老婆|未婚|合伙|闺蜜|对方|男方|女方|命主[二2]|乙方/;
const BARE_CN2_YEAR_RE = /^([零〇一二三四五六七八九]{2})(?:年|后)?/;
const CN_DIGITS_MAP: Record<string, string> = {
  零: '0', 〇: '0', 一: '1', 二: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9',
};

function parseYearFromText(dateText: string, relAgeText: string | undefined, p1Year: number | undefined, refYear: number): number | undefined {
  let s = replaceChineseYears(dateText, true);
  const bare = BARE_CN2_YEAR_RE.exec(s);
  if (bare && !/^\d/.test(s)) {
    const yy = Array.from(bare[1]!, (ch) => CN_DIGITS_MAP[ch] ?? '').join('');
    if (yy.length === 2) s = `${yy}年${s.slice(bare[0].length)}`;
  }

  const fullMatch = /((?:19|20)\d{2})/.exec(s);
  if (fullMatch) return Number(fullMatch[1]);
  const shortMatch = /(?<!\d)(\d{2})\s*[年后]/.exec(s) ?? /^(\d{2})(?=(?:农历|阴历|公历|阳历|正|冬|腊|[一二三四五六七八九十]))/.exec(s);
  if (shortMatch) {
    const y2 = Number(shortMatch[1]);
    const cur2 = refYear % 100;
    return y2 + (y2 <= cur2 ? 2000 : 1900);
  }

  if (relAgeText) {
    const diffSmall = /(?:比[我他她]?小|小[我他她]?)\s*([一二两三四五六七八九十\d]{1,2})\s*岁/.exec(relAgeText);
    if (diffSmall && p1Year !== undefined) {
      const d = parseCalendarNumber(diffSmall[1]!);
      if (d >= 1 && d <= 40) return p1Year + d;
    }
    const diffLarge = /(?:比[我他她]?大|大[我他她]?)\s*([一二两三四五六七八九十\d]{1,2})\s*岁/.exec(relAgeText);
    if (diffLarge && p1Year !== undefined) {
      const d = parseCalendarNumber(diffLarge[1]!);
      if (d >= 1 && d <= 40) return p1Year - d;
    }
    const curAge = /(?:今年|目前)?\s*(\d{1,2}|[一二三四五六七八九十]{1,3})\s*岁/.exec(relAgeText);
    if (curAge) {
      const age = parseCalendarNumber(curAge[1]!);
      if (age >= 1 && age <= 100) return refYear - age;
    }
  }
  return undefined;
}

type ParsedBirthDateFields = {
  year: number;
  month: number;
  day: number;
  calendarType: 'solar' | 'lunar';
  isLeapMonth?: boolean;
};

function isValidBirthCalendarDate(year: number, month: number, day: number, isLunar: boolean): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  if (isLunar) return true;
  if (!isRealGregorianDate(year, month, day)) return false;
  const today = getCivilDateTimeAtFixedOffset(new Date(), 8);
  return year < today.year || (year === today.year && (month < today.month || (month === today.month && day <= today.day)));
}

function parseColloquialBirthDate(
  dateText: string,
  relAgeText: string | undefined,
  p1Year: number | undefined,
  refYear: number,
): ParsedBirthDateFields | undefined {
  const year = parseYearFromText(dateText, relAgeText, p1Year, refYear);
  if (!year || year > refYear || year < 1900) return undefined;

  const clean = replaceChineseYears(dateText, true).replace(/那天|当天/g, '');
  const explicitSolar = /阳历|公历|新历|国历/.test(clean);
  const explicitLunar = LUNAR_MARKER_RE.test(clean);

  for (const [pat, month, day] of SOLAR_FESTIVALS) {
    if (pat.test(clean)) {
      if (!isValidBirthCalendarDate(year, month, day, explicitLunar)) return undefined;
      return { year, month, day, calendarType: explicitLunar ? ('lunar' as const) : ('solar' as const) };
    }
  }
  for (const [pat, month, day] of LUNAR_FESTIVALS) {
    if (pat.test(clean)) {
      if (!isValidBirthCalendarDate(year, month, day, !explicitSolar)) return undefined;
      return { year, month, day, calendarType: explicitSolar ? ('solar' as const) : ('lunar' as const) };
    }
  }

  const iso = /((?:19|20)\d{2}|\d{2})[-./](\d{1,2})[-./](\d{1,2})/.exec(clean);
  if (iso) {
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (isValidBirthCalendarDate(year, m, d, explicitLunar)) {
      return { year, month: m, day: d, calendarType: explicitLunar ? ('lunar' as const) : ('solar' as const) };
    }
  }

  const compact = /(?<!\d)((?:19|20)\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/.exec(clean);
  if (compact) {
    const m = Number(compact[2]);
    const d = Number(compact[3]);
    if (isValidBirthCalendarDate(year, m, d, explicitLunar)) {
      return {
        year,
        month: m,
        day: d,
        calendarType: explicitLunar ? ('lunar' as const) : ('solar' as const),
      };
    }
  }

  const cnDate =
    /(闰|润)?\s*(\d{1,2}|正|冬|腊|[一二三四五六七八九十]{1,2})\s*月\s*(\d{1,2}|初[一二三四五六七八九十]|廿[一二三四五六七八九]?|三十一?|[一二三四五六七八九十]{1,3})\s*[日号]?/.exec(
      clean.replace(BARE_CN2_YEAR_RE, '').replace(/^\d{2,4}\s*年?/, ''),
    );
  if (cnDate) {
    const leap = Boolean(cnDate[1]);
    const isLunar =
      !explicitSolar &&
      (explicitLunar || leap || /^[正冬腊]$/.test(cnDate[2]!) || /^(?:初|廿)/.test(cnDate[3]!));
    const month = parseCalendarNumber(cnDate[2]!, isLunar);
    const day = parseCalendarNumber(cnDate[3]!, isLunar);
    if (isValidBirthCalendarDate(year, month, day, isLunar)) {
      return {
        year,
        month,
        day,
        calendarType: isLunar ? ('lunar' as const) : ('solar' as const),
        ...(leap && { isLeapMonth: true }),
      };
    }
  }

  return undefined;
}

const QUERY_DATE_PREFIX_RE = /(?:复盘|回看|预测|测算|查看)\s*$/;
const BIRTH_DATE_GUARD_RE = /(?:出生|生人|生的|生于|生在|八字|星盘|紫微|命盘|合盘|农历|阳历|阴历|公历)/;
const SINGLE_ASCII_LOC_RE = /^[A-Za-z0-9]$/;
const NON_PLACE_EVENT_RE = /(?:分手|复合|离婚|结婚|领证|订婚|入职|离职|跳槽|辞职|裁员|被裁|失业|出差|买房|卖房|提车|手术|住院|认识|在一起|搬家|乔迁|签约|面试|相亲|开业|动土|装修|考试|考研|考公|升职|加薪|创业|怀孕|生娃|失恋|吵架|冷战|出轨|运势|合婚|合盘|八字|紫微|星盘|塔罗|奇门|六爻|梅花|怎么|什么|可以|适合|事业|感情|财运|学业|健康)/;
const LOC_PREFIX_RE = /^(?:出生[在于]?|生[在于]|老家在?|来自)\s*/;

function resolveSlotPlace(rawLoc: string | undefined, hooks: MergerHooks) {
  if (!rawLoc) return {};
  const cleanLoc = rawLoc.replace(LOC_PREFIX_RE, '').trim();
  if (cleanLoc.length < 2 || SINGLE_ASCII_LOC_RE.test(cleanLoc) || NON_PLACE_EVENT_RE.test(cleanLoc)) return {};
  const resolved = hooks.findPlace(cleanLoc, cleanLoc);
  return resolved.latitude !== undefined ? resolved : {};
}

function isRejectedQueryDateSpan(
  sp: ExtractedSlotSpan,
  text: string,
  rejectedRanges?: ReadonlyArray<{ start: number; end: number }>,
): boolean {
  if (rejectedRanges?.some((r) => sp.start < r.end && sp.end > r.start)) return true;
  const before = text.slice(Math.max(0, sp.start - 16), sp.start);
  const after = text.slice(sp.end, Math.min(text.length, sp.end + 20));
  const clauseBefore = before.split(/[，,。；;！？!?\n]/).pop() ?? '';
  if (BIRTH_DATE_GUARD_RE.test(clauseBefore) || BIRTH_DATE_GUARD_RE.test(after)) return false;
  return DATE_QUERY_SUFFIX.test(after) || QUERY_DATE_PREFIX_RE.test(before);
}

function groupSpansByPerson(
  spans: readonly ExtractedSlotSpan[],
  text: string,
  hooks: MergerHooks,
): { groups: PersonSlotGroup[]; questions: string[] } {
  const rejectedRanges = hooks.rejectedDateRanges;
  const groups: PersonSlotGroup[] = [];
  const questions: string[] = [];
  const ensureCurrent = (): PersonSlotGroup => {
    if (!groups.length) groups.push({});
    return groups[groups.length - 1]!;
  };

  for (const sp of spans) {
    if (sp.type === 'QUEST') {
      questions.push(sp.text);
      continue;
    }
    if (sp.type === 'DATE' && isRejectedQueryDateSpan(sp, text, rejectedRanges)) {
      continue;
    }
    let cur = ensureCurrent();
    if (sp.type === 'ROLE') {
      if (
        groups.length < 2 &&
        (cur.date || cur.loc || cur.time || (cur.role && PARTNER_ROLE_RE.test(sp.text)))
      ) {
        groups.push({});
        cur = groups[groups.length - 1]!;
      }
      cur.role = sp.text;
    } else if (sp.type === 'DATE') {
      if (cur.date && groups.length < 2) {
        groups.push({});
        cur = groups[groups.length - 1]!;
      }
      if (!cur.date) cur.date = sp.text;
    } else if (sp.type === 'REL_AGE') {
      if ((cur.date || cur.relAge) && groups.length < 2) {
        groups.push({});
        cur = groups[groups.length - 1]!;
      }
      if (!cur.relAge) cur.relAge = sp.text;
    } else if (sp.type === 'TIME' && !cur.time) {
      cur.time = sp.text;
    } else if (sp.type === 'LOC' && !cur.loc) {
      if (resolveSlotPlace(sp.text, hooks).latitude !== undefined) cur.loc = sp.text;
    } else if (sp.type === 'GENDER' && !cur.gender) {
      cur.gender = sp.text;
    } else if (sp.type === 'NAME' && !cur.name) {
      cur.name = sp.text;
    }
  }
  return { groups: groups.slice(0, 2), questions };
}

function resolveGenderFromGroup(g: PersonSlotGroup, hooks: MergerHooks): 'male' | 'female' | undefined {
  return (g.gender ? hooks.detectGender(g.gender) : undefined) ?? (g.role ? hooks.detectGender(g.role) : undefined);
}

function refreshSummary(p: ExtractedBirthProfile, hooks: MergerHooks, roleIndex?: number): ExtractedBirthProfile {
  return { ...p, summary: hooks.formatSummary(p, roleIndex) };
}

/**
 * 使用端侧 Slot NER 模型提取的口语化槽位补全正则结果：
 * - 保留已有完整正则字段，绝不破坏确定性格式匹配；
 * - 补全缺失的口语日期（九五年腊月初八、国庆节）、相对年龄（比我小两岁）、县市籍贯及非标签问题句。
 */
export function enrichBirthResultWithSlotNer(
  base: ExtractedBirthResult,
  text: string,
  hooks: MergerHooks,
): ExtractedBirthResult {
  const extractor = getSlotExtractor();
  if (!extractor || !text.trim()) return base;

  const spans = extractor(text);
  if (!spans.length) return base;

  const { groups, questions } = groupSpansByPerson(spans, text, hooks);
  const refYear = getBeijingYear();
  let p1Year: number | undefined = base.profiles[0]?.year;

  let partnerHint: PartnerBirthHint | undefined;
  const nerProfiles: ExtractedBirthProfile[] = [];
  for (let idx = 0; idx < groups.length; idx++) {
    const grp = groups[idx]!;
    if (!grp.date && !grp.relAge) continue;
    const parsedDate: ParsedBirthDateFields | undefined = grp.date
      ? parseColloquialBirthDate(grp.date, grp.relAge, idx === 0 ? undefined : p1Year, refYear)
      : undefined;
    if (!parsedDate) {
      if (idx === 1 || PARTNER_ROLE_RE.test(grp.role ?? '')) {
        const hintYear = parseYearFromText(grp.date ?? '', grp.relAge, p1Year, refYear);
        const hintGender = resolveGenderFromGroup(grp, hooks);
        const hintPlace = resolveSlotPlace(grp.loc, hooks);
        if ((hintYear && hintYear >= 1900 && hintYear <= refYear) || hintGender || hintPlace.birthPlace) {
          partnerHint = {
            ...(hintYear && hintYear >= 1900 && hintYear <= refYear && { year: hintYear }),
            ...(hintGender && { gender: hintGender }),
            ...hintPlace,
          };
        }
      }
      continue;
    }
    if (idx === 0 && p1Year === undefined) p1Year = parsedDate.year;

    const gender = resolveGenderFromGroup(grp, hooks);
    const clock = grp.time ? hooks.detectTime(grp.time) : { timeKind: 'unknown' as const, timeIndex: 'unknown' as const };
    const place = resolveSlotPlace(grp.loc, hooks);
    const name = grp.name;
    const roleIdx = groups.length > 1 ? idx : undefined;
    const fields = { ...parsedDate, ...clock, ...place, ...(name && { name }), ...(gender && { gender }) };
    nerProfiles.push({ ...fields, summary: hooks.formatSummary(fields, roleIdx) });
  }

  if (!nerProfiles.length) {
    if (partnerHint && !base.partnerHint) {
      return { ...base, partnerHint };
    }
    return base;
  }

  const totalCount = Math.max(base.profiles.length, nerProfiles.length);
  const roleNeeded = totalCount > 1;
  const merged: ExtractedBirthProfile[] = [];

  for (let i = 0; i < totalCount; i++) {
    const b = base.profiles[i];
    const n = nerProfiles[i];
    if (b && n) {
      const updated: ExtractedBirthProfile = {
        ...b,
        ...(!b.birthPlace && n.birthPlace && {
          birthPlace: n.birthPlace,
          ...(n.latitude !== undefined && { latitude: n.latitude }),
          ...(n.longitude !== undefined && { longitude: n.longitude }),
          ...(n.timezone !== undefined && { timezone: n.timezone }),
          ...(n.timeZoneId && { timeZoneId: n.timeZoneId }),
        }),
        ...(!b.gender && n.gender && { gender: n.gender }),
        ...(b.timeKind === 'unknown' && n.timeKind !== 'unknown' && {
          hour: n.hour,
          minute: n.minute,
          ...(n.second !== undefined && { second: n.second }),
          timeKind: n.timeKind,
          timeIndex: n.timeIndex,
        }),
        ...(n.name && (!b.name || /^(?:男方|女方|命主[一二])$/.test(b.name)) && { name: n.name }),
      };
      merged.push(refreshSummary(updated, hooks, roleNeeded ? i : undefined));
    } else if (b) {
      merged.push(refreshSummary(b, hooks, roleNeeded ? i : undefined));
    } else if (n) {
      merged.push(refreshSummary(n, hooks, roleNeeded ? i : undefined));
    }
  }

  const question = base.question ?? (questions[0]?.trim() || undefined);
  const resolvedPartnerHint = base.partnerHint ?? partnerHint;
  return {
    ...base,
    profiles: merged.slice(0, 2),
    isTwoPerson: merged.length >= 2 || base.isTwoPerson,
    ...(resolvedPartnerHint && merged.length < 2 && { partnerHint: resolvedPartnerHint }),
    ...(question && { question }),
  };
}
