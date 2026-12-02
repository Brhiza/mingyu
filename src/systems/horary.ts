import {
  type Engine,
  DEG,
  angles,
  housesRegiomontanus,
  housesAlcabitius,
  housesWholeSign,
  angularity,
  dignityScore as archivedDignityScore,
  azAlt,
  isDayChart,
  julianDay,
  jdTT,
} from 'caelus';
import { embeddedEphemeris } from './astrology/ephemeris';
import { hasDegenerateAxes, houseAt, meridianAxes, polarAxisDegeneracy, resolveHouseCusps, wholeSignCusps } from './astrology/geometry';
import { normalizeDegrees, normalizeLongitude as normDeg, shortestArcDegrees as separation, signedDegreesDifference, zodiacSignIndex } from './astronomy/circle-math';
import { jdToUtcIso, timestampToJulianDay, julianDayToTimestamp } from './astronomy/ephemeris';
import { CLASSICAL_PLANETS, type ClassicalPlanet, WESTERN_SIGNS as SIGNS, WESTERN_SIGNS_ZH,
  WESTERN_PLANET_NAMES_ZH as PLANET_ZH, TRADITIONAL_RULER_BY_SIGN, CLASSICAL_EXALTATION_BY_SIGN,
  CHALDEAN_PLANET_ORDER } from './astrology/constants';
import { scoreClassicalDignity } from './astrology/dignities';
import { cyclicResidual } from './astronomy/root-finder';
import type { CivilTimeZoneInput } from './huangji/civil-time';
import { solarPlanetaryHour } from './astrology/planetary-hour';
import type { z } from 'zod';
import { sameJsonValue } from '../json-value';
import { formatSchoolGuidance } from '../prompt-selection';
import type { horaryInput } from '../schema';
import { formatClassicExcerpts, type ClassicExcerpt } from './classics';
import { buildMethodSituationDigest } from './situation-digest';

export { CLASSICAL_PLANETS, type ClassicalPlanet } from './astrology/constants';
export type HoraryHouseSystem = 'regiomontanus' | 'alcabitius' | 'whole_sign';
export type ZodiacElement = 'fire' | 'earth' | 'air' | 'water';

const HORARY_CLASSICS: readonly ClassicExcerpt[] = [
  {
    book: '基督教占星学（Christian Astrology）',
    chapter: '卷二·问事起盘先决与审盘警示',
    title: '上升早晚、土星七宫、月亮空亡与合根性',
    textType: 'paraphrase',
    edition: 'William Lilly《Christian Astrology》(1647) 规则概要释义（非原文）',
    quote: '上升不足三度为时尚早、过二十七度则局势已定；土星居一或七宫须慎防偏颇或障碍；月亮出座前不与任何古典行星成正相位则为虚空。',
    explanation: '古典卜卦在断吉凶前，先查上升度数、土星落位、燃烧之路、行星时合根性与月亮是否空亡，避免强断未熟之局。',
    condition: '古典卜卦占星起盘审盘警示（Strictures）与月亮状态核对',
  },
  {
    book: '基督教占星学（Christian Astrology）',
    chapter: '卷二·成事机制与互容接纳',
    title: '入相、光线传递与庙旺互容',
    textType: 'paraphrase',
    edition: 'William Lilly《Christian Astrology》(1647) 规则概要释义（非原文）',
    quote: '两征象星正行入相、或经快星光线传递与慢星光线收集而成局；若兼得庙旺互容，则即便阻滞亦能彼此成全。',
    explanation: '成事核心在入相（Applying）而非已过之出相（Separating），接纳与互容决定双方意愿与实质助力。',
    condition: '问卜者与事体主入出相、光线传递与互容核对',
  },
];

export function formatHoraryClassics(include?: boolean): string {
  return include
    ? formatClassicExcerpts(HORARY_CLASSICS, '典籍片段', {
        showEmptyNote: true,
        emptyNote: '当前卜卦占星暂未收录额外原典链接；请严格依古典七星与实算星历审盘。',
      })
    : '';
}

export const HORARY_SCHOOL_LABELS = {
  lilly: {
    label: 'William Lilly 古典卜卦派（严守审盘警示与接纳成事）',
    task: '严格按古典审盘警示、合根性、月亮空亡、尊贵分与入相/光线传递/互容分步裁断成败。',
    basis: 'William Lilly《Christian Astrology》雷格蒙塔努斯古典卜卦体系',
  },
  'modern-horary': {
    label: '现代实务卜卦派（重事件流向与心理阻滞剖析）',
    task: '以古典七星与宫位为骨架，重点结合月亮过去/未来相位、焦伤逆行压力及现实阻碍给出可执行调整建议。',
    basis: '现代实务卜卦（整合古典尊贵度与现实动因流向）',
  },
} as const;

export interface StrictureItem {
  code:
    | 'asc_early'
    | 'asc_late'
    | 'saturn_h1'
    | 'saturn_h7'
    | 'via_combusta_moon'
    | 'via_combusta_asc'
    | 'moon_voc'
    | 'not_radical'
    | 'degenerate_axes';
  severity: 'warning' | 'caution';
  messageZh: string;
}

export interface PlanetHoraryStatus {
  planet: ClassicalPlanet;
  nameZh: string;
  lon: number;
  sign: string;
  signZh: string;
  signIndex: number;
  signDeg: number;
  formattedDeg: string;
  house: number | null;
  angularity: 'angular' | 'succedent' | 'cadent' | null;
  speed: number;
  retrograde: boolean;
  solarCondition: 'cazimi' | 'combust' | 'under_beams' | null;
  inSect: boolean;
  viaCombusta: boolean;
  dignities: string[];
  dignityBreakdown: {
    rulership: number;
    exaltation: number;
    triplicity: number;
    term: number;
    face: number;
    detriment: number;
    fall: number;
    total: number;
    peregrine: boolean;
  };
}

export interface HoraryAspectRecord {
  from: ClassicalPlanet;
  to: ClassicalPlanet;
  aspect: string;
  aspectDeg: number;
  orb: number;
  separation: number;
  phase: 'applying' | 'separating' | 'exact';
  perfection?: SignificatorPerfection | null;
}

export type SignificatorPerfection =
  | { status: 'perfects'; julianDay: number }
  | { status: 'prohibited' | 'frustrated'; julianDay: number; blocker: ClassicalPlanet; intervened: ClassicalPlanet; aspect: string }
  | { status: 'refranation'; julianDay: number; blocker: ClassicalPlanet; stationJulianDay: number | null }
  | { status: 'sign_exit_before_perfection'; julianDay: number; blocker: ClassicalPlanet };


export interface MoonAspectScanItem {
  other: ClassicalPlanet;
  aspect: string;
  aspectDeg: number;
  orbDeg: number;
  phase: 'applying' | 'separating';
  julianDay: number;
}

export interface ReceptionDetail {
  from: ClassicalPlanet;
  to: ClassicalPlanet;
  dignitiesHeld: Array<'rulership' | 'exaltation' | 'triplicity' | 'term' | 'face'>;
  totalWeight: number;
  isMajorReception: boolean;
  descriptionZh: string;
}

export interface MutualReceptionResult {
  planetA: ClassicalPlanet;
  planetB: ClassicalPlanet;
  type: 'major_mutual' | 'mixed_mutual';
  aInB: ReceptionDetail;
  bInA: ReceptionDetail;
  descriptionZh: string;
}

export interface LightTransferRecord {
  kind: 'translation' | 'collection';
  carrier: ClassicalPlanet;
  planetA: ClassicalPlanet;
  planetB: ClassicalPlanet;
  aspectA: string;
  aspectB: string;
  descriptionZh: string;
  status?: 'ongoing' | 'completed';
  collectionEvidence?: { planetAJulianDay: number; planetBJulianDay: number; receptions: ReceptionDetail[] };
  exactSequence?: { separationJulianDay: number; perfectionJulianDay: number; completed: boolean };
}

const SIGNS_ORDER = SIGNS.map((sign) => sign.toLowerCase());
const SIGN_ZH = Object.fromEntries(SIGNS_ORDER.map((sign, index) => [sign, `${WESTERN_SIGNS_ZH[index]}座`]));


const SIGN_ELEMENT: Record<string, ZodiacElement> = {
  aries: 'fire', leo: 'fire', sagittarius: 'fire',
  taurus: 'earth', virgo: 'earth', capricorn: 'earth',
  gemini: 'air', libra: 'air', aquarius: 'air',
  cancer: 'water', scorpio: 'water', pisces: 'water',
};

const PLANET_TEMPERAMENT_ELEMENT: Record<ClassicalPlanet, ZodiacElement[]> = {
  sun: ['fire'],
  mars: ['fire'],
  saturn: ['earth'],
  jupiter: ['air'],
  mercury: ['earth', 'air'],
  moon: ['water'],
  venus: ['water'],
};

const TRIPLICITY_RULERS: Record<ZodiacElement, readonly ClassicalPlanet[]> = {
  fire: ['sun', 'jupiter', 'saturn'],
  earth: ['venus', 'moon', 'mars'],
  air: ['saturn', 'mercury', 'jupiter'],
  water: ['venus', 'mars', 'moon'],
};

