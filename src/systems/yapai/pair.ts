import tables from '../data/yapai-rules.json';
import type { YapaiTile } from '../yapai-meta';

const martialPairs = new Map(tables.martialPairs as [number, string][]);
type PairKind = 'wen-pair' | 'wu-pair' | 'supreme-pair';

export function pairKind(a: YapaiTile, b: YapaiTile): PairKind | null {
  if (a.id === b.id) return null;
  if (a.category === 'wen' && b.category === 'wen' && a.topPip === b.topPip && a.bottomPip === b.bottomPip) {
    return 'wen-pair';
  }
  const firstId = Math.min(a.id, b.id);
  if (Math.abs(a.id - b.id) === 1 && martialPairs.has(firstId)) return 'wu-pair';
  const [lower, higher] = a.topPip <= b.topPip ? [a, b] : [b, a];
  if (lower.topPip === 1 && lower.bottomPip === 2 && higher.topPip === 2 && higher.bottomPip === 4) return 'supreme-pair';
  return null;
}

export function evaluateYapaiPair(tiles: [YapaiTile, YapaiTile]) {
  const [a, b] = tiles;
  const totalPips = a.totalPips + b.totalPips;
  const tenCount = Math.floor(totalPips / 10);
  const remainderPips = totalPips % 10;
  const isHeShi = remainderPips === 0;
  const parity: 'even' | 'odd' = totalPips % 2 === 0 ? 'even' : 'odd';
  const pair = pairKind(a, b);
  const [lower, higher] = a.totalPips <= b.totalPips ? [a.totalPips, b.totalPips] : [b.totalPips, a.totalPips];
  const gang: '天杠' | '地杠' | null = lower === 8 && higher === 12 ? '天杠' : lower === 2 && higher === 8 ? '地杠' : null;
  const base = { kind: 'pair' as const, pair, gang, totalPips, tenCount, remainderPips, isHeShi, parity };

  if (pair === 'supreme-pair') return { ...base, nameZh: '至尊对', meaningZh: '大头六与幺二相配，两张异形而成对，宜从彼此补足之处着眼。' };
  if (pair === 'wen-pair') return { ...base, nameZh: '文对', meaningZh: '两张文牌点纹相同，主题相应，宜审视重复出现的线索。' };
  if (pair === 'wu-pair') return { ...base, nameZh: martialPairs.get(Math.min(a.id, b.id))!, meaningZh: '两张武牌同点异纹，宜同时考察相应与互补之处。' };
  if (gang) return { ...base, nameZh: gang, meaningZh: `八点牌与${gang === '天杠' ? '天牌' : '地牌'}相配成${gang}，可结合两端点式参看。` };
  if (isHeShi) return { ...base, nameZh: '合十', meaningZh: '两牌点数相加逢整十，可参看两牌如何互补。' };
  return { ...base, nameZh: '点数合参', meaningZh: '结合两牌的文武、红黑与总点奇偶参看。' };
}

/** 扫描一组牙牌内两两成对、天/地杠及合十特征（供主正文与占事专轴共用）。 */
export function scanYapaiTileFeatures(tiles: readonly YapaiTile[], indices: readonly number[]): string[] {
  const hits: string[] = [];
  for (let i = 0; i < indices.length; i++) {
    for (let j = i + 1; j < indices.length; j++) {
      const a = tiles[indices[i]!]!;
      const b = tiles[indices[j]!]!;
      const pair = evaluateYapaiPair([a, b]);
      if (pair.pair) hits.push(pair.pair === 'wen-pair' ? `${a.nameZh}文对` : pair.nameZh);
      if (pair.gang) hits.push(pair.gang);
      if (pair.isHeShi) hits.push(`${a.nameZh}+${b.nameZh}合十`);
    }
  }
  return [...new Set(hits)];
}
