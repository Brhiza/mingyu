import { jdToUtcIso as jdToIsoUtc, julianDayToTimestamp, timestampToJulianDay } from './astronomy/ephemeris';
import { normalizeLongitude as normalizeDeg, shortestArcDegrees as angularDistanceDeg, zodiacSignIndex as getSignIndex } from './astronomy/circle-math';
import {
  DEG,
  gast,
  lunarEclipses,
  solarEclipses,
  type Engine,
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
import { sameJsonValue } from '../json-value';
import { formatSchoolGuidance } from '../prompt-selection';
import type { vedicInput } from '../schema';
import { correctBirthClock, resolveBirthClock } from './birth-time';
import { formatClassicExcerpts, type ClassicExcerpt } from './classics';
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

const VEDIC_CLASSICS: readonly ClassicExcerpt[] = [
  {
    book: '波罗奢罗根本占星（Brihat Parashara Hora Shastra）',
    chapter: '命格格局与尊贵篇',
    title: '行星尊贵、庙旺与四正三方联动',
    textType: 'paraphrase',
    edition: '印度古典根本宗义释义（非原文）',
    quote: '四正宫（一、四、七、十）主立身之根基，三方宫（一、五、九）主福德与贵气；二者主星同宫、互望或互容，方成王者之格。',
    explanation: '印占论命首重上升点（Lagna）与九曜在恒星黄道的庙旺陷状态，并以整宫制考察四正主与三方主的联结及 D9 九分盘根基。',
    condition: '印度占星本命 D1、D9 互证与 Raja / Dhana Yoga 格局核对',
  },
  {
    book: '波罗奢罗根本占星（Brihat Parashara Hora Shastra）',
    chapter: '月宿大运篇（Vimshottari Dasha）',
    title: '二十七宿起运与大中运引动',
    textType: 'paraphrase',
    edition: '印度古典根本宗义释义（非原文）',
    quote: '月居二十七宿，随其宿度余分定初运之年数；大运主定时期基调，中运与小运依主星落宫与强弱显应吉凶。',
    explanation: 'Vimshottari 120 年大运以出生时刻月亮所在的恒星宿度剩余比例起算，不可只看流年而忽略当前 Maha/Antar 大中运主星的命局定位。',
    condition: '印度占星 120 年大运与参考瞬时推运核对',
  },
];

export function formatVedicClassics(include?: boolean): string {
  return include
    ? formatClassicExcerpts(VEDIC_CLASSICS, '典籍片段', {
        showEmptyNote: true,
        emptyNote: '当前印度占星暂未收录已核实底本的可公开原典引文；请仅依据恒星黄道实算星历与大运事实解读。',
      })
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
  signDeg: number,
  legacyDepth = false,
): { state: VedicPlacement['dignityState']; zh: string } {
  const rule = GRAHA_DIGNITY_RULES[key];
  if (!legacyDepth && isMoolatrikona(key, signIndex, signDeg)) return { state: 'moolatrikona', zh: '根本三方' };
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
  const moola = rule.moolatrikona;
  if (legacyDepth && moola && signIndex === moola.sign && signDeg >= moola.minDeg && signDeg <= moola.maxDeg) {
    return { state: 'moolatrikona', zh: '根本三方' };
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
  const dist = angularDistanceDeg(lon, sunLon);
  const orbMap: Record<Exclude<GrahaKey, 'sun' | 'rahu' | 'ketu'>, number> = {
    moon: 12,
    mars: 17,
    mercury: retrograde ? 12 : 14,
    jupiter: 11,
    venus: retrograde ? 8 : 10,
    saturn: 15,
  };
  return dist <= orbMap[key];
}

function buildGrahaDrishtiNetwork(grahas: Record<GrahaKey, VedicPlacement>): GrahaDrishtiEdge[] {
  const edges: GrahaDrishtiEdge[] = [];
  const allKeys = Object.keys(grahas) as GrahaKey[];
  for (const from of allKeys) {
    const g = grahas[from];
    const aspects = [7, ...GRAHA_DIGNITY_RULES[from].specialAspects];
    for (const asp of aspects) {
      const toHouse = ((g.houseD1 + asp - 2) % 12) + 1;
      const targets = allKeys.filter((k) => k !== from && grahas[k].houseD1 === toHouse);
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

const topicLabels: Record<string, string> = {
  life: '人生全貌',
  career: '事业',
  'job-change': '工作变动',
  'startup-partnership': '创业合作',
  'investment-partnership': '投资合作',
  wealth: '财务',
  relationship: '感情',
  'relationship-push': '关系推进',
  'relationship-decision': '关系决策',
  'reconciliation-decision': '复合决策',
  marriage: '婚姻',
  children: '子女',
  family: '家庭',
  'home-move': '搬家',
  'settle-relocate': '定居迁移',
  social: '社交',
  emotion: '情绪',
  growth: '成长',
  talent: '天赋',
  health: '身心健康',
  study: '学习',
  'study-advance': '升学',
  'exam-landing': '考试与落地',
  recent: '近期关注',
  chat: '自由提问',
};

type DashaPeriod<Lord extends string> = { lord: Lord; start: number; end: number };

const dashaBoundaryMs = (jd: number) => Math.round(julianDayToTimestamp(jd));

function activePeriod<Lord extends string>(periods: readonly DashaPeriod<Lord>[], jd: number, targetMs?: number) {
  return periods.find(({ start, end }) => targetMs === undefined ? start <= jd && jd < end
    : dashaBoundaryMs(start) <= targetMs && targetMs < dashaBoundaryMs(end));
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
  let start = parent.start, weight = 0;
  const periods = order.map((_, i) => {
    const lord = order[(first + i) % order.length];
    weight += years[lord];
    const end = i === order.length - 1 ? parent.end : parent.start + (parent.end - parent.start) * weight / total;
    const period = { lord, start, end };
    start = end;
    return period;
  });
  return activePeriod(periods, targetJd, targetMs);
}

const yoginiYears = Object.fromEntries(YOGINIS.map((lord, i) => [lord, i + 1])) as Record<(typeof YOGINIS)[number], number>;

async function calculateVedicNatal(birth: Input['birth'], options: Input['options'], legacyDepth: boolean) {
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
  const lagnaSignIndex = getSignIndex(lagnaLon);

  const lagnaD9SignIndex = ((varga(lagnaLon, 9).sign_index % 12) + 12) % 12;
  const lagnaD10SignIndex = dashamshaSignIndex(lagnaLon);

  const buildNakInfo = (lon: number) => {
    const raw = nakshatra(lon);
    const idx = ((raw.index % 27) + 27) % 27;
    const meta = NAKSHATRAS_27[idx];
    return {
      index: idx,
      sanskrit: meta.sanskrit,
      zhCN: meta.zhCN,
      suyaoZh: meta.suyaoZh,
      pada: raw.pada,
      lord: meta.lord,
      lordZh: GRAHA_NAMES[meta.lord].zh,
    };
  };

  const lagna: VedicPlacement = {
    key: 'lagna',
    zhName: '上升点（命宫）',
    sanskritName: 'Lagna',
    lon: Number(lagnaLon.toFixed(4)),
    signIndex: lagnaSignIndex,
    signZh: RASHIS[lagnaSignIndex].zhCN,
    signSanskrit: RASHIS[lagnaSignIndex].sanskrit,
    signDeg: Number((lagnaLon % 30).toFixed(4)),
    houseD1: 1,
    retrograde: false,
    speed: 0,
    nakshatra: buildNakInfo(lagnaLon),
    dignityState: 'neutral',
    dignityZh: '命宫基准点',
    isCombust: false,
    isVargottama: lagnaSignIndex === lagnaD9SignIndex,
    d9SignIndex: lagnaD9SignIndex,
    d9SignZh: RASHIS[lagnaD9SignIndex].zhCN,
    d9House: 1,
    d10SignIndex: lagnaD10SignIndex,
    d10SignZh: RASHIS[lagnaD10SignIndex].zhCN,
    d10House: 1,
  };

  const sunLon = normalizeDeg(d1Chart.bodies.sun.lon);
  const grahaOrder: GrahaKey[] = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'];
  const grahas = {} as Record<GrahaKey, VedicPlacement>;
  const rawGrahas = {} as Record<GrahaKey, YogaPlacement>;

  for (const key of grahaOrder) {
    let lon: number;
    let speed: number;
    let retrograde: boolean;

    if (key === 'rahu') {
      const nodeBody = d1Chart.bodies[nodeBodyKey];
      if (!nodeBody) throw new Error(`印占盘面缺少交点：${nodeBodyKey}`);
      lon = nodeBody.lon;
      speed = nodeBody.speed;
      retrograde = nodeBody.retrograde;
    } else if (key === 'ketu') {
      const nodeBody = d1Chart.bodies[nodeBodyKey];
      if (!nodeBody) throw new Error(`印占盘面缺少交点：${nodeBodyKey}`);
      lon = normalizeDeg(nodeBody.lon + 180);
      speed = nodeBody.speed;
      retrograde = nodeBody.retrograde;
    } else {
      const body = d1Chart.bodies[key];
      lon = body.lon;
      speed = body.speed;
      retrograde = body.retrograde;
    }

    const signIndex = getSignIndex(lon);
    const signDeg = Number((lon % 30).toFixed(4));
    const houseD1 = wholeSignHouse(signIndex, lagnaSignIndex);
    const d9SignIndex = ((varga(lon, 9).sign_index % 12) + 12) % 12;
    const d10SignIndex = dashamshaSignIndex(lon);
    const dignity = evaluateDignity(key, signIndex, lon % 30, legacyDepth);

    grahas[key] = {
      key,
      zhName: GRAHA_NAMES[key].zh,
      sanskritName: GRAHA_NAMES[key].sanskrit,
      lon: Number(lon.toFixed(4)),
      signIndex,
      signZh: RASHIS[signIndex].zhCN,
      signSanskrit: RASHIS[signIndex].sanskrit,
      signDeg,
      houseD1,
      retrograde,
      speed: Number(speed.toFixed(4)),
      nakshatra: buildNakInfo(lon),
      dignityState: dignity.state,
      dignityZh: dignity.zh,
      isCombust: isCombustToSun(key, lon, sunLon, retrograde),
      isVargottama: signIndex === d9SignIndex,
      d9SignIndex,
      d9SignZh: RASHIS[d9SignIndex].zhCN,
      d9House: wholeSignHouse(d9SignIndex, lagnaD9SignIndex),
      d10SignIndex,
      d10SignZh: RASHIS[d10SignIndex].zhCN,
      d10House: wholeSignHouse(d10SignIndex, lagnaD10SignIndex),
    };
    rawGrahas[key] = { lon, signIndex, d9SignIndex, isCombust: grahas[key].isCombust };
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

type CalcCompatOptions = {
  legacyDepth?: boolean;
  allowLegacyReferenceTime?: boolean;
  legacyClassical?: boolean;
};
const currentOptions: CalcCompatOptions = {};

export function calculateVedicData(source: VedicSource, currentTime?: string, compat?: CalcCompatOptions): ReturnType<typeof calculateVedicChart>;
export function calculateVedicData(
  source: VedicSource, currentTime?: string, legacyDepth?: boolean,
  allowLegacyReferenceTime?: boolean, legacyClassical?: boolean,
): ReturnType<typeof calculateVedicChart>;
export function calculateVedicData(
  source: VedicSource, currentTime?: string, compat?: CalcCompatOptions | boolean,
  allowLegacyReferenceTime?: boolean, legacyClassical?: boolean,
) {
  return calculateVedicChart(source, currentTime, typeof compat === 'object' ? compat
    : compat || allowLegacyReferenceTime || legacyClassical ? { legacyDepth: compat, allowLegacyReferenceTime, legacyClassical } : currentOptions);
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
  birth: Input['birth'], secondBirth: Input['birth2'], options: Input['options'],
  legacyDepth: boolean, legacyClassical: boolean,
) {
  const [natal, secondNatal] = await Promise.all([
    calculateVedicNatal(birth, options, legacyDepth),
    secondBirth ? calculateVedicNatal(secondBirth, options, legacyDepth) : null,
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
  const eclipseAtBirth = !legacyDepth && nearNewMoon && solarEclipses(embeddedEphemeris, natalJdUt - 1, natalJdUt + 1)
    .some(({ begin, end }) => begin <= natalJdUt && natalJdUt <= end) ? 'solar'
    : !legacyDepth && nearFullMoon && lunarEclipses(embeddedEphemeris, natalJdUt - 1, natalJdUt + 1)
      .some(({ penumbralBegin, penumbralEnd }) =>
        penumbralBegin !== null && penumbralEnd !== null && penumbralBegin <= natalJdUt && natalJdUt <= penumbralEnd)
      ? 'lunar' : null;
  const shadbala = calculateShadbala({
    zone: { timezone: birth.timezone, timeZoneId: birth.timeZoneId },
    planets: d1Chart.bodies, navamshaSigns, ascendant: d1Chart.angles.asc, midheaven: d1Chart.angles.mc,
    julianDay: natalJdUt, longitude: basis.coordinates.longitude, apparentSolarHour,
    nodes: { rahu: rawGrahas.rahu.lon, ketu: rawGrahas.ketu.lon }, moonLatitude: d1Chart.bodies.moon.lat,
    solarArc: legacyDepth ? null : solarDayNightArc(embeddedEphemeris, natalJdUt, basis.coordinates.latitude, basis.coordinates.longitude),
    eclipseAtBirth,
  }, legacyDepth, legacyClassical);
  const verifiedYogas = evaluateClassicalYogas(lagnaSignIndex, rawGrahas, legacyDepth, shadbala.phase);
  const vargottama = {
    lagna: lagna.isVargottama,
    matches: [lagna, ...Object.values(grahas)]
      .filter((placement) => placement.isVargottama)
      .map(({ key, zhName, signIndex, signZh, dignityState, houseD1, d9House }) => ({
        key, zhName, signIndex, signZh, dignityState, houseD1, d9House,
      })),
  };

  const karakaRoles = ['AK', 'AmK', 'BK', 'MK', 'PK', 'GK', 'DK'] as const;
  const karakaDegree = (key: AshtakavargaPlanet) => legacyClassical ? grahas[key].signDeg : rawGrahas[key].lon % 30;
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

  const limitations = [
    '默认采用整宫制（Whole Sign）与恒星黄道，与西洋回归黄道约有二十四度岁差，请勿混淆两者星座。',
    '罗睺/计都采用主流 BPHS 视角；不同印占派别对交点旺陷及相位存在差异。',
    ...(birth.coordinateAccuracy !== 'user-provided'
      ? ['出生地坐标精度未经确认或为近似值，上升点及分盘落宫可能随时间/坐标微调而变化。']
      : []),
  ];

  const { sun, moon, mars, mercury, jupiter, venus, saturn } = grahas;
  const ashtakavarga = calculateAshtakavarga({
    lagna: lagnaSignIndex, sun: sun.signIndex, moon: moon.signIndex, mars: mars.signIndex,
    mercury: mercury.signIndex, jupiter: jupiter.signIndex, venus: venus.signIndex, saturn: saturn.signIndex,
  });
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
    toAshtakootaPerson(moon, moonLon, doshas.manglik),
    toAshtakootaPerson(partner.grahas.moon, secondNatal.rawGrahas.moon.lon, partner.doshas.manglik),
    options?.perspective,
  );
  const synastry = compatibility && {
    ...compatibility,
    genderBasedPerspective,
    genderBasedPerspectiveLabel: genderBasedPerspective ? ASHTAKOOTA_PERSPECTIVE_LABELS[genderBasedPerspective] : null,
  };
  const tenthLord = grahas[houses[9].lord];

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
        planetsZh: yogakarakaPlanets.map((p) => GRAHA_NAMES[p].zh),
        explanation:
          yogakarakaPlanets.length > 0
            ? `${lagna.signZh}上升的全吉主星（Yogakaraka）为【${yogakarakaPlanets.map((p) => GRAHA_NAMES[p].zh).join('、')}】，兼管纯四正宫与纯三方宫。`
            : `${lagna.signZh}上升无单一全吉主星，须看四正宫主与三方宫主联结成格。`,
      },
      dashas: {
        firstMahaStartJd: vimPeriods[0].start,
        birthMoonNakshatra: {
          index: grahas.moon.nakshatra.index,
          sanskrit: grahas.moon.nakshatra.sanskrit,
          zhCN: grahas.moon.nakshatra.zhCN,
          suyaoZh: grahas.moon.nakshatra.suyaoZh,
          pada: grahas.moon.nakshatra.pada,
          lord: grahas.moon.nakshatra.lord,
          lordZh: grahas.moon.nakshatra.lordZh,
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

function readVedicNatal(source: VedicSource, legacyDepth: boolean, legacyClassical: boolean) {
  const { birth, birth2, options } = source;
  const key = JSON.stringify([birth, birth2, options, legacyDepth, legacyClassical]);
  const cached = recentVedicNatals.get(key);
  if (cached) {
    recentVedicNatals.delete(key);
    recentVedicNatals.set(key, cached);
    return cached;
  }
  // Birth correction can await the calendar. Retain only a private snapshot.
  const pending = buildVedicNatal({ ...birth }, birth2 && { ...birth2 }, options && { ...options }, legacyDepth, legacyClassical);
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

async function calculateVedicChart(source: VedicSource, currentTime: string | undefined, compat: CalcCompatOptions) {
  const { legacyDepth = false, allowLegacyReferenceTime = false, legacyClassical = legacyDepth } = compat;
  const input = {
    birth: source.birth,
    ...(source.birth2 ? { birth2: source.birth2 } : {}),
    ...(source.referenceTime ? { referenceTime: source.referenceTime } : {}),
    ...(source.options ? { options: source.options } : {}),
    ...(source.prompt ? { prompt: source.prompt } : {}),
  };
  const referenceTime = normalizeVedicReferenceTime(source.referenceTime ?? currentTime ?? Date.now(), allowLegacyReferenceTime);
  const natal = await readVedicNatal(input, legacyDepth, legacyClassical);
  const { rawGrahas, natalJdUt, firstYogini, ashtApplicable, ashtMansion, ashtBirth, partner, synastry } = natal;
  const { basis, lagna, ashtakavarga } = natal.data;
  const lagnaSignIndex = lagna.signIndex;
  const targetMs = Date.parse(referenceTime);
  const targetJdUt = timestampToJulianDay(targetMs);
  const afterBirth = targetMs >= Date.parse(basis.utcDateTime);
  const vimTargetMs = legacyDepth ? undefined : targetMs;
  const vimPeriods = extendDashaTimeline(natal.vimPeriods, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, vimTargetMs);
  const yoginiPeriods = extendDashaTimeline(natal.yoginiPeriods, YOGINIS, yoginiYears, targetJdUt);
  const ashtPeriods = ashtBirth
    ? extendDashaTimeline(natal.ashtPeriods, ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, targetJdUt) : natal.ashtPeriods;
  const vimMaha = afterBirth ? activePeriod(vimPeriods, targetJdUt, vimTargetMs) : undefined;
  const yoginiMaha = afterBirth ? activePeriod(yoginiPeriods, targetJdUt) : undefined;
  const ashtMaha = afterBirth ? activePeriod(ashtPeriods, targetJdUt) : undefined;
  const vimAntar = vimMaha && activeSubdivision(vimMaha, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, vimTargetMs);
  const vimPratyantar = vimAntar && activeSubdivision(vimAntar, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, vimTargetMs);
  const yoginiAntar = yoginiMaha && activeSubdivision(yoginiMaha, YOGINIS, yoginiYears, targetJdUt);
  const ashtAntar = ashtMaha && activeSubdivision(ashtMaha, ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, targetJdUt);
  const activeSnapshot = vimMaha && vimAntar ? {
    targetUtcDateTime: new Date(targetMs).toISOString(),
    targetJdUt,
    vimshottari: {
      maha: GRAHA_NAMES[vimMaha.lord].zh, mahaKey: vimMaha.lord,
      antar: GRAHA_NAMES[vimAntar.lord].zh, antarKey: vimAntar.lord,
      pratyantar: vimPratyantar ? GRAHA_NAMES[vimPratyantar.lord].zh : '未知', pratyantarKey: vimPratyantar?.lord ?? null,
      ...(!legacyDepth ? {
        mahaPeriod: dashaPeriodIso({ ...vimMaha, start: Math.max(vimMaha.start, natalJdUt) }),
        antarPeriod: dashaPeriodIso({ ...vimAntar, start: Math.max(vimAntar.start, natalJdUt) }),
        pratyantarPeriod: vimPratyantar ? dashaPeriodIso({ ...vimPratyantar, start: Math.max(vimPratyantar.start, natalJdUt) }) : null,
      } : {}),
    },
    yogini: { startYogini: firstYogini, maha: yoginiMaha?.lord ?? null, antar: yoginiAntar?.lord ?? null },
    ashtottari: {
      applicable: ashtApplicable, startLord: ashtMansion.lord, birthMansion: ashtMansion.name,
      balanceYears: ashtBirth?.balanceYears ?? null,
      maha: ashtMaha ? GRAHA_NAMES[ashtMaha.lord].zh : null,
      antar: ashtAntar ? GRAHA_NAMES[ashtAntar.lord].zh : null,
    },
  } : null;

  const vimTimeline = vimPeriods === natal.vimPeriods ? natal.data.dashas.vimshottariTimeline : formatVimTimeline(vimPeriods, natalJdUt);
  const yoginiTimeline = yoginiPeriods === natal.yoginiPeriods ? natal.data.dashas.yoginiTimeline : formatYoginiTimeline(yoginiPeriods, natalJdUt);
  const gochara = evaluateGochara(rawGrahas, lagnaSignIndex, ashtakavarga, {
    referenceTime, zodiac: basis.zodiacId, nodeModel: basis.nodeModel, dashaLord: activeSnapshot?.vimshottari.mahaKey, antarKey: activeSnapshot?.vimshottari.antarKey,
    allowLegacyReferenceTime, legacyDoubleTransit: legacyClassical,
  });

  const data = structuredClone({
    input,
    ...natal.data,
    dashas: {
      ...natal.data.dashas,
      vimshottariTimeline: vimTimeline,
      yoginiTimeline: yoginiTimeline,
      active: activeSnapshot,
    },
    gochara,
    ...(partner && synastry ? { partner, synastry } : {}),
  });
  if (vimMaha) data.dashas.vimshottariTimeline[vimPeriods.indexOf(vimMaha)].isActive = true;
  if (yoginiMaha) data.dashas.yoginiTimeline[yoginiPeriods.indexOf(yoginiMaha)].isActive = true;
  return data;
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

function formatVedicPrompt(
  data: Data,
  question: string,
  options?: Input['prompt'],
  shape?: Record<string, unknown>,
) {
  const hasShadbala = shape ? Object.hasOwn(shape, 'shadbala') : true;
  const hasShadbalaVersion = shape
    ? Boolean(shape.shadbala && typeof shape.shadbala === 'object' && Object.hasOwn(shape.shadbala, 'shadbalaVersion'))
    : true;
  const hasVargottama = shape ? Object.hasOwn(shape, 'vargottama') : true;
  const hasDashamsha = shape ? Object.hasOwn(shape, 'dashamsha') : true;
  const hasAshtakavarga = shape ? Object.hasOwn(shape, 'ashtakavarga') : true;
  const hasDoshas = shape ? Object.hasOwn(shape, 'doshas') : true;
  const hasCharakarakas = shape ? Object.hasOwn(shape, 'charakarakas') : true;
  const hasGochara = shape ? Object.hasOwn(shape, 'gochara') : true;
  const savedActiveAshtottari = (shape?.dashas as Partial<Data['dashas']> | undefined)?.active?.ashtottari;
  const hasAshtottariApplicable = shape
    ? Boolean(savedActiveAshtottari && Object.hasOwn(savedActiveAshtottari, 'applicable'))
    : true;

  const birthMeta = [
    data.input.birth.name?.trim() ? `称谓：${data.input.birth.name.trim()}` : '',
    data.input.birth.gender === 'male' ? '性别：男' : data.input.birth.gender === 'female' ? '性别：女' : '',
    data.input.birth.locationName?.trim() ? `出生地：${data.input.birth.locationName.trim()}` : '',
  ].filter(Boolean);
  const placementLines = [
    `- 上升：${data.lagna.signZh} ${data.lagna.signDeg.toFixed(2)}°｜${data.lagna.nakshatra.zhCN}第${data.lagna.nakshatra.pada}足｜九分盘${data.lagna.d9SignZh}｜十分盘${data.lagna.d10SignZh}`,
    ...Object.values(data.grahas).map((g) =>
      `- ${g.zhName}：本命第${g.houseD1}宫 ${g.signZh} ${g.signDeg.toFixed(2)}°${g.retrograde ? '〔逆行〕' : ''}${g.isCombust ? '〔日灼〕' : ''}（${g.dignityZh}）｜${g.nakshatra.zhCN}第${g.nakshatra.pada}足，宿主${g.nakshatra.lordZh}｜九分盘第${g.d9House}宫${g.d9SignZh}｜十分盘第${g.d10House}宫${g.d10SignZh}${!hasVargottama && g.isVargottama ? '〔本命与九分盘同座〕' : ''}`),
  ].join('\n');
  const houseLines = data.houses
    .map((h) => `第${h.house}宫（${h.signZh}）：宫主${h.lordZh}飞第${h.lordHouseD1}宫`)
    .join('；');
  const activeYogas = hasShadbala
    ? data.yogas.verifiedList
        .filter((y) => y.present || y.status === 'suppressed' || y.status === 'weakened')
        .map((y) => {
          const notes = y.counterevidence.map((item) => item.text).join('、');
          return `- ${y.zhName}〔${y.cancelled ? '已破格' : !y.present && y.status === 'weakened' ? '条件性证据' : y.type + (y.status === 'suppressed' ? '格受压制' : '')}〕：${y.evidence}${notes ? `｜反证 ${notes}` : ''}`;
        })
        .join('\n')
    : data.yogas.verifiedList
        .filter((y) => y.present)
        .map((y) => `- ${y.zhName}：${y.evidence.replaceAll('Yogakaraka ', '全吉主星').replaceAll(/\(Kemadruma Bhanga\)|（Parivartana）/g, '')}。${y.interpretation}`)
        .join('\n');
  const strengthLine = hasShadbala
    ? data.shadbala.ranking.map((entry) =>
        `${entry.rank}. ${GRAHA_NAMES[entry.key].zh} ${entry.totalVirupas.toFixed(1)}/${entry.minimumVirupas}${entry.meetsMinimum ? '达标' : '未达'}`).join('；')
    : '';
  const vargottamaLine = hasVargottama
    ? data.vargottama.matches.map(({ key, zhName, signZh, dignityState }) =>
        `${key === 'lagna' ? '上升' : zhName}${signZh}${dignityState === 'debilitated' ? '（同座仍落陷）' : ''}`).join('、')
    : '';
  const keyDrishti = data.drishtiNetwork
    .filter((e) => e.targetsInHouse.length > 0)
    .map((e) => `- ${e.note}`)
    .join('\n');
  const vimLines = data.dashas.vimshottariTimeline
    .map((d) => `- ${d.startYearMonth} 至 ${d.endYearMonth}：${d.lordZh}大运（${d.years}年）${d.isActive ? '〔当前大运〕' : ''}`)
    .join('\n');
  const active = data.dashas.active;
  const yoginiLord = (period: string | null) => {
    const lord = period ? YOGINI_LORDS[period as keyof typeof YOGINI_LORDS] : undefined;
    return lord ? GRAHA_NAMES[normalizeGrahaName(lord)].zh : '无活跃记录';
  };
  const ashtottariSummary = hasAshtottariApplicable
    ? (active?.ashtottari.applicable ? `${active.ashtottari.maha}／${active.ashtottari.antar}` : '本命未满足罗睺方位条件')
    : `${active?.ashtottari.maha ?? '无活跃记录'}／${active?.ashtottari.antar ?? '无活跃记录'}`;
  const activeDashaLine = active
    ? `- 推运参考：${active.targetUtcDateTime}。大运${active.vimshottari.maha}｜中运${active.vimshottari.antar}｜小运${active.vimshottari.pratyantar}。\n- 辅运主星：三十六年制 ${yoginiLord(active.yogini.maha)}／${yoginiLord(active.yogini.antar)}；一百零八年制 ${ashtottariSummary}。`
    : '- 参考时刻无活跃大运记录。';

  const savLines = hasAshtakavarga
    ? data.ashtakavarga.savByHouse
        .map((score, index) => `第${index + 1}宫 ${score} 点（${SAV_GRADE_LABELS[data.ashtakavarga.savGradesByHouse[index]]}）`)
        .join('；')
    : '';
  const { manglik, kalaSarpa } = data.doshas;
  const legacyManglikLabel = (severity: keyof typeof MANGALIK_SEVERITY_LABELS) =>
    !hasDashamsha && severity === 'cancelled' ? '已豁免' : MANGALIK_SEVERITY_LABELS[severity];
  const describeManglik = (result: typeof manglik) =>
    hasDashamsha
      ? `${MANGALIK_SEVERITY_LABELS[result.effectiveSeverity]}，命中 ${result.hitCount} 个参考点`
        + (result.exemptions.length ? `，原始分级${MANGALIK_SEVERITY_LABELS[result.rawSeverity]}，判定依据：${result.exemptions.map(({ label, effect }) => `${label}（${MANGALIK_SEVERITY_LABELS[effect]}）`).join('、')}` : '')
      : `${legacyManglikLabel(result.effectiveSeverity)}，命中 ${result.hitCount} 个参考点`
        + (result.exemptions.length ? `，豁免依据：${result.exemptions.map(({ label }) => label).join('、')}` : '');

  const { referenceTime, saturn, jupiter, dasha } = data.gochara;
  const saturnStage = saturn.sadeSatiPhase ? `土星七年半期${SADE_SATI_LABELS[saturn.sadeSatiPhase]}`
    : saturn.dhaiyaType ? DHAIYA_LABELS[saturn.dhaiyaType] : '未处于七年半期或小土星期';
  const jupiterOutlook = hasDashamsha ? jupiter.effectiveOutlook : jupiter.outlook;
  const vedhaTail = hasDashamsha ? '，原属吉位，效力降为调整位' : '';
  const dashaVedhaNote = hasDashamsha && jupiter.vedhaActive && dasha.dashaTransitSynergy !== 'none'
    ? '木星阻滞削弱大运联动。'
    : '';
  const doubleTransitEvidence = hasCharakarakas && dasha.doubleTransitTargets ? [
    ...(dasha.doubleTransitTargets.maha?.active ? [`大运主星${GRAHA_NAMES[dasha.doubleTransitTargets.maha.lord].zh}`] : []),
    ...(dasha.doubleTransitTargets.antar?.active ? [`分运主星${GRAHA_NAMES[dasha.doubleTransitTargets.antar.lord].zh}`] : []),
    ...dasha.doubleTransitTargets.houses.filter(({ active }) => active).map(({ house }) => `本命第${house}宫`),
  ] : [];
  const dashaEvidence = dasha.lord
    ? `- 大运联动：当前主星为${GRAHA_NAMES[dasha.lord].zh}。${dasha.natalActivation
      ? (dasha.aspectFromJupiter === 1 ? '过境木星与大运主星本命同宫。' : `过境木星以第${dasha.aspectFromJupiter}宫相位照大运主星本命。`)
      : '未见过境木星照临大运主星本命。'}${dasha.doubleTransit && !hasCharakarakas ? '两颗过境星同宫或对望。' : ''}${dasha.dashaTransitSynergy === 'strong_auspicious' ? '木星月宫与分盘吉点支持较强。' : ''}${dashaVedhaNote}`
    : '';
  const gocharaSection = hasGochara ? [
    `参考时刻：${referenceTime}。以下过境以${data.partner ? '甲方' : '本命'}月亮与上升为基准。`,
    `- 土星：${saturn.signZh}，月亮起第${saturn.houseFromMoon}宫、上升起第${saturn.houseFromLagna}宫。${saturnStage}。单星吉点 ${saturn.bavBindus}、总吉点 ${saturn.savBindus}，${TRANSIT_WEIGHT_LABELS[saturn.weight]}。`,
    `- 木星：${jupiter.signZh}，月亮起第${jupiter.houseFromMoon}宫、上升起第${jupiter.houseFromLagna}宫，为${TRANSIT_OUTLOOK_LABELS[jupiterOutlook]}。单星吉点 ${jupiter.bavBindus}、总吉点 ${jupiter.savBindus}，${TRANSIT_WEIGHT_LABELS[jupiter.weight]}。${jupiter.vedhaActive ? `第${jupiter.vedhaHouse}宫见${jupiter.vedhaPlanets.map((planet) => GRAHA_NAMES[planet].zh).join('、')}形成过境阻滞${vedhaTail}。` : ''}`,
    dashaEvidence,
    doubleTransitEvidence.length ? `- 双重过境：土星与木星同时照临${doubleTransitEvidence.join('、')}。` : '',
    hasCharakarakas && saturn.vedhaActive ? `- 土星${saturn.vedhaKind === 'reverse' ? '反向阻滞' : '过境阻滞'}：月亮起第${saturn.vedhaHouse}宫见${saturn.vedhaPlanets.map((planet) => GRAHA_NAMES[planet].zh).join('、')}。` : '',
    hasCharakarakas && data.gochara.nodes
      ? `- 罗睺／计都轴：月亮起第${data.gochara.nodes.rahu.houseFromMoon}／${data.gochara.nodes.ketu.houseFromMoon}宫，上升起第${data.gochara.nodes.rahu.houseFromLagna}／${data.gochara.nodes.ketu.houseFromLagna}宫。`
      : '', 
  ].filter(Boolean).join('\n') : '';

  const schoolSection = formatSchoolGuidance(options?.schools, VEDIC_SCHOOL_LABELS, {
    heading: '解读流派',
    basisLabel: '经典依据',
  });
  const digestLines = buildMethodSituationDigest('vedic', data, question);
  const { partner, synastry } = data;
  const synastrySection = partner && synastry ? [
    `甲方${data.input.birth.name?.trim() ? `（${data.input.birth.name.trim()}）` : ''}：上升${data.lagna.signZh}，月亮${data.grahas.moon.signZh}，${data.grahas.moon.nakshatra.zhCN}第${data.grahas.moon.nakshatra.pada}足。火星煞${describeManglik(manglik)}。`,
    `乙方${data.input.birth2?.name?.trim() ? `（${data.input.birth2.name.trim()}）` : ''}：上升${partner.lagna.signZh}，月亮${partner.grahas.moon.signZh}，${partner.grahas.moon.nakshatra.zhCN}第${partner.grahas.moon.nakshatra.pada}足，九分盘月亮落${partner.grahas.moon.d9SignZh}。火星煞${describeManglik(partner.doshas.manglik)}。`,
    ...(hasDashamsha ? [
      `八部合婚（${synastry.perspectiveLabel}）：${synastry.totalScore}/${synastry.maxScore} 分，${synastry.grade}。`,
      `无性别对称口径 ${synastry.perspectiveScores.symmetric} 分；${ASHTAKOOTA_PERSPECTIVE_LABELS.p1_as_groom}（p1_as_groom）${synastry.p1AsGroomTotalScore} 分；${ASHTAKOOTA_PERSPECTIVE_LABELS.p2_as_groom}（p2_as_groom）${synastry.p2AsGroomTotalScore} 分。`,
      ...(synastry.genderBasedPerspectiveLabel ? [`按双方填写的性别对应${synastry.genderBasedPerspectiveLabel}。`] : []),
      `月宿动物矩阵：${synastry.yoni.rule}`,
    ] : [
      `八部合婚：${synastry.totalScore}/${synastry.maxScore} 分，${synastry.grade}。采用双人对称口径。甲方取传统男方视角 ${synastry.p1AsGroomTotalScore} 分，乙方取传统男方视角 ${synastry.p2AsGroomTotalScore} 分。`,
    ]),
    synastry.kootas.map((item) => `${item.label} ${item.score}/${item.maxScore}`).join('；'),
    synastry.manglikSummary,
    ...synastry.cancellationReasons.filter((reason) => reason !== synastry.manglikSummary),
    ...synastry.warnings.filter((warning) => warning !== synastry.manglikSummary),
    ...synastry.nadi.referenceReasons,
  ].join('\n') : '';

  const placementSection = hasDashamsha
    ? `【本命、九分盘、十分盘与月宿】\n${placementLines}\n- D10 十分盘（Dashamsha）参看事业与社会成就。本命第十宫主${data.dashamsha.tenthLord.nameZh}落十分盘第${data.dashamsha.tenthLord.d10House}宫${data.dashamsha.tenthLord.d10SignZh}。`
    : `【本命、九分盘、十分盘与月宿】\n${placementLines}`;
  const shadbalaSection = hasShadbala
    ? `【七曜六力（Shadbala）与 D1/D9 同座】\n六力模型估算/门槛（Virupas，60 = 1 Rupa${hasShadbalaVersion ? `，${data.shadbala.shadbalaVersion}` : ''}） ${strengthLine}。\n口径：${data.shadbala.coverage.join(' ')}\nVargottama ${vargottamaLine || '无'}。`
    : '';

  return {
    text: [
      `${synastry ? '【印度占星双盘】' : '【印度占星（Jyotish）命盘】'}\n${birthMeta.length ? `${birthMeta.join('；')}；` : ''}出生时刻 ${data.basis.utcDateTime}；岁差：${data.basis.ayanamsaLabel}；交点：${data.basis.nodeModel === 'true' ? '真交点' : '平交点'}；整宫制。`,
      `【局势要点】\n${[
        synastry ? `八部合婚 ${synastry.totalScore}/${synastry.maxScore} 分，${synastry.grade}。${synastry.manglikSummary}` : '',
        ...digestLines,
      ].filter(Boolean).join('\n')}`,
      synastrySection ? `【双人八部合婚】\n${synastrySection}` : '',
      placementSection,
      `【十二整宫与宫主飞宫】\n${houseLines}`,
      `【命格枢纽与灵魂星】\n- ${data.yogakarakas.explanation.replace('（Yogakaraka）', '').replaceAll(/【([^】]+)】/g, '「$1」')}\n- 灵魂星：${data.atmakaraka.zhName}（${data.atmakaraka.signZh} ${data.atmakaraka.signDeg.toFixed(2)}°，本命第${data.atmakaraka.houseD1}宫，九分盘落${data.atmakaraka.d9SignZh}）\n${keyDrishti || '- 本命暂未见跨宫对星照耀。'}${hasCharakarakas ? `\n- 七曜主星：${data.charakarakas.map(({ role, zhName }) => `${role} ${zhName}`).join('、')}。Karakamsha 上升${data.karakamshaLagna.signZh}。` : ''}`,
      shadbalaSection,
      `【古典格局实证】\n${activeYogas || '- 暂未触发重点古典大格，宜回归命主星与月亮强弱评估。'}`,
      `【Vimshottari 120年大运时间线】\n- 出生月宿：${data.dashas.birthMoonNakshatra.zhCN}第${data.dashas.birthMoonNakshatra.pada}足，首运主星${data.dashas.birthMoonNakshatra.lordZh}（余运 ${data.dashas.birthMoonNakshatra.balanceYears} 年）\n${activeDashaLine}\n${vimLines}`,
      hasAshtakavarga ? `【八分盘吉点】\n十二宫总计 ${data.ashtakavarga.grandTotal} 点。\n${savLines}` : '',
      hasDoshas ? `【火星煞与蛇局】\n火星煞：${describeManglik(manglik)}。\n蛇局：${KALA_SARPA_STATUS_LABELS[kalaSarpa.status]}${kalaSarpa.typeNameZh ? `，${kalaSarpa.typeNameZh}` : ''}，罗睺第${kalaSarpa.rahuHouse}宫、计都第${kalaSarpa.ketuHouse}宫。` : '',
      hasGochara ? `【土星与木星过境】\n${gocharaSection}` : '',
      schoolSection,
      options?.topic ? `【关注主题】\n${topicLabels[options.topic]}` : '',
      formatVedicClassics(options?.includeClassics),
      `【任务】\n${synastry ? '依据双方月亮、分项得分及未豁免条件分析关系，将甲方过境与双盘合参分开说明。' : '依据恒星黄道分盘、月宿、大运及过境事实回答问题。'}区分盘面事实与传统占星推演。`,
      `【限制】\n${data.limitations.join('\n').replace('（Whole Sign）', '').replace('BPHS', '《波罗奢罗根本占星》')}`,
      `【问题】\n${question}`,
    ].filter(Boolean).join('\n\n'),
  };
}

function renderVedicData(data: Data, question: string, options?: Input['prompt']) {
  return formatVedicPrompt(data, question, options);
}

export function renderHistoricalVedicData(
  savedData: Record<string, unknown>,
  fallback: Data,
  question: string,
  options?: Input['prompt'],
) {
  return formatVedicPrompt({ ...fallback, ...savedData } as Data, question, options, savedData);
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

export async function matchesSavedVedicData(
  data: unknown,
  source: VedicSource,
  expected: Data,
  validationTime?: string,
  allowLegacyReferenceTime = false,
): Promise<boolean> {
  if (sameJsonValue(data, expected, 1e-9)) return true;
  const saved = data as Partial<Data> | null;
  if (!saved || typeof saved !== 'object' || !sameJsonValue(saved.input, expected.input, 1e-9)) return false;
  if (Object.hasOwn(saved, 'dashamsha') && Object.hasOwn(saved, 'shadbala') && Object.hasOwn(saved, 'vargottama')
    && saved.shadbala?.shadbalaVersion !== 'bphs-seven-grahas-v2'
    && saved.shadbala && Object.hasOwn(saved.shadbala, 'shadbalaVersion')
    && saved.dashas && Object.hasOwn(saved.dashas, 'yoginiTimeline')) return false;
  return (await import('./vedic-compat')).matchesHistoricalVedicData(data, source, expected, validationTime, allowLegacyReferenceTime);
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
  const isOutOfRangeIso = (value: string | undefined) => {
    if (!value) return false;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) && !isVedicEphemerisYear(new Date(parsed).getUTCFullYear());
  };
  const allowLegacyReferenceTime = Boolean(
    isOutOfRangeIso(source.referenceTime)
    || (!source.referenceTime && typeof savedCurrentTime === 'string' && isOutOfRangeIso(savedCurrentTime)),
  );
  const expected = await calculateVedicData(source, validationTime, allowLegacyReferenceTime ? { allowLegacyReferenceTime } : undefined);
  if (!(await matchesSavedVedicData(data, source, expected, validationTime, allowLegacyReferenceTime))) {
    throw new Error('印占盘面与保存的出生资料不一致。');
  }
  // 先按保存时刻验证盘面，再沿用未指定参考时刻的旧请求按当前时间追问的行为。
  const promptData = !source.referenceTime && currentTime && Date.parse(currentTime) !== Date.parse(expected.gochara.referenceTime)
    ? await calculateVedicData(source, currentTime) : expected;
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  return renderVedicData(promptData, question, options ?? fallback);
}
