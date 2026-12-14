type Position = { row?: number; column?: number };

export const isPersonCard = (card: { name?: string }) => card.name === '男士' || card.name === '女士';

/** 九宫与大桌按实际格位取八邻，宿命行已在落牌时居中；不适用于线阵和选择阵。 */
export function neighboringCells(a: Position, b: Position) {
  if (a.row === undefined || b.row === undefined || a.column === undefined || b.column === undefined) return;
  const rowDistance = Math.abs(a.row - b.row);
  const columnDistance = Math.abs(a.column - b.column);
  if (Math.max(rowDistance, columnDistance) !== 1) return;
  return {
    rowDistance, columnDistance,
    relation: rowDistance === 0 ? '横向相邻' : columnDistance === 0 ? '纵向相邻' : '对角相邻',
  } as const;
}
