import { inputError } from '../core/domain-error-base';
import { createUtcTimestamp, getUtcDateParts } from './shared/fixed-offset-time';

// Month lengths from tyme4ts LunarYear.getMonths() for the supported profile and backup years.
// Bits 0–11 mark 30-day regular months, bit 12 marks a 30-day leap month,
// and bits 13–16 store the leap month number (zero if absent).
const lunarMonthLengths = [
  0x10bd2, 0x00752, 0x00ea5, 0x0ab2a, 0x0064b, 0x00a9b, 0x09aa6, 0x0056a, 0x00b59, 0x04baa, // 1900–1909
  0x00752, 0x0cda5, 0x00b25, 0x00a4b, 0x0ba4b, 0x002ad, 0x0056b, 0x045b5, 0x00da9, 0x0fe92, // 1910–1919
  0x00e92, 0x00d25, 0x0ad2d, 0x00a56, 0x002b6, 0x09ad5, 0x006d4, 0x00ea9, 0x04f4a, 0x00e92, // 1920–1929
  0x0c6a6, 0x0052b, 0x00a57, 0x0b956, 0x00b5a, 0x006d4, 0x07761, 0x00749, 0x0fb13, 0x00a93, // 1930–1939
  0x0052b, 0x0d51b, 0x00aad, 0x0056a, 0x09da5, 0x00ba4, 0x00b49, 0x04d4b, 0x00a95, 0x0eaad, // 1940–1949
  0x00536, 0x00aad, 0x0baca, 0x005b2, 0x00da5, 0x07ea2, 0x00d4a, 0x10595, 0x00a97, 0x00556, // 1950–1959
  0x0c575, 0x00ad5, 0x006d2, 0x08755, 0x00ea5, 0x0064a, 0x0664f, 0x00a9b, 0x0eada, 0x0056a, // 1960–1969
  0x00b69, 0x0abb2, 0x00b52, 0x00b25, 0x08b2b, 0x00a4b, 0x10aab, 0x002ad, 0x0056d, 0x0d5a9, // 1970–1979
  0x00da9, 0x00d92, 0x08e95, 0x00d25, 0x14e4d, 0x00a56, 0x002b6, 0x0c2f5, 0x006d5, 0x00ea9, // 1980–1989
  0x0af52, 0x00e92, 0x00d26, 0x0652e, 0x00a57, 0x10ad6, 0x0035a, 0x006d5, 0x0ab69, 0x00749, // 1990–1999
  0x00693, 0x08a9b, 0x0052b, 0x00a5b, 0x04aae, 0x0056a, 0x0edd5, 0x00ba4, 0x00b49, 0x0ad53, // 2000–2009
  0x00a95, 0x0052d, 0x0855d, 0x00ab5, 0x12baa, 0x005d2, 0x00da5, 0x0de8a, 0x00d4a, 0x00c95, // 2010–2019
  0x08a9e, 0x00556, 0x00ab5, 0x04ada, 0x006d2, 0x0c765, 0x00725, 0x0064b, 0x0a657, 0x00cab, // 2020–2029
  0x0055a, 0x0656e, 0x00b69, 0x16f52, 0x00b52, 0x00b25, 0x0dd0b, 0x00a4b, 0x004ab, 0x0a2bb, // 2030–2039
  0x005ad, 0x00b6a, 0x04daa, 0x00d92, 0x0eea5, 0x00d25, 0x00a55, 0x0ba4d, 0x004b6, 0x005b5, // 2040–2049
  0x076d2, 0x00ec9, 0x10f92, 0x00e92, 0x00d26, 0x0d516, 0x00a57, 0x004d6, 0x09365, 0x00755, // 2050–2059
  0x00749, 0x0674b, 0x00693, 0x0eaab, 0x0052b, 0x00a5b, 0x0aaba, 0x0056a, 0x00b65, 0x08baa, // 2060–2069
  0x00b4a, 0x10d95, 0x00a95, 0x0052d, 0x0c56d, 0x00ab5, 0x005aa, 0x085d5, 0x00da5, 0x00d4a, // 2070–2079
  0x06e4d, 0x00c96, 0x0ecce, 0x00556, 0x00ab5, 0x0bad2, 0x006d2, 0x00ea5, 0x0872a, 0x0068b, // 2080–2089
  0x10697, 0x004ab, 0x0055b, 0x0d556, 0x00b6a, 0x00752, 0x08b95, 0x00b45, 0x00a8b, 0x04a4f, // 2090–2099
  0x004ab, 0x0e4db, 0x005ad, 0x00baa, 0x0adb2, 0x00d92, 0x00d25, 0x08d2b, 0x00a55, 0x12aad, // 2100–2109
  0x004b6, 0x006b5, 0x0c6ea, 0x00ec9, 0x00e92, 0x08e96, 0x00d2a, 0x00a56, 0x06a5e, 0x00556, // 2110–2119
  0x0f555, 0x00b55, 0x0074a, 0x0a753, 0x00695, 0x0052b, 0x09527, 0x00a9b, 0x16d5a, 0x0056a, // 2120–2129
  0x00b65, 0x0db8a, 0x00b4a, 0x00b15, 0x0ba8b, 0x0054d, 0x00aad, 0x04ab6, 0x005aa, 0x0f5a5, // 2130–2139
  0x00da5, 0x00d4a, 0x0ae95, 0x00d16, 0x0094e, 0x0855d, 0x00ad6, 0x16db4, 0x006d2, 0x00ea5, // 2140–2149
  0x0c74a, 0x0068b, 0x00d17, 0x0a4b6, 0x0095b, 0x00ada, 0x06b6c, 0x00754, 0x0ebc5, 0x00b45, // 2150–2159
  0x00a8b, 0x0caab, 0x004ad, 0x0096b, 0x095aa, 0x00daa, 0x14f54, 0x00da2, 0x00d45, 0x0cd55, // 2160–2169
  0x00a95, 0x0052d, 0x0b54d, 0x00ab5, 0x00daa, 0x06ed4, 0x00ea2, 0x0eec6, 0x00d4a, 0x00a96, // 2170–2179
  0x0cab6, 0x0055a, 0x00ad5, 0x08b6a, 0x00752, 0x00ea5, 0x046a6, 0x0054b, 0x0c557, 0x00aab, // 2180–2189
  0x0055a, 0x0a575, 0x00b65, 0x00752, 0x06d55, 0x00b25, 0x0ed4b, 0x0094d, 0x00aad, 0x0daaa, // 2190–2199
];

