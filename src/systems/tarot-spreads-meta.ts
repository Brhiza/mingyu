import spreads from './data/tarot-spreads.json';

export type TarotSpreadId =
  | 'single'
  | 'three'
  | 'love'
  | 'career'
  | 'decision'
  | 'celtic'
  | 'chakra'
  | 'year'
  | 'mindBodySpirit'
  | 'horseshoe'
  | 'holyTriangle'
  | 'universal'
  | 'fourElements'
  | 'hexagram'
  | 'relationship'
  | 'wealth'
  | 'problemSolving'
  | 'twelveHouses';

export interface TarotSpreadMeta {
  id: TarotSpreadId;
  name: string;
  cardCount: number;
  positions: readonly string[];
  description: string;
}

export const TAROT_SPREAD_LIST: ReadonlyArray<TarotSpreadMeta> = spreads as ReadonlyArray<TarotSpreadMeta>;

export const TAROT_SPREAD_IDS = TAROT_SPREAD_LIST.map((item) => item.id) as [TarotSpreadId, ...TarotSpreadId[]];

export const TAROT_SPREAD_MAP = Object.fromEntries(
  TAROT_SPREAD_LIST.map((item) => [item.id, item]),
) as Record<TarotSpreadId, TarotSpreadMeta>;

export const TAROT_SPREAD_CATEGORIES: ReadonlyArray<{
  id: 'common' | 'love' | 'career' | 'deep';
  label: string;
  spreadIds: readonly string[];
}> = [
  {
    id: 'common',
    label: '常用通用',
    spreadIds: ['single', 'three', 'holyTriangle', 'fourElements'],
  },
  {
    id: 'love',
    label: '感情人际',
    spreadIds: ['love', 'relationship', 'decision'],
  },
  {
    id: 'career',
    label: '事业财富',
    spreadIds: ['career', 'wealth', 'problemSolving', 'horseshoe'],
  },
  {
    id: 'deep',
    label: '深度全息',
    spreadIds: ['celtic', 'year', 'twelveHouses', 'chakra', 'mindBodySpirit', 'hexagram', 'universal'],
  },
];