const HOUSE_TOPIC_ZH: Record<number, string> = {
  1: '第1宫（自身/健康状态/问卜者处境）',
  2: '第2宫（财运/动产/随身失物）',
  3: '第3宫（兄弟手足/短途出行/文书消息）',
  4: '第4宫（田宅房产/父母/失物归宿/根基结局）',
  5: '第5宫（子女/恋爱桃花/投机娱乐）',
  6: '第6宫（疾病健康/下属雇员/日常劳务）',
  7: '第7宫（婚姻伴侣/合作谈判/对手他人）',
  8: '第8宫（他人钱财/遗产债务/深层危机）',
  9: '第9宫（高等学业/远行海外/官司法律/信仰）',
  10: '第10宫（事业名望/官禄上司/关键抉择）',
  11: '第11宫（贵人朋友/社群愿望/事业收益）',
  12: '第12宫（隐秘暗疾/小人是非/封闭场所）',
};

const DEFAULT_HORARY_ORBS = {
  conjunction: 8,
  sextile: 6,
  square: 7,
  trine: 8,
  opposition: 8,
} as const;

export const PTOLEMAIC_ASPECTS = [
  { name: 'conjunction', deg: 0 },
  { name: 'sextile', deg: 60 },
  { name: 'square', deg: 90 },
  { name: 'trine', deg: 120 },
  { name: 'opposition', deg: 180 },
] as const;

export const ASPECT_NAME_ZH: Record<string, string> = {
  conjunction: '合相 (0°)',
  sextile: '六合 (60°)',
  square: '四分 (90°)',
  trine: '三分 (120°)',
  opposition: '对冲 (180°)',
};



function signFromLon(lon: number) {
  const n = normDeg(lon);
  const idx = zodiacSignIndex(n);
  return { sign: SIGNS_ORDER[idx]!, signIndex: idx, signDeg: n - idx * 30 };
}

function formatSignDeg(signZh: string, signDeg: number): string {
  const d = Math.floor(signDeg);
  const m = Math.round((signDeg - d) * 60);
  const adjD = m === 60 ? d + 1 : d;
  const adjM = m === 60 ? 0 : m;
  return `${signZh} ${adjD}°${String(adjM).padStart(2, '0')}'`;
}

function isViaCombusta(lon: number): boolean {
  const n = normDeg(lon);
  return n >= 195 && n <= 225;
}

function getClassicalSignRulerByIndex(signIndex: number): ClassicalPlanet {
  return TRADITIONAL_RULER_BY_SIGN[normalizeDegrees(signIndex, 12)];
}

function isPlanetExaltedInSignIndex(planet: ClassicalPlanet, signIndex: number): boolean {
  return CLASSICAL_EXALTATION_BY_SIGN[normalizeDegrees(signIndex, 12)] === planet;
}

const ELEMENT_ZH: Record<ZodiacElement, string> = {
  fire: '火象',
  earth: '土象',
  air: '风象',
  water: '水象',
};

function evaluateRadicality(
  hourRulerRaw: string | null,
  dayRulerRaw: string | null,
  hourKind: string | null,
  ascLord: ClassicalPlanet,
  ascSign: string,
) {
  if (!hourRulerRaw) {
    return {
      isRadical: false,
      hourRuler: null as string | null,
      dayRuler: dayRulerRaw,
      hourKind,
      ascLord,
      reasonZh: '当前高纬度无常规日出日落周期，无法计算行星时（免予强行否定合根性）',
    };
  }
  const hourRuler = hourRulerRaw.toLowerCase() as ClassicalPlanet;
  if (hourRuler === ascLord) {
    return {
      isRadical: true,
      hourRuler,
      dayRuler: dayRulerRaw,
      hourKind,
      ascLord,
      reasonZh: `完全合根：行星时主星（${PLANET_ZH[hourRuler]}）与上升主星为同一星体`,
    };
  }
  const hrTemps = PLANET_TEMPERAMENT_ELEMENT[hourRuler] ?? [];
  const ascTemps = PLANET_TEMPERAMENT_ELEMENT[ascLord] ?? [];
  const sharedTemp = hrTemps.find((el) => ascTemps.includes(el));
  if (sharedTemp) {
    return {
      isRadical: true,
      hourRuler,
      dayRuler: dayRulerRaw,
      hourKind,
      ascLord,
      reasonZh: `同性合根：行星时主星（${PLANET_ZH[hourRuler]}）与上升主星（${PLANET_ZH[ascLord]}）同属${ELEMENT_ZH[sharedTemp]}性情`,
    };
  }
  const ascElement = SIGN_ELEMENT[ascSign];
  if (ascElement && TRIPLICITY_RULERS[ascElement].includes(hourRuler)) {
    return {
      isRadical: true,
      hourRuler,
      dayRuler: dayRulerRaw,
      hourKind,
      ascLord,
      reasonZh: `三分合根：行星时主星（${PLANET_ZH[hourRuler]}）为上升星座（${SIGN_ZH[ascSign]}）三分主星之一`,
    };
  }
  return {
    isRadical: false,
    hourRuler,
    dayRuler: dayRulerRaw,
    hourKind,
    ascLord,
    reasonZh: `未显古典合根：行星时主星（${PLANET_ZH[hourRuler] ?? hourRuler}）与上升主星（${PLANET_ZH[ascLord]}）非同星、非同性且非上升三分主`,
  };
}

type ExactAspect = {
  kind: 'exact_aspect';
  julianDay: number;
  other: ClassicalPlanet;
  aspect: (typeof PTOLEMAIC_ASPECTS)[number]['name'];
  aspectDeg: number;
  orbDeg: number;
};
type CarrierEvent = ExactAspect
  | { kind: 'ingress'; julianDay: number; body: ClassicalPlanet; sign: string }
  | { kind: 'station'; julianDay: number; body: ClassicalPlanet; direction: 'direct' | 'retrograde' };

export const aspectTargets = PTOLEMAIC_ASPECTS.flatMap(({ name, deg }) =>
  (deg === 0 || deg === 180 ? [deg] : [deg, -deg]).map((target) => ({ name, deg, target })));
const wrap = (angle: number) => signedDegreesDifference(angle, 0);
const JD_SECOND = 1 / 86_400;
const DIURNAL_PLANETS = new Set<ClassicalPlanet>(['sun', 'jupiter', 'saturn']);
const CAZIMI_DEG = 0.2833;
const COMBUST_DEG = 8.5;
const UNDER_BEAMS_DEG = 15;

// Secant interpolation converges rapidly for short ephemeris arcs. Keep a bracket for stations.
function eventRoot(left: number, right: number, before: number, after: number, residual: (time: number) => number, tolerance = 1e-7) {
  if (before === 0) return left;
  if (after === 0) return right;
  let lastTime = left, lastValue = before;
  let time = right, value = after;
  for (let i = 0; i < 24; i++) {
    const secant = time - value * (time - lastTime) / (value - lastValue);
    const next = secant > left && secant < right ? secant : (left + right) / 2;
    if (Math.abs(next - time) < JD_SECOND / 1000) return next;
    const nextValue = residual(next);
    if (Math.abs(nextValue) < tolerance) {
      const refined = next - nextValue * (next - time) / (nextValue - value);
      return refined >= left && refined <= right ? refined : next;
    }
    if (right - left < JD_SECOND / 200) return next;
    if (before * nextValue > 0) { left = next; before = nextValue; }
    else right = next;
    lastTime = time;
    lastValue = value;
    time = next;
    value = nextValue;
  }
  return (left + right) / 2;
}

// Conservative daily acceleration envelopes for the six apparent geocentric longitudes.
const maxAcceleration = { sun: 0.003, moon: 3, mercury: 0.6, venus: 0.25, mars: 0.1, jupiter: 0.04, saturn: 0.025 };

type MoonWindow = { events: CarrierEvent[]; start: number; end: number; exit: number | null };
const moonWindows = new WeakMap<Engine, Map<number, MoonWindow>>();

