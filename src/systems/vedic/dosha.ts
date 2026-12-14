import { oppositeSiderealLongitude } from './nakshatra';
import doshaData from './dosha-tables.json';
import { normalizeDegrees as normalizeDeg, shortestArcDegrees, zodiacSignIndex as signOf } from '../astronomy/circle-math';
import { timestampToJulianDay } from '../astronomy/ephemeris';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import type { Zodiac } from 'caelus';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { ASHTAKAVARGA_PLANETS, type calculateAshtakavarga } from './ashtakavarga';
import { GRAHA_DIGNITY_RULES, GRAHA_NAMES, KENDRAS, RASHIS, type GrahaKey, type NodeModel } from './constants';
import { normalizeVedicReferenceTime } from './ephemeris-range';

type NatalGrahas = Record<GrahaKey, { signIndex: number; lon: number; isCombust?: boolean }>;

const MANGALIK_WEIGHTS: Readonly<Partial<Record<number, number>>> = doshaData.MANGALIK_WEIGHTS as Readonly<Partial<Record<number, number>>>;
const MARS_HOUSE_EXEMPTIONS: Readonly<Partial<Record<number, readonly number[]>>> = doshaData.MARS_HOUSE_EXEMPTIONS as Readonly<Partial<Record<number, readonly number[]>>>;
const JUPITER_ASPECTS = [1, 5, 7, 9];
const SATURN_ASPECTS = [1, 3, 7, 10];
export function vedicDoubleTransit(signIndex: number, saturnSign: number, jupiterSign: number) {
  const aspectFromSaturn = relativeHouse(signIndex, saturnSign);
  const aspectFromJupiter = relativeHouse(signIndex, jupiterSign);
  return { signIndex, aspectFromSaturn, aspectFromJupiter,
    active: SATURN_ASPECTS.includes(aspectFromSaturn) && JUPITER_ASPECTS.includes(aspectFromJupiter) };
}
const SATURN_VEDHA: Readonly<Partial<Record<number, number>>> = doshaData.SATURN_VEDHA as Readonly<Partial<Record<number, number>>>;
const SATURN_BENEFIC_HOUSES = [3, 6, 11];

/** 双重过境指两星各自照到同一目标，不要求木土彼此同宫或对望。 */
export function vedicDoubleTransitEvidence({ doubleTransitTargets: targets }: ReturnType<typeof evaluateGochara>['dasha']) {
  return targets ? [
    ...(targets.maha?.active ? [`大运主星${GRAHA_NAMES[targets.maha.lord].zh}`] : []),
    ...(targets.antar?.active ? [`分运主星${GRAHA_NAMES[targets.antar.lord].zh}`] : []),
    ...targets.houses.filter(({ active }) => active).map(({ house }) => `本命第${house}宫`),
  ] : [];
}

export const MANGALIK_SEVERITY_LABELS = doshaData.MANGALIK_SEVERITY_LABELS;
type ManglikSeverity = keyof typeof MANGALIK_SEVERITY_LABELS;
type ManglikExemption = Readonly<{ id: string; label: string; effect: 'cancelled' | 'mitigated' }>;

const MANGALIK_EXEMPTIONS = doshaData.MANGALIK_EXEMPTIONS;

export interface ManglikResult {
  hits: { from: 'lagna' | 'moon' | 'venus'; house: number; weight: number }[];
  hitCount: number;
  weight: number;
  rawManglik: boolean;
  rawSeverity: Exclude<ManglikSeverity, 'cancelled' | 'mitigated'>;
  effectiveSeverity: ManglikSeverity;
  exemptions: ManglikExemption[];
}

export function evaluateManglikMatch(p1?: ManglikResult, p2?: ManglikResult) {
  const p1Unresolved = Boolean(p1?.rawManglik && p1.effectiveSeverity !== 'cancelled');
  const p2Unresolved = Boolean(p2?.rawManglik && p2.effectiveSeverity !== 'cancelled');
  const mutual_manglik_cancellation = p1Unresolved && p2Unresolved;
  const hasUnresolvedManglik = p1Unresolved !== p2Unresolved;
  const manglikSummary = mutual_manglik_cancellation
    ? '双方均有未豁免的火星煞，依双盘规则互抵。'
    : hasUnresolvedManglik ? `第${p1Unresolved ? '一' : '二'}方火星煞未获豁免，也未形成双盘互抵。`
      : '双方均无待抵消的火星煞。';
  return { mutual_manglik_cancellation, hasUnresolvedManglik, manglikSummary };
}

