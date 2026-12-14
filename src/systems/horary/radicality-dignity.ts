import copy from '../astrology/data/horary-interpretation.json';
import horaryDataTables from '../astrology/horary-tables.json';
import type { Engine } from 'caelus';
import { normalizeDegrees, zodiacSignIndex } from '../astronomy/circle-math';
import {
  TRADITIONAL_RULER_BY_SIGN,
  WESTERN_PLANET_NAMES_ZH as PLANET_ZH,
  WESTERN_SIGNS as SIGNS,
  WESTERN_SIGNS_ZH,
  type ClassicalPlanet,
} from '../astrology/constants';
import {
  CAZIMI_DEG,
  COMBUST_DEG,
  DIURNAL_SECT_PLANETS as DIURNAL_PLANETS,
  UNDER_BEAMS_DEG,
} from '../astrology/dignities';
import { CLASSICAL_DIGNITY_SCORING, classicalRulersAt, type TermsMode } from '../astrology/dignities';
import type { CivilTimeZoneInput } from '../shared/civil-time';
import { solarPlanetaryHour } from '../astrology/planetary-hour';
import { matchRules } from '../shared/declarative';

export type HoraryHouseSystem = 'regiomontanus' | 'alcabitius' | 'whole_sign';
export function horaryHouseLabel(system: HoraryHouseSystem) {
  return horaryDataTables.HOUSE_SYSTEM_ZH[system] + (system === 'whole_sign' ? '' : '宫位制');
}
export type ZodiacElement = 'fire' | 'earth' | 'air' | 'water';
export type PlanetPositions = Record<ClassicalPlanet, { lon: number; speed: number }>;
export const HORARY_OOB_LIMIT_DEG = 23.4393;

export const HORARY_SCHOOL_LABELS = horaryDataTables.HORARY_SCHOOL_LABELS;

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
  declinationDeg: number;
  outOfBounds?: boolean;
  besieged?: boolean;
  dignities: string[];
  dignityBreakdown: ReturnType<typeof horaryDignityScore>;
}

export type SignificatorPerfection =
  | { status: 'perfects'; julianDay: number }
  | { status: 'prohibited' | 'frustrated'; julianDay: number; blocker: ClassicalPlanet; intervened: ClassicalPlanet; aspect: string }
  | { status: 'refranation'; julianDay: number; blocker: ClassicalPlanet; stationJulianDay: number | null }
  | { status: 'sign_exit_before_perfection'; julianDay: number; blocker: ClassicalPlanet };

export interface HoraryAspectRecord {
  from: ClassicalPlanet;
  to: ClassicalPlanet;
  aspect: string;
  aspectDeg: number;
  orb: number;
  separation: number;
  phase: 'applying' | 'separating' | 'exact' | 'unknown';
  perfection?: SignificatorPerfection | null;
}