function scanMoonWindow(engine: Engine, jd: number, raw: PlanetPositions, sign: number): MoonWindow {
  const moonLon = raw.moon.lon;
  const moonAt = (time: number) => time === jd ? moonLon : engine.longitude('moon', time);
  const moonBoundary = (target: number, past: boolean) => {
    const residual = (time: number) => wrap(moonAt(time) - target);
    // Bracket on the same integer JD grid from every instant in the sign.
    const day = Math.floor(jd);
    let left = past ? day - 4 : day, before = residual(left);
    const end = past ? day + 1 : day + 5;
    for (let right = left + 1; right <= end; right++) {
      const after = residual(right);
      if (before <= 0 && after >= 0) return eventRoot(left, right, before, after, residual);
      left = right;
      before = after;
    }
    return null;
  };
  const entry = moonBoundary(sign * 30, true);
  const exit = moonBoundary((sign + 1) * 30, false);
  const start = entry ?? jd - 4, end = exit ?? jd + 4;
  const moonStart = moonAt(start), moonEnd = moonAt(end);
  const events: CarrierEvent[] = [];
  if (entry !== null) events.push({ kind: 'ingress', julianDay: entry, body: 'moon', sign: SIGNS[sign] });
  if (exit !== null) events.push({ kind: 'ingress', julianDay: exit, body: 'moon', sign: SIGNS[(sign + 1) % 12] });

  for (const body of CLASSICAL_PLANETS) {
    if (body === 'moon') continue;
    const { lon, speed } = raw[body];
    const at = (time: number) => time === jd ? lon : engine.longitude(body, time);
    const acceleration = maxAcceleration[body];
    const startOffset = start - jd, endOffset = end - jd;
    const estimatedStart = lon + speed * startOffset, estimatedEnd = lon + speed * endOffset;
    const startError = acceleration * startOffset ** 2 / 2, endError = acceleration * endOffset ** 2 / 2;
    let before: number | undefined, after: number | undefined;
    const atStart = () => before ??= at(start);
    const atEnd = () => after ??= at(end);
    const rel = (time: number) => moonAt(time) - at(time);
    const estimate = moonStart - estimatedStart;
    const estimatedArc = wrap(moonEnd - estimatedEnd - estimate);
    for (const { name, deg, target } of aspectTargets) {
      const approximate = wrap(estimate - target);
      if (approximate > startError || approximate + estimatedArc < -endError) continue;
      // The Moon gains longitude on each classical planet throughout this interval.
      const from = moonStart - atStart();
      const left = wrap(from - target), right = left + wrap(moonEnd - atEnd() - from);
      if (left > 0 || right <= 0) continue;
      const root = eventRoot(start, end, left, right, (time) => wrap(rel(time) - target));
      const exact = Math.round((root - 2_440_587.5) * 86_400_000) / 86_400_000 + 2_440_587.5;
      if (exact >= end) continue;
      events.push({ kind: 'exact_aspect', julianDay: exact, other: body, aspect: name, aspectDeg: deg, orbDeg: 0 });
    }

    let station: number | undefined;
    if (body !== 'sun' && Math.abs(speed) <= acceleration * Math.max(-startOffset, endOffset)) {
      const h = 1 / 1440;
      const velocity = (time: number) => wrap(at(time + h) - at(time - h)) / (2 * h);
      const left = velocity(start), right = velocity(end);
      if (left * right <= 0 && left !== right) {
        station = eventRoot(start, end, left, right, velocity, 1e-6);
        if (station < end) events.push({ kind: 'station', julianDay: station, body, direction: right < left ? 'retrograde' : 'direct' });
      }
    }
    const scanIngress = (left: number, right: number, first: number, last: number) => {
      const fromSign = Math.floor(first / 30), toSign = Math.floor(last / 30);
      if (fromSign === toSign) return;
      const target = (fromSign + Number(wrap(last - first) > 0)) * 30;
      const time = eventRoot(left, right, wrap(first - target), wrap(last - target), (t) => wrap(at(t) - target));
      if (time < end) events.push({ kind: 'ingress', julianDay: time, body, sign: SIGNS[toSign] });
    };
    const possibleIngress =
      Math.floor(Math.min(estimatedStart - startError, estimatedEnd - endError, lon) / 30) !==
      Math.floor(Math.max(estimatedStart + startError, estimatedEnd + endError, lon) / 30);
    if (station === undefined || station === start || station === end) {
      if (possibleIngress) scanIngress(start, end, atStart(), atEnd());
    }
    else {
      const turned = at(station);
      scanIngress(start, station, atStart(), turned);
      scanIngress(station, end, turned, atEnd());
    }
  }

  events.sort((a, b) => a.julianDay - b.julianDay);
  return { events, start, end, exit };
}

export function scanHoraryMoonEvents(engine: Engine, jd: number, raw: PlanetPositions) {
  const sign = Math.floor(raw.moon.lon / 30);
  let windows = moonWindows.get(engine);
  if (!windows) moonWindows.set(engine, windows = new Map());
  let window = windows.get(sign);
  if (!window || jd < window.start || jd >= window.end) {
    window = scanMoonWindow(engine, jd, raw, sign);
    if (window.exit !== null && window.events[0]?.kind === 'ingress' && window.events[0].body === 'moon') windows.set(sign, window);
  }
  const { start, end, exit } = window;
  // The events are shared by the whole sign passage; their orbs belong to the chart.
  const events = window.events.map((event) => event.kind === 'exact_aspect'
    ? { ...event, orbDeg: Number(Math.abs(separation(raw.moon.lon, raw[event.other].lon) - event.aspectDeg).toFixed(3)) }
    : { ...event });
  const aspects = events.filter((event): event is ExactAspect => event.kind === 'exact_aspect');
  const past = aspects.filter((event) => event.julianDay <= jd);
  const future = aspects.filter((event) => event.julianDay > jd);
  const scanItem = ({ kind: _kind, ...event }: ExactAspect, phase: MoonAspectScanItem['phase']): MoonAspectScanItem =>
    ({ ...event, phase });
  return {
    events, aspects, window: { start, end }, sign: SIGNS[sign], signExit: exit,
    lastAspect: past.length ? scanItem(past.at(-1)!, 'separating') : null,
    nextAspectBeforeSignExit: future.length ? scanItem(future[0], 'applying') : null,
    finalIntervalAspects: future.filter((event) => exit !== null && event.julianDay >= jd + Math.floor((exit - jd) / 0.125) * 0.125)
      .map((event) => scanItem(event, 'applying')),
  };
}

function translationsFromEvents(
  carrier: ClassicalPlanet, events: readonly CarrierEvent[], jd: number, first: ClassicalPlanet, second: ClassicalPlanet,
  currentAspect: (planet: ClassicalPlanet) => HoraryAspectRecord | null,
): LightTransferRecord[] {
  const results: LightTransferRecord[] = [];
  let from: ExactAspect | undefined;
  for (const to of events) {
    if (to.kind !== 'exact_aspect') continue;
    const previous = from;
    from = to;
    if (!previous || previous.julianDay > jd || previous.julianDay >= to.julianDay || previous.other === to.other ||
      ![first, second].includes(previous.other) || ![first, second].includes(to.other)) continue;
    const blocked = events.some((event) => {
      if (event === previous || event === to || event.julianDay < previous.julianDay || event.julianDay > to.julianDay) return false;
      if (event.kind === 'exact_aspect') return event.other !== previous.other && event.other !== to.other;
      return event.body === carrier || event.body === previous.other || event.body === to.other;
    });
    if (blocked) continue;
    const completed = to.julianDay <= jd;
    if (!completed) {
      const separating = currentAspect(previous.other), applying = currentAspect(to.other);
      if (separating?.aspect !== previous.aspect || separating.phase !== 'separating' ||
        applying?.aspect !== to.aspect || applying.phase !== 'applying') continue;
    }
    results.push({
      kind: 'translation', carrier, planetA: previous.other, planetB: to.other, aspectA: previous.aspect, aspectB: to.aspect,
      status: completed ? 'completed' : 'ongoing',
      exactSequence: { separationJulianDay: previous.julianDay, perfectionJulianDay: to.julianDay, completed },
      descriptionZh: `${PLANET_ZH[carrier]}由${PLANET_ZH[previous.other]}出离后与${PLANET_ZH[to.other]}成相，${completed ? '已完成' : '正在传光，预计完成'}于 UTC ${new Date(julianDayToTimestamp(to.julianDay)).toISOString()}。`,
    });
  }
  return results;
}

export type PlanetPositions = Record<ClassicalPlanet, { lon: number; speed: number }>;
export function queryPairAspect(
  a: ClassicalPlanet,
  b: ClassicalPlanet,
  raw: PlanetPositions,
  orbs: Record<string, number>,
  phaseSource: PlanetPositions = raw,
): HoraryAspectRecord | null {
  if (a === b) return null;
  const distance = separation(raw[a].lon, raw[b].lon);
  let aspDef: (typeof PTOLEMAIC_ASPECTS)[number] | undefined;
  let orb = Infinity;
  for (const candidate of PTOLEMAIC_ASPECTS) {
    const difference = distance - candidate.deg;
    if (Math.abs(difference) <= (orbs[candidate.name] ?? 0) && Math.abs(difference) < Math.abs(orb)) {
      aspDef = candidate;
      orb = difference;
    }
  }
  if (!aspDef) return null;
  const { lon: lonA, speed: speedA } = phaseSource[a];
  const { lon: lonB, speed: speedB } = phaseSource[b];
  const angle = wrap(lonA - lonB);
  const phaseOrb = Math.abs(angle) - aspDef.deg;
  const closing = (phaseOrb >= 0 ? 1 : -1) * (angle >= 0 ? 1 : -1) * (speedA - speedB);
  const phase = Math.abs(phaseOrb) < 1e-9 ? 'exact' : closing < 0 ? 'applying' : 'separating';
  return {
    from: a,
    to: b,
    aspect: aspDef.name,
    aspectDeg: aspDef.deg,
    orb: Number(orb.toFixed(3)),
    separation: Number(distance.toFixed(3)),
    phase,
  };
}

