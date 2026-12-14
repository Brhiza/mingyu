import astrolabeDataTables from './astrolabe-tables.json';
import { zodiacSignIndex } from '../astronomy/circle-math';
import { houseAt } from '../astrology/geometry';
import { classicalSignDignities, classicalSolarCondition } from '../astrology/dignities';
import { WESTERN_PLANET_NAMES_ZH, TRADITIONAL_RULER_BY_SIGN, astroDignityLabels as dignityLabels } from '../astrology/constants';
import type { AstrolabeIndependentData } from '../astrolabe';

const modernRulers: Record<number, string> = astrolabeDataTables.modernRulers;
export const classicalRulers = TRADITIONAL_RULER_BY_SIGN.map((id, index) => {
  const modernId = modernRulers[index];
  return { id, name: WESTERN_PLANET_NAMES_ZH[id], modernId, modernName: WESTERN_PLANET_NAMES_ZH[modernId] };
});
export const houseDomains = astrolabeDataTables.houseDomains;
const minorHouseDomains = houseDomains.map((d, i) => (i === 4 ? '创造·兴趣' : i === 6 ? '合作·人际' : d));

export function astroHouseDomains(isMinor: boolean) {
  return isMinor ? minorHouseDomains : houseDomains;
}

export function detailedAstroFlow(options?: AstrolabeIndependentData['input']['prompt']) {
  return Boolean(options?.eventDetail === 'full' || options?.schools?.some((s) => s === 'traditional' || s === 'hellenistic'));
}

const solarLabels = { cazimi: '日核（Cazimi）', combust: '焦伤', under_beams: '日光下' };

export function formatPointDignityAndSolar(point: Pick<AstrolabeIndependentData['points'][number], 'id' | 'longitude' | 'retrograde'>, sunLon: number): string {
  const tags: string[] = [];
  if (point.retrograde) tags.push('逆行');
  const signIndex = zodiacSignIndex(point.longitude);
  const rulers = classicalSignDignities(signIndex);
  for (const kind of ['domicile', 'exaltation', 'detriment', 'fall'] as const) {
    if (rulers[kind] === point.id) tags.push(dignityLabels[kind]);
  }
  const condition = classicalSolarCondition(point.id, point.longitude, sunLon);
  if (condition) tags.push(solarLabels[condition]);
  return tags.length ? `（${tags.join('、')}）` : '';
}

export function findNatalHouseByCusps(cuspsIn: AstrolabeIndependentData['houses'], lon: number): number | undefined {
  const cusps = [...cuspsIn].sort((a, b) => a.house - b.house);
  if (cusps.length !== 12) return undefined;
  const idx = houseAt(lon, cusps.map((c) => c.longitude)) - 1;
  return cusps[idx]?.house;
}

/** 同一星座可含多个宫首。无宫首才按座中点查劫夺所在宫，顺逆序与盘内落宫一致。 */
export function natalSignPlacement(houses: AstrolabeIndependentData['houses'], sign: string, signIndex: number) {
  const cusps = houses.filter(h => h.sign === sign).map(h => h.house);
  const holder = !cusps.length && signIndex >= 0 ? findNatalHouseByCusps(houses, signIndex * 30 + 15) : undefined;
  return { cusps, holder };
}
