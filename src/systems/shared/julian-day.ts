export const DAY_MS = 86_400_000;
export const UNIX_EPOCH_JD = 2_440_587.5;
export const J2000_JD = 2_451_545;

export function timestampToJulianDay(utcTimestamp: number): number {
  return utcTimestamp / DAY_MS + UNIX_EPOCH_JD;
}

export function julianDayToTimestamp(julianDay: number): number {
  return (julianDay - UNIX_EPOCH_JD) * DAY_MS;
}

/** 只在交接、显示等按最近整毫秒判定的边界舍入，求根仍使用连续 JD。 */
export function julianDayToRoundedTimestamp(julianDay: number): number {
  return Math.round(julianDayToTimestamp(julianDay));
}

/** JDN 是该公历日正午的 JD，日首在其前半日。 */
export function jdnToUtcMidnight(jdn: number): number {
  return julianDayToTimestamp(jdn - 0.5);
}

/** 外推格里历（proleptic Gregorian）格式化为 ISO UTC 字符串，与 JS Date 历制一致。 */
export function jdToUtcIso(julianDay: number): string {
  return new Date(julianDayToRoundedTimestamp(julianDay)).toISOString();
}

export const julianDayToProlepticGregorianUtcIso = jdToUtcIso;

function pad2(n: number): string {
  return String(Math.trunc(n)).padStart(2, '0');
}

function pad3(n: number): string {
  return String(Math.trunc(n)).padStart(3, '0');
}

/** 混合历（1582-10-15 / JD 2299161 前为儒略历，之后为格里历）格式化；先取整毫秒再进位，消除午夜 <0.5ms 截顶。 */
export function julianDayToHistoricalUtcIso(jdUt: number): string {
  const jdPlusHalf = jdUt + 0.5;
  let z = Math.floor(jdPlusHalf);
  let totalMs = Math.round((jdPlusHalf - z) * DAY_MS);
  if (totalMs >= DAY_MS) {
    z += 1;
    totalMs -= DAY_MS;
  } else if (totalMs < 0) {
    z -= 1;
    totalMs += DAY_MS;
  }

  let a = z;
  if (z >= 2299161) {
    const alpha = Math.floor((z - 1867216.25) / 36524.25);
    a = z + 1 + alpha - Math.floor(alpha / 4);
  }

  const b = a + 1524;
  const c = Math.floor((b - 122.1) / 365.25);
  const d = Math.floor(365.25 * c);
  const e = Math.floor((b - d) / 30.6001);

  const day = b - d - Math.floor(30.6001 * e);
  const month = e < 14 ? e - 1 : e - 13;
  const year = month > 2 ? c - 4716 : c - 4715;

  const hour = Math.floor(totalMs / 3_600_000);
  const minute = Math.floor((totalMs % 3_600_000) / 60_000);
  const second = Math.floor((totalMs % 60_000) / 1_000);
  const ms = totalMs % 1_000;

  const yearText = year < 0 ? `-${String(-year).padStart(4, '0')}` : String(year).padStart(4, '0');
  return `${yearText}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}.${pad3(ms)}Z`;
}

/** 兼容入口：按历史混合历制（1582-10-15 起格里历，此前儒略历）输出；若需外推格里历请用 jdToUtcIso / julianDayToProlepticGregorianUtcIso。 */
export const julianDayToUtcIso = julianDayToHistoricalUtcIso;

export function julianDayToLocalIso(jdUt: number, tzOffsetMinutes: number): string {
  const roundedMinutes = Math.round(tzOffsetMinutes);
  const localJd = jdUt + roundedMinutes / 1440;
  const utcPart = julianDayToUtcIso(localJd).slice(0, -1);
  const sign = roundedMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(roundedMinutes);
  return `${utcPart}${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

export function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}