function samplePlanetLongitudes(engine: Pick<Engine, 'longitude'>, raw: PlanetPositions, jd: number) {
  const cache = new Map<ClassicalPlanet, Map<number, number>>();
  return (body: ClassicalPlanet, time: number) => {
    if (time === jd) return raw[body].lon;
    let values = cache.get(body);
    if (!values) cache.set(body, values = new Map());
    const existing = values.get(time);
    if (existing !== undefined) return existing;
    const longitude = engine.longitude(body, time);
    values.set(time, longitude);
    return longitude;
  };
}

function nearestAspectTarget(delta: number, angle: number) {
  return angle === 0 || angle === 180 || Math.abs(wrap(delta - angle)) <= Math.abs(wrap(delta + angle))
    ? angle : -angle;
}

/** Find the first exact event that resolves an applying leg. */
export function evaluateSignificatorPerfection(
  engine: Pick<Engine, 'longitude'>, raw: PlanetPositions, jd: number, aspect: HoraryAspectRecord,
  otherCollectionLeg?: ClassicalPlanet,
  at = samplePlanetLongitudes(engine, raw, jd),
): SignificatorPerfection | null {
  if (aspect.phase !== 'applying') return null;
  const { from, to } = aspect;
  const deltaAt = (time: number) => at(from, time) - at(to, time);
  const initialDelta = deltaAt(jd);
  const target = nearestAspectTarget(initialDelta, aspect.aspectDeg);
  const residual = cyclicResidual(deltaAt, initialDelta, target);
  const closingSide = Math.sign(residual(jd));
  const recipient = -closingSide * raw[from].speed >= closingSide * raw[to].speed ? to : from;
  const velocities = (body: ClassicalPlanet, time: number) => {
    const step = 1 / 1440;
    return wrap(at(body, time + step) - at(body, time - step)) / (2 * step);
  };
  const relativeVelocity = (time: number) => velocities(from, time) - velocities(to, time);
  const candidates = [from, to].flatMap((body) => CLASSICAL_PLANETS
    .filter((other) => other !== from && other !== to && !(body === recipient && other === otherCollectionLeg))
    .map((other) => ({ body, other, delta: raw[body].lon - raw[other].lon, speed: raw[body].speed - raw[other].speed,
      acceleration: maxAcceleration[body] + maxAcceleration[other] })));
  let before = residual(jd);
  for (let left = jd; left < jd + 120; left += 0.5) {
    const right = left + 0.5;
    const after = residual(right);
    let first: SignificatorPerfection | null = null;
    const consider = (event: SignificatorPerfection) => {
      if (!first || event.julianDay < first.julianDay) first = event;
    };
    if (before * after <= 0) {
      consider({ status: 'perfects', julianDay: eventRoot(left, right, before, after, residual) });
    }
    for (const body of [from, to]) {
      const start = at(body, left), end = at(body, right);
      const sign = zodiacSignIndex(start);
      if (sign === zodiacSignIndex(end)) continue;
      const boundary = (sign + Number(wrap(end - start) > 0)) * 30;
      const atBoundary = (time: number) => wrap(at(body, time) - boundary);
      consider({ status: 'sign_exit_before_perfection', blocker: body,
        julianDay: eventRoot(left, right, wrap(start - boundary), wrap(end - boundary), atBoundary) });
    }

    // Check a possible reversal even if both grid points remain on the same side
    // of the exact aspect. An extremum can conceal two contacts within one step.
    const speedBound = (maxAcceleration[from] + maxAcceleration[to]) * (right - left);
    if (before * after > 0 && Math.abs(after - before) <= speedBound * (right - left)) {
      const startSpeed = relativeVelocity(left), endSpeed = relativeVelocity(right);
      if (closingSide * startSpeed <= 0 && closingSide * endSpeed > 0) {
        const turn = eventRoot(left, right, startSpeed, endSpeed, relativeVelocity, 1e-6);
        const atTurn = residual(turn);
        if (before * atTurn <= 0) {
          consider({ status: 'perfects', julianDay: eventRoot(left, turn, before, atTurn, residual) });
        } else {
          const changeFrom = velocities(from, right) - velocities(from, left);
          const changeTo = velocities(to, right) - velocities(to, left);
          const moving = closingSide * changeFrom >= -closingSide * changeTo ? from : to;
          const speedAt = (time: number) => velocities(moving, time);
          // Relative motion can reverse before the planet's own station.
          const stationStart = Math.max(jd, turn - 7), stationEnd = turn + 7;
          const a = speedAt(stationStart), b = speedAt(stationEnd);
          consider({ status: 'refranation', blocker: moving, julianDay: turn,
            stationJulianDay: a * b < 0 ? eventRoot(stationStart, stationEnd, a, b, speedAt, 1e-6) : null });
        }
      }
    }
    for (const { body, other, delta, speed, acceleration } of candidates) {
      const endDays = right - jd;
      const drift = speed * (left - jd);
      const margin = acceleration * endDays ** 2 / 2 + Math.abs(speed) * (right - left);
      if (!aspectTargets.some(({ target }) => Math.abs(wrap(delta + drift - target)) <= margin)) continue;
      const relative = (time: number) => at(body, time) - at(other, time);
      const start = relative(left), end = relative(right);
      const motion = wrap(end - start);
      if (motion === 0) continue;
      for (const contact of aspectTargets) {
        const a = wrap(start - contact.target), b = a + motion;
        if (a * b > 0 || (a === 0 && left === jd)) continue;
        const exact = eventRoot(left, right, a, b, (time) => wrap(relative(time) - contact.target));
        const bodyApplies = -Math.sign(a) * wrap(at(body, right) - at(body, left)) > Math.sign(a) * wrap(at(other, right) - at(other, left));
        consider({ status: body === recipient && bodyApplies ? 'frustrated' : 'prohibited',
          julianDay: exact, blocker: other, intervened: body, aspect: contact.name });
      }
    }
    if (first) return first;
    before = after;
  }
  return null;
}

/** Refine the two candidate legs, then check intervening aspects and sign changes. */
function carrierSequence(
  engine: Engine, raw: PlanetPositions, jd: number, carrier: ClassicalPlanet,
  first: HoraryAspectRecord, second: HoraryAspectRecord,
): CarrierEvent[] {
  const at = samplePlanetLongitudes(engine, raw, jd);
  const leg = (aspect: HoraryAspectRecord): ExactAspect | null => {
    const direction = aspect.phase === 'applying' ? 1 : -1;
    const sample = (t: number) => at(carrier, t) - at(aspect.to, t);
    const target = nearestAspectTarget(sample(jd), aspect.aspectDeg);
    const residual = cyclicResidual(sample, sample(jd), target);
    // A relevant sign change during either leg already interrupts the transfer.
    const carrierSign = Math.floor(raw[carrier].lon / 30);
    const otherSign = Math.floor(raw[aspect.to].lon / 30);
    let time = jd, value = residual(time);
    for (let i = 1; i <= 60; i++) {
      const next = jd + direction * i / 2;
      const after = residual(next);
      if (value * after <= 0) {
        const julianDay = direction > 0 ? eventRoot(time, next, value, after, residual)
          : eventRoot(next, time, after, value, residual);
        return { kind: 'exact_aspect', julianDay, other: aspect.to, aspect: aspect.aspect as ExactAspect['aspect'], aspectDeg: aspect.aspectDeg, orbDeg: Math.abs(aspect.orb) };
      }
      if (Math.abs(after) >= Math.abs(value) ||
          Math.floor(at(carrier, next) / 30) !== carrierSign || Math.floor(at(aspect.to, next) / 30) !== otherSign) break;
      time = next;
      value = after;
    }
    return null;
  };
  const eventA = leg(first);
  if (!eventA) return [];
  const eventB = leg(second);
  if (!eventB) return [];
  const [from, to] = eventA.julianDay <= eventB.julianDay ? [eventA, eventB] : [eventB, eventA];
  const relevant = [carrier, from.other, to.other];
  const otherTargets = CLASSICAL_PLANETS.filter((body) => !relevant.includes(body)).flatMap((body) => {
    const delta = raw[carrier].lon - raw[body].lon;
    const speed = raw[carrier].speed - raw[body].speed;
    const left = from.julianDay - jd, right = to.julianDay - jd;
    const error = (maxAcceleration[carrier] + maxAcceleration[body]) * Math.max(left ** 2, right ** 2) / 2;
    const estimatedStart = speed * left, estimatedEnd = speed * right;
    const min = Math.min(estimatedStart, estimatedEnd) - error;
    const max = Math.max(estimatedStart, estimatedEnd) + error;
    const targets = aspectTargets.filter(({ target }) => {
      const distance = wrap(target - delta);
      return (min <= distance && distance <= max) || (min <= distance + 360 && distance + 360 <= max) ||
        (min <= distance - 360 && distance - 360 <= max);
    });
    return targets.length ? [{ body, targets }] : [];
  });
  for (let left = from.julianDay; left < to.julianDay;) {
    const right = Math.min(left + 0.5, to.julianDay);
    for (const body of relevant) {
      if (Math.floor(at(body, left) / 30) !== Math.floor(at(body, right) / 30)) {
        return [];
      }
    }
    for (const { body, targets } of otherTargets) {
      const sample = (time: number) => at(carrier, time) - at(body, time);
      const before = sample(left), after = sample(right);
      for (const { target } of targets) {
        const a = wrap(before - target), b = a + wrap(after - before);
        if (a * b <= 0 && a !== b) return [];
      }
    }
    left = right;
  }
  return [from, to];
}

