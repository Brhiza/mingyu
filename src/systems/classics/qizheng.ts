import data from './data/qizheng.json';
import { qizhengAliases } from './data/matching.json';
import { createClassicMatcher, findNamedClassic, lookupClassic, splitSourceBook, uniqueClassics } from './selectors';
import type { ClassicExcerpt } from './types';

export type QizhengStarClassic = {
  star: string; category: '七政' | '四余'; wuxing: string; sourceBook: string; verse: string;
  nature: string; interpretation: string; textType: 'verbatim' | 'paraphrase'; edition: string;
  sourceUrl?: string; counterCondition: string; variantNote?: string;
};
const starsByName = data as Record<string, QizhengStarClassic>;
const named = Object.entries(starsByName);
const aliases: Record<string, string> = qizhengAliases;
export const QIZHENG_STAR_CLASSICS = structuredClone(starsByName);
const classic = createClassicMatcher('qizheng');

export function getQizhengStarClassic(star: string): QizhengStarClassic | undefined {
  if (!star) return undefined;
  const name = star.trim();
  const mapped = aliases[name] ?? aliases[name.replace(/[（(].*$/, '').trim()];
  return lookupClassic(starsByName, mapped) ?? structuredClone(findNamedClassic(name, named));
}

export interface QizhengClassicsContext { schools?: readonly string[]; scopeNote?: string }

export function selectQizhengClassics(stars: readonly string[], context?: QizhengClassicsContext): ClassicExcerpt[] {
  const schoolText = context?.schools?.length
    ? `七政四余（当前口径：${context.schools.join('、')}）` : '七政四余（《果老星宗》《星学大成》体系）';
  return uniqueClassics(stars, getQizhengStarClassic, (entry) => entry.star).map((entry) =>
    classic(entry.textType === 'verbatim' && entry.sourceUrl ? 'verifiedStar' : 'star', {
      ...splitSourceBook(entry.sourceBook), entry, schoolText, scope: context?.scopeNote || '七政四余',
    }));
}
