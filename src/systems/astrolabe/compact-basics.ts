import astrolabeDataTables from './astrolabe-tables.json';
import { shortestArcDegrees, zodiacSignIndex } from '../astronomy/circle-math';
import { houseAt } from '../astrology/geometry';
import { WESTERN_PLANET_NAMES_ZH, TRADITIONAL_RULER_BY_SIGN, CLASSICAL_EXALTATION_BY_SIGN, astroDignityLabels as dignityLabels } from '../astrology/constants';
import type { AstrolabeIndependentData } from '../astrolabe';

const modernRulers: Record<number, string> = astrolabeDataTables.modernRulers;
export const classicalRulers = TRADITIONAL_RULER_BY_SIGN.map((id, index) => {
  const modernId = modernRulers[index];
  return { id, name: WESTERN_PLANET_NAMES_ZH[id], modernId, modernName: WESTERN_PLANET_NAMES_ZH[modernId] };
});
export const houseDomains = astrolabeDataTables.houseDomains;

const signDignityRulers = TRADITIONAL_RULER_BY_SIGN.map((domicile, sign) => {
  const opposite = (sign + 6) % 12;
  return {
    domicile, exaltation: CLASSICAL_EXALTATION_BY_SIGN[sign],
    detriment: TRADITIONAL_RULER_BY_SIGN[opposite], fall: CLASSICAL_EXALTATION_BY_SIGN[opposite],
  };
});
const solarConditionBodies = new Set(['moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn']);

export function formatPointDignityAndSolar(point: AstrolabeIndependentData['points'][number], sunLon: number): string {
  const tags: string[] = [];
  if (point.retrograde) tags.push('逆行');
  const signIndex = zodiacSignIndex(point.longitude);
  const rulers = signDignityRulers[signIndex];
  for (const kind of ['domicile', 'exaltation', 'detriment', 'fall'] as const) {
    if (rulers[kind] === point.id) tags.push(dignityLabels[kind]);
  }
  if (solarConditionBodies.has(point.id)) {
    const dist = shortestArcDegrees(point.longitude, sunLon);
    if (dist <= 17 / 60) tags.push('日核（Cazimi）');
    else if (dist <= 8.5 && signIndex === zodiacSignIndex(sunLon)) tags.push('焦伤');
    else if (dist <= 17) tags.push('日光下');
  }
  return tags.length ? `（${tags.join('、')}）` : '';
}

export function findNatalHouseByCusps(cuspsIn: AstrolabeIndependentData['houses'], lon: number): number | undefined {
  const cusps = [...cuspsIn].sort((a, b) => a.house - b.house);
  if (cusps.length !== 12) return undefined;
  const idx = houseAt(lon, cusps.map((c) => c.longitude)) - 1;
  return cusps[idx]?.house;
}
