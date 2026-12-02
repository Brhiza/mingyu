import { hasDegenerateAxes, polarAxisDegeneracy, snapWholeSignCusps, westernChartAt } from './geometry';
import {
  type Engine,
  DEG,
  gast,
  planetLines,
  profectionAt,
  isDayChart,
  lotFortune,
  lotSpirit,
  ZR_PERIODS as ZR_L1_YEARS_BY_SIGN,
  LEVEL_UNIT,
  type BodyId,
  type HouseSystem,
  type Zodiac,
} from 'caelus';
import { jdToUtcIso as jdToIsoUtc, julianDayToTimestamp } from '../astronomy/ephemeris';
import { WESTERN_SIGNS_ZH, WESTERN_PLANET_NAMES_ZH as PLANET_NAMES_ZH, TRADITIONAL_RULER_BY_SIGN } from './constants';
import { embeddedEphemeris } from './ephemeris';
import { normalizeDegrees, shortestArcDegrees as lonDeltaDeg, signedDegreesDifference, zodiacSignIndex as getSignIndex } from '../astronomy/circle-math';

import { createTimezoneOffsetReader, HOUR_MS, type CivilTimeZoneInput } from '../shared/civil-time';
import { bracketedRoot } from '../astronomy/root-finder';

/** Most recent geocentric conjunction or opposition strictly before birth. */
export function findPrenatalSyzygy(jd: number, engine: Pick<Engine, 'longitude'> = embeddedEphemeris) {
  const phaseAt = (t: number) => normalizeDegrees(engine.longitude('moon', t) - engine.longitude('sun', t));
  let right = jd, phase = phaseAt(right);
  let after = phase % 180 || 180;
  const kind = phase > 180 || phase === 0 ? 'full' : 'new';
  for (let days = 2; days <= 20; days += 2) {
    const left = jd - days, leftPhase = phaseAt(left);
    const before = after + signedDegreesDifference(leftPhase, phase);
    if (before <= 0) {
      const root = bracketedRoot((t) => before + signedDegreesDifference(phaseAt(t), leftPhase),
        left, right, 1e-8, before, after)!;
      return {
        kind, julianDay: root,
        utcDateTime: jdToIsoUtc(root),
        // Use the Moon's zodiacal place at both kinds of lunation.
        longitude: engine.longitude('moon', root),
      };
    }
    right = left;
    phase = leftPhase;
    after = before;
  }
  throw new Error('出生前 20 日内未能求得朔望。');
}

const normalizeDeg = normalizeDegrees;

// ============================================================================
// 1. 年/月小限（Annual & Monthly Profections）
// ============================================================================

const anniversaryAt = (natalMs: number, year: number) => {
  const birthday = new Date(natalMs);
  const month = birthday.getUTCMonth();
  birthday.setUTCFullYear(year);
  if (birthday.getUTCMonth() !== month) birthday.setUTCDate(0);
  return birthday.getTime();
};

export function profectionCivilClock(zone: CivilTimeZoneInput = {}) {
  const offsetAt = zone.timeZoneId ? createTimezoneOffsetReader(zone.timeZoneId) : () => zone.timezone ?? 0;
  const toWall = (instant: number) => instant + offsetAt(instant) * HOUR_MS;
  const fromWall = (wall: number) => {
    if (!zone.timeZoneId) return wall - offsetAt(wall) * HOUR_MS;
    const candidates = [-36, 36].map((hours) => wall - offsetAt(wall + hours * HOUR_MS) * HOUR_MS);
    // At a repeated clock time use the earlier occurrence. At a gap move forward by the offset change.
    const exact = candidates.filter((instant) => toWall(instant) === wall);
    return exact.length ? Math.min(...exact) : Math.max(...candidates);
  };
  return { toWall, fromWall };
}

