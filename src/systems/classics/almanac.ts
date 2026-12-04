import data from './data/almanac.json';
import excerpts from './data/excerpts.json';
import { createClassicMatcher, lookupClassic, uniqueClassics } from './selectors';
import type { ClassicExcerpt } from './types';

export type AlmanacOfficerClassic = (typeof data)[keyof typeof data] & {
  auspice: '传统偏宜' | '传统中平' | '传统偏慎';
};
const officersByName = data as Record<string, AlmanacOfficerClassic>;
export const XIEJI_VOL4_WIKISOURCE_URL = excerpts.almanac.officerPrinciple.provenance.sourceUrl;
export const ALMANAC_OFFICER_CLASSICS = structuredClone(officersByName);
const classic = createClassicMatcher('almanac');

export function getAlmanacOfficerClassic(officer: string): AlmanacOfficerClassic | undefined {
  return officer ? lookupClassic(officersByName, officer.replace(/[日值神]/gu, '').slice(0, 1), officer) : undefined;
}

export interface AlmanacClassicsContext {
  schools?: readonly string[];
  scopeNote?: string;
  gods?: readonly string[];
}

export function selectAlmanacClassics(officers: readonly string[], context?: AlmanacClassicsContext): ClassicExcerpt[] {
  const entries = uniqueClassics(officers, getAlmanacOfficerClassic, (entry) => entry.officer);
  if (!entries.length) return [];
  const scope = context?.scopeNote;
  const schoolText = context?.schools?.length
    ? `择日建除十二神（当前口径：${context.schools.join('、')}）` : '择日通书/建除十二神';
  const names = entries.map((entry) => entry.officer).join('、');
  const gods = new Set(context?.gods);
  return [
    classic('officerPrinciple', { schoolText, condition: scope ? `${scope}涉及建除值日（${names}）` : `建除十二神值日（${names}）` }),
    ...entries.map((entry) => classic('officer', {
      schoolText, entry, scope: scope || '建除十二神',
      explanationDetail: entry.suitable.join('、'), explanationDetail2: entry.taboo.join('、'),
    })),
    ...classic.match([
      [gods.size, 'selectionPrinciple', { condition: scope ? `${scope}（择吉体用原则）` : '黄历择吉体用总纲' }],
      [gods.has('天德') || gods.has('天德合'), 'heavenlyVirtue'],
      [gods.has('十恶大败'), 'unpaidDays'],
      [gods.has('岁破'), 'annualClash'],
    ], { schoolText, scope: scope ?? '所选日期' }),
  ];
}
