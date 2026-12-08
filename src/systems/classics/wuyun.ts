import data from './data/wuyun.json';
import { createClassicMatcher, splitSourceBook, uniqueClassics } from './selectors';
import type { ClassicExcerpt } from './types';

export type WuyunLiuqiClassic = {
  factor: string; category: '大运' | '司天' | '在泉' | '平气'; sourceBook: string; verse: string; climateFeature: string;
};
const canonical = data as Record<string, WuyunLiuqiClassic>;
const indexed = new Map<string, WuyunLiuqiClassic>();
for (const [key, entry] of Object.entries(canonical)) {
  if (!indexed.has(key)) indexed.set(key, entry);
  if (!indexed.has(entry.factor)) indexed.set(entry.factor, entry);
}
const classic = createClassicMatcher('wuyun');

export function getWuyunLiuqiClassic(factor: string): WuyunLiuqiClassic | undefined {
  return structuredClone(indexed.get(factor));
}

export function selectWuyunClassics(factors: readonly string[]): ClassicExcerpt[] {
  return uniqueClassics(factors, getWuyunLiuqiClassic, (entry) => entry.factor).map((entry) => {
    const source = splitSourceBook(entry.sourceBook);
    if (entry.category === '平气') {
      return classic('verifiedPingQi', { ...source, entry });
    }
    const verified = entry.category === '大运' && source.chapter === '天元纪大论';
    return classic(verified ? 'verifiedFactor' : 'factor', { ...source, entry });
  });
}
