import { freezeJsonValue } from '../../json-value';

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

export const RASHIS = freezeJsonValue<readonly RashiMeta[]>([
  { index: 0, sanskrit: 'Mesha', english: 'Aries', zhCN: '白羊座', lord: 'mars', element: '火', modality: '本位' },
  { index: 1, sanskrit: 'Vrishabha', english: 'Taurus', zhCN: '金牛座', lord: 'venus', element: '土', modality: '固定' },
  { index: 2, sanskrit: 'Mithuna', english: 'Gemini', zhCN: '双子座', lord: 'mercury', element: '风', modality: '变动' },
  { index: 3, sanskrit: 'Karka', english: 'Cancer', zhCN: '巨蟹座', lord: 'moon', element: '水', modality: '本位' },
  { index: 4, sanskrit: 'Simha', english: 'Leo', zhCN: '狮子座', lord: 'sun', element: '火', modality: '固定' },
  { index: 5, sanskrit: 'Kanya', english: 'Virgo', zhCN: '处女座', lord: 'mercury', element: '土', modality: '变动' },
  { index: 6, sanskrit: 'Tula', english: 'Libra', zhCN: '天秤座', lord: 'venus', element: '风', modality: '本位' },
  { index: 7, sanskrit: 'Vrishchika', english: 'Scorpio', zhCN: '天蝎座', lord: 'mars', element: '水', modality: '固定' },
  { index: 8, sanskrit: 'Dhanu', english: 'Sagittarius', zhCN: '射手座', lord: 'jupiter', element: '火', modality: '变动' },
  { index: 9, sanskrit: 'Makara', english: 'Capricorn', zhCN: '摩羯座', lord: 'saturn', element: '土', modality: '本位' },
  { index: 10, sanskrit: 'Kumbha', english: 'Aquarius', zhCN: '水瓶座', lord: 'saturn', element: '风', modality: '固定' },
  { index: 11, sanskrit: 'Meena', english: 'Pisces', zhCN: '双鱼座', lord: 'jupiter', element: '水', modality: '变动' },
]);

export const GRAHA_NAMES = freezeJsonValue<Record<GrahaKey, { zh: string; sanskrit: string }>>({
  sun: { zh: '太阳', sanskrit: 'Surya' },
  moon: { zh: '月亮', sanskrit: 'Chandra' },
  mars: { zh: '火星', sanskrit: 'Mangala' },
  mercury: { zh: '水星', sanskrit: 'Budha' },
  jupiter: { zh: '木星', sanskrit: 'Guru' },
  venus: { zh: '金星', sanskrit: 'Shukra' },
  saturn: { zh: '土星', sanskrit: 'Shani' },
  rahu: { zh: '罗睺', sanskrit: 'Rahu' },
  ketu: { zh: '计都', sanskrit: 'Ketu' },
});

export interface GrahaDignityRule {
  ownSigns: readonly number[];
  moolatrikona?: { sign: number; minDeg: number; maxDeg: number };
  exaltation: { sign: number; peakDeg?: number };
  debilitation: { sign: number; deepDeg?: number };
  specialAspects: readonly number[];
}

export const GRAHA_DIGNITY_RULES = freezeJsonValue<Record<GrahaKey, GrahaDignityRule>>({
  sun: {
    ownSigns: [4],
    moolatrikona: { sign: 4, minDeg: 0, maxDeg: 20 },
    exaltation: { sign: 0, peakDeg: 10 },
    debilitation: { sign: 6, deepDeg: 10 },
    specialAspects: [],
  },
  moon: {
    ownSigns: [3],
    moolatrikona: { sign: 1, minDeg: 4, maxDeg: 30 },
    exaltation: { sign: 1, peakDeg: 3 },
    debilitation: { sign: 7, deepDeg: 3 },
    specialAspects: [],
  },
  mars: {
    ownSigns: [0, 7],
    moolatrikona: { sign: 0, minDeg: 0, maxDeg: 12 },
    exaltation: { sign: 9, peakDeg: 28 },
    debilitation: { sign: 3, deepDeg: 28 },
    specialAspects: [4, 8],
  },
  mercury: {
    ownSigns: [2, 5],
    moolatrikona: { sign: 5, minDeg: 16, maxDeg: 20 },
    exaltation: { sign: 5, peakDeg: 15 },
    debilitation: { sign: 11, deepDeg: 15 },
    specialAspects: [],
  },
  jupiter: {
    ownSigns: [8, 11],
    moolatrikona: { sign: 8, minDeg: 0, maxDeg: 10 },
    exaltation: { sign: 3, peakDeg: 5 },
    debilitation: { sign: 9, deepDeg: 5 },
    specialAspects: [5, 9],
  },
  venus: {
    ownSigns: [1, 6],
    moolatrikona: { sign: 6, minDeg: 0, maxDeg: 15 },
    exaltation: { sign: 11, peakDeg: 27 },
    debilitation: { sign: 5, deepDeg: 27 },
    specialAspects: [],
  },
  saturn: {
    ownSigns: [9, 10],
    moolatrikona: { sign: 10, minDeg: 0, maxDeg: 20 },
    exaltation: { sign: 6, peakDeg: 20 },
    debilitation: { sign: 0, deepDeg: 20 },
    specialAspects: [3, 10],
  },
  rahu: {
    ownSigns: [10],
    exaltation: { sign: 1 },
    debilitation: { sign: 7 },
    specialAspects: [5, 9],
  },
  ketu: {
    ownSigns: [7],
    exaltation: { sign: 7 },
    debilitation: { sign: 1 },
    specialAspects: [5, 9],
  },
});

