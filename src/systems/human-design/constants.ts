// src/systems/human-design/constants.ts
// 纯 ESM + 零外部依赖，兼容 Node.js 与 Cloudflare Workers

export type CenterId =
  | 'head'
  | 'ajna'
  | 'throat'
  | 'g'
  | 'heart'
  | 'sacral'
  | 'spleen'
  | 'solarPlexus'
  | 'root';

export type HumanDesignTypeId =
  | 'manifestor'
  | 'generator'
  | 'manifestingGenerator'
  | 'projector'
  | 'reflector';

export type InnerAuthorityId =
  | 'emotional'
  | 'sacral'
  | 'splenic'
  | 'egoManifested'
  | 'egoProjected'
  | 'selfProjected'
  | 'mental'
  | 'lunar';

export type DefinitionId =
  | 'none'
  | 'single'
  | 'split'
  | 'tripleSplit'
  | 'quadrupleSplit';

export type QuarterId = 'initiation' | 'civilization' | 'duality' | 'mutation';

export type CircuitGroupId = 'individual' | 'collective' | 'tribal' | 'integration';

export type SubCircuitId =
  | 'knowing'
  | 'centering'
  | 'integration'
  | 'understanding'
  | 'sensing'
  | 'ego'
  | 'defense';

export type CrossAngleId = 'rightAngle' | 'juxtaposition' | 'leftAngle';

export type ProfileCode =
  | '1/3'
  | '1/4'
  | '2/4'
  | '2/5'
  | '3/5'
  | '3/6'
  | '4/6'
  | '4/1'
  | '5/1'
  | '5/2'
  | '6/2'
  | '6/3';

export type HdBodyKey =
  | 'sun'
  | 'earth'
  | 'north_node'
  | 'south_node'
  | 'moon'
  | 'mercury'
  | 'venus'
  | 'mars'
  | 'jupiter'
  | 'saturn'
  | 'uranus'
  | 'neptune'
  | 'pluto';

export const RAVE_MANDALA_START_DEG = 302.0; // 水瓶座 02°00'00" (Gate 41 Line 1 起点)
export const GATE_WIDTH_DEG = 5.625;         // 360 / 64 = 5°37'30"
export const LINE_WIDTH_DEG = 0.9375;        // 5.625 / 6 = 56'15"
export const COLOR_WIDTH_DEG = 0.15625;      // 0.9375 / 6
export const TONE_WIDTH_DEG = 0.15625 / 6;   // ~0.0260416667°
export const BASE_WIDTH_DEG = TONE_WIDTH_DEG / 5;

function deepFreeze<T extends object>(value: T): T {
  for (const child of Object.values(value)) {
    if (child !== null && typeof child === 'object') deepFreeze(child);
  }
  return Object.freeze(value);
}

/**
 * Rave Mandala 64 闸门精确黄经顺序（自 302.0° 起逆时针/黄道递增方向）
 */
export const RAVE_MANDALA_ORDER: readonly number[] = Object.freeze([
  41, 19, 13, 49, 30, 55, 37, 63, 22, 36, 25, 17, 21, 51, 42, 3,
  27, 24, 2, 23, 8, 20, 16, 35, 45, 12, 15, 52, 39, 53, 62, 56,
  31, 33, 7, 4, 29, 59, 40, 64, 47, 6, 46, 18, 48, 57, 32, 50,
  28, 44, 1, 43, 14, 34, 9, 5, 26, 11, 10, 58, 38, 54, 61, 60,
]);

export const PLANET_ORDER: readonly HdBodyKey[] = Object.freeze([
  'sun',
  'earth',
  'north_node',
  'south_node',
  'moon',
  'mercury',
  'venus',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
  'pluto',
]);

export const PLANET_META: Record<
  HdBodyKey,
  { symbol: string; nameZh: string; nameEn: string }
> = {
  sun: { symbol: '☉', nameZh: '太阳', nameEn: 'Sun' },
  earth: { symbol: '⊕', nameZh: '地球', nameEn: 'Earth' },
  north_node: { symbol: '☊', nameZh: '北交点', nameEn: 'North Node' },
  south_node: { symbol: '☋', nameZh: '南交点', nameEn: 'South Node' },
  moon: { symbol: '☽', nameZh: '月亮', nameEn: 'Moon' },
  mercury: { symbol: '☿', nameZh: '水星', nameEn: 'Mercury' },
  venus: { symbol: '♀', nameZh: '金星', nameEn: 'Venus' },
  mars: { symbol: '♂', nameZh: '火星', nameEn: 'Mars' },
  jupiter: { symbol: '♃', nameZh: '木星', nameEn: 'Jupiter' },
  saturn: { symbol: '♄', nameZh: '土星', nameEn: 'Saturn' },
  uranus: { symbol: '♅', nameZh: '天王星', nameEn: 'Uranus' },
  neptune: { symbol: '♆', nameZh: '海王星', nameEn: 'Neptune' },
  pluto: { symbol: '♇', nameZh: '冥王星', nameEn: 'Pluto' },
};

export interface CenterMeta {
  id: CenterId;
  nameZh: string;
  nameEn: string;
  isMotor: boolean;
  isAwareness: boolean;
  isPressure: boolean;
  shape: 'triangle-up' | 'triangle-down' | 'triangle-left' | 'triangle-right' | 'square' | 'diamond';
  /** SVG 400x560 画布推荐中心坐标 */
  svg: { x: number; y: number; r: number };
  definedThemeZh: string;
  undefinedThemeZh: string;
}

export const MOTOR_CENTERS: ReadonlySet<CenterId> = new Set<CenterId>([
  'sacral',
  'heart',
  'solarPlexus',
  'root',
]);

export const CENTERS_META: Record<CenterId, CenterMeta> = {
  head: {
    id: 'head',
    nameZh: '头顶中心',
    nameEn: 'Head',
    isMotor: false,
    isAwareness: false,
    isPressure: true,
    shape: 'triangle-up',
    svg: { x: 200, y: 46, r: 28 },
    definedThemeZh: '固定灵感来源与心智启发压力',
    undefinedThemeZh: '接收外界灵感，容易思虑他人问题',
  },
  ajna: {
    id: 'ajna',
    nameZh: '逻辑中心（阿贾那）',
    nameEn: 'Ajna',
    isMotor: false,
    isAwareness: true,
    isPressure: false,
    shape: 'triangle-down',
    svg: { x: 200, y: 118, r: 28 },
    definedThemeZh: '固定思维模式与概念加工方式',
    undefinedThemeZh: '开放心智视角，避免强迫自己必须确定',
  },
  throat: {
    id: 'throat',
    nameZh: '喉咙中心',
    nameEn: 'Throat',
    isMotor: false,
    isAwareness: false,
    isPressure: false,
    shape: 'square',
    svg: { x: 200, y: 196, r: 28 },
    definedThemeZh: '稳定表达、显化与发声出口',
    undefinedThemeZh: '等待回应或邀请再发声，避免抢话吸引注意',
  },
  g: {
    id: 'g',
    nameZh: 'G 中心（自我/方向）',
    nameEn: 'G Center',
    isMotor: false,
    isAwareness: false,
    isPressure: false,
    shape: 'diamond',
    svg: { x: 200, y: 286, r: 32 },
    definedThemeZh: '内在身份认同、爱与人生方向感稳定',
    undefinedThemeZh: '随环境与人群变色，选对场所与伴侣极关键',
  },
  heart: {
    id: 'heart',
    nameZh: '意志力中心（心中心）',
    nameEn: 'Heart / Ego',
    isMotor: true,
    isAwareness: false,
    isPressure: false,
    shape: 'triangle-right',
    svg: { x: 274, y: 318, r: 24 },
    definedThemeZh: '有持续兑现承诺的意志力与物质驱动力',
    undefinedThemeZh: '无需向任何人证明自己，谨慎轻易许诺',
  },
  sacral: {
    id: 'sacral',
    nameZh: '荐骨中心',
    nameEn: 'Sacral',
    isMotor: true,
    isAwareness: false,
    isPressure: false,
    shape: 'square',
    svg: { x: 200, y: 406, r: 28 },
    definedThemeZh: '持续生命力与创造力引擎，靠荐骨回应做决定',
    undefinedThemeZh: '非持续体力型，工作需见好就收、充分独处休息',
  },
  spleen: {
    id: 'spleen',
    nameZh: '直觉中心（脾中心）',
    nameEn: 'Spleen',
    isMotor: false,
    isAwareness: true,
    isPressure: false,
    shape: 'triangle-right',
    svg: { x: 78, y: 392, r: 28 },
    definedThemeZh: '当下生存直觉、免疫警觉与瞬间洞见稳定',
    undefinedThemeZh: '容易抓着不健康的人事物不放，需学习放手',
  },
  solarPlexus: {
    id: 'solarPlexus',
    nameZh: '情绪中心（太阳神经丛）',
    nameEn: 'Solar Plexus',
    isMotor: true,
    isAwareness: true,
    isPressure: false,
    shape: 'triangle-left',
    svg: { x: 322, y: 392, r: 28 },
    definedThemeZh: '自带周期性情绪波，重大决定切忌冲动',
    undefinedThemeZh: '极易吸收放大他人情绪，保持情绪边界与客观',
  },
  root: {
    id: 'root',
    nameZh: '根部中心',
    nameEn: 'Root',
    isMotor: true,
    isAwareness: false,
    isPressure: true,
    shape: 'square',
    svg: { x: 200, y: 494, r: 28 },
    definedThemeZh: '内在肾上腺素驱动力与抗压节奏稳定',
    undefinedThemeZh: '容易被外界催促，总想赶快做完以摆脱压力',
  },
};

