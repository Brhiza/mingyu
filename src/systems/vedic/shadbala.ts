import type { IngressLords } from './ingress-lords';
import { detectGrahaYuddha, type GrahaYuddhaPair } from './analysis';
import shadbalaData from './shadbala-tables.json';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { localSolarDayNumber, solarArcPartition, solarDayNightArc } from '../astrology/planetary-hour';
import { WEEKDAY_PLANET_RULERS as WEEKDAY_LORDS, CHALDEAN_PLANET_ORDER as HORA_ORDER } from '../astrology/constants';
import { jdnToUtcMidnight } from '../shared/julian-day';
import type { CivilTimeZoneInput } from '../shared/civil-time';
import { normalizeDegrees as mod, shortestArcDegrees as distance, zodiacSignIndex as signOf } from '../astronomy/circle-math';
import { ASHTAKAVARGA_PLANETS, type AshtakavargaPlanet as Planet } from './ashtakavarga';
import { GRAHA_DIGNITY_RULES, isMoolatrikona, RASHIS } from './constants';
import { vargaSignIndex } from './vargas';
import {
  calculateBhavaBala as computeBhavaBala,
  type BhavaBalaEntry,
  type BhavaDigCategory,
} from './bhava-bala';

export type { BhavaBalaEntry, BhavaDigCategory };

const PLANETS = ASHTAKAVARGA_PLANETS;
export const SHADBALA_MINIMUM_VIRUPAS: Readonly<Record<Planet, number>> = shadbalaData.SHADBALA_MINIMUM_VIRUPAS as Readonly<Record<Planet, number>>;

const VARGA_DIGNITY_STRENGTH = [2, 4, 10, 15, 20] as const;
const NATURAL_ORDER = ['saturn', 'mars', 'mercury', 'jupiter', 'venus', 'moon', 'sun'] as const;
const MEAN_DAILY_MOTION = shadbalaData.MEAN_DAILY_MOTION;
export const SHADBALA_VERSION = 'bphs-seven-grahas-v3' as const;
// BPHS 27.4 assigns male, neuter and female planets to decanates 1–3.
const DREKKANA = shadbalaData.DREKKANA;

const NATURAL_FRIENDS: Record<Planet, readonly Planet[]> = shadbalaData.NATURAL_FRIENDS as Record<Planet, readonly Planet[]>;
const NATURAL_ENEMIES: Record<Planet, readonly Planet[]> = shadbalaData.NATURAL_ENEMIES as Record<Planet, readonly Planet[]>;

interface PlanetPosition {
  lon: number;
  speed: number;
  dec: number;
  lat?: number;
}

export interface ShadbalaInput {
  planets: Readonly<Record<Planet, PlanetPosition>>;
  navamshaSigns: Readonly<Record<Planet, number>>;
  ascendant: number;
  midheaven: number;
  julianDay: number;
  latitude?: number;
  longitude: number;
  apparentSolarHour: number;
  zone?: CivilTimeZoneInput;
  nodes: { rahu: number; ketu: number };
  moonLatitude: number;
  solarArc?: { sunrise?: number | null; start: number; end: number; isDay: boolean } | null;
  /** Confirmed contact window at birth; null is an assessed non-eclipse. */
  eclipseAtBirth?: 'solar' | 'lunar' | null;
  /** 可选：恒星黄道太阳入宫法（Sankranti）月主与年主。 */
  sankrantiLords?: IngressLords;
}

const COVERAGE = shadbalaData.COVERAGE;

function clamp60(value: number): number {
  return Math.max(0, Math.min(60, value));
}

function positionalStrength(key: Planet, lon: number, sign: number, d9: number, signs: Record<Planet, number>, ascSign: number) {
  const rule = GRAHA_DIGNITY_RULES[key];
  const degree = lon % 30;
  const dignityStrength = (placement: number) => {
    const lord = RASHIS[placement].lord;
    if (lord === key) return 30;
    const separation = mod(signs[lord] - sign, 12);
    const temporary = (separation >= 1 && separation <= 3) || separation >= 9 ? 1 : -1;
    const natural = NATURAL_FRIENDS[key].includes(lord) ? 1 : NATURAL_ENEMIES[key].includes(lord) ? -1 : 0;
    return VARGA_DIGNITY_STRENGTH[natural + temporary + 2];
  };
  const saptavargajaByVarga = {
    d1: isMoolatrikona(key, sign, degree) ? 45 : dignityStrength(sign),
    d2: dignityStrength(vargaSignIndex(lon, 2)),
    d3: dignityStrength(vargaSignIndex(lon, 3)),
    d7: dignityStrength(vargaSignIndex(lon, 7)),
    d9: dignityStrength(d9),
    d12: dignityStrength(vargaSignIndex(lon, 12)),
    d30: dignityStrength(vargaSignIndex(lon, 30)),
  };
  const saptavargaja = Object.values(saptavargajaByVarga).reduce((sum, value) => sum + value, 0);
  const evenSign = key === 'moon' || key === 'venus' ? 1 : 0;
  return {
    sthana: {
      uchcha: distance(lon, rule.debilitation.sign * 30 + rule.debilitation.deepDeg!) / 3,
      saptavargaja,
      ojhayugma: 15 * (Number(sign % 2 === evenSign) + Number(d9 % 2 === evenSign)),
      kendradi: [60, 30, 15][mod(sign - ascSign, 12) % 3],
      drekkana: Math.floor(degree / 10) === (DREKKANA)[key] ? 15 : 0,
    },
    saptavargajaByVarga,
  };
}