export function relativeHouse(sign: number, fromSign: number): number {
  return (sign - fromSign + 12) % 12 + 1;
}

export function evaluateManglik(grahas: NatalGrahas, lagnaSign: number, includeHouse2: boolean): ManglikResult {
  const { mars, moon, venus, jupiter, saturn } = grahas;
  const marsSign = mars.signIndex;
  const refs = { lagna: lagnaSign, moon: moon.signIndex, venus: venus.signIndex };
  const houses = {
    lagna: relativeHouse(marsSign, refs.lagna),
    moon: relativeHouse(marsSign, refs.moon),
    venus: relativeHouse(marsSign, refs.venus),
  };
  const hits: ManglikResult['hits'] = [];
  for (const from of ['lagna', 'moon', 'venus'] as const) {
    const house = houses[from];
    const weight = MANGALIK_WEIGHTS[house];
    if (weight !== undefined && (includeHouse2 || house !== 2)) hits.push({ from, house, weight });
  }

  const hitCount = hits.length;
  const rawManglik = hitCount > 0;
  const rawSeverity = !rawManglik ? 'none'
    : hitCount >= 2 || [7, 8].includes(houses.lagna) ? 'high'
      : hits.some((hit) => hit.from !== 'venus' && hit.house !== 2) ? 'medium' : 'low';

  const exemptions: ManglikExemption[] = [];
  if (rawManglik) {
    const hasHouseExemption = (hit: ManglikResult['hits'][number]) => MARS_HOUSE_EXEMPTIONS[hit.house]?.includes(marsSign);
    const conditions: Record<keyof typeof MANGALIK_EXEMPTIONS, boolean> = {
      mars_own_or_exalted: [0, 7, 9].includes(marsSign),
      mars_friendly_or_special_signs: [4, 8, 11].includes(marsSign)
        || hits.some(hasHouseExemption),
      jupiter_aspect_or_conjunct: JUPITER_ASPECTS.includes(relativeHouse(marsSign, jupiter.signIndex)),
      venus_aspect_or_conjunct: [1, 7].includes(relativeHouse(marsSign, venus.signIndex))
        || ([1, 7].includes(relativeHouse(venus.signIndex, lagnaSign)) && !venus.isCombust
          && (GRAHA_DIGNITY_RULES.venus.ownSigns.includes(venus.signIndex)
            || venus.signIndex === GRAHA_DIGNITY_RULES.venus.exaltation.sign)),
      mars_is_yogakaraka_or_lagna_lord: [3, 4, 0, 7].includes(lagnaSign),
      strong_benefics_in_kendra_or_moon: KENDRAS.includes(relativeHouse(jupiter.signIndex, moon.signIndex)),
      saturn_aspect_on_mars: SATURN_ASPECTS.includes(relativeHouse(marsSign, saturn.signIndex))
        || SATURN_ASPECTS.includes(relativeHouse((lagnaSign + 6) % 12, saturn.signIndex)),
    };
    for (const id of Object.keys(conditions) as (keyof typeof conditions)[]) {
      if (!conditions[id]) continue;
      const strict = id === 'mars_own_or_exalted'
        || (id === 'mars_friendly_or_special_signs' && hits.every(hasHouseExemption));
      exemptions.push({ id, label: MANGALIK_EXEMPTIONS[id], effect: strict ? 'cancelled' : 'mitigated' });
    }
  }

  return {
    hits,
    hitCount,
    weight: hits.reduce((sum, hit) => sum + hit.weight, 0),
    rawManglik,
    rawSeverity,
    effectiveSeverity: exemptions.some(({ effect }) => effect === 'cancelled') ? 'cancelled'
      : exemptions.length ? 'mitigated' : rawSeverity,
    exemptions,
  };
}

export const KALA_SARPA_NAMES = doshaData.KALA_SARPA_NAMES as readonly string[];

const KALA_SARPA_ZH_NAMES = doshaData.KALA_SARPA_ZH_NAMES as readonly string[];

export const KALA_SARPA_STATUS_LABELS = doshaData.KALA_SARPA_STATUS_LABELS;