export function calendarProfectionAge(natalMs: number, referenceMs: number, zone?: CivilTimeZoneInput) {
  const { toWall, fromWall } = profectionCivilClock(zone);
  const natalWall = toWall(natalMs);
  const year = new Date(toWall(referenceMs)).getUTCFullYear();
  const birthYear = new Date(natalWall).getUTCFullYear();
  const birthday = (y: number) => y === birthYear ? natalMs : fromWall(anniversaryAt(natalWall, y));
  const thisBirthday = birthday(year);
  const completed = referenceMs >= thisBirthday;
  const start = completed ? thisBirthday : birthday(year - 1);
  const end = completed ? birthday(year + 1) : thisBirthday;
  return { years: year - birthYear - Number(!completed), month: Math.min(11, Math.floor(12 * (referenceMs - start) / (end - start))) };
}

export function calculateAstroProfection(
  natalJd: number,
  targetJd: number,
  latitude: number,
  longitude: number,
  zodiac: Zodiac = 'tropical',
  engine: Engine = embeddedEphemeris,
  legacyAge = false,
  natalPlacements?: Pick<ReturnType<Engine['chartAt']>, 'angles' | 'bodies'>,
  zone?: CivilTimeZoneInput,
) {
  const natalChart = natalPlacements ?? engine.chartAt(natalJd, latitude, longitude, {
    houseSystem: 'whole_sign', zodiac, aspects: {},
  });
  const ascSignIndex = getSignIndex(natalChart.angles.asc);

  const prof = legacyAge ? profectionAt(engine, natalJd, targetJd, latitude, longitude, zodiac) : (() => {
    const age = calendarProfectionAge(Math.round(julianDayToTimestamp(natalJd)), Math.round(julianDayToTimestamp(targetJd)), zone);
    const placement = (steps: number) => {
      const sign_index = normalizeDegrees(ascSignIndex + steps, 12);
      return { house: normalizeDegrees(steps, 12) + 1, sign_index, lord: TRADITIONAL_RULER_BY_SIGN[sign_index] };
    };
    return { age_years: age.years, month: age.month + 1, annual: placement(age.years), monthly: placement(age.years + age.month) };
  })();

  const inspectLord = (lordKeyRaw: string) => {
    const lordKey = lordKeyRaw.toLowerCase();
    const body = natalChart.bodies[lordKey];
    if (!body) {
      return {
        lordKey,
        lordZh: PLANET_NAMES_ZH[lordKey] ?? lordKey,
        natalSignIndex: 0,
        natalSignZh: '未知',
        natalDegreeInSign: 0,
        natalWholeSignHouse: 1,
        retrograde: false,
      };
    }
    const signIndex = getSignIndex(body.lon);
    return {
      lordKey,
      lordZh: PLANET_NAMES_ZH[lordKey] ?? lordKey,
      natalSignIndex: signIndex,
      natalSignZh: WESTERN_SIGNS_ZH[signIndex],
      natalDegreeInSign: Number((body.lon % 30).toFixed(2)),
      natalWholeSignHouse: ((signIndex - ascSignIndex + 12) % 12) + 1,
      retrograde: body.retrograde,
    };
  };

  const annualSignIndex = ((prof.annual.sign_index % 12) + 12) % 12;
  const monthlySignIndex = ((prof.monthly.sign_index % 12) + 12) % 12;
  const annualLord = inspectLord(prof.annual.lord);
  const monthlyLord = inspectLord(prof.monthly.lord);

  return {
    ageYears: prof.age_years,
    monthIndex: prof.month,
    annual: {
      house: prof.annual.house,
      signIndex: annualSignIndex,
      signZh: WESTERN_SIGNS_ZH[annualSignIndex],
      lordKey: annualLord.lordKey,
      lordZh: annualLord.lordZh,
      lordNatalState: annualLord,
    },
    monthly: {
      house: prof.monthly.house,
      signIndex: monthlySignIndex,
      signZh: WESTERN_SIGNS_ZH[monthlySignIndex],
      lordKey: monthlyLord.lordKey,
      lordZh: monthlyLord.lordZh,
      lordNatalState: monthlyLord,
    },
    summaryText:
      `按${legacyAge ? '回归年' : '生日周年'}计龄 ${prof.age_years} 岁：年小限激活第 ${prof.annual.house} 宫（${WESTERN_SIGNS_ZH[annualSignIndex]}），` +
      `年主星【${annualLord.lordZh}】本命落整宫第 ${annualLord.natalWholeSignHouse} 宫 ${annualLord.natalSignZh}${annualLord.retrograde ? '（逆行）' : ''}；` +
      `月小限（第 ${prof.month} 月）激活第 ${prof.monthly.house} 宫（${WESTERN_SIGNS_ZH[monthlySignIndex]}），月主星【${monthlyLord.lordZh}】本命落第 ${monthlyLord.natalWholeSignHouse} 宫。`,
  };
}