// BPHS 26 grades the directed aspect between sign distances; the special
// aspects add their extra virupas strictly inside each 30° target house zone.
export function aspectVirupas(angle: number, special: readonly number[]): number {
  const a = mod(angle, 360);
  let ordinary = 0;
  if (a >= 300 || a < 30) ordinary = 0;
  else if (a >= 180) ordinary = (300 - a) / 2;
  else if (a >= 150) ordinary = (a - 150) * 2;
  else if (a >= 120) ordinary = 150 - a;
  else if (a >= 90) ordinary = 45 - (a - 90) / 2;
  else if (a >= 60) ordinary = a - 45;
  else ordinary = (a - 30) / 2;

  let strength = ordinary;
  for (const order of special) {
    const start = (order - 1) * 30;
    const end = order * 30;
    if (a < start || a >= end) continue;
    if (order === 3 || order === 10) strength += 45;
    else if (order === 4 || order === 8) strength += 15;
    else if (order === 5 || order === 9) strength += 30;
  }
  return clamp60(strength);
}

function timeLords({ julianDay, longitude, solarArc, zone, sankrantiLords }: ShadbalaInput) {
  const localDay = julianDay + 0.5 + longitude / 360 - 6 / 24;
  const sunrise = solarArc?.sunrise !== undefined ? (solarArc.sunrise ?? undefined) : (solarArc?.isDay ? solarArc.start : undefined);
  const day = sunrise === undefined ? localDay : localSolarDayNumber(sunrise, longitude, zone);
  const vara = WEEKDAY_LORDS[mod(Math.floor(day) + 1, 7)];
  const date = new Date(jdnToUtcMidnight(Math.floor(day)));
  const firstWeekday = mod(date.getUTCDay() - date.getUTCDate() + 1, 7);
  date.setUTCMonth(0, 1);
  const hour = solarArc && sunrise !== undefined
    ? (solarArc.isDay ? 0 : 12) + solarArcPartition(julianDay, solarArc, 12).index
    : Math.floor(mod(localDay, 1) * 24);
  const hora = HORA_ORDER[(HORA_ORDER.indexOf(vara) + hour) % 7];
  return {
    vara,
    hora,
    masa: sankrantiLords?.masa ?? WEEKDAY_LORDS[firstWeekday],
    varsha: sankrantiLords?.varsha ?? WEEKDAY_LORDS[date.getUTCDay()],
  };
}

// BPHS 27.12: three daylight lords followed by three night lords.
const TRIBHAGA_LORDS = ['mercury', 'sun', 'saturn', 'moon', 'venus', 'mars'] as const;

function tribhagaSegment({ julianDay, solarArc, apparentSolarHour }: ShadbalaInput) {
  const lordAt = (index: number) => TRIBHAGA_LORDS[index];
  if (solarArc && julianDay >= solarArc.start && julianDay < solarArc.end) {
    const third = solarArcPartition(julianDay, solarArc, 3).index;
    return { lord: lordAt((solarArc.isDay ? 0 : 3) + third), basis: 'apparent-sunrise-sunset-arc' as const };
  }
  const third = Math.floor(mod(apparentSolarHour - 6, 24) / 4);
  return { lord: lordAt(third), basis: 'fixed-apparent-solar-06-18-fallback' as const };
}

function meanObliquityDegrees(julianDay: number): number {
  const t = (julianDay - 2451545.0) / 36525;
  return 23.43929111 - (46.8150 * t + 0.00059 * t * t - 0.001813 * t * t * t) / 3600;
}

