import type { ClassicExcerpt } from './types';

export type ZiweiStarClassic = {
  star: string;
  type: '北斗' | '南斗' | '中天';
  wuxing: string;
  polarity: '阳' | '阴';
  brightnessGeneral: string;
  sourceBook: string;
  /** 仅已核验公开底本的星曜填入短节录原文；未逐字核验者放编者释义摘要并标明 textType='paraphrase' */
  verse: string;
  textType: 'verbatim' | 'paraphrase';
  nature: string;
  careerAdvice: string;
};

export type ZiweiFuClassic = {
  key: string;
  title: string;
  sourceBook: string;
  originalVerse: string;
  modernMeaning: string;
};

export const ZIWEI_QUANSHU_WIKISOURCE_URL =
  'https://zh.wikisource.org/zh-hans/%E7%B4%AB%E5%BE%AE%E6%96%97%E6%95%B0%E5%85%A8%E4%B9%A6/%E5%8D%B7%E4%B8%80';
const ZIWEI_QUANSHU_EDITION =
  `明·罗洪先《紫微斗数全书·卷一·诸星问答论》（维基文库公开转录本 ${ZIWEI_QUANSHU_WIKISOURCE_URL}，简体转写未逐字校勘古刻本）`;
const ZIWEI_EDITORIAL_EDITION =
  '紫微斗数通行星曜释义整理（原典逐字节录未校定，仅供传统星性参考）';

/**
 * 《紫微斗数全书·卷一·诸星问答论》已核验技术性原文节录（13 颗主星）与编者释义整理（七杀及辅煞星）。
 * 已移除所有后世拟编的五言/七言押韵伪引文；仅经维基文库卷一核对的条目设为 verbatim。
 */
