import { civilDateAtReference } from './shared/civil-time';
import type { z } from 'zod';
import { sameJsonValue } from '../json-value';
import { formatSchoolGuidance } from '../prompt-selection';
import type { mayaInput } from '../schema';
import { buildMethodSituationDigest } from './situation-digest';

export type SealColor = 'red' | 'white' | 'blue' | 'yellow';

export interface SolarSealInfo {
  id: number;
  nameZh: string;
  shortZh: string;
  nameEn: string;
  mayaName: string;
  color: SealColor;
  colorZh: string;
  colorEn: string;
  direction: 'east' | 'north' | 'west' | 'south';
  directionZh: string;
  actionZh: string;
  powerZh: string;
  essenceZh: string;
  keywords: string[];
}

export interface GalacticToneInfo {
  id: number;
  nameZh: string;
  nameEn: string;
  actionZh: string;
  powerZh: string;
  essenceZh: string;
  keywords: string[];
}

export interface ThirteenMoonInfo {
  moon: number;
  nameZh: string;
  nameEn: string;
  totemZh: string;
  questionZh: string;
}

export interface CastleInfo {
  id: number;
  color: SealColor | 'green';
  nameZh: string;
  nameEn: string;
  courtZh: string;
  themeZh: string;
  startKin: number;
  endKin: number;
}

export interface KinNode {
  kin: number;
  tone: GalacticToneInfo;
  seal: SolarSealInfo;
  fullName: string;
  fullNameAlt: string;
  fullNameEn: string;
}

export interface WavespellInfo {
  index: number;
  startKin: number;
  endKin: number;
  day: number;
  seal: SolarSealInfo;
  nameZh: string;
  nameEn: string;
}

export interface DreamspellOracle {
  destiny: KinNode;
  guide: KinNode;
  analog: KinNode;
  antipode: KinNode;
  occult: KinNode;
}

export interface ThirteenMoonDate {
  dreamspellYearStart: string;
  yearBearerKin: number;
  yearBearerName: string;
  specialDay: 'none' | 'day_out_of_time' | 'hunab_ku_0';
  isDayOutOfTime: boolean;
  isLeapDay: boolean;
  moon: number | null;
  moonInfo: ThirteenMoonInfo | null;
  moonDay: number | null;
  week: number | null;
  weekColor: SealColor | null;
  labelZh: string;
}

export const MAYA_SCHOOL_LABELS = {
  dreamspell: {
    label: 'Dreamspell 13月亮共时历（图腾·音调·波符）',
    task: '以主印记图腾与音调为核心天赋，结合所在波符 13 天课题与当年流年主印记说明行动节奏。',
    basis: 'José Argüelles《Dreamspell》260 卓尔金矩阵与 13 月亮 28 日周期',
  },
  oracle: {
    label: '五方神谕动力派（指引/支持/挑战/隐藏推动）',
    task: '重点剖析主印记与指引、支持、挑战（拓展）、隐藏推动四方印记之间的能量张力与日常突破口。',
    basis: 'Dreamspell 五方神谕对称矩阵（Destiny / Guide / Analog / Antipode / Occult）',
  },
} as const;

