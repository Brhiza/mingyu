import { locateInCyclicIntervals, normalizeDegrees } from '../astronomy/circle-math';
import { bracketedRoot, cyclicResidual } from '../astronomy/root-finder';

const NAKSHATRAS = [
  'Ashwini', 'Bharani', 'Krittika', 'Rohini', 'Mrigashira', 'Ardra',
  'Punarvasu', 'Pushya', 'Ashlesha', 'Magha', 'Purva Phalguni', 'Uttara Phalguni',
  'Hasta', 'Chitra', 'Swati', 'Vishakha', 'Anuradha', 'Jyeshtha',
  'Mula', 'Purva Ashadha', 'Uttara Ashadha', 'Shravana', 'Dhanishta', 'Shatabhisha',
  'Purva Bhadrapada', 'Uttara Bhadrapada', 'Revati',
] as const;
const NAK_SPAN = 360 / 27;

export const ASHTOTTARI_ORDER = ['sun', 'moon', 'mars', 'mercury', 'saturn', 'jupiter', 'rahu', 'venus'] as const;
export const ASHTOTTARI_YEARS = { sun: 6, moon: 15, mars: 8, mercury: 17, saturn: 10, jupiter: 19, rahu: 12, venus: 21 } as const;
const groups = [4, 3, 4, 3, 4, 3, 4, 3];
const groupStarts = [0, 4, 7, 11, 14, 18, 21, 25];

// BPHS 46, Ashtottari: Abhijit occupies Uttara Ashadha's last pada
// and the first fifteenth of Shravana. The neighboring intervals are shortened.
const abhijitStart = 276 + 2 / 3;
const abhijitEnd = 280 + NAK_SPAN / 15;
const mansions: { name: string; start: number }[] = NAKSHATRAS.map((name, index) => ({ name, start: index === 21 ? abhijitEnd : index * 360 / 27 }));
mansions.splice(21, 0, { name: 'Abhijit', start: abhijitStart });
const starts = mansions.map(({ start }) => start);

/** BPHS 46.17: Rahu outside the ascendant, in a kendra or trikona from its ruler. */
export function isAshtottariApplicable(lagnaSign: number, lagnaLordSign: number, rahuSign: number): boolean {
  const offset = normalizeDegrees(rahuSign - lagnaLordSign, 12);
  return lagnaSign !== rahuSign && [0, 3, 4, 6, 8, 9].includes(offset);
}

export function locateAshtottariMansion(longitude: number) {
  const index = locateInCyclicIntervals(longitude, starts);
  const { name, start } = mansions[index];
  const end = starts[index + 1] ?? 360;
  const fromArdra = normalizeDegrees(index - 5, 28);
  const group = groupStarts.findIndex((first, i) => first <= fromArdra && fromArdra < first + groups[i]);
  return { index, name, start, end, lord: ASHTOTTARI_ORDER[group], member: fromArdra - groupStarts[group], groupSize: groups[group] };
}

/** Each mansion receives an equal share within its lord's group (BPHS 46.21–22). */
export function calculateAshtottariBirth(natalJd: number, longitude: number, moonAt: (jd: number) => number) {
  const mansion = locateAshtottariMansion(longitude);
  const { start, end, lord, member, groupSize } = mansion;
  const entry = bracketedRoot(cyclicResidual(moonAt, longitude, start), natalJd - 2, natalJd, 1e-8);
  const exit = bracketedRoot(cyclicResidual(moonAt, longitude, end), natalJd, natalJd + 2, 1e-8);
  if (entry === null || exit === null) throw new Error('无法括定 Ashtottari 出生宿的月亮入宿与出宿时刻。');
  const elapsed = (member + (natalJd - entry) / (exit - entry)) / groupSize;
  return { mansion, startLord: lord, balanceYears: (1 - elapsed) * ASHTOTTARI_YEARS[lord] };
}