const CANONICAL_ZIWEI_STAR_CLASSICS: Record<string, ZiweiStarClassic> = {
  紫微: {
    star: '紫微',
    type: '中天',
    wuxing: '土',
    polarity: '阳',
    brightnessGeneral: '中天尊星，化气为尊，传统以统筹、主宰与官禄枢机论之。',
    sourceBook: '紫微斗数全书·卷一·诸星问答论',
    verse: '紫微属土，乃中天之尊星为帝座，主掌造化枢机，人生主宰。',
    textType: 'verbatim',
    nature: '传统象意主统筹、威望与包容，重辅弼等吉星会照，若孤立无辅则易显独断或吃力。',
    careerAdvice: '传统职业取象偏向组织统筹、综合管理与需要独立担当协调的岗位。',
  },
  天机: {
    star: '天机',
    type: '南斗',
    wuxing: '木',
    polarity: '阴',
    brightnessGeneral: '南斗化善星，为兄弟主，传统重其策划、变通与思辨象意。',
    sourceBook: '紫微斗数全书·卷一·诸星问答论',
    verse: '天机属木，南斗第三益算之善星也。',
    textType: 'verbatim',
    nature: '传统象意主思虑敏捷、善于策划与应变，遇煞忌时亦易多思焦虑或变动偏频。',
    careerAdvice: '传统职业取象偏向策略咨询、工程研发、方案规划与分析研究类工作。',
  },
  太阳: {
    star: '太阳',
    type: '中天',
    wuxing: '火',
    polarity: '阳',
    brightnessGeneral: '中天日精，传统重庙旺与昼夜生时差异，司官禄与公信象意。',
    sourceBook: '紫微斗数全书·卷一·诸星问答论',
    verse: '太阳星属火，日之精也。乃造化之表仪，在数主人有贵气，能为文为武。',
    textType: 'verbatim',
    nature: '传统象意主明朗、外向、乐于承担公共事务；入庙偏顺遂，失陷多劳心费力。',
    careerAdvice: '传统职业取象偏向公共事务、传媒教育、外联协调与服务大众的岗位。',
  },
  武曲: {
    star: '武曲',
    type: '北斗',
    wuxing: '金',
    polarity: '阴',
    brightnessGeneral: '北斗财星，传统重其果断执行与务实理财象意。',
    sourceBook: '紫微斗数全书·卷一·诸星问答论',
    verse: '武曲属金，在天司寿，在数司财。',
    textType: 'verbatim',
    nature: '传统象意主刚毅务实、重视效率与实绩，遇孤寡煞忌时人际沟通易显生硬。',
    careerAdvice: '传统职业取象偏向财务核算、工程实业、运营管理与强调执行纪律的领域。',
  },
  天同: {
    star: '天同',
    type: '南斗',
    wuxing: '水',
    polarity: '阳',
    brightnessGeneral: '南斗第四星，化气为福，为福德宫主，传统重温和协调象意。',
    sourceBook: '紫微斗数全书·卷一·诸星问答论',
    verse: '天同星属水，乃南方第四星也，为福德宫之主宰。',
    textType: 'verbatim',
    nature: '传统象意主随和知足、亲和协调，若无适当激励或化权辅佐易趋安逸拖延。',
    careerAdvice: '传统职业取象偏向文化服务、人文艺术、客户支持与团队协调岗位。',
  },
  廉贞: {
    star: '廉贞',
    type: '北斗',
    wuxing: '火',
    polarity: '阴',
    brightnessGeneral: '北斗第五星，传统称其司品秩与权令，遇煞忌则易显拘束争议。',
    sourceBook: '紫微斗数全书·卷一·诸星问答论',
    verse: '廉贞属火，北斗第五星也。在斗司品秩，在数司权令。',
    textType: 'verbatim',
    nature: '传统象意主原则性强、专注执着且富有表达张力，吉凶高度依赖庙旺与四化煞星配置。',
    careerAdvice: '传统职业取象偏向制度规范、审计合规、精密研发与创意设计类岗位。',
  },
  天府: {
    star: '天府',
    type: '南斗',
    wuxing: '土',
    polarity: '阳',
    brightnessGeneral: '南斗主令第一星，传统以守成、仓廪与资源稳健管理论之。',
    sourceBook: '紫微斗数全书·卷一·诸星问答论',
    verse: '天府属土，南斗主令第一星也。为财帛之主宰，在斗司福权之宿。',
    textType: 'verbatim',
    nature: '传统象意主稳重包容、重秩序与守成，偏向循序积累，开拓冲劲相对温和。',
    careerAdvice: '传统职业取象偏向行政统筹、资管风控、供应链仓储与稳健运营管理。',
  },
  太阴: {
    star: '太阴',
    type: '中天',
    wuxing: '水',
    polarity: '阴',
    brightnessGeneral: '中天月精，传统以田宅、润泽与细密积累论之，重夜生与庙旺。',
    sourceBook: '紫微斗数全书·卷一·诸星问答论',
    verse: '太阴乃水之精，为田宅主，化富，与日为配。',
    textType: 'verbatim',
    nature: '传统象意主细腻内敛、重审美与长期安顿，失陷或逢忌时易多虑内耗。',
    careerAdvice: '传统职业取象偏向内容创作、空间与视觉设计、财会分析及长期规划类岗位。',
  },
  贪狼: {
    star: '贪狼',
    type: '北斗',
    wuxing: '木',
    polarity: '阳',
    brightnessGeneral: '北斗第一星，原典称属水、化气为桃花，后世多兼论木水两性。',
    sourceBook: '紫微斗数全书·卷一·诸星问答论',
    verse: '贪狼北斗解厄之神，第一星也。属水，化气为桃花，为标准，乃主祸福之神。',
    textType: 'verbatim',
    nature: '传统象意主多才好奇、交际活跃与进取欲望，重克制与专注，防贪多分散。',
    careerAdvice: '传统职业取象偏向市场拓展、品牌传播、跨界合作与多元技能应用。',
  },
  巨门: {
    star: '巨门',
    type: '北斗',
    wuxing: '水',
    polarity: '阴',
    brightnessGeneral: '北斗第二星，化气为暗，传统重言辞辨析与是非防微。',
    sourceBook: '紫微斗数全书·卷一·诸星问答论',
    verse: '巨门属水、金。北斗第二星也，为阴精之星，化气为暗。',
    textType: 'verbatim',
    nature: '传统象意主观察入微、逻辑追问与口才辨析，沟通欠妥时易生误会口舌。',
    careerAdvice: '传统职业取象偏向法务咨询、调研分析、编辑传播、教学讲演与语言翻译。',
  },
  天相: {
    star: '天相',
    type: '南斗',
    wuxing: '水',
    polarity: '阳',
    brightnessGeneral: '南斗第五星，化气曰印，传统以佐助、契约与礼仪协调论之。',
    sourceBook: '紫微斗数全书·卷一·诸星问答论',
    verse: '天相属水，南斗第五星也。为司爵之宿，为福善，化气曰印，是为官禄文星，佐帝之位。',
    textType: 'verbatim',
    nature: '传统象意主公允稳妥、重礼仪与协助配合，易受邻宫夹星与环境影响。',
    careerAdvice: '传统职业取象偏向项目管理、高管幕僚、行政协调、客户服务与合规事务。',
  },
  天梁: {
    star: '天梁',
    type: '南斗',
    wuxing: '土',
    polarity: '阳',
    brightnessGeneral: '南斗第二星，司寿化荫，传统以长者担当、监督庇护论之。',
    sourceBook: '紫微斗数全书·卷一·诸星问答论',
    verse: '天梁属土，南斗第二星也。司寿，化气为荫，为福寿，乃父母之主。',
    textType: 'verbatim',
    nature: '传统象意主原则清正、乐于照拂与化解波折，偏重经验沉淀，有时显严肃固执。',
    careerAdvice: '传统职业取象偏向教育培训、监察审计、公益服务、法务合规与专业顾问。',
  },
  七杀: {
    star: '七杀',
    type: '南斗',
    wuxing: '火、金',
    polarity: '阳',
    brightnessGeneral: '传统称南斗将星、主肃杀与果决开拓，须结合庙旺及辅吉煞曜综合论断。',
    sourceBook: '紫微斗数全书·诸星问答论',
    verse: '传统星性整理：七杀属火金之气、化气为将星，象征果敢决断与独立开拓，须合看庙旺与吉煞制衡。',
    textType: 'paraphrase',
    nature: '传统象意主独立担当、执行果断、不畏压力，若煞重失衡易见波动与急躁。',
    careerAdvice: '传统职业取象偏向项目攻坚、业务开拓、流程改革与工程技术类工作。',
  },
  破军: {
    star: '破军',
    type: '北斗',
    wuxing: '水',
    polarity: '阴',
    brightnessGeneral: '北斗第七星，化气为耗，传统以变动、破旧立新论之。',
    sourceBook: '紫微斗数全书·卷一·诸星问答论',
    verse: '破军属水，北斗第七星也，司夫妻、子息、奴仆之神。居子午入庙，在天为杀气，在数为耗星，故化气曰耗。',
    textType: 'verbatim',
    nature: '传统象意主破旧立新、敢于变动与开拓，同时伴随消耗与反复，重风险缓冲。',
    careerAdvice: '传统职业取象偏向产品迭代、架构重构、市场破局与创新研发类工作。',
  },
  左辅: {
    star: '左辅',
    type: '北斗',
    wuxing: '土',
    polarity: '阳',
    brightnessGeneral: '六吉辅助星之一，传统以助力、协作与务实支撑论之。',
    sourceBook: '紫微斗数通行星性整理',
    verse: '左辅属辅佐吉曜，象征同辈协作、资源助力与执行托底，须结合主星旺衰同看。',
    textType: 'paraphrase',
    nature: '传统象意主宽厚务实、团队配合与外部帮扶。',
    careerAdvice: '传统职业取象偏向团队运营、协同管理与合伙支持角色。',
  },
  右弼: {
    star: '右弼',
    type: '北斗',
    wuxing: '水',
    polarity: '阴',
    brightnessGeneral: '六吉辅助星之一，传统以柔和协调与灵活助力论之。',
    sourceBook: '紫微斗数通行星性整理',
    verse: '右弼属辅佐吉曜，象征灵活通变、人际缓冲与幕后协作，须结合主星旺衰同看。',
    textType: 'paraphrase',
    nature: '传统象意主灵活通达、善于沟通与柔化冲突。',
    careerAdvice: '传统职业取象偏向沟通协调、咨询顾问与跨部门协作岗位。',
  },
  文昌: {
    star: '文昌',
    type: '南斗',
    wuxing: '金',
    polarity: '阳',
    brightnessGeneral: '六吉文曜之一，传统以正统学业、典章文书与条理表达论之。',
    sourceBook: '紫微斗数通行星性整理',
    verse: '文昌属文书科名之曜，象征条理学习、契约文书与规范表达，逢化忌须重细节核对。',
    textType: 'paraphrase',
    nature: '传统象意主逻辑条理、规范写作与学习积累。',
    careerAdvice: '传统职业取象偏向教研出版、法务文书、规范化技术写作与学术研究。',
  },
  文曲: {
    star: '文曲',
    type: '北斗',
    wuxing: '水',
    polarity: '阴',
    brightnessGeneral: '六吉文曜之一，传统以才艺表达、灵动思辨与审美修养论之。',
    sourceBook: '紫微斗数通行星性整理',
    verse: '文曲属才艺辩才之曜，象征审美表现、口才沟通与灵动思维，逢化忌须防口舌疏漏。',
    textType: 'paraphrase',
    nature: '传统象意主表达灵动、审美敏锐与多面才艺。',
    careerAdvice: '传统职业取象偏向内容创作、品牌传播、艺术设计与公共表达。',
  },
  天魁: {
    star: '天魁',
    type: '南斗',
    wuxing: '火',
    polarity: '阳',
    brightnessGeneral: '六吉贵曜之一，传统称阳贵人，象征公开渠道与长辈制度性扶持。',
    sourceBook: '紫微斗数通行星性整理',
    verse: '天魁属阳贵之曜，传统象征明面机遇、长辈提携与正规渠道支持，不可离主星单断。',
    textType: 'paraphrase',
    nature: '传统象意主明面支持、正规推荐与关键节点机会。',
    careerAdvice: '传统取象偏向公开竞聘、资质申报与依托正规平台的职业发展。',
  },
  天钺: {
    star: '天钺',
    type: '南斗',
    wuxing: '火',
    polarity: '阴',
    brightnessGeneral: '六吉贵曜之一，传统称阴贵人，象征间接引荐与缓冲契机。',
    sourceBook: '紫微斗数通行星性整理',
    verse: '天钺属阴贵之曜，传统象征幕后协助、间接引荐与转圜机会，不可离主星单断。',
    textType: 'paraphrase',
    nature: '传统象意主间接助力、细腻协调与危机缓冲。',
    careerAdvice: '传统取象偏向关系维护、协作撮合与幕后支持工作。',
  },
  禄存: {
    star: '禄存',
    type: '北斗',
    wuxing: '土',
    polarity: '阴',
    brightnessGeneral: '传统主守成蓄积与稳健资源，命盘结构中必有擎羊、陀罗分列邻宫。',
    sourceBook: '紫微斗数通行星性整理',
    verse: '禄存象征稳健积累与谨慎守成，因结构上常为羊陀所夹，逢化忌或空劫时须防掣肘。',
    textType: 'paraphrase',
    nature: '传统象意主稳步储备、谨慎务实与自我约束。',
    careerAdvice: '传统职业取象偏向财务核算、资源统筹与稳健经营岗位。',
  },
  擎羊: {
    star: '擎羊',
    type: '北斗',
    wuxing: '金',
    polarity: '阳',
    brightnessGeneral: '六煞之一，传统主刚烈冲动、锋芒突破与外显冲突。',
    sourceBook: '紫微斗数通行星性整理',
    verse: '擎羊属刚烈之煞，传统象征决断冲击与直来直往，得制化可显魄力，失衡则易生摩擦。',
    textType: 'paraphrase',
    nature: '传统象意主果决锐利、行动直接，亦提醒防范冲动争执与意外磕碰。',
    careerAdvice: '传统职业取象偏向精密工艺、工程攻坚与需要决断执行的岗位。',
  },
  陀罗: {
    star: '陀罗',
    type: '北斗',
    wuxing: '金',
    polarity: '阴',
    brightnessGeneral: '六煞之一，传统主迟滞反复、暗中磨砺与长久坚持。',
    sourceBook: '紫微斗数通行星性整理',
    verse: '陀罗属迟滞之煞，传统象征拖延纠结与反复打磨，正面可见耐力，负面则易内耗停滞。',
    textType: 'paraphrase',
    nature: '传统象意主反复琢磨、耐力持久，也提醒留意进度卡顿与过度纠结。',
    careerAdvice: '传统职业取象偏向长周期研发、专业深耕与需要耐心的细节打磨工作。',
  },
  火星: {
    star: '火星',
    type: '南斗',
    wuxing: '火',
    polarity: '阳',
    brightnessGeneral: '六煞之一，传统主急促爆发与节奏陡变。',
    sourceBook: '紫微斗数通行星性整理',
    verse: '火星属急烈之煞，传统象征爆发力与急性变动，须结合主星承托能力判断进退。',
    textType: 'paraphrase',
    nature: '传统象意主反应迅速、行动力急，易有情绪起伏或节奏过快之虞。',
    careerAdvice: '传统职业取象偏向应急响应、快节奏执行与短期突击型项目。',
  },
  铃星: {
    star: '铃星',
    type: '南斗',
    wuxing: '火',
    polarity: '阴',
    brightnessGeneral: '六煞之一，传统主内敛积蓄、情绪潜伏与持久张力。',
    sourceBook: '紫微斗数通行星性整理',
    verse: '铃星属沉潜火煞，传统象征内在执着与蓄势爆发，须防情绪积压与沟通失衡。',
    textType: 'paraphrase',
    nature: '传统象意主深沉坚韧、自我要求高，也提醒防范暗中较劲与过度紧绷。',
    careerAdvice: '传统职业取象偏向长线规划、风险排查与复杂问题处理。',
  },
};