export const SOLAR_SEALS: readonly SolarSealInfo[] = [
  { id: 1, nameZh: '红龙', shortZh: '龙', nameEn: 'Red Dragon', mayaName: 'Imix', color: 'red', colorZh: '红', colorEn: 'Red', direction: 'east', directionZh: '东', actionZh: '滋养', powerZh: '诞生', essenceZh: '存在', keywords: ['原初信任', '孕育新生', '母性能量', '启动'] },
  { id: 2, nameZh: '白风', shortZh: '风', nameEn: 'White Wind', mayaName: 'Ik', color: 'white', colorZh: '白', colorEn: 'White', direction: 'north', directionZh: '北', actionZh: '沟通', powerZh: '灵性', essenceZh: '呼吸', keywords: ['传达讯息', '灵性呼吸', '真相', '轻盈流动'] },
  { id: 3, nameZh: '蓝夜', shortZh: '夜', nameEn: 'Blue Night', mayaName: 'Akbal', color: 'blue', colorZh: '蓝', colorEn: 'Blue', direction: 'west', directionZh: '西', actionZh: '梦想', powerZh: '丰盛', essenceZh: '直觉', keywords: ['潜意识', '梦境启示', '内在宝藏', '静谧'] },
  { id: 4, nameZh: '黄种子', shortZh: '种子', nameEn: 'Yellow Seed', mayaName: 'Kan', color: 'yellow', colorZh: '黄', colorEn: 'Yellow', direction: 'south', directionZh: '南', actionZh: '瞄准', powerZh: '开花', essenceZh: '觉知', keywords: ['潜能聚焦', '扎根生长', '耐心成熟', '目标'] },
  { id: 5, nameZh: '红蛇', shortZh: '蛇', nameEn: 'Red Serpent', mayaName: 'Chicchan', color: 'red', colorZh: '红', colorEn: 'Red', direction: 'east', directionZh: '东', actionZh: '生存', powerZh: '生命力', essenceZh: '本能', keywords: ['身体觉察', '生命热情', '蜕皮重生', '直觉驱动'] },
  { id: 6, nameZh: '白世界桥', shortZh: '世界桥', nameEn: 'White Worldbridger', mayaName: 'Cimi', color: 'white', colorZh: '白', colorEn: 'White', direction: 'north', directionZh: '北', actionZh: '平等', powerZh: '死亡与跨越', essenceZh: '机会', keywords: ['放下执念', '断舍离', '跨界连接', '转化契机'] },
  { id: 7, nameZh: '蓝手', shortZh: '手', nameEn: 'Blue Hand', mayaName: 'Manik', color: 'blue', colorZh: '蓝', colorEn: 'Blue', direction: 'west', directionZh: '西', actionZh: '知晓', powerZh: '完成', essenceZh: '疗愈', keywords: ['动手实践', '技艺落实', '疗愈之手', '圆满达成'] },
  { id: 8, nameZh: '黄星星', shortZh: '星星', nameEn: 'Yellow Star', mayaName: 'Lamat', color: 'yellow', colorZh: '黄', colorEn: 'Yellow', direction: 'south', directionZh: '南', actionZh: '美化', powerZh: '优雅', essenceZh: '艺术', keywords: ['美学秩序', '和谐光芒', '创造力', '从容闪耀'] },
  { id: 9, nameZh: '红月', shortZh: '月', nameEn: 'Red Moon', mayaName: 'Muluc', color: 'red', colorZh: '红', colorEn: 'Red', direction: 'east', directionZh: '东', actionZh: '净化', powerZh: '宇宙之水', essenceZh: '流动', keywords: ['情绪清理', '共情流动', '自我觉察', '纯净'] },
  { id: 10, nameZh: '白狗', shortZh: '狗', nameEn: 'White Dog', mayaName: 'Oc', color: 'white', colorZh: '白', colorEn: 'White', direction: 'north', directionZh: '北', actionZh: '去爱', powerZh: '心轮', essenceZh: '忠诚', keywords: ['无条件之爱', '真诚陪伴', '守信', '内在慈悲'] },
  { id: 11, nameZh: '蓝猴', shortZh: '猴', nameEn: 'Blue Monkey', mayaName: 'Chuen', color: 'blue', colorZh: '蓝', colorEn: 'Blue', direction: 'west', directionZh: '西', actionZh: '游戏', powerZh: '魔法', essenceZh: '幻象', keywords: ['幽默感', '赤子之心', '打破常规', '灵巧创意'] },
  { id: 12, nameZh: '黄人', shortZh: '人', nameEn: 'Yellow Human', mayaName: 'Eb', color: 'yellow', colorZh: '黄', colorEn: 'Yellow', direction: 'south', directionZh: '南', actionZh: '影响', powerZh: '自由意志', essenceZh: '智慧', keywords: ['自主选择', '独立思考', '以人本怀', '明辨'] },
  { id: 13, nameZh: '红天行者', shortZh: '天行者', nameEn: 'Red Skywalker', mayaName: 'Ben', color: 'red', colorZh: '红', colorEn: 'Red', direction: 'east', directionZh: '东', actionZh: '探索', powerZh: '空间', essenceZh: '觉醒', keywords: ['开拓边界', '天地桥梁', '行者精神', '清醒观察'] },
  { id: 14, nameZh: '白巫师', shortZh: '巫师', nameEn: 'White Wizard', mayaName: 'Ix', color: 'white', colorZh: '白', colorEn: 'White', direction: 'north', directionZh: '北', actionZh: '施予魅惑', powerZh: '永恒无时间', essenceZh: '接收', keywords: ['活在当下', '心念显化', '神秘洞察', '臣服接收'] },
  { id: 15, nameZh: '蓝鹰', shortZh: '鹰', nameEn: 'Blue Eagle', mayaName: 'Men', color: 'blue', colorZh: '蓝', colorEn: 'Blue', direction: 'west', directionZh: '西', actionZh: '创造', powerZh: '远见', essenceZh: '心智', keywords: ['高维俯瞰', '格局视野', '战略蓝图', '清醒远瞻'] },
  { id: 16, nameZh: '黄战士', shortZh: '战士', nameEn: 'Yellow Warrior', mayaName: 'Cib', color: 'yellow', colorZh: '黄', colorEn: 'Yellow', direction: 'south', directionZh: '南', actionZh: '质疑', powerZh: '智慧洞察', essenceZh: '无畏', keywords: ['直面挑战', '精准提问', '勇气破局', '内在定力'] },
  { id: 17, nameZh: '红地球', shortZh: '地球', nameEn: 'Red Earth', mayaName: 'Caban', color: 'red', colorZh: '红', colorEn: 'Red', direction: 'east', directionZh: '东', actionZh: '进化', powerZh: '导航', essenceZh: '共时性', keywords: ['顺应共时', '脚踏实地', '自然节律', '校准方向'] },
  { id: 18, nameZh: '白镜', shortZh: '镜', nameEn: 'White Mirror', mayaName: 'Etznab', color: 'white', colorZh: '白', colorEn: 'White', direction: 'north', directionZh: '北', actionZh: '反映', powerZh: '无尽', essenceZh: '秩序', keywords: ['如实映照', '清澈决断', '去伪存真', '内在秩序'] },
  { id: 19, nameZh: '蓝风暴', shortZh: '风暴', nameEn: 'Blue Storm', mayaName: 'Cauac', color: 'blue', colorZh: '蓝', colorEn: 'Blue', direction: 'west', directionZh: '西', actionZh: '催化', powerZh: '自我运生', essenceZh: '能量', keywords: ['剧烈蜕变', '能量风暴', '破旧立新', '自我再生'] },
  { id: 20, nameZh: '黄太阳', shortZh: '太阳', nameEn: 'Yellow Sun', mayaName: 'Ahau', color: 'yellow', colorZh: '黄', colorEn: 'Yellow', direction: 'south', directionZh: '南', actionZh: '启迪', powerZh: '宇宙之火', essenceZh: '生命', keywords: ['觉悟圆满', '光明普照', '无私奉献', '宏大生命'] },
] as const;