export const NAKSHATRAS_27 = freezeJsonValue<readonly NakshatraMeta[]>([
  { index: 0, sanskrit: 'Ashwini', zhCN: '马头宿（阿什维尼）', suyaoZh: '娄宿', lord: 'ketu' },
  { index: 1, sanskrit: 'Bharani', zhCN: '大阴宿（巴拉尼）', suyaoZh: '胃宿', lord: 'venus' },
  { index: 2, sanskrit: 'Krittika', zhCN: '剃刀宿（克里提卡）', suyaoZh: '昴宿', lord: 'sun' },
  { index: 3, sanskrit: 'Rohini', zhCN: '牛车宿（罗希尼）', suyaoZh: '毕宿', lord: 'moon' },
  { index: 4, sanskrit: 'Mrigashira', zhCN: '鹿首宿（摩利伽希罗）', suyaoZh: '觜宿', lord: 'mars' },
  { index: 5, sanskrit: 'Ardra', zhCN: '湿宿（阿德拉）', suyaoZh: '参宿', lord: 'rahu' },
  { index: 6, sanskrit: 'Punarvasu', zhCN: '复生宿（普纳瓦苏）', suyaoZh: '井宿', lord: 'jupiter' },
  { index: 7, sanskrit: 'Pushya', zhCN: '滋养宿（普沙）', suyaoZh: '鬼宿', lord: 'saturn' },
  { index: 8, sanskrit: 'Ashlesha', zhCN: '缠绕宿（阿什莱莎）', suyaoZh: '柳宿', lord: 'mercury' },
  { index: 9, sanskrit: 'Magha', zhCN: '帝座宿（玛伽）', suyaoZh: '星宿', lord: 'ketu' },
  { index: 10, sanskrit: 'Purva Phalguni', zhCN: '前果宿（前帕尔古尼）', suyaoZh: '张宿', lord: 'venus' },
  { index: 11, sanskrit: 'Uttara Phalguni', zhCN: '后果宿（后帕尔古尼）', suyaoZh: '翼宿', lord: 'sun' },
  { index: 12, sanskrit: 'Hasta', zhCN: '妙手宿（哈斯塔）', suyaoZh: '轸宿', lord: 'moon' },
  { index: 13, sanskrit: 'Chitra', zhCN: '明珠宿（奇特拉）', suyaoZh: '角宿', lord: 'mars' },
  { index: 14, sanskrit: 'Swati', zhCN: '独立宿（斯瓦蒂）', suyaoZh: '亢宿', lord: 'rahu' },
  { index: 15, sanskrit: 'Vishakha', zhCN: '分歧宿（维莎卡）', suyaoZh: '氐宿', lord: 'jupiter' },
  { index: 16, sanskrit: 'Anuradha', zhCN: '随顺宿（阿奴拉达）', suyaoZh: '房宿', lord: 'saturn' },
  { index: 17, sanskrit: 'Jyeshtha', zhCN: '最胜宿（杰什塔）', suyaoZh: '心宿', lord: 'mercury' },
  { index: 18, sanskrit: 'Mula', zhCN: '根源宿（穆拉）', suyaoZh: '尾宿', lord: 'ketu' },
  { index: 19, sanskrit: 'Purva Ashadha', zhCN: '前胜宿（前阿沙达）', suyaoZh: '箕宿', lord: 'venus' },
  { index: 20, sanskrit: 'Uttara Ashadha', zhCN: '后胜宿（后阿沙达）', suyaoZh: '斗宿', lord: 'sun' },
  { index: 21, sanskrit: 'Shravana', zhCN: '闻听宿（什罗伐拿）', suyaoZh: '女宿', lord: 'moon' },
  { index: 22, sanskrit: 'Dhanishta', zhCN: '富足宿（达尼什塔）', suyaoZh: '虚宿', lord: 'mars' },
  { index: 23, sanskrit: 'Shatabhisha', zhCN: '百医宿（沙塔比沙）', suyaoZh: '危宿', lord: 'rahu' },
  { index: 24, sanskrit: 'Purva Bhadrapada', zhCN: '前贤足宿（前跋陀罗）', suyaoZh: '室宿', lord: 'jupiter' },
  { index: 25, sanskrit: 'Uttara Bhadrapada', zhCN: '后贤足宿（后跋陀罗）', suyaoZh: '壁宿', lord: 'saturn' },
  { index: 26, sanskrit: 'Revati', zhCN: '丰饶宿（瑞瓦蒂）', suyaoZh: '奎宿', lord: 'mercury' },
]);

