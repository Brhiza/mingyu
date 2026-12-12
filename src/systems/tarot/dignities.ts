import copy from '../data/tarot-interpretation.json';
import tables from '../data/tarot-evidence.json';
import reference from '../tarot-data.json';
import type { TarotSpreadId } from '../tarot-spreads-meta';

const majorDeck = reference.cards.filter((card) => card.type === '大阿卡纳');

export type TarotCard = {
  id: number;
  name: string;
  position: string;
  reversed: boolean;
  keywords: string[];
  element: string;
  archetype: string;
};
export type DignityCard = Pick<TarotCard, 'id' | 'name' | 'position' | 'reversed' | 'element'>;
export type ClusterCard = Pick<TarotCard, 'id' | 'name' | 'position'> & { reversed?: boolean };

export type TarotElement = 'Fire' | 'Water' | 'Air' | 'Earth';

export interface MajorArcanaElementMeta {
  id: number;
  rwsNumber: number;
  /** 黄金黎明 Book T 序号（力量=8、正义=11，韦特沿用此序）。 */
  gdNumber: number;
  /** 马赛 / 托特传统序号（正义=8、力量=11）。 */
  marseilleNumber: number;
  nameZh: string;
  nameEn: string;
  astrology: string;
  hebrewLetter: string;
  element: TarotElement;
}

export const MAJOR_ARCANA_ELEMENTS: readonly MajorArcanaElementMeta[] = tables.MAJOR_ARCANA_ELEMENTS as typeof MAJOR_ARCANA_ELEMENTS;
export const ELEMENT_LABELS = copy.ELEMENT_LABELS as Record<TarotElement, string>;
const MINOR_ELEMENT_KEYS: Readonly<Record<string, TarotElement | undefined>> = tables.MINOR_ELEMENT_KEYS as typeof MINOR_ELEMENT_KEYS;
const ELEMENT_WEIGHTS = tables.ELEMENT_WEIGHTS as Record<TarotElement, Record<TarotElement, 2 | 1 | 0 | -2>>;
const ELEMENT_RELATIONS = copy.ELEMENT_RELATIONS as Record<string, string>;

export type DignityReversalStrategy = 'preserve' | 'attenuate';
const DIGNITY_LABELS = tables.DIGNITY_LABELS;
export type DignityTier = keyof typeof DIGNITY_LABELS;

/** 为非线性牌阵定义显式邻接与演化边，避免跨互斥分支或跨建议位错算元素夹克。 */
export const TAROT_SPREAD_TOPOLOGY: Partial<Record<TarotSpreadId, {
  neighbors: ReadonlyArray<readonly number[]>;
  edges: ReadonlyArray<readonly [number, number]>;
}>> = {
  decision: {
    // 0 现状 ↔ 1 选择A ↔ 2 A结果；0 现状 ↔ 3 选择B ↔ 4 B结果；5 最佳建议为超然独立建议位
    neighbors: [[1, 3], [0, 2], [1], [0, 4], [3], []],
    edges: [[0, 1], [1, 2], [0, 3], [3, 4]],
  },
  relationship: {
    // 0 你的状态 ↔ 2 你的需求 ↔ 4 关系核心；1 对方的状态 ↔ 3 对方的需求 ↔ 4 关系核心；4 关系核心 ↔ 5 关系走向
    neighbors: [[2], [3], [0, 4], [1, 4], [2, 3, 5], [4]],
    edges: [[0, 2], [1, 3], [2, 4], [3, 4], [4, 5]],
  },
  fourElements: {
    // 0 核心与 1火/2水/3风/4土 呈星形辐射
    neighbors: [[1, 2, 3, 4], [0], [0], [0], [0]],
    edges: [[0, 1], [0, 2], [0, 3], [0, 4]],
  },
};