function temporalStrength(key: Planet, dec: number, apparentSolarHour: number, phaseBala: number, benefic: boolean,
  lords: ReturnType<typeof timeLords>, tribhagaLord: Planet, obliquityDegrees: number) {
  const diurnal = clamp60(60 - 5 * Math.abs(apparentSolarHour - 12));
  const hemisphere = key === 'moon' || key === 'saturn' ? -dec : key === 'mercury' ? Math.abs(dec) : dec;
  return {
    natonnata: key === 'mercury' ? 60 : key === 'moon' || key === 'mars' || key === 'saturn' ? 60 - diurnal : diurnal,
    paksha: key === 'moon' || benefic ? phaseBala : 60 - phaseBala,
    tribhaga: key === 'jupiter' || key === tribhagaLord ? 60 : 0,
    vara: key === lords.vara ? 45 : 0,
    hora: key === lords.hora ? 60 : 0,
    masa: key === lords.masa ? 30 : 0,
    varsha: key === lords.varsha ? 15 : 0,
    ayana: clamp60(30 + 30 * hemisphere / obliquityDegrees),
  };
}

export type ChestaGati = 'vakra' | 'anuvakra' | 'vikala' | 'mandatara' | 'manda' | 'sama' | 'chara' | 'atichara';

/** BPHS 27 见距（Chesta Kendra）：按行星与太阳经度差折算 0–180° 及 0–60 Virupas。 */
export function computeChestaKendra(key: Planet, lon: number, sunLon: number) {
  if (key === 'sun' || key === 'moon') {
    const kendraDeg = key === 'moon' ? distance(lon, sunLon) : 0;
    return { kendraDeg, virupas: kendraDeg / 3 };
  }
  const kendraDeg = distance(lon, sunLon);
  return { kendraDeg, virupas: kendraDeg / 3 };
}

// BPHS Ch.27 v.21–25: fixed Chesta Bala virupas for the eight motion states (Ashtagati).
const CHESTA_GATI_VIRUPAS: Readonly<Record<ChestaGati, number>> = {
  vakra: 60,
  anuvakra: 30,
  vikala: 15,
  manda: 30,
  mandatara: 15,
  sama: 7.5,
  chara: 45,
  atichara: 30,
};

function motionalStrength(key: Planet, speed: number, kala: ReturnType<typeof temporalStrength>) {
  if (key === 'sun') return { state: 'ayana', gati: 'sama' as ChestaGati, virupas: kala.ayana } as const;
  if (key === 'moon') return { state: 'paksha', gati: 'sama' as ChestaGati, virupas: kala.paksha } as const;
  const ratio = Math.abs(speed) / MEAN_DAILY_MOTION[key];
  const stationaryRatio = 0.05;
  if (ratio <= stationaryRatio) return { state: 'stationary', gati: 'vikala' as ChestaGati, virupas: CHESTA_GATI_VIRUPAS.vikala } as const;
  if (speed < 0) {
    const gati: ChestaGati = ratio < 0.4 ? 'anuvakra' : 'vakra';
    return { state: 'retrograde', gati, virupas: CHESTA_GATI_VIRUPAS[gati] } as const;
  }
  const gati: ChestaGati = ratio < 0.45 ? 'mandatara'
    : ratio < 0.85 ? 'manda'
      : ratio <= 1.15 ? 'sama'
        : ratio <= 1.5 ? 'chara'
          : 'atichara';
  return { state: 'direct', gati, virupas: CHESTA_GATI_VIRUPAS[gati] } as const;
}

type YuddhaPlanet = GrahaYuddhaPair['winner'];
const BIMBA_DIAMETERS: Readonly<Record<YuddhaPlanet, number>> = {
  mars: 9.4,
  mercury: 6.6,
  jupiter: 190.4,
  venus: 16.6,
  saturn: 158.0,
};

export interface YuddhaBalaTransfer extends GrahaYuddhaPair {
  transferVirupas: number;
}

/** 计算十二宫力量（Bhava Bala = Bhavadhipati + Bhava Digbala + Bhava Drishti Bala）。 */
export function calculateBhavaBala(input: {
  ascendant: number;
  planets: Readonly<Record<Planet, PlanetPosition>>;
  grahaTotalVirupas: Readonly<Record<Planet, number>>;
  benefic: Readonly<Record<Planet, boolean>>;
}) {
  return computeBhavaBala(input, aspectVirupas);
}

function syzygyNodeProximity(input: ShadbalaInput) {
  const { sun, moon } = input.planets;
  const solar = distance(sun.lon, moon.lon) <= 1.5 && Math.abs(input.moonLatitude) <= 1.5;
  const lunar = distance(sun.lon + 180, moon.lon) <= 1.5 && Math.abs(input.moonLatitude) <= 1.5;
  if (!solar && !lunar) return null;
  const node = distance(moon.lon, input.nodes.rahu) <= distance(moon.lon, input.nodes.ketu) ? 'rahu' : 'ketu';
  if (distance(moon.lon, input.nodes[node]) > 18) return null;
  return { kind: solar ? 'solar' : 'lunar', node } as const;
}

