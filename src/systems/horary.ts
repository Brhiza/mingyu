import {
  DOMICILE,
  EXALTATION,
  type Engine,
  DEG,
  angles,
  housesRegiomontanus,
  housesAlcabitius,
  housesWholeSign,
  separation,
  CAZIMI_DEG,
  COMBUST_DEG,
  UNDER_BEAMS_DEG,
  angularity,
  aspectPhase,
  dignities,
  dignityScore,
  inSect,
  isDayChart,
  julianDay,
  ASPECTS,
  SIGNS,
  mod,
} from 'caelus';
import { embeddedEphemeris } from './astrology/ephemeris';
import { solarPlanetaryHour } from './astrology/planetary-hour';
import type { z } from 'zod';
import { sameJsonValue } from '../json-value';
import { formatSchoolGuidance } from '../prompt-selection';
import type { horaryInput } from '../schema';
import { formatClassicExcerpts, type ClassicExcerpt } from './classics';
import { buildMethodSituationDigest } from './situation-digest';

export const CLASSICAL_PLANETS = [
  'sun',
  'moon',
  'mercury',
  'venus',
  'mars',
  'jupiter',
  'saturn',
] as const;

export type ClassicalPlanet = (typeof CLASSICAL_PLANETS)[number];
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
    | 'not_radical';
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
  house: number;
  angularity: 'angular' | 'succedent' | 'cadent';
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
}

export interface MoonAspectScanItem {
  other: ClassicalPlanet;
  aspect: string;
  aspectDeg: number;
  orbDeg: number;
  phase: 'applying' | 'separating';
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
}

const PLANET_ZH: Record<ClassicalPlanet, string> = {
  sun: '太阳',
  moon: '月亮',
  mercury: '水星',
  venus: '金星',
  mars: '火星',
  jupiter: '木星',
  saturn: '土星',
};

const SIGNS_ORDER = [
  'aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo',
  'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces',
] as const;

const SIGN_ZH: Record<string, string> = {
  aries: '白羊座',
  taurus: '金牛座',
  gemini: '双子座',
  cancer: '巨蟹座',
  leo: '狮子座',
  virgo: '处女座',
  libra: '天秤座',
  scorpio: '天蝎座',
  sagittarius: '射手座',
  capricorn: '摩羯座',
  aquarius: '水瓶座',
  pisces: '双鱼座',
};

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

const TRADITIONAL_RULER_BY_SIGN_INDEX: readonly ClassicalPlanet[] = [
  'mars', 'venus', 'mercury', 'moon', 'sun', 'mercury',
  'venus', 'mars', 'jupiter', 'saturn', 'saturn', 'jupiter',
];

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

const PTOLEMAIC_ASPECTS = [
  { name: 'conjunction', deg: 0 },
  { name: 'sextile', deg: 60 },
  { name: 'square', deg: 90 },
  { name: 'trine', deg: 120 },
  { name: 'opposition', deg: 180 },
] as const;

const ASPECT_NAME_ZH: Record<string, string> = {
  conjunction: '合相 (0°)',
  sextile: '六合 (60°)',
  square: '四分 (90°)',
  trine: '三分 (120°)',
  opposition: '对冲 (180°)',
};



function normDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function signFromLon(lon: number) {
  const n = normDeg(lon);
  const idx = Math.floor(n / 30) % 12;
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
  const idx = ((signIndex % 12) + 12) % 12;
  for (const p of CLASSICAL_PLANETS) {
    const signs = DOMICILE[p];
    if (Array.isArray(signs) && signs.includes(idx)) return p;
  }
  return TRADITIONAL_RULER_BY_SIGN_INDEX[idx]!;
}

