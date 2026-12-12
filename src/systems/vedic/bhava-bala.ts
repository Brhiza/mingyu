import { normalizeDegrees as mod, zodiacSignIndex as signOf } from '../astronomy/circle-math';
import { ASHTAKAVARGA_PLANETS, type AshtakavargaPlanet as Planet } from './ashtakavarga';
import { GRAHA_DIGNITY_RULES, RASHIS } from './constants';

export type BhavaDigCategory = 'nara' | 'jalachara' | 'chatushpada' | 'keeta';

export interface BhavaBalaEntry {
  house: number;
  signIndex: number;
  lord: Planet;
  digCategory: BhavaDigCategory;
  bhavadhipati: number;
  bhavaDig: number;
  bhavaDrishti: number;
  totalVirupas: number;
  totalRupas: number;
}

export interface BhavaPlanetPosition {
  lon: number;
  speed: number;
  dec: number;
  lat?: number;
}

function bhavaDigClassification(
  signIndex: number,
  degreeInSign: number,
): { category: BhavaDigCategory; strongestHouse: number; weakestHouse: number } {
  if (signIndex === 7) return { category: 'keeta', strongestHouse: 7, weakestHouse: 1 };
  if (signIndex === 2 || signIndex === 5 || signIndex === 6 || signIndex === 10 || (signIndex === 8 && degreeInSign < 15)) {
    return { category: 'nara', strongestHouse: 1, weakestHouse: 7 };
  }
  if (signIndex === 3 || signIndex === 11 || (signIndex === 9 && degreeInSign >= 15)) {
    return { category: 'jalachara', strongestHouse: 4, weakestHouse: 10 };
  }
  return { category: 'chatushpada', strongestHouse: 10, weakestHouse: 4 };
}

/** 计算十二宫力量（Bhava Bala = Bhavadhipati + Bhava Digbala + Bhava Drishti Bala）。 */
export function calculateBhavaBala(
  input: {
    ascendant: number;
    planets: Readonly<Record<Planet, BhavaPlanetPosition>>;
    grahaTotalVirupas: Readonly<Record<Planet, number>>;
    benefic: Readonly<Record<Planet, boolean>>;
  },
  aspectVirupasFn: (angle: number, special: readonly number[]) => number,
) {
  const ascLon = mod(input.ascendant, 360);
  const ascSign = signOf(ascLon);
  const ascDeg = ascLon % 30;

  const houses: BhavaBalaEntry[] = Array.from({ length: 12 }, (_, idx) => {
    const house = idx + 1;
    const signIndex = (ascSign + idx) % 12;
    const lord = RASHIS[signIndex].lord as Planet;
    const bhavadhipati = input.grahaTotalVirupas[lord];
    const digClass = bhavaDigClassification(signIndex, ascDeg);
    const diff = Math.abs(house - digClass.weakestHouse);
    const bhavaDig = (Math.min(diff, 12 - diff) / 6) * 60;
    const midLon = mod(signIndex * 30 + ascDeg, 360);
    const bhavaDrishti = ASHTAKAVARGA_PLANETS.reduce((sum, from) => {
      const angle = mod(midLon - input.planets[from].lon, 360);
      const weight = from === 'jupiter' || (from === 'mercury' && input.benefic.mercury) ? 1 : input.benefic[from] ? 0.25 : -0.25;
      return sum + aspectVirupasFn(angle, GRAHA_DIGNITY_RULES[from].specialAspects) * weight;
    }, 0);
    const totalVirupas = bhavadhipati + bhavaDig + bhavaDrishti;
    return {
      house,
      signIndex,
      lord,
      digCategory: digClass.category,
      bhavadhipati,
      bhavaDig,
      bhavaDrishti,
      totalVirupas,
      totalRupas: totalVirupas / 60,
    };
  });

  const sorted = [...houses].sort((a, b) => b.totalVirupas - a.totalVirupas);
  return {
    houses,
    strongestHouse: sorted[0]!.house,
    weakestHouse: sorted[sorted.length - 1]!.house,
  };
}