export function calculateShadbala(input: ShadbalaInput) {
  const resolvedSolarArc = input.solarArc !== undefined
    ? input.solarArc
    : (input.latitude !== undefined && Number.isFinite(input.latitude) && Math.abs(input.latitude) < 89 && Number.isFinite(input.longitude)
      ? solarDayNightArc(embeddedEphemeris, input.julianDay, input.latitude, input.longitude)
      : undefined);
  const effectiveInput = resolvedSolarArc === input.solarArc ? input : { ...input, solarArc: resolvedSolarArc };
  const { planets, ascendant, midheaven, navamshaSigns } = effectiveInput;
  const signs = Object.fromEntries(PLANETS.map((key) => [key, signOf(planets[key].lon)])) as Record<Planet, number>;
  const ascSign = signOf(ascendant);
  const elongation = mod(planets.moon.lon - planets.sun.lon, 360);
  const waxing = elongation >= 0 && elongation < 180;
  // Bright Moon (72°–288° elongation around Full Moon) acts as a natural benefic, independent of waxing/waning.
  const moonBenefic = elongation >= 72 && elongation <= 288;
  const phaseBala = Math.min(elongation, 360 - elongation) / 3;
  const nodeProximity = syzygyNodeProximity(input);
  const nearestNode = distance(planets.moon.lon, input.nodes.rahu) <= distance(planets.moon.lon, input.nodes.ketu) ? 'rahu' : 'ketu';
  // The chart supplies an ephemeris contact check. Coordinate-only callers can
  // identify exact central alignment, or supply an explicit contact assessment.
  const exactAlignment = input.moonLatitude === 0 &&
    (distance(planets.sun.lon, planets.moon.lon) === 0 || distance(planets.sun.lon + 180, planets.moon.lon) === 0);
  const eclipseKind = (input.eclipseAtBirth === undefined && exactAlignment)
    ? nodeProximity?.kind : input.eclipseAtBirth;
  const eclipse = eclipseKind ? { kind: eclipseKind, node: nearestNode } : null;
  const maleficMercury = signs.mercury === signs.sun || signs.mercury === signs.mars ||
    signs.mercury === signs.saturn || (!moonBenefic && signs.mercury === signs.moon) ||
    (nodeProximity !== null && signs.mercury === signOf(input.nodes[nodeProximity.node]));
  const benefic = { sun: false, moon: moonBenefic, mars: false, mercury: !maleficMercury, jupiter: true, venus: true, saturn: false };
  const strongestAngle = {
    sun: midheaven, moon: midheaven + 180, mars: midheaven, mercury: ascendant,
    jupiter: ascendant, venus: midheaven + 180, saturn: ascendant + 180,
  };
  const lords = timeLords(effectiveInput);
  const tribhaga = tribhagaSegment(effectiveInput);

  const obliquityDegrees = meanObliquityDegrees(input.julianDay);

  const preliminary = PLANETS.map((key) => {
    const { lon, dec, speed } = planets[key];
    const { sthana, saptavargajaByVarga } = positionalStrength(key, mod(lon, 360), signs[key], navamshaSigns[key], signs, ascSign);
    const kala = temporalStrength(key, dec, input.apparentSolarHour, phaseBala, benefic[key], lords, tribhaga.lord, obliquityDegrees);
    const chesta = motionalStrength(key, speed, kala);
    const chestaKendra = computeChestaKendra(key, lon, planets.sun.lon);
    const eclipsed = Boolean(
      eclipse &&
        ((key === 'sun' && eclipse.kind === 'solar') || (key === 'moon' && eclipse.kind === 'lunar')),
    );
    const nodeAspect = nodeProximity
      ? aspectVirupas(mod(lon - input.nodes[nodeProximity.node], 360), GRAHA_DIGNITY_RULES[nodeProximity.node].specialAspects) / 4 : 0;
    const drik = PLANETS.reduce((sum, from) => {
      if (from === key) return sum;
      const angle = mod(lon - planets[from].lon, 360);
      const weight = benefic[from] ? 0.25 : -0.25;
      return sum + aspectVirupas(angle, GRAHA_DIGNITY_RULES[from].specialAspects) * weight;
    }, -nodeAspect - (eclipsed ? 15 : 0));
    const sthanaTotal = sthana.uchcha + sthana.saptavargaja + sthana.ojhayugma + sthana.kendradi + sthana.drekkana;
    const dig = 60 - distance(lon, strongestAngle[key]) / 3;
    const kalaTotal = kala.natonnata + kala.paksha + kala.tribhaga + kala.vara + kala.hora + kala.masa + kala.varsha + kala.ayana;
    const naisargika = (NATURAL_ORDER.indexOf(key) + 1) * 60 / 7;
    return {
      key,
      sthana,
      saptavargajaByVarga,
      kala,
      chesta,
      chestaKendra,
      prelimSum: sthanaTotal + dig + kalaTotal + chesta.virupas,
      baseComponents: {
        sthana: sthanaTotal,
        dig,
        kala: kalaTotal,
        chesta: chesta.virupas,
        naisargika,
        drik,
      },
    };
  });

  const prelimByKey = Object.fromEntries(preliminary.map((entry) => [entry.key, entry.prelimSum])) as Record<Planet, number>;
  const yuddhaDelta = Object.fromEntries(PLANETS.map((key) => [key, 0])) as Record<Planet, number>;
  const yuddhaWars: YuddhaBalaTransfer[] = detectGrahaYuddha(planets).map((event) => {
    const { winner, loser } = event;
    const bimbaDiff = Math.abs(BIMBA_DIAMETERS[winner] - BIMBA_DIAMETERS[loser]);
    const transferVirupas = bimbaDiff > 0 ? Math.abs(prelimByKey[winner] - prelimByKey[loser]) / bimbaDiff : 0;
    yuddhaDelta[winner] += transferVirupas;
    yuddhaDelta[loser] -= transferVirupas;
    return { ...event, transferVirupas };
  });

  const ranking = preliminary.map((entry) => {
    const components = {
      ...entry.baseComponents,
      yuddha: yuddhaDelta[entry.key],
    };
    const totalVirupas = Object.values(components).reduce((sum, value) => sum + value, 0);
    const minimumVirupas = SHADBALA_MINIMUM_VIRUPAS[entry.key];
    return {
      key: entry.key,
      components,
      details: {
        sthana: entry.sthana,
        saptavargajaByVarga: entry.saptavargajaByVarga,
        kala: entry.kala,
        motion: entry.chesta.state,
        gati: entry.chesta.gati,
        chestaKendraDeg: Number(entry.chestaKendra.kendraDeg.toFixed(4)),
        chestaKendraVirupas: Number(entry.chestaKendra.virupas.toFixed(4)),
      },
      totalVirupas,
      totalRupas: totalVirupas / 60,
      minimumVirupas,
      meetsMinimum: totalVirupas >= minimumVirupas,
    };
  }).sort((a, b) => b.totalVirupas - a.totalVirupas)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));

  const grahaTotalVirupas = Object.fromEntries(ranking.map((entry) => [entry.key, entry.totalVirupas])) as Record<Planet, number>;
  const bhavaBala = calculateBhavaBala({ ascendant, planets, grahaTotalVirupas, benefic });

  const tribhagaCoverage = tribhaga.basis === 'apparent-sunrise-sunset-arc'
    ? '昼夜三分按当地实际日出日落弧长，采用含标准折射与太阳半径的上缘地平线。'
    : '当地日出日落弧未判定（如极昼、极夜或缺少弧段资料）。昼夜三分回退至视太阳时 06:00/18:00 近似。';
  return {
    shadbalaVersion: SHADBALA_VERSION,
    drekkanaVersion: 'bphs-sex-order-v2' as const,
    coverage: [
      COVERAGE[0],
      '宫位力用整宫，方向力用实际升降点与天顶天底。日主与时主按实际日出日落推算，无昼夜弧时按均太阳时 06:00 开日，年、月主星优先取恒星黄道太阳入宫（Sankranti）主星，缺省回退公历首日主星。',
      COVERAGE[2], COVERAGE[3],
      'Drekkana 按男、中性、女曜顺序对应每座第一、第二、第三个 10°；提供行星战争力差转移（Yuddha Bala，含黄纬输入时生效）与十二宫力量（Bhava Bala）。',
      tribhagaCoverage,
    ],
    lords,
    ...(input.sankrantiLords ? { sankrantiLords: input.sankrantiLords } : {}),
    tribhaga,
    phase: { waxing, moonBenefic, elongation, mercuryBenefic: benefic.mercury, eclipse, nodeProximity,
      eclipseBasis: input.eclipseAtBirth === undefined ? 'exact-coordinate-alignment-only' as const : 'global-ephemeris-contacts' as const },
    yuddhaWars,
    bhavaBala,
    ranking,
    strongest: ranking[0].key,
    weakest: ranking[ranking.length - 1].key,
  };
}
