import { inputError } from '../../core/domain-error-base';
import type { IngressLords } from './ingress-lords';
import chartTables from './chart-tables.json';
import { normalizeDegrees, normalizeLongitude as normalizeDeg, shortestArcDegrees as angularDistanceDeg, signedDegreesDifference } from '../astronomy/circle-math';
import { monotoneJulianRoot } from '../astronomy/root-finder';
import { lunarEclipses, solarEclipses, type Zodiac } from 'caelus';
import { WEEKDAY_PLANET_RULERS } from '../astrology/constants';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { localSolarDayNumber, solarDayNightArc } from '../astrology/planetary-hour';
import type { CivilTimeZoneInput } from '../shared/civil-time';
import { ASHTAKAVARGA_PLANETS, type AshtakavargaPlanet } from './ashtakavarga';
import type { evaluateVedicDoshas } from './dosha';
import { GRAHA_DIGNITY_RULES, GRAHA_NAMES, RASHIS, YOGAKARAKA_BY_LAGNA, isMoolatrikona, type GrahaKey } from './constants';
import { vargaSignIndex } from './vargas';
import type { KpPointInfo } from './kp';

export {
  DAY_PER_DASHA_YEAR,
  SAVANA_DASHA_YEAR_DAYS,
  TROPICAL_DASHA_YEAR_DAYS,
  activePeriodIndex,
  activeSubdivision,
  computeAuxDashasAtJd,
  computeVimshottariDrilldown,
  dashaBoundaryMs,
  dashaPeriodIso,
  dashaTime,
  dashaTimeline,
  daysPerDashaYear,
  extendDashaTimeline,
  formatVimTimeline,
  formatYoginiTimeline,
  resolveActiveDashas,
  yoginiYears,
  type DashaPeriod,
  type DashaYearBasis,
  type VimshottariMahaPeriod,
} from './dashas';

export function dashamshaSignIndex(longitude: number): number {
  return vargaSignIndex(longitude, 10);
}

const GRAHA_YUDDHA_BODIES = ['mars', 'mercury', 'jupiter', 'venus', 'saturn'] as const;

export interface GrahaYuddhaPair {
  winner: (typeof GRAHA_YUDDHA_BODIES)[number];
  loser: (typeof GRAHA_YUDDHA_BODIES)[number];
  separationDeg: number;
  winnerLatDeg: number;
  loserLatDeg: number;
}

export interface GrahaYuddhaEvent extends GrahaYuddhaPair {
  winnerZh: string;
  loserZh: string;
}

/** 行星战争（Graha Yuddha）：火水木金土五星在黄经 1° 内相战，以黄纬偏北者为胜。 */
export function detectGrahaYuddha(
  bodies: Readonly<Record<string, { lon: number; lat?: number } | undefined>>,
): GrahaYuddhaPair[] {
  const wars: GrahaYuddhaPair[] = [];
  for (let i = 0; i < GRAHA_YUDDHA_BODIES.length; i++) {
    for (let j = i + 1; j < GRAHA_YUDDHA_BODIES.length; j++) {
      const aKey = GRAHA_YUDDHA_BODIES[i]!;
      const bKey = GRAHA_YUDDHA_BODIES[j]!;
      const a = bodies[aKey];
      const b = bodies[bKey];
      if (a?.lat === undefined || b?.lat === undefined || !Number.isFinite(a.lat) || !Number.isFinite(b.lat)) continue;
      const sep = angularDistanceDeg(a.lon, b.lon);
      // 等纬没有偏北者，不按遍历次序指定胜者或转移力量。
      if (!(sep <= 1.0) || a.lat === b.lat) continue;
      const aWins = a.lat > b.lat;
      const winner = aWins ? aKey : bKey;
      const loser = aWins ? bKey : aKey;
      wars.push({
        winner,
        loser,
        separationDeg: sep,
        winnerLatDeg: aWins ? a.lat : b.lat,
        loserLatDeg: aWins ? b.lat : a.lat,
      });
    }
  }
  return wars;
}

