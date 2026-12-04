import data from './data/ziwei.json';
import { createClassicMatcher, findNamedClassic, splitSourceBook, uniqueClassics } from './selectors';
import type { ClassicExcerpt } from './types';

export type ZiweiStarClassic = (typeof data.ziweiStarClassics)[keyof typeof data.ziweiStarClassics] & {
  type: '北斗' | '南斗' | '中天'; polarity: '阳' | '阴'; textType: 'verbatim' | 'paraphrase';
};
export type ZiweiFuClassic = (typeof data.ziweiFuClassics)[number];
const stars = data.ziweiStarClassics as Record<string, ZiweiStarClassic>;
const namedStars = Object.entries(stars);
const fuMeta: Record<string, {
  edition: string; school: string; provenanceNote: string; counterCondition: string;
  variantNote?: string; verificationNote?: string;
}> = data.ziweiFuMeta;
export const ZIWEI_STAR_CLASSICS = structuredClone(stars);
export const ZIWEI_FU_CLASSICS = structuredClone(data.ziweiFuClassics);
const classic = createClassicMatcher('ziwei');
export const ZIWEI_QUANSHU_WIKISOURCE_URL =
  'https://zh.wikisource.org/zh-hans/%E7%B4%AB%E5%BE%AE%E6%96%97%E6%95%B0%E5%85%A8%E4%B9%A6/%E5%8D%B7%E4%B8%80';

export function getZiweiStarClassic(star: string): ZiweiStarClassic | undefined {
  return structuredClone(findNamedClassic(star, namedStars));
}
export function getZiweiFuClassic(key: string): ZiweiFuClassic | undefined {
  return structuredClone(data.ziweiFuClassics.find((entry) => entry.key === key));
}
export function getAllZiweiFuClassics(): ZiweiFuClassic[] {
  return structuredClone(data.ziweiFuClassics);
}

export interface ZiweiClassicsContext {
  hasZiFuSamePalace?: boolean; hasHuoTanSamePalace?: boolean; hasYangTuoJiaJi?: boolean;
  hasChangQuOrFuBiFocus?: boolean; isUnknownTime?: boolean; schools?: readonly string[]; topicLabel?: string;
}
const patterns = data.fuMatches as Record<string, {
  flag: 'hasZiFuSamePalace' | 'hasHuoTanSamePalace' | 'hasYangTuoJiaJi' | 'hasChangQuOrFuBiFocus';
  exact: string; fallback: Array<{ stars: string[]; condition: string }>;
}>;

export function selectZiweiClassics(
  majorStarNames: readonly string[], limit?: number, context?: ZiweiClassicsContext,
): ClassicExcerpt[] {
  if (limit !== undefined && limit <= 0) return [];
  const entries = uniqueClassics(majorStarNames, getZiweiStarClassic, (entry) => entry.star);
  const names = new Set(entries.map((entry) => entry.star));
  const currentSchool = context?.schools?.length ? `（当前口径：${context.schools.join('、')}）` : '';
  const results = entries.map((entry) => classic(entry.textType === 'verbatim' ? 'verifiedStar' : 'star', {
    ...splitSourceBook(entry.sourceBook, false), entry, topic: context?.topicLabel || '命身',
    school: currentSchool ? '紫微斗数' + currentSchool : '紫微三合/全书派',
    counterCondition: context?.isUnknownTime ? data.starCounters.unknown : data.starCounters.exact,
  }));
  for (const entry of data.ziweiFuClassics) {
    const rule = patterns[entry.key];
    if (!rule) continue;
    const fact = context?.[rule.flag];
    const condition = fact === undefined ? rule.fallback.find(({ stars }) => stars.every((name) => names.has(name)))?.condition
      : fact ? rule.exact : undefined;
    if (!condition) continue;
    const meta = fuMeta[entry.key];
    results.push(classic('fu', {
      ...splitSourceBook(entry.sourceBook, false), entry, condition, meta,
      school: currentSchool ? (meta?.school ?? '紫微斗数') + currentSchool : meta?.school,
      counterCondition: context?.isUnknownTime ? `当前时辰未定，格局仅就对应候选盘参考；${meta?.counterCondition ?? ''}` : meta?.counterCondition,
    }, meta?.provenanceNote ? { provenance: { status: 'editorial', edition: meta.edition, note: meta.provenanceNote } } : {}));
  }
  return limit === undefined ? results : results.slice(0, limit);
}
