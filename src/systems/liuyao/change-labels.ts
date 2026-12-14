type ChangeLine = {
  changeDirection?: string | null; changeRelations?: readonly string[]; isHuaMu?: boolean; isHuaJue?: boolean;
};

/** 五行原关系仍存入原盘，化墓和化绝成立时不可再把回头生列为救应。 */
export function hasReturnSupport(line: ChangeLine) {
  return !line.isHuaJue && !line.isHuaMu && !!line.changeRelations?.includes('回头生');
}

export function liuyaoChangeLabels(line: ChangeLine) {
  const labels = line.changeDirection ? [line.changeDirection] : [];
  for (const relation of line.changeRelations ?? []) {
    if (relation !== '回头生' || hasReturnSupport(line)) labels.push(relation);
  }
  if (line.isHuaMu) labels.push('化墓');
  if (line.isHuaJue) labels.push('化绝');
  return labels;
}
