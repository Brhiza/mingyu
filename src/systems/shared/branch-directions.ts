import { mountainTrigram, TRIGRAM_DIRECTION } from '../compass';
import { EARTHLY_BRANCHES } from './ganzhi-constants';
import { HOUTIAN_TRIGRAM_NUMBERS } from '../trigrams';

/** 后天八方按正北起顺行。宽方位合看同宫两支，细方位另保留偏向。 */
export { TRIGRAM_DIRECTION };
const entries = EARTHLY_BRANCHES.map(branch => [branch, mountainTrigram(branch)] as const);
export const BRANCH_PALACE: Readonly<Record<string, number>> = Object.fromEntries(
  entries.map(([branch, trigram]) => [branch, HOUTIAN_TRIGRAM_NUMBERS[trigram]]),
);
export const BRANCH_DIRECTION: Readonly<Record<string, string>> = Object.fromEntries(
  entries.map(([branch, trigram]) => [branch, TRIGRAM_DIRECTION[trigram]]),
);
export const PRECISE_BRANCH_DIRECTION: Readonly<Record<string, string>> = Object.fromEntries(
  EARTHLY_BRANCHES.map((branch, i) => {
    const direction = BRANCH_DIRECTION[branch];
    // 每逢子卯午酉为正向，中间两支各偏近侧正向。
    const near = EARTHLY_BRANCHES[(Math.round(i / 3) * 3) % 12];
    return [branch, branch === near ? direction : `${direction}偏${BRANCH_DIRECTION[near].slice(-1)}`];
  }),
);
