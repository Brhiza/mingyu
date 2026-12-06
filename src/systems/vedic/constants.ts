import constantsData from './data/constants.json';
import { freezeJsonValue } from '../../core/json-value';

export type AyanamsaSchool =
  | 'lahiri'
  | 'raman'
  | 'krishnamurti'
  | 'fagan_bradley'
  | 'yukteshwar';

export type NodeModel = 'true' | 'mean';

export type GrahaKey =
  | 'sun'
  | 'moon'
  | 'mars'
  | 'mercury'
  | 'jupiter'
  | 'venus'
  | 'saturn'
  | 'rahu'
  | 'ketu';

export interface RashiMeta {
  index: number;
  sanskrit: string;
  english: string;
  zhCN: string;
  lord: Exclude<GrahaKey, 'rahu' | 'ketu'>;
  element: '火' | '土' | '风' | '水';
  modality: '本位' | '固定' | '变动';
}

export interface NakshatraMeta {
  index: number;
  sanskrit: string;
  zhCN: string;
  suyaoZh: string;
  lord: GrahaKey;
}

export const RASHIS = freezeJsonValue<readonly RashiMeta[]>(constantsData.RASHIS as readonly RashiMeta[]);

export const KENDRAS: readonly number[] = [1, 4, 7, 10];

export const GRAHA_NAMES = freezeJsonValue<Record<GrahaKey, { zh: string; sanskrit: string }>>(constantsData.GRAHA_NAMES as Record<GrahaKey, { zh: string; sanskrit: string }>);

export interface GrahaDignityRule {
  ownSigns: readonly number[];
  moolatrikona?: { sign: number; minDeg: number; maxDeg: number };
  exaltation: { sign: number; peakDeg?: number; maxDeg?: number };
  debilitation: { sign: number; deepDeg?: number };
  specialAspects: readonly number[];
}

export const GRAHA_DIGNITY_RULES = freezeJsonValue<Record<GrahaKey, GrahaDignityRule>>(constantsData.grahaDignityRules as Record<GrahaKey, GrahaDignityRule>);

export const NAKSHATRAS_27 = freezeJsonValue<readonly NakshatraMeta[]>(constantsData.nakshatras27 as readonly NakshatraMeta[]);

export const VIMSHOTTARI_ORDER = freezeJsonValue<readonly GrahaKey[]>(constantsData.VIMSHOTTARI_ORDER as readonly GrahaKey[]);

export const VIMSHOTTARI_YEARS = freezeJsonValue<Record<GrahaKey, number>>(constantsData.VIMSHOTTARI_YEARS as Record<GrahaKey, number>);

export const YOGAKARAKA_BY_LAGNA = freezeJsonValue<Readonly<Record<number, readonly GrahaKey[]>>>(constantsData.YOGAKARAKA_BY_LAGNA as Readonly<Record<number, readonly GrahaKey[]>>);

export const VEDIC_SCHOOL_LABELS = freezeJsonValue<Record<'parashari' | 'kp' | 'jaimini' | 'timing', { label: string; task: string; basis: string }>>(constantsData.VEDIC_SCHOOL_LABELS as Record<'parashari' | 'kp' | 'jaimini' | 'timing', { label: string; task: string; basis: string }>);

export const VEDIC_AYANAMSA_LABELS = freezeJsonValue<Record<AyanamsaSchool, string>>(constantsData.VEDIC_AYANAMSA_LABELS as Record<AyanamsaSchool, string>);

// Moolatrikona uses a start-inclusive, end-exclusive interval within its sign.
export function isMoolatrikona(key: GrahaKey, sign: number, degree: number): boolean {
  const interval = GRAHA_DIGNITY_RULES[key].moolatrikona;
  return interval !== undefined && sign === interval.sign && degree >= interval.minDeg && degree < interval.maxDeg;
}