function detectLightTransfers(
  engine: Engine,
  jd: number,
  raw: PlanetPositions,
  querent: ClassicalPlanet,
  quesited: ClassicalPlanet,
  orbs: Record<string, number>,
  sect: 'day' | 'night',
  legacy: boolean,
  at: ReturnType<typeof samplePlanetLongitudes>,

): LightTransferRecord[] {
  if (querent === quesited) return [];
  const results: LightTransferRecord[] = [];
  const speedA = Math.abs(raw[querent].speed);
  const speedB = Math.abs(raw[quesited].speed);

  for (const c of CLASSICAL_PLANETS) {
    if (c === querent || c === quesited) continue;
    const speedC = Math.abs(raw[c].speed);
    const aspCA = queryPairAspect(c, querent, raw, orbs);
    const aspCB = queryPairAspect(c, quesited, raw, orbs);
    if (!aspCA || !aspCB) continue;

    if (c !== 'moon' && speedC > speedA && speedC > speedB &&
      (aspCA.phase === 'separating' || aspCB.phase === 'separating')) {
      const events = carrierSequence(engine, raw, jd, c, aspCA, aspCB);
      results.push(...translationsFromEvents(c, events, jd, querent, quesited, (body) => body === querent ? aspCA : aspCB));
    }

    if (speedC < speedA && speedC < speedB && aspCA.phase === 'applying' && aspCB.phase === 'applying') {
      let collectionEvidence: LightTransferRecord['collectionEvidence'];
      if (!legacy) {
        const weight = CHALDEAN_PLANET_ORDER.indexOf(c);
        if (weight >= Math.min(CHALDEAN_PLANET_ORDER.indexOf(querent), CHALDEAN_PLANET_ORDER.indexOf(quesited))) continue;
        const receptionA = evaluateReceptionBetween(querent, c, raw, sect);
        const receptionB = evaluateReceptionBetween(quesited, c, raw, sect);
        if (!receptionA || !receptionB) continue;
        const first = evaluateSignificatorPerfection(engine, raw, jd, aspCA, quesited, at);
        if (first?.status !== 'perfects') continue;
        const second = evaluateSignificatorPerfection(engine, raw, jd, aspCB, querent, at);
        if (second?.status !== 'perfects') continue;
        collectionEvidence = { planetAJulianDay: first.julianDay, planetBJulianDay: second.julianDay, receptions: [receptionA, receptionB] };
      }
      results.push({
        kind: 'collection',
        ...(collectionEvidence ? { collectionEvidence } : {}),
        carrier: c,
        planetA: querent,
        planetB: quesited,
        aspectA: aspCA.aspect,
        aspectB: aspCB.aspect,
        descriptionZh: `光线收集：${PLANET_ZH[querent]}（${ASPECT_NAME_ZH[aspCA.aspect] ?? aspCA.aspect}）与 ${PLANET_ZH[quesited]}（${ASPECT_NAME_ZH[aspCB.aspect] ?? aspCB.aspect}）均入相重星 ${PLANET_ZH[c]}`,
      });
    }
  }
  return results;
}

function horaryDignityScore(planet: ClassicalPlanet, longitude: number, sect: 'day' | 'night', legacy: boolean) {
  if (legacy) return archivedDignityScore(planet, longitude, sect);
  const score = scoreClassicalDignity(planet, longitude, sect === 'day');
  const points = Object.fromEntries(score.details.map(({ kind, points }) => [kind, points]));
  return { rulership: points.domicile ?? 0, exaltation: points.exaltation ?? 0,
    triplicity: points.triplicity ?? 0, term: points.term ?? 0, face: points.face ?? 0,
    detriment: points.detriment ?? 0, fall: points.fall ?? 0, total: score.score, peregrine: score.peregrine };
}

function evaluateReceptionBetween(
  from: ClassicalPlanet,
  to: ClassicalPlanet,
  planets: Record<ClassicalPlanet, { lon: number }>,
  sect: 'day' | 'night',
  legacy = false,
): ReceptionDetail | null {
  if (from === to) return null;
  const score = horaryDignityScore(to, planets[from].lon, sect, legacy);
  const held: Array<'rulership' | 'exaltation' | 'triplicity' | 'term' | 'face'> = [];
  if (score.rulership > 0) held.push('rulership');
  if (score.exaltation > 0) held.push('exaltation');
  if (score.triplicity > 0) held.push('triplicity');
  if (score.term > 0) held.push('term');
  if (score.face > 0) held.push('face');

  const weight = score.rulership + score.exaltation + score.triplicity + score.term + score.face;
  if (held.length === 0 || weight <= 0) return null;

  const dignityZhMap = { rulership: '庙(+5)', exaltation: '旺(+4)', triplicity: '三分(+3)', term: '界(+2)', face: '面(+1)' } as const;
  return {
    from,
    to,
    dignitiesHeld: held,
    totalWeight: weight,
    isMajorReception: held.includes('rulership') || held.includes('exaltation'),
    descriptionZh: `${PLANET_ZH[from]} 落于 ${PLANET_ZH[to]} 的 ${held.map((h) => dignityZhMap[h]).join(' + ')}（${PLANET_ZH[to]} 接纳 ${PLANET_ZH[from]}）`,
  };
}

type Input = z.infer<typeof horaryInput>;

export interface HoraryCalculationSource {
  divinationTime: string;
  horary: CivilTimeZoneInput & {
    latitude: number;
    longitude: number;
    quesitedHouse: number;
    houseSystem: HoraryHouseSystem;
    aspectOrbs?: Partial<Record<keyof typeof DEFAULT_HORARY_ORBS, number>>;
  };
}

const recentPlanetaryHours = new Map<string, NonNullable<ReturnType<typeof solarPlanetaryHour>>>();

function planetaryHourAt(engine: Engine, jd: number, latitude: number, longitude: number, zone: CivilTimeZoneInput) {
  const key = JSON.stringify([latitude, longitude, zone.timeZoneId, zone.timezone]);
  const previous = recentPlanetaryHours.get(key);
  // Defer boundary instants to the solar calculation because its phase input
  // and returned endpoints each involve independent floating-point rounding.
  const tolerance = 1e-8;
  if (previous && jd > previous.start + tolerance && jd < previous.end - tolerance) return previous;
  const result = solarPlanetaryHour(engine, jd, latitude, longitude, zone);
  if (result) {
    if (!previous && recentPlanetaryHours.size >= 32) recentPlanetaryHours.delete(recentPlanetaryHours.keys().next().value!);
    recentPlanetaryHours.set(key, result);
  }
  return result;
}

type CalcCompatOptions = {
  weekdayBasis?: 'civil-sunrise' | 'utc-sunrise';
  legacyClassical?: boolean;
  legacyGeometry?: boolean;
  previousHourSolver?: boolean;
  planetaryHour?: (...args: Parameters<typeof planetaryHourAt>) => Omit<NonNullable<ReturnType<typeof planetaryHourAt>>, 'dayNightBasis'> | null;
  archive?: typeof import('./horary-compat').historicalAlgorithms;
};

const legacyClassicalOptions: CalcCompatOptions = { legacyClassical: true };

export function calculateHoraryData(input: HoraryCalculationSource, compat?: Pick<CalcCompatOptions, 'legacyClassical' | 'legacyGeometry'> | boolean) {
  return calculateHoraryChart(input, typeof compat === 'object' ? compat : compat ? legacyClassicalOptions : undefined).chart;
}

/** Synchronous source-module entry point used by the Node archive fixtures. */
export function calculateHistoricalHoraryData(input: HoraryCalculationSource) {
  const load = process.getBuiltinModule('module')!.createRequire(import.meta.url);
  const { calculateArchivedHorary } = load('./horary-compat.ts') as typeof import('./horary-compat');
  return calculateArchivedHorary(input);
}