export interface GateMeta {
  gate: number;
  center: CenterId;
  hexagramZh: string;
  nameZh: string;
  nameEn: string;
  keywordZh: string;
  quarter: QuarterId;
}

export const GATES_META = deepFreeze<Record<number, GateMeta>>({
  1: { gate: 1, center: 'g', hexagramZh: '乾为天', nameZh: '自我表达之门', nameEn: 'Self-Expression', keywordZh: '独特创造、独立表达', quarter: 'mutation' },
  2: { gate: 2, center: 'g', hexagramZh: '坤为地', nameZh: '方向之门', nameEn: 'Direction of the Self', keywordZh: '内在磁极、顺势引导', quarter: 'civilization' },
  3: { gate: 3, center: 'sacral', hexagramZh: '水雷屯', nameZh: '秩序之门', nameEn: 'Ordering', keywordZh: '始生之难、突破混沌', quarter: 'initiation' },
  4: { gate: 4, center: 'ajna', hexagramZh: '山水蒙', nameZh: '公式化之门', nameEn: 'Formulization', keywordZh: '逻辑推演、寻找答案', quarter: 'duality' },
  5: { gate: 5, center: 'sacral', hexagramZh: '水天需', nameZh: '固定韵律之门', nameEn: 'Fixed Rhythms', keywordZh: '自然节律、耐心等待', quarter: 'mutation' },
  6: { gate: 6, center: 'solarPlexus', hexagramZh: '天水讼', nameZh: '摩擦之门', nameEn: 'Friction', keywordZh: '情绪边界、亲密筛选', quarter: 'duality' },
  7: { gate: 7, center: 'g', hexagramZh: '地水师', nameZh: '自我角色之门', nameEn: 'Role of the Self', keywordZh: '统御方向、群体领航', quarter: 'duality' },
  8: { gate: 8, center: 'throat', hexagramZh: '水地比', nameZh: '贡献之门', nameEn: 'Contribution', keywordZh: '凝聚众人、示范发声', quarter: 'civilization' },
  9: { gate: 9, center: 'sacral', hexagramZh: '风天小畜', nameZh: '专注细节之门', nameEn: 'Focus', keywordZh: '聚焦微处、耐心深耕', quarter: 'mutation' },
  10: { gate: 10, center: 'g', hexagramZh: '天泽履', nameZh: '自我行为之门', nameEn: 'Behavior of the Self', keywordZh: '真实自爱、做自己', quarter: 'mutation' },
  11: { gate: 11, center: 'ajna', hexagramZh: '地天泰', nameZh: '点子之门', nameEn: 'Ideas', keywordZh: '意念汇流、灵感构想', quarter: 'mutation' },
  12: { gate: 12, center: 'throat', hexagramZh: '天地否', nameZh: '谨慎之门', nameEn: 'Caution', keywordZh: '情绪停顿、择时而语', quarter: 'civilization' },
  13: { gate: 13, center: 'g', hexagramZh: '天火同人', nameZh: '倾听者之门', nameEn: 'The Listener', keywordZh: '承载秘密、经验见证', quarter: 'initiation' },
  14: { gate: 14, center: 'sacral', hexagramZh: '火天大有', nameZh: '强力技能之门', nameEn: 'Power Skills', keywordZh: '资源赋能、丰盛引擎', quarter: 'mutation' },
  15: { gate: 15, center: 'g', hexagramZh: '地山谦', nameZh: '极端与谦逊之门', nameEn: 'Extremes', keywordZh: '包容万象、极端节律', quarter: 'civilization' },
  16: { gate: 16, center: 'throat', hexagramZh: '雷地豫', nameZh: '技能与热忱之门', nameEn: 'Skills', keywordZh: '反复精进、热忱才华', quarter: 'civilization' },
  17: { gate: 17, center: 'ajna', hexagramZh: '泽雷随', nameZh: '意见之门', nameEn: 'Opinions', keywordZh: '模式预判、逻辑观点', quarter: 'initiation' },
  18: { gate: 18, center: 'spleen', hexagramZh: '山风蛊', nameZh: '修正之门', nameEn: 'Correction', keywordZh: '洞察瑕疵、完善体系', quarter: 'duality' },
  19: { gate: 19, center: 'root', hexagramZh: '地泽临', nameZh: '需求之门', nameEn: 'Wanting', keywordZh: '部落感知、敏感共鸣', quarter: 'mutation' },
  20: { gate: 20, center: 'throat', hexagramZh: '风地观', nameZh: '当下之门', nameEn: 'The Now', keywordZh: '即时觉察、当下发声', quarter: 'civilization' },
  21: { gate: 21, center: 'heart', hexagramZh: '火雷噬嗑', nameZh: '掌控猎手之门', nameEn: 'The Hunter', keywordZh: '资源主权、独立掌舵', quarter: 'initiation' },
  22: { gate: 22, center: 'solarPlexus', hexagramZh: '山火贲', nameZh: '优雅开放之门', nameEn: 'Openness', keywordZh: '情绪魅力、优雅倾听', quarter: 'initiation' },
  23: { gate: 23, center: 'throat', hexagramZh: '山地剥', nameZh: '同化表达之门', nameEn: 'Assimilation', keywordZh: '简明拆解、洞见转化', quarter: 'civilization' },
  24: { gate: 24, center: 'ajna', hexagramZh: '地雷复', nameZh: '合理化之门', nameEn: 'Rationalization', keywordZh: '反刍沉思、顿悟回归', quarter: 'initiation' },
  25: { gate: 25, center: 'g', hexagramZh: '天雷无妄', nameZh: '自我灵性之门', nameEn: 'Spirit of the Self', keywordZh: '无条件之爱、纯真接纳', quarter: 'initiation' },
  26: { gate: 26, center: 'heart', hexagramZh: '山天大畜', nameZh: '利己说服之门', nameEn: 'The Egoist', keywordZh: '高阶谈判、善用精力', quarter: 'mutation' },
  27: { gate: 27, center: 'sacral', hexagramZh: '山雷颐', nameZh: '滋养照顾之门', nameEn: 'Caring', keywordZh: '滋养他人、先顾好自己', quarter: 'initiation' },
  28: { gate: 28, center: 'spleen', hexagramZh: '泽风大过', nameZh: '冒险玩家之门', nameEn: 'The Game Player', keywordZh: '追寻意义、无畏挑战', quarter: 'duality' },
  29: { gate: 29, center: 'sacral', hexagramZh: '坎为水', nameZh: '深渊承诺之门', nameEn: 'The Abysmal', keywordZh: '说“是”的承诺、全情投入', quarter: 'duality' },
  30: { gate: 30, center: 'solarPlexus', hexagramZh: '离为火', nameZh: '渴望感受之门', nameEn: 'Feelings', keywordZh: '热烈憧憬、体验宿命', quarter: 'initiation' },
  31: { gate: 31, center: 'throat', hexagramZh: '泽山咸', nameZh: '影响力领袖之门', nameEn: 'Leading', keywordZh: '民主感召、为未来发声', quarter: 'civilization' },
  32: { gate: 32, center: 'spleen', hexagramZh: '雷风恒', nameZh: '延续之门', nameEn: 'Continuity', keywordZh: '嗅出价值、稳健转化', quarter: 'duality' },
  33: { gate: 33, center: 'throat', hexagramZh: '天山遁', nameZh: '隐私隐退之门', nameEn: 'Privacy', keywordZh: '抽离沉淀、提炼经验', quarter: 'civilization' },
  34: { gate: 34, center: 'sacral', hexagramZh: '雷天大壮', nameZh: '巨大力量之门', nameEn: 'Power', keywordZh: '纯粹动能、待机而发', quarter: 'mutation' },
  35: { gate: 35, center: 'throat', hexagramZh: '火地晋', nameZh: '改变与进步之门', nameEn: 'Change', keywordZh: '渴望新体验、经历共享', quarter: 'civilization' },
  36: { gate: 36, center: 'solarPlexus', hexagramZh: '地火明夷', nameZh: '危机历练之门', nameEn: 'Crisis', keywordZh: '风暴成长、情感成熟', quarter: 'initiation' },
  37: { gate: 37, center: 'solarPlexus', hexagramZh: '风火家人', nameZh: '友谊家族之门', nameEn: 'Friendship', keywordZh: '归属契约、温暖支持', quarter: 'initiation' },
  38: { gate: 38, center: 'root', hexagramZh: '火泽睽', nameZh: '战士抗争之门', nameEn: 'The Fighter', keywordZh: '为原则而战、拒绝盲从', quarter: 'mutation' },
  39: { gate: 39, center: 'root', hexagramZh: '水山蹇', nameZh: '挑衅激发之门', nameEn: 'Provocation', keywordZh: '拨动情绪、唤醒灵性', quarter: 'civilization' },
  40: { gate: 40, center: 'heart', hexagramZh: '雷水解', nameZh: '独处交付之门', nameEn: 'Aloneness', keywordZh: '工作与独处平衡、契约兑现', quarter: 'duality' },
  41: { gate: 41, center: 'root', hexagramZh: '山泽损', nameZh: '收缩幻想之门', nameEn: 'Contraction', keywordZh: '人类图起点、梦想种子', quarter: 'mutation' },
  42: { gate: 42, center: 'sacral', hexagramZh: '风雷益', nameZh: '增长完成之门', nameEn: 'Growth', keywordZh: '有始有终、周期收束', quarter: 'initiation' },
  43: { gate: 43, center: 'ajna', hexagramZh: '泽天夬', nameZh: '突破洞见之门', nameEn: 'Insight', keywordZh: '独创顿悟、静待倾听', quarter: 'mutation' },
  44: { gate: 44, center: 'spleen', hexagramZh: '天风姤', nameZh: '警觉本能之门', nameEn: 'Alertness', keywordZh: '识别过往模式、识人直觉', quarter: 'duality' },
  45: { gate: 45, center: 'throat', hexagramZh: '泽地萃', nameZh: '聚集王者之门', nameEn: 'The Gatherer', keywordZh: '统筹资源、部落领袖', quarter: 'civilization' },
  46: { gate: 46, center: 'g', hexagramZh: '地风升', nameZh: '身体觉知与决心之门', nameEn: 'Determination of the Self', keywordZh: '热爱身体、顺缘而遇', quarter: 'duality' },
  47: { gate: 47, center: 'ajna', hexagramZh: '泽水困', nameZh: '领悟实现之门', nameEn: 'Realization', keywordZh: '重构过往、豁然开朗', quarter: 'duality' },
  48: { gate: 48, center: 'spleen', hexagramZh: '水风井', nameZh: '深度之门', nameEn: 'Depth', keywordZh: '潜能储备、直觉技艺', quarter: 'duality' },
  49: { gate: 49, center: 'solarPlexus', hexagramZh: '泽火革', nameZh: '原则变革之门', nameEn: 'Principles', keywordZh: '革故鼎新、契约底线', quarter: 'initiation' },
  50: { gate: 50, center: 'spleen', hexagramZh: '火风鼎', nameZh: '价值观之门', nameEn: 'Values', keywordZh: '守护伦理、责任担当', quarter: 'duality' },
  51: { gate: 51, center: 'heart', hexagramZh: '震为雷', nameZh: '震撼觉醒之门', nameEn: 'Shock', keywordZh: '竞逐突破、唤醒勇气', quarter: 'initiation' },
  52: { gate: 52, center: 'root', hexagramZh: '艮为山', nameZh: '静止之门', nameEn: 'Stillness', keywordZh: '定静蓄力、沉着观局', quarter: 'civilization' },
  53: { gate: 53, center: 'root', hexagramZh: '风山渐', nameZh: '开始之门', nameEn: 'Beginnings', keywordZh: '循序渐进、开启新局', quarter: 'civilization' },
  54: { gate: 54, center: 'root', hexagramZh: '雷泽归妹', nameZh: '野心驱动之门', nameEn: 'Drive', keywordZh: '向上攀升、物质转化', quarter: 'mutation' },
  55: { gate: 55, center: 'solarPlexus', hexagramZh: '雷火丰', nameZh: '丰盛灵性之门', nameEn: 'Spirit', keywordZh: '情绪起伏、心灵丰盈', quarter: 'initiation' },
  56: { gate: 56, center: 'throat', hexagramZh: '火山旅', nameZh: '刺激故事之门', nameEn: 'Stimulation', keywordZh: '阅历叙事、启发众生', quarter: 'civilization' },
  57: { gate: 57, center: 'spleen', hexagramZh: '巽为风', nameZh: '直觉清晰之门', nameEn: 'Intuitive Clarity', keywordZh: '穿透当下、敏锐预感', quarter: 'duality' },
  58: { gate: 58, center: 'root', hexagramZh: '兑为泽', nameZh: '生命活力之门', nameEn: 'Vitality', keywordZh: '喜悦改良、热忱驱动', quarter: 'mutation' },
  59: { gate: 59, center: 'sacral', hexagramZh: '风水涣', nameZh: '亲密破冰之门', nameEn: 'Sexuality', keywordZh: '消融隔阂、深层连结', quarter: 'duality' },
  60: { gate: 60, center: 'root', hexagramZh: '水泽节', nameZh: '接纳限制之门', nameEn: 'Acceptance', keywordZh: '在框架内孕育突变', quarter: 'mutation' },
  61: { gate: 61, center: 'head', hexagramZh: '风泽中孚', nameZh: '神秘内在真理之门', nameEn: 'Mystery', keywordZh: '追问未知、灵性求索', quarter: 'mutation' },
  62: { gate: 62, center: 'throat', hexagramZh: '雷山小过', nameZh: '细节表达之门', nameEn: 'Details', keywordZh: '事实条理、精准命名', quarter: 'civilization' },
  63: { gate: 63, center: 'head', hexagramZh: '水火既济', nameZh: '怀疑求证之门', nameEn: 'Doubt', keywordZh: '质疑检验、防范风险', quarter: 'initiation' },
  64: { gate: 64, center: 'head', hexagramZh: '火水未济', nameZh: '困惑灵感之门', nameEn: 'Confusion', keywordZh: '图像回放、悬而待悟', quarter: 'duality' },
});

