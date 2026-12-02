import { WEEKDAY_PLANET_RULERS as WEEKDAY_LORDS, CHALDEAN_PLANET_ORDER as HORA_ORDER } from '../astrology/constants';
import { julianDayToTimestamp } from '../astronomy/ephemeris';
import { createTimezoneOffsetReader, type CivilTimeZoneInput } from '../shared/civil-time';
import { varga } from 'caelus';
import { normalizeDegrees as mod, shortestArcDegrees as distance, zodiacSignIndex as signOf } from '../astronomy/circle-math';
import { ASHTAKAVARGA_PLANETS, type AshtakavargaPlanet as Planet } from './ashtakavarga';
import { GRAHA_DIGNITY_RULES, isMoolatrikona, RASHIS } from './constants';

const PLANETS = ASHTAKAVARGA_PLANETS;
export const SHADBALA_MINIMUM_VIRUPAS: Readonly<Record<Planet, number>> = {
  sun: 390, moon: 360, mars: 300, mercury: 420, jupiter: 390, venus: 330, saturn: 300,
};

const VARGA_DIGNITY_STRENGTH = [2, 4, 10, 15, 20] as const;
const NATURAL_ORDER = ['saturn', 'mars', 'mercury', 'jupiter', 'venus', 'moon', 'sun'] as const;
const MEAN_DAILY_MOTION = { mars: 0.524, mercury: 0.986, jupiter: 0.0831, venus: 0.986, saturn: 0.0335 };
export const SHADBALA_VERSION = 'bphs-seven-grahas-v3' as const;
// BPHS 27.4 assigns male, neuter and female planets to decanates 1–3.
const DREKKANA = { sun: 0, moon: 2, mars: 0, mercury: 1, jupiter: 0, venus: 2, saturn: 1 };
const V2_DREKKANA = { sun: 0, moon: 1, mars: 0, mercury: 2, jupiter: 0, venus: 1, saturn: 2 };

const NATURAL_FRIENDS: Record<Planet, readonly Planet[]> = {
  sun: ['moon', 'mars', 'jupiter'], moon: ['sun', 'mercury'], mars: ['sun', 'moon', 'jupiter'],
  mercury: ['sun', 'venus'], jupiter: ['sun', 'moon', 'mars'], venus: ['mercury', 'saturn'],
  saturn: ['mercury', 'venus'],
};
const NATURAL_ENEMIES: Record<Planet, readonly Planet[]> = {
  sun: ['venus', 'saturn'], moon: [], mars: ['mercury'], mercury: ['moon'],
  jupiter: ['mercury', 'venus'], venus: ['sun', 'moon'], saturn: ['sun', 'moon', 'mars'],
};

interface PlanetPosition {
  lon: number;
  speed: number;
  dec: number;
}

export interface ShadbalaInput {
  planets: Readonly<Record<Planet, PlanetPosition>>;
  navamshaSigns: Readonly<Record<Planet, number>>;
  ascendant: number;
  midheaven: number;
  julianDay: number;
  longitude: number;
  apparentSolarHour: number;
  zone?: CivilTimeZoneInput;
  nodes: { rahu: number; ketu: number };
  moonLatitude: number;
  solarArc?: { sunrise?: number | null; start: number; end: number; isDay: boolean } | null;
  /** Confirmed contact window at birth; null is an assessed non-eclipse. */
  eclipseAtBirth?: 'solar' | 'lunar' | null;
}

const COVERAGE = [
  'BPHS 七曜六力，1 Rupa = 60 Virupas。D1/D2/D3/D7/D9/D12/D30 采用本垣和五等友敌关系，临时友敌由 D1 确定。',
  '宫位力用整宫，方向力用实际升降点与天顶天底。时间力按当地视太阳时计昼夜，以均太阳时 06:00 开日，年、月取公历首日主星。',
  '太阳 Ayana（星历赤纬，23.45°标尺）与月亮 Paksha（日月距角÷3，0–60 Virupas）各以同一分量计入 Kala 和 Chesta。五星运动用相对均速与留逆近似。',
  '相位力用有向角距离及特殊全相位。朔望近交点仅计交点负向凝视近似，交食接触窗内另扣受食曜 15 Virupas。',
  'Drekkana v1 按男、女、中性曜顺序对应每座第一、第二、第三个 10°。行星战争、历元年/月主与传统五星运动中心公式未计。',
];

