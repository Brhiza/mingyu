import copy from './vedic/data/vedic-interpretation.json';

import { bulletList, formatSections, kvLines, fillTemplate } from './shared/declarative';
import chartTables from './vedic/chart-tables.json';
import { ASTROLOGY_TOPIC_LABELS } from './situation-digest/astrology-topic-labels';
import vedicData from './classics/data/vedic.json';
import { julianDayToTimestamp, timestampToJulianDay } from './astronomy/ephemeris';
import { normalizeLongitude as normalizeDeg, shortestArcDegrees as angularDistanceDeg, zodiacSignIndex as getSignIndex } from './astronomy/circle-math';
import {
  DEG,
  gast,
  lunarEclipses,
  solarEclipses,
  YOGINI_LORDS,
  YOGINIS,
  NAK_SPAN,
  startingYogini,
  VIMSHOTTARI_ORDER,
  VIMSHOTTARI_YEARS,
  dhanaYogas,
  kemadruma,
  nakshatra,
  rajaYogas,
  yogakarakas,
  varga,
  detectYogas,
  YOGA_PLANETS,
  type Zodiac,
} from 'caelus';
import { embeddedEphemeris } from './astrology/ephemeris';
import { solarDayNightArc } from './astrology/planetary-hour';
import type { z } from 'zod';
import { sameJsonValue } from '../core/json-value';
import { formatSchoolGuidance } from '../prompt/prompt-selection';
import type { vedicInput } from '../schemas/index';
import { correctBirthClock, resolveBirthClock } from './birth-time';
import { formatClassicExcerpts, type ClassicExcerpt } from './classics/index';
import { buildMethodSituationDigest } from './situation-digest';
import { ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, calculateAshtottariBirth, isAshtottariApplicable, locateAshtottariMansion } from './vedic/ashtottari';
import { ASHTAKAVARGA_PLANETS, calculateAshtakavarga, SAV_GRADE_LABELS, type AshtakavargaPlanet } from './vedic/ashtakavarga';
import { calculateShadbala } from './vedic/shadbala';
import { evaluateClassicalYogas, type YogaPlacement } from './vedic/yogas';
export type { VedicYogaItem } from './vedic/yogas';
import { ASHTAKOOTA_PERSPECTIVE_LABELS, calculateAshtakoota } from './vedic/ashtakoota';
import { isVedicEphemerisYear, normalizeVedicReferenceTime, VEDIC_EPHEMERIS_RANGE } from './vedic/ephemeris-range';
import {
  DHAIYA_LABELS, evaluateGochara, evaluateVedicDoshas, KALA_SARPA_STATUS_LABELS,
  MANGALIK_SEVERITY_LABELS, SADE_SATI_LABELS, TRANSIT_OUTLOOK_LABELS, TRANSIT_WEIGHT_LABELS,
} from './vedic/dosha';
import {
  GRAHA_DIGNITY_RULES,
  isMoolatrikona,
  GRAHA_NAMES,
  NAKSHATRAS_27,
  RASHIS,
  VEDIC_AYANAMSA_LABELS,
  VEDIC_SCHOOL_LABELS,
  YOGAKARAKA_BY_LAGNA,
  type AyanamsaSchool,
  type GrahaKey,
  type NodeModel,
} from './vedic/constants';

const VEDIC_CLASSICS = vedicData as readonly ClassicExcerpt[];

export function formatVedicClassics(include?: boolean): string {
  return include
    ? formatClassicExcerpts(VEDIC_CLASSICS, '典籍片段', copy.classics)
    : '';
}

type Input = z.infer<typeof vedicInput>;
export type VedicSource = Pick<Input, 'birth' | 'birth2' | 'referenceTime' | 'options' | 'prompt'>;

export const DAY_PER_DASHA_YEAR = 365.25;

export function dashamshaSignIndex(longitude: number): number {
  const lon = normalizeDeg(longitude);
  const sign = getSignIndex(lon);
  // 奇数星座从本座起，偶数星座从该座的第九座起。
  return (sign + (sign % 2) * 8 + Math.floor((lon % 30) / 3)) % 12;
}

function wholeSignHouse(signIndex: number, lagnaSignIndex: number): number {
  return ((signIndex - lagnaSignIndex + 12) % 12) + 1;
}