export const VIMSHOTTARI_ORDER = freezeJsonValue<readonly GrahaKey[]>([
  'ketu',
  'venus',
  'sun',
  'moon',
  'mars',
  'rahu',
  'jupiter',
  'saturn',
  'mercury',
]);

export const VIMSHOTTARI_YEARS = freezeJsonValue<Record<GrahaKey, number>>({
  ketu: 7,
  venus: 20,
  sun: 6,
  moon: 10,
  mars: 7,
  rahu: 18,
  jupiter: 16,
  saturn: 19,
  mercury: 17,
});

export const YOGAKARAKA_BY_LAGNA = freezeJsonValue<Readonly<Record<number, readonly GrahaKey[]>>>({
  0: [],
  1: ['saturn'],
  2: [],
  3: ['mars'],
  4: ['mars'],
  5: [],
  6: ['saturn'],
  7: [],
  8: [],
  9: ['venus'],
  10: ['venus'],
  11: [],
});

export const VEDIC_SCHOOL_LABELS = freezeJsonValue<Record<'parashari' | 'kp' | 'jaimini' | 'timing', { label: string; task: string; basis: string }>>({
  parashari: {
    label: '帕拉沙里古典派（Parashari）',
    task: '以整宫制（Rasi D1）、九分盘（D9）、行星尊贵与 Graha Drishti 特殊相位为核心判断格局成败。',
    basis: '《波罗奢罗根本占星》（Brihat Parashara Hora Shastra）',
  },
  kp: {
    label: 'KP 星宿定位派（Krishnamurti）',
    task: '侧重星宿宿主（Nakshatra Lord）与四足（Pada）分层联动，配合 KP 或恒星黄道定位事件载体。',
    basis: 'K.S. Krishnamurti 恒星宿度分层理论',
  },
  jaimini: {
    label: '杰米尼参断（Jaimini 格局补充）',
    task: '重点参考灵魂星（Atmakaraka，最高度数行星）与核心星曜在 D1/D9 的落位互证，不臆造未计算特殊卡拉卡。',
    basis: '《杰米尼经》（Jaimini Sutras）',
  },
  timing: {
    label: '运限推演（Dasha）',
    task: '以 Vimshottari 120 年大运主线为核心，结合 Yogini 与 Ashtottari 辅运评估大运/中运主星的 D1/D9/D10 表现。',
    basis: 'Vimshottari / Yogini / Ashtottari 三运同参规范',
  },
});

export const VEDIC_AYANAMSA_LABELS = freezeJsonValue<Record<AyanamsaSchool, string>>({
  lahiri: 'Lahiri（印度官方历法标准）',
  raman: 'B.V. Raman（拉曼体系）',
  krishnamurti: 'Krishnamurti（KP 体系）',
  fagan_bradley: 'Fagan-Bradley（西方恒星标准）',
  yukteshwar: 'Sri Yukteswar（尤克泰斯瓦体系）',
});

// Moolatrikona uses a start-inclusive, end-exclusive interval within its sign.
export function isMoolatrikona(key: GrahaKey, sign: number, degree: number): boolean {
  const interval = GRAHA_DIGNITY_RULES[key].moolatrikona;
  return interval !== undefined && sign === interval.sign && degree >= interval.minDeg && degree < interval.maxDeg;
}
