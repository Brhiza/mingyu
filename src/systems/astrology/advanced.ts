import {
  Engine,
  astrocartography,
  profectionAt,
  zrAt,
  zrRelease,
  type BodyId,
  type HouseSystem,
  type Zodiac,
} from 'caelus';
import { embeddedData } from 'caelus/data-embedded';

const UNIX_EPOCH_JD = 2_440_587.5;
const MS_PER_DAY = 86_400_000;

const WESTERN_SIGNS_ZH = [
  '白羊', '金牛', '双子', '巨蟹', '狮子', '处女',
  '天秤', '天蝎', '射手', '摩羯', '水瓶', '双鱼',
] as const;

const SIGN_INDEX_BY_EN: Record<string, number> = {
  aries: 0,
  taurus: 1,
  gemini: 2,
  cancer: 3,
  leo: 4,
  virgo: 5,
  libra: 6,
  scorpio: 7,
  sagittarius: 8,
  capricorn: 9,
  aquarius: 10,
  pisces: 11,
};

const TRADITIONAL_RULER_BY_SIGN = [
  'mars', 'venus', 'mercury', 'moon', 'sun', 'mercury',
  'venus', 'mars', 'jupiter', 'saturn', 'saturn', 'jupiter',
] as const;

const ZR_L1_YEARS_BY_SIGN = [15, 8, 20, 25, 19, 20, 8, 15, 12, 27, 30, 12] as const;

const PLANET_NAMES_ZH: Record<string, string> = {
  sun: '太阳',
  moon: '月亮',
  mercury: '水星',
  venus: '金星',
  mars: '火星',
  jupiter: '木星',
  saturn: '土星',
  uranus: '天王星',
  neptune: '海王星',
  pluto: '冥王星',
  true_node: '北交点',
};

let sharedEngine: Engine | null = null;
function getEngine(): Engine {
  if (!sharedEngine) {
    sharedEngine = new Engine(embeddedData);
  }
  return sharedEngine;
}

const normalizeDeg = (deg: number) => ((deg % 360) + 360) % 360;
const getSignIndex = (lon: number) => Math.floor(normalizeDeg(lon) / 30) % 12;
const jdToIsoUtc = (jd: number) => new Date(Math.round((jd - UNIX_EPOCH_JD) * MS_PER_DAY)).toISOString();

function signIndexFromName(raw: string | undefined): number {
  if (!raw) return 0;
  const key = raw.toLowerCase().trim();
  return SIGN_INDEX_BY_EN[key] ?? 0;
}

// ============================================================================
// 1. 年/月小限（Annual & Monthly Profections）
// ============================================================================

export function calculateAstroProfection(
  natalJd: number,
  targetJd: number,
  latitude: number,
  longitude: number,
  zodiac: Zodiac = 'tropical',
  engine: Engine = getEngine(),
) {
  const prof = profectionAt(engine, natalJd, targetJd, latitude, longitude, zodiac);
  const natalChart = engine.chartAt(natalJd, latitude, longitude, {
    houseSystem: 'whole_sign',
    zodiac,
  });
  const ascSignIndex = getSignIndex(natalChart.angles.asc);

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
      `周岁 ${prof.age_years} 岁：年小限激活第 ${prof.annual.house} 宫（${WESTERN_SIGNS_ZH[annualSignIndex]}），` +
      `年主星【${annualLord.lordZh}】本命落整宫第 ${annualLord.natalWholeSignHouse} 宫 ${annualLord.natalSignZh}${annualLord.retrograde ? '（逆行）' : ''}；` +
      `月小限（第 ${prof.month} 月）激活第 ${prof.monthly.house} 宫（${WESTERN_SIGNS_ZH[monthlySignIndex]}），月主星【${monthlyLord.lordZh}】本命落第 ${monthlyLord.natalWholeSignHouse} 宫。`,
  };
}

// ============================================================================
// 2. 黄道释放（Zodiacal Releasing）
// ============================================================================

function isAngularRelativeTo(signIdx: number, baseSignIdx: number): boolean {
  const diff = (signIdx - baseSignIdx + 12) % 12;
  return diff === 0 || diff === 3 || diff === 6 || diff === 9;
}

