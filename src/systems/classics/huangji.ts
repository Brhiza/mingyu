import data from './data/huangji.json';
import { createClassicMatcher, lookupClassic, splitSourceBook, uniqueClassics } from './selectors';
import type { ClassicExcerpt, ClassicTextType } from './types';

export type HuangjiCycleClassic = {
  cycleType: string; name: string; sourceBook: string; verse: string;
  principle: string; modernAdvice: string; textType: ClassicTextType; edition: string;
  sourceUrl?: string; variantNote?: string; counterCondition: string;
};
const primary = data.huangjiCycleClassics as Record<string, HuangjiCycleClassic>;
const supplemental = data.supplementalHuangjiClassics as Record<string, HuangjiCycleClassic>;
export const HUANGJI_CYCLE_CLASSICS = structuredClone(primary);
export const HUANGJI_SUOYIN_EDITION = data.huangjiCycleClassics.元.edition;
export const HUANGJI_SUOYIN_URL = 'https://www.shidianguji.com/zh/book/SK1574/chapter/1l9mfbfej5tm0';
export const HUANGJI_WAIPAN_VOL14_URL = data.supplementalHuangjiClassics.观物外篇.sourceUrl;
export const HUANGJI_WAIPAN_VOL14_EDITION = data.supplementalHuangjiClassics.观物外篇.edition;
const classic = createClassicMatcher('huangji');

export function getHuangjiCycleClassic(cycle: string): HuangjiCycleClassic | undefined {
  return typeof cycle === 'string' ? lookupClassic(primary, cycle) ?? lookupClassic(supplemental, cycle) : undefined;
}

export function selectHuangjiClassics(cycles?: readonly string[]): ClassicExcerpt[] {
  return uniqueClassics(cycles?.length ? cycles : Object.keys(primary), (name) => getHuangjiCycleClassic(name.trim()), (entry) => entry.cycleType)
    .map((entry) => classic('cycle', {
      ...splitSourceBook(entry.sourceBook), entry, url: entry.sourceUrl ?? HUANGJI_SUOYIN_URL,
      provEdition: entry.sourceUrl ? entry.edition : HUANGJI_SUOYIN_EDITION.split(' https://')[0],
    }));
}
