import { normalizeDegrees } from '../astronomy/circle-math';
import { GRAHA_NAMES, NAKSHATRAS_27, type GrahaKey } from './constants';
import { locateNakshatraPada } from './nakshatra';

const VARA_META: Readonly<Record<Exclude<GrahaKey, 'rahu' | 'ketu'>, { zh: string; sanskrit: string; weekdayZh: string }>> = {
  sun: { zh: '日曜（太阳）', sanskrit: 'Ravivara', weekdayZh: '星期日' },
  moon: { zh: '月曜（月亮）', sanskrit: 'Somavara', weekdayZh: '星期一' },
  mars: { zh: '火曜（火星）', sanskrit: 'Mangalavara', weekdayZh: '星期二' },
  mercury: { zh: '水曜（水星）', sanskrit: 'Budhavara', weekdayZh: '星期三' },
  jupiter: { zh: '木曜（木星）', sanskrit: 'Guruvara', weekdayZh: '星期四' },
  venus: { zh: '金曜（金星）', sanskrit: 'Shukravara', weekdayZh: '星期五' },
  saturn: { zh: '土曜（土星）', sanskrit: 'Shanivara', weekdayZh: '星期六' },
};

const TITHI_NAMES_15 = [
  { sanskrit: 'Pratipada', zh: '初一' },
  { sanskrit: 'Dwitiya', zh: '初二' },
  { sanskrit: 'Tritiya', zh: '初三' },
  { sanskrit: 'Chaturthi', zh: '初四' },
  { sanskrit: 'Panchami', zh: '初五' },
  { sanskrit: 'Shashthi', zh: '初六' },
  { sanskrit: 'Saptami', zh: '初七' },
  { sanskrit: 'Ashtami', zh: '初八' },
  { sanskrit: 'Navami', zh: '初九' },
  { sanskrit: 'Dashami', zh: '初十' },
  { sanskrit: 'Ekadashi', zh: '十一' },
  { sanskrit: 'Dwadashi', zh: '十二' },
  { sanskrit: 'Trayodashi', zh: '十三' },
  { sanskrit: 'Chaturdashi', zh: '十四' },
] as const;

const NITYA_YOGAS_27 = [
  { sanskrit: 'Vishkambha', zh: '毗湿甘婆', nature: '凶' },
  { sanskrit: 'Priti', zh: '毗利提', nature: '吉' },
  { sanskrit: 'Ayushman', zh: '阿育湿曼', nature: '吉' },
  { sanskrit: 'Saubhagya', zh: '骚婆伽', nature: '吉' },
  { sanskrit: 'Shobhana', zh: '输婆那', nature: '吉' },
  { sanskrit: 'Atiganda', zh: '阿提伽陀', nature: '凶' },
  { sanskrit: 'Sukarma', zh: '苏迦摩', nature: '吉' },
  { sanskrit: 'Dhriti', zh: '提利提', nature: '吉' },
  { sanskrit: 'Shula', zh: '舒拉', nature: '凶' },
  { sanskrit: 'Ganda', zh: '伽陀', nature: '凶' },
  { sanskrit: 'Vriddhi', zh: '毗利提增', nature: '吉' },
  { sanskrit: 'Dhruva', zh: '度卢婆', nature: '吉' },
  { sanskrit: 'Vyaghata', zh: '毗伽陀', nature: '凶' },
  { sanskrit: 'Harshana', zh: '哈沙那', nature: '吉' },
  { sanskrit: 'Vajra', zh: '金刚', nature: '平' },
  { sanskrit: 'Siddhi', zh: '悉地', nature: '吉' },
  { sanskrit: 'Vyatipata', zh: '毗提帕陀', nature: '凶' },
  { sanskrit: 'Variyan', zh: '伐利延', nature: '吉' },
  { sanskrit: 'Parigha', zh: '波利伽', nature: '凶' },
  { sanskrit: 'Shiva', zh: '湿婆', nature: '吉' },
  { sanskrit: 'Siddha', zh: '悉达', nature: '吉' },
  { sanskrit: 'Sadhya', zh: '萨地亚', nature: '吉' },
  { sanskrit: 'Shubha', zh: '输婆', nature: '吉' },
  { sanskrit: 'Shukla', zh: '舒克拉', nature: '吉' },
  { sanskrit: 'Brahma', zh: '梵天', nature: '吉' },
  { sanskrit: 'Indra', zh: '因陀罗', nature: '吉' },
  { sanskrit: 'Vaidhriti', zh: '吠提利提', nature: '凶' },
] as const;