export function calculateHoraryChart(input: HoraryCalculationSource, compat?: CalcCompatOptions) {
  const historical = Boolean(compat?.archive);
  const weekdayBasis = compat?.weekdayBasis ?? 'civil-sunrise';
  const legacyClassical = compat?.legacyClassical ?? historical;
  const legacyGeometry = compat?.legacyGeometry ?? legacyClassical;
  const lat = input.horary.latitude;
  const lon = input.horary.longitude;
  const quesitedHouse = input.horary.quesitedHouse;
  const houseSystem = input.horary.houseSystem;

  const d = new Date(Date.parse(input.divinationTime));
  if (Number.isNaN(d.getTime())) throw new Error('无效的卜卦时间。');
  const jdUt = historical
    ? julianDay(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds())
    : timestampToJulianDay(d.getTime());

  const engine = embeddedEphemeris;
  const degenerate = !historical && hasDegenerateAxes(lat);
  const axes = degenerate ? null : angles(engine.data, jdUt, lat, lon);
  const degrees = (rad: number) => normalizeDegrees(rad / DEG, 360);
  const ascLon = axes ? degrees(axes[0]) : null;
  const houses = axes && ascLon !== null ? (() => {
    const [asc, , armc, eps] = axes;
    const requestedCusps = houseSystem === 'whole_sign' && !legacyGeometry ? wholeSignCusps(ascLon)
      : (houseSystem === 'regiomontanus' ? housesRegiomontanus(armc, lat * DEG, eps)
      : houseSystem === 'alcabitius' ? housesAlcabitius(armc, lat * DEG, eps) : housesWholeSign(asc)).map(degrees);
    return historical ? { cusps: requestedCusps, houseSystem, fallbackReason: undefined } : resolveHouseCusps(requestedCusps, ascLon, houseSystem);
  })() : null;
  const cusps = houses?.cusps ?? [];
  const rawMc = axes ? degrees(axes[1]) : null;
  const meridian = rawMc !== null && houses && !legacyGeometry ? meridianAxes(rawMc, cusps, houses.houseSystem) : null;
  const mcLon = meridian?.mc ?? rawMc;
  const jde = jdTT(jdUt), beforeJde = jdTT(jdUt - 0.25), afterJde = jdTT(jdUt + 0.25);
  // Reuse the same three TT frames for the classical planets, with Caelus' half-day speed stencil.
  const raw = {} as Record<ClassicalPlanet, { lon: number; lat: number; speed: number; retrograde: boolean }>;
  for (const body of CLASSICAL_PLANETS) {
    if (historical) {
      raw[body] = engine.position(body, jdUt);
      continue;
    }
    const [longitude, latitude] = engine.ecliptic(body, jde);
    const before = engine.ecliptic(body, beforeJde)[0] / DEG;
    const after = engine.ecliptic(body, afterJde)[0] / DEG;
    const speed = signedDegreesDifference(after, before) / 0.5;
    raw[body] = { lon: longitude / DEG, lat: latitude / DEG, speed, retrograde: speed < 0 };
  }
  const dayFlag = historical ? isDayChart(engine, jdUt, lat, lon)
    : azAlt(engine.data, raw.sun.lon, raw.sun.lat, jdUt, lat, lon)[1] > 0;
  const sect: 'day' | 'night' = dayFlag ? 'day' : 'night';

  const ascSignInfo = ascLon === null ? null : signFromLon(ascLon);
  const ascSignZh = ascSignInfo ? SIGN_ZH[ascSignInfo.sign] ?? ascSignInfo.sign : '';
  const ascLord = ascSignInfo ? getClassicalSignRulerByIndex(ascSignInfo.signIndex) : null;
  const mcSignInfo = mcLon === null ? null : signFromLon(mcLon);
  const mcSignZh = mcSignInfo ? SIGN_ZH[mcSignInfo.sign] ?? mcSignInfo.sign : '';
  const quesitedSignIndex = houses && ascSignInfo
    ? houses.houseSystem === 'whole_sign' && !legacyGeometry
      ? (cusps[0] / 30 + quesitedHouse - 1) % 12
      : signFromLon(cusps[quesitedHouse - 1]).signIndex
    : null;
  const quesitedLord = quesitedSignIndex === null ? null : getClassicalSignRulerByIndex(quesitedSignIndex);

  const planets = {} as Record<ClassicalPlanet, PlanetHoraryStatus>;
  for (const p of CLASSICAL_PLANETS) {
    const body = raw[p];
    const house = houses ? compat?.archive ? compat.archive.house(body.lon, cusps) : houseAt(body.lon, cusps) : null;
    const sInfo = signFromLon(body.lon);
    const sZh = SIGN_ZH[sInfo.sign] ?? sInfo.sign;
    const dScore = horaryDignityScore(p, body.lon, sect, legacyClassical);
    const basicDignities = [
      dScore.rulership ? 'domicile' : null, dScore.exaltation ? 'exaltation' : null,
      dScore.detriment ? 'detriment' : null, dScore.fall ? 'fall' : null,
    ].filter((kind): kind is string => kind !== null);
    const sunDistance = separation(body.lon, raw.sun.lon);
    const solarCond = sunDistance <= CAZIMI_DEG ? 'cazimi' : sunDistance <= COMBUST_DEG ? 'combust'
      : sunDistance <= UNDER_BEAMS_DEG ? 'under_beams' : null;
    const sectMatched = p !== 'mercury' && DIURNAL_PLANETS.has(p) === dayFlag;

    planets[p] = {
      planet: p,
      nameZh: PLANET_ZH[p],
      lon: Number(body.lon.toFixed(4)),
      sign: sInfo.sign,
      signZh: sZh,
      signIndex: sInfo.signIndex,
      signDeg: Number(sInfo.signDeg.toFixed(4)),
      formattedDeg: formatSignDeg(sZh, sInfo.signDeg),
      house,
      angularity: house === null ? null : angularity(house),
      speed: Number(body.speed.toFixed(5)),
      retrograde: body.retrograde,
      solarCondition: p === 'sun' ? null : solarCond,
      inSect: sectMatched,
      viaCombusta: isViaCombusta(body.lon),
      dignities: basicDignities,
      dignityBreakdown: {
        rulership: dScore.rulership,
        exaltation: dScore.exaltation,
        triplicity: dScore.triplicity,
        term: dScore.term,
        face: dScore.face,
        detriment: dScore.detriment,
        fall: dScore.fall,
        total: dScore.total,
        peregrine: dScore.peregrine,
      },
    };
  }

  // Resolve planetary-hour weekday from the observation site's explicit civil zone
  // or mean solar longitude, independent of the caller's ISO offset formatting.
  const zone = weekdayBasis === 'utc-sunrise'
    ? { timezone: 0 }
    : { timeZoneId: input.horary.timeZoneId, timezone: input.horary.timezone };
  const pHour = degenerate
    ? null
    : compat?.previousHourSolver ? solarPlanetaryHour(engine, jdUt, lat, lon, zone, true)
      : (compat?.planetaryHour ?? planetaryHourAt)(engine, jdUt, lat, lon, zone);
  const radicality = ascLord && ascSignInfo ? evaluateRadicality(
    pHour?.ruler ?? null,
    pHour?.dayRuler ?? null,
    pHour?.kind ?? null,
    ascLord,
    ascSignInfo.sign,
  ) : { isRadical: false, hourRuler: null, dayRuler: null, hourKind: null, ascLord: null, reasonZh: polarAxisDegeneracy };

  const lunar = scanHoraryMoonEvents(engine, jdUt, raw);
  const moonFlow = { lastAspect: lunar.lastAspect, nextAspectBeforeSignExit: lunar.nextAspectBeforeSignExit };
  const archivedMoon = compat?.archive?.moon(engine, jdUt, planets, raw);
  const isVoid = archivedMoon?.voidOfCourse.isVoid ?? !lunar.nextAspectBeforeSignExit;

  const strictures: StrictureItem[] = degenerate ? [{ code: 'degenerate_axes', severity: 'warning', messageZh: polarAxisDegeneracy }] : [];
  if (ascSignInfo && ascSignInfo.signDeg < 3) {
    strictures.push({ code: 'asc_early', severity: 'warning', messageZh: `上升点仅 ${ascSignInfo.signDeg.toFixed(2)}°（< 3°）：问事时机过早、变数未熟` });
  }
  if (ascSignInfo && ascSignInfo.signDeg > 27) {
    strictures.push({ code: 'asc_late', severity: 'warning', messageZh: `上升点达 ${ascSignInfo.signDeg.toFixed(2)}°（> 27°）：大局已定或错失最佳介入时机` });
  }
  if (planets.saturn.house === 1) {
    strictures.push({ code: 'saturn_h1', severity: 'caution', messageZh: '土星落第1宫：问卜者自身背负顾虑或推进迟滞' });
  }
  if (planets.saturn.house === 7) {
    strictures.push({ code: 'saturn_h7', severity: 'warning', messageZh: '土星落第7宫：古典「占星师警示」（对方/合作方存障碍或判断易偏）' });
  }
  if (planets.moon.viaCombusta) {
    strictures.push({ code: 'via_combusta_moon', severity: 'warning', messageZh: `月亮落燃烧之路（${planets.moon.formattedDeg}，天秤15°~天蝎15°）：情绪波动与局势动荡` });
  }
  if (ascLon !== null && ascSignInfo && isViaCombusta(ascLon)) {
    strictures.push({ code: 'via_combusta_asc', severity: 'caution', messageZh: `上升点落燃烧之路（${formatSignDeg(ascSignZh, ascSignInfo.signDeg)}）` });
  }
  if (isVoid) {
    strictures.push({ code: 'moon_voc', severity: 'warning', messageZh: `月亮空亡（Void of Course，离开${planets.moon.signZh}前无正相位入相）：事态多维持现状` });
  }
  if (!radicality.isRadical && pHour) {
    strictures.push({ code: 'not_radical', severity: 'caution', messageZh: radicality.reasonZh });
  }

  const orbs = { ...DEFAULT_HORARY_ORBS, ...input.horary.aspectOrbs };
  const pairAspect = (first: ClassicalPlanet | null, second: ClassicalPlanet | null) =>
    first && second ? queryPairAspect(first, second, raw, orbs, historical ? planets : raw) : null;
  const at = samplePlanetLongitudes(engine, raw, jdUt);
  const withPerfection = (aspect: HoraryAspectRecord | null) =>
    aspect?.phase === 'applying' && !legacyClassical
      ? { ...aspect, perfection: evaluateSignificatorPerfection(engine, raw, jdUt, aspect, undefined, at) } : aspect;
  const significatorAspects = {
    querentToQuesited: withPerfection(pairAspect(ascLord, quesitedLord)),
    moonToQuesited: withPerfection(pairAspect('moon', quesitedLord)),
    moonToQuerent: withPerfection(pairAspect('moon', ascLord)),
  };
  const transfers = (first: ClassicalPlanet, second: ClassicalPlanet) => compat?.archive
    ? compat.archive.transfers(raw, first, second, planets, orbs)
    : detectLightTransfers(engine, jdUt, raw, first, second, orbs, sect, legacyClassical, at);
  const lightTransfers = ascLord && quesitedLord ? [
    ...(!historical && ascLord !== quesitedLord && ascLord !== 'moon' && quesitedLord !== 'moon'
      ? translationsFromEvents('moon', lunar.events, jdUt, ascLord, quesitedLord, (body) => pairAspect('moon', body))
      : []),
    ...transfers(ascLord, quesitedLord),
    ...(ascLord !== 'moon' && quesitedLord !== 'moon'
      ? transfers('moon', quesitedLord)
      : []),
  ] : [];

  const receptions: ReceptionDetail[] = [];
  const mutualReceptions: MutualReceptionResult[] = [];
  const keyPlanets = [...new Set([ascLord, 'moon' as const, quesitedLord])].filter((p) => p !== null);

  const mirrorOrb = 1;
  const mirrorContacts = (axis: number) => keyPlanets.flatMap((target, index) =>
    keyPlanets.slice(index + 1).flatMap((source) => {
      const longitude = normDeg(axis - raw[source].lon);
      const deviation = separation(raw[target].lon, longitude);
      return deviation <= mirrorOrb ? [{ source, target, longitude, deviation, allowedOrb: mirrorOrb }] : [];
    }));
  const significatorAntiscia = legacyGeometry ? undefined : {
    antiscia: mirrorContacts(180),
    contraAntiscia: mirrorContacts(0),
  };

  for (let i = 0; i < keyPlanets.length; i++) {
    for (let j = i + 1; j < keyPlanets.length; j++) {
      const a = keyPlanets[i]!;
      const b = keyPlanets[j]!;
      const rAB = evaluateReceptionBetween(a, b, legacyClassical ? planets : raw, sect, legacyClassical);
      const rBA = evaluateReceptionBetween(b, a, legacyClassical ? planets : raw, sect, legacyClassical);
      if (rAB) receptions.push(rAB);
      if (rBA) receptions.push(rBA);
      if (rAB && rBA && (rAB.isMajorReception || rBA.isMajorReception)) {
        const bothMajor = rAB.isMajorReception && rBA.isMajorReception;
        mutualReceptions.push({
          planetA: a,
          planetB: b,
          type: bothMajor ? 'major_mutual' : 'mixed_mutual',
          aInB: rAB,
          bInA: rBA,
          descriptionZh: `${bothMajor ? '强互容（庙/旺互容）' : '混合互容'}：${PLANET_ZH[a]} 与 ${PLANET_ZH[b]} 互相接纳`,
        });
      }
    }
  }

  for (let i = 0; i < CLASSICAL_PLANETS.length; i++) {
    for (let j = i + 1; j < CLASSICAL_PLANETS.length; j++) {
      const a = CLASSICAL_PLANETS[i]!;
      const b = CLASSICAL_PLANETS[j]!;
      if (mutualReceptions.some((m) => (m.planetA === a && m.planetB === b) || (m.planetA === b && m.planetB === a))) {
        continue;
      }
      const aInBByDomOrEx =
        getClassicalSignRulerByIndex(planets[a].signIndex) === b || isPlanetExaltedInSignIndex(b, planets[a].signIndex);
      const bInAByDomOrEx =
        getClassicalSignRulerByIndex(planets[b].signIndex) === a || isPlanetExaltedInSignIndex(a, planets[b].signIndex);
      if (aInBByDomOrEx && bInAByDomOrEx) {
        const rAB = evaluateReceptionBetween(a, b, legacyClassical ? planets : raw, sect, legacyClassical);
        const rBA = evaluateReceptionBetween(b, a, legacyClassical ? planets : raw, sect, legacyClassical);
        if (rAB && rBA) {
          mutualReceptions.push({
            planetA: a,
            planetB: b,
            type: 'major_mutual',
            aInB: rAB,
            bInA: rBA,
            descriptionZh: `外围庙/旺互容：${PLANET_ZH[a]} 与 ${PLANET_ZH[b]} 互相拥有主要主权`,
          });
        }
      }
    }
  }

  const chart = {
    input,
    planetaryHourWeekdayBasis: weekdayBasis,
    utcIso: d.toISOString(),
    jdUt,
    location: { lat, lon },
    houseSystemRequested: houseSystem,
    houseSystem: houses?.houseSystem ?? null,
    ...(houses?.fallbackReason ? { houseSystemFallbackReason: houses.fallbackReason } : {}),
    ...(meridian?.rawMeridian ? { rawMeridian: meridian.rawMeridian, ic: { lon: Number(meridian.ic.toFixed(4)) } } : {}),
    ...(degenerate ? { axisStatus: 'degenerate' as const, axisDegeneracyReason: polarAxisDegeneracy } : {}),
    sect,
    asc: ascLon !== null && ascSignInfo ? {
      lon: Number(ascLon.toFixed(4)),
      sign: ascSignInfo.sign,
      signZh: ascSignZh,
      signDeg: Number(ascSignInfo.signDeg.toFixed(4)),
      formattedDeg: formatSignDeg(ascSignZh, ascSignInfo.signDeg),
      viaCombusta: isViaCombusta(ascLon),
      lord: ascLord,
    } : null,
    mc: mcLon !== null && mcSignInfo ? {
      lon: Number(mcLon.toFixed(4)),
      sign: mcSignInfo.sign,
      signZh: mcSignZh,
      signDeg: Number(mcSignInfo.signDeg.toFixed(4)),
      formattedDeg: formatSignDeg(mcSignZh, mcSignInfo.signDeg),
    } : null,
    cusps: cusps.map((c) => Number(c.toFixed(4))),
    quesitedHouse,
    quesitedHouseLabelZh: HOUSE_TOPIC_ZH[quesitedHouse] ?? `第${quesitedHouse}宫`,
    querentLord: ascLord,
    quesitedLord,
    sameSignificatorFallbackToMoon: ascLord !== null && ascLord === quesitedLord,
    planetaryHour: pHour
      ? { ruler: String(pHour.ruler), kind: String(pHour.kind), hour: Number(pHour.hour), dayRuler: String(pHour.dayRuler), start: pHour.start, end: pHour.end }
      : null,
    radicality,
    strictures,
    isChartFitForJudgment: !strictures.some((s) => s.severity === 'warning'),
    voidOfCourse: { isVoid, sign: lunar.sign, signExit: lunar.signExit, nextAspect: lunar.nextAspectBeforeSignExit?.julianDay ?? null,
      ...(lunar.finalIntervalAspects.length ? { finalIntervalAspects: lunar.finalIntervalAspects } : {}) },
    moonEvents: lunar.events,
    moonEventWindow: lunar.window,
    moonFlow,
    planets,
    significatorAspects,
    ...(significatorAntiscia ? { significatorAntiscia } : {}),
    lightTransfers,
    receptions,
    mutualReceptions,
    limitations: [
      '月亮事件以所在星座的进入至离开为搜索窗。传光以古典五相位连续成相为依据，在途传光的两端须在起卦容许度内，并核对相关星体停驻与换座。',
      '严格采用古典七星（日月水金火木土）与传统尊贵体系，不混入现代三王星主宰。',
      '追问沿用原起卦时刻盘面，禁止为同一事项反复起卦。',
    ],
  };
  return { chart, archivedMoon };
}

