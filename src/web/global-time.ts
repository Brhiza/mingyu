import { civilShichenHours, civilShichenIndex } from '../systems/shared/shichen';
import {
  civilDateTimeToUtcTimestamp,
  createTimezoneOffsetReader,
  formatFixedTimezoneOffset,
  getCivilDateTimeAtFixedOffset,
  listCivilTimeCandidates,
  pad2, validateCivilDate,
} from '../systems/shared/civil-time';

export type TimeRegionScope = 'domestic' | 'overseas';

export interface GlobalOffsetOption {
  value: number;
  label: string;
}

export const UTC_OFFSET_OPTIONS: readonly GlobalOffsetOption[] = [
  { value: -12, label: 'UTC-12:00（国际换日线西）' },
  { value: -11, label: 'UTC-11:00（萨摩亚/中途岛）' },
  { value: -10, label: 'UTC-10:00（夏威夷檀香山）' },
  { value: -9, label: 'UTC-09:00（阿拉斯加）' },
  { value: -8, label: 'UTC-08:00（美国太平洋/温哥华）' },
  { value: -7, label: 'UTC-07:00（美国山地时间）' },
  { value: -6, label: 'UTC-06:00（美国中部/墨西哥城）' },
  { value: -5, label: 'UTC-05:00（美东纽约/多伦多）' },
  { value: -4, label: 'UTC-04:00（大西洋时间/圣地亚哥）' },
  { value: -3.5, label: 'UTC-03:30（纽芬兰）' },
  { value: -3, label: 'UTC-03:00（圣保罗/布宜诺斯艾利斯）' },
  { value: -2, label: 'UTC-02:00（中大西洋）' },
  { value: -1, label: 'UTC-01:00（亚速尔群岛）' },
  { value: 0, label: 'UTC+00:00（伦敦/都柏林/UTC）' },
  { value: 1, label: 'UTC+01:00（巴黎/柏林/罗马）' },
  { value: 2, label: 'UTC+02:00（雅典/开罗/约翰内斯堡）' },
  { value: 3, label: 'UTC+03:00（莫斯科/伊斯坦布尔/利雅得）' },
  { value: 3.5, label: 'UTC+03:30（德黑兰）' },
  { value: 4, label: 'UTC+04:00（迪拜/阿布扎比）' },
  { value: 4.5, label: 'UTC+04:30（喀布尔）' },
  { value: 5, label: 'UTC+05:00（卡拉奇/塔什干）' },
  { value: 5.5, label: 'UTC+05:30（新德里/孟买/科伦坡）' },
  { value: 5.75, label: 'UTC+05:45（加德满都）' },
  { value: 6, label: 'UTC+06:00（达卡/阿拉木图）' },
  { value: 6.5, label: 'UTC+06:30（仰光）' },
  { value: 7, label: 'UTC+07:00（曼谷/雅加达/河内）' },
  { value: 8, label: 'UTC+08:00（北京/香港/台北/新加坡）' },
  { value: 9, label: 'UTC+09:00（东京/首尔）' },
  { value: 9.5, label: 'UTC+09:30（阿德莱德）' },
  { value: 10, label: 'UTC+10:00（悉尼/墨尔本/关岛）' },
  { value: 11, label: 'UTC+11:00（努美阿/所罗门群岛）' },
  { value: 12, label: 'UTC+12:00（奥克兰/斐济）' },
  { value: 13, label: 'UTC+13:00（汤加/萨摩亚夏令时）' },
  { value: 14, label: 'UTC+14:00（基里巴斯莱恩群岛）' },
];

const DOMESTIC_ZONE_IDS = new Set([
  'Asia/Shanghai', 'Asia/Chongqing', 'Asia/Harbin', 'Asia/Urumqi',
  'Asia/Hong_Kong', 'Asia/Macau', 'Asia/Taipei',
]);

export function isOverseasZone(zone?: { isOverseas?: boolean; timeZoneId?: string; timezone?: number }): boolean {
  if (!zone) return false;
  if (zone.isOverseas) return true;
  if (zone.timeZoneId && !DOMESTIC_ZONE_IDS.has(zone.timeZoneId.trim())) return true;
  if (typeof zone.timezone === 'number' && Number.isFinite(zone.timezone) && Math.abs(zone.timezone - 8) > 1e-6) return true;
  return false;
}