const MOVABLE_KARANAS_7 = [
  { sanskrit: 'Bava', zh: '巴瓦' },
  { sanskrit: 'Balava', zh: '巴拉瓦' },
  { sanskrit: 'Kaulava', zh: '考拉瓦' },
  { sanskrit: 'Taitila', zh: '泰提拉' },
  { sanskrit: 'Garaja', zh: '加拉贾' },
  { sanskrit: 'Vanija', zh: '瓦尼贾' },
  { sanskrit: 'Vishti', zh: '维什蒂（Bhadra）' },
] as const;

const FIXED_KARANAS = {
  kimstughna: { sanskrit: 'Kimstughna', zh: '坚固（金斯图格那）' },
  shakuni: { sanskrit: 'Shakuni', zh: '沙库尼' },
  chatushpada: { sanskrit: 'Chatushpada', zh: '四足' },
  naga: { sanskrit: 'Naga', zh: '那伽' },
} as const;

/** 火/土/风/水四元素各自在 0..8 九分格（每格 3°20'）中的 Pushkara Navamsha 索引。 */
const PUSHKARA_NAVA_BY_ELEMENT: readonly (readonly [number, number])[] = [
  [6, 8], // Fire (Aries/Leo/Sag): 20°00'-23°20' (Libra), 26°40'-30°00' (Sagittarius)
  [2, 4], // Earth (Taurus/Virgo/Cap): 06°40'-10°00' (Pisces), 13°20'-16°40' (Taurus)
  [5, 7], // Air (Gemini/Libra/Aquarius): 16°40'-20°00' (Pisces), 23°20'-26°40' (Taurus)
  [0, 2], // Water (Cancer/Scorpio/Pisces): 00°00'-03°20' (Cancer), 06°40'-10°00' (Virgo)
];

/** 判定恒星黄经是否落入 24 格吉曜主导的 Pushkara Navamsha。 */
export function isPushkaraNavamsha(siderealLon: number): boolean {
  const { padaIndex } = locateNakshatraPada(siderealLon);
  const signIndex = Math.floor(padaIndex / 9);
  const slotInSign = padaIndex % 9;
  const pair = PUSHKARA_NAVA_BY_ELEMENT[signIndex % 4]!;
  return slotInSign === pair[0] || slotInSign === pair[1];
}

export interface VedicPanchanga {
  vara: {
    lord: Exclude<GrahaKey, 'rahu' | 'ketu'>;
    lordZh: string;
    zh: string;
    sanskrit: string;
    weekdayZh: string;
  };
  tithi: {
    number: number;
    paksha: 'shukla' | 'krishna';
    pakshaZh: string;
    pakshaDay: number;
    sanskrit: string;
    zh: string;
    elongationDeg: number;
    remainingFraction: number;
  };
  nakshatra: {
    index: number;
    sanskrit: string;
    zhCN: string;
    suyaoZh: string;
    pada: number;
    lord: GrahaKey;
    lordZh: string;
    remainingFraction: number;
  };
  nityaYoga: {
    number: number;
    index: number;
    sanskrit: string;
    zh: string;
    nature: '吉' | '平' | '凶';
    sumDeg: number;
  };
  karana: {
    number: number;
    index: number;
    sanskrit: string;
    zh: string;
    kind: 'fixed' | 'movable';
    kindZh: '固定' | '循环';
  };
}

/** 保持 6° 半月相和 12° 月日同属原始区间。 */
export function formatPanchangaElongation(degrees: number, digits: number) {
  const text = degrees.toFixed(digits);
  return Math.floor(Number(text) / 6) === Math.floor(degrees / 6) ? text : String(degrees);
}

/** 与月宿同为 27 等分，但常瑜伽取日月黄经之和。 */
export function formatPanchangaYoga(degrees: number, digits: number) {
  const text = degrees.toFixed(digits);
  return locateNakshatraPada(Number(text)).index === locateNakshatraPada(degrees).index ? text : String(degrees);
}

// 每段左闭右开。仅在确实位于起点时才可报告余量 100%，段内不得舍入至 0%。
function remainingInInterval(fraction: number) {
  const rounded = Number(fraction.toFixed(4));
  return rounded > 0 && rounded < 1 ? rounded : fraction;
}