// ============================================================================
// 2. 黄道释放（Zodiacal Releasing）
// ============================================================================

export function isAngularRelativeTo(signIdx: number, baseSignIdx: number): boolean {
  const diff = (signIdx - baseSignIdx + 12) % 12;
  return diff === 0 || diff === 3 || diff === 6 || diff === 9;
}

type ReleasingLevel = keyof typeof LEVEL_UNIT;
const FULL_ZR_CYCLE = ZR_L1_YEARS_BY_SIGN.reduce((sum, years) => sum + years, 0);

function* releasingPeriods(level: ReleasingLevel, initialSign: number, start: number, end: number) {
  let signIndex = initialSign;
  let jumped = false, isLoosingOfBond = false;
  while (start < end) {
    const stop = Math.min(end, start + ZR_L1_YEARS_BY_SIGN[signIndex] * LEVEL_UNIT[level]);
    yield { level, signIndex, start, end: stop, isLoosingOfBond };
    start = stop;
    signIndex = (signIndex + 1) % 12;
    isLoosingOfBond = level > 1 && !jumped && signIndex === initialSign;
    if (isLoosingOfBond) {
      signIndex = (initialSign + 6) % 12;
      jumped = true;
    }
  }
}

export function computeLoosingOfBondTimeline(lotSignIndex: number, natalJd: number, horizonYears = 90) {
  const horizon = natalJd + horizonYears * LEVEL_UNIT[1];
  const events = [];
  for (const l1 of releasingPeriods(1, lotSignIndex, natalJd, natalJd + FULL_ZR_CYCLE * LEVEL_UNIT[1])) {
    if (l1.start >= horizon) break;
    let previousSign = l1.signIndex;
    for (const l2 of releasingPeriods(2, l1.signIndex, l1.start, l1.end)) {
      if (l2.start > horizon) break;
      if (l2.isLoosingOfBond) events.push({
        l1SignZh: WESTERN_SIGNS_ZH[l1.signIndex],
        l1StartDate: jdToIsoUtc(l1.start).slice(0, 10),
        lbJumpDate: jdToIsoUtc(l2.start).slice(0, 10),
        jumpFromSignZh: WESTERN_SIGNS_ZH[previousSign],
        jumpToSignZh: WESTERN_SIGNS_ZH[l2.signIndex],
      });
      previousSign = l2.signIndex;
    }
  }
  return events;
}

