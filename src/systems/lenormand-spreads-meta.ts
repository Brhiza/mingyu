import spreads from './data/lenormand-spreads.json';
export const LENORMAND_SPREAD_LIST: ReadonlyArray<{
  id: string;
  name: string;
  cardCount: number;
  positions: readonly string[];
}> = spreads;