export function evaluateKalaSarpa(
  longitudes: Record<(typeof ASHTAKAVARGA_PLANETS)[number] | 'rahu', number>,
  lagnaSign: number,
  conjunctionOrbDeg = 1,
  axisEpsilonDeg = 1e-6,
) {
  const rahuLon = normalizeDeg(longitudes.rahu);
  const rahuHouse = relativeHouse(signOf(rahuLon), lagnaSign);
  const ketuHouse = (rahuHouse + 5) % 12 + 1;
  const deltas = ASHTAKAVARGA_PLANETS.map((planet) => {
    const delta = normalizeDeg(longitudes[planet] - rahuLon);
    const axisDistance = Math.min(shortestArcDegrees(delta, 0), Math.abs(delta - 180));
    return { planet, delta, axisDistance };
  });
  const axisConjunctPlanets = deltas
    .filter(({ axisDistance }) => axisDistance <= conjunctionOrbDeg)
    .map(({ planet }) => planet);
  // 精确在轴上的星计入两侧。容许度只标记合轴，保留行星实际所在的弧段。
  const outsideRahuToKetu = deltas.filter(({ delta, axisDistance }) => axisDistance > axisEpsilonDeg && delta > 180);
  const outsideKetuToRahu = deltas.filter(({ delta, axisDistance }) => axisDistance > axisEpsilonDeg && delta < 180);
  const rahuToKetu = outsideRahuToKetu.length <= outsideKetuToRahu.length;
  const outside = rahuToKetu ? outsideRahuToKetu : outsideKetuToRahu;
  const status = outside.length === 0 ? (axisConjunctPlanets.length ? 'full_with_conjunction' : 'full_strict')
    : outside.length === 1 ? 'partial' : 'none';

  return {
    status,
    direction: status === 'none' ? null : rahuToKetu ? 'anuloma_rahu_to_ketu' : 'viloma_ketu_to_rahu',
    typeName: status === 'none' ? null : KALA_SARPA_NAMES[rahuHouse - 1],
    typeNameZh: status === 'none' ? null : KALA_SARPA_ZH_NAMES[rahuHouse - 1],
    rahuHouse,
    ketuHouse,
    outsidePlanets: status === 'partial' ? outside.map(({ planet }) => planet) : [],
    axisConjunctPlanets,
  } as const;
}

export function evaluateVedicDoshas(grahas: NatalGrahas, lagnaSign: number, includeHouse2 = true, partnerManglik?: ManglikResult) {
  const manglik = evaluateManglik(grahas, lagnaSign, includeHouse2);
  return {
    manglik,
    kalaSarpa: evaluateKalaSarpa({
      sun: grahas.sun.lon, moon: grahas.moon.lon, mars: grahas.mars.lon, mercury: grahas.mercury.lon,
      jupiter: grahas.jupiter.lon, venus: grahas.venus.lon, saturn: grahas.saturn.lon, rahu: grahas.rahu.lon,
    }, lagnaSign),
    ...(partnerManglik ? { manglikMatch: evaluateManglikMatch(manglik, partnerManglik) } : {}),
  };
}

const SADE_SATI_PHASES = { 12: 'rising', 1: 'peak', 2: 'setting' } as const;
const DHAIYA_TYPES = { 4: 'kantaka_shani', 8: 'ashtama_shani' } as const;
const ALL_GRAHAS: readonly GrahaKey[] = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'];
export const GOCHARA_VEDHA_TABLES = doshaData.GOCHARA_VEDHA_TABLES as Readonly<Record<GrahaKey, Readonly<Partial<Record<number, number>>>>>;
export const VEDHA_MUTUAL_EXEMPTIONS: Readonly<Record<GrahaKey, readonly GrahaKey[]>> = {
  sun: ['saturn', 'moon'],
  moon: ['sun', 'mercury'],
  mars: [],
  mercury: ['moon'],
  jupiter: [],
  venus: [],
  saturn: ['sun'],
  rahu: ['ketu'],
  ketu: ['rahu'],
};

export interface GocharaGrahaTransit {
  key: GrahaKey;
  zhName: string;
  lon: number;
  signIndex: number;
  signZh: string;
  houseFromMoon: number;
  houseFromLagna: number;
  beneficHousesFromMoon: readonly number[];
  isBeneficFromMoon: boolean;
  vedhaHouse: number | null;
  vedhaActive: boolean;
  vedhaPlanets: GrahaKey[];
  exemptPlanets: readonly GrahaKey[];
  outlook: 'benefic' | 'mixed' | 'challenging';
  effectiveOutlook: 'benefic' | 'mixed' | 'challenging';
  bavBindus?: number;
  savBindus?: number;
  weight?: 'supportive' | 'neutral' | 'weak';
}

export const SADE_SATI_LABELS = doshaData.SADE_SATI_LABELS;
export const DHAIYA_LABELS = doshaData.DHAIYA_LABELS;
export const TRANSIT_OUTLOOK_LABELS = doshaData.TRANSIT_OUTLOOK_LABELS;
export const TRANSIT_WEIGHT_LABELS = doshaData.TRANSIT_WEIGHT_LABELS;