export interface ChannelMeta {
  id: string; // 统一按小号在前: "1-8"
  gates: readonly [number, number];
  centers: readonly [CenterId, CenterId];
  nameEn: string;
  nameZh: string;
  circuitGroup: CircuitGroupId;
  subCircuit: SubCircuitId;
}

export const CHANNELS: readonly ChannelMeta[] = deepFreeze<ChannelMeta[]>([
  // Head <-> Ajna (3)
  { id: '47-64', gates: [47, 64], centers: ['ajna', 'head'], nameEn: 'Abstraction', nameZh: '抽象通道（困惑与领悟）', circuitGroup: 'collective', subCircuit: 'sensing' },
  { id: '24-61', gates: [24, 61], centers: ['ajna', 'head'], nameEn: 'Awareness', nameZh: '察觉通道（思想者）', circuitGroup: 'individual', subCircuit: 'knowing' },
  { id: '4-63', gates: [4, 63], centers: ['ajna', 'head'], nameEn: 'Logic', nameZh: '逻辑通道（怀疑与求证）', circuitGroup: 'collective', subCircuit: 'understanding' },

  // Ajna <-> Throat (3)
  { id: '17-62', gates: [17, 62], centers: ['ajna', 'throat'], nameEn: 'Acceptance', nameZh: '组织通道（观点与细节）', circuitGroup: 'collective', subCircuit: 'understanding' },
  { id: '23-43', gates: [23, 43], centers: ['throat', 'ajna'], nameEn: 'Structuring', nameZh: '架构通道（天才与异端）', circuitGroup: 'individual', subCircuit: 'knowing' },
  { id: '11-56', gates: [11, 56], centers: ['ajna', 'throat'], nameEn: 'Curiosity', nameZh: '好奇通道（探寻与叙事）', circuitGroup: 'collective', subCircuit: 'sensing' },

  // Throat <-> G (4)
  { id: '7-31', gates: [7, 31], centers: ['g', 'throat'], nameEn: 'The Alpha', nameZh: '领袖通道（阿尔法）', circuitGroup: 'collective', subCircuit: 'understanding' },
  { id: '1-8', gates: [1, 8], centers: ['g', 'throat'], nameEn: 'Inspiration', nameZh: '灵感通道（创意楷模）', circuitGroup: 'individual', subCircuit: 'knowing' },
  { id: '13-33', gates: [13, 33], centers: ['g', 'throat'], nameEn: 'The Prodigal', nameZh: '浪子通道（见证与讲述）', circuitGroup: 'collective', subCircuit: 'sensing' },
  { id: '10-20', gates: [10, 20], centers: ['g', 'throat'], nameEn: 'Awakening', nameZh: '觉醒通道（活在当下）', circuitGroup: 'integration', subCircuit: 'integration' },

  // Throat <-> Heart (1)
  { id: '21-45', gates: [21, 45], centers: ['heart', 'throat'], nameEn: 'The Money Line', nameZh: '金钱线通道（物质主权）', circuitGroup: 'tribal', subCircuit: 'ego' },

  // Throat <-> Solar Plexus (2)
  { id: '12-22', gates: [12, 22], centers: ['throat', 'solarPlexus'], nameEn: 'Openness', nameZh: '开放通道（情绪社交）', circuitGroup: 'individual', subCircuit: 'knowing' },
  { id: '35-36', gates: [35, 36], centers: ['throat', 'solarPlexus'], nameEn: 'Transitoriness', nameZh: '无常通道（多面经验）', circuitGroup: 'collective', subCircuit: 'sensing' },

  // Throat <-> Spleen (2)
  { id: '16-48', gates: [16, 48], centers: ['throat', 'spleen'], nameEn: 'The Wavelength', nameZh: '波长通道（才华天赋）', circuitGroup: 'collective', subCircuit: 'understanding' },
  { id: '20-57', gates: [20, 57], centers: ['throat', 'spleen'], nameEn: 'The Brainwave', nameZh: '脑波通道（直觉洞见）', circuitGroup: 'individual', subCircuit: 'knowing' },

  // Throat <-> Sacral (1)
  { id: '20-34', gates: [20, 34], centers: ['throat', 'sacral'], nameEn: 'Charisma', nameZh: '魅力通道（忙碌行动）', circuitGroup: 'integration', subCircuit: 'integration' },

  // G <-> Heart (1)
  { id: '25-51', gates: [25, 51], centers: ['g', 'heart'], nameEn: 'Initiation', nameZh: '发起通道（无畏勇士）', circuitGroup: 'individual', subCircuit: 'centering' },

  // G <-> Spleen (1)
  { id: '10-57', gates: [10, 57], centers: ['g', 'spleen'], nameEn: 'Perfected Form', nameZh: '完美形式通道（生存美学）', circuitGroup: 'integration', subCircuit: 'integration' },

  // G <-> Sacral (4)
  { id: '5-15', gates: [5, 15], centers: ['sacral', 'g'], nameEn: 'Rhythm', nameZh: '韵律通道（自然节拍）', circuitGroup: 'collective', subCircuit: 'understanding' },
  { id: '2-14', gates: [2, 14], centers: ['g', 'sacral'], nameEn: 'The Beat', nameZh: '脉动通道（炼金钥匙）', circuitGroup: 'individual', subCircuit: 'knowing' },
  { id: '29-46', gates: [29, 46], centers: ['sacral', 'g'], nameEn: 'Discovery', nameZh: '探索通道（成败在于投入）', circuitGroup: 'collective', subCircuit: 'sensing' },
  { id: '10-34', gates: [10, 34], centers: ['g', 'sacral'], nameEn: 'Exploration', nameZh: '遵循信念通道（自我赋能）', circuitGroup: 'individual', subCircuit: 'centering' },

  // Heart <-> Spleen (1)
  { id: '26-44', gates: [26, 44], centers: ['heart', 'spleen'], nameEn: 'Surrender', nameZh: '臣服通道（传递者）', circuitGroup: 'tribal', subCircuit: 'ego' },

  // Heart <-> Solar Plexus (1)
  { id: '37-40', gates: [37, 40], centers: ['solarPlexus', 'heart'], nameEn: 'Community', nameZh: '社群通道（家族契约）', circuitGroup: 'tribal', subCircuit: 'ego' },

  // Sacral <-> Spleen (2)
  { id: '27-50', gates: [27, 50], centers: ['sacral', 'spleen'], nameEn: 'Preservation', nameZh: '保存通道（照顾与责任）', circuitGroup: 'tribal', subCircuit: 'defense' },
  { id: '34-57', gates: [34, 57], centers: ['sacral', 'spleen'], nameEn: 'Power', nameZh: '力量通道（直觉原型）', circuitGroup: 'integration', subCircuit: 'integration' },

  // Sacral <-> Solar Plexus (1)
  { id: '6-59', gates: [6, 59], centers: ['solarPlexus', 'sacral'], nameEn: 'Mating / Intimacy', nameZh: '亲密通道（繁殖与连结）', circuitGroup: 'tribal', subCircuit: 'defense' },

  // Sacral <-> Root (3)
  { id: '42-53', gates: [42, 53], centers: ['sacral', 'root'], nameEn: 'Maturation', nameZh: '成熟通道（循环完成）', circuitGroup: 'collective', subCircuit: 'sensing' },
  { id: '3-60', gates: [3, 60], centers: ['sacral', 'root'], nameEn: 'Mutation', nameZh: '突变通道（脉冲创新）', circuitGroup: 'individual', subCircuit: 'knowing' },
  { id: '9-52', gates: [9, 52], centers: ['sacral', 'root'], nameEn: 'Concentration', nameZh: '专注通道（定静聚焦）', circuitGroup: 'collective', subCircuit: 'understanding' },

  // Spleen <-> Root (3)
  { id: '18-58', gates: [18, 58], centers: ['spleen', 'root'], nameEn: 'Judgment', nameZh: '批判通道（改良追求）', circuitGroup: 'collective', subCircuit: 'understanding' },
  { id: '28-38', gates: [28, 38], centers: ['spleen', 'root'], nameEn: 'Struggle', nameZh: '挣扎通道（追寻生命意义）', circuitGroup: 'individual', subCircuit: 'knowing' },
  { id: '32-54', gates: [32, 54], centers: ['spleen', 'root'], nameEn: 'Transformation', nameZh: '蜕变通道（野心驱动）', circuitGroup: 'tribal', subCircuit: 'ego' },

  // Solar Plexus <-> Root (3)
  { id: '19-49', gates: [19, 49], centers: ['root', 'solarPlexus'], nameEn: 'Synthesis', nameZh: '综合通道（敏感与原则）', circuitGroup: 'tribal', subCircuit: 'ego' },
  { id: '39-55', gates: [39, 55], centers: ['root', 'solarPlexus'], nameEn: 'Emoting', nameZh: '情绪波动通道（灵性丰盛）', circuitGroup: 'individual', subCircuit: 'knowing' },
  { id: '30-41', gates: [30, 41], centers: ['solarPlexus', 'root'], nameEn: 'Recognition', nameZh: '梦想实现通道（渴望体验）', circuitGroup: 'collective', subCircuit: 'sensing' },
]);