export interface MoonAspectScanItem {
  other: ClassicalPlanet;
  aspect: string;
  aspectDeg: number;
  orbDeg: number;
  phase: 'applying' | 'separating' | 'exact';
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

export const SIGNS_ORDER = SIGNS.map((sign) => sign.toLowerCase());
export const SIGN_ZH = Object.fromEntries(SIGNS_ORDER.map((sign, index) => [sign, `${WESTERN_SIGNS_ZH[index]}座`]));
const SIGN_ELEMENT: Record<string, ZodiacElement> = horaryDataTables.SIGN_ELEMENT as Record<string, ZodiacElement>;
const PLANET_TEMPERAMENT_ELEMENT: Record<ClassicalPlanet, ZodiacElement[]> = horaryDataTables.PLANET_TEMPERAMENT_ELEMENT as Record<ClassicalPlanet, ZodiacElement[]>;
const TRIPLICITY_RULERS: Record<ZodiacElement, readonly ClassicalPlanet[]> = horaryDataTables.TRIPLICITY_RULERS as Record<ZodiacElement, readonly ClassicalPlanet[]>;
export const HOUSE_TOPIC_ZH: Record<number, string> = horaryDataTables.HOUSE_TOPIC_ZH;
export const DEFAULT_HORARY_ORBS = horaryDataTables.DEFAULT_HORARY_ORBS;
export const PTOLEMAIC_ASPECTS = horaryDataTables.PTOLEMAIC_ASPECTS as readonly { name: 'conjunction' | 'sextile' | 'square' | 'trine' | 'opposition'; deg: 0 | 60 | 90 | 120 | 180 }[];
export const ASPECT_NAME_ZH: Record<string, string> = horaryDataTables.ASPECT_NAME_ZH;
export const aspectTargets = PTOLEMAIC_ASPECTS.flatMap(({ name, deg }) =>
  (deg === 0 || deg === 180 ? [deg] : [deg, -deg]).map((target) => ({ name, deg, target })));
export { CAZIMI_DEG, COMBUST_DEG, DIURNAL_PLANETS, UNDER_BEAMS_DEG };

export function signFromLon(lon: number) {
  const n = normalizeDegrees(lon);
  const idx = zodiacSignIndex(n);
  return { sign: SIGNS_ORDER[idx]!, signIndex: idx, signDeg: n - idx * 30 };
}

export function formatSignDeg(signZh: string, signDeg: number): string {
  const totalMin = Math.round(signDeg * 60);
  // 整度可能换界、换面或跨过燃烧之路端点，不能把临界两侧都报成整度。
  if (totalMin % 60 === 0 && !Number.isInteger(signDeg)) {
    for (let digits = 3; digits <= 8; digits++) {
      const text = signDeg.toFixed(digits);
      if (!Number.isInteger(Number(text))) return `${signZh} ${text}°`;
    }
    return `${signZh} ${signDeg}°`;
  }
  const d = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${signZh} ${d}°${String(m).padStart(2, '0')}'`;
}

export function isViaCombusta(lon: number): boolean {
  const n = normalizeDegrees(lon);
  return n >= 195 && n <= 225;
}

export function getClassicalSignRulerByIndex(signIndex: number): ClassicalPlanet {
  return TRADITIONAL_RULER_BY_SIGN[normalizeDegrees(signIndex, 12)];
}

const ELEMENT_ZH: Record<ZodiacElement, string> = horaryDataTables.ELEMENT_ZH as Record<ZodiacElement, string>;

export function evaluateRadicality(
  hourRulerRaw: string | null,
  dayRulerRaw: string | null,
  hourKind: string | null,
  ascLord: ClassicalPlanet,
  ascSign: string,
  sect: 'day' | 'night' = 'day',
) {
  const hourRuler = hourRulerRaw ? hourRulerRaw.toLowerCase() as ClassicalPlanet : null;
  const base = { hourRuler, dayRuler: dayRulerRaw, hourKind, ascLord };
  if (!hourRuler) return { ...base, isRadical: false, reasonZh: copy.noPlanetaryHour };
  const sharedTemp = PLANET_TEMPERAMENT_ELEMENT[hourRuler]?.find((el) => PLANET_TEMPERAMENT_ELEMENT[ascLord]?.includes(el));
  const ascElement = SIGN_ELEMENT[ascSign];
  const lillyTriplicityRuler = ascElement
    ? (ascElement === 'water' ? 'mars' : TRIPLICITY_RULERS[ascElement][sect === 'day' ? 0 : 1])
    : undefined;
  const reasons = matchRules(null, [
    { when: () => hourRuler === ascLord, produce: () => `完全合根：行星时主星（${PLANET_ZH[hourRuler]}）与上升主星为同一星体` },
    { when: () => Boolean(sharedTemp), produce: () => `同性合根：行星时主星（${PLANET_ZH[hourRuler]}）与上升主星（${PLANET_ZH[ascLord]}）同属${ELEMENT_ZH[sharedTemp!]}性情` },
    { when: () => Boolean(lillyTriplicityRuler && hourRuler === lillyTriplicityRuler),
      produce: () => `三分合根：行星时主星（${PLANET_ZH[hourRuler]}）为${sect === 'day' ? '日生' : '夜生'}上升星座（${SIGN_ZH[ascSign]}）三分主星` },
  ]);
  return { ...base, isRadical: reasons.length > 0, reasonZh: reasons[0] ??
    `未显古典合根：行星时主星（${PLANET_ZH[hourRuler] ?? hourRuler}）与上升主星（${PLANET_ZH[ascLord]}）非同星、非同性且非${sect === 'day' ? '日生' : '夜生'}上升三分主` };
}

type Rulers = ReturnType<typeof classicalRulersAt>;

/** 卜卦沿用 Lilly 水象三分主，日夜皆火星；西占本命仍独立按 Dorotheus 取主。 */
export function horaryRulersAt(longitude: number, dayChart: boolean, termsMode: TermsMode): Rulers {
  const rulers = classicalRulersAt(longitude, dayChart, termsMode);
  return zodiacSignIndex(longitude) % 4 === 3 ? { ...rulers, triplicity: 'mars' } : rulers;
}
export type RulersByPlanet = Record<ClassicalPlanet, Rulers>;

const receptionDignities = copy.receptionDignities as Record<ReceptionDetail['dignitiesHeld'][number], Exclude<keyof Rulers, 'detriment' | 'fall'>>;
const heldDignities = Object.keys(receptionDignities) as Array<keyof typeof receptionDignities>;
const dignityZhMap = horaryDataTables.dignityZhMap;
const { weights } = CLASSICAL_DIGNITY_SCORING;

export function horaryDignityScore(planet: ClassicalPlanet, rulers: Rulers) {
  const points = (kind: keyof Rulers) => rulers[kind] === planet ? weights[kind] : 0;
  const rulership = points('domicile'), exaltation = points('exaltation');
  const triplicity = points('triplicity'), term = points('term'), face = points('face');
  const detriment = points('detriment'), fall = points('fall');
  const positive = rulership + exaltation + triplicity + term + face;
  const peregrine = positive === 0;
  return {
    rulership, exaltation, triplicity, term, face, detriment, fall,
    total: positive + detriment + fall + (peregrine ? weights.peregrine : 0),
    peregrine,
  };
}

export function evaluateReceptionBetween(from: ClassicalPlanet, to: ClassicalPlanet, rulers: RulersByPlanet): ReceptionDetail | null {
  if (from === to) return null;
  const held = heldDignities.filter((kind) => rulers[from][receptionDignities[kind]] === to);
  if (!held.length) return null;
  const weight = held.reduce((total, kind) => total + weights[receptionDignities[kind]], 0);
  return {
    from,
    to,
    dignitiesHeld: held,
    totalWeight: weight,
    isMajorReception: held.includes('rulership') || held.includes('exaltation'),
    descriptionZh: `${PLANET_ZH[from]} 落于 ${PLANET_ZH[to]} 的 ${held.map((h) => dignityZhMap[h]).join(' + ')}（${PLANET_ZH[to]} 接纳 ${PLANET_ZH[from]}）`,
  };
}

const recentPlanetaryHours = new Map<string, NonNullable<ReturnType<typeof solarPlanetaryHour>>>();

export function planetaryHourAt(engine: Engine, jd: number, latitude: number, longitude: number, zone: CivilTimeZoneInput) {
  const key = JSON.stringify([latitude, longitude, zone.timeZoneId, zone.timezone]);
  const previous = recentPlanetaryHours.get(key);
  const tolerance = 1e-8;
  if (previous && jd > previous.start + tolerance && jd < previous.end - tolerance) return previous;
  const result = solarPlanetaryHour(engine, jd, latitude, longitude, zone);
  if (result) {
    if (!previous && recentPlanetaryHours.size >= 32) recentPlanetaryHours.delete(recentPlanetaryHours.keys().next().value!);
    recentPlanetaryHours.set(key, result);
  }
  return result;
}