/**
 * 紫微传统格局规则整理（非逐字原典引文，均明确标注为编者释义）
 */
const CANONICAL_ZIWEI_FU_CLASSICS: ZiweiFuClassic[] = [
  {
    key: 'zi_fu_tong_gong',
    title: '紫府同宫',
    sourceBook: '紫微斗数全书·太微赋',
    originalVerse: '紫微、天府同宫或主星坐命时，传统重左辅、右弼等吉曜辅佐，无辅佐则格局承托偏弱。',
    modernMeaning:
      '实盘须先核紫微与天府是否确居同宫（寅申）及三方四正是否见辅弼与空劫煞忌，不宜见星即断大贵。',
  },
  {
    key: 'chang_qu_jia_ming',
    title: '文星与辅弼会照',
    sourceBook: '紫微斗数全书·太微赋',
    originalVerse: '昌曲会照传统偏重学识才艺，左辅右弼会照传统偏重宽厚协作与外部助力。',
    modernMeaning:
      '维基文库卷一《太微赋》原文作「文曲武曲，为人多学多能；左辅右弼，秉性克宽克厚」，本条按现代规则释义提示昌曲/辅弼成对会照条件。',
  },
  {
    key: 'huo_tan_heng_fa',
    title: '火贪/铃贪组合',
    sourceBook: '紫微斗数通行格局整理',
    originalVerse: '贪狼与火星或铃星同宫，传统称火贪格或铃贪格，象征阶段性爆发机会与较大幅度起伏。',
    modernMeaning:
      '传统以此组合喻突破性契机，但同时伴随波动风险；若同宫兼见化忌或空劫须防大起大落，不可作必然暴富论。',
  },
  {
    key: 'yang_tuo_jia_ji',
    title: '羊陀夹忌',
    sourceBook: '紫微斗数全书·卷三·擎羊',
    originalVerse: '焦点宫或禄存宫同见化忌且左右邻宫为擎羊、陀罗所夹，传统称羊陀夹忌，主阻力与掣肘偏重。',
    modernMeaning: '提示所涉宫位推进易受内外牵制，实务中宜放缓节奏、严控边界与预留缓冲。',
  },
];

