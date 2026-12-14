export const runeCrossAreas = ['core', 'challenge', 'root', 'aid', 'trend'] as const;
export const runeCrossGrid = 'grid-cols-3 [grid-template-areas:"._trend_."_"challenge_core_aid"_"._root_."]';
export const linearFiveGrid = 'overflow-x-auto grid-cols-[repeat(5,minmax(106px,1fr))]';

export function previewGeometry(deck: string, count: number) {
  if (deck === 'runes' && count === 5) return { grid: runeCrossGrid, areas: runeCrossAreas };
  if (deck === 'lenormand' && count === 5) return { grid: linearFiveGrid };
  if ((deck === 'runes' || deck === 'lenormand') && count === 9) return { grid: 'grid-cols-3' };
  return undefined;
}
