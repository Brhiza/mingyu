import { inputError } from '../../core/domain-error-base';

const FIRST_YEAR = 1900;
const LAST_YEAR = 2100;
export const vedicEphemerisYears = { minYear: FIRST_YEAR, maxYear: LAST_YEAR } as const;

export function isVedicEphemerisYear(year: number): boolean {
  return Number.isInteger(year) && year >= FIRST_YEAR && year <= LAST_YEAR;
}

export const VEDIC_EPHEMERIS_RANGE = `${FIRST_YEAR} 至 ${LAST_YEAR} 年`;

export function normalizeVedicReferenceTime(value: string | number): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || (!isVedicEphemerisYear(date.getUTCFullYear()))) {
    throw inputError(`印度占星参考时刻须在星历覆盖范围（UTC ${VEDIC_EPHEMERIS_RANGE}）内。`, 'referenceTime');
  }
  return date.toISOString();
}