export function copyChannelMeta<T extends ChannelMeta>(channel: T) {
  return {
    ...channel,
    gates: [...channel.gates] as [number, number],
    centers: [...channel.centers] as [CenterId, CenterId],
  };
}

export const TYPE_META: Record<
  HumanDesignTypeId,
  {
    nameZh: string;
    nameEn: string;
    strategyZh: string;
    strategyEn: string;
    signatureZh: string;
    notSelfZh: string;
    auraZh: string;
  }
> = {
  manifestor: {
    nameZh: '显示者',
    nameEn: 'Manifestor',
    strategyZh: '行动前告知（Inform）相关人员',
    strategyEn: 'To Inform',
    signatureZh: '平和（Peace）',
    notSelfZh: '愤怒（Anger）',
    auraZh: '封闭且具推力的能量场，适合独立发起新局',
  },
  generator: {
    nameZh: '生产者',
    nameEn: 'Generator',
    strategyZh: '等待回应（Wait to Respond），顺从荐骨声音',
    strategyEn: 'To Respond',
    signatureZh: '满足（Satisfaction）',
    notSelfZh: '挫败（Frustration）',
    auraZh: '开放且具磁吸力的包围式能量场，为所爱之事持久投入',
  },
  manifestingGenerator: {
    nameZh: '显示生产者',
    nameEn: 'Manifesting Generator',
    strategyZh: '先等待回应，决定投入后行动前告知',
    strategyEn: 'To Respond & Inform',
    signatureZh: '满足（Satisfaction）',
    notSelfZh: '挫败与愤怒（Frustration & Anger）',
    auraZh: '开放且高速多线并进的能量场，擅长找到捷径与跨界整合',
  },
  projector: {
    nameZh: '投射者',
    nameEn: 'Projector',
    strategyZh: '等待被看见与正式邀请（Wait for the Invitation）',
    strategyEn: 'Wait for the Invitation',
    signatureZh: '成功（Success）',
    notSelfZh: '苦涩（Bitterness）',
    auraZh: '聚焦穿透式能量场，天生善于洞悉他人与引导系统',
  },
  reflector: {
    nameZh: '反映者',
    nameEn: 'Reflector',
    strategyZh: '等待一个完整月亮周期（约 28~29 天）再做重大决定',
    strategyEn: 'Wait a Lunar Cycle',
    signatureZh: '惊喜（Surprise）',
    notSelfZh: '失望（Disappointment）',
    auraZh: '采样映照式能量场，敏锐折射群体与环境的真实状态',
  },
};