/** 太阳入宫法（Sankranti）：按恒星太阳入当前座及入白羊 0° 的当地日出历日推算月主与年主。 */
export function solveSankrantiLords(
  natalJdUt: number,
  sunSiderealLon: number,
  zodiac: Zodiac,
  latitude: number,
  longitude: number,
  zone?: CivilTimeZoneInput,
): IngressLords {
  const sunAt = (jd: number) => embeddedEphemeris.longitude('sun', jd, { zodiac });
  const findIngress = (targetLon: number) => {
    const residual = (jd: number) => signedDegreesDifference(sunAt(jd), targetLon);
    // 逐段回溯超过一个恒星年。每段太阳黄经顺行不足半周，排除对点的伪变号。
    let right = natalJdUt, after = signedDegreesDifference(sunSiderealLon, targetLon);
    for (let i = 0; i < 4; i++) {
      const left = right - 93, before = residual(left);
      if (before <= 0 && after >= 0) {
        const root = monotoneJulianRoot(residual, left, right, before, after);
        if (root !== null) return root;
        break;
      }
      right = left;
      after = before;
    }
    throw inputError('太阳入座时刻未能求解，无法核实节入月主和年主。', 'birth');
  };
  const deg = normalizeDeg(sunSiderealLon);
  const signStart = Math.floor(deg / 30) * 30;
  const masaIngressJd = findIngress(signStart);
  const varshaIngressJd = signStart === 0 ? masaIngressJd : findIngress(0);
  const fallback: Array<'masa' | 'varsha'> = [];
  const weekdayLordAt = (jd: number, kind: 'masa' | 'varsha'): AshtakavargaPlanet => {
    // 高纬夏季日出可早于 03:00。日界依据入宫瞬时之前的实际日出，不按固定钟点跳过求根。
    const arc = solarDayNightArc(embeddedEphemeris, jd, latitude, longitude);
    const sunrise = arc?.sunrise ?? (arc?.isDay ? arc.start : undefined);
    if (sunrise === undefined) fallback.push(kind);
    const day = localSolarDayNumber(sunrise ?? jd, longitude, zone, sunrise === undefined ? 6 : 0);
    return WEEKDAY_PLANET_RULERS[normalizeDegrees(day + 1, 7)];
  };
  return {
    masa: weekdayLordAt(masaIngressJd, 'masa'),
    varsha: weekdayLordAt(varshaIngressJd, 'varsha'),
    masaIngressJd,
    varshaIngressJd,
    ...(fallback.length ? { fallback } : {}),
  };
}

export { wholeSignHouse } from '../astronomy/circle-math';

export function normalizeGrahaName(raw: unknown): GrahaKey {
  const rawStr = String(raw ?? '').trim();
  const s = rawStr.toLowerCase();
  if (s === 'true_node' || s === 'mean_node' || s === 'rahu') return 'rahu';
  if (s === 'south_node' || s === 'ketu') return 'ketu';
  if (s in GRAHA_NAMES) return s as GrahaKey;
  const matched = (Object.keys(GRAHA_NAMES) as GrahaKey[]).find(
    (k) => GRAHA_NAMES[k].zh === rawStr || GRAHA_NAMES[k].sanskrit.toLowerCase() === s,
  );
  return matched ?? 'sun';
}

export interface VedicPlacement {
  key: GrahaKey | 'lagna';
  zhName: string;
  sanskritName: string;
  lon: number;
  signIndex: number;
  signZh: string;
  signSanskrit: string;
  signDeg: number;
  houseD1: number;
  retrograde: boolean;
  speed: number;
  nakshatra: {
    index: number;
    sanskrit: string;
    zhCN: string;
    suyaoZh: string;
    pada: number;
    lord: GrahaKey;
    lordZh: string;
  };
  dignityState: 'exalted' | 'moolatrikona' | 'own' | 'debilitated' | 'neutral';
  dignityZh: string;
  isCombust: boolean;
  isVargottama: boolean;
  isPushkaraNavamsha: boolean;
  d9SignIndex: number;
  d9SignZh: string;
  d9House: number;
  d10SignIndex: number;
  d10SignZh: string;
  d10House: number;
  kp: KpPointInfo;
}

export interface GrahaDrishtiEdge {
  from: GrahaKey;
  fromZh: string;
  fromHouse: number;
  toHouse: number;
  aspectOrder: number;
  targetsInHouse: GrahaKey[];
  note: string;
}

