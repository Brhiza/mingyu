import tables from './data/daily-hexagram-guidance.json';
export interface DailyHexagramGuidance {
  /** 2-4 字白话心法主题 */
  theme: string;
  /** 今日心态怎么摆（白话短句） */
  mindset: string;
  /** 今日行动与人际分寸怎么拿捏（白话短句） */
  stance: string;
}

export const DAILY_HEXAGRAM_GUIDANCE: Record<string, DailyHexagramGuidance> = tables.DAILY_HEXAGRAM_GUIDANCE;

export function resolveDailyHexagramGuidance(
  rawName?: string,
): { name: string; guidance: DailyHexagramGuidance } | null {
  const clean = rawName?.trim();
  if (!clean) return null;
  if (Object.hasOwn(DAILY_HEXAGRAM_GUIDANCE, clean)) {
    return { name: clean, guidance: DAILY_HEXAGRAM_GUIDANCE[clean]! };
  }
  const matched = Object.keys(DAILY_HEXAGRAM_GUIDANCE).find((k) => clean.includes(k));
  if (!matched) return null;
  return { name: matched, guidance: DAILY_HEXAGRAM_GUIDANCE[matched]! };
}
