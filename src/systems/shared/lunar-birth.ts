import { getSolarDateFromLunarDate } from '../lunar-calendar';
import { pad2 } from './civil-time';

const LUNAR_DIGITS: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 廿: 20, 卅: 30, 正: 1, 冬: 11, 腊: 12,
};

function parseLunarNum(raw: string): number {
  const s = raw.trim().replace(/^初/u, '');
  if (/^\d+$/.test(s)) return Number(s);
  if (s === '二十' || s === '廿') return 20;
  if (s === '三十' || s === '卅') return 30;
  if (s.startsWith('廿')) return 20 + (LUNAR_DIGITS[s.slice(1)] ?? NaN);
  if (s.startsWith('卅')) return 30 + (LUNAR_DIGITS[s.slice(1)] ?? NaN);
  if (s.includes('十')) {
    const [tens, ones] = s.split('十');
    return (tens ? (LUNAR_DIGITS[tens] ?? NaN) : 1) * 10 + (ones ? (LUNAR_DIGITS[ones] ?? NaN) : 0);
  }
  if (s.length === 1 && Object.hasOwn(LUNAR_DIGITS, s)) return LUNAR_DIGITS[s]!;
  return Array.from(s).reduce((acc, ch) => acc * 10 + (LUNAR_DIGITS[ch] ?? NaN), 0);
}

export type ExplicitLunarBirthResolution =
  | {
      ok: true;
      year: number;
      month: number;
      day: number;
      lunarYear: number;
      lunarMonth: number;
      lunarDay: number;
      isLeapMonth: boolean;
      solarDate: string;
    }
  | { ok: false; reason: string };

const TRADITIONAL_LUNAR_MAP: Record<string, string> = {
  農: '农', 曆: '历', 陰: '阴', 舊: '旧', 閏: '闰', 臘: '腊',
};
const normalizeLunarScript = (text: string): string =>
  Array.from(text, (ch) => TRADITIONAL_LUNAR_MAP[ch] ?? ch).join('');

const EXPLICIT_LUNAR_BIRTH_RE = /(?:农历|阴历|旧历)\s*(\d{4})\s*年\s*(非闰|不闰|闰)?\s*(正|冬|腊|十[一二]?|[一二三四五六七八九]|1[0-2]|0?[1-9])\s*月\s*(初[一二三四五六七八九十]|廿[一二三四五六七八九]?|二十[一二三四五六七八九]?|三十|卅|十[一二三四五六七八九]?|[一二三四五六七八九]|[12]\d|30|0?[1-9])(?![\d一二三四五六七八九十廿卅])\s*[日号]?/gu;

/**
 * 独立存放（避免把 vendor-tyme 拖入 natal-age.ts 及纯前端卡片闭包）：
 * 解析文本中明确的「农历YYYY年(闰)M月D日」并换算为外推格里历公历日期；歧义或非法日期显式拒绝。
 */
export function resolveExplicitLunarBirthToSolar(text: string): ExplicitLunarBirthResolution {
  const normalized = normalizeLunarScript((text || '').normalize('NFKC'));
  const matches = [...normalized.matchAll(EXPLICIT_LUNAR_BIRTH_RE)];
  if (!matches.length) {
    return { ok: false, reason: '未识别到明确的「农历YYYY年(闰)M月D日」出生日期。' };
  }
  if (matches.length > 1) {
    return { ok: false, reason: '检测到多组农历出生日期，请仅保留本人一条明确日期。' };
  }
  const [, yearStr, leapMarker = '', monthStr, dayStr] = matches[0]!;
  const lunarYear = Number(yearStr);
  const lunarMonth = parseLunarNum(monthStr);
  const lunarDay = parseLunarNum(dayStr);
  if (!Number.isInteger(lunarYear) || lunarYear < 1 || lunarYear > 9999
    || !Number.isInteger(lunarMonth) || lunarMonth < 1 || lunarMonth > 12
    || !Number.isInteger(lunarDay) || lunarDay < 1 || lunarDay > 30) {
    return { ok: false, reason: `农历日期无效：${yearStr}年${leapMarker}${monthStr}月${dayStr}日。` };
  }
  const isLeapMonth = leapMarker === '闰';
  const explicitNonLeap = leapMarker === '非闰' || leapMarker === '不闰';
  let hasLeapSameMonth = false;
  try {
    getSolarDateFromLunarDate(lunarYear, -lunarMonth, 1);
    hasLeapSameMonth = true;
  } catch {
    hasLeapSameMonth = false;
  }
  if (isLeapMonth && !hasLeapSameMonth) {
    return { ok: false, reason: `农历${lunarYear}年无闰${lunarMonth}月，请核对出生月份。` };
  }
  if (!isLeapMonth && !explicitNonLeap && hasLeapSameMonth) {
    return {
      ok: false,
      reason: `农历${lunarYear}年含闰${lunarMonth}月，未注明是否闰月存在歧义，请明确写为「闰${lunarMonth}月」或「非闰${lunarMonth}月」。`,
    };
  }
  try {
    const signedMonth = isLeapMonth ? -lunarMonth : lunarMonth;
    const solar = getSolarDateFromLunarDate(lunarYear, signedMonth, lunarDay);
    return {
      ok: true,
      ...solar,
      lunarYear,
      lunarMonth,
      lunarDay,
      isLeapMonth,
      solarDate: `${String(solar.year).padStart(4, '0')}-${pad2(solar.month)}-${pad2(solar.day)}`,
    };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : `农历${lunarYear}年${isLeapMonth ? '闰' : ''}${lunarMonth}月${lunarDay}日换算失败。`,
    };
  }
}