export function evaluateDignity(
  key: GrahaKey,
  signIndex: number,
  signDeg: number,
): { state: VedicPlacement['dignityState']; zh: string } {
  const rule = GRAHA_DIGNITY_RULES[key];
  if (isMoolatrikona(key, signIndex, signDeg)) return { state: 'moolatrikona', zh: '根本三方' };
  if (signIndex === rule.exaltation.sign && (rule.exaltation.maxDeg === undefined || signDeg < rule.exaltation.maxDeg)) {
    const peak = rule.exaltation.peakDeg;
    const peakHint = peak !== undefined && Math.abs(signDeg - peak) <= 1.5 ? '（近旺极点）' : '';
    return { state: 'exalted', zh: `曜升入旺${peakHint}` };
  }
  if (signIndex === rule.debilitation.sign) {
    const deep = rule.debilitation.deepDeg;
    const deepHint = deep !== undefined && Math.abs(signDeg - deep) <= 1.5 ? '（近深陷点）' : '';
    return { state: 'debilitated', zh: `落陷${deepHint}` };
  }
  if (rule.ownSigns.includes(signIndex)) {
    return { state: 'own', zh: '入庙本垣' };
  }
  return { state: 'neutral', zh: '平常落座' };
}

export function isCombustToSun(
  key: GrahaKey,
  lon: number,
  sunLon: number,
  retrograde: boolean,
): boolean {
  if (key === 'sun' || key === 'rahu' || key === 'ketu') return false;
  const orb = chartTables.combustionOrbs[key];
  return angularDistanceDeg(lon, sunLon) <= (retrograde ? orb.retrograde : orb.direct);
}

export function buildGrahaDrishtiNetwork(grahas: Record<GrahaKey, VedicPlacement>): GrahaDrishtiEdge[] {
  const edges: GrahaDrishtiEdge[] = [];
  const allKeys = Object.keys(grahas) as GrahaKey[];
  const occupants: GrahaKey[][] = Array.from({ length: 13 }, () => []);
  for (const key of allKeys) occupants[grahas[key].houseD1].push(key);
  for (const from of allKeys) {
    const g = grahas[from];
    const aspects = [7, ...GRAHA_DIGNITY_RULES[from].specialAspects];
    for (const asp of aspects) {
      const toHouse = ((g.houseD1 + asp - 2) % 12) + 1;
      const targets = occupants[toHouse].filter((key) =>
        key !== from && !((from === 'rahu' && key === 'ketu') || (from === 'ketu' && key === 'rahu')));
      edges.push({
        from,
        fromZh: g.zhName,
        fromHouse: g.houseD1,
        toHouse,
        aspectOrder: asp,
        targetsInHouse: targets,
        note: `${g.zhName}(第${g.houseD1}宫)以${asp}位眼照第${toHouse}宫${
          targets.length > 0 ? `（宫内星：${targets.map((t) => GRAHA_NAMES[t].zh).join('、')}）` : ''
        }`,
      });
    }
  }
  return edges;
}

export function toAshtakootaPerson(
  moon: VedicPlacement,
  longitude: number,
  manglik: ReturnType<typeof evaluateVedicDoshas>['manglik'],
) {
  return {
    rashiIndex: moon.signIndex,
    degreeInSign: normalizeDeg(longitude) % 30,
    nakshatraIndex: moon.nakshatra.index,
    pada: moon.nakshatra.pada,
    d9RashiIndex: moon.d9SignIndex,
    manglik,
  };
}

export function detectBirthEclipse(natalJdUt: number, moonLon: number, sunLon: number): 'solar' | 'lunar' | null {
  const elongation = normalizeDeg(moonLon - sunLon);
  const nearNewMoon = angularDistanceDeg(elongation, 0) <= 4;
  const nearFullMoon = Math.abs(elongation - 180) <= 4;
  // Contact windows are global. Local visibility is independent of this indicator.
  if (nearNewMoon && solarEclipses(embeddedEphemeris, natalJdUt - 1, natalJdUt + 1)
    .some(({ begin, end }) => begin <= natalJdUt && natalJdUt <= end)) {
    return 'solar';
  }
  if (nearFullMoon && lunarEclipses(embeddedEphemeris, natalJdUt - 1, natalJdUt + 1)
    .some(({ penumbralBegin, penumbralEnd }) =>
      penumbralBegin !== null && penumbralEnd !== null && penumbralBegin <= natalJdUt && natalJdUt <= penumbralEnd)) {
    return 'lunar';
  }
  return null;
}