export function calculateAstroZodiacalReleasing(
  natalJd: number,
  targetJd: number,
  latitude: number,
  longitude: number,
  zodiac: Zodiac = 'tropical',
  engine: Engine = embeddedEphemeris,
) {
  const { asc } = engine.chartAt(natalJd, latitude, longitude, { zodiac }).angles;
  const dayChart = isDayChart(engine, natalJd, latitude, longitude);
  const sun = engine.longitude('sun', natalJd, { zodiac });
  const moon = engine.longitude('moon', natalJd, { zodiac });
  const spiritSignIndex = Math.floor(normalizeDegrees(lotSpirit(asc, sun, moon, dayChart)) / 30);
  const fortuneSignIndex = Math.floor(normalizeDegrees(lotFortune(asc, sun, moon, dayChart)) / 30);

  const buildLot = (
    lot: 'spirit' | 'fortune',
    lotSignIndex: number,
    releasingStartSignIndex = lotSignIndex,
  ) => {
    const levelEntries = [];
    let span = { signIndex: releasingStartSignIndex, start: natalJd, end: natalJd + FULL_ZR_CYCLE * LEVEL_UNIT[1] };
    for (const level of [1, 2, 3, 4] as const) {
      const active = [...releasingPeriods(level, span.signIndex, span.start, span.end)]
        .find((period) => period.start <= targetJd && targetJd < period.end);
      if (!active) break;
      span = active;
      const { signIndex } = active;
      const rulerKey = TRADITIONAL_RULER_BY_SIGN[signIndex];
      levelEntries.push({
        level,
        signIndex,
        signZh: WESTERN_SIGNS_ZH[signIndex],
        rulerZh: PLANET_NAMES_ZH[rulerKey] ?? rulerKey,
        isPeakFromFortune: isAngularRelativeTo(signIndex, fortuneSignIndex),
        isPeakFromSpirit: isAngularRelativeTo(signIndex, spiritSignIndex),
        startJd: active.start,
        endJd: active.end,
        startDate: jdToIsoUtc(active.start).slice(0, 10),
        endDate: jdToIsoUtc(active.end).slice(0, 10),
        isLoosingOfBond: active.isLoosingOfBond,
      });
    }

    const loosingOfBondEvents = computeLoosingOfBondTimeline(releasingStartSignIndex, natalJd, Math.max(90, (targetJd - natalJd) / LEVEL_UNIT[1]));
    const peakSummary = levelEntries
      .filter((lv) => lv.isPeakFromFortune || lv.isPeakFromSpirit)
      .map(
        (lv) =>
          `L${lv.level} ${lv.signZh}（${[
            lv.isPeakFromFortune ? '福点四正巅峰' : '',
            lv.isPeakFromSpirit ? '精神点四正活跃' : '',
          ]
            .filter(Boolean)
            .join('+')}）`,
      );

    return {
      lot,
      lotZh: lot === 'spirit' ? '精神点（Lot of Spirit · 事业行动力）' : '福点（Lot of Fortune · 境遇财帛）',
      lotSignIndex,
      lotSignZh: WESTERN_SIGNS_ZH[lotSignIndex],
      releasingStartSignIndex,
      releasingStartSignZh: WESTERN_SIGNS_ZH[releasingStartSignIndex],
      activeLevels: levelEntries,
      loosingOfBondEvents,
      peakSummary,
    };
  };

  const spirit = buildLot('spirit', spiritSignIndex,
    spiritSignIndex === fortuneSignIndex ? (spiritSignIndex + 1) % 12 : spiritSignIndex);
  const fortune = buildLot('fortune', fortuneSignIndex);

  return {
    isDayChart: dayChart,
    sectZh: dayChart ? ('日生盘' as const) : ('夜生盘' as const),
    spirit,
    fortune,
    summaryText:
      `${dayChart ? '日生盘' : '夜生盘'}｜精神点（${spirit.lotSignZh}${spirit.releasingStartSignIndex === spirit.lotSignIndex ? '' : `，与福点同座，自${spirit.releasingStartSignZh}释放`}）当前：${spirit.activeLevels.map((l) => `L${l.level}:${l.signZh}`).join(' > ') || '超出周期'}；` +
      `福点（${fortune.lotSignZh}）当前：${fortune.activeLevels.map((l) => `L${l.level}:${l.signZh}`).join(' > ') || '超出周期'}。`,
  };
}

// ============================================================================
// 3. 星图地理（Astrocartography / ACG 精简摘要）
// ============================================================================

export const DEFAULT_ACG_CITIES = [
  { nameZh: '北京', lat: 39.9042, lonEast: 116.4074 },
  { nameZh: '上海', lat: 31.2304, lonEast: 121.4737 },
  { nameZh: '香港', lat: 22.3193, lonEast: 114.1694 },
  { nameZh: '台北', lat: 25.033, lonEast: 121.5654 },
  { nameZh: '东京', lat: 35.6762, lonEast: 139.6503 },
  { nameZh: '新加坡', lat: 1.3521, lonEast: 103.8198 },
  { nameZh: '伦敦', lat: 51.5074, lonEast: -0.1278 },
  { nameZh: '巴黎', lat: 48.8566, lonEast: 2.3522 },
  { nameZh: '纽约', lat: 40.7128, lonEast: -74.006 },
  { nameZh: '洛杉矶', lat: 34.0522, lonEast: -118.2437 },
  { nameZh: '旧金山', lat: 37.7749, lonEast: -122.4194 },
  { nameZh: '悉尼', lat: -33.8688, lonEast: 151.2093 },
] as const;