export const ZIWEI_STAR_CLASSICS: Record<string, ZiweiStarClassic> = structuredClone(
  CANONICAL_ZIWEI_STAR_CLASSICS,
);
export const ZIWEI_FU_CLASSICS: ZiweiFuClassic[] = structuredClone(CANONICAL_ZIWEI_FU_CLASSICS);

function splitSourceBook(sourceBook: string): { book: string; chapter?: string } {
  const idx = sourceBook.indexOf('·');
  return idx >= 0
    ? { book: sourceBook.slice(0, idx), chapter: sourceBook.slice(idx + 1) }
    : { book: sourceBook };
}

export function getZiweiStarClassic(star: string): ZiweiStarClassic | undefined {
  if (!star) return undefined;
  for (const [key, val] of Object.entries(CANONICAL_ZIWEI_STAR_CLASSICS)) {
    if (star.includes(key)) return structuredClone(val);
  }
  return undefined;
}

export function getZiweiFuClassic(key: string): ZiweiFuClassic | undefined {
  return structuredClone(CANONICAL_ZIWEI_FU_CLASSICS.find((f) => f.key === key));
}

export function getAllZiweiFuClassics(): ZiweiFuClassic[] {
  return structuredClone(CANONICAL_ZIWEI_FU_CLASSICS);
}

