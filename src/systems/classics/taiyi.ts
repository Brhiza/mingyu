import data from './data/taiyi.json';
import { createClassicMatcher, findNamedClassic, splitSourceBook, uniqueClassics } from './selectors';
import type { ClassicExcerpt } from './types';

export type TaiyiGeneralClassic = {
  general: string; role: string; wuxing?: string; sourceBook: string; verse: string;
  nature: string; actionAdvice: string;
};
const canonical: Record<string, TaiyiGeneralClassic> = data;
const named = Object.entries(canonical);
export const TAIYI_GENERAL_CLASSICS = structuredClone(canonical);
const classic = createClassicMatcher('taiyi');

export function getTaiyiGeneralClassic(general: string): TaiyiGeneralClassic | undefined {
  return structuredClone(findNamedClassic(general, named));
}

export function selectTaiyiClassics(generals: readonly string[]): ClassicExcerpt[] {
  return uniqueClassics(generals, getTaiyiGeneralClassic, (entry) => entry.general).map((entry) => {
    const source = splitSourceBook(entry.sourceBook);
    const verified = source.book === '太乙金镜式经' && source.chapter === '卷二·推五将所主法';
    return classic(verified ? 'verifiedGeneral' : 'general', { ...source, entry });
  });
}