export function calculateAstrocartographySummary(
  natalJd: number,
  options?: {
    bodies?: BodyId[];
    latBand?: [number, number];
    maxOrbDeg?: number;
  },
  engine: Engine = embeddedEphemeris,
  legacy = false,
) {
  const bodies: BodyId[] = options?.bodies ?? [
    'sun', 'moon', 'mercury', 'venus', 'mars',
    'jupiter', 'saturn', 'uranus', 'neptune', 'pluto',
  ];
  const latBand: [number, number] = options?.latBand ?? [20, 55];
  const maxOrbDeg = options?.maxOrbDeg ?? 2.5;

  const siderealTime = gast(engine.data, natalJd) / DEG;
  const equatorial = new Map(bodies.map((body) => [body, engine.position(body, natalJd)]));
  const rawAcg = Object.fromEntries([...equatorial].map(([body, { ra, dec }]) =>
    [body, planetLines(ra, dec, siderealTime, -60, 60, 5)]));

  const bodyLines = bodies.flatMap((body) => {
    const line = rawAcg[body];
    if (!line) return [];
    const filterBand = (pts: Array<[number, number]>) =>
      pts.filter(([, lat]) => lat >= latBand[0] && lat <= latBand[1]);
    const toRange = (pts: Array<[number, number]>) => {
      if (!pts.length) return null;
      if (legacy) {
        const lons = pts.map(([lon]) => lon);
        return {
          minLon: Number(Math.min(...lons).toFixed(2)),
          maxLon: Number(Math.max(...lons).toFixed(2)),
          sampleMidLon: Number(lons[Math.floor(lons.length / 2)].toFixed(2)),
        };
      }
      const lons = [pts[0][0]];
      for (let i = 1; i < pts.length; i++) {
        lons.push(lons[i - 1] + signedDegreesDifference(pts[i][0], pts[i - 1][0]));
      }
      // Endpoints share a continuous branch and may extend beyond ±180°.
      const crossesAntimeridian = lons.some((lon) => lon < -180 || lon > 180);
      return {
        minLon: Number(Math.min(...lons).toFixed(2)),
        maxLon: Number(Math.max(...lons).toFixed(2)),
        sampleMidLon: Number(lons[Math.floor(lons.length / 2)].toFixed(2)),
        crossesAntimeridian,
      };
    };
    return [
      {
        body,
        bodyZh: PLANET_NAMES_ZH[body] ?? body,
        mcLonEast: Number(line.mc.toFixed(2)),
        icLonEast: Number(line.ic.toFixed(2)),
        ascBandLonRange: toRange(filterBand(line.asc)),
        dscBandLonRange: toRange(filterBand(line.dsc)),
      },
    ];
  });

  const cityHits: Array<{
    city: string;
    lat: number;
    lonEast: number;
    hits: Array<{ body: string; bodyZh: string; angle: 'MC' | 'IC' | 'ASC' | 'DSC'; lonDeltaDeg: number }>;
  }> = [];

  for (const city of DEFAULT_ACG_CITIES) {
    const hits: Array<{ body: string; bodyZh: string; angle: 'MC' | 'IC' | 'ASC' | 'DSC'; lonDeltaDeg: number }> = [];
    for (const body of bodies) {
      const line = rawAcg[body];
      if (!line) continue;
      const bodyZh = PLANET_NAMES_ZH[body] ?? body;

      const { ra, dec } = equatorial.get(body)!;
      const atLatitude = planetLines(ra, dec, siderealTime, city.lat, city.lat);
      const candidates = [['MC', line.mc], ['IC', line.ic], ['ASC', atLatitude.asc[0]?.[0]], ['DSC', atLatitude.dsc[0]?.[0]]] as const;
      for (const [angle, longitude] of candidates) {
        if (longitude === undefined) continue;
        const delta = lonDeltaDeg(city.lonEast, longitude);
        if (delta <= maxOrbDeg) hits.push({ body, bodyZh, angle, lonDeltaDeg: Number(delta.toFixed(2)) });
      }
    }
    if (hits.length > 0) {
      hits.sort((a, b) => a.lonDeltaDeg - b.lonDeltaDeg);
      cityHits.push({ city: city.nameZh, lat: city.lat, lonEast: city.lonEast, hits });
    }
  }

  const hitDesc = cityHits
    .map((c) => `${c.city}(${c.hits.map((h) => `${h.bodyZh}-${h.angle} 距${h.lonDeltaDeg}°`).join('、')})`)
    .join('；');

  return {
    latBand,
    bodyLines,
    cityHits,
    summaryText: hitDesc
      ? `城市能量线命中（容许度≤${maxOrbDeg}°）：${hitDesc}`
      : `预设主要城市均未在 ≤${maxOrbDeg}° 内紧贴四轴能量线，可依据各星 MC/IC 经度与 ${latBand[0]}°–${latBand[1]}°N 经度带筛选。`,
  };
}