export interface ZiweiClassicsContext {
  hasZiFuSamePalace?: boolean;
  hasHuoTanSamePalace?: boolean;
  hasYangTuoJiaJi?: boolean;
  hasChangQuOrFuBiFocus?: boolean;
  isUnknownTime?: boolean;
  schools?: readonly string[];
  topicLabel?: string;
}

const ZIWEI_FU_META: Record<
  string,
  {
    textType: 'paraphrase';
    edition: string;
    provenanceNote: string;
    school: string;
    counterCondition: string;
    variantNote?: string;
    verificationNote?: string;
  }
> = {
  zi_fu_tong_gong: {
    textType: 'paraphrase',
    edition: `综括明·罗洪先《紫微斗数全书·卷一·太微赋》辅弼佐君要义（${ZIWEI_QUANSHU_WIKISOURCE_URL}，非逐字原文）`,
    provenanceNote: '编者据《太微赋》要义改写，非古籍逐字原文。',
    school: '紫微三合/全书派',
    counterCondition: '须实核紫微、天府是否同宫（寅申）或三方会照左辅、右弼，并核对空劫煞忌破格条件。',
  },
  chang_qu_jia_ming: {
    textType: 'paraphrase',
    edition: `综括明·罗洪先《紫微斗数全书·卷一·太微赋》（${ZIWEI_QUANSHU_WIKISOURCE_URL}，非逐字原文）`,
    provenanceNote: '维基文库卷一《太微赋》原文作「文曲武曲，为人多学多能」，本条按昌曲/辅弼通行规则释义。',
    school: '紫微三合/全书派',
    variantNote: '卷一《太微赋》作「文曲武曲」，同卷《谈星要论》另作「文昌武曲」；本条已明确归类为编者释义。',
    counterCondition: '若昌曲或辅弼落陷、化忌或同宫遇地空地劫羊陀，须减折论断，不可单见吉星直断。',
  },
  huo_tan_heng_fa: {
    textType: 'paraphrase',
    edition: '紫微三合/中州派火贪、铃贪组合通行规则释义（非古籍原文，原典逐字出处未校定）',
    provenanceNote: '已移除后世拟托七言四句；此处仅保留现代规则释义，不作《骨髓赋》原文引用。',
    school: '紫微三合/中州派',
    counterCondition: '火贪/铃贪须贪狼与火星或铃星同宫（或严核三方会照），且忌化忌、空劫同宫破格；单盘散见不成格。',
  },
  yang_tuo_jia_ji: {
    textType: 'paraphrase',
    edition: '综括《紫微斗数全书·卷三·擎羊》羊陀夹忌成格要义（非古籍逐字原文）',
    provenanceNote: '编者据《紫微斗数全书·卷三·擎羊》传统格局要义整理，非逐字原文。',
    school: '紫微三合/飞星派',
    counterCondition: '须实核禄存（或焦点宫）同宫确见化忌且左右邻宫为擎羊、陀罗所夹；仅有禄存而无化忌不构成羊陀夹忌。',
  },
};