export function getSpreadNeighborIndices(spreadType: TarotSpreadId | undefined, index: number, total: number): number[] {
  const graph = spreadType ? TAROT_SPREAD_TOPOLOGY[spreadType] : undefined;
  if (graph && index < graph.neighbors.length) {
    return graph.neighbors[index]!.filter((i) => i >= 0 && i < total);
  }
  return [index - 1, index + 1].filter((i) => i >= 0 && i < total);
}

export function getSpreadAdjacentEdges(spreadType: TarotSpreadId | undefined, total: number): Array<readonly [number, number]> {
  const graph = spreadType ? TAROT_SPREAD_TOPOLOGY[spreadType] : undefined;
  if (graph) {
    return graph.edges.filter(([a, b]) => a < total && b < total);
  }
  return Array.from({ length: Math.max(0, total - 1) }, (_, i) => [i, i + 1] as const);
}

export function elementName(card: Pick<TarotCard, 'element'>) {
  return card.element.split('（')[0]!;
}

export function dignityElement(card: DignityCard): TarotElement {
  const major = MAJOR_ARCANA_ELEMENTS[card.id - 1];
  const element = major?.element ?? MINOR_ELEMENT_KEYS[elementName(card)];
  if (!element) throw new Error(`塔罗牌${card.name}缺少四元素归属。`);
  return element;
}

export function elementRelation(first: TarotCard, second: TarotCard) {
  if (elementName(first) === '大阿卡纳' || elementName(second) === '大阿卡纳') return '核心课题介入';
  return ELEMENT_RELATIONS[ELEMENT_WEIGHTS[dignityElement(first)][dignityElement(second)]];
}

export function analyzeElementalDignities(
  cards: readonly DignityCard[],
  strategy: DignityReversalStrategy = 'preserve',
  spreadType?: TarotSpreadId,
) {
  const elements = cards.map(dignityElement);
  const nonLinear = Boolean(spreadType && TAROT_SPREAD_TOPOLOGY[spreadType]);
  return cards.map((card, index) => {
    const element = elements[index]!;
    const neighborIndices = getSpreadNeighborIndices(spreadType, index, cards.length);
    const neighbors = neighborIndices.flatMap((neighborIndex) => {
      const neighbor = cards[neighborIndex];
      if (!neighbor) return [];
      const neighborElement = elements[neighborIndex]!;
      const baseWeight = ELEMENT_WEIGHTS[element][neighborElement];
      const weight = strategy === 'attenuate' && neighbor.reversed ? baseWeight * 0.5 : baseWeight;
      return [{
        index: neighborIndex,
        name: neighbor.name,
        side: nonLinear ? `关联位(${neighbor.position})` : (neighborIndex < index ? '左邻' : '右邻'),
        element: ELEMENT_LABELS[neighborElement],
        relation: ELEMENT_RELATIONS[baseWeight],
        baseWeight,
        weight,
      }];
    });
    const rawScore = neighbors.reduce((sum, neighbor) => sum + neighbor.weight, 0);
    const hasPositive = neighbors.some((neighbor) => neighbor.baseWeight > 0);
    const hasNegative = neighbors.some((neighbor) => neighbor.baseWeight < 0);
    const counterbalanced = neighbors.length === 2
      ? neighbors[0]!.baseWeight * neighbors[1]!.baseWeight < 0
        || ELEMENT_WEIGHTS[elements[neighbors[0]!.index]!][elements[neighbors[1]!.index]!] === -2
      : neighbors.length > 2 && hasPositive && hasNegative && Math.abs(rawScore) <= 1;
    const score = counterbalanced ? Math.max(-1, Math.min(1, rawScore)) : rawScore;
    const tier: DignityTier = neighbors.length === 0 ? 'neutral'
      : counterbalanced ? 'neutral'
      : !hasNegative && (score >= 3 || (neighbors.length === 1 && score === 2)) ? 'very_strong'
      : score >= 1 ? 'strengthened'
        : !hasPositive && score <= -3 ? 'ill_dignified'
          : score <= -1 ? 'weakened'
            : 'neutral';
    return {
      index, id: card.id, name: card.name, position: card.position, element: ELEMENT_LABELS[element],
      neighbors, score, tier, label: DIGNITY_LABELS[tier],
      reversedHostility: strategy === 'attenuate' && card.reversed && neighbors.some((neighbor) => neighbor.baseWeight === -2),
    };
  });
}