export const AUTHORITY_META: Record<
  InnerAuthorityId,
  { nameZh: string; nameEn: string; guidanceZh: string }
> = {
  emotional: {
    nameZh: '情绪权威（太阳神经丛）',
    nameEn: 'Emotional / Solar Plexus',
    guidanceZh: '切忌在情绪波峰或谷底当场拍板，等待穿越高低波后达到清晰度再决定。',
  },
  sacral: {
    nameZh: '荐骨权威',
    nameEn: 'Sacral',
    guidanceZh: '留意身体当下即时的「嗯哼（是）」或「嗯嗯（否）」腹腔回应，而非头脑利弊盘算。',
  },
  splenic: {
    nameZh: '直觉权威（脾中心）',
    nameEn: 'Splenic',
    guidanceZh: '信任只响一次的当下微弱警觉与生存直觉，它安静、瞬时、不讲逻辑理由。',
  },
  egoManifested: {
    nameZh: '意志力显示权威',
    nameEn: 'Ego Manifested',
    guidanceZh: '问自己「我是否真心想要并愿意为此付出意志力」，决定后告知他人。',
  },
  egoProjected: {
    nameZh: '意志力投射权威',
    nameEn: 'Ego Projected',
    guidanceZh: '在受到邀请的前提下，以自己真实的意志力与切身利益偏好为准，量力承诺。',
  },
  selfProjected: {
    nameZh: '自我投射权威',
    nameEn: 'Self-Projected',
    guidanceZh: '通过向信任的对象说出想法，在自己发声的回响里听出方向是否符合本心。',
  },
  mental: {
    nameZh: '无内在权威（心理/环境投射）',
    nameEn: 'Mental / Environmental',
    guidanceZh: '依靠外在正确环境与可信赖的共鸣对象（Sounding Board），在讨论回响中沉淀清晰。',
  },
  lunar: {
    nameZh: '月亮周期权威',
    nameEn: 'Lunar Cycle',
    guidanceZh: '重大抉择至少经历一个完整的 28~29 天月亮周期，边采样体验边与信任者对话。',
  },
};

export const DEFINITION_META: Record<
  DefinitionId,
  { nameZh: string; nameEn: string; noteZh: string }
> = {
  none: { nameZh: '无定义', nameEn: 'No Definition', noteZh: '九大中心全开放，高度随环境与行运变化（反映者专属）' },
  single: { nameZh: '一分人', nameEn: 'Single Definition', noteZh: '已定义中心全部连通成单一整体，内在决策信息流自足连贯' },
  split: { nameZh: '二分人', nameEn: 'Split Definition', noteZh: '已定义区域分为 2 块独立岛屿，常渴望透过他人或小闸门桥梁连接彼此' },
  tripleSplit: { nameZh: '三分人', nameEn: 'Triple Split Definition', noteZh: '已定义区域分为 3 块，适合置身公共流动人群中获取多维连结与缓冲' },
  quadrupleSplit: { nameZh: '四分人', nameEn: 'Quadruple Split Definition', noteZh: '已定义区域分为 4 块，内在议题丰富多元，重要决定宜给自己充足整全时间' },
};

export interface ProfileMeta {
  code: ProfileCode;
  nameZh: string;
  nameEn: string;
  angle: CrossAngleId;
  line1Zh: string;
  line2Zh: string;
}

