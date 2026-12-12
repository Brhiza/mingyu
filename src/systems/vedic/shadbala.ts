import shadbalaData from './shadbala-tables.json';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { solarDayNightArc } from '../astrology/planetary-hour';
import { WEEKDAY_PLANET_RULERS as WEEKDAY_LORDS, CHALDEAN_PLANET_ORDER as HORA_ORDER } from '../astrology/constants';
import { julianDayToTimestamp } from '../astronomy/ephemeris';
import { createTimezoneOffsetReader, type CivilTimeZoneInput } from '../shared/civil-time';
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
  sankrantiLords?: { masa: Planet; varsha: Planet; masaIngressJd: number; varshaIngressJd: number };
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
// aspects lift the corresponding exact angle to 60 and taper to its neighbors.
export function aspectVirupas(angle: number, special: readonly number[]): number {
  let ordinary = 0;
  if (angle >= 180) ordinary = (300 - angle) / 2;
  else if (angle >= 150) ordinary = (angle - 150) * 2;
  else if (angle >= 120) ordinary = 150 - angle;
  else if (angle >= 90) ordinary = 45 - (angle - 90) / 2;
  else if (angle >= 60) ordinary = angle - 45;
  else if (angle >= 30) ordinary = (angle - 30) / 2;

  let strength = ordinary;
  for (const order of special) {
    const exact = (order - 1) * 30;
    const base = order === 3 || order === 10 ? 15 : order === 4 || order === 8 ? 45 : 30;
    strength += (60 - base) * Math.max(0, 1 - Math.abs(angle - exact) / 30);
  }
  return clamp60(strength);
}

function timeLords({ julianDay, longitude, solarArc, zone }: ShadbalaInput) {
  const localDay = julianDay + 0.5 + longitude / 360 - 6 / 24;
  const sunrise = solarArc?.sunrise !== undefined ? (solarArc.sunrise ?? undefined) : (solarArc?.isDay ? solarArc.start : undefined);
  const offsetAtSunrise = sunrise !== undefined && zone?.timeZoneId
    ? createTimezoneOffsetReader(zone.timeZoneId)(Math.round(julianDayToTimestamp(sunrise)))
    : zone?.timezone ?? longitude / 15;
  const day = sunrise === undefined ? localDay : sunrise + 0.5 + offsetAtSunrise / 24;
  const vara = WEEKDAY_LORDS[mod(Math.floor(day) + 1, 7)];
  const date = new Date((Math.floor(day) - 2_440_588) * 86_400_000);
  const firstWeekday = mod(date.getUTCDay() - date.getUTCDate() + 1, 7);
  date.setUTCMonth(0, 1);
  const hour = solarArc && sunrise !== undefined
    ? (solarArc.isDay ? 0 : 12) + Math.max(0, Math.min(11, Math.floor(12 * (julianDay - solarArc.start) / (solarArc.end - solarArc.start))))
    : Math.floor(mod(localDay, 1) * 24);
  const hora = HORA_ORDER[(HORA_ORDER.indexOf(vara) + hour) % 7];
  return { vara, hora, masa: WEEKDAY_LORDS[firstWeekday], varsha: WEEKDAY_LORDS[date.getUTCDay()] };
}

// BPHS 27.12: three daylight lords followed by three night lords.
const TRIBHAGA_LORDS = ['mercury', 'sun', 'saturn', 'moon', 'venus', 'mars'] as const;