export const GALACTIC_TONES: readonly GalacticToneInfo[] = [
  { id: 1, nameZh: '磁性', nameEn: 'Magnetic', actionZh: '统一', powerZh: '目标', essenceZh: '吸引', keywords: ['核心意图', '吸引汇聚', '起点'] },
  { id: 2, nameZh: '月亮', nameEn: 'Lunar', actionZh: '极化', powerZh: '挑战', essenceZh: '稳定', keywords: ['二元张力', '识别障碍', '校准稳固'] },
  { id: 3, nameZh: '电力', nameEn: 'Electric', actionZh: '激活', powerZh: '服务', essenceZh: '连结', keywords: ['动力启动', '串联关系', '利他服务'] },
  { id: 4, nameZh: '自我存在', nameEn: 'Self-Existing', actionZh: '定义', powerZh: '形式', essenceZh: '衡量', keywords: ['建立结构', '厘清边界', '具象规划'] },
  { id: 5, nameZh: '超频', nameEn: 'Overtone', actionZh: '赋予力量', powerZh: '光辉', essenceZh: '统御', keywords: ['汇聚资源', '主导掌控', '气场绽放'] },
  { id: 6, nameZh: '韵律', nameEn: 'Rhythmic', actionZh: '组织', powerZh: '平等', essenceZh: '平衡', keywords: ['身心节律', '秩序落地', '动态平衡'] },
  { id: 7, nameZh: '共振', nameEn: 'Resonant', actionZh: '引导', powerZh: '调频', essenceZh: '启发', keywords: ['中轴共鸣', '直觉管道', '高频灵感'] },
  { id: 8, nameZh: '银河', nameEn: 'Galactic', actionZh: '和谐', powerZh: '完整', essenceZh: '塑形', keywords: ['知行合一', '表里如一', '整合落地'] },
  { id: 9, nameZh: '太阳', nameEn: 'Solar', actionZh: '脉动', powerZh: '意图', essenceZh: '实现', keywords: ['坚定推进', '意志显化', '行动落成'] },
  { id: 10, nameZh: '行星', nameEn: 'Planetary', actionZh: '完善', powerZh: '显化', essenceZh: '生产', keywords: ['成果显现', '精益打磨', '现实收获'] },
  { id: 11, nameZh: '光谱', nameEn: 'Spectral', actionZh: '消融', powerZh: '释放', essenceZh: '解放', keywords: ['清理冗余', '松绑突破', '自由舒展'] },
  { id: 12, nameZh: '水晶', nameEn: 'Crystal', actionZh: '奉献', powerZh: '合作', essenceZh: '普及', keywords: ['社群共创', '透明协作', '共享智慧'] },
  { id: 13, nameZh: '宇宙', nameEn: 'Cosmic', actionZh: '安忍', powerZh: '临在', essenceZh: '超越', keywords: ['大局观', '圆满飞跃', '开启新轮'] },
] as const;

export const THIRTEEN_MOONS: readonly ThirteenMoonInfo[] = [
  { moon: 1, nameZh: '磁性蝙蝠之月', nameEn: 'Magnetic Moon', totemZh: '蝙蝠', questionZh: '我的目标是什么？' },
  { moon: 2, nameZh: '月亮蝎子之月', nameEn: 'Lunar Moon', totemZh: '蝎子', questionZh: '我的挑战是什么？' },
  { moon: 3, nameZh: '电力鹿之月', nameEn: 'Electric Moon', totemZh: '鹿', questionZh: '我如何提供最好的服务？' },
  { moon: 4, nameZh: '自我存在猫头鹰之月', nameEn: 'Self-Existing Moon', totemZh: '猫头鹰', questionZh: '我服务的具体形式是什么？' },
  { moon: 5, nameZh: '超频孔雀之月', nameEn: 'Overtone Moon', totemZh: '孔雀', questionZh: '我如何发挥最大的力量？' },
  { moon: 6, nameZh: '韵律蜥蜴之月', nameEn: 'Rhythmic Moon', totemZh: '蜥蜴', questionZh: '我如何拓展并平衡我的生活？' },
  { moon: 7, nameZh: '共振猴子之月', nameEn: 'Resonant Moon', totemZh: '猴子', questionZh: '我如何调频并服务他人？' },
  { moon: 8, nameZh: '银河老鹰之月', nameEn: 'Galactic Moon', totemZh: '老鹰', questionZh: '我是否活出我所相信的？' },
  { moon: 9, nameZh: '太阳豹之月', nameEn: 'Solar Moon', totemZh: '美洲豹', questionZh: '我如何完成我的意图？' },
  { moon: 10, nameZh: '行星狗之月', nameEn: 'Planetary Moon', totemZh: '狗', questionZh: '我如何完善我所做的事？' },
  { moon: 11, nameZh: '光谱蛇之月', nameEn: 'Spectral Moon', totemZh: '蛇', questionZh: '我如何释放并放下？' },
  { moon: 12, nameZh: '水晶兔之月', nameEn: 'Crystal Moon', totemZh: '兔子', questionZh: '我如何将自己奉献给所有生命？' },
  { moon: 13, nameZh: '宇宙龟之月', nameEn: 'Cosmic Moon', totemZh: '乌龟', questionZh: '我如何把喜悦与爱延伸出去？' },
] as const;