export const PROFILES_META: Record<ProfileCode, ProfileMeta> = {
  '1/3': { code: '1/3', nameZh: '探究者 / 烈士（试错者）', nameEn: 'Investigator / Martyr', angle: 'rightAngle', line1Zh: '探究根基', line2Zh: '实践试错' },
  '1/4': { code: '1/4', nameZh: '探究者 / 机会主义者', nameEn: 'Investigator / Opportunist', angle: 'rightAngle', line1Zh: '探究根基', line2Zh: '人脉传播' },
  '2/4': { code: '2/4', nameZh: '隐士 / 机会主义者', nameEn: 'Hermit / Opportunist', angle: 'rightAngle', line1Zh: '天赋独处', line2Zh: '社群呼唤' },
  '2/5': { code: '2/5', nameZh: '隐士 / 异端者（拯救者）', nameEn: 'Hermit / Heretic', angle: 'rightAngle', line1Zh: '天赋独处', line2Zh: '投射解困' },
  '3/5': { code: '3/5', nameZh: '烈士（试错者）/ 异端者', nameEn: 'Martyr / Heretic', angle: 'rightAngle', line1Zh: '亲历试错', line2Zh: '实用破局' },
  '3/6': { code: '3/6', nameZh: '烈士（试错者）/ 人生楷模', nameEn: 'Martyr / Role Model', angle: 'rightAngle', line1Zh: '试错磨砺', line2Zh: '三阶成熟' },
  '4/6': { code: '4/6', nameZh: '机会主义者 / 人生楷模', nameEn: 'Opportunist / Role Model', angle: 'rightAngle', line1Zh: '圈层影响', line2Zh: '三阶典范' },
  '4/1': { code: '4/1', nameZh: '机会主义者 / 探究者', nameEn: 'Opportunist / Investigator', angle: 'juxtaposition', line1Zh: '圈层固定', line2Zh: '内在根基' },
  '5/1': { code: '5/1', nameZh: '异端者（拯救者）/ 探究者', nameEn: 'Heretic / Investigator', angle: 'leftAngle', line1Zh: '普世赋能', line2Zh: '实证底座' },
  '5/2': { code: '5/2', nameZh: '异端者（拯救者）/ 隐士', nameEn: 'Heretic / Hermit', angle: 'leftAngle', line1Zh: '投射破局', line2Zh: '天赋隐修' },
  '6/2': { code: '6/2', nameZh: '人生楷模 / 隐士', nameEn: 'Role Model / Hermit', angle: 'leftAngle', line1Zh: '客观典范', line2Zh: '天然本真' },
  '6/3': { code: '6/3', nameZh: '人生楷模 / 烈士（试错者）', nameEn: 'Role Model / Martyr', angle: 'leftAngle', line1Zh: '宏观测验', line2Zh: '终生探索' },
};

export interface GateCrossEntry {
  rightAngle: { en: string; zh: string };
  juxtaposition: { en: string; zh: string };
  leftAngle: { en: string; zh: string };
}

/**
 * 完整 64 闸门（按个性太阳闸门编号 1..64）对应的 192 轮回交叉名称映射表
 */
