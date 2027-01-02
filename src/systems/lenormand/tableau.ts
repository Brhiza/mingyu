import tables from '../data/lenormand-evidence.json';
import reference from '../lenormand-data.json';

export type GrandTableauLayout = '9x4' | '8x4+4';
export type GrandTableauGeometry = ReturnType<typeof analyzeGrandTableauGeometry>;

export interface GTCoord {
  idx: number;
  row: number;
  col: number;
  isFateRow: boolean;
}

export interface MirrorPairs {
  horizontalIdx: number | null;
  verticalIdx: number | null;
  diagonalIdx: number | null;
  fateRowMirrorIdx?: number | null;
}

const FATE_ROW_INDICES = tables.FATE_ROW_INDICES;
const GRAND_TABLEAU_INDICATORS = new Set(tables.GRAND_TABLEAU_INDICATORS);
const KNIGHT_OFFSETS = tables.KNIGHT_OFFSETS;

export function indexToCoord(idx: number, layout: GrandTableauLayout = '9x4'): GTCoord {
  if (!Number.isInteger(idx) || idx < 0 || idx > 35) throw new RangeError(`大桌牌位索引无效：${idx}`);
  if (layout === '8x4+4' && idx >= 32) return { idx, row: 4, col: idx - 30, isFateRow: true };
  const cols = layout === '8x4+4' ? 8 : 9;
  return { idx, row: Math.floor(idx / cols), col: idx % cols, isFateRow: false };
}

export function coordToIndex(row: number, col: number, layout: GrandTableauLayout = '9x4'): number | null {
  if (!Number.isInteger(row) || !Number.isInteger(col)) return null;
  if (layout === '8x4+4' && row === 4 && col >= 2 && col <= 5) return col + 30;
  const cols = layout === '8x4+4' ? 8 : 9;
  return row >= 0 && row < 4 && col >= 0 && col < cols ? row * cols + col : null;
}

export function getMirrorPositions(idx: number, layout: GrandTableauLayout = '9x4'): MirrorPairs {
  const { row, col, isFateRow } = indexToCoord(idx, layout);
  if (isFateRow) {
    return { horizontalIdx: null, verticalIdx: null, diagonalIdx: null, fateRowMirrorIdx: coordToIndex(row, 7 - col, layout) };
  }
  const oppositeCol = (layout === '8x4+4' ? 7 : 8) - col;
  return {
    horizontalIdx: col === oppositeCol ? null : coordToIndex(row, oppositeCol, layout),
    verticalIdx: coordToIndex(3 - row, col, layout),
    diagonalIdx: coordToIndex(3 - row, oppositeCol, layout),
  };
}

export interface HouseChainStep {
  houseId: number;
  houseName: string;
  cardId: number;
  cardName: string;
}

export interface HouseChain {
  startHouseId: number;
  startHouseName: string;
  occupiedHouseId: number;
  occupiedHouseName: string;
  isHome: boolean;
  cycleLength: number;
  cycle: HouseChainStep[];
}