function clamp60(value: number): number {
  return Math.max(0, Math.min(60, value));
}

function positionalStrength(key: Planet, lon: number, sign: number, d9: number, signs: Record<Planet, number>, ascSign: number, legacy: boolean) {
  const rule = GRAHA_DIGNITY_RULES[key];
  const degree = lon % 30;
  const d7 = (sign + (sign % 2) * 6 + Math.floor(degree * 7 / 30)) % 12;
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
    d2: dignityStrength(varga(lon, 2).sign_index),
    d3: dignityStrength(varga(lon, 3).sign_index),
    d7: dignityStrength(d7),
    d9: dignityStrength(d9),
    d12: dignityStrength(varga(lon, 12).sign_index),
    d30: dignityStrength(varga(lon, 30).sign_index),
  };
  const saptavargaja = Object.values(saptavargajaByVarga).reduce((sum, value) => sum + value, 0);
  const evenSign = key === 'moon' || key === 'venus' ? 1 : 0;
  return {
    sthana: {
      uchcha: distance(lon, rule.debilitation.sign * 30 + rule.debilitation.deepDeg!) / 3,
      saptavargaja,
      ojhayugma: 15 * (Number(sign % 2 === evenSign) + Number(d9 % 2 === evenSign)),
      kendradi: [60, 30, 15][mod(sign - ascSign, 12) % 3],
      drekkana: Math.floor(degree / 10) === (legacy ? V2_DREKKANA : DREKKANA)[key] ? 15 : 0,
    },
    saptavargajaByVarga,
  };
}

// BPHS 26 grades the directed aspect between sign distances; the special
// aspects lift the corresponding exact angle to 60 and taper to its neighbors.
function aspectVirupas(angle: number, special: readonly number[]): number {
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

function timeLords({ julianDay, longitude, solarArc, zone }: ShadbalaInput, legacy: boolean) {
  const localDay = julianDay + 0.5 + longitude / 360 - 6 / 24;
  const sunrise = solarArc?.sunrise ?? solarArc?.start;
  const offsetAtSunrise = !legacy && sunrise !== undefined && zone?.timeZoneId
    ? createTimezoneOffsetReader(zone.timeZoneId)(Math.round(julianDayToTimestamp(sunrise)))
    : zone?.timezone ?? longitude / 15;
  const day = legacy || sunrise === undefined ? localDay : sunrise + 0.5 + offsetAtSunrise / 24;
  const vara = WEEKDAY_LORDS[mod(Math.floor(day) + 1, 7)];
  const date = new Date(Math.floor(localDay - 2_440_588) * 86_400_000);
  const firstWeekday = mod(date.getUTCDay() - date.getUTCDate() + 1, 7);
  date.setUTCMonth(0, 1);
  const hour = !legacy && solarArc
    ? (solarArc.isDay ? 0 : 12) + Math.max(0, Math.min(11, Math.floor(12 * (julianDay - solarArc.start) / (solarArc.end - solarArc.start))))
    : Math.floor(mod(localDay, 1) * 24);
  const hora = HORA_ORDER[(HORA_ORDER.indexOf(vara) + hour) % 7];
  return { vara, hora, masa: WEEKDAY_LORDS[firstWeekday], varsha: WEEKDAY_LORDS[date.getUTCDay()] };
}

// BPHS 27.12: three daylight lords followed by three night lords.
const TRIBHAGA_LORDS = ['mercury', 'sun', 'saturn', 'moon', 'venus', 'mars'] as const;

function tribhagaSegment({ julianDay, solarArc, apparentSolarHour }: ShadbalaInput, legacy: boolean) {
  const lordAt = (index: number) => TRIBHAGA_LORDS[legacy ? (index + 3) % 6 : index];
  if (solarArc && julianDay >= solarArc.start && julianDay < solarArc.end) {
    const third = Math.min(2, Math.floor(3 * (julianDay - solarArc.start) / (solarArc.end - solarArc.start)));
    return { lord: lordAt((solarArc.isDay ? 0 : 3) + third), basis: 'apparent-sunrise-sunset-arc' as const };
  }
  const third = Math.floor(mod(apparentSolarHour - 6, 24) / 4);
  return { lord: lordAt(third), basis: 'fixed-apparent-solar-06-18-fallback' as const };
}

function temporalStrength(key: Planet, dec: number, apparentSolarHour: number, phaseBala: number, benefic: boolean,
  lords: ReturnType<typeof timeLords>, tribhagaLord: Planet) {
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
    ayana: clamp60(30 + 30 * hemisphere / 23.45),
  };
}