export function evaluateGochara(
  grahas: NatalGrahas,
  lagnaSign: number,
  ashtakavarga: ReturnType<typeof calculateAshtakavarga>,
  options: { referenceTime?: string; currentTime?: string; zodiac?: Zodiac; nodeModel?: NodeModel; dashaLord?: GrahaKey | null; antarKey?: GrahaKey | null } = {},
) {
  const referenceTime = normalizeVedicReferenceTime(
    options.referenceTime ?? options.currentTime ?? Date.now()
  );
  const targetJd = timestampToJulianDay(parseIsoTimestamp(referenceTime));
  const zodiac = options.zodiac ?? 'sidereal:lahiri';
  const moonSign = grahas.moon.signIndex;
  const node = options.nodeModel === 'mean' ? 'mean_node' : 'true_node';
  const rahuLon = embeddedEphemeris.longitude(node, targetJd, { zodiac });
  const transitLongitudes: Partial<Record<GrahaKey, number>> = { rahu: rahuLon, ketu: oppositeSiderealLongitude(rahuLon) };
  const transitLon = (body: GrahaKey) => transitLongitudes[body] ??= embeddedEphemeris.longitude(body, targetJd, { zodiac });

  const describeTransit = (planet: 'saturn' | 'jupiter') => {
    const lon = transitLon(planet);
    const signIndex = signOf(lon);
    const bavBindus = ashtakavarga.bavBySign[planet][signIndex];
    const savBindus = ashtakavarga.savBySign[signIndex];
    const weight = bavBindus <= 2 ? 'weak' : bavBindus >= 4 && savBindus >= 28 ? 'supportive' : 'neutral';
    return {
      lon, signIndex, signZh: RASHIS[signIndex].zhCN,
      houseFromMoon: relativeHouse(signIndex, moonSign),
      houseFromLagna: relativeHouse(signIndex, lagnaSign),
      bavBindus, savBindus, weight,
    } as const;
  };
  const transitSign = (body: GrahaKey) => signOf(transitLon(body));
  const transitMoonHouse = (body: GrahaKey) => relativeHouse(transitSign(body), moonSign);

  const saturn = describeTransit('saturn');
  const jupiter = describeTransit('jupiter');
  const sadeSatiPhase = SADE_SATI_PHASES[saturn.houseFromMoon as keyof typeof SADE_SATI_PHASES] ?? null;
  const dhaiyaType = DHAIYA_TYPES[saturn.houseFromMoon as keyof typeof DHAIYA_TYPES] ?? null;
  const jupiterVedhaTable = GOCHARA_VEDHA_TABLES.jupiter;
  const vedhaHouse = jupiterVedhaTable[jupiter.houseFromMoon] ?? null;
  const vedhaPlanets = vedhaHouse === null ? [] : ALL_GRAHAS
    .filter((planet) => planet !== 'jupiter' && !VEDHA_MUTUAL_EXEMPTIONS.jupiter.includes(planet) && transitMoonHouse(planet) === vedhaHouse);
  const jupiterOutlook = vedhaHouse !== null ? 'benefic'
    : [6, 8, 12].includes(jupiter.houseFromMoon) ? 'challenging' : 'mixed';

  const vedhaActive = vedhaPlanets.length > 0;
  const effectiveOutlook = vedhaActive ? 'mixed' : jupiterOutlook;

  const dashaLord = options.dashaLord ?? null;
  const aspectFromJupiter = dashaLord === null ? null : relativeHouse(grahas[dashaLord].signIndex, jupiter.signIndex);
  const natalActivation = aspectFromJupiter !== null && JUPITER_ASPECTS.includes(aspectFromJupiter);
  const antarLord = options.antarKey ?? null;
  const beneficFromMoon = SATURN_BENEFIC_HOUSES.includes(saturn.houseFromMoon);
  const saturnVedhaHouse = SATURN_VEDHA[saturn.houseFromMoon] ?? null;
  const saturnVedhaPlanets = saturnVedhaHouse === null ? [] : ALL_GRAHAS
    .filter((planet) => planet !== 'saturn' && !VEDHA_MUTUAL_EXEMPTIONS.saturn.includes(planet) && transitMoonHouse(planet) === saturnVedhaHouse);

  const planets = {} as Record<GrahaKey, GocharaGrahaTransit>;
  for (const key of ALL_GRAHAS) {
    const lon = transitLon(key);
    const signIndex = signOf(lon);
    const houseFromMoon = relativeHouse(signIndex, moonSign);
    const houseFromLagna = relativeHouse(signIndex, lagnaSign);
    const table = GOCHARA_VEDHA_TABLES[key];
    const beneficHousesFromMoon = Object.keys(table).map(Number);
    const pVedhaHouse = table[houseFromMoon] ?? null;
    const isBeneficFromMoon = pVedhaHouse !== null;
    const exemptPlanets = [...VEDHA_MUTUAL_EXEMPTIONS[key]];
    const pVedhaPlanets = pVedhaHouse === null ? [] : ALL_GRAHAS
      .filter((other) => other !== key && !exemptPlanets.includes(other) && transitMoonHouse(other) === pVedhaHouse);
    const pVedhaActive = pVedhaPlanets.length > 0;
    const outlook: GocharaGrahaTransit['outlook'] = isBeneficFromMoon
      ? 'benefic'
      : [6, 8, 12].includes(houseFromMoon) ? 'challenging' : 'mixed';
    const isAshta = key !== 'rahu' && key !== 'ketu';
    const bavBindus = isAshta ? ashtakavarga.bavBySign[key][signIndex] : undefined;
    const savBindus = isAshta ? ashtakavarga.savBySign[signIndex] : undefined;
    const weight = bavBindus !== undefined && savBindus !== undefined
      ? (bavBindus <= 2 ? 'weak' : bavBindus >= 4 && savBindus >= 28 ? 'supportive' : 'neutral')
      : undefined;
    planets[key] = {
      key,
      zhName: GRAHA_NAMES[key].zh,
      lon,
      signIndex,
      signZh: RASHIS[signIndex].zhCN,
      houseFromMoon,
      houseFromLagna,
      beneficHousesFromMoon,
      isBeneficFromMoon,
      vedhaHouse: pVedhaHouse,
      vedhaActive: pVedhaActive,
      vedhaPlanets: pVedhaPlanets,
      exemptPlanets,
      outlook,
      effectiveOutlook: pVedhaActive ? 'mixed' : outlook,
      ...(bavBindus !== undefined ? { bavBindus, savBindus, weight } : {}),
    };
  }
  const activatedTarget = (signIndex: number) => vedicDoubleTransit(signIndex, saturn.signIndex, jupiter.signIndex);
  const doubleTransitTargets = {
    maha: dashaLord === null ? null : { lord: dashaLord, ...activatedTarget(grahas[dashaLord].signIndex) },
    antar: antarLord === null ? null : { lord: antarLord, ...activatedTarget(grahas[antarLord].signIndex) },
    houses: ([1, 7, 10] as const).map((house) => ({ house, ...activatedTarget((lagnaSign + house - 1) % 12) })),
  };
  const nodalPlacement = (body: 'rahu' | 'ketu') => {
    const lon = transitLon(body), signIndex = signOf(lon);
    return { lon, signIndex, houseFromMoon: relativeHouse(signIndex, moonSign), houseFromLagna: relativeHouse(signIndex, lagnaSign) };
  };
  const doubleTransit = [doubleTransitTargets.maha, doubleTransitTargets.antar, ...doubleTransitTargets.houses].some((target) => target?.active);
  const strongSupport = natalActivation && jupiterOutlook === 'benefic' && jupiter.bavBindus >= 4;
  const dashaTransitSynergy = strongSupport && !vedhaActive ? 'strong_auspicious'
    : strongSupport ? 'activated'
    : natalActivation || doubleTransit ? (vedhaActive ? 'obstructed' : 'activated') : 'none';

  return {
    referenceTime,
    saturn: {
      ...saturn, sadeSatiPhase, dhaiyaType,
      kantakaFromLagna: [1, 4, 7, 8, 10].includes(saturn.houseFromLagna),
      beneficFromMoon,
      vedhaHouse: saturnVedhaHouse, vedhaActive: saturnVedhaPlanets.length > 0, vedhaPlanets: saturnVedhaPlanets,
      vedhaKind: saturnVedhaHouse === null ? null : beneficFromMoon ? 'obstruction' : 'reverse',
    },
    jupiter: { ...jupiter, outlook: jupiterOutlook, effectiveOutlook, vedhaHouse, vedhaActive, vedhaPlanets },
    planets,
    nodes: { rahu: nodalPlacement('rahu'), ketu: nodalPlacement('ketu') },
    dasha: { lord: dashaLord, aspectFromJupiter, natalActivation, doubleTransit, dashaTransitSynergy, antarLord, doubleTransitTargets },
  } as const;
}

