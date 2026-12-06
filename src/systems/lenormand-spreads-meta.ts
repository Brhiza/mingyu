import spreads from './data/lenormand-spreads.json';

export type LenormandSpreadId =
  | 'single'
  | 'three'
  | 'five'
  | 'relationship'
  | 'decision'
  | 'nine'
  | 'element'
  | 'grandTableau';

export interface LenormandSpreadMeta {
  id: LenormandSpreadId;
  name: string;
  cardCount: number;
  positions: readonly string[];
}

export const LENORMAND_SPREAD_LIST: ReadonlyArray<LenormandSpreadMeta> = spreads as ReadonlyArray<LenormandSpreadMeta>;

export const LENORMAND_SPREAD_IDS = LENORMAND_SPREAD_LIST.map((item) => item.id) as [
  LenormandSpreadId,
  ...LenormandSpreadId[],
];

export const LENORMAND_SPREAD_MAP = Object.fromEntries(
  LENORMAND_SPREAD_LIST.map((item) => [item.id, item]),
) as Record<LenormandSpreadId, LenormandSpreadMeta>;