export type HoraryData = ReturnType<typeof calculateHoraryData>;

function normalizeHorarySource(input: Input, now: string): HoraryCalculationSource {
  return {
    divinationTime: input.divinationTime ?? now,
    horary: {
      latitude: input.horary?.latitude ?? 39.9042,
      longitude: input.horary?.longitude ?? 116.4074,
      ...(input.horary?.timezone === undefined ? {} : { timezone: input.horary.timezone }),
      ...(input.horary?.timeZoneId === undefined ? {} : { timeZoneId: input.horary.timeZoneId }),
      quesitedHouse: input.horary?.quesitedHouse ?? 7,
      houseSystem: input.horary?.houseSystem ?? 'regiomontanus',
    },
  };
}

const HOUSE_SYSTEM_ZH: Record<HoraryHouseSystem, string> = {
  regiomontanus: '雷格蒙塔努斯',
  alcabitius: '阿尔卡比图斯',
  whole_sign: '整宫制',
};

const ANGULARITY_ZH: Record<string, string> = {
  angular: '角宫',
  succedent: '续宫',
  cadent: '果宫',
};

const PHASE_ZH: Record<string, string> = {
  applying: '入相',
  separating: '出相',
  exact: '精确',
};

type RenderableHoraryMoonItem = Omit<MoonAspectScanItem, 'julianDay'> & { julianDay?: number };
export type RenderableHoraryData = Omit<
  HoraryData,
  'planetaryHourWeekdayBasis' | 'houseSystemRequested' | 'moonEvents' | 'moonEventWindow' | 'moonFlow'