// ============================================================================
// 4. 时空盘（Davison）与马克思盘（Marks）
// ============================================================================

export interface GeoMidpointResult {
  latitude: number;
  longitude: number;
  isAntipodalDegenerate: boolean;
  isPolarDegenerate?: boolean;
  warning: string | null;
}

type GeoVector = readonly [number, number, number];

const canonicalLongitude = (longitude: number) => longitude === 180 ? -180 : longitude;

function unitGeoVector(latitude: number, longitude: number): GeoVector {
  if (hasDegenerateAxes(latitude)) return [0, 0, Math.sign(latitude)];
  const phi = latitude * DEG;
  const lambda = canonicalLongitude(longitude) * DEG;
  return [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)];
}

function geoMidpoint(a: GeoVector, b: GeoVector, fallbackLongitude: number) {
  const x = a[0] + b[0], y = a[1] + b[1], z = a[2] + b[2];
  const horizontal = Math.hypot(x, y), length = Math.hypot(horizontal, z);
  if (length < 1e-12) {
    const longitude = Number((((fallbackLongitude + 540) % 360) - 180).toFixed(6));
    return { geo: { latitude: 0, longitude, isAntipodalDegenerate: true,
      warning: '双方出生地近似地球对跖点（球面中点不唯一），已触发安全退化坐标。' },
      vector: unitGeoVector(0, longitude) };
  }
  if (horizontal / length < 1e-12) {
    return { geo: { latitude: Math.sign(z) * 90, longitude: 0, isAntipodalDegenerate: false, isPolarDegenerate: true,
      warning: polarAxisDegeneracy }, vector: [0, 0, Math.sign(z)] as const };
  }
  const latitude = Math.atan2(z, horizontal) / DEG;
  const roundedLatitude = Number(latitude.toFixed(6));
  return {
    geo: { latitude: hasDegenerateAxes(roundedLatitude) ? latitude : roundedLatitude,
      longitude: Number((Math.atan2(y, x) / DEG).toFixed(6)), isAntipodalDegenerate: false, warning: null },
    vector: [x / length, y / length, z / length] as const,
  };
}

export function sphericalGeoMidpoint(latA: number, lonEastA: number, latB: number, lonEastB: number): GeoMidpointResult {
  return geoMidpoint(unitGeoVector(latA, lonEastA), unitGeoVector(latB, lonEastB), (canonicalLongitude(lonEastA) + canonicalLongitude(lonEastB)) / 2).geo;
}

const SYNASTRY_ASPECT_RULES = [
  { type: 'conjunction', label: '合相', angle: 0, orb: 8 },
  { type: 'sextile', label: '六合', angle: 60, orb: 4 },
  { type: 'square', label: '刑相', angle: 90, orb: 6 },
  { type: 'trine', label: '拱相', angle: 120, orb: 6 },
  { type: 'opposition', label: '冲相', angle: 180, orb: 8 },
] as const;

type DerivedChartCompatOptions = { legacyHouses?: boolean; unsnappedWholeSign?: boolean };
const currentChartOptions: DerivedChartCompatOptions = {};

