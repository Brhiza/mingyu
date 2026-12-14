import hexagrams from '../huangji-hexagrams.json';
import { indexBy } from './declarative';
import { fromBottomUpLines, mutualLines, toBottomUpLines } from './hexagram-lines';

export type HexagramData = (typeof hexagrams)[number];
export const hexagramsByName = indexBy(hexagrams, (item) => item.name);
export const hexagramsByBinary = indexBy(hexagrams, (item) => item.binarySymbol);

export function getHexagramByBinary(binarySymbol: string): HexagramData {
  const found = hexagramsByBinary.get(binarySymbol);
  if (!found) throw new Error(`缺少皇极经世卦画资料：${binarySymbol}。`);
  return found;
}

/** 错卦逐爻阴阳互换，综卦翻转六爻整体次序。 */
export function contrastHexagrams(lines: readonly number[]) {
  return {
    opposite: getHexagramByBinary(fromBottomUpLines(lines.map(line => 1 - line))),
    reversed: getHexagramByBinary(fromBottomUpLines([...lines].reverse())),
  };
}

export function getRelatedHexagrams(hexagram: HexagramData) {
  const lines = toBottomUpLines(hexagram.binarySymbol).map(Number);
  return {
    mutual: getHexagramByBinary(fromBottomUpLines(mutualLines(lines))),
    ...contrastHexagrams(lines),
  };
}