function toStarExcerpt(entry: ZiweiStarClassic, context?: ZiweiClassicsContext): ClassicExcerpt {
  const { book, chapter } = splitSourceBook(entry.sourceBook);
  const schoolNote = context?.schools?.length ? `紫微斗数（当前口径：${context.schools.join('、')}）` : '紫微三合/全书派';
  const isVerbatim = entry.textType === 'verbatim';
  return {
    book,
    chapter,
    title: `${entry.star}（${entry.type}·${entry.polarity}${entry.wuxing}）`,
    quote: entry.verse,
    textType: entry.textType,
    provenance: isVerbatim
      ? {
          status: 'verified',
          sourceUrl: ZIWEI_QUANSHU_WIKISOURCE_URL,
          edition: ZIWEI_QUANSHU_EDITION,
        }
      : {
          status: 'editorial',
          edition: ZIWEI_EDITORIAL_EDITION,
          note: '原典逐字出处未校定，本条为编者释义（非原文）。',
        },
    edition: isVerbatim ? ZIWEI_QUANSHU_EDITION : ZIWEI_EDITORIAL_EDITION,
    school: schoolNote,
    explanation: `${entry.brightnessGeneral} ${entry.nature} ${entry.careerAdvice}`,
    condition: context?.topicLabel ? `${context.topicLabel}焦点宫见${entry.star}星` : `命身焦点宫见${entry.star}星`,
    counterCondition: context?.isUnknownTime
      ? '当前出生时辰未定，各候选盘星曜落宫不同，须先定盘再论庙旺与四化煞曜制衡。'
      : '星曜吉凶须结合本宫亮度（庙旺得利陷）、生年与宫干四化、三方四正煞吉及大限流年叠宫合参。',
  };
}