export function analyzeGrandTableauGeometry(
  cards: readonly { id: number }[],
  layout: GrandTableauLayout = '9x4',
  focusIds: readonly number[] = [],
) {
  if (cards.length !== 36) throw new RangeError('大桌几何分析需要三十六张牌。');
  if (new Set(cards.map(c => c.id)).size !== 36 || cards.some(c => !Number.isInteger(c.id) || c.id < 1 || c.id > 36)) {
    throw new RangeError('大桌几何分析须使用不重复的 1 至 36 号牌。');
  }
  const activeIndicators = new Set([...GRAND_TABLEAU_INDICATORS, ...focusIds]);
  const right = layout === '8x4+4' ? 7 : 8;
  const cornerIndices = [0, right, 3 * (right + 1), 4 * (right + 1) - 1];
  const centerIndices = layout === '8x4+4' ? [11, 12, 19, 20] : [13, 22];
  const fateRowIndices = layout === '8x4+4' ? [...FATE_ROW_INDICES] : [];
  const cardById = new Map(reference.cards.map((c) => [c.id, c]));
  const posByCardId = new Map(cards.map((c, idx) => [c.id, idx]));
  const houseChains: HouseChain[] = [];
  for (const startId of activeIndicators) {
    const startHouse = cardById.get(startId);
    const occupiedIdx = posByCardId.get(startId);
    if (!startHouse || occupiedIdx === undefined) continue;
    const occupiedHouseId = occupiedIdx + 1;
    const occupiedHouseName = cardById.get(occupiedHouseId)?.name ?? `第${occupiedHouseId}宫`;
    const cycle: HouseChainStep[] = [];
    const visited = new Set<number>();
    let currentHouseId = startId;
    while (!visited.has(currentHouseId) && cycle.length < 36) {
      visited.add(currentHouseId);
      const resident = cards[currentHouseId - 1];
      const residentMeta = resident ? cardById.get(resident.id) : undefined;
      const houseMeta = cardById.get(currentHouseId);
      if (!resident || !residentMeta || !houseMeta) break;
      cycle.push({
        houseId: currentHouseId,
        houseName: houseMeta.name,
        cardId: resident.id,
        cardName: residentMeta.name,
      });
      currentHouseId = resident.id;
    }
    houseChains.push({
      startHouseId: startId,
      startHouseName: startHouse.name,
      occupiedHouseId,
      occupiedHouseName,
      isHome: cycle.length === 1 && cycle[0]?.cardId === startId,
      cycleLength: cycle.length,
      cycle,
    });
  }
  const targetCoords = cards.flatMap(({ id }, idx) => (activeIndicators.has(id) ? [{ id, ...indexToCoord(idx, layout) }] : []));
  const indicators = cards.flatMap(({ id }, idx) => {
    if (!activeIndicators.has(id)) return [];
    const { row, col, isFateRow } = indexToCoord(idx, layout);
    const ray = (dr: number, dc: number) => {
      const indices: number[] = [];
      for (let r = row + dr, c = col + dc; ; r += dr, c += dc) {
        const index = coordToIndex(r, c, layout);
        if (index === null) return indices;
        indices.push(index);
      }
    };
    const knightIndices = KNIGHT_OFFSETS.flatMap(([dr, dc]) => {
      const index = coordToIndex(row + dr, col + dc, layout);
      return index === null ? [] : [index];
    });
    const distances = targetCoords
      .filter((other) => other.idx !== idx)
      .map((other) => {
        const rowDiff = other.row - row;
        const colDiff = other.col - col;
        const chebyshevDist = Math.max(Math.abs(rowDiff), Math.abs(colDiff));
        const manhattanDist = Math.abs(rowDiff) + Math.abs(colDiff);
        const zone = chebyshevDist <= 1 ? '近身' : chebyshevDist <= 3 ? '中距' : '远距';
        const horiz = isFateRow || other.isFateRow
          ? (colDiff < 0 ? '宿命左' : colDiff > 0 ? '宿命右' : '同列')
          : (colDiff < 0 ? '左过去' : colDiff > 0 ? '右未来' : '同列');
        const vert = rowDiff < 0 ? '上显意' : rowDiff > 0 ? '下根基' : '同行';
        return { id: other.id, idx: other.idx, rowDiff, colDiff, chebyshevDist, manhattanDist, zone, side: `${horiz}·${vert}` };
      })
      .sort((a, b) => a.chebyshevDist - b.chebyshevDist || a.manhattanDist - b.manhattanDist);
    return [{
      id, idx, knightIndices, distances,
      cross: {
        past: isFateRow ? [] : ray(0, -1).reverse(),
        future: isFateRow ? fateRowIndices.filter((index) => index !== idx) : ray(0, 1),
        above: ray(-1, 0),
        below: ray(1, 0),
      },
      diagonals: {
        upperLeft: ray(-1, -1), upperRight: ray(-1, 1),
        lowerLeft: ray(1, -1), lowerRight: ray(1, 1),
      },
      mirrors: getMirrorPositions(idx, layout),
    }];
  });
  return { layout, cornerIndices, centerIndices, fateRowIndices, houseChains, indicators };
}