export function computeLoosingOfBondTimeline(
  lotSignIndex: number,
  natalJd: number,
  horizonYears = 90,
) {
  const events: Array<{
    l1SignZh: string;
    l1StartDate: string;
    lbJumpDate: string;
    jumpFromSignZh: string;
    jumpToSignZh: string;
  }> = [];
  const DAY_PER_ZR_YEAR = 360;
  const FULL_L2_CYCLE_DAYS = 211 * 30;
  let cursorJd = natalJd;
  const endHorizonJd = natalJd + horizonYears * DAY_PER_ZR_YEAR;

  for (let step = 0; step < 24 && cursorJd < endHorizonJd; step++) {
    const l1Sign = (lotSignIndex + step) % 12;
    const l1Days = ZR_L1_YEARS_BY_SIGN[l1Sign] * DAY_PER_ZR_YEAR;
    if (l1Days > FULL_L2_CYCLE_DAYS) {
      const lbJd = cursorJd + FULL_L2_CYCLE_DAYS;
      if (lbJd <= endHorizonJd) {
        const prevSign = (l1Sign + 11) % 12;
        const jumpToSign = (prevSign + 6) % 12;
        events.push({
          l1SignZh: WESTERN_SIGNS_ZH[l1Sign],
          l1StartDate: jdToIsoUtc(cursorJd).slice(0, 10),
          lbJumpDate: jdToIsoUtc(lbJd).slice(0, 10),
          jumpFromSignZh: WESTERN_SIGNS_ZH[prevSign],
          jumpToSignZh: WESTERN_SIGNS_ZH[jumpToSign],
        });
      }
    }
    cursorJd += l1Days;
  }
  return events;
}

