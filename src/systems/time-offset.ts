import { assertFixedTimezoneHours } from './shared/civil-time';

export function timezoneOffsetMinutes(hours: number, message = '当前排盘仅支持整分钟 UTC 偏移。'): number {
  assertFixedTimezoneHours(hours);
  const minutes = hours * 60;
  const rounded = Math.round(minutes);
  if (Math.abs(minutes - rounded) >= 1e-6) throw new Error(message);
  return rounded === 0 ? 0 : rounded;
}
