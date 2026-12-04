import data from './data/xiaoliuren.json';
import excerpts from './data/excerpts.json';
import { createClassicMatcher, lookupClassic } from './selectors';
import type { ClassicExcerpt, ReferenceClassicEntry } from './types';

const classic = createClassicMatcher('xiaoliuren');
export const XIAOLIUREN_YUXIAJI_URL = excerpts.xiaoliuren.palace.provenance.sourceUrl;
export const XIAOLIUREN_YUXIAJI_EDITION = excerpts.xiaoliuren.palace.edition;
export const XIAOLIUREN_REFERENCE_CLASSICS = data.xiaoliurenReferenceClassics as readonly ReferenceClassicEntry[];
const palaces: Record<string, { variantNote?: string }> = data.xiaoliurenClassics;

export function selectXiaoliurenClassics(palaceName: string): ClassicExcerpt[] {
  if (typeof palaceName !== 'string') return [];
  const entry = lookupClassic(palaces, palaceName.trim());
  return entry ? [classic('palace', { entry }, entry.variantNote ? { variantNote: entry.variantNote } : {})] : [];
}