export const CROSSES_BY_SUN_GATE: Record<number, GateCrossEntry> = {
  1: {
    rightAngle: { en: 'Right Angle Cross of The Sphinx 4', zh: '右角度人面狮身交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Self-Expression', zh: '并列自我表达交叉' },
    leftAngle: { en: 'Left Angle Cross of Defiance 2', zh: '左角度反叛交叉 2' },
  },
  2: {
    rightAngle: { en: 'Right Angle Cross of The Sphinx 2', zh: '右角度人面狮身交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of The Driver', zh: '并列驾驭者交叉' },
    leftAngle: { en: 'Left Angle Cross of Defiance 1', zh: '左角度反叛交叉 1' },
  },
  3: {
    rightAngle: { en: 'Right Angle Cross of Laws 1', zh: '右角度律法交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Mutation', zh: '并列突变交叉' },
    leftAngle: { en: 'Left Angle Cross of Wishes 1', zh: '左角度愿望交叉 1' },
  },
  4: {
    rightAngle: { en: 'Right Angle Cross of Explanation 3', zh: '右角度解释交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Formulization', zh: '并列公式化交叉' },
    leftAngle: { en: 'Left Angle Cross of Revolution 2', zh: '左角度变革交叉 2' },
  },
  5: {
    rightAngle: { en: 'Right Angle Cross of Consciousness 4', zh: '右角度意识交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Habits', zh: '并列习惯交叉' },
    leftAngle: { en: 'Left Angle Cross of Separation 2', zh: '左角度分离交叉 2' },
  },
  6: {
    rightAngle: { en: 'Right Angle Cross of Eden 3', zh: '右角度伊甸园交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Conflict', zh: '并列冲突交叉' },
    leftAngle: { en: 'Left Angle Cross of The Plane 2', zh: '左角度层级交叉 2' },
  },
  7: {
    rightAngle: { en: 'Right Angle Cross of The Sphinx 3', zh: '右角度人面狮身交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Interaction', zh: '并列互动交叉' },
    leftAngle: { en: 'Left Angle Cross of Masks 2', zh: '左角度面具交叉 2' },
  },
  8: {
    rightAngle: { en: 'Right Angle Cross of Contagion 2', zh: '右角度感染力交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Contribution', zh: '并列贡献交叉' },
    leftAngle: { en: 'Left Angle Cross of Uncertainty 1', zh: '左角度不确定交叉 1' },
  },
  9: {
    rightAngle: { en: 'Right Angle Cross of Planning 4', zh: '右角度规划交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Focus', zh: '并列专注交叉' },
    leftAngle: { en: 'Left Angle Cross of Identification 2', zh: '左角度认同交叉 2' },
  },
  10: {
    rightAngle: { en: 'Right Angle Cross of The Vessel of Love 4', zh: '右角度爱之容器交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Behavior', zh: '并列行为交叉' },
    leftAngle: { en: 'Left Angle Cross of Prevention 2', zh: '左角度预防交叉 2' },
  },
  11: {
    rightAngle: { en: 'Right Angle Cross of Eden 4', zh: '右角度伊甸园交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Ideas', zh: '并列点子交叉' },
    leftAngle: { en: 'Left Angle Cross of Education 2', zh: '左角度教育交叉 2' },
  },
  12: {
    rightAngle: { en: 'Right Angle Cross of Eden 2', zh: '右角度伊甸园交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Articulation', zh: '并列清晰表达交叉' },
    leftAngle: { en: 'Left Angle Cross of Education 1', zh: '左角度教育交叉 1' },
  },
  13: {
    rightAngle: { en: 'Right Angle Cross of The Sphinx 1', zh: '右角度人面狮身交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Listening', zh: '并列倾听交叉' },
    leftAngle: { en: 'Left Angle Cross of Masks 1', zh: '左角度面具交叉 1' },
  },
  14: {
    rightAngle: { en: 'Right Angle Cross of Contagion 4', zh: '右角度感染力交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Empowering', zh: '并列赋能交叉' },
    leftAngle: { en: 'Left Angle Cross of Uncertainty 2', zh: '左角度不确定交叉 2' },
  },
  15: {
    rightAngle: { en: 'Right Angle Cross of The Vessel of Love 2', zh: '右角度爱之容器交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Extremes', zh: '并列极端交叉' },
    leftAngle: { en: 'Left Angle Cross of Prevention 1', zh: '左角度预防交叉 1' },
  },
  16: {
    rightAngle: { en: 'Right Angle Cross of Planning 2', zh: '右角度规划交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Experimentation', zh: '并列实验交叉' },
    leftAngle: { en: 'Left Angle Cross of Identification 1', zh: '左角度认同交叉 1' },
  },
  17: {
    rightAngle: { en: 'Right Angle Cross of Service 1', zh: '右角度服务交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Opinions', zh: '并列意见交叉' },
    leftAngle: { en: 'Left Angle Cross of Upheaval 1', zh: '左角度剧变交叉 1' },
  },
  18: {
    rightAngle: { en: 'Right Angle Cross of Service 3', zh: '右角度服务交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Correction', zh: '并列修正交叉' },
    leftAngle: { en: 'Left Angle Cross of Upheaval 2', zh: '左角度剧变交叉 2' },
  },
  19: {
    rightAngle: { en: 'Right Angle Cross of The Four Ways 4', zh: '右角度四方道路交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Need', zh: '并列需求交叉' },
    leftAngle: { en: 'Left Angle Cross of Refinement 2', zh: '左角度精炼交叉 2' },
  },
  20: {
    rightAngle: { en: 'Right Angle Cross of The Sleeping Phoenix 2', zh: '右角度沉睡凤凰交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of The Now', zh: '并列当下交叉' },
    leftAngle: { en: 'Left Angle Cross of Duality 1', zh: '左角度二元性交叉 1' },
  },
  21: {
    rightAngle: { en: 'Right Angle Cross of Tension 1', zh: '右角度张力交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Control', zh: '并列掌控交叉' },
    leftAngle: { en: 'Left Angle Cross of Endeavor 1', zh: '左角度努力交叉 1' },
  },
  22: {
    rightAngle: { en: 'Right Angle Cross of Rulership 1', zh: '右角度统治交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Grace', zh: '并列优雅交叉' },
    leftAngle: { en: 'Left Angle Cross of Informing 1', zh: '左角度告知交叉 1' },
  },
  23: {
    rightAngle: { en: 'Right Angle Cross of Explanation 2', zh: '右角度解释交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Assimilation', zh: '并列同化交叉' },
    leftAngle: { en: 'Left Angle Cross of Dedication 1', zh: '左角度奉献交叉 1' },
  },
  24: {
    rightAngle: { en: 'Right Angle Cross of The Four Ways 1', zh: '右角度四方道路交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Rationalization', zh: '并列合理化交叉' },
    leftAngle: { en: 'Left Angle Cross of Incarnation 1', zh: '左角度化身交叉 1' },
  },
  25: {
    rightAngle: { en: 'Right Angle Cross of The Vessel of Love 1', zh: '右角度爱之容器交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Innocence', zh: '并列纯真交叉' },
    leftAngle: { en: 'Left Angle Cross of Healing 1', zh: '左角度疗愈交叉 1' },
  },
  26: {
    rightAngle: { en: 'Right Angle Cross of Rulership 4', zh: '右角度统治交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of The Trickster', zh: '并列智者/魔术师交叉' },
    leftAngle: { en: 'Left Angle Cross of Confrontation 2', zh: '左角度对质交叉 2' },
  },
  27: {
    rightAngle: { en: 'Right Angle Cross of The Unexpected 1', zh: '右角度意外交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Caring', zh: '并列关爱交叉' },
    leftAngle: { en: 'Left Angle Cross of Alignment 1', zh: '左角度校准交叉 1' },
  },
  28: {
    rightAngle: { en: 'Right Angle Cross of The Unexpected 3', zh: '右角度意外交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Risks', zh: '并列风险交叉' },
    leftAngle: { en: 'Left Angle Cross of Alignment 2', zh: '左角度校准交叉 2' },
  },
  29: {
    rightAngle: { en: 'Right Angle Cross of Contagion 3', zh: '右角度感染力交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Commitment', zh: '并列承诺交叉' },
    leftAngle: { en: 'Left Angle Cross of Industry 2', zh: '左角度勤勉交叉 2' },
  },
  30: {
    rightAngle: { en: 'Right Angle Cross of Contagion 1', zh: '右角度感染力交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Fates', zh: '并列命运交叉' },
    leftAngle: { en: 'Left Angle Cross of Industry 1', zh: '左角度勤勉交叉 1' },
  },
  31: {
    rightAngle: { en: 'Right Angle Cross of The Unexpected 2', zh: '右角度意外交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Influence', zh: '并列影响交叉' },
    leftAngle: { en: 'Left Angle Cross of The Alpha 1', zh: '左角度领袖交叉 1' },
  },
  32: {
    rightAngle: { en: 'Right Angle Cross of Maya 3', zh: '右角度玛雅幻相交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Conservation', zh: '并列保存交叉' },
    leftAngle: { en: 'Left Angle Cross of Limitation 2', zh: '左角度限制交叉 2' },
  },
  33: {
    rightAngle: { en: 'Right Angle Cross of The Four Ways 2', zh: '右角度四方道路交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Retreat', zh: '并列隐退交叉' },
    leftAngle: { en: 'Left Angle Cross of Refinement 1', zh: '左角度精炼交叉 1' },
  },
  34: {
    rightAngle: { en: 'Right Angle Cross of The Sleeping Phoenix 4', zh: '右角度沉睡凤凰交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Power', zh: '并列力量交叉' },
    leftAngle: { en: 'Left Angle Cross of Duality 2', zh: '左角度二元性交叉 2' },
  },
  35: {
    rightAngle: { en: 'Right Angle Cross of Consciousness 2', zh: '右角度意识交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Experience', zh: '并列经验交叉' },
    leftAngle: { en: 'Left Angle Cross of Separation 1', zh: '左角度分离交叉 1' },
  },
  36: {
    rightAngle: { en: 'Right Angle Cross of Eden 1', zh: '右角度伊甸园交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Crisis', zh: '并列危机交叉' },
    leftAngle: { en: 'Left Angle Cross of The Plane 1', zh: '左角度层级交叉 1' },
  },
  37: {
    rightAngle: { en: 'Right Angle Cross of Planning 1', zh: '右角度规划交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Bargains', zh: '并列契约交易交叉' },
    leftAngle: { en: 'Left Angle Cross of Migration 1', zh: '左角度迁徙交叉 1' },
  },
  38: {
    rightAngle: { en: 'Right Angle Cross of Tension 4', zh: '右角度张力交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Opposition', zh: '并列对抗交叉' },
    leftAngle: { en: 'Left Angle Cross of Individualism 2', zh: '左角度个人主义交叉 2' },
  },
  39: {
    rightAngle: { en: 'Right Angle Cross of Tension 2', zh: '右角度张力交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Provocation', zh: '并列挑衅交叉' },
    leftAngle: { en: 'Left Angle Cross of Individualism 1', zh: '左角度个人主义交叉 1' },
  },
  40: {
    rightAngle: { en: 'Right Angle Cross of Planning 3', zh: '右角度规划交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Denial', zh: '并列拒绝交叉' },
    leftAngle: { en: 'Left Angle Cross of Migration 2', zh: '左角度迁徙交叉 2' },
  },
  41: {
    rightAngle: { en: 'Right Angle Cross of The Unexpected 4', zh: '右角度意外交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Fantasy', zh: '并列幻想交叉' },
    leftAngle: { en: 'Left Angle Cross of The Alpha 2', zh: '左角度领袖交叉 2' },
  },
  42: {
    rightAngle: { en: 'Right Angle Cross of Maya 1', zh: '右角度玛雅幻相交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Completion', zh: '并列完成交叉' },
    leftAngle: { en: 'Left Angle Cross of Limitation 1', zh: '左角度限制交叉 1' },
  },
  43: {
    rightAngle: { en: 'Right Angle Cross of Explanation 4', zh: '右角度解释交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Insight', zh: '并列洞见交叉' },
    leftAngle: { en: 'Left Angle Cross of Dedication 2', zh: '左角度奉献交叉 2' },
  },
  44: {
    rightAngle: { en: 'Right Angle Cross of The Four Ways 3', zh: '右角度四方道路交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Alertness', zh: '并列警觉交叉' },
    leftAngle: { en: 'Left Angle Cross of Incarnation 2', zh: '左角度化身交叉 2' },
  },
  45: {
    rightAngle: { en: 'Right Angle Cross of Rulership 2', zh: '右角度统治交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Possession', zh: '并列拥有交叉' },
    leftAngle: { en: 'Left Angle Cross of Confrontation 1', zh: '左角度对质交叉 1' },
  },
  46: {
    rightAngle: { en: 'Right Angle Cross of The Vessel of Love 3', zh: '右角度爱之容器交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Serendipity', zh: '并列机缘交叉' },
    leftAngle: { en: 'Left Angle Cross of Healing 2', zh: '左角度疗愈交叉 2' },
  },
  47: {
    rightAngle: { en: 'Right Angle Cross of Rulership 3', zh: '右角度统治交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Oppression', zh: '并列困顿交叉' },
    leftAngle: { en: 'Left Angle Cross of Informing 2', zh: '左角度告知交叉 2' },
  },
  48: {
    rightAngle: { en: 'Right Angle Cross of Tension 3', zh: '右角度张力交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Depth', zh: '并列深度交叉' },
    leftAngle: { en: 'Left Angle Cross of Endeavor 2', zh: '左角度努力交叉 2' },
  },
  49: {
    rightAngle: { en: 'Right Angle Cross of Explanation 1', zh: '右角度解释交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Principles', zh: '并列原则交叉' },
    leftAngle: { en: 'Left Angle Cross of Revolution 1', zh: '左角度变革交叉 1' },
  },
  50: {
    rightAngle: { en: 'Right Angle Cross of Laws 3', zh: '右角度律法交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Values', zh: '并列价值交叉' },
    leftAngle: { en: 'Left Angle Cross of Wishes 2', zh: '左角度愿望交叉 2' },
  },
  51: {
    rightAngle: { en: 'Right Angle Cross of Penetration 1', zh: '右角度穿透交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Shock', zh: '并列震撼交叉' },
    leftAngle: { en: 'Left Angle Cross of The Clarion 1', zh: '左角度号角交叉 1' },
  },
  52: {
    rightAngle: { en: 'Right Angle Cross of Service 2', zh: '右角度服务交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Stillness', zh: '并列静止交叉' },
    leftAngle: { en: 'Left Angle Cross of Demands 1', zh: '左角度需求压力交叉 1' },
  },
  53: {
    rightAngle: { en: 'Right Angle Cross of Penetration 2', zh: '右角度穿透交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Beginnings', zh: '并列开端交叉' },
    leftAngle: { en: 'Left Angle Cross of Cycles 1', zh: '左角度周期交叉 1' },
  },
  54: {
    rightAngle: { en: 'Right Angle Cross of Penetration 4', zh: '右角度穿透交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Ambition', zh: '并列野心交叉' },
    leftAngle: { en: 'Left Angle Cross of Cycles 2', zh: '左角度周期交叉 2' },
  },
  55: {
    rightAngle: { en: 'Right Angle Cross of The Sleeping Phoenix 1', zh: '右角度沉睡凤凰交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Moods', zh: '并列心境交叉' },
    leftAngle: { en: 'Left Angle Cross of Spirit 1', zh: '左角度灵性交叉 1' },
  },
  56: {
    rightAngle: { en: 'Right Angle Cross of Laws 2', zh: '右角度律法交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Stimulation', zh: '并列刺激交叉' },
    leftAngle: { en: 'Left Angle Cross of Distraction 1', zh: '左角度分散交叉 1' },
  },
  57: {
    rightAngle: { en: 'Right Angle Cross of Penetration 3', zh: '右角度穿透交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Intuition', zh: '并列直觉交叉' },
    leftAngle: { en: 'Left Angle Cross of The Clarion 2', zh: '左角度号角交叉 2' },
  },
  58: {
    rightAngle: { en: 'Right Angle Cross of Service 4', zh: '右角度服务交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Vitality', zh: '并列活力交叉' },
    leftAngle: { en: 'Left Angle Cross of Demands 2', zh: '左角度需求压力交叉 2' },
  },
  59: {
    rightAngle: { en: 'Right Angle Cross of The Sleeping Phoenix 3', zh: '右角度沉睡凤凰交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Strategy', zh: '并列策略交叉' },
    leftAngle: { en: 'Left Angle Cross of Spirit 2', zh: '左角度灵性交叉 2' },
  },
  60: {
    rightAngle: { en: 'Right Angle Cross of Laws 4', zh: '右角度律法交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Limitation', zh: '并列限制交叉' },
    leftAngle: { en: 'Left Angle Cross of Distraction 2', zh: '左角度分散交叉 2' },
  },
  61: {
    rightAngle: { en: 'Right Angle Cross of Maya 4', zh: '右角度玛雅幻相交叉 4' },
    juxtaposition: { en: 'Juxtaposition Cross of Thinking', zh: '并列思考交叉' },
    leftAngle: { en: 'Left Angle Cross of Obscuration 2', zh: '左角度隐蔽交叉 2' },
  },
  62: {
    rightAngle: { en: 'Right Angle Cross of Maya 2', zh: '右角度玛雅幻相交叉 2' },
    juxtaposition: { en: 'Juxtaposition Cross of Detail', zh: '并列细节交叉' },
    leftAngle: { en: 'Left Angle Cross of Obscuration 1', zh: '左角度隐蔽交叉 1' },
  },
  63: {
    rightAngle: { en: 'Right Angle Cross of Consciousness 1', zh: '右角度意识交叉 1' },
    juxtaposition: { en: 'Juxtaposition Cross of Doubts', zh: '并列怀疑交叉' },
    leftAngle: { en: 'Left Angle Cross of Dominion 1', zh: '左角度支配交叉 1' },
  },
  64: {
    rightAngle: { en: 'Right Angle Cross of Consciousness 3', zh: '右角度意识交叉 3' },
    juxtaposition: { en: 'Juxtaposition Cross of Confusion', zh: '并列困惑交叉' },
    leftAngle: { en: 'Left Angle Cross of Dominion 2', zh: '左角度支配交叉 2' },
  },
};

