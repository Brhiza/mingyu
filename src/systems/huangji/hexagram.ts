import { inputError } from '../../core/domain-error-base';
import referenceData from './data/hexagram-data.json';
import hexagramsData from '../huangji-hexagrams.json';
import { indexBy } from '../shared/declarative';
import { flipLine, fromBottomUpLines, toBottomUpLines } from '../shared/hexagram-lines';
import { getHexagramByBinary, hexagramsByName, type HexagramData } from '../shared/hexagrams';
export { fromBottomUpLines, toBottomUpLines } from '../shared/hexagram-lines';
export { getHexagramByBinary, getRelatedHexagrams, type HexagramData } from '../shared/hexagrams';

const PURE_HEXAGRAM_NAMES: Record<string, string> = referenceData.PURE_HEXAGRAM_NAMES;

const hexagramsById = indexBy(hexagramsData, (item) => item.id);
const pureNames = new Map(Object.entries(PURE_HEXAGRAM_NAMES).map(([short, full]) => [full, short]));
const hexagramsBySuffix = new Map<string, HexagramData>();
for (const hexagram of hexagramsData) {
  for (let start = 0; start <= hexagram.name.length; start++) {
    const suffix = hexagram.name.slice(start);
    if (!hexagramsBySuffix.has(suffix)) hexagramsBySuffix.set(suffix, hexagram);
  }
}

export function getHexagramById(id: number | undefined) {
  return id === undefined ? undefined : hexagramsById.get(id);
}

export const NEXT_AFTER_CARDINAL: Record<string, string> = referenceData.NEXT_AFTER_CARDINAL;

export function getHexagramByShortName(shortName: string): HexagramData {
  const fullName = PURE_HEXAGRAM_NAMES[shortName];
  const found = fullName ? hexagramsByName.get(fullName) : hexagramsBySuffix.get(shortName);
  if (!found) throw new Error(`缺少皇极经世卦象资料：${shortName}。`);
  return found;
}

export function shortHexagramName(hexagram: HexagramData): string {
  return pureNames.get(hexagram.name) ?? hexagram.name.slice(2);
}

export function summarizeHexagram(hexagram: HexagramData) {
  return {
    id: hexagram.id,
    name: hexagram.name,
    shortName: shortHexagramName(hexagram),
    symbol: hexagram.symbol,
    upper: hexagram.upper,
    lower: hexagram.lower,
    judgment: hexagram.description,
  };
}

export function flipHexagramLine(hexagram: HexagramData, line: number): HexagramData {
  assertHexagramLine(line);
  const lines = toBottomUpLines(hexagram.binarySymbol).map(Number);
  return getHexagramByBinary(fromBottomUpLines(flipLine(lines, line)));
}

export function assertHexagramLine(line: number) {
  if (!Number.isInteger(line) || line < 1 || line > 6) throw inputError('变爻必须介于1至6。', 'line');
}