> & {
  moonFlow: {
    lastAspect: RenderableHoraryMoonItem | null;
    nextAspectBeforeSignExit: RenderableHoraryMoonItem | null;
  };
};

export function renderHoraryPrompt(data: RenderableHoraryData, question: string, options?: Input['prompt']) {
  const fmtMoonItem = (m: RenderableHoraryMoonItem | null) =>
    !m
      ? '无'
      : typeof m.julianDay === 'number' && Number.isFinite(m.julianDay)
        ? `${ASPECT_NAME_ZH[m.aspect] ?? m.aspect} ${PLANET_ZH[m.other]}（起盘距正相 ${m.orbDeg}°，成相 UTC ${jdToUtcIso(m.julianDay)}）`
        : `${ASPECT_NAME_ZH[m.aspect] ?? m.aspect} ${PLANET_ZH[m.other]}（容许度 ${m.orbDeg}°）`;
  const perfectionLabels = { perfects: '成相', prohibited: '阻碍', frustrated: '另行成相', refranation: '退行失约', sign_exit_before_perfection: '成相前出座' };
  const fmtAsp = (a: HoraryAspectRecord | null, label: string) =>
    a
      ? `- ${label}：${PLANET_ZH[a.from]} ${ASPECT_NAME_ZH[a.aspect] ?? a.aspect} ${PLANET_ZH[a.to]} ｜ 状态=${PHASE_ZH[a.phase] ?? a.phase} ｜ 容许度=${a.orb}°${a.perfection ? ` ｜ ${perfectionLabels[a.perfection.status]} UTC ${jdToUtcIso(a.perfection.julianDay)}${'blocker' in a.perfection ? `（${PLANET_ZH[a.perfection.blocker]}）` : ''}` : ''}`
      : `- ${label}：无容许度内托勒密相位`;

  const planetLines = CLASSICAL_PLANETS.map((p) => {
    const st = data.planets[p];
    const flags: string[] = [];
    if (st.retrograde) flags.push('逆行℞');
    if (st.solarCondition) flags.push(st.solarCondition === 'cazimi' ? '日心' : st.solarCondition === 'combust' ? '焦伤' : '日光掩蔽');
    if (st.viaCombusta) flags.push('燃烧之路');
    flags.push(st.inSect ? '得时' : '失时');
    if (st.dignityBreakdown.peregrine) flags.push('游走');
    return `- ${st.nameZh}：${st.formattedDeg} ｜ ${st.house && st.angularity ? `第${st.house}宫(${ANGULARITY_ZH[st.angularity] ?? st.angularity})` : '宫位退化'} ｜ 尊贵分=${st.dignityBreakdown.total} (庙${st.dignityBreakdown.rulership}/旺${st.dignityBreakdown.exaltation}/三${st.dignityBreakdown.triplicity}/界${st.dignityBreakdown.term}/面${st.dignityBreakdown.face}/陷${st.dignityBreakdown.detriment + st.dignityBreakdown.fall}) ｜ ${flags.join('，')}`;
  }).join('\n');

  const schoolSection = formatSchoolGuidance(options?.schools, HORARY_SCHOOL_LABELS, {
    heading: '解读流派',
    basisLabel: '传统依据',
  });
  const digestLines = buildMethodSituationDigest('horary', data, question);

  const mirrorLines = data.significatorAntiscia ? [
    ...data.significatorAntiscia.antiscia.map((hit) => `- 映点：${PLANET_ZH[hit.source]} → ${PLANET_ZH[hit.target]}，偏差 ${hit.deviation.toFixed(4)}°。`),
    ...data.significatorAntiscia.contraAntiscia.map((hit) => `- 反映点：${PLANET_ZH[hit.source]} → ${PLANET_ZH[hit.target]}，偏差 ${hit.deviation.toFixed(4)}°。`),
  ] : [];

  const text = [
    `【古典卜卦占星（William Lilly 体系）】\n起卦 UTC ${data.utcIso}；坐标 (${data.location.lat}, ${data.location.lon})；${data.houseSystem ? `${HOUSE_SYSTEM_ZH[data.houseSystem] ?? data.houseSystem}宫位制` : polarAxisDegeneracy}；${data.sect === 'day' ? '日生盘' : '夜生盘'}。\n- 上升点：${data.asc?.formattedDeg ?? '退化'}（1宫主：${data.querentLord ? PLANET_ZH[data.querentLord] : '无'}）｜ 中天：${data.mc?.formattedDeg ?? '退化'}\n- 事体宫位：${data.quesitedHouseLabelZh}（事体主：${data.quesitedLord ? PLANET_ZH[data.quesitedLord] : '无'}${data.sameSignificatorFallbackToMoon ? '；同主星由月亮代领问卜者' : ''}）\n- 合根性：${data.radicality.reasonZh}`,
    data.houseSystemFallbackReason ?? '',
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【审盘警示与月亮动向】\n${data.strictures.length ? data.strictures.map((s) => `- [${s.severity === 'warning' ? '高警' : '提示'}] ${s.messageZh}`).join('\n') : '- 盘面清澈有效。'}\n- 月亮：${data.planets.moon.formattedDeg}${data.planets.moon.house ? `（第${data.planets.moon.house}宫）` : ''}｜ 空亡：${data.voidOfCourse.isVoid ? '是' : '否'}\n- 月亮上一出离相位：${fmtMoonItem(data.moonFlow.lastAspect)}\n- 月亮下一入相位：${fmtMoonItem(data.moonFlow.nextAspectBeforeSignExit)}`,
    `【征象星成事与互容接纳】\n${fmtAsp(data.significatorAspects.querentToQuesited, '1宫主 ↔ 事体主')}\n${fmtAsp(data.significatorAspects.moonToQuesited, '月亮 ↔ 事体主')}\n${fmtAsp(data.significatorAspects.moonToQuerent, '月亮 ↔ 1宫主')}${data.lightTransfers.length ? `\n- 光线传递/收集：${data.lightTransfers.map((l) => l.descriptionZh).join('；')}` : ''}${data.mutualReceptions.length ? `\n- 互容：${data.mutualReceptions.map((m) => m.descriptionZh).join('；')}` : ''}${data.receptions.length ? `\n- 单向接纳：${data.receptions.map((r) => r.descriptionZh).join('；')}` : ''}`,
    mirrorLines.length ? `【Lilly 映点与反映点】\n${mirrorLines.join('\n')}` : '',
    `【古典七星明细】\n${planetLines}`,
    schoolSection,
    formatHoraryClassics(options?.includeClassics),
    `【任务】\n严格依古典卜卦准则依次评估审盘警示、征象星尊贵强弱、入相/光线传递与互容接纳是否成事，给出明确结论与建议。`,
    `【限制】\n${data.limitations.join('\n')}`,
    `【问题】\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { text };
}

export async function horary(input: Input, now = new Date().toISOString()) {
  const source = normalizeHorarySource(input, now);
  const data = calculateHoraryData(source);
  return {
    data,
    summary: {
      title: `卜卦占星 · ${data.quesitedHouseLabelZh.split('（')[0]}`,
      lines: [
        `1宫主 ${data.querentLord ? PLANET_ZH[data.querentLord] : '无'} vs 事体主 ${data.quesitedLord ? PLANET_ZH[data.quesitedLord] : '无'} · ${data.voidOfCourse.isVoid ? '月亮空亡' : '月亮有传相'}`,
        data.strictures.length ? `审盘提示 ${data.strictures.length} 项 · ${data.asc?.formattedDeg ?? '退化'}` : `盘面有效 · ${data.asc?.formattedDeg ?? '退化'}`,
      ],
    },
    prompt: renderHoraryPrompt(data, input.question, input.prompt),
  };
}

export async function promptForSavedHorary(
  data: unknown,
  input: Input,
  now = new Date().toISOString(),
) {
  const saved = (data && typeof data === 'object' ? data : undefined) as Partial<HoraryData> | undefined;
  const source = normalizeHorarySource(input, now);
  if (!sameJsonValue(saved?.input, source)) throw new Error('卜卦盘面与保存的起卦时刻资料不一致。');
  const expected = calculateHoraryData(source);
  if (sameJsonValue(data, expected, 1e-9)) return renderHoraryPrompt(expected, input.question, input.prompt);
  if (saved?.significatorAntiscia !== undefined && saved.planetaryHourWeekdayBasis !== undefined
    && sameJsonValue(saved.planetaryHour, expected.planetaryHour, 1e-9)) {
    throw new Error('卜卦盘面与保存的起卦时刻资料不一致。');
  }
  const verified = await (await import('./horary-compat')).verifyHistoricalHorary(data, source, expected, saved);
  if (!verified) throw new Error('卜卦盘面与保存的起卦时刻资料不一致。');
  return renderHoraryPrompt(verified, input.question, input.prompt);
}
