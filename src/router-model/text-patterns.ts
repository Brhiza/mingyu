const CHINESE_DIGITS: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

const CHINESE_YEAR = /([一二][零〇一二三四五六七八九]{3})\s*年/g;
const SHORT_CHINESE_YEAR = /(?<![一二三四五六七八九十零〇\d])([零〇一二三四五六七八九]{2})\s*年/g;
const CALENDAR_NUMBERS: Record<string, number> = { 正: 1, 冬: 11, 腊: 12 };
export const PHONE_NUMBER = String.raw`1[3-9]\d{9}`;
export const PLATE_SRC = String.raw`[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][a-z][·.\s-]?[a-z0-9]{5,6}`;
export const PLATE_RE = new RegExp(PLATE_SRC, 'i');

export function compilePattern([source, flags]: readonly string[]): RegExp {
  return new RegExp(source, flags);
}

export function compilePatterns<Key extends string>(patterns: Record<Key, readonly string[]>): Record<Key, RegExp> {
  return Object.fromEntries(Object.entries<readonly string[]>(patterns).map(([key, spec]) =>
    [key, compilePattern(spec)],
  )) as Record<Key, RegExp>;
}

export type PatternRule<T> = readonly [result: T, pattern: RegExp, qualifier?: RegExp];
export function compileRules<T extends string>(rows: readonly (string | string[])[][]): PatternRule<T>[] {
  return rows.map(([result, pattern, qualifier]) => [
    result as T, compilePattern(pattern as string[]),
    Array.isArray(qualifier) ? compilePattern(qualifier) : undefined,
  ]);
}

export function replaceChineseYears(text: string, includeShortYear = false): string {
  const replaceYear = (_: string, year: string) => {
    const digits = Array.from(year, (digit) => CHINESE_DIGITS[digit]).join('');
    return `${digits}年`;
  };
  const normalized = text.replace(CHINESE_YEAR, replaceYear);
  return includeShortYear ? normalized.replace(SHORT_CHINESE_YEAR, replaceYear) : normalized;
}

export function parseCalendarNumber(raw: string, _lunar = false): number {
  const text = raw.trim();
  if (/^\d+$/.test(text)) return Number(text);
  if (Object.hasOwn(CALENDAR_NUMBERS, text)) return CALENDAR_NUMBERS[text];
  if (text.startsWith('初')) {
    return parseCalendarNumber(text.slice(1));
  }
  if (text.startsWith('廿')) {
    if (text.length === 1) return 20;
    return text.length === 2 && Object.hasOwn(CHINESE_DIGITS, text[1]) ? 20 + CHINESE_DIGITS[text[1]] : NaN;
  }
  if (text.includes('十')) {
    const parts = text.split('十');
    if (parts.length !== 2) return NaN;
    const [tens, units] = parts;
    const tensVal = tens === '' ? 1 : Object.hasOwn(CHINESE_DIGITS, tens) ? CHINESE_DIGITS[tens] : NaN;
    const unitsVal = units === '' ? 0 : Object.hasOwn(CHINESE_DIGITS, units) ? CHINESE_DIGITS[units] : NaN;
    return tensVal * 10 + unitsVal;
  }
  return Object.hasOwn(CHINESE_DIGITS, text) ? CHINESE_DIGITS[text] : NaN;
}

export function isRealGregorianDate(year: number, month: number, day: number): boolean {
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() + 1 === month && probe.getUTCDate() === day;
}

export function firstMatch(text: string, patterns: readonly RegExp[]): RegExpExecArray | undefined {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) return match;
  }
  return undefined;
}