function toFuExcerpt(entry: ZiweiFuClassic, condition: string, context?: ZiweiClassicsContext): ClassicExcerpt {
  const { book, chapter } = splitSourceBook(entry.sourceBook);
  const meta = ZIWEI_FU_META[entry.key];
  return {
    book,
    chapter,
    title: entry.title,
    quote: entry.originalVerse,
    textType: meta?.textType ?? 'paraphrase',
    provenance: {
      status: 'editorial',
      edition: meta?.edition ?? ZIWEI_EDITORIAL_EDITION,
      ...(meta?.provenanceNote ? { note: meta.provenanceNote } : {}),
    },
    edition: meta?.edition ?? ZIWEI_EDITORIAL_EDITION,
    school: context?.schools?.length ? `${meta?.school ?? '紫微斗数'}（当前口径：${context.schools.join('、')}）` : meta?.school,
    explanation: entry.modernMeaning,
    condition,
    counterCondition: context?.isUnknownTime
      ? `当前时辰未定，格局仅就对应候选盘参考；${meta?.counterCondition ?? ''}`
      : meta?.counterCondition,
    variantNote: meta?.variantNote,
    verificationNote: meta?.verificationNote,
  };
}

function getMatchedFuCondition(
  key: string,
  matchedStars: ReadonlySet<string>,
  context?: ZiweiClassicsContext,
): string | undefined {
  switch (key) {
    case 'zi_fu_tong_gong':
      if (context && context.hasZiFuSamePalace !== undefined) {
        return context.hasZiFuSamePalace ? '实盘同宫见紫微、天府' : undefined;
      }
      return matchedStars.has('紫微') && matchedStars.has('天府')
        ? '焦点宫星曜见紫微、天府（须核实是否同宫及辅弼会照）'
        : undefined;
    case 'chang_qu_jia_ming':
      if (context && context.hasChangQuOrFuBiFocus !== undefined) {
        return context.hasChangQuOrFuBiFocus ? '命身三方或焦点宫见昌曲/辅弼成对会照' : undefined;
      }
      if (matchedStars.has('文昌') && matchedStars.has('文曲')) {
        return '命盘见文昌、文曲';
      }
      if (matchedStars.has('左辅') && matchedStars.has('右弼')) {
        return '命盘见左辅、右弼';
      }
      return undefined;
    case 'huo_tan_heng_fa':
      if (context && context.hasHuoTanSamePalace !== undefined) {
        return context.hasHuoTanSamePalace ? '实盘同宫见贪狼并火星/铃星' : undefined;
      }
      if (matchedStars.has('贪狼') && (matchedStars.has('火星') || matchedStars.has('铃星'))) {
        return '焦点宫星曜见贪狼并火星/铃星（须核实是否同宫且无化忌空劫破格）';
      }
      return undefined;
    case 'yang_tuo_jia_ji':
      if (context && context.hasYangTuoJiaJi !== undefined) {
        return context.hasYangTuoJiaJi ? '实盘焦点宫或禄存宫逢化忌且受擎羊、陀罗夹持' : undefined;
      }
      if (matchedStars.has('擎羊') && matchedStars.has('陀罗')) {
        return '焦点宫同见擎羊、陀罗（须实核是否夹化忌）';
      }
      return undefined;
    default:
      return undefined;
  }
}

/**
 * 按命盘星曜列表筛选匹配的《紫微斗数全书》《太微赋》《骨髓赋》典籍片段。
 */
export function selectZiweiClassics(
  majorStarNames: readonly string[],
  limit?: number,
  context?: ZiweiClassicsContext,
): ClassicExcerpt[] {
  if (limit !== undefined && limit <= 0) {
    return [];
  }

  const excerpts: ClassicExcerpt[] = [];
  const matchedStars = new Set<string>();

  for (const name of majorStarNames) {
    const entry = getZiweiStarClassic(name);
    if (!entry || matchedStars.has(entry.star)) {
      continue;
    }
    matchedStars.add(entry.star);
    excerpts.push(toStarExcerpt(entry, context));
  }

  for (const fu of CANONICAL_ZIWEI_FU_CLASSICS) {
    const condition = getMatchedFuCondition(fu.key, matchedStars, context);
    if (condition) {
      excerpts.push(toFuExcerpt(fu, condition, context));
    }
  }

  return limit !== undefined ? excerpts.slice(0, limit) : excerpts;
}
