const yearRanges = {
  residential: [1864, 2100],
  birth: [1900, 2100],
  'solar-term': [1900, 2199],
} as const;

export function normalizeYear(value: string | number, domain: keyof typeof yearRanges): number | undefined {
  if (typeof value === 'string' && !/^\d{4}$/.test(value.trim())) return undefined;
  const year = Number(value);
  const [min, max] = yearRanges[domain];
  return Number.isInteger(year) && year >= min && year <= max ? year : undefined;
}

export function normalizeCoordinate(value: unknown, axis: 'latitude' | 'longitude'): number | undefined {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return undefined;
  const coordinate = Number(value);
  const limit = axis === 'latitude' ? 90 : 180;
  return Number.isFinite(coordinate) && Math.abs(coordinate) <= limit ? coordinate : undefined;
}

export function normalizeTimeZone(
  value: { timeZoneId?: string; timezone?: number; disambiguationOffset?: number },
  fallback = 8,
): { timeZoneId: string; timezone?: number } | { timezone: number } {
  const timeZoneId = value.timeZoneId?.trim();
  if (timeZoneId) {
    const timezone = value.disambiguationOffset;
    return timezone === undefined ? { timeZoneId } : { timeZoneId, timezone };
  }
  const offset = value.timezone;
  return { timezone: typeof offset === 'number' && offset >= -12 && offset <= 14 ? offset : fallback };
}

export { parseStrictYmdHm as normalizeCivilClock } from './clock-parser';