function isPlanetExaltedInSignIndex(planet: ClassicalPlanet, signIndex: number): boolean {
  return EXALTATION[planet] === ((signIndex % 12) + 12) % 12;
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

function scanVoidOfCourse(engine: Engine, jdUt: number, planets: Record<ClassicalPlanet, PlanetHoraryStatus>, raw: PlanetPositions) {
  const samples = new Map(CLASSICAL_PLANETS.map((body) => [body, new Map([[jdUt, raw[body].lon]])]));
  const longitudeAt = (body: ClassicalPlanet, time: number) => {
    let byTime = samples.get(body);
    if (!byTime) samples.set(body, byTime = new Map());
    let lon = byTime.get(time);
    if (lon === undefined) { lon = engine.longitude(body, time); byTime.set(time, lon); }
    return lon;
  };
  const wrap = (angle: number) => mod(angle + 180, 360) - 180;
  const crosses = (a: number, b: number) => a * b < 0 && Math.abs(b - a) < 180;
  const root = (left: number, right: number, evaluate: (time: number) => number) => {
    let value = evaluate(left);
    for (let i = 0; i < 45; i++) {
      const middle = (left + right) / 2;
      if (middle === left || middle === right) break;
      const next = evaluate(middle);
      if (value * next <= 0) right = middle;
      else { left = middle; value = next; }
    }
    return (left + right) / 2;
  };
  const sign = mod(Math.floor(longitudeAt('moon', jdUt) / 30), 12), boundary = mod((sign + 1) * 30, 360);
  const edge = (time: number) => wrap(longitudeAt('moon', time) - boundary);
  const step = 0.125, frames = [jdUt];
  let signExit = jdUt + 14, last = edge(jdUt);
  for (let time = jdUt + step; time <= signExit; time += step) {
    const value = edge(time);
    if (crosses(last, value)) { signExit = root(time - step, time, edge); break; }
    frames.push(time);
    last = value;
  }
  if (frames.at(-1)! < signExit) frames.push(signExit);

  let nextAspect: number | null = null;
  const finalIntervalAspects: Array<MoonAspectScanItem & { julianDay: number }> = [];
  for (let i = 1; i < frames.length; i++) {
    const left = frames[i - 1], right = frames[i], finalInterval = right - left < step;
    if (nextAspect !== null && !finalInterval) continue;
    for (const body of CLASSICAL_PLANETS) {
      if (body === 'moon') continue;
      const separation = (time: number) => longitudeAt('moon', time) - longitudeAt(body, time);
      const before = separation(left), after = separation(right);
      for (const [aspect, angle] of Object.entries(ASPECTS)) {
        for (const target of angle === 0 || angle === 180 ? [angle] : [angle, -angle]) {
          if (!crosses(wrap(before - target), wrap(after - target))) continue;
          const hit = root(left, right, (time) => wrap(separation(time) - target));
          if (hit <= jdUt || hit >= signExit) continue;
          if (nextAspect === null || hit < nextAspect) nextAspect = hit;
          if (finalInterval) finalIntervalAspects.push({
            other: body, aspect, aspectDeg: angle, phase: 'applying', julianDay: hit,
            orbDeg: Number(Math.abs(wrap(planets.moon.lon - planets[body].lon - target)).toFixed(3)),
          });
        }
      }
    }
  }
  finalIntervalAspects.sort((a, b) => a.julianDay - b.julianDay);
  return { isVoid: nextAspect === null, sign: SIGNS[sign], signExit, nextAspect, finalIntervalAspects };
}

function scanMoonSignFlow(
  planets: Record<ClassicalPlanet, PlanetHoraryStatus>,
): { lastAspect: MoonAspectScanItem | null; nextAspectBeforeSignExit: MoonAspectScanItem | null } {
  const moon = planets.moon;
  const signStart = Math.floor(normDeg(moon.lon) / 30) * 30;
  const moonSignDeg = normDeg(moon.lon) - signStart;
  const moonSpeed = moon.speed || 13.176;

  let bestPast: (MoonAspectScanItem & { dist: number }) | null = null;
  let bestNext: (MoonAspectScanItem & { dist: number }) | null = null;

  for (const p of CLASSICAL_PLANETS) {
    if (p === 'moon') continue;
    const other = planets[p];
    const relSpeed = moonSpeed - other.speed;

    for (const asp of PTOLEMAIC_ASPECTS) {
      const candidateOffsets = asp.deg === 0 || asp.deg === 180 ? [asp.deg] : [asp.deg, 360 - asp.deg];
      for (const offset of candidateOffsets) {
        const baseTargetLon = normDeg(other.lon + offset);
        const approxDegInSign = normDeg(baseTargetLon - signStart);
        if (approxDegInSign >= 30) continue;

        const approxDt = (approxDegInSign - moonSignDeg) / (relSpeed || 13);
        const refinedTargetLon = normDeg(other.lon + other.speed * approxDt + offset);
        const degInSign = refinedTargetLon - signStart;
        if (degInSign < 0 || degInSign >= 30) continue;

        const diff = degInSign - moonSignDeg;
        const absOrb = Math.abs(diff);
        if (diff < -1e-4) {
          if (!bestPast || absOrb < bestPast.dist) {
            bestPast = { other: p, aspect: asp.name, aspectDeg: asp.deg, orbDeg: Number(absOrb.toFixed(3)), phase: 'separating', dist: absOrb };
          }
        } else if (!bestNext || absOrb < bestNext.dist) {
          bestNext = { other: p, aspect: asp.name, aspectDeg: asp.deg, orbDeg: Number(absOrb.toFixed(3)), phase: 'applying', dist: absOrb };
        }
      }
    }
  }

  return {
    lastAspect: bestPast
      ? { other: bestPast.other, aspect: bestPast.aspect, aspectDeg: bestPast.aspectDeg, orbDeg: bestPast.orbDeg, phase: 'separating' }
      : null,
    nextAspectBeforeSignExit: bestNext
      ? { other: bestNext.other, aspect: bestNext.aspect, aspectDeg: bestNext.aspectDeg, orbDeg: bestNext.orbDeg, phase: 'applying' }
      : null,
  };
}

// Caelus chartAt assigns left-closed arcs without snapping.
function horaryHouse(longitude: number, cusps: number[]) {
  for (let i = 0; i < 12; i++) {
    if (mod(longitude - cusps[i], 360) < mod(cusps[(i + 1) % 12] - cusps[i], 360)) return i + 1;
  }
  return 12;
}

const aspectAngles = Object.entries(ASPECTS);
type PlanetPositions = Record<ClassicalPlanet, { lon: number; speed: number }>;
function queryPairAspect(
  a: ClassicalPlanet,
  b: ClassicalPlanet,
  raw: PlanetPositions,
  planets: Record<ClassicalPlanet, PlanetHoraryStatus>,
  orbs: Record<string, number>,
): HoraryAspectRecord | null {
  if (a === b) return null;
  const distance = separation(raw[a].lon, raw[b].lon);
  let aspName = '', orb = Infinity;
  for (const [name, angle] of aspectAngles) {
    const difference = distance - angle;
    if (Math.abs(difference) <= (orbs[name] ?? 0) && Math.abs(difference) < Math.abs(orb)) {
      aspName = name;
      orb = difference;
    }
  }
  const aspDef = PTOLEMAIC_ASPECTS.find((x) => x.name === aspName);
  if (!aspDef) return null;
  const phase = aspectPhase(planets[a].lon, planets[a].speed, planets[b].lon, planets[b].speed, aspDef.deg);
  return {
    from: a,
    to: b,
    aspect: aspName,
    aspectDeg: aspDef.deg,
    orb: Number(orb.toFixed(3)),
    separation: Number(distance.toFixed(3)),
    phase,
  };
}

function detectLightTransfers(
  raw: PlanetPositions,
  querent: ClassicalPlanet,
  quesited: ClassicalPlanet,
  planets: Record<ClassicalPlanet, PlanetHoraryStatus>,
  orbs: Record<string, number>,
): LightTransferRecord[] {
  if (querent === quesited) return [];
  const results: LightTransferRecord[] = [];
  const speedA = Math.abs(planets[querent].speed);
  const speedB = Math.abs(planets[quesited].speed);

  for (const c of CLASSICAL_PLANETS) {
    if (c === querent || c === quesited) continue;
    const speedC = Math.abs(planets[c].speed);
    const aspCA = queryPairAspect(c, querent, raw, planets, orbs);
    const aspCB = queryPairAspect(c, quesited, raw, planets, orbs);
    if (!aspCA || !aspCB) continue;

    if (speedC > speedA && speedC > speedB) {
      if (aspCA.phase === 'separating' && aspCB.phase === 'applying') {
        results.push({
          kind: 'translation',
          carrier: c,
          planetA: querent,
          planetB: quesited,
          aspectA: aspCA.aspect,
          aspectB: aspCB.aspect,
          descriptionZh: `光线传递：${PLANET_ZH[c]} 刚出离 ${PLANET_ZH[querent]}（${ASPECT_NAME_ZH[aspCA.aspect] ?? aspCA.aspect}），正入相 ${PLANET_ZH[quesited]}（${ASPECT_NAME_ZH[aspCB.aspect] ?? aspCB.aspect}）`,
        });
      } else if (aspCB.phase === 'separating' && aspCA.phase === 'applying') {
        results.push({
          kind: 'translation',
          carrier: c,
          planetA: quesited,
          planetB: querent,
          aspectA: aspCB.aspect,
          aspectB: aspCA.aspect,
          descriptionZh: `光线传递：${PLANET_ZH[c]} 刚出离 ${PLANET_ZH[quesited]}（${ASPECT_NAME_ZH[aspCB.aspect] ?? aspCB.aspect}），正入相 ${PLANET_ZH[querent]}（${ASPECT_NAME_ZH[aspCA.aspect] ?? aspCA.aspect}）`,
        });
      }
    }

    if (speedC < speedA && speedC < speedB && aspCA.phase === 'applying' && aspCB.phase === 'applying') {
      results.push({
        kind: 'collection',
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

function evaluateReceptionBetween(
  from: ClassicalPlanet,
  to: ClassicalPlanet,
  planets: Record<ClassicalPlanet, PlanetHoraryStatus>,
  sect: 'day' | 'night',
): ReceptionDetail | null {
  if (from === to) return null;
  const score = dignityScore(to, planets[from].lon, sect);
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
  horary: {
    latitude: number;
    longitude: number;
    quesitedHouse: number;
    houseSystem: HoraryHouseSystem;
  };
}

export function calculateHoraryData(input: HoraryCalculationSource) {
  const lat = input.horary.latitude;
  const lon = input.horary.longitude;
  const quesitedHouse = input.horary.quesitedHouse;
  const houseSystem = input.horary.houseSystem;

  const d = new Date(Date.parse(input.divinationTime));
  if (Number.isNaN(d.getTime())) throw new Error('无效的卜卦时间。');
  const jdUt = julianDay(
    d.getUTCFullYear(),
    d.getUTCMonth() + 1,
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds(),
  );

  const engine = embeddedEphemeris;
  const [asc, mc, armc, eps] = angles(engine.data, jdUt, lat, lon);
  const degrees = (rad: number) => mod(rad / DEG, 360);
  const ascLon = degrees(asc), mcLon = degrees(mc);
  const cusps = (houseSystem === 'regiomontanus' ? housesRegiomontanus(armc, lat * DEG, eps)
    : houseSystem === 'alcabitius' ? housesAlcabitius(armc, lat * DEG, eps) : housesWholeSign(asc)).map(degrees);
  const raw = Object.fromEntries(CLASSICAL_PLANETS.map((p) => [p, engine.position(p, jdUt)])) as Record<ClassicalPlanet, ReturnType<Engine['position']>>;
  const dayFlag = isDayChart(engine, jdUt, lat, lon);
  const sect: 'day' | 'night' = dayFlag ? 'day' : 'night';

  const ascSignInfo = signFromLon(ascLon);
  const ascSignZh = SIGN_ZH[ascSignInfo.sign] ?? ascSignInfo.sign;
  const ascLord = getClassicalSignRulerByIndex(ascSignInfo.signIndex);

  const mcSignInfo = signFromLon(mcLon);
  const mcSignZh = SIGN_ZH[mcSignInfo.sign] ?? mcSignInfo.sign;

  const quesitedSignInfo = signFromLon(cusps[quesitedHouse - 1]!);
  const quesitedLord = getClassicalSignRulerByIndex(quesitedSignInfo.signIndex);

  const planets = {} as Record<ClassicalPlanet, PlanetHoraryStatus>;
  for (const p of CLASSICAL_PLANETS) {
    const body = raw[p];
    const house = horaryHouse(body.lon, cusps);
    const sInfo = signFromLon(body.lon);
    const sZh = SIGN_ZH[sInfo.sign] ?? sInfo.sign;
    const dScore = dignityScore(p, body.lon, sect);
    const basicDignities = dignities(p, sInfo.signIndex);
    const sunDistance = separation(body.lon, raw.sun.lon);
    const solarCond = sunDistance <= CAZIMI_DEG ? 'cazimi' : sunDistance <= COMBUST_DEG ? 'combust'
      : sunDistance <= UNDER_BEAMS_DEG ? 'under_beams' : null;
    const sectMatched = Boolean(inSect(p, dayFlag));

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
      angularity: angularity(house),
      speed: Number(body.speed.toFixed(5)),
      retrograde: body.retrograde,
      solarCondition: p === 'sun' ? null : solarCond,
      inSect: sectMatched,
      viaCombusta: isViaCombusta(body.lon),
      dignities: Array.isArray(basicDignities) ? basicDignities.map(String) : [],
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

  const pHour = solarPlanetaryHour(engine, jdUt, lat, lon);
  const radicality = evaluateRadicality(
    pHour?.ruler ?? null,
    pHour?.dayRuler ?? null,
    pHour?.kind ?? null,
    ascLord,
    ascSignInfo.sign,
  );

  const voc = scanVoidOfCourse(engine, jdUt, planets, raw);
  const moonFlow = scanMoonSignFlow(planets);
  if (voc.isVoid) moonFlow.nextAspectBeforeSignExit = null;
  else if (voc.finalIntervalAspects[0]?.julianDay === voc.nextAspect) {
    const { julianDay: _julianDay, ...aspect } = voc.finalIntervalAspects[0];
    moonFlow.nextAspectBeforeSignExit = aspect;
  }

  const strictures: StrictureItem[] = [];
  if (ascSignInfo.signDeg < 3) {
    strictures.push({ code: 'asc_early', severity: 'warning', messageZh: `上升点仅 ${ascSignInfo.signDeg.toFixed(2)}°（< 3°）：问事时机过早、变数未熟` });
  }
  if (ascSignInfo.signDeg > 27) {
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
  if (isViaCombusta(ascLon)) {
    strictures.push({ code: 'via_combusta_asc', severity: 'caution', messageZh: `上升点落燃烧之路（${formatSignDeg(ascSignZh, ascSignInfo.signDeg)}）` });
  }
  if (voc.isVoid) {
    strictures.push({ code: 'moon_voc', severity: 'warning', messageZh: `月亮空亡（Void of Course，离开${planets.moon.signZh}前无正相位入相）：事态多维持现状` });
  }
  if (!radicality.isRadical && pHour) {
    strictures.push({ code: 'not_radical', severity: 'caution', messageZh: radicality.reasonZh });
  }

  const orbs = { ...DEFAULT_HORARY_ORBS };
  const significatorAspects = {
    querentToQuesited: queryPairAspect(ascLord, quesitedLord, raw, planets, orbs),
    moonToQuesited: queryPairAspect('moon', quesitedLord, raw, planets, orbs),
    moonToQuerent: queryPairAspect('moon', ascLord, raw, planets, orbs),
  };

  const lightTransfers = [
    ...detectLightTransfers(raw, ascLord, quesitedLord, planets, orbs),
    ...(ascLord !== 'moon' && quesitedLord !== 'moon'
      ? detectLightTransfers(raw, 'moon', quesitedLord, planets, orbs)
      : []),
  ];

  const receptions: ReceptionDetail[] = [];
  const mutualReceptions: MutualReceptionResult[] = [];
  const keyPlanets = Array.from(new Set<ClassicalPlanet>([ascLord, 'moon', quesitedLord]));

  for (let i = 0; i < keyPlanets.length; i++) {
    for (let j = i + 1; j < keyPlanets.length; j++) {
      const a = keyPlanets[i]!;
      const b = keyPlanets[j]!;
      const rAB = evaluateReceptionBetween(a, b, planets, sect);
      const rBA = evaluateReceptionBetween(b, a, planets, sect);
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
        const rAB = evaluateReceptionBetween(a, b, planets, sect);
        const rBA = evaluateReceptionBetween(b, a, planets, sect);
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

  return {
    input,
    utcIso: d.toISOString(),
    jdUt,
    location: { lat, lon },
    houseSystem,
    sect,
    asc: {
      lon: Number(ascLon.toFixed(4)),
      sign: ascSignInfo.sign,
      signZh: ascSignZh,
      signDeg: Number(ascSignInfo.signDeg.toFixed(4)),
      formattedDeg: formatSignDeg(ascSignZh, ascSignInfo.signDeg),
      viaCombusta: isViaCombusta(ascLon),
      lord: ascLord,
    },
    mc: {
      lon: Number(mcLon.toFixed(4)),
      sign: mcSignInfo.sign,
      signZh: mcSignZh,
      signDeg: Number(mcSignInfo.signDeg.toFixed(4)),
      formattedDeg: formatSignDeg(mcSignZh, mcSignInfo.signDeg),
    },
    cusps: cusps.map((c) => Number(c.toFixed(4))),
    quesitedHouse,
    quesitedHouseLabelZh: HOUSE_TOPIC_ZH[quesitedHouse] ?? `第${quesitedHouse}宫`,
    querentLord: ascLord,
    quesitedLord,
    sameSignificatorFallbackToMoon: ascLord === quesitedLord,
    planetaryHour: pHour
      ? { ruler: String(pHour.ruler), kind: String(pHour.kind), hour: Number(pHour.hour), dayRuler: String(pHour.dayRuler), start: pHour.start, end: pHour.end }
      : null,
    radicality,
    strictures,
    isChartFitForJudgment: !strictures.some((s) => s.severity === 'warning'),
    voidOfCourse: { isVoid: Boolean(voc.isVoid), sign: String(voc.sign), signExit: voc.signExit, nextAspect: voc.nextAspect,
      ...(voc.finalIntervalAspects.length ? { finalIntervalAspects: voc.finalIntervalAspects } : {}) },
    moonFlow,
    planets,
    significatorAspects,
    lightTransfers,
    receptions,
    mutualReceptions,
    limitations: [
      '严格采用古典七星（日月水金火木土）与传统尊贵体系，不混入现代三王星主宰。',
      '追问沿用原起卦时刻盘面，禁止为同一事项反复起卦。',
    ],
  };
}

export type HoraryData = ReturnType<typeof calculateHoraryData>;

function normalizeHorarySource(input: Input, now: string): HoraryCalculationSource {
  return {
    divinationTime: input.divinationTime ?? now,
    horary: {
      latitude: input.horary?.latitude ?? 39.9042,
      longitude: input.horary?.longitude ?? 116.4074,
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

function renderHoraryPrompt(data: HoraryData, question: string, options?: Input['prompt']) {
  const fmtMoonItem = (m: MoonAspectScanItem | null) =>
    m ? `${ASPECT_NAME_ZH[m.aspect] ?? m.aspect} ${PLANET_ZH[m.other]}（容许度 ${m.orbDeg}°）` : '无';
  const fmtAsp = (a: HoraryAspectRecord | null, label: string) =>
    a
      ? `- ${label}：${PLANET_ZH[a.from]} ${ASPECT_NAME_ZH[a.aspect] ?? a.aspect} ${PLANET_ZH[a.to]} ｜ 状态=${PHASE_ZH[a.phase] ?? a.phase} ｜ 容许度=${a.orb}°`
      : `- ${label}：无容许度内托勒密相位`;

  const planetLines = CLASSICAL_PLANETS.map((p) => {
    const st = data.planets[p];
    const flags: string[] = [];
    if (st.retrograde) flags.push('逆行℞');
    if (st.solarCondition) flags.push(st.solarCondition === 'cazimi' ? '日心' : st.solarCondition === 'combust' ? '焦伤' : '日光掩蔽');
    if (st.viaCombusta) flags.push('燃烧之路');
    flags.push(st.inSect ? '得时' : '失时');
    if (st.dignityBreakdown.peregrine) flags.push('游走');
    return `- ${st.nameZh}：${st.formattedDeg} ｜ 第${st.house}宫(${ANGULARITY_ZH[st.angularity] ?? st.angularity}) ｜ 尊贵分=${st.dignityBreakdown.total} (庙${st.dignityBreakdown.rulership}/旺${st.dignityBreakdown.exaltation}/三${st.dignityBreakdown.triplicity}/界${st.dignityBreakdown.term}/面${st.dignityBreakdown.face}/陷${st.dignityBreakdown.detriment + st.dignityBreakdown.fall}) ｜ ${flags.join('，')}`;
  }).join('\n');

  const schoolSection = formatSchoolGuidance(options?.schools, HORARY_SCHOOL_LABELS, {
    heading: '解读流派',
    basisLabel: '传统依据',
  });
  const digestLines = buildMethodSituationDigest('horary', data, question);

  const text = [
    `【古典卜卦占星（William Lilly 体系）】\n起卦 UTC ${data.utcIso}；坐标 (${data.location.lat}, ${data.location.lon})；${HOUSE_SYSTEM_ZH[data.houseSystem] ?? data.houseSystem}宫位制；${data.sect === 'day' ? '日生盘' : '夜生盘'}。\n- 上升点：${data.asc.formattedDeg}（1宫主：${PLANET_ZH[data.querentLord]}）｜ 中天：${data.mc.formattedDeg}\n- 事体宫位：${data.quesitedHouseLabelZh}（事体主：${PLANET_ZH[data.quesitedLord]}${data.sameSignificatorFallbackToMoon ? '；同主星由月亮代领问卜者' : ''}）\n- 合根性：${data.radicality.reasonZh}`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【审盘警示与月亮动向】\n${data.strictures.length ? data.strictures.map((s) => `- [${s.severity === 'warning' ? '高警' : '提示'}] ${s.messageZh}`).join('\n') : '- 盘面清澈有效。'}\n- 月亮：${data.planets.moon.formattedDeg}（第${data.planets.moon.house}宫）｜ 空亡：${data.voidOfCourse.isVoid ? '是' : '否'}\n- 月亮上一出离相位：${fmtMoonItem(data.moonFlow.lastAspect)}\n- 月亮下一入相位：${fmtMoonItem(data.moonFlow.nextAspectBeforeSignExit)}`,
    `【征象星成事与互容接纳】\n${fmtAsp(data.significatorAspects.querentToQuesited, '1宫主 ↔ 事体主')}\n${fmtAsp(data.significatorAspects.moonToQuesited, '月亮 ↔ 事体主')}\n${fmtAsp(data.significatorAspects.moonToQuerent, '月亮 ↔ 1宫主')}${data.lightTransfers.length ? `\n- 光线传递/收集：${data.lightTransfers.map((l) => l.descriptionZh).join('；')}` : ''}${data.mutualReceptions.length ? `\n- 互容：${data.mutualReceptions.map((m) => m.descriptionZh).join('；')}` : ''}${data.receptions.length ? `\n- 单向接纳：${data.receptions.map((r) => r.descriptionZh).join('；')}` : ''}`,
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
        `1宫主 ${PLANET_ZH[data.querentLord]} vs 事体主 ${PLANET_ZH[data.quesitedLord]} · ${data.voidOfCourse.isVoid ? '月亮空亡' : '月亮有传相'}`,
        data.strictures.length ? `审盘提示 ${data.strictures.length} 项 · ${data.asc.formattedDeg}` : `盘面有效 · ${data.asc.formattedDeg}`,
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
  const source = (saved?.input as HoraryCalculationSource | undefined) ?? normalizeHorarySource(input, now);
  const expected = calculateHoraryData(source);
  if (!sameJsonValue(data, expected, 1e-9)) throw new Error('卜卦盘面与保存的起卦时刻资料不一致。');
  return renderHoraryPrompt(expected, input.question, input.prompt);
}