function motionalStrength(key: Planet, speed: number, kala: ReturnType<typeof temporalStrength>) {
  if (key === 'sun') return { state: 'ayana', virupas: kala.ayana } as const;
  if (key === 'moon') return { state: 'paksha', virupas: kala.paksha } as const;
  const ratio = Math.abs(speed) / MEAN_DAILY_MOTION[key];
  const stationaryRatio = 0.05;
  if (ratio <= stationaryRatio) return { state: 'stationary', virupas: 15 } as const;
  const movingRatio = (ratio - stationaryRatio) / (1 - stationaryRatio);
  if (speed < 0) return { state: 'retrograde', virupas: clamp60(15 + 45 * movingRatio) } as const;
  return { state: 'direct', virupas: clamp60(15 + 15 * movingRatio) } as const;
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

export function calculateShadbala(input: ShadbalaInput, legacyDepth = false, legacyClassical = legacyDepth) {
  const { planets, ascendant, midheaven, navamshaSigns } = input;
  const signs = Object.fromEntries(PLANETS.map((key) => [key, signOf(planets[key].lon)])) as Record<Planet, number>;
  const ascSign = signOf(ascendant);
  const elongation = mod(planets.moon.lon - planets.sun.lon, 360);
  const waxing = elongation > 0 && elongation <= 180;
  const phaseBala = Math.min(elongation, 360 - elongation) / 3;
  const nodeProximity = syzygyNodeProximity(input);
  const nearestNode = distance(planets.moon.lon, input.nodes.rahu) <= distance(planets.moon.lon, input.nodes.ketu) ? 'rahu' : 'ketu';
  // The chart supplies an ephemeris contact check. Coordinate-only callers can
  // identify exact central alignment, or supply an explicit contact assessment.
  const exactAlignment = input.moonLatitude === 0 &&
    (distance(planets.sun.lon, planets.moon.lon) === 0 || distance(planets.sun.lon + 180, planets.moon.lon) === 0);
  const eclipseKind = legacyDepth || (input.eclipseAtBirth === undefined && exactAlignment)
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
  const lords = timeLords(input, legacyClassical);
  const tribhaga = tribhagaSegment(input, legacyClassical);

  const ranking = PLANETS.map((key) => {
    const { lon, dec, speed } = planets[key];
    const { sthana, saptavargajaByVarga } = positionalStrength(key, mod(lon, 360), signs[key], navamshaSigns[key], signs, ascSign, legacyClassical);
    const kala = temporalStrength(key, dec, input.apparentSolarHour, phaseBala, benefic[key], lords, tribhaga.lord);
    const chesta = motionalStrength(key, speed, kala);
    const eclipsed = Boolean(
      eclipse &&
        ((key === 'sun' && eclipse.kind === 'solar') || (key === 'moon' && eclipse.kind === 'lunar')),
    );
    const nodeAspect = nodeProximity && (!legacyDepth || !eclipsed)
      ? aspectVirupas(mod(lon - input.nodes[nodeProximity.node], 360), GRAHA_DIGNITY_RULES[nodeProximity.node].specialAspects) / 4 : 0;
    const drik = PLANETS.reduce((sum, from) => {
      if (from === key) return sum;
      const angle = mod(lon - planets[from].lon, 360);
      const weight = from === 'jupiter' || (from === 'mercury' && benefic.mercury) ? 1 : benefic[from] ? 0.25 : -0.25;
      return sum + aspectVirupas(angle, GRAHA_DIGNITY_RULES[from].specialAspects) * weight;
    }, -nodeAspect - (eclipsed ? 15 : 0));
    const components = {
      sthana: sthana.uchcha + sthana.saptavargaja + sthana.ojhayugma + sthana.kendradi + sthana.drekkana,
      dig: 60 - distance(lon, strongestAngle[key]) / 3,
      kala: kala.natonnata + kala.paksha + kala.tribhaga + kala.vara + kala.hora + kala.masa + kala.varsha + kala.ayana,
      chesta: chesta.virupas,
      naisargika: (NATURAL_ORDER.indexOf(key) + 1) * 60 / 7,
      drik,
    };
    const totalVirupas = Object.values(components).reduce((sum, value) => sum + value, 0);
    const minimumVirupas = SHADBALA_MINIMUM_VIRUPAS[key];
    return {
      key, components, details: { sthana, saptavargajaByVarga, kala, motion: chesta.state },
      totalVirupas, totalRupas: totalVirupas / 60, minimumVirupas,
      meetsMinimum: totalVirupas >= minimumVirupas,
    };
  }).sort((a, b) => b.totalVirupas - a.totalVirupas)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));

  const tribhagaCoverage = tribhaga.basis === 'apparent-sunrise-sunset-arc'
    ? '昼夜三分按当地实际日出日落弧长，采用含标准折射与太阳半径的上缘地平线。'
    : '当地日出日落弧未判定（如极昼、极夜或缺少弧段资料）。昼夜三分回退至视太阳时 06:00/18:00 近似。';
  return {
    shadbalaVersion: legacyClassical ? 'bphs-seven-grahas-v2' as const : SHADBALA_VERSION,
    drekkanaVersion: legacyClassical ? 'bphs-sex-order-v1' as const : 'bphs-sex-order-v2' as const,
    coverage: legacyDepth ? [
      COVERAGE[0],
      COVERAGE[1],
      'Ayana 按星历赤纬计算，太阳 Ayana 及月亮 Paksha 同时作为各自运动力。五星运动用相对均速与留逆近似。',
      '相位力用有向角距离及特殊全相位，食相采用朔望及交点几何近似，食相期间计交点负向凝视并扣受食曜 15 Virupas。',
      '昼夜三分力按视太阳时 06:00/18:00 等分。行星战争、历元年/月主与传统五星运动中心公式不在本口径内。',
    ] : legacyClassical ? [...COVERAGE, tribhagaCoverage] : [
      COVERAGE[0],
      '宫位力用整宫，方向力用实际升降点与天顶天底。日主与时主按实际日出日落推算，无昼夜弧时按均太阳时 06:00 开日，年、月取公历首日主星。',
      COVERAGE[2], COVERAGE[3],
      'Drekkana 按男、中性、女曜顺序对应每座第一、第二、第三个 10°。行星战争、历元年/月主与传统五星运动中心公式未计。',
      tribhagaCoverage,
    ],
    lords,
    tribhaga,
    phase: { waxing, elongation, mercuryBenefic: benefic.mercury, eclipse, nodeProximity,
      eclipseBasis: input.eclipseAtBirth === undefined ? 'exact-coordinate-alignment-only' as const : 'global-ephemeris-contacts' as const },
    ranking,
    strongest: ranking[0].key,
    weakest: ranking[ranking.length - 1].key,
  };
}
