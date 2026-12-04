import tables from './palaces-data.json';
import { trigrams } from '../compass';

const palaceTable: Record<string, string[]> = tables.palaceTable;
const directions = tables.directions;
const luck = tables.luck;

export function bazhaiPalaces(gua: string) {
  if (!Object.hasOwn(palaceTable, gua)) throw new Error('基准卦须为八卦之一。');
  const row = palaceTable[gua];
  return trigrams.map((directionGua, index) => ({ gua: directionGua, direction: directions[index], degree: index * 45, label: row[index], luck: luck.includes(row[index]) ? '吉' as const : '凶' as const }));
}
