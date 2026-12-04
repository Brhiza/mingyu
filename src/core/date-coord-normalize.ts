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
  value: { timeZoneId?: string; timezone?: number },
  fallback = 8,
): { timeZoneId: string } | { timezone: number } {
  const timeZoneId = value.timeZoneId?.trim();
  if (timeZoneId) return { timeZoneId };
  const offset = value.timezone;
  return { timezone: typeof offset === 'number' && offset >= -12 && offset <= 14 ? offset : fallback };
}

export function normalizeCivilClock(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return undefined;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const parsed = new Date(`${date}T${time}:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.getUTCDate() !== day || hour > 23) return undefined;
  return { year, month, day, hour, minute, second: 0 };
}