export const CASTLES: readonly CastleInfo[] = [
  { id: 1, color: 'red', nameZh: '东方红色转化城堡', nameEn: 'Red Eastern Castle of Turning', courtZh: '诞生庭院', themeZh: '启动与播种周期', startKin: 1, endKin: 52 },
  { id: 2, color: 'white', nameZh: '北方白色跨越城堡', nameEn: 'White Northern Castle of Crossing', courtZh: '死亡庭院', themeZh: '淬炼与跨越旧我', startKin: 53, endKin: 104 },
  { id: 3, color: 'blue', nameZh: '西方蓝色燃烧城堡', nameEn: 'Blue Western Castle of Burning', courtZh: '魔法庭院', themeZh: '剧变与炼金蜕变', startKin: 105, endKin: 156 },
  { id: 4, color: 'yellow', nameZh: '南方黄色给予城堡', nameEn: 'Yellow Southern Castle of Giving', courtZh: '智慧庭院', themeZh: '成熟丰收与分享', startKin: 157, endKin: 208 },
  { id: 5, color: 'green', nameZh: '中央绿色魅惑城堡', nameEn: 'Green Central Castle of Enchantment', courtZh: '同步庭院', themeZh: '统合归心与跃迁', startKin: 209, endKin: 260 },
] as const;

export const GAP_KIN_LIST: readonly number[] = [
  1, 20, 22, 39, 43, 50, 51, 58, 64, 69, 72, 77, 85,
  88, 93, 96, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115,
  146, 147, 148, 149, 150, 151, 152, 153, 154, 155,
  165, 168, 173, 176, 184, 189, 192, 197, 203, 210, 211, 218, 222, 239, 241, 260,
] as const;

export const GAP_KIN_SET = new Set<number>(GAP_KIN_LIST);

const CUMULATIVE_NO_LEAP_DAYS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334] as const;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
const ANCHOR_KIN = 34;

function isGregorianLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function validateYmd(year: number, month: number, day: number): string {
  const maxDay = month === 2 && isGregorianLeapYear(year) ? 29 : DAYS_IN_MONTH[month - 1]!;
  if (month < 1 || month > 12 || day < 1 || day > maxDay) {
    throw new Error(`公历日期不存在：${year}-${month}-${day}`);
  }
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function noLeapDayNumber(year: number, month: number, day: number): number {
  const effDay = month === 2 && day === 29 ? 28 : day;
  return year * 365 + CUMULATIVE_NO_LEAP_DAYS[month - 1]! + effDay;
}

const ANCHOR_DAY_NUM = noLeapDayNumber(1987, 7, 26);

function kinFromYMD(year: number, month: number, day: number): number {
  const delta = noLeapDayNumber(year, month, day) - ANCHOR_DAY_NUM;
  return (((ANCHOR_KIN - 1 + delta) % 260) + 260) % 260 + 1;
}

export function kinFromToneAndSeal(toneId: number, sealId: number): number {
  const a = (((toneId - 1) % 13) + 13) % 13;
  const b = (((sealId - 1) % 20) + 20) % 20;
  return ((40 * a + 221 * b) % 260) + 1;
}

export function buildKinNode(kin: number): KinNode {
  const normalized = (((kin - 1) % 260) + 260) % 260 + 1;
  const toneId = ((normalized - 1) % 13) + 1;
  const sealId = ((normalized - 1) % 20) + 1;
  const tone = GALACTIC_TONES[toneId - 1]!;
  const seal = SOLAR_SEALS[sealId - 1]!;
  return {
    kin: normalized,
    tone,
    seal,
    fullName: `${tone.nameZh}${seal.nameZh}`,
    fullNameAlt: `${seal.colorZh}${tone.nameZh}${seal.shortZh}`,
    fullNameEn: `${seal.colorEn} ${tone.nameEn} ${seal.nameEn.split(' ').slice(1).join(' ')}`,
  };
}

function getGuideSealId(sealId: number, toneId: number): number {
  const mod5 = toneId % 5;
  const offset = mod5 === 1 ? 0 : mod5 === 2 ? 12 : mod5 === 3 ? 4 : mod5 === 4 ? 16 : 8;
  return ((sealId - 1 + offset) % 20) + 1;
}

function getAnalogSealId(sealId: number): number {
  const mod = ((19 - sealId) % 20 + 20) % 20;
  return mod === 0 ? 20 : mod;
}

function getAntipodeSealId(sealId: number): number {
  return ((sealId - 1 + 10) % 20) + 1;
}

function getEarthFamilyZh(sealId: number): string {
  const earthFamilies = [
    '枢轴家族（Cardinal：确立方位）',
    '核心家族（Core：地心共振）',
    '信号家族（Signal：传递解码）',
    '通道家族（Gateway：开启门户）',
    '极性家族（Polar：稳定两极）',
  ] as const;
  return earthFamilies[(sealId - 1) % 5]!;
}

function computeThirteenMoonDate(year: number, month: number, day: number): ThirteenMoonDate {
  const startYear = month > 7 || (month === 7 && day >= 26) ? year : year - 1;
  const yearStartStr = `${startYear}-07-26`;
  const yearBearerKin = kinFromYMD(startYear, 7, 26);
  const yearBearerNode = buildKinNode(yearBearerKin);

  if (month === 2 && day === 29) {
    return {
      dreamspellYearStart: yearStartStr,
      yearBearerKin,
      yearBearerName: yearBearerNode.fullName,
      specialDay: 'hunab_ku_0',
      isDayOutOfTime: false,
      isLeapDay: true,
      moon: null,
      moonInfo: null,
      moonDay: null,
      week: null,
      weekColor: null,
      labelZh: '0.0 Hunab Ku 闰日（超越历法计数，休整归零）',
    };
  }

  if (month === 7 && day === 25) {
    return {
      dreamspellYearStart: yearStartStr,
      yearBearerKin,
      yearBearerName: yearBearerNode.fullName,
      specialDay: 'day_out_of_time',
      isDayOutOfTime: true,
      isLeapDay: false,
      moon: null,
      moonInfo: null,
      moonDay: null,
      week: null,
      weekColor: null,
      labelZh: '无时间日（Day Out of Time · 绿色和平与艺术庆典）',
    };
  }

  const dayOfYear = noLeapDayNumber(year, month, day) - noLeapDayNumber(startYear, 7, 26);
  const moon = Math.floor(dayOfYear / 28) + 1;
  const moonDay = (dayOfYear % 28) + 1;
  const week = Math.floor((moonDay - 1) / 7) + 1;
  const weekColors: SealColor[] = ['red', 'white', 'blue', 'yellow'];
  const weekColor = weekColors[week - 1]!;
  const moonInfo = THIRTEEN_MOONS[moon - 1]!;

  return {
    dreamspellYearStart: yearStartStr,
    yearBearerKin,
    yearBearerName: yearBearerNode.fullName,
    specialDay: 'none',
    isDayOutOfTime: false,
    isLeapDay: false,
    moon,
    moonInfo,
    moonDay,
    week,
    weekColor,
    labelZh: `${moonInfo.nameZh} 第 ${moonDay} 天（第 ${week} 周）`,
  };
}

function analyzeCompositeRelation(k1: KinNode, k2: KinNode, comp: KinNode): string[] {
  const hints: string[] = [];
  if (k1.kin === k2.kin) hints.push('双人同 Kin（灵魂镜映共鸣）');
  if (k1.tone.id === k2.tone.id) hints.push(`同银河音调（${k1.tone.nameZh}），行事步调与节奏同频`);
  if (k1.seal.id === getAnalogSealId(k2.seal.id)) hints.push('互为支持印记（Analog），天然契合与相互滋养');
  if (k1.seal.id === getAntipodeSealId(k2.seal.id)) hints.push('互为拓展挑战印记（Antipode），在张力中彼此突破成长');
  if (k1.kin + k2.kin === 261) hints.push('互为隐藏推动印记（Occult），具有宿命感与隐性互补天赋');
  if (
    k2.seal.id === getGuideSealId(k1.seal.id, k1.tone.id) ||
    k1.seal.id === getGuideSealId(k2.seal.id, k2.tone.id)
  ) {
    hints.push('存在指引印记（Guide）连结，一方为另一方提供精神领航');
  }
  if (GAP_KIN_SET.has(comp.kin)) {
    hints.push(`合盘印记 Kin ${comp.kin} 为星系激活门（GAP），关系张力与蜕变能量显著放大`);
  }
  if (hints.length === 0) hints.push(`合盘共鸣主题为「${comp.fullName}」（Kin ${comp.kin}）`);
  return hints;
}

type Input = z.infer<typeof mayaInput>;
type Source = Pick<Input, 'person1' | 'person2' | 'targetDate' | 'prompt'>;
type CivilDate = NonNullable<Input['targetDate']>;

export const PERSONAL_CASTLES = [
  { color: 'red', label: '红城堡', theme: '启动与诞生' },
  { color: 'white', label: '白城堡', theme: '净化与跨越' },
  { color: 'blue', label: '蓝城堡', theme: '蜕变与燃炼' },
  { color: 'yellow', label: '黄城堡', theme: '成熟与收获' },
] as const;

function buildDreamspellOracle(destiny: KinNode): DreamspellOracle {
  const { seal, tone } = destiny;
  return {
    destiny,
    guide: buildKinNode(kinFromToneAndSeal(tone.id, getGuideSealId(seal.id, tone.id))),
    analog: buildKinNode(kinFromToneAndSeal(tone.id, getAnalogSealId(seal.id))),
    antipode: buildKinNode(kinFromToneAndSeal(tone.id, getAntipodeSealId(seal.id))),
    occult: buildKinNode(261 - destiny.kin),
  };
}

export function personalYearKinAtAge(natalKin: number, age: number): KinNode {
  return buildKinNode(natalKin + age * 105);
}

export function calculatePersonalMayaYear(birth: CivilDate, natalKin: number, target: CivilDate) {
  const dateKey = ({ year, month, day }: CivilDate) => year * 10_000 + month * 100 + day;
  if (dateKey(target) < dateKey(birth)) return { status: 'before_birth' as const };
  return { status: 'active' as const, ...buildPersonalMayaYear(birth, natalKin, target) };
}

function buildPersonalMayaYear(birth: CivilDate, natalKin: number, target: CivilDate) {
  const isHunabKuBirth = birth.month === 2 && birth.day === 29;
  const anniversaryDay = isHunabKuBirth ? 28 : birth.day;
  const reachedBirthday = target.month > birth.month || (target.month === birth.month && target.day >= anniversaryDay);
  const anchorYear = target.year - (reachedBirthday ? 0 : 1);
  const age = anchorYear - birth.year;
  const node = personalYearKinAtAge(natalKin, age);
  const cycleIndex = ((age % 52) + 52) % 52;
  const castleIndex = Math.floor(cycleIndex / 13);
  const castle = PERSONAL_CASTLES[castleIndex];
  const wavespellStartKin = Math.floor((node.kin - 1) / 13) * 13 + 1;

  return {
    anchorYear,
    anchorDate: { year: anchorYear, month: birth.month, day: anniversaryDay },
    isHunabKuBirth,
    personalYearKin: node.kin,
    node,
    wavespellStartKin,
    wavespellSeal: buildKinNode(wavespellStartKin).seal,
    oracle: buildDreamspellOracle(node),
    cycle: {
      age,
      cycleIndex,
      castleNumber: castleIndex + 1,
      castleColor: castle.color,
      castleName: castle.label,
      castleTheme: castle.theme,
      yearInWavespell13: cycleIndex % 13 + 1,
      personalYearTone: node.tone.id,
      isGalacticReturnYear: age > 0 && cycleIndex === 0,
    },
  };
}

export function calculateDailyMayaTransit(natalKin: number, targetDate: CivilDate) {
  const { year, month, day } = targetDate;
  const date = validateYmd(year, month, day);
  const dayNode = buildKinNode(kinFromYMD(year, month, day));
  const compositeNode = buildKinNode(natalKin + dayNode.kin);
  const calendar = computeThirteenMoonDate(year, month, day);
  return {
    targetDate: { year, month, day },
    date,
    natalKin,
    dayKin: dayNode.kin,
    dayNode,
    compositeKin: compositeNode.kin,
    compositeNode,
    isHunabKuDay: calendar.isLeapDay,
    yearBearerStartYear: month > 7 || (month === 7 && day >= 26) ? year : year - 1,
    yearBearerKin: calendar.yearBearerKin,
    yearBearerName: calendar.yearBearerName,
  };
}

function mayaNatalKin(person: Source['person1'], legacyNatal: boolean) {
  const { year, month, day, hour } = person;
  const calendarKin = kinFromYMD(year, month, day);
  if (legacyNatal || month !== 2 || day !== 29) return { kin: calendarKin };
  const marchKin = kinFromYMD(year, 3, 1);
  if (hour === undefined) {
    return { kin: calendarKin, natalKinCandidates: [
      { timeOfDay: 'before-noon' as const, kin: calendarKin },
      { timeOfDay: 'from-noon' as const, kin: marchKin },
    ] };
  }
  return { kin: hour < 12 ? calendarKin : marchKin };
}

export function calculateMayaData(source: Source, defaultDate: Date | string = new Date(), legacyTiming = false, legacyNatal = false) {
  const cleanInput = {
    person1: source.person1,
    ...(source.person2 ? { person2: source.person2 } : {}),
    ...(source.targetDate ? { targetDate: source.targetDate } : {}),
    ...(source.prompt ? { prompt: source.prompt } : {}),
  };
  const p1 = source.person1;
  const formattedDate = validateYmd(p1.year, p1.month, p1.day);
  const isLeapDay = p1.month === 2 && p1.day === 29;
  const { kin, natalKinCandidates } = mayaNatalKin(p1, legacyNatal);
  const destiny = buildKinNode(kin);

  const wavespellIndex = Math.floor((kin - 1) / 13) + 1;
  const wavespellStartKin = (wavespellIndex - 1) * 13 + 1;
  const wavespellEndKin = wavespellStartKin + 12;
  const wavespellSeal = SOLAR_SEALS[((wavespellStartKin - 1) % 20)]!;
  const wavespell: WavespellInfo = {
    index: wavespellIndex,
    startKin: wavespellStartKin,
    endKin: wavespellEndKin,
    day: destiny.tone.id,
    seal: wavespellSeal,
    nameZh: `${wavespellSeal.nameZh}波符`,
    nameEn: `${wavespellSeal.nameEn} Wavespell`,
  };

  const oracle = buildDreamspellOracle(destiny);
  const { guide } = oracle;
  const targetDate = source.targetDate ?? (legacyTiming
    ? civilDateAtReference(new Date(defaultDate), { timezone: 0 })
    : civilDateAtReference(defaultDate, source.person1));
  const dailyTransit = calculateDailyMayaTransit(kin, targetDate);
  const personalYear = calculatePersonalMayaYear(p1, kin, targetDate);

  const thirteenMoon = computeThirteenMoonDate(p1.year, p1.month, p1.day);
  const castle = CASTLES[Math.floor((kin - 1) / 52)]!;
  const isGap = GAP_KIN_SET.has(kin);
  const isMysticColumn = kin >= 121 && kin <= 140;

  let composite:
    | {
        partnerDate: string;
        partnerName: string;
        partnerKin: number;
        partnerNatalKinCandidates?: ReturnType<typeof mayaNatalKin>['natalKinCandidates'];
        partnerFullName: string;
        compositeKin: number;
        compositeNode: KinNode;
        relationshipHints: string[];
      }
    | undefined;

  if (source.person2) {
    const p2 = source.person2;
    const partnerDate = validateYmd(p2.year, p2.month, p2.day);
    const { kin: partnerKin, natalKinCandidates: partnerNatalKinCandidates } = mayaNatalKin(p2, legacyNatal);
    const partnerNode = buildKinNode(partnerKin);
    const compositeKin = ((kin + partnerKin - 1) % 260) + 1;
    const compositeNode = buildKinNode(compositeKin);
    composite = {
      partnerDate,
      partnerName: p2.name?.trim() || '乙方',
      partnerKin,
      ...(partnerNatalKinCandidates ? { partnerNatalKinCandidates } : {}),
      partnerFullName: partnerNode.fullName,
      compositeKin,
      compositeNode,
      relationshipHints: analyzeCompositeRelation(destiny, partnerNode, compositeNode),
    };
  }

  const guidePart =
    guide.seal.id === destiny.seal.id
      ? '我被我双倍的自身力量所指引。'
      : `我被「${oracle.guide.seal.powerZh}」（${oracle.guide.seal.nameZh}）的力量所指引。`;
  const affirmationZh =
    `为了「${destiny.seal.actionZh}」而「${destiny.tone.actionZh}」，${destiny.tone.essenceZh}「${destiny.seal.essenceZh}」。` +
    `我以「${destiny.tone.nameZh}」音调的「${destiny.tone.powerZh}」，封印「${destiny.seal.powerZh}」的输入与转化。${guidePart}` +
    (isGap ? ' 我是星系激活门（GAP），请进入我。' : '');

  return {
    input: cleanInput,
    mode: composite ? ('synastry' as const) : ('single' as const),
    person1Name: p1.name?.trim() || '命主',
    inputDate: formattedDate,
    kin,
    ...(natalKinCandidates ? { natalKinCandidates } : {}),
    seal: destiny.seal,
    tone: destiny.tone,
    fullName: destiny.fullName,
    fullNameAlt: destiny.fullNameAlt,
    fullNameEn: destiny.fullNameEn,
    isGap,
    isMysticColumn,
    isLeapDay,
    hunabKuNote: isLeapDay
      ? legacyNatal
        ? `0.0 Hunab Ku 闰日：按照 Dreamspell 规则不递增 Kin，保持前一日（2月28日）参考印记 Kin ${kin}（${destiny.fullName}）`
        : natalKinCandidates
          ? `0.0 Hunab Ku 闰日，出生时刻未知。当地正午前取 Kin ${natalKinCandidates[0].kin}，正午起取 Kin ${natalKinCandidates[1].kin}。以下衍生结果以正午前候选为参考。`
          : `0.0 Hunab Ku 闰日，按当地出生钟点取${p1.hour! < 12 ? '二月二十八日' : '三月一日'}的本命印记 Kin ${kin}。`
      : null,
    wavespell,
    oracle,
    thirteenMoon,
    castle,
    earthFamilyZh: getEarthFamilyZh(destiny.seal.id),
    composite,
    personalYear,
    dailyTransit,
    affirmationZh,
    limitations: [
      '采用 Dreamspell 13月亮共时历与 260 卓尔金周期（1987-07-26 = Kin 34 锚点，2月29日 0.0 Hunab Ku 不递增 Kin），非传统古典长历法（Long Count）。',
    ],
  };
}

export type MayaData = ReturnType<typeof calculateMayaData>;

function formatPersonalMayaYear(personalYear: ReturnType<typeof calculatePersonalMayaYear>) {
  if (personalYear.status === 'before_birth') return '【个人流年与五十二年四城堡】\n目标日期早于出生日期，个人流年尚未开始。';
  const { cycle, anchorDate } = personalYear;
  const { destiny, guide, analog, antipode, occult } = personalYear.oracle;
  const annualOracleText = [
    ['主印记', destiny], ['指引', guide], ['支持', analog], ['挑战', antipode], ['隐藏推动', occult],
  ] as const;
  return `【个人流年与五十二年四城堡】\n- 生日换年：${anchorDate.year} 年 ${anchorDate.month} 月 ${anchorDate.day} 日${personalYear.isHunabKuBirth ? '（二月二十九日出生按二月二十八日换年）' : ''}。流年印记 ${personalYear.personalYearKin} · ${personalYear.node.fullName}。\n- ${cycle.castleName} · ${cycle.castleTheme}，城堡十三年波符第 ${cycle.yearInWavespell13} 年${cycle.isGalacticReturnYear ? '，银河回归年' : ''}。流年印记所属波符为${personalYear.wavespellSeal.nameZh}波符。\n- 流年五方神谕：${annualOracleText.map(([label, node]) => `${label} ${node.kin} ${node.fullName}`).join('｜')}`;
}

export function renderMayaPrompt(data: MayaData, question: string, options?: Input['prompt']) {
  const schoolSection = formatSchoolGuidance(options?.schools, MAYA_SCHOOL_LABELS, {
    heading: '解读流派',
    basisLabel: '历法依据',
  });
  const digestLines = buildMethodSituationDigest('maya', data, question);

  const { personalYear, dailyTransit } = data;
  const annualSection = personalYear ? formatPersonalMayaYear(personalYear) : '';
  const transitSection = dailyTransit
    ? `【每日过境合盘】\n- ${dailyTransit.date}${dailyTransit.isHunabKuDay ? '（闰日沿用二月二十八日印记）' : ''}，当日印记 ${dailyTransit.dayKin} ${dailyTransit.dayNode.fullName}，与本命合成印记 ${dailyTransit.compositeKin} ${dailyTransit.compositeNode.fullName}。\n- 十三月亮历流年主印记：${dailyTransit.yearBearerStartYear} 年七月二十六日起，印记 ${dailyTransit.yearBearerKin} ${dailyTransit.yearBearerName}。`
    : '';
  const lines = [
    `【玛雅 Dreamspell 13月亮卓尔金历】\n${data.person1Name} · 公历 ${data.inputDate}${data.isLeapDay ? '（0.0 Hunab Ku 闰日）' : ''}`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【主印记与 13 月亮定位】\n- 主印记（Destiny）：${data.natalKinCandidates ? '午前候选 ' : ''}Kin ${data.kin} · ${data.fullName}（${data.fullNameAlt} / ${data.fullNameEn}）\n  · 太阳图腾：#${data.seal.id} ${data.seal.nameZh}（${data.seal.mayaName} · 方位：${data.seal.directionZh} · 关键词：${data.seal.keywords.join('、')}）\n  · 银河音调：#${data.tone.id} ${data.tone.nameZh}（${data.tone.nameEn} · 关键词：${data.tone.keywords.join('、')}）\n- 特殊标记：${data.isGap ? '★ 星系激活门（GAP/黑Kin）' : '常规 Kin'}${data.isMysticColumn ? ' ｜ 中央神秘脊柱' : ''}\n- 所在波符：${data.wavespell.nameZh}（Kin ${data.wavespell.startKin}~${data.wavespell.endKin}），第 ${data.wavespell.day}/13 天\n- 所属城堡：${data.castle.nameZh}（${data.castle.courtZh} · ${data.castle.themeZh}）\n- 13月亮历：${data.thirteenMoon.labelZh}（流年主印记：Kin ${data.thirteenMoon.yearBearerKin} ${data.thirteenMoon.yearBearerName}）\n- 地球家族：${data.earthFamilyZh}`,
    `【五方神谕（Oracle）】\n- 指引（Guide）：Kin ${data.oracle.guide.kin} ${data.oracle.guide.fullName}\n- 支持（Analog）：Kin ${data.oracle.analog.kin} ${data.oracle.analog.fullName}\n- 挑战（Antipode）：Kin ${data.oracle.antipode.kin} ${data.oracle.antipode.fullName}\n- 隐藏推动（Occult）：Kin ${data.oracle.occult.kin} ${data.oracle.occult.fullName}\n- 共时祈祷词：${data.affirmationZh}${data.hunabKuNote ? `\n- 闰日说明：${data.hunabKuNote}` : ''}`,
    data.composite
      ? `【双人合盘 Kin】\n- ${data.composite.partnerName}（${data.composite.partnerDate}）：Kin ${data.composite.partnerKin} ${data.composite.partnerFullName}${data.composite.partnerNatalKinCandidates ? `（闰日出生时刻未知，正午前候选 Kin ${data.composite.partnerNatalKinCandidates[0].kin}，正午起候选 Kin ${data.composite.partnerNatalKinCandidates[1].kin}。合盘暂用正午前候选。）` : ''}\n- 合盘印记：Kin ${data.composite.compositeKin} ${data.composite.compositeNode.fullName}\n- 合盘关系特征：${data.composite.relationshipHints.join('；')}`
      : '',
    annualSection,
    transitSection,
    schoolSection,
    `【任务】\n严格依据上方实算 Kin、波符、五方神谕及合盘印记特征回答问题；不混入八字、紫微或西洋星座术语，不做宿命恐吓。`,
    `【限制】\n${data.limitations.join('\n')}`,
    `【问题】\n${question}`,
  ].filter(Boolean);

  return { text: lines.join('\n\n') };
}

export async function maya(input: Input, now?: string) {
  const ref = now ?? input.currentTime;
  const data = calculateMayaData(input, ref);
  return {
    data,
    summary: {
      title: data.composite ? '玛雅合盘 Kin' : '玛雅卓尔金 Kin',
      lines: [
        data.natalKinCandidates ? `闰日本命候选 Kin ${data.natalKinCandidates[0].kin}／Kin ${data.natalKinCandidates[1].kin}`
          : `Kin ${data.kin} · ${data.fullName}（${data.wavespell.nameZh} 第${data.wavespell.day}天）`,
        data.composite
          ? `合盘：Kin ${data.composite.compositeKin} ${data.composite.compositeNode.fullName}`
          : `${data.thirteenMoon.labelZh}`,
      ],
    },
    prompt: renderMayaPrompt(data, input.question, input.prompt),
  };
}

export function matchesSavedMayaData(data: unknown, source: Source, expected: MayaData): boolean {
  const saved = data as Partial<MayaData> | null;
  const legacy = !source.targetDate && !saved?.dailyTransit && !saved?.personalYear;
  const comparable = legacy ? { ...expected, personalYear: undefined, dailyTransit: undefined } : expected;
  if (sameJsonValue(data, comparable, 1e-9)) return true;
  const oldAnnual = buildPersonalMayaYear(source.person1, expected.kin, expected.dailyTransit.targetDate);
  return sameJsonValue(data, { ...expected, personalYear: oldAnnual }, 1e-9);
}

export async function promptForSavedMaya(
  data: unknown,
  source: Source,
  question: string,
  options?: Input['prompt'],
  savedCurrentTime?: string,
) {
  const parsedTime = savedCurrentTime ? Date.parse(savedCurrentTime) : Number.NaN;
  const defaultDate = Number.isFinite(parsedTime) ? savedCurrentTime : undefined;
  const expected = calculateMayaData(source, defaultDate);
  if (!matchesSavedMayaData(data, source, expected) &&
      !matchesSavedMayaData(data, source, calculateMayaData(source, defaultDate, true)) &&
      !([source.person1, source.person2].some((person) => person?.month === 2 && person.day === 29 && person.hour === undefined) &&
        [false, true].some((legacyTiming) => matchesSavedMayaData(data, source, calculateMayaData(source, defaultDate, legacyTiming, true))))) {
    throw new Error('玛雅历盘面与保存的资料不一致。');
  }
  return renderMayaPrompt(expected, question, options ?? source.prompt);
}