export function formatUtcOffsetTag(offsetHours: number): string {
  return `UTC${formatFixedTimezoneOffset(offsetHours)}`;
}

export function parseClockYmdHm(dateStr: string, timeStr: string): { year: number; month: number; day: number; hour: number; minute: number; second: number } | null {
  if (typeof dateStr !== 'string' || typeof timeStr !== 'string') return null;
  const dMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const tMatch = /^(\d{1,2}):(\d{1,2})$/.exec(timeStr.trim());
  if (!dMatch || !tMatch) return null;
  const year = Number(dMatch[1]), month = Number(dMatch[2]), day = Number(dMatch[3]);
  const hour = Number(tMatch[1]), minute = Number(tMatch[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { year, month, day, hour, minute, second: 0 };
}

export function listRepeatedOffsetsForClock(dateStr: string, timeStr: string, timeZoneId?: string): number[] {
  const zoneId = timeZoneId?.trim();
  const clock = parseClockYmdHm(dateStr, timeStr);
  if (!zoneId || !clock) return [];
  try {
    return listCivilTimeCandidates({ ...clock, timeZoneId: zoneId }).map((item) => item.offset);
  } catch {
    return [];
  }
}

export function resolveGlobalZoneOffset(
  dateStr: string, timeStr: string,
  zone?: { timeZoneId?: string; timezone?: number }, preferredOffset?: number,
) {
  const zoneId = zone?.timeZoneId?.trim();
  const fallback = typeof zone?.timezone === 'number' && Number.isFinite(zone.timezone) ? zone.timezone : 8;
  // Keep a numeric offset for the picker while it is being edited. Only valid clocks may be submitted.
  function result(offsetHours: number, candidates: number[], error?: string) {
    return { offsetHours, offsetMinutes: Math.round(offsetHours * 60), isDstRepeated: candidates.length > 1,
      candidates, error };
  }
  const clock = parseClockYmdHm(dateStr, timeStr);
  const invalid = () => result(fallback, [], '请选择有效的日期和时刻。');
  if (!clock) return invalid();
  try { validateCivilDate(clock); } catch { return invalid(); }
  if (!zoneId) return result(fallback, [fallback]);
  try {
    const candidates = listCivilTimeCandidates({ ...clock, timeZoneId: zoneId }).map(item => item.offset);
    if (!candidates.length) return result(fallback, [], '所选当地时刻不存在，可能处于夏令时跳时区间，请重新选择。');
    const matched = candidates.find(offset => preferredOffset !== undefined && Math.abs(offset - preferredOffset) <= 1 / 3600);
    return result(matched ?? candidates[0]!, candidates);
  } catch {
    return result(fallback, [], '无法识别所选时区，请重新选择地点。');
  }
}

export function shiftZonedClock(date: string, time: string, minutes: number, zone: { timeZoneId?: string; timezone?: number }) {
  const start = resolveGlobalZoneOffset(date, time, zone, zone.timezone);
  if (start.error) return { date, time, offset: start.offsetHours };
  const instant = new Date(Date.parse(toOffsetIso(date, time, start.offsetHours)) + minutes * 60_000);
  const offset = resolveGlobalZoneOffsetAtDate(instant, zone);
  const parts = toWallClockPartsFromDate(instant, offset);
  return { date: parts.dateStr, time: parts.timeStr, offset };
}

export function resolveGlobalZoneOffsetAtDate(
  date: Date,
  zone?: { timeZoneId?: string; timezone?: number },
): number {
  const zoneId = zone?.timeZoneId?.trim();
  if (zoneId) {
    try {
      return createTimezoneOffsetReader(zoneId)(date.getTime());
    } catch {
      // Fallback to fixed numeric offset
    }
  }
  return typeof zone?.timezone === 'number' && Number.isFinite(zone.timezone) ? zone.timezone : 8;
}

export function toWallClockPartsFromDate(date: Date, offsetHours = 8) {
  const safe = Number.isFinite(date.getTime()) ? date : new Date();
  const shifted = new Date(safe.getTime() + Math.round(offsetHours * 3_600_000));
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  return {
    year,
    month,
    day,
    hour,
    minute,
    dateStr: `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`,
    timeStr: `${pad2(hour)}:${pad2(minute)}`,
  };
}

export function toOffsetIsoFromDate(date: Date, offsetHours = 8): string {
  const safe = Number.isFinite(date.getTime()) ? date : new Date();
  const parts = toWallClockPartsFromDate(safe, offsetHours);
  return `${parts.dateStr}T${parts.timeStr}:${pad2(safe.getUTCSeconds())}${formatFixedTimezoneOffset(offsetHours)}`;
}

export function toOffsetIso(dateStr: string, timeStr: string, offsetHours = 8): string {
  const fallback = toOffsetIsoFromDate(new Date(), offsetHours);
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : fallback.slice(0, 10);
  const [rawH, rawM] = timeStr.split(':');
  const hh = pad2(Math.min(23, Math.max(0, Number.parseInt(rawH || '12', 10) || 0)));
  const mm = pad2(Math.min(59, Math.max(0, Number.parseInt(rawM || '0', 10) || 0)));
  return `${cleanDate}T${hh}:${mm}:00${formatFixedTimezoneOffset(offsetHours)}`;
}

export function formatBeijingEquivalent(dateStr: string, timeStr: string, offsetHours: number): string | undefined {
  if (!Number.isFinite(offsetHours) || Math.abs(offsetHours - 8) <= 1e-6) return undefined;
  const clock = parseClockYmdHm(dateStr, timeStr);
  if (!clock) return undefined;
  try {
    const utcMs = civilDateTimeToUtcTimestamp(clock, offsetHours);
    const bj = getCivilDateTimeAtFixedOffset(new Date(utcMs), 8);
    return `${String(bj.year).padStart(4, '0')}-${pad2(bj.month)}-${pad2(bj.day)} ${pad2(bj.hour)}:${pad2(bj.minute)}`;
  } catch {
    return undefined;
  }
}

export function defaultLongitudeForOffset(offsetHours: number): number {
  return Math.max(-180, Math.min(180, Math.round(offsetHours * 15 * 100) / 100));
}

export interface ShichenPickerOption {
  value: string;
  label: string;
  shortLabel: string;
  startHour: number;
  endHour: number;
}

const SHICHEN_BRANCH_LABELS = ['早子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '晚子'] as const;

export const SHICHEN_PICKER_OPTIONS: readonly ShichenPickerOption[] = SHICHEN_BRANCH_LABELS.map((name, idx) => {
  const { startHour, endHour } = civilShichenHours(idx);
  const shortLabel = idx === 0 || idx === 12 ? name : `${name}时`;
  return {
    value: String(idx),
    shortLabel,
    label: `${shortLabel} ${pad2(startHour)}–${pad2(endHour)}`,
    startHour,
    endHour,
  };
});

export function hourToShichenIndex(hour: number): number {
  const safe = Math.min(23, Math.max(0, Math.floor(hour)));
  return civilShichenIndex(safe);
}

export function shiftYmdDays(ymd: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return ymd;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays);
  const d = new Date(ms);
  return `${String(d.getUTCFullYear()).padStart(4, '0')}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function shichenIndexToClockRange(dateStr: string, rawIdx: number) {
  const idx = Math.min(12, Math.max(0, Math.floor(rawIdx)));
  const option = SHICHEN_PICKER_OPTIONS[idx]!;
  const startTime = `${pad2(option.startHour)}:00`;
  const crossesMidnight = idx === 12;
  const endDate = crossesMidnight ? shiftYmdDays(dateStr, 1) : dateStr;
  const endTime = crossesMidnight ? '00:00' : `${pad2(option.endHour)}:00`;
  const midpointTime = idx === 0 ? '00:30' : idx === 12 ? '23:30' : `${pad2(idx * 2)}:00`;
  return {
    shichenIndex: idx,
    label: option.label,
    date: dateStr,
    startTime,
    endDate,
    endTime,
    midpointTime,
  };
}