function derivedChartOptions(compat?: DerivedChartCompatOptions | boolean, unsnappedWholeSign?: boolean) {
  return typeof compat === 'object' ? compat
    : compat || unsnappedWholeSign ? { legacyHouses: compat, unsnappedWholeSign } : currentChartOptions;
}

export function buildDerivedChartSummary(
  title: string,
  jdUt: number,
  geo: GeoMidpointResult,
  houseSystem: HouseSystem = 'placidus',
  zodiac: Zodiac = 'tropical',
  engine: Engine = embeddedEphemeris,
  compat?: DerivedChartCompatOptions | boolean,
  legacyUnsnappedWholeSign?: boolean,
) {
  const { legacyHouses, unsnappedWholeSign } = derivedChartOptions(compat, legacyUnsnappedWholeSign);
  const degenerate = geo.isPolarDegenerate || hasDegenerateAxes(geo.latitude);
  const chart = degenerate ? null : legacyHouses
    ? { ...engine.chartAt(jdUt, geo.latitude, geo.longitude, { houseSystem, zodiac }), fallbackReason: undefined, rawMeridian: undefined }
    : westernChartAt(engine, jdUt, geo.latitude, geo.longitude, { houseSystem, zodiac }, unsnappedWholeSign);
  const legacyNormalizeDeg = (deg: number) => ((deg % 360) + 360) % 360;
  const normalizeCoord = legacyHouses || unsnappedWholeSign ? legacyNormalizeDeg : normalizeDeg;
  const keys = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const;
  const bodies = keys.flatMap((key) => {
    const placed = chart?.bodies[key];
    const b = chart ? placed : engine.position(key, jdUt, { zodiac });
    if (!b) return [];
    const lon = normalizeCoord(b.lon);
    const signIndex = getSignIndex(lon);
    return [
      {
        id: key,
        name: PLANET_NAMES_ZH[key] ?? key,
        longitude: Number(lon.toFixed(4)),
        signIndex,
        sign: WESTERN_SIGNS_ZH[signIndex],
        degreeInSign: Number((lon % 30).toFixed(2)),
        house: placed?.house,
        retrograde: b.retrograde,
      },
    ];
  });

  const tightAspects: Array<{
    point1: string;
    point2: string;
    point1Name: string;
    point2Name: string;
    label: string;
    type?: typeof SYNASTRY_ASPECT_RULES[number]['type'];
    deviation: number;
  }> = [];

  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      const raw = Math.abs(a.longitude - b.longitude);
      const diff = raw > 180 ? 360 - raw : raw;
      for (const rule of SYNASTRY_ASPECT_RULES) {
        const deviation = Math.abs(diff - rule.angle);
        if (deviation <= rule.orb) {
          tightAspects.push({
            point1: a.id,
            point2: b.id,
            point1Name: a.name,
            point2Name: b.name,
            label: rule.label,
            ...(!legacyHouses ? { type: rule.type } : {}),
            deviation: Number(deviation.toFixed(2)),
          });
          break;
        }
      }
    }
  }
  tightAspects.sort((x, y) => x.deviation - y.deviation);

  const position = (longitude: number) => {
    const lon = normalizeCoord(longitude), signIndex = getSignIndex(lon);
    return { longitude: Number(lon.toFixed(4)), sign: WESTERN_SIGNS_ZH[signIndex],
      degreeInSign: Number((lon % 30).toFixed(2)) };
  };
  const ascendant = chart ? position(chart.angles.asc) : null;
  const mc = chart ? position(chart.angles.mc) : null;
  const cusps = chart?.cusps.slice(0, 12) ?? [];
  const houses = (!unsnappedWholeSign && chart?.houseSystem === 'whole_sign' ? snapWholeSignCusps(cusps) : cusps)
    .map((cusp, index) => ({ house: index + 1, ...position(cusp) }));
  const angles = chart && ascendant && mc ? [
    { id: 'ascendant', name: '上升', ...ascendant },
    { id: 'midheaven', name: '天顶', ...mc },
    ...(!legacyHouses ? [
      { id: 'descendant', name: '下降', ...position(chart.angles.asc + 180) },
      { id: 'imum_coeli', name: '天底', ...position('ic' in chart.angles ? chart.angles.ic as number : chart.angles.mc + 180) },
    ] : []),
  ] : [];

  return {
    title,
    utcDateTime: jdToIsoUtc(jdUt),
    julianDay: jdUt,
    coordinates: geo,
    ...(!legacyHouses ? { houseSystemRequested: chart?.houseSystemRequested ?? houseSystem } : {}),
    houseSystem: chart?.houseSystem ?? null,
    ...(chart?.fallbackReason ? { houseSystemFallbackReason: chart.fallbackReason } : {}),
    ...(chart?.rawMeridian ? { rawMeridian: chart.rawMeridian } : {}),
    ...(degenerate ? { axisStatus: 'degenerate' as const, axisDegeneracyReason: polarAxisDegeneracy } : {}),
    ascendant,
    mc,
    angles,
    houses,
    points: bodies,
    tightAspects: tightAspects.slice(0, 15),
  };
}