function tribhagaSegment({ julianDay, solarArc, apparentSolarHour }: ShadbalaInput) {
  const lordAt = (index: number) => TRIBHAGA_LORDS[index];
  if (solarArc && julianDay >= solarArc.start && julianDay < solarArc.end) {
    const third = Math.min(2, Math.floor(3 * (julianDay - solarArc.start) / (solarArc.end - solarArc.start)));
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

function motionalStrength(key: Planet, speed: number, kala: ReturnType<typeof temporalStrength>) {
  if (key === 'sun') return { state: 'ayana', gati: 'sama' as ChestaGati, virupas: kala.ayana } as const;
  if (key === 'moon') return { state: 'paksha', gati: 'sama' as ChestaGati, virupas: kala.paksha } as const;
  const ratio = Math.abs(speed) / MEAN_DAILY_MOTION[key];
  const stationaryRatio = 0.05;
  if (ratio <= stationaryRatio) return { state: 'stationary', gati: 'vikala' as ChestaGati, virupas: 15 } as const;
  const movingRatio = (ratio - stationaryRatio) / (1 - stationaryRatio);
  if (speed < 0) {
    const gati: ChestaGati = ratio < 0.4 ? 'anuvakra' : 'vakra';
    return { state: 'retrograde', gati, virupas: clamp60(15 + 45 * movingRatio) } as const;
  }
  const gati: ChestaGati = ratio < 0.45 ? 'mandatara'
    : ratio < 0.85 ? 'manda'
      : ratio <= 1.15 ? 'sama'
        : ratio <= 1.5 ? 'chara'
          : 'atichara';
  return { state: 'direct', gati, virupas: clamp60(15 + 15 * movingRatio) } as const;
}

const YUDDHA_PLANETS = ['mars', 'mercury', 'jupiter', 'venus', 'saturn'] as const;
type YuddhaPlanet = (typeof YUDDHA_PLANETS)[number];
const BIMBA_DIAMETERS: Readonly<Record<YuddhaPlanet, number>> = {
  mars: 9.4,
  mercury: 6.6,
  jupiter: 190.4,
  venus: 16.6,
  saturn: 158.0,
};

export interface YuddhaBalaTransfer {
  winner: YuddhaPlanet;
  loser: YuddhaPlanet;
  separationDeg: number;
  winnerLatDeg: number;
  loserLatDeg: number;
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
    signs.mercury === signs.saturn || (!waxing && signs.mercury === signs.moon) ||
    (nodeProximity !== null && signs.mercury === signOf(input.nodes[nodeProximity.node]));
  const benefic = { sun: false, moon: waxing, mars: false, mercury: !maleficMercury, jupiter: true, venus: true, saturn: false };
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
  const yuddhaWars: YuddhaBalaTransfer[] = [];
  for (let i = 0; i < YUDDHA_PLANETS.length; i++) {
    for (let j = i + 1; j < YUDDHA_PLANETS.length; j++) {
      const aKey = YUDDHA_PLANETS[i]!;
      const bKey = YUDDHA_PLANETS[j]!;
      const a = planets[aKey];
      const b = planets[bKey];
      if (a.lat === undefined || b.lat === undefined || !Number.isFinite(a.lat) || !Number.isFinite(b.lat)) continue;
      const sep = distance(a.lon, b.lon);
      if (sep > 1.0) continue;
      const aWins = a.lat >= b.lat;
      const winner = aWins ? aKey : bKey;
      const loser = aWins ? bKey : aKey;
      const bimbaDiff = Math.abs(BIMBA_DIAMETERS[winner] - BIMBA_DIAMETERS[loser]);
      const transfer = bimbaDiff > 0 ? Math.abs(prelimByKey[winner] - prelimByKey[loser]) / bimbaDiff : 0;
      yuddhaDelta[winner] += transfer;
      yuddhaDelta[loser] -= transfer;
      yuddhaWars.push({
        winner,
        loser,
        separationDeg: Number(sep.toFixed(4)),
        winnerLatDeg: Number((aWins ? a.lat : b.lat).toFixed(4)),
        loserLatDeg: Number((aWins ? b.lat : a.lat).toFixed(4)),
        transferVirupas: Number(transfer.toFixed(4)),
      });
    }
  }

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
      '宫位力用整宫，方向力用实际升降点与天顶天底。日主与时主按实际日出日落推算，无昼夜弧时按均太阳时 06:00 开日，年、月取公历首日主星。',
      COVERAGE[2], COVERAGE[3],
      'Drekkana 按男、中性、女曜顺序对应每座第一、第二、第三个 10°；提供行星战争力差转移（Yuddha Bala，含黄纬输入时生效）与十二宫力量（Bhava Bala）。',
      tribhagaCoverage,
    ],
    lords,
    ...(input.sankrantiLords ? { sankrantiLords: input.sankrantiLords } : {}),
    tribhaga,
    phase: { waxing, elongation, mercuryBenefic: benefic.mercury, eclipse, nodeProximity,
      eclipseBasis: input.eclipseAtBirth === undefined ? 'exact-coordinate-alignment-only' as const : 'global-ephemeris-contacts' as const },
    yuddhaWars,
    bhavaBala,
    ranking,
    strongest: ranking[0].key,
    weakest: ranking[ranking.length - 1].key,
  };
}