/** 计算印占五要历（Panchanga）：Vara、Tithi、Nakshatra、Nitya Yoga、Karana。 */
export function computeVedicPanchanga(
  sunSiderealLon: number,
  moonSiderealLon: number,
  varaLord: Exclude<GrahaKey, 'rahu' | 'ketu'>,
): VedicPanchanga {
  const sunLon = normalizeDegrees(sunSiderealLon);
  const moonLon = normalizeDegrees(moonSiderealLon);
  const elongation = normalizeDegrees(moonLon - sunLon);

  // 1. Vara
  const varaInfo = VARA_META[varaLord];

  // 2. Tithi (30 阴历日，每 12° 一日)
  const tithiIdx = Math.min(29, Math.floor(elongation / 12));
  const tithiNumber = tithiIdx + 1;
  const paksha = tithiNumber <= 15 ? 'shukla' : 'krishna';
  const pakshaDay = ((tithiNumber - 1) % 15) + 1;
  const tithiMeta = pakshaDay === 15
    ? (paksha === 'shukla' ? { sanskrit: 'Purnima', zh: '满月' } : { sanskrit: 'Amavasya', zh: '新月' })
    : TITHI_NAMES_15[pakshaDay - 1]!;
  const remainingFraction = remainingInInterval(1 - (elongation % 12) / 12);

  // 3. Nakshatra + Pada
  const nakLoc = locateNakshatraPada(moonLon);
  const nakMeta = NAKSHATRAS_27[nakLoc.index]!;

  // 4. Nitya Yoga = floor((Sun + Moon) / 13°20') + 1
  const sumDeg = normalizeDegrees(sunLon + moonLon);
  const yogaIdx = locateNakshatraPada(sumDeg).index;
  const yogaMeta = NITYA_YOGAS_27[yogaIdx]!;

  // 5. Karana (60 半月相：4 固定 + 7 循环×8)
  const karanaIdx = Math.min(59, Math.floor(elongation / 6));
  const karanaNumber = karanaIdx + 1;
  const karanaEntry = karanaIdx === 0
    ? { ...FIXED_KARANAS.kimstughna, kind: 'fixed' as const }
    : karanaIdx === 57
      ? { ...FIXED_KARANAS.shakuni, kind: 'fixed' as const }
      : karanaIdx === 58
        ? { ...FIXED_KARANAS.chatushpada, kind: 'fixed' as const }
        : karanaIdx === 59
          ? { ...FIXED_KARANAS.naga, kind: 'fixed' as const }
          : { ...MOVABLE_KARANAS_7[(karanaIdx - 1) % 7]!, kind: 'movable' as const };

  return {
    vara: {
      lord: varaLord,
      lordZh: GRAHA_NAMES[varaLord].zh,
      ...varaInfo,
    },
    tithi: {
      number: tithiNumber,
      paksha,
      pakshaZh: paksha === 'shukla' ? '白半月（盈月·Shukla）' : '黑半月（亏月·Krishna）',
      pakshaDay,
      sanskrit: tithiMeta.sanskrit,
      zh: tithiMeta.zh,
      elongationDeg: Number(formatPanchangaElongation(elongation, 4)),
      remainingFraction,
    },
    nakshatra: {
      index: nakMeta.index,
      sanskrit: nakMeta.sanskrit,
      zhCN: nakMeta.zhCN,
      suyaoZh: nakMeta.suyaoZh,
      pada: nakLoc.pada,
      lord: nakMeta.lord,
      lordZh: GRAHA_NAMES[nakMeta.lord].zh,
      remainingFraction: remainingInInterval(nakLoc.remaining),
    },
    nityaYoga: {
      number: yogaIdx + 1,
      index: yogaIdx,
      sanskrit: yogaMeta.sanskrit,
      zh: yogaMeta.zh,
      nature: yogaMeta.nature,
      sumDeg: Number(formatPanchangaYoga(sumDeg, 4)),
    },
    karana: {
      number: karanaNumber,
      index: karanaIdx,
      sanskrit: karanaEntry.sanskrit,
      zh: karanaEntry.zh,
      kind: karanaEntry.kind,
      kindZh: karanaEntry.kind === 'fixed' ? '固定' : '循环',
    },
  };
}