export function calculateDavisonChart(
  person1: { julianDay: number; latitude: number; longitude: number },
  person2: { julianDay: number; latitude: number; longitude: number },
  houseSystem: HouseSystem = 'placidus',
  zodiac: Zodiac = 'tropical',
  engine: Engine = embeddedEphemeris,
  compat?: DerivedChartCompatOptions | boolean,
  legacyUnsnappedWholeSign?: boolean,
) {
  const jdDavison = (person1.julianDay + person2.julianDay) / 2;
  const geoDavison = sphericalGeoMidpoint(
    person1.latitude,
    person1.longitude,
    person2.latitude,
    person2.longitude,
  );
  return buildDerivedChartSummary('时空盘（Davison 真实关系实体盘）', jdDavison, geoDavison, houseSystem, zodiac, engine, derivedChartOptions(compat, legacyUnsnappedWholeSign));
}

export function calculateMarksCharts(
  person1: { label: string; julianDay: number; latitude: number; longitude: number },
  person2: { label: string; julianDay: number; latitude: number; longitude: number },
  houseSystem: HouseSystem = 'placidus',
  zodiac: Zodiac = 'tropical',
  engine: Engine = embeddedEphemeris,
  compat?: DerivedChartCompatOptions | boolean,
  legacyUnsnappedWholeSign?: boolean,
) {
  const options = derivedChartOptions(compat, legacyUnsnappedWholeSign);
  const jdDavison = (person1.julianDay + person2.julianDay) / 2;
  const a = unitGeoVector(person1.latitude, person1.longitude);
  const b = unitGeoVector(person2.latitude, person2.longitude);
  const davison = geoMidpoint(a, b, (canonicalLongitude(person1.longitude) + canonicalLongitude(person2.longitude)) / 2);
  const midway = options.legacyHouses ? unitGeoVector(davison.geo.latitude, davison.geo.longitude) : davison.vector;

  const marksGeo = (person: typeof person1, vector: GeoVector): GeoMidpointResult => {
    const { geo } = geoMidpoint(vector, midway, (canonicalLongitude(person.longitude) + davison.geo.longitude) / 2);
    if (!davison.geo.isAntipodalDegenerate) return geo;
    const warning = '上游时空盘的双方出生地近似对跖，球面中点不唯一。此盘坐标、四轴与宫位基于所选退化坐标。';
    return { ...geo, isAntipodalDegenerate: true, warning: [warning, geo.warning].filter(Boolean).join(' ') };
  };
  const jdMarks1 = (person1.julianDay + jdDavison) / 2;
  const geoMarks1 = marksGeo(person1, a);
  const jdMarks2 = (person2.julianDay + jdDavison) / 2;
  const geoMarks2 = marksGeo(person2, b);

  return {
    person1ToPerson2: buildDerivedChartSummary(
      `${person1.label}对${person2.label} 马克思盘（内心投射盘）`,
      jdMarks1,
      geoMarks1,
      houseSystem,
      zodiac,
      engine,
      options,
    ),
    person2ToPerson1: buildDerivedChartSummary(
      `${person2.label}对${person1.label} 马克思盘（内心投射盘）`,
      jdMarks2,
      geoMarks2,
      houseSystem,
      zodiac,
      engine,
      options,
    ),
  };
}