export function calculateAstroZodiacalReleasing(
  natalJd: number,
  targetJd: number,
  latitude: number,
  longitude: number,
  zodiac: Zodiac = 'tropical',
  engine: Engine = getEngine(),
) {
  const spiritAt = zrAt(engine, natalJd, targetJd, latitude, longitude, 'spirit', zodiac);
  const fortuneAt = zrAt(engine, natalJd, targetJd, latitude, longitude, 'fortune', zodiac);

  const spiritSignIndex = signIndexFromName(spiritAt.lot_sign);
  const fortuneSignIndex = signIndexFromName(fortuneAt.lot_sign);

  const buildLot = (
    lot: 'spirit' | 'fortune',
    raw: typeof spiritAt,
    lotSignIndex: number,
  ) => {
    const timelineL1 = zrRelease(lotSignIndex, natalJd, 1, 90);
    const activeL1Timeline = timelineL1.find((p) => p.start <= targetJd && targetJd < p.end);

    const levelEntries = [
      { level: 1 as const, sign: raw.l1 },
      { level: 2 as const, sign: raw.l2 },
      { level: 3 as const, sign: raw.l3 },
      { level: 4 as const, sign: raw.l4 },
    ]
      .filter((item): item is { level: 1 | 2 | 3 | 4; sign: string } => Boolean(item.sign))
      .map((item) => {
        const signIndex = signIndexFromName(item.sign);
        const rulerKey = TRADITIONAL_RULER_BY_SIGN[signIndex];
        return {
          level: item.level,
          signIndex,
          signZh: WESTERN_SIGNS_ZH[signIndex],
          rulerZh: PLANET_NAMES_ZH[rulerKey] ?? rulerKey,
          isPeakFromFortune: isAngularRelativeTo(signIndex, fortuneSignIndex),
          isPeakFromSpirit: isAngularRelativeTo(signIndex, spiritSignIndex),
          ...(item.level === 1 && activeL1Timeline
            ? {
                startDate: jdToIsoUtc(activeL1Timeline.start).slice(0, 10),
                endDate: jdToIsoUtc(activeL1Timeline.end).slice(0, 10),
                isLoosingOfBond: activeL1Timeline.lb,
              }
            : {}),
        };
      });

    const loosingOfBondEvents = computeLoosingOfBondTimeline(lotSignIndex, natalJd, 90);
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
      activeLevels: levelEntries,
      loosingOfBondEvents,
      peakSummary,
    };
  };

  const spirit = buildLot('spirit', spiritAt, spiritSignIndex);
  const fortune = buildLot('fortune', fortuneAt, fortuneSignIndex);

  return {
    isDayChart: spiritAt.day,
    sectZh: spiritAt.day ? ('日生盘' as const) : ('夜生盘' as const),
    spirit,
    fortune,
    summaryText:
      `${spiritAt.day ? '日生盘' : '夜生盘'}｜精神点（${spirit.lotSignZh}）当前：${spirit.activeLevels.map((l) => `L${l.level}:${l.signZh}`).join(' > ') || '超出周期'}；` +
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

function lonDeltaDeg(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return Number(diff.toFixed(2));
}

/** 注意：caelus `astrocartography` 的 asc/dsc 点坐标格式为 [lon, lat] */
function interpolateCurveLonAtLat(points: Array<[number, number]>, targetLat: number): number | null {
  if (!points.length) return null;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < points.length; i++) {
    const d = Math.abs(points[i][1] - targetLat);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestDist <= 5 ? points[bestIdx][0] : null;
}

export function calculateAstrocartographySummary(
  natalJd: number,
  options?: {
    bodies?: BodyId[];
    latBand?: [number, number];
    maxOrbDeg?: number;
  },
  engine: Engine = getEngine(),
) {
  const bodies: BodyId[] = options?.bodies ?? [
    'sun', 'moon', 'mercury', 'venus', 'mars',
    'jupiter', 'saturn', 'uranus', 'neptune', 'pluto',
  ];
  const latBand: [number, number] = options?.latBand ?? [20, 55];
  const maxOrbDeg = options?.maxOrbDeg ?? 2.5;

  const rawAcg = astrocartography(engine, natalJd, bodies, -60, 60, 5);

  const bodyLines = bodies.flatMap((body) => {
    const line = rawAcg[body];
    if (!line) return [];
    const filterBand = (pts: Array<[number, number]>) =>
      pts.filter(([, lat]) => lat >= latBand[0] && lat <= latBand[1]);
    const toRange = (pts: Array<[number, number]>) => {
      if (!pts.length) return null;
      const lons = pts.map(([lon]) => lon);
      return {
        minLon: Number(Math.min(...lons).toFixed(2)),
        maxLon: Number(Math.max(...lons).toFixed(2)),
        sampleMidLon: Number(lons[Math.floor(lons.length / 2)].toFixed(2)),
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

      const dMc = lonDeltaDeg(city.lonEast, line.mc);
      if (dMc <= maxOrbDeg) hits.push({ body, bodyZh, angle: 'MC', lonDeltaDeg: dMc });
      const dIc = lonDeltaDeg(city.lonEast, line.ic);
      if (dIc <= maxOrbDeg) hits.push({ body, bodyZh, angle: 'IC', lonDeltaDeg: dIc });

      const ascLon = interpolateCurveLonAtLat(line.asc, city.lat);
      if (ascLon !== null) {
        const dAsc = lonDeltaDeg(city.lonEast, ascLon);
        if (dAsc <= maxOrbDeg) hits.push({ body, bodyZh, angle: 'ASC', lonDeltaDeg: dAsc });
      }

      const dscLon = interpolateCurveLonAtLat(line.dsc, city.lat);
      if (dscLon !== null) {
        const dDsc = lonDeltaDeg(city.lonEast, dscLon);
        if (dDsc <= maxOrbDeg) hits.push({ body, bodyZh, angle: 'DSC', lonDeltaDeg: dDsc });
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
  warning: string | null;
}

export function sphericalGeoMidpoint(
  latA: number,
  lonEastA: number,
  latB: number,
  lonEastB: number,
): GeoMidpointResult {
  const rad = Math.PI / 180;
  const deg = 180 / Math.PI;
  const phi1 = latA * rad;
  const lam1 = lonEastA * rad;
  const phi2 = latB * rad;
  const lam2 = lonEastB * rad;

  const x = Math.cos(phi1) * Math.cos(lam1) + Math.cos(phi2) * Math.cos(lam2);
  const y = Math.cos(phi1) * Math.sin(lam1) + Math.cos(phi2) * Math.sin(lam2);
  const z = Math.sin(phi1) + Math.sin(phi2);

  const norm = Math.sqrt(x * x + y * y + z * z);
  if (norm < 1e-12) {
    return {
      latitude: 0,
      longitude: Number((((lonEastA + lonEastB) / 2 + 540) % 360 - 180).toFixed(6)),
      isAntipodalDegenerate: true,
      warning: '双方出生地近似地球对跖点（球面中点不唯一），已触发安全退化坐标。',
    };
  }

  return {
    latitude: Number((Math.atan2(z, Math.sqrt(x * x + y * y)) * deg).toFixed(6)),
    longitude: Number((Math.atan2(y, x) * deg).toFixed(6)),
    isAntipodalDegenerate: false,
    warning: null,
  };
}

const SYNASTRY_ASPECT_RULES = [
  { type: 'conjunction', label: '合相', angle: 0, orb: 8 },
  { type: 'sextile', label: '六合', angle: 60, orb: 4 },
  { type: 'square', label: '刑相', angle: 90, orb: 6 },
  { type: 'trine', label: '拱相', angle: 120, orb: 6 },
  { type: 'opposition', label: '冲相', angle: 180, orb: 8 },
] as const;

export function buildDerivedChartSummary(
  title: string,
  jdUt: number,
  geo: GeoMidpointResult,
  houseSystem: HouseSystem = 'placidus',
  zodiac: Zodiac = 'tropical',
  engine: Engine = getEngine(),
) {
  const chart = engine.chartAt(jdUt, geo.latitude, geo.longitude, { houseSystem, zodiac });
  const keys = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const;
  const bodies = keys.flatMap((key) => {
    const b = chart.bodies[key];
    if (!b) return [];
    const lon = normalizeDeg(b.lon);
    const signIndex = getSignIndex(lon);
    return [
      {
        id: key,
        name: PLANET_NAMES_ZH[key] ?? key,
        longitude: Number(lon.toFixed(4)),
        signIndex,
        sign: WESTERN_SIGNS_ZH[signIndex],
        degreeInSign: Number((lon % 30).toFixed(2)),
        house: b.house,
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
            deviation: Number(deviation.toFixed(2)),
          });
          break;
        }
      }
    }
  }
  tightAspects.sort((x, y) => x.deviation - y.deviation);

  const ascLon = normalizeDeg(chart.angles.asc);
  const mcLon = normalizeDeg(chart.angles.mc);
  const houses = chart.cusps.slice(0, 12).map((cusp, idx) => {
    const lon = normalizeDeg(cusp);
    const signIdx = getSignIndex(lon);
    return {
      house: idx + 1,
      longitude: Number(lon.toFixed(4)),
      sign: WESTERN_SIGNS_ZH[signIdx],
      degreeInSign: Number((lon % 30).toFixed(2)),
    };
  });

  return {
    title,
    utcDateTime: jdToIsoUtc(jdUt),
    julianDay: jdUt,
    coordinates: geo,
    houseSystem: chart.houseSystem,
    ascendant: {
      longitude: Number(ascLon.toFixed(4)),
      sign: WESTERN_SIGNS_ZH[getSignIndex(ascLon)],
      degreeInSign: Number((ascLon % 30).toFixed(2)),
    },
    mc: {
      longitude: Number(mcLon.toFixed(4)),
      sign: WESTERN_SIGNS_ZH[getSignIndex(mcLon)],
      degreeInSign: Number((mcLon % 30).toFixed(2)),
    },
    angles: [
      {
        id: 'ascendant',
        name: '上升',
        longitude: Number(ascLon.toFixed(4)),
        sign: WESTERN_SIGNS_ZH[getSignIndex(ascLon)],
        degreeInSign: Number((ascLon % 30).toFixed(2)),
      },
      {
        id: 'midheaven',
        name: '天顶',
        longitude: Number(mcLon.toFixed(4)),
        sign: WESTERN_SIGNS_ZH[getSignIndex(mcLon)],
        degreeInSign: Number((mcLon % 30).toFixed(2)),
      },
    ],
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
  engine: Engine = getEngine(),
) {
  const jdDavison = (person1.julianDay + person2.julianDay) / 2;
  const geoDavison = sphericalGeoMidpoint(
    person1.latitude,
    person1.longitude,
    person2.latitude,
    person2.longitude,
  );
  return buildDerivedChartSummary('时空盘（Davison 真实关系实体盘）', jdDavison, geoDavison, houseSystem, zodiac, engine);
}

export function calculateMarksCharts(
  person1: { label: string; julianDay: number; latitude: number; longitude: number },
  person2: { label: string; julianDay: number; latitude: number; longitude: number },
  houseSystem: HouseSystem = 'placidus',
  zodiac: Zodiac = 'tropical',
  engine: Engine = getEngine(),
) {
  const jdDavison = (person1.julianDay + person2.julianDay) / 2;
  const geoDavison = sphericalGeoMidpoint(
    person1.latitude,
    person1.longitude,
    person2.latitude,
    person2.longitude,
  );

  const jdMarks1 = (person1.julianDay + jdDavison) / 2;
  const geoMarks1 = sphericalGeoMidpoint(
    person1.latitude,
    person1.longitude,
    geoDavison.latitude,
    geoDavison.longitude,
  );

  const jdMarks2 = (person2.julianDay + jdDavison) / 2;
  const geoMarks2 = sphericalGeoMidpoint(
    person2.latitude,
    person2.longitude,
    geoDavison.latitude,
    geoDavison.longitude,
  );

  return {
    person1ToPerson2: buildDerivedChartSummary(
      `${person1.label}对${person2.label} 马克思盘（内心投射盘）`,
      jdMarks1,
      geoMarks1,
      houseSystem,
      zodiac,
      engine,
    ),
    person2ToPerson1: buildDerivedChartSummary(
      `${person2.label}对${person1.label} 马克思盘（内心投射盘）`,
      jdMarks2,
      geoMarks2,
      houseSystem,
      zodiac,
      engine,
    ),
  };
}