export function buildVedicHouses(lagnaSignIndex: number, grahas: Record<GrahaKey, VedicPlacement>) {
  return Array.from({ length: 12 }, (_, idx) => {
    const signIndex = (lagnaSignIndex + idx) % 12;
    const lord = RASHIS[signIndex].lord;
    return {
      house: idx + 1,
      signIndex,
      signZh: RASHIS[signIndex].zhCN,
      signSanskrit: RASHIS[signIndex].sanskrit,
      lord,
      lordZh: GRAHA_NAMES[lord].zh,
      lordHouseD1: grahas[lord].houseD1,
    };
  });
}

export interface LagnaFunctionalRoles {
  lagnaSignIndex: number;
  lagnaSignZh: string;
  lagnaLord: AshtakavargaPlanet;
  trineLords: AshtakavargaPlanet[];
  kendraLords: AshtakavargaPlanet[];
  dusthanaLords: AshtakavargaPlanet[];
  marakaLords: AshtakavargaPlanet[];
  yogakarakas: AshtakavargaPlanet[];
  badhakaHouse: 7 | 9 | 11;
  badhakaLord: AshtakavargaPlanet;
  kendradhipatiLords: AshtakavargaPlanet[];
  functionalBenefics: AshtakavargaPlanet[];
  functionalMalefics: AshtakavargaPlanet[];
}

/** 按 BPHS 十二上升宫位主星推算三方吉主、四正、凶宫、死穴（Maraka）、障碍主（Badhakesh）与全吉主星（Yogakaraka）。 */
export function evaluateLagnaFunctionalRoles(lagnaSignIndex: number): LagnaFunctionalRoles {
  const asc = normalizeDegrees(lagnaSignIndex, 12);
  const houseLord = (house: number): AshtakavargaPlanet => RASHIS[(asc + house - 1) % 12]!.lord;
  const uniqueLords = (houses: readonly number[]) => [...new Set(houses.map(houseLord))];
  const trineLords = uniqueLords([1, 5, 9]);
  const kendraLords = uniqueLords([1, 4, 7, 10]);
  const dusthanaLords = uniqueLords([6, 8, 12]);
  const marakaLords = uniqueLords([2, 7]);
  const yogakarakas = [...(YOGAKARAKA_BY_LAGNA[asc] ?? [])] as AshtakavargaPlanet[];
  const badhakaHouse: 7 | 9 | 11 = asc % 3 === 0 ? 11 : asc % 3 === 1 ? 9 : 7;
  const badhakaLord = houseLord(badhakaHouse);
  const ruledByPlanet = (planet: AshtakavargaPlanet) =>
    Array.from({ length: 12 }, (_, idx) => idx + 1).filter((house) => houseLord(house) === planet);
  const kendradhipatiLords = (['jupiter', 'venus', 'mercury'] as const).filter((planet) => {
    const ruled = ruledByPlanet(planet);
    const pureKendras = ruled.filter((house) => house === 4 || house === 7 || house === 10);
    return pureKendras.length >= 2 && !trineLords.includes(planet);
  });
  const functionalMalefics = ASHTAKAVARGA_PLANETS.filter((planet) => {
    if (trineLords.includes(planet)) return false;
    const ruled = ruledByPlanet(planet);
    const rulesMaleficHouse = ruled.some((house) => house === 3 || house === 6 || house === 8 || house === 11 || house === 12);
    const doubleMaraka = ruled.includes(2) && ruled.includes(7);
    return rulesMaleficHouse || doubleMaraka;
  });
  return {
    lagnaSignIndex: asc,
    lagnaSignZh: RASHIS[asc]!.zhCN,
    lagnaLord: houseLord(1),
    trineLords,
    kendraLords,
    dusthanaLords,
    marakaLords,
    yogakarakas,
    badhakaHouse,
    badhakaLord,
    kendradhipatiLords,
    functionalBenefics: trineLords,
    functionalMalefics,
  };
}