const RANK_LABELS = tables.RANK_LABELS;
type ClusterRank = keyof typeof RANK_LABELS;
type ClusterCount = 2 | 3 | 4;
const RANK_BY_SUFFIX = new Map<string, ClusterRank>(Object.entries(RANK_LABELS).map(([key, label]) => [label, key as ClusterRank]));

export interface ClusteringMeaning {
  rankKey: ClusterRank;
  count: ClusterCount;
  themeZh: string;
  keywords: readonly string[];
}

export const NUMEROLOGY_CLUSTER_TABLE = tables.NUMEROLOGY_CLUSTER_TABLE as readonly ClusteringMeaning[];

function clusterRank(card: Pick<TarotCard, 'id' | 'name'>): ClusterRank | undefined {
  if (card.id <= majorDeck.length) return undefined;
  const suffix = card.name.slice(2);
  return suffix === '侍者' ? 'Page' : RANK_BY_SUFFIX.get(suffix);
}

export function isCourtCard(card: Pick<TarotCard, 'id' | 'name'>): boolean {
  const rank = clusterRank(card);
  return rank === 'Page' || rank === 'Knight' || rank === 'Queen' || rank === 'King';
}

export function analyzeNumerologyClusters(cards: readonly ClusterCard[]) {
  const groups = new Map<ClusterRank, Array<ClusterCard & { index: number }>>();
  for (const [index, { id, name, position, reversed }] of cards.entries()) {
    const rank = clusterRank({ id, name });
    if (!rank) continue;
    const member = { id, name, position, index, ...(reversed !== undefined ? { reversed } : {}) };
    const group = groups.get(rank);
    if (group) group.push(member);
    else groups.set(rank, [member]);
  }
  const courtCount = cards.filter((c) => isCourtCard(c)).length;
  const minorNums = cards
    .map((c) => {
      const r = clusterRank(c);
      return r && /^\d+$/.test(r) ? Number(r) : null;
    })
    .filter((n): n is number => n !== null);
  const isAscending = minorNums.length >= 3 && minorNums.every((n, i) => i === 0 || n > minorNums[i - 1]!);
  const isDescending = minorNums.length >= 3 && minorNums.every((n, i) => i === 0 || n < minorNums[i - 1]!);
  const base = NUMEROLOGY_CLUSTER_TABLE.flatMap((meaning) => {
    const members = groups.get(meaning.rankKey);
    if (members?.length !== meaning.count) return [];
    const kind = Number.isInteger(Number(meaning.rankKey)) ? '同数' : '同阶';
    const allReversed = members.every((m) => m.reversed === true);
    return [{ ...meaning, keywords: [...meaning.keywords], kind, rankLabel: RANK_LABELS[meaning.rankKey], members, ...(allReversed ? { allReversed } : {}) }];
  });
  if (isAscending || isDescending || courtCount >= 2) {
    const hints = [
      isAscending ? '数字连续递增（推进蓄势）' : '',
      isDescending ? '数字连续递减（收敛回撤）' : '',
      courtCount >= 2 ? `宫廷牌占比偏高（${courtCount}/${cards.length}·重人际角色与执行态度）` : '',
    ].filter(Boolean);
    if (hints.length && !base.length) {
      return [
        {
          rankKey: '1' as const,
          count: cards.length,
          themeZh: hints.join('；'),
          keywords: hints,
          kind: '牌势' as const,
          rankLabel: '结构趋势',
          members: [] as Array<ClusterCard & { index: number }>,
        },
      ];
    }
  }
  return base;
}