export function normalizeGrahaName(raw: unknown): GrahaKey {
  const s = String(raw ?? '').toLowerCase().trim();
  if (s === 'true_node' || s === 'mean_node' || s === 'rahu') return 'rahu';
  if (s === 'south_node' || s === 'ketu') return 'ketu';
  if (s in GRAHA_NAMES) return s as GrahaKey;
  return 'sun';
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
  d9SignIndex: number;
  d9SignZh: string;
  d9House: number;
  d10SignIndex: number;
  d10SignZh: string;
  d10House: number;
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

export interface VimshottariMahaPeriod {
  lord: GrahaKey;
  lordZh: string;
  years: number;
  startJd: number;
  endJd: number;
  startIso: string;
  endIso: string;
  startYearMonth: string;
  endYearMonth: string;
  isActive: boolean;
}

function evaluateDignity(
  key: GrahaKey,
  signIndex: number,
  signDeg: number
): { state: VedicPlacement['dignityState']; zh: string } {
  const rule = GRAHA_DIGNITY_RULES[key];
  if (isMoolatrikona(key, signIndex, signDeg)) return { state: 'moolatrikona', zh: '根本三方' };
  if (signIndex === rule.exaltation.sign) {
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

function isCombustToSun(
  key: GrahaKey,
  lon: number,
  sunLon: number,
  retrograde: boolean,
): boolean {
  if (key === 'sun' || key === 'rahu' || key === 'ketu') return false;
  const orb = chartTables.combustionOrbs[key];
  return angularDistanceDeg(lon, sunLon) <= (retrograde ? orb.retrograde : orb.direct);
}

function buildGrahaDrishtiNetwork(grahas: Record<GrahaKey, VedicPlacement>): GrahaDrishtiEdge[] {
  const edges: GrahaDrishtiEdge[] = [];
  const allKeys = Object.keys(grahas) as GrahaKey[];
  const occupants: GrahaKey[][] = Array.from({ length: 13 }, () => []);
  for (const key of allKeys) occupants[grahas[key].houseD1].push(key);
  for (const from of allKeys) {
    const g = grahas[from];
    const aspects = [7, ...GRAHA_DIGNITY_RULES[from].specialAspects];
    for (const asp of aspects) {
      const toHouse = ((g.houseD1 + asp - 2) % 12) + 1;
      const targets = occupants[toHouse].filter((key) => key !== from);
      edges.push({
        from,
        fromZh: g.zhName,
        fromHouse: g.houseD1,
        toHouse,
        aspectOrder: asp,
        targetsInHouse: targets,
        note: `${g.zhName}(第${g.houseD1}宫)以第${asp}宫相位照第${toHouse}宫${
          targets.length > 0 ? `（宫内星：${targets.map((t) => GRAHA_NAMES[t].zh).join('、')}）` : ''
        }`,
      });
    }
  }
  return edges;
}

type DashaPeriod<Lord extends string> = { lord: Lord; start: number; end: number };

const dashaBoundaryMs = (jd: number) => Math.round(julianDayToTimestamp(jd));

function dashaTime(jd: number, targetMs: number | undefined) {
  return targetMs === undefined ? jd : dashaBoundaryMs(jd);
}

function activePeriodIndex<Lord extends string>(periods: readonly DashaPeriod<Lord>[], jd: number, targetMs?: number) {
  const target = targetMs ?? jd;
  let low = 0;
  let high = periods.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (dashaTime(periods[mid].end, targetMs) <= target) low = mid + 1;
    else high = mid;
  }
  return low < periods.length && dashaTime(periods[low].start, targetMs) <= target ? low : -1;
}

function dashaPeriodIso(period: DashaPeriod<string>) {
  return { startIso: new Date(dashaBoundaryMs(period.start)).toISOString(), endIso: new Date(dashaBoundaryMs(period.end)).toISOString() };
}

function dashaTimeline<Lord extends string>(
  order: readonly Lord[], years: Record<Lord, number>, first: Lord,
  natalJd: number, balanceYears: number,
) {
  const firstIndex = order.indexOf(first);
  const periods: DashaPeriod<Lord>[] = [];
  let start = natalJd - (years[first] - balanceYears) * DAY_PER_DASHA_YEAR;
  for (let i = 0; i < order.length; i++) {
    const lord = order[(firstIndex + i) % order.length];
    const end = start + years[lord] * DAY_PER_DASHA_YEAR;
    periods.push({ lord, start, end });
    start = end;
  }
  return periods;
}

function activeSubdivision<Lord extends string>(
  parent: DashaPeriod<Lord>, order: readonly Lord[], years: Record<Lord, number>, targetJd: number, targetMs?: number,
) {
  const first = order.indexOf(parent.lord);
  const total = order.reduce((sum, lord) => sum + years[lord], 0);
  const target = targetMs ?? targetJd;
  let start = parent.start;
  let weight = 0;
  for (let i = 0; i < order.length; i++) {
    const lord = order[(first + i) % order.length];
    weight += years[lord];
    const end = i === order.length - 1 ? parent.end : parent.start + (parent.end - parent.start) * weight / total;
    if (dashaTime(start, targetMs) <= target && target < dashaTime(end, targetMs)) return { lord, start, end };
    start = end;
  }
  return undefined;
}

const yoginiYears = Object.fromEntries(YOGINIS.map((lord, i) => [lord, i + 1])) as Record<(typeof YOGINIS)[number], number>;

async function calculateVedicNatal(birth: Input['birth'], options: Input['options']) {
  if (!isVedicEphemerisYear(birth.year)) throw new Error(`印度占星出生年须在 ${VEDIC_EPHEMERIS_RANGE}。`);
  if (Math.abs(birth.latitude) === 90) throw new Error('地理极点无法确定完整印占命宫。');

  const ayanamsa: AyanamsaSchool = options?.ayanamsa ?? 'lahiri';
  const zodiacId: Zodiac = `sidereal:${ayanamsa}`;
  const nodeModel: NodeModel = options?.nodeModel ?? 'true';
  const nodeBodyKey = nodeModel === 'true' ? 'true_node' : 'mean_node';

  const clock = {
    year: birth.year,
    month: birth.month,
    day: birth.day,
    hour: birth.hour,
    minute: birth.minute,
    second: birth.second ?? 0,
    timezone: birth.timezone,
    timeZoneId: birth.timeZoneId,
    ...(birth.useTrueSolarTime ? { timeStandard: 'true-solar' as const, longitude: birth.longitude } : {}),
  };
  const resolved = resolveBirthClock(clock);
  const corrected = await correctBirthClock(clock, resolved);
  const natalJdUt = timestampToJulianDay(resolved.utcTimestamp);

  const engine = embeddedEphemeris;
  const d1Chart = engine.chartAt(natalJdUt, birth.latitude, birth.longitude, {
    houseSystem: 'whole_sign',
    zodiac: zodiacId,
    aspects: {}, // 印占使用 Graha Drishti。
  });

  const lagnaLon = normalizeDeg(d1Chart.angles.asc);
  const divisionalSigns = (lon: number) => ({
    d9SignIndex: ((varga(lon, 9).sign_index % 12) + 12) % 12,
    d10SignIndex: dashamshaSignIndex(lon),
  });
  const ascendant = divisionalSigns(lagnaLon);
  const lagnaSign = getSignIndex(lagnaLon);
  const sunLon = normalizeDeg(d1Chart.bodies.sun.lon);

  function place(key: VedicPlacement['key'], lon: number, speed: number, retrograde: boolean) {
    const { d9SignIndex, d10SignIndex } = divisionalSigns(lon);
    const signIndex = getSignIndex(lon);
    const { zhCN: signZh, sanskrit: signSanskrit } = RASHIS[signIndex];
    const rawNakshatra = nakshatra(lon);
    const { index, sanskrit, zhCN, suyaoZh, lord } = NAKSHATRAS_27[((rawNakshatra.index % 27) + 27) % 27];
    const name = key === 'lagna' ? { zh: '上升点（命宫）', sanskrit: 'Lagna' } : GRAHA_NAMES[key];
    const dignity = key === 'lagna' ? { state: 'neutral' as const, zh: '命宫基准点' }
      : evaluateDignity(key, signIndex, lon % 30);
    const placement: VedicPlacement = {
      key, zhName: name.zh, sanskritName: name.sanskrit,
      lon: Number(lon.toFixed(4)), signIndex, signZh, signSanskrit, signDeg: Number((lon % 30).toFixed(4)),
      houseD1: wholeSignHouse(signIndex, lagnaSign), retrograde, speed: Number(speed.toFixed(4)),
      nakshatra: { index, sanskrit, zhCN, suyaoZh, pada: rawNakshatra.pada, lord, lordZh: GRAHA_NAMES[lord].zh },
      dignityState: dignity.state, dignityZh: dignity.zh,
      isCombust: key !== 'lagna' && isCombustToSun(key, lon, sunLon, retrograde),
      isVargottama: signIndex === d9SignIndex,
      d9SignIndex, d9SignZh: RASHIS[d9SignIndex].zhCN, d9House: wholeSignHouse(d9SignIndex, ascendant.d9SignIndex),
      d10SignIndex, d10SignZh: RASHIS[d10SignIndex].zhCN, d10House: wholeSignHouse(d10SignIndex, ascendant.d10SignIndex),
    };
    return { placement, raw: { lon, signIndex, d9SignIndex, isCombust: placement.isCombust } };
  }
  const lagna = place('lagna', lagnaLon, 0, false).placement;
  const grahas = {} as Record<GrahaKey, VedicPlacement>;
  const rawGrahas = {} as Record<GrahaKey, YogaPlacement>;
  for (const key of [...ASHTAKAVARGA_PLANETS, 'rahu', 'ketu'] as const) {
    const isNode = key === 'rahu' || key === 'ketu';
    const body = d1Chart.bodies[isNode ? nodeBodyKey : key];
    if (isNode && !body) throw new Error(`印占盘面缺少交点：${nodeBodyKey}`);
    const lon = key === 'ketu' ? normalizeDeg(body.lon + 180) : body.lon;
    const { placement, raw } = place(key, lon, body.speed, body.retrograde);
    grahas[key] = placement;
    rawGrahas[key] = raw;
  }

  return {
    lagna, grahas, rawGrahas, d1Chart, natalJdUt,
    basis: {
      utcDateTime: new Date(resolved.utcTimestamp).toISOString(),
      timezone: resolved.timezone,
      julianDay: natalJdUt,
      coordinates: {
        latitude: birth.latitude,
        longitude: birth.longitude,
        accuracy: birth.coordinateAccuracy ?? 'unspecified',
      },
      ayanamsa,
      ayanamsaLabel: VEDIC_AYANAMSA_LABELS[ayanamsa],
      zodiacId,
      nodeModel,
      houseSystem: 'whole_sign' as const,
      trueSolarTimeCorrection: corrected.correction ?? null,
      engine: 'caelus 0.24.1',
    },
  };
}

// 入宿、出宿时刻只取决于出生瞬时及恒星黄道岁差，可在同一命盘追问时复用。
const ashtottariBirthCache = new Map<string, ReturnType<typeof calculateAshtottariBirth>>();
function natalAshtottari(julianDay: number, moonLongitude: number, zodiac: Zodiac) {
  const key = `${zodiac}:${julianDay}`;
  const cached = ashtottariBirthCache.get(key);
  if (cached) return cached;
  const result = calculateAshtottariBirth(julianDay, moonLongitude, (jd) =>
    embeddedEphemeris.longitude('moon', jd, { zodiac }));
  if (ashtottariBirthCache.size >= 128) ashtottariBirthCache.delete(ashtottariBirthCache.keys().next().value!);
  ashtottariBirthCache.set(key, result);
  return result;
}

export function calculateVedicData(source: VedicSource, currentTime?: string) {
  return calculateVedicChart(source, currentTime);
}

function formatVimTimeline(periods: DashaPeriod<GrahaKey>[], natalJdUt: number): VimshottariMahaPeriod[] {
  return periods.map(({ lord, start, end }, idx) => {
    const startJd = idx === 0 ? natalJdUt : start;
    const { startIso, endIso } = dashaPeriodIso({ lord, start: startJd, end });
    return {
      lord,
      lordZh: GRAHA_NAMES[lord].zh,
      years: Number(((end - startJd) / DAY_PER_DASHA_YEAR).toFixed(2)),
      startJd,
      endJd: end,
      startIso, endIso,
      startYearMonth: startIso.slice(0, 7),
      endYearMonth: endIso.slice(0, 7),
      isActive: false,
    };
  });
}

function formatYoginiTimeline(periods: DashaPeriod<(typeof YOGINIS)[number]>[], natalJdUt: number) {
  return periods.map(({ lord, start, end }, idx) => ({
    yogini: lord, lord: YOGINI_LORDS[lord], startJd: idx === 0 ? natalJdUt : start, endJd: end,
    isActive: false,
  }));
}

async function buildVedicNatal(
  birth: Input['birth'], secondBirth: Input['birth2'], options: Input['options']
) {
  const [natal, secondNatal] = await Promise.all([
    calculateVedicNatal(birth, options),
    secondBirth ? calculateVedicNatal(secondBirth, options) : null,
  ]);
  const { lagna, grahas, rawGrahas, basis, d1Chart, natalJdUt } = natal;
  const lagnaSignIndex = lagna.signIndex;

  const moonLon = rawGrahas.moon.lon;
  const natalMansion = nakshatra(moonLon);
  const firstVim = VIMSHOTTARI_ORDER[natalMansion.index % VIMSHOTTARI_ORDER.length];
  const firstYogini = YOGINIS[startingYogini(natalMansion.index)];
  const remaining = 1 - natalMansion.pos / NAK_SPAN;
  const vimBalanceYears = remaining * VIMSHOTTARI_YEARS[firstVim];
  const vimPeriods = dashaTimeline(VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, firstVim, natalJdUt, vimBalanceYears);
  const yoginiPeriods = dashaTimeline(YOGINIS, yoginiYears, firstYogini, natalJdUt, remaining * yoginiYears[firstYogini]);
  const ashtMansion = locateAshtottariMansion(moonLon);
  const ashtApplicable = isAshtottariApplicable(lagnaSignIndex, grahas[RASHIS[lagnaSignIndex].lord].signIndex, grahas.rahu.signIndex);
  const ashtBirth = ashtApplicable ? natalAshtottari(natalJdUt, moonLon, basis.zodiacId) : null;
  const ashtPeriods = ashtBirth ? dashaTimeline(ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, ashtBirth.startLord, natalJdUt, ashtBirth.balanceYears) : [];

  const drishtiNetwork = buildGrahaDrishtiNetwork(grahas);
  const ascSign = getSignIndex(d1Chart.angles.asc);
  const yogaSigns = Object.fromEntries(YOGA_PLANETS.map((body) => [body, getSignIndex(d1Chart.bodies[body].lon)])) as Parameters<typeof detectYogas>[0];
  const engineYogasRaw = detectYogas(yogaSigns, ascSign);
  const engineKemadrumaRaw = kemadruma(yogaSigns);
  const engineRajaYogasRaw = { raja: rajaYogas(yogaSigns, ascSign), yogakarakas: yogakarakas(ascSign) };
  const engineDhanaYogasRaw = dhanaYogas(yogaSigns, ascSign);

  const yogakarakaPlanets = YOGAKARAKA_BY_LAGNA[lagnaSignIndex] ?? [];
  const navamshaSigns = Object.fromEntries(ASHTAKAVARGA_PLANETS.map((key) => [key, grahas[key].d9SignIndex])) as Record<AshtakavargaPlanet, number>;
  const apparentSolarHour = normalizeDeg(gast(embeddedEphemeris.data, natalJdUt) / DEG +
    basis.coordinates.longitude - d1Chart.bodies.sun.ra + 180) / 15;
  const elongation = normalizeDeg(d1Chart.bodies.moon.lon - d1Chart.bodies.sun.lon);
  const nearNewMoon = Math.min(elongation, 360 - elongation) <= 4;
  const nearFullMoon = Math.abs(elongation - 180) <= 4;
  // Contact windows are global. Local visibility is independent of this indicator.
  const eclipseAtBirth = nearNewMoon && solarEclipses(embeddedEphemeris, natalJdUt - 1, natalJdUt + 1)
    .some(({ begin, end }) => begin <= natalJdUt && natalJdUt <= end) ? 'solar'
    : nearFullMoon && lunarEclipses(embeddedEphemeris, natalJdUt - 1, natalJdUt + 1)
      .some(({ penumbralBegin, penumbralEnd }) =>
        penumbralBegin !== null && penumbralEnd !== null && penumbralBegin <= natalJdUt && natalJdUt <= penumbralEnd)
      ? 'lunar' : null;
  const shadbala = calculateShadbala({
    zone: { timezone: birth.timezone, timeZoneId: birth.timeZoneId },
    planets: d1Chart.bodies, navamshaSigns, ascendant: d1Chart.angles.asc, midheaven: d1Chart.angles.mc,
    julianDay: natalJdUt, longitude: basis.coordinates.longitude, apparentSolarHour,
    nodes: { rahu: rawGrahas.rahu.lon, ketu: rawGrahas.ketu.lon }, moonLatitude: d1Chart.bodies.moon.lat,
    solarArc: solarDayNightArc(embeddedEphemeris, natalJdUt, basis.coordinates.latitude, basis.coordinates.longitude),
    eclipseAtBirth,
  });
  const verifiedYogas = evaluateClassicalYogas(lagnaSignIndex, rawGrahas, shadbala.phase);
  const vargottama = {
    lagna: lagna.isVargottama,
    matches: [lagna, ...Object.values(grahas)]
      .filter((placement) => placement.isVargottama)
      .map(({ key, zhName, signIndex, signZh, dignityState, houseD1, d9House }) => ({
        key, zhName, signIndex, signZh, dignityState, houseD1, d9House,
      })),
  };

  const karakaRoles = ['AK', 'AmK', 'BK', 'MK', 'PK', 'GK', 'DK'] as const;
  const karakaDegree = (key: AshtakavargaPlanet) => rawGrahas[key].lon % 30;
  const rankedKarakas = [...ASHTAKAVARGA_PLANETS].sort((a, b) => karakaDegree(b) - karakaDegree(a))
    .map((key) => grahas[key]);
  const atmakaraka = rankedKarakas[0];
  const charakarakas = rankedKarakas.map(({ key, zhName, signDeg, signIndex, d9SignIndex }, index) =>
    ({ role: karakaRoles[index], key, zhName, signDeg, signIndex, d9SignIndex }));
  const karakamshaLagna = { signIndex: atmakaraka.d9SignIndex, signZh: atmakaraka.d9SignZh };

  const houses = Array.from({ length: 12 }, (_, idx) => {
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

  const limitations = [...chartTables.limitations];
  if (birth.coordinateAccuracy !== 'user-provided') limitations.push(chartTables.approximateCoordinates);

  const { sun, moon, mars, mercury, jupiter, venus, saturn } = yogaSigns;
  const ashtakavarga = calculateAshtakavarga({ lagna: lagnaSignIndex, sun, moon, mars, mercury, jupiter, venus, saturn });
  const partner = secondNatal && {
    basis: secondNatal.basis,
    lagna: secondNatal.lagna,
    grahas: secondNatal.grahas,
    doshas: evaluateVedicDoshas(secondNatal.rawGrahas, secondNatal.lagna.signIndex),
    warnings: secondNatal.d1Chart.warnings,
  };
  const doshas = evaluateVedicDoshas(rawGrahas, lagnaSignIndex, true, partner?.doshas.manglik);
  const genderBasedPerspective = birth.gender === 'male' && secondBirth?.gender === 'female' ? 'p1_as_groom'
    : birth.gender === 'female' && secondBirth?.gender === 'male' ? 'p2_as_groom' : null;
  const compatibility = partner && secondNatal && calculateAshtakoota(
    toAshtakootaPerson(grahas.moon, moonLon, doshas.manglik),
    toAshtakootaPerson(partner.grahas.moon, secondNatal.rawGrahas.moon.lon, partner.doshas.manglik),
    options?.perspective,
  );
  const synastry = compatibility && {
    ...compatibility,
    genderBasedPerspective,
    genderBasedPerspectiveLabel: genderBasedPerspective ? ASHTAKOOTA_PERSPECTIVE_LABELS[genderBasedPerspective] : null,
  };
  const tenthLord = grahas[houses[9].lord];
  const yogakarakaNames = yogakarakaPlanets.map((p) => GRAHA_NAMES[p].zh);

  return {
    rawGrahas, natalJdUt, firstYogini, vimPeriods, yoginiPeriods, ashtPeriods,
    ashtApplicable, ashtMansion, ashtBirth, partner, synastry,
    data: {
      basis,
      lagna,
      grahas,
      houses,
      dashamsha: {
        lagna: { signIndex: lagna.d10SignIndex, signZh: lagna.d10SignZh },
        tenthLord: { key: tenthLord.key, nameZh: tenthLord.zhName, d10SignZh: tenthLord.d10SignZh, d10House: tenthLord.d10House },
      },
      charakarakas,
      karakamshaLagna,
      atmakaraka: {
        key: atmakaraka.key,
        zhName: atmakaraka.zhName,
        signZh: atmakaraka.signZh,
        signDeg: atmakaraka.signDeg,
        houseD1: atmakaraka.houseD1,
        d9SignZh: atmakaraka.d9SignZh,
      },
      yogakarakas: {
        planets: [...yogakarakaPlanets],
        planetsZh: yogakarakaNames,
        explanation: fillTemplate(yogakarakaNames.length ? copy.yogakaraka : copy.noYogakaraka, {
          sign: lagna.signZh, planets: yogakarakaNames.join('、'),
        }),
      },
      dashas: {
        firstMahaStartJd: vimPeriods[0].start,
        birthMoonNakshatra: {
          ...grahas.moon.nakshatra,
          balanceYears: Number(vimBalanceYears.toFixed(2)),
        },
        vimshottariTimeline: formatVimTimeline(vimPeriods, natalJdUt),
        yoginiTimeline: formatYoginiTimeline(yoginiPeriods, natalJdUt),
      },
      drishtiNetwork,
      shadbala,
      vargottama,
      yogas: {
        verifiedList: verifiedYogas,
        engineRaw: {
          yogas: engineYogasRaw,
          kemadruma: engineKemadrumaRaw,
          rajaYogas: engineRajaYogasRaw,
          dhanaYogas: engineDhanaYogasRaw,
        },
      },
      warnings: d1Chart.warnings,
      limitations,
      ashtakavarga,
      doshas,
    },
  };
}

const recentVedicNatals = new Map<string, ReturnType<typeof buildVedicNatal>>();

function readVedicNatal(source: VedicSource) {
  const { birth, birth2, options } = source;
  const key = JSON.stringify([birth, birth2, options]);
  const cached = recentVedicNatals.get(key);
  if (cached) {
    recentVedicNatals.delete(key);
    recentVedicNatals.set(key, cached);
    return cached;
  }
  // Birth correction can await the calendar. Retain only a private snapshot.
  const pending = buildVedicNatal({ ...birth }, birth2 && { ...birth2 }, options && { ...options });
  if (recentVedicNatals.size >= 32) recentVedicNatals.delete(recentVedicNatals.keys().next().value!);
  recentVedicNatals.set(key, pending);
  void pending.catch(() => {
    if (recentVedicNatals.get(key) === pending) recentVedicNatals.delete(key);
  });
  return pending;
}

function extendDashaTimeline<Lord extends string>(
  periods: DashaPeriod<Lord>[], order: readonly Lord[], years: Record<Lord, number>,
  targetJd: number, targetMs?: number,
) {
  const last = periods.at(-1)!;
  const startsByTarget = (start: number) => targetMs === undefined ? start <= targetJd : dashaBoundaryMs(start) <= targetMs;
  if (!startsByTarget(last.end)) return periods;

  const extended = periods.slice();
  let index = order.indexOf(last.lord) + 1;
  for (let start = last.end; startsByTarget(start); index++) {
    const lord = order[index % order.length];
    const end = start + years[lord] * DAY_PER_DASHA_YEAR;
    extended.push({ lord, start, end });
    start = end;
  }
  return extended;
}

async function calculateVedicChart(source: VedicSource, currentTime: string | undefined) {
  const input = {
    birth: source.birth,
    ...(source.birth2 ? { birth2: source.birth2 } : {}),
    ...(source.referenceTime ? { referenceTime: source.referenceTime } : {}),
    ...(source.options ? { options: source.options } : {}),
    ...(source.prompt ? { prompt: source.prompt } : {}),
  };
  const referenceTime = normalizeVedicReferenceTime(source.referenceTime ?? currentTime ?? Date.now());
  const natal = await readVedicNatal(input);
  const { rawGrahas, natalJdUt, firstYogini, ashtApplicable, ashtMansion, ashtBirth, partner, synastry } = natal;
  const { basis, lagna, ashtakavarga } = natal.data;
  const lagnaSignIndex = lagna.signIndex;
  const targetMs = Date.parse(referenceTime);
  const targetJdUt = timestampToJulianDay(targetMs);
  const afterBirth = targetMs >= Date.parse(basis.utcDateTime);
  const vimPeriods = extendDashaTimeline(natal.vimPeriods, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, targetMs);
  const yoginiPeriods = extendDashaTimeline(natal.yoginiPeriods, YOGINIS, yoginiYears, targetJdUt);
  const ashtPeriods = ashtBirth
    ? extendDashaTimeline(natal.ashtPeriods, ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, targetJdUt) : natal.ashtPeriods;
  const vimIndex = afterBirth ? activePeriodIndex(vimPeriods, targetJdUt, targetMs) : -1;
  const yoginiIndex = afterBirth ? activePeriodIndex(yoginiPeriods, targetJdUt) : -1;
  const vimMaha = vimIndex >= 0 ? vimPeriods[vimIndex] : undefined;
  const yoginiMaha = yoginiIndex >= 0 ? yoginiPeriods[yoginiIndex] : undefined;
  const ashtMaha = afterBirth ? ashtPeriods[activePeriodIndex(ashtPeriods, targetJdUt)] : undefined;
  const vimAntar = vimMaha && activeSubdivision(vimMaha, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, targetMs);
  const vimPratyantar = vimAntar && activeSubdivision(vimAntar, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, targetMs);
  const yoginiAntar = yoginiMaha && activeSubdivision(yoginiMaha, YOGINIS, yoginiYears, targetJdUt);
  const ashtAntar = ashtMaha && activeSubdivision(ashtMaha, ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, targetJdUt);
  const activeSnapshot = vimMaha && vimAntar ? {
    targetUtcDateTime: new Date(targetMs).toISOString(),
    targetJdUt,
    vimshottari: {
      maha: GRAHA_NAMES[vimMaha.lord].zh, mahaKey: vimMaha.lord,
      antar: GRAHA_NAMES[vimAntar.lord].zh, antarKey: vimAntar.lord,
      pratyantar: vimPratyantar ? GRAHA_NAMES[vimPratyantar.lord].zh : '未知', pratyantarKey: vimPratyantar?.lord ?? null,
      mahaPeriod: dashaPeriodIso({ ...vimMaha, start: Math.max(vimMaha.start, natalJdUt) }),
      antarPeriod: dashaPeriodIso({ ...vimAntar, start: Math.max(vimAntar.start, natalJdUt) }),
      pratyantarPeriod: vimPratyantar ? dashaPeriodIso({ ...vimPratyantar, start: Math.max(vimPratyantar.start, natalJdUt) }) : null,
    },
    yogini: { startYogini: firstYogini, maha: yoginiMaha?.lord ?? null, antar: yoginiAntar?.lord ?? null },
    ashtottari: {
      applicable: ashtApplicable, startLord: ashtMansion.lord, birthMansion: ashtMansion.name,
      balanceYears: ashtBirth?.balanceYears ?? null,
      maha: ashtMaha ? GRAHA_NAMES[ashtMaha.lord].zh : null,
      antar: ashtAntar ? GRAHA_NAMES[ashtAntar.lord].zh : null,
    },
  } : null;

  const { vimshottariTimeline, yoginiTimeline, ...dashaFacts } = natal.data.dashas;
  const vimTimeline = vimPeriods === natal.vimPeriods
    ? vimshottariTimeline.map((period) => ({ ...period })) : formatVimTimeline(vimPeriods, natalJdUt);
  const yogini = yoginiPeriods === natal.yoginiPeriods
    ? yoginiTimeline.map((period) => ({ ...period })) : formatYoginiTimeline(yoginiPeriods, natalJdUt);
  if (vimIndex >= 0) vimTimeline[vimIndex].isActive = true;
  if (yoginiIndex >= 0) yogini[yoginiIndex].isActive = true;

  // Copy cached natal facts before returning them. The transit and active periods
  // were computed for this request and do not share mutable data with the cache.
  const { chart, compatibility } = structuredClone({
    chart: { input, ...natal.data, dashas: dashaFacts },
    compatibility: partner && synastry ? { partner, synastry } : {},
  });
  return {
    ...chart,
    dashas: {
      ...chart.dashas,
      vimshottariTimeline: vimTimeline,
      yoginiTimeline: yogini,
      active: activeSnapshot,
    },
    gochara: evaluateGochara(rawGrahas, lagnaSignIndex, ashtakavarga, {
      referenceTime, zodiac: basis.zodiacId, nodeModel: basis.nodeModel,
      dashaLord: activeSnapshot?.vimshottari.mahaKey, antarKey: activeSnapshot?.vimshottari.antarKey,
    }),
    ...compatibility,
  };
}

function toAshtakootaPerson(moon: VedicPlacement, longitude: number, manglik: ReturnType<typeof evaluateVedicDoshas>['manglik']) {
  return {
    rashiIndex: moon.signIndex,
    degreeInSign: longitude % 30,
    nakshatraIndex: moon.nakshatra.index,
    pada: moon.nakshatra.pada,
    d9RashiIndex: moon.d9SignIndex,
    manglik,
  };
}

type Data = Awaited<ReturnType<typeof calculateVedicData>>;

function renderVedicData(data: Data, question: string, options?: Input['prompt']) {
  const { name, gender, locationName } = data.input.birth;
  const birthMeta = kvLines([['称谓', name], ['性别', gender === 'male' ? '男' : gender === 'female' ? '女' : undefined],
    ['出生地', locationName]]);
  const placementLines = [
    `- 上升：${data.lagna.signZh} ${data.lagna.signDeg.toFixed(2)}°｜${data.lagna.nakshatra.zhCN}第${data.lagna.nakshatra.pada}足｜九分盘${data.lagna.d9SignZh}｜十分盘${data.lagna.d10SignZh}`,
    ...Object.values(data.grahas).map((g) =>
      `- ${g.zhName}：本命第${g.houseD1}宫 ${g.signZh} ${g.signDeg.toFixed(2)}°${g.retrograde ? '〔逆行〕' : ''}${g.isCombust ? '〔日灼〕' : ''}（${g.dignityZh}）｜${g.nakshatra.zhCN}第${g.nakshatra.pada}足，宿主${g.nakshatra.lordZh}｜九分盘第${g.d9House}宫${g.d9SignZh}｜十分盘第${g.d10House}宫${g.d10SignZh}`),
  ].join('\n');
  const houseLines = data.houses
    .map((h) => `第${h.house}宫（${h.signZh}）：宫主${h.lordZh}飞第${h.lordHouseD1}宫`)
    .join('；');
  const activeYogas = data.yogas.verifiedList
        .filter((y) => y.present || y.status === 'suppressed' || y.status === 'weakened')
        .map((y) => {
          const notes = y.counterevidence.map((item) => item.text).join('、');
          return `- ${y.zhName}〔${y.cancelled ? '已破格' : !y.present && y.status === 'weakened' ? '条件性证据' : y.type + (y.status === 'suppressed' ? '格受压制' : '')}〕：${y.evidence}${notes ? `｜反证 ${notes}` : ''}`;
        })
        .join('\n');
  const strengthLine = data.shadbala.ranking.map((entry) =>
        `${entry.rank}. ${GRAHA_NAMES[entry.key].zh} ${entry.totalVirupas.toFixed(1)}/${entry.minimumVirupas}${entry.meetsMinimum ? '达标' : '未达'}`).join('；');
  const vargottamaLine = data.vargottama.matches.map(({ key, zhName, signZh, dignityState }) =>
        `${key === 'lagna' ? '上升' : zhName}${signZh}${dignityState === 'debilitated' ? '（同座仍落陷）' : ''}`).join('、');
  const keyDrishti = bulletList(data.drishtiNetwork.map((edge) => edge.targetsInHouse.length > 0 && edge.note)).join('\n');
  const vimLines = data.dashas.vimshottariTimeline
    .map((d) => `- ${d.startYearMonth} 至 ${d.endYearMonth}：${d.lordZh}大运（${d.years}年）${d.isActive ? '〔当前大运〕' : ''}`)
    .join('\n');
  const active = data.dashas.active;
  const yoginiLord = (period: string | null) => {
    const lord = period ? YOGINI_LORDS[period as keyof typeof YOGINI_LORDS] : undefined;
    return lord ? GRAHA_NAMES[normalizeGrahaName(lord)].zh : '无活跃记录';
  };
  const ashtottariSummary = (active?.ashtottari.applicable ? `${active.ashtottari.maha}／${active.ashtottari.antar}` : '本命未满足罗睺方位条件');
  const activeDashaLine = active
    ? `- 推运参考：${active.targetUtcDateTime}。大运${active.vimshottari.maha}｜中运${active.vimshottari.antar}｜小运${active.vimshottari.pratyantar}。\n- 辅运主星：三十六年制 ${yoginiLord(active.yogini.maha)}／${yoginiLord(active.yogini.antar)}；一百零八年制 ${ashtottariSummary}。`
    : '- 参考时刻无活跃大运记录。';

  const savLines = data.ashtakavarga.savByHouse
        .map((score, index) => `第${index + 1}宫 ${score} 点（${SAV_GRADE_LABELS[data.ashtakavarga.savGradesByHouse[index]]}）`)
        .join('；');
  const { manglik, kalaSarpa } = data.doshas;
  const describeManglik = (result: typeof manglik) =>
    `${MANGALIK_SEVERITY_LABELS[result.effectiveSeverity]}，命中 ${result.hitCount} 个参考点`
        + (result.exemptions.length ? `，原始分级${MANGALIK_SEVERITY_LABELS[result.rawSeverity]}，判定依据：${result.exemptions.map(({ label, effect }) => `${label}（${MANGALIK_SEVERITY_LABELS[effect]}）`).join('、')}` : '');

  const { referenceTime, saturn, jupiter, dasha } = data.gochara;
  const saturnStage = saturn.sadeSatiPhase ? `土星七年半期${SADE_SATI_LABELS[saturn.sadeSatiPhase]}`
    : saturn.dhaiyaType ? DHAIYA_LABELS[saturn.dhaiyaType] : '未处于七年半期或小土星期';
  const jupiterOutlook = jupiter.effectiveOutlook;
  const vedhaTail = '，原属吉位，效力降为调整位';
  const dashaVedhaNote = jupiter.vedhaActive && dasha.dashaTransitSynergy !== 'none'
    ? '木星阻滞削弱大运联动。'
    : '';
  const doubleTransitEvidence = dasha.doubleTransitTargets ? [
    ...(dasha.doubleTransitTargets.maha?.active ? [`大运主星${GRAHA_NAMES[dasha.doubleTransitTargets.maha.lord].zh}`] : []),
    ...(dasha.doubleTransitTargets.antar?.active ? [`分运主星${GRAHA_NAMES[dasha.doubleTransitTargets.antar.lord].zh}`] : []),
    ...dasha.doubleTransitTargets.houses.filter(({ active }) => active).map(({ house }) => `本命第${house}宫`),
  ] : [];
  const dashaEvidence = dasha.lord
    ? `- 大运联动：当前主星为${GRAHA_NAMES[dasha.lord].zh}。${dasha.natalActivation
      ? (dasha.aspectFromJupiter === 1 ? '过境木星与大运主星本命同宫。' : `过境木星以第${dasha.aspectFromJupiter}宫相位照大运主星本命。`)
      : '未见过境木星照临大运主星本命。'}${dasha.dashaTransitSynergy === 'strong_auspicious' ? '木星月宫与分盘吉点支持较强。' : ''}${dashaVedhaNote}`
    : '';
  const gocharaSection = [
    `参考时刻：${referenceTime}。以下过境以${data.partner ? '甲方' : '本命'}月亮与上升为基准。`,
    `- 土星：${saturn.signZh}，月亮起第${saturn.houseFromMoon}宫、上升起第${saturn.houseFromLagna}宫。${saturnStage}。单星吉点 ${saturn.bavBindus}、总吉点 ${saturn.savBindus}，${TRANSIT_WEIGHT_LABELS[saturn.weight]}。`,
    `- 木星：${jupiter.signZh}，月亮起第${jupiter.houseFromMoon}宫、上升起第${jupiter.houseFromLagna}宫，为${TRANSIT_OUTLOOK_LABELS[jupiterOutlook]}。单星吉点 ${jupiter.bavBindus}、总吉点 ${jupiter.savBindus}，${TRANSIT_WEIGHT_LABELS[jupiter.weight]}。${jupiter.vedhaActive ? `第${jupiter.vedhaHouse}宫见${jupiter.vedhaPlanets.map((planet) => GRAHA_NAMES[planet].zh).join('、')}形成过境阻滞${vedhaTail}。` : ''}`,
    dashaEvidence,
    doubleTransitEvidence.length ? `- 双重过境：土星与木星同时照临${doubleTransitEvidence.join('、')}。` : '',
    saturn.vedhaActive ? `- 土星${saturn.vedhaKind === 'reverse' ? '反向阻滞' : '过境阻滞'}：月亮起第${saturn.vedhaHouse}宫见${saturn.vedhaPlanets.map((planet) => GRAHA_NAMES[planet].zh).join('、')}。` : '',
    data.gochara.nodes
      ? `- 罗睺／计都轴：月亮起第${data.gochara.nodes.rahu.houseFromMoon}／${data.gochara.nodes.ketu.houseFromMoon}宫，上升起第${data.gochara.nodes.rahu.houseFromLagna}／${data.gochara.nodes.ketu.houseFromLagna}宫。`
      : '', 
  ].filter(Boolean).join('\n');

  const schoolSection = formatSchoolGuidance(options?.schools, VEDIC_SCHOOL_LABELS, copy.school);
  const digestLines = buildMethodSituationDigest('vedic', data, question);
  const { partner, synastry } = data;
  const synastrySection = partner && synastry ? [
    `甲方${data.input.birth.name?.trim() ? `（${data.input.birth.name.trim()}）` : ''}：上升${data.lagna.signZh}，月亮${data.grahas.moon.signZh}，${data.grahas.moon.nakshatra.zhCN}第${data.grahas.moon.nakshatra.pada}足。火星煞${describeManglik(manglik)}。`,
    `乙方${data.input.birth2?.name?.trim() ? `（${data.input.birth2.name.trim()}）` : ''}：上升${partner.lagna.signZh}，月亮${partner.grahas.moon.signZh}，${partner.grahas.moon.nakshatra.zhCN}第${partner.grahas.moon.nakshatra.pada}足，九分盘月亮落${partner.grahas.moon.d9SignZh}。火星煞${describeManglik(partner.doshas.manglik)}。`,
    `八部合婚（${synastry.perspectiveLabel}）：${synastry.totalScore}/${synastry.maxScore} 分，${synastry.grade}。`,
      `无性别对称口径 ${synastry.perspectiveScores.symmetric} 分；${ASHTAKOOTA_PERSPECTIVE_LABELS.p1_as_groom}（p1_as_groom）${synastry.p1AsGroomTotalScore} 分；${ASHTAKOOTA_PERSPECTIVE_LABELS.p2_as_groom}（p2_as_groom）${synastry.p2AsGroomTotalScore} 分。`,
      ...(synastry.genderBasedPerspectiveLabel ? [`按双方填写的性别对应${synastry.genderBasedPerspectiveLabel}。`] : []),
      `月宿动物矩阵：${synastry.yoni.rule}`,
    synastry.kootas.map((item) => `${item.label} ${item.score}/${item.maxScore}`).join('；'),
    synastry.manglikSummary,
    ...synastry.cancellationReasons.filter((reason) => reason !== synastry.manglikSummary),
    ...synastry.warnings.filter((warning) => warning !== synastry.manglikSummary),
    ...synastry.nadi.referenceReasons,
  ].join('\n') : '';

  const placementSection = `【本命、九分盘、十分盘与月宿】\n${placementLines}\n- D10 十分盘（Dashamsha）参看事业与社会成就。本命第十宫主${data.dashamsha.tenthLord.nameZh}落十分盘第${data.dashamsha.tenthLord.d10House}宫${data.dashamsha.tenthLord.d10SignZh}。`;
  const shadbalaSection = `【七曜六力（Shadbala）与 D1/D9 同座】\n六力模型估算/门槛（Virupas，60 = 1 Rupa，${data.shadbala.shadbalaVersion}） ${strengthLine}。\n口径：${data.shadbala.coverage.join(' ')}\nVargottama ${vargottamaLine || '无'}。`;

  return {
    text: formatSections([
      { lines: [`${synastry ? '【印度占星双盘】' : '【印度占星（Jyotish）命盘】'}\n${birthMeta.length ? `${birthMeta.join('；')}；` : ''}出生时刻 ${data.basis.utcDateTime}；岁差：${data.basis.ayanamsaLabel}；交点：${data.basis.nodeModel === 'true' ? '真交点' : '平交点'}；整宫制。`] },
      { title: '局势要点', lines: [
        synastry ? `八部合婚 ${synastry.totalScore}/${synastry.maxScore} 分，${synastry.grade}。${synastry.manglikSummary}` : '',
        ...digestLines,
      ] },
      { lines: [synastrySection ? `【双人八部合婚】\n${synastrySection}` : ''] },
      { lines: [placementSection] },
      { title: '十二整宫与宫主飞宫', lines: [houseLines] },
      { title: '命格枢纽与灵魂星', lines: [`- ${data.yogakarakas.explanation.replace('（Yogakaraka）', '').replaceAll(/【([^】]+)】/g, '「$1」')}\n- 灵魂星：${data.atmakaraka.zhName}（${data.atmakaraka.signZh} ${data.atmakaraka.signDeg.toFixed(2)}°，本命第${data.atmakaraka.houseD1}宫，九分盘落${data.atmakaraka.d9SignZh}）\n${keyDrishti || '- 本命暂未见跨宫对星照耀。'}\n- 七曜主星：${data.charakarakas.map(({ role, zhName }) => `${role} ${zhName}`).join('、')}。Karakamsha 上升${data.karakamshaLagna.signZh}。`] },
      { lines: [shadbalaSection] },
      { title: '古典格局实证', lines: [activeYogas || copy.noYogas] },
      { title: 'Vimshottari 120年大运时间线', lines: [`- 出生月宿：${data.dashas.birthMoonNakshatra.zhCN}第${data.dashas.birthMoonNakshatra.pada}足，首运主星${data.dashas.birthMoonNakshatra.lordZh}（余运 ${data.dashas.birthMoonNakshatra.balanceYears} 年）\n${activeDashaLine}\n${vimLines}`] },
      { title: '八分盘吉点', lines: [`十二宫总计 ${data.ashtakavarga.grandTotal} 点。\n${savLines}`] },
      { title: '火星煞与蛇局', lines: [`火星煞：${describeManglik(manglik)}。\n蛇局：${KALA_SARPA_STATUS_LABELS[kalaSarpa.status]}${kalaSarpa.typeNameZh ? `，${kalaSarpa.typeNameZh}` : ''}，罗睺第${kalaSarpa.rahuHouse}宫、计都第${kalaSarpa.ketuHouse}宫。`] },
      { title: '土星与木星过境', lines: [gocharaSection] },
      { lines: [schoolSection] },
      { lines: [options?.topic ? `【关注主题】\n${ASTROLOGY_TOPIC_LABELS[options.topic]}` : ''] },
      { lines: [formatVedicClassics(options?.includeClassics)] },
      { title: '任务', lines: [`${synastry ? copy.synastryTask : copy.natalTask}区分盘面事实与传统占星推演。`] },
      { title: '限制', lines: [data.limitations.join('\n').replace('（Whole Sign）', '').replace('BPHS', '《波罗奢罗根本占星》')] },
      { lines: [`【问题】\n${question}`] },
    ]),
  };
}

export async function vedic(input: Input, currentTime?: string) {
  const data = await calculateVedicData(input, currentTime ?? input.currentTime);
  const activeCount = data.yogas.verifiedList.filter((y) => y.present).length;
  const synastry = data.synastry;
  return {
    data,
    summary: {
      title: synastry ? '印度占星双盘' : '印度占星（Jyotish）',
      lines: synastry ? [
        `八部合婚 ${synastry.totalScore}/${synastry.maxScore} 分 · ${synastry.grade}`,
        synastry.manglikSummary,
      ] : [
        `上升 ${data.lagna.signZh} · 月宿 ${data.dashas.birthMoonNakshatra.suyaoZh}(${data.dashas.birthMoonNakshatra.sanskrit})`,
        `命格已命中 ${activeCount} 项古典格局 · ${data.basis.ayanamsaLabel.split('（')[0]}`,
      ],
    },
    prompt: renderVedicData(data, input.question, input.prompt),
  };
}

export async function promptForSavedVedic(
  data: unknown,
  source: VedicSource,
  question: string,
  options?: Input['prompt'],
  currentTime?: string,
  savedCurrentTime?: string,
) {
  const validationTime = typeof savedCurrentTime === 'string' && Number.isFinite(Date.parse(savedCurrentTime))
    ? savedCurrentTime
    : currentTime;
  const expected = await calculateVedicData(source, validationTime);
  if (!sameJsonValue(data, expected, 1e-9)) throw new Error('印占盘面与保存的出生资料不一致。');
  const promptData = !source.referenceTime && currentTime && Date.parse(currentTime) !== Date.parse(expected.gochara.referenceTime)
    ? await calculateVedicData(source, currentTime) : expected;
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  return renderVedicData(promptData, question, options ?? fallback);
}
