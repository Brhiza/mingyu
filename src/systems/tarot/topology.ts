import type { TarotSpreadId } from '../tarot-spreads-meta';
import { decisionArms, decisionCore } from '../shared/decision-spread';

type Edge = readonly [number, number];

function graph(count: number, edges: readonly Edge[], reading = '', progressing: readonly Edge[] = edges) {
  const neighbors = Array.from({ length: count }, () => [] as number[]);
  for (const [start, end] of edges) {
    neighbors[start]!.push(end);
    neighbors[end]!.push(start);
  }
  return { neighbors, edges, reading, progressing };
}

/**
 * 按本项目牌位定义取关联边。元素尊贵取双向邻位，顺连只看可递进的边。
 * 凯尔特十字参照 Waite, Pictorial Key §3.7 的十字和右杖布局。
 * 以下边是本工具为解读提供的规则，原书未规定元素权重或每一条连线。
 */
export const TAROT_SPREAD_TOPOLOGY: Partial<Record<TarotSpreadId, ReturnType<typeof graph>>> = {
  celtic: graph(10, [[4, 0], [0, 5], [3, 0], [0, 2], [1, 0], [6, 7], [7, 8], [8, 9]],
    '凯尔特十字按横轴、纵轴、交叠牌及右侧四张分读，右杖由下往上读，结果综合全阵。', [[4, 0], [0, 5]]),
  love: graph(5, [[0, 2], [1, 2], [2, 3], [3, 4]], '双方内心各自汇入关系现状。'),
  career: graph(6, [[0, 1], [0, 2], [0, 3], [1, 4], [2, 4], [3, 4], [4, 5]],
    '并列比较优势、挑战和机会，再汇入行动与结果。'),
  universal: graph(5, [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4]], '阻力和资源分开看，再汇入行动。'),
  wealth: graph(5, [[0, 1], [0, 2], [0, 3], [1, 4], [2, 4], [3, 4]], '收入、支出与资源从现状分列，分别核对建议。'),
  year: graph(12, [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [0, 6], [0, 7], [0, 8], [0, 9], [0, 10], [0, 11]],
    '仅四季依次递进，主题位各自对照年度总牌。', [[1, 2], [2, 3], [3, 4]]),
  hexagram: graph(7, [[0, 1], [1, 2], [1, 6], [3, 6], [4, 6], [5, 6]],
    '过去、现在、未来连读，现状及内外影响分别对照核心。', [[0, 1], [1, 2]]),
  twelveHouses: graph(12, Array.from({ length: 12 }, (_, i) => [i, (i + 1) % 12] as const),
    '十二领域首尾环接，沿宫序对照，不推断先后时间。', []),
  // 各支独立顺连，末张建议不接入任一支的元素尊贵。
  decision: graph(6, decisionArms.flatMap(({ pair }) => [[decisionCore, pair[0]] as const, pair])),
  relationship: graph(6, [[0, 2], [1, 3], [2, 4], [3, 4], [4, 5]]),
  fourElements: graph(5, [[0, 1], [0, 2], [0, 3], [0, 4]]),
};

export function getSpreadNeighborIndices(spreadType: TarotSpreadId | undefined, index: number, total: number): number[] {
  const neighbors = spreadType && TAROT_SPREAD_TOPOLOGY[spreadType]?.neighbors[index];
  return (neighbors ?? [index - 1, index + 1]).filter((i) => i >= 0 && i < total);
}

export function getSpreadAdjacentEdges(spreadType: TarotSpreadId | undefined, total: number): Edge[] {
  const edges = spreadType && TAROT_SPREAD_TOPOLOGY[spreadType]?.edges;
  return edges
    ? edges.filter(([a, b]) => a < total && b < total)
    : Array.from({ length: Math.max(0, total - 1) }, (_, i) => [i, i + 1] as const);
}

export function formatTarotLinks(spreadType: TarotSpreadId, labels: string[]): string {
  const edges = getSpreadAdjacentEdges(spreadType, labels.length);
  const links = edges.map(([start, end]) => `${labels[start]} → ${labels[end]}`);
  for (const [index, label] of labels.entries()) {
    if (!edges.some(([a, b]) => index === a || index === b)) links.push(`独立位：${label}`);
  }
  const heading = TAROT_SPREAD_TOPOLOGY[spreadType]?.reading ?? '';
  return heading + links.join('；');
}

export function getSpreadProgressionEdges(spreadType: TarotSpreadId | undefined, total: number): readonly Edge[] {
  const graph = spreadType && TAROT_SPREAD_TOPOLOGY[spreadType];
  return graph ? graph.progressing.filter(([a, b]) => a < total && b < total) : getSpreadAdjacentEdges(spreadType, total);
}