export function lunarBirthMonthLength(year: number, month: number, leap: boolean): number {
  const packed = lunarMonthLengths[year - 1900];
  if (packed === undefined || !Number.isInteger(month) || month < 1 || month > 12 || (leap && (packed >> 13) !== month)) return 0;
  return 29 + ((packed >> (leap ? 12 : month - 1)) & 1);
}

// Reuse cumulative offsets across profile validation, age boundaries and calendar queries.
const startDays = new Int32Array(lunarMonthLengths.length + 1);
let indexedYears = 0;

function daysBeforeYear(year: number) {
  while (indexedYears < year - 1900 && indexedYears < lunarMonthLengths.length) {
    let days = startDays[indexedYears];
    for (let m = 1; m <= 12; m++) {
      days += lunarBirthMonthLength(1900 + indexedYears, m, false) + lunarBirthMonthLength(1900 + indexedYears, m, true);
    }
    startDays[++indexedYears] = days;
  }
  return startDays[year - 1900];
}

/** Convert a validated profile date using the same month lengths as the calculation calendar. */
export function lunarBirthCivilDate(year: number, month: number, day: number, leap: boolean) {
  let days = daysBeforeYear(year) + day - 1;
  for (let m = 1; m < month; m++) {
    days += lunarBirthMonthLength(year, m, false) + lunarBirthMonthLength(year, m, true);
  }
  if (leap) days += lunarBirthMonthLength(year, month, false);
  // 正月初一 in 1900 corresponds to Gregorian 1900-01-31.
  return getUtcDateParts(new Date(createUtcTimestamp(1900, 0, 31 + days)));
}

export function lunarBirthDateWarning(year: number, month: number, day: number, leap?: boolean) {
  // The Hong Kong Observatory and tyme4ts differ by a day near the 2057 new moon.
  if (year === 2057 && !leap && ((month === 8 && day === 30) || (month === 9 && Number.isInteger(day) && day >= 1 && day <= 30))) {
    return '2057 年农历八月三十或九月的日期在不同历表中相差一天；请核对出生记录并使用公历日期。';
  }
  return undefined;
}

export function assertUnambiguousLunarBirthDate(year: number, month: number, day: number, leap?: boolean): void {
  const warning = lunarBirthDateWarning(year, month, day, leap);
  if (warning) throw inputError(warning);
}

export function lunarYearForCivilDate(year: number, month: number, day: number): number {
  if (!Number.isInteger(year) || year < 1900 || year > 2199) {
    throw inputError('农历换算年份须在 1900 至 2199 年之间。');
  }
  const cny = lunarBirthCivilDate(year, 1, 1, false);
  return month < cny.month || (month === cny.month && day < cny.day) ? year - 1 : year;
}

export function lunarBirthToCivilDate(year: number, month: number, day: number, leapMonth?: boolean) {
  if (!Number.isInteger(year) || year < 1900 || year > 2199) {
    throw inputError('农历出生年份须在 1900 至 2199 年之间。');
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw inputError('农历月份须在 1 至 12 之间。');
  }
  const leap = Boolean(leapMonth);
  assertUnambiguousLunarBirthDate(year, month, day, leap);
  const length = lunarBirthMonthLength(year, month, leap);
  if (!length) {
    throw inputError(leap ? `${year}年农历无闰${month}月。` : `农历日期无效：${year}-${month}-${day}`);
  }
  if (!Number.isInteger(day) || day < 1 || day > length) {
    throw inputError(`农历日期超出该月天数（1–${length}日）。`);
  }
  return lunarBirthCivilDate(year, month, day, leap);
}