export const QUARTER_META: Record<QuarterId, { nameZh: string; nameEn: string; themeZh: string }> = {
  initiation: { nameZh: '启蒙之境（第一象限）', nameEn: 'Quarter of Initiation', themeZh: '通过心智与理解实现人生目的' },
  civilization: { nameZh: '文明之境（第二象限）', nameEn: 'Quarter of Civilization', themeZh: '通过有形构建与表达落地实现目的' },
  duality: { nameZh: '二元之境（第三象限）', nameEn: 'Quarter of Duality', themeZh: '通过关系连结与觉知互动实现目的' },
  mutation: { nameZh: '突变之境（第四象限）', nameEn: 'Quarter of Mutation', themeZh: '通过转化跃迁与内在能量实现目的' },
};

export const PHS_COLORS = deepFreeze({
  determination: ['', '食欲（Appetite）', '品味（Taste）', '饥渴（Thirst）', '触觉（Touch）', '声音（Sound）', '光线（Light）'] as const,
  environment: ['', '洞穴（Caves）', '市场（Markets）', '厨房（Kitchens）', '山岳（Mountains）', '山谷（Valleys）', '海岸（Shores）'] as const,
  perspective: ['', '生存（Survival）', '可能性（Possibility）', '权力（Power）', '欲望（Wanting）', '概率（Probability）', '个人（Personal）'] as const,
  motivation: ['', '恐惧（Fear）', '希望（Hope）', '欲望（Desire）', '需求（Need）', '内疚（Guilt）', '纯真（Innocence）'] as const,
});

/**
 * 常量表自检：确认 64 闸门不重不漏、36 通道合法且与中心归属一致
 */
export function validateHumanDesignConstants(): void {
  if (RAVE_MANDALA_ORDER.length !== 64) {
    throw new Error(`RAVE_MANDALA_ORDER length must be 64, got ${RAVE_MANDALA_ORDER.length}`);
  }
  const uniqueGates = new Set(RAVE_MANDALA_ORDER);
  if (uniqueGates.size !== 64) {
    throw new Error(`RAVE_MANDALA_ORDER contains duplicate gates`);
  }
  for (let g = 1; g <= 64; g++) {
    if (!uniqueGates.has(g)) throw new Error(`Missing gate ${g} in RAVE_MANDALA_ORDER`);
    if (!GATES_META[g]) throw new Error(`Missing gate ${g} in GATES_META`);
    if (!CROSSES_BY_SUN_GATE[g]) throw new Error(`Missing gate ${g} in CROSSES_BY_SUN_GATE`);
  }
  if (CHANNELS.length !== 36) {
    throw new Error(`CHANNELS length must be 36, got ${CHANNELS.length}`);
  }
  for (const ch of CHANNELS) {
    const [g1, g2] = ch.gates;
    const c1 = GATES_META[g1].center;
    const c2 = GATES_META[g2].center;
    const expected = new Set([c1, c2]);
    if (!expected.has(ch.centers[0]) || !expected.has(ch.centers[1]) || c1 === c2) {
      throw new Error(`Channel ${ch.id} center mismatch`);
    }
  }
}
