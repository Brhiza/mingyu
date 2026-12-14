import data from './data/xiaoliuren.json';
import current from '../data/xiaoliuren.json';
import excerpts from './data/excerpts.json';
import { createClassicMatcher, lookupClassic } from './selectors';
import type { ClassicExcerpt, ReferenceClassicEntry } from './types';

const classic = createClassicMatcher('xiaoliuren');
export const XIAOLIUREN_YUXIAJI_EDITION = excerpts.xiaoliuren.palace.edition;
export const XIAOLIUREN_REFERENCE_CLASSICS = data.xiaoliurenReferenceClassics as readonly ReferenceClassicEntry[];
const palaces: Record<string, { variantNote?: string; wuxing: string; numbers: number[] }> = data.xiaoliurenClassics;
const boardPalaces: Record<string, { element: string; numbers: number[] }> = current.palaceMeta;

/** 《玉匣记·杂占篇》只载农历月上起日、日上起时的通行起课。 */
export function matchesXiaoliurenClassic(chart: { rule?: unknown; method?: unknown; numbers?: unknown }) {
  return chart.rule === 'common' && chart.method === 'time' && !chart.numbers;
}

export function selectXiaoliurenClassics(palaceName: string, chart?: Parameters<typeof matchesXiaoliurenClassic>[0]): ClassicExcerpt[] {
  if (typeof palaceName !== 'string' || (chart && !matchesXiaoliurenClassic(chart))) return [];
  const entry = lookupClassic(palaces, palaceName.trim());
  const board = lookupClassic(boardPalaces, palaceName.trim());
  if (!entry || !board) return [];
  const different = entry.wuxing !== board.element || entry.numbers.join('/') !== board.numbers.join('/');
  const variantNote = [
    entry.variantNote,
    different
      ? `《玉匣记》此宫属${entry.wuxing}，谋事数${entry.numbers.join('/')}；本盘属${board.element}，成数${board.numbers.join('/')}。仅列异说，三宫生克仍取本盘五行。`
      : '',
  ].filter(Boolean).join('');
  return [classic('palace', { entry }, variantNote ? { variantNote } : {})];
}
