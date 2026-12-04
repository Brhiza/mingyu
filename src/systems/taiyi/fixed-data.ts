import referenceData from './data/fixed-data-data.json';
export interface TaiyiPalaceProfile {
  gua: string;
  dir: string;
  wu: string;
}

/** 太乙八宫编号不是洛书九宫编号。 */
const CANONICAL_TAIYI_PALACES: Readonly<Record<number, Readonly<TaiyiPalaceProfile>>> = referenceData.CANONICAL_TAIYI_PALACES;

/** 十六神固定宫位。 */
const CANONICAL_TAIYI_16_GODS: { name: string; branch: string }[] = referenceData.CANONICAL_TAIYI_16_GODS;

const palaceProfiles = Object.entries(CANONICAL_TAIYI_PALACES);

export function getTaiyiPalaces(): Record<number, TaiyiPalaceProfile> {
  return Object.fromEntries(
    palaceProfiles.map(([key, value]) => [key, { ...value }]),
  );
}

export function getTaiyiSixteenGods(): { name: string; branch: string }[] {
  return CANONICAL_TAIYI_16_GODS.map((god) => ({ ...god }));
}
