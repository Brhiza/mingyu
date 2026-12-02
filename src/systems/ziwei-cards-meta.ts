import type { Mutagen } from './ziwei/types';

export type ZiweiCardSpread = 'single' | 'three' | 'five' | 'relationship' | 'decision';
export type ZiweiCardThreeMode = 'time' | 'situation';
export type ZiweiCardDeckScope = keyof typeof ZIWEI_CARD_DECK_LABELS;
export type ZiweiCardElement = '木' | '火' | '土' | '金' | '水';
export type ZiweiCardGroup = 'major' | 'auspicious' | 'malefic';
export type ZiweiCardSihua = `化${Mutagen}`;

export const ZIWEI_CARD_GROUP_LABELS = { major: '主星', auspicious: '吉辅', malefic: '煞曜' } as const;
export const ZIWEI_CARD_DECK_LABELS = { full: '全牌组（28 张）', major: '仅主星（14 张）' } as const;

export interface ZiweiCardDefinition {
  id: string;
  number: number;
  nameZh: string;
  group: ZiweiCardGroup;
  groupZh: typeof ZIWEI_CARD_GROUP_LABELS[ZiweiCardGroup];
  sectZh: string;
  element: ZiweiCardElement;
  keywords: readonly string[];
  uprightMeaning: string;
  cautionMeaning: string;
}

function star(
  number: number, id: string, nameZh: string, group: ZiweiCardGroup, sectZh: string,
  element: ZiweiCardElement, keywords: readonly string[], uprightMeaning: string, cautionMeaning: string,
): ZiweiCardDefinition {
  return { number, id, nameZh, group, groupZh: ZIWEI_CARD_GROUP_LABELS[group],
    sectZh, element, keywords, uprightMeaning, cautionMeaning };
}

// 每张牌固定取一个主五行，用于牌组分布。同一星曜的兼性仍由星情呈现。
export const ZIWEI_CARDS: readonly ZiweiCardDefinition[] = [
  star(1, 'ziwei', '紫微', 'major', '紫微星系', '土', ['统筹', '尊位', '主心骨'],
    '从全局定方向、分权责，将分散的力量纳入同一目标。', '独断或顾及体面过多，容易忽略一线反馈。'),
  star(2, 'tianji', '天机', 'major', '紫微星系', '木', ['谋略', '机变', '推演'],
    '用信息与试验灵活调度，找到成本更低的转向。', '反复推演会拖慢决策，先验证最关键的假设。'),
  star(3, 'taiyang', '太阳', 'major', '紫微星系', '火', ['照拂', '公开', '担当'],
    '主动说明方向、承担公共责任，使资源和关注聚拢。', '防过度付出或高调承诺，给自己保留余力。'),
  star(4, 'wuqu', '武曲', 'major', '紫微星系', '金', ['财务', '执行', '纪律'],
    '把目标拆成可计量的交付，从预算和纪律取得结果。', '只看效率与数字，可能压低沟通和弹性的空间。'),
  star(5, 'tiantong', '天同', 'major', '紫微星系', '水', ['和缓', '调适', '休养'],
    '缓和对立，恢复精力，在舒展的节奏下重新建立合作。', '舒适感可能转成拖延，宜约定可见的下一步。'),
  star(6, 'lianzhen', '廉贞', 'major', '紫微星系', '火', ['原则', '约束', '吸引'],
    '借鲜明立场与个人魅力促成共识，同时确认彼此边界。', '防人情和规则纠缠，尤其要厘清利益与承诺。'),
  star(7, 'tianfu', '天府', 'major', '天府星系', '土', ['守成', '储备', '调配'],
    '盘点已有资源，以充足后援支持稳健的推进。', '一味求稳可能错失窗口，储备宜有明确用途。'),
  star(8, 'taiyin', '太阴', 'major', '天府星系', '水', ['积累', '内省', '滋养'],
    '重视幕后准备与细节，在安稳的环境里累积底气。', '防把担忧藏得太深，宜说清需要与实际条件。'),
  star(9, 'tanlang', '贪狼', 'major', '天府星系', '木', ['欲求', '交游', '才艺'],
    '用多样技能和社交网络探索机会，激活停滞局面。', '热点过多会稀释投入，先确定取舍与试错额度。'),
  star(10, 'jumen', '巨门', 'major', '天府星系', '水', ['口才', '辨疑', '隐情'],
    '提出清楚的问题，借讨论或查证找出含混条件。', '论辩容易滑向误解与口舌，保存证据并复述共识。'),
  star(11, 'tianxiang', '天相', 'major', '天府星系', '水', ['协调', '公允', '辅佐'],
    '凭共同认可的标准协调不同利益，让执行有章可循。', '夹在不同立场间容易失去主张，先界定授权。'),
  star(12, 'tianliang', '天梁', 'major', '天府星系', '土', ['护持', '规范', '经验'],
    '借前辈经验与成熟制度解决难处，给新情况设好保护。', '防以辈分或惯例代替判断，细察当事人的真实处境。'),
  star(13, 'qisha', '七杀', 'major', '天府星系', '金', ['决断', '攻坚', '压力'],
    '集中资源处理最硬的关卡，果断结束无效的牵扯。', '行动过猛会损伤可用协作，宜明确止损线。'),
  star(14, 'pojun', '破军', 'major', '天府星系', '水', ['破旧', '重组', '革新'],
    '拆除已经失效的结构，重新安排资源和流程。', '改动有过渡成本，先安排承接与回退路径。'),
  star(15, 'zuofu', '左辅', 'auspicious', '六吉星', '土', ['协力', '实务', '分担'],
    '借可靠的执行伙伴分担任务，把方案落到具体步骤。', '分工若含混，支持者容易被卷入额外负担。'),
  star(16, 'youbi', '右弼', 'auspicious', '六吉星', '水', ['补位', '应变', '默契'],
    '借互补的伙伴及时补位，使转换或交接更顺畅。', '口头默契容易失效，重要安排仍需双方确认。'),
  star(17, 'wenchang', '文昌', 'auspicious', '六吉星', '金', ['文书', '条理', '学业'],
    '用条理化写作、规范流程或学习成果澄清复杂问题。', '注意误填、错漏或形式掩盖实质，重要文书宜复核。'),
  star(18, 'wenqu', '文曲', 'auspicious', '六吉星', '水', ['表达', '审美', '创意'],
    '通过细腻表达、创意或艺术才华建立理解与共鸣。', '修辞过多易让事实模糊，把意见与证据说清楚。'),
  star(19, 'tiankui', '天魁', 'auspicious', '六吉星', '火', ['提携', '举荐', '机会'],
    '向合适的前辈展示成果，以公开引荐接触新的机会。', '获得推荐后仍须交付，宜及早准备可核验的成果。'),
  star(20, 'tianyue', '天钺', 'auspicious', '六吉星', '火', ['援引', '解围', '隐助'],
    '留意通过间接渠道到来的支持，借熟悉情势的人解围。', '隐性支持的范围往往有限，关键环节需主动确认。'),
  star(21, 'lucun', '禄存', 'auspicious', '禄马', '土', ['实利', '存量', '稳定'],
    '依靠可以兑现的收入、储备或长期支持稳住基本盘。', '资源可能附带约束，宜核对可调度的额度与条件。'),
  star(22, 'tianma', '天马', 'auspicious', '禄马', '火', ['迁动', '奔走', '跨域'],
    '主动移动或转换渠道，以外部连接打开新的空间。', '持续奔走会推高成本，先明确每次移动的目的。'),
  star(23, 'qingyang', '擎羊', 'malefic', '六煞星', '金', ['锋芒', '冲突', '切割'],
    '适合直接划清边界、切开症结或果断清理阻塞。', '措辞与行动稍显过锋便会激化冲突，宜控制力度。'),
  star(24, 'tuoluo', '陀罗', 'malefic', '六煞星', '金', ['迟滞', '纠缠', '磨炼'],
    '借耐心和重复校正打磨薄弱环节，逐个解开卡点。', '防被长期消耗拖住，定期回看投入是否有效。'),
  star(25, 'huoxing', '火星', 'malefic', '六煞星', '火', ['突发', '加速', '爆发'],
    '由明确触发点迅速聚力，适合短时间集中推进。', '速度可能超过判断，先留出小范围试验和缓冲。'),
  star(26, 'lingxing', '铃星', 'malefic', '六煞星', '火', ['暗压', '警觉', '骤响'],
    '留心长期累积的信号，在集中爆发前预作安排。', '未说开的不满或隐性压力可能突然显露。'),
  star(27, 'dikong', '地空', 'malefic', '六煞星', '火', ['落空', '抽离', '想象'],
    '向旧框架留白，以重新定义问题开辟想象空间。', '想法或预期可能缺少现实载体，宜尽早做验证。'),
  star(28, 'dijie', '地劫', 'malefic', '六煞星', '火', ['耗损', '断续', '再整'],
    '通过盘点损耗减少无效投入，腾出资源重整。', '留意资源中断与意外开支，为关键环节准备余量。'),
];

export const ZIWEI_CARD_SPREADS: Record<ZiweiCardSpread, {
  nameZh: string;
  count: number;
  slots: (mode?: ZiweiCardThreeMode) => Array<{ name: string; role: string }>;
}> = {
  single: {
    nameZh: '单星直断',
    count: 1,
    slots: () => [{ name: '核心', role: '所问之事的核心与首要观察点' }],
  },
  three: {
    nameZh: '三才流转',
    count: 3,
    slots: (mode = 'time') => mode === 'time'
      ? [
          { name: '起因', role: '已形成的条件与事态由来' },
          { name: '现状', role: '眼下最活跃的力量' },
          { name: '趋势', role: '沿当前条件推进的可能走向' },
        ]
      : [
          { name: '处境', role: '目前所处的位置与局面' },
          { name: '阻力', role: '需要识别与处理的牵制' },
          { name: '建议', role: '可以着手的应对方式' },
        ],
  },
  five: {
    nameZh: '五星格局',
    count: 5,
    slots: () => [
      { name: '阵眼', role: '贯穿局势的核心课题' },
      { name: '根基', role: '已有条件与资源底盘' },
      { name: '助力', role: '可借势的人事与条件' },
      { name: '阻力', role: '需要管理的冲突与成本' },
      { name: '趋势', role: '诸力相互影响后的可能走向' },
    ],
  },
  relationship: {
    nameZh: '关系合参',
    count: 5,
    slots: () => [
      { name: '我方', role: '我方处境与诉求' },
      { name: '对方', role: '对方在互动中呈现的位置' },
      { name: '联系', role: '双方共同维系的基础' },
      { name: '张力', role: '目前互动中的摩擦与阻碍' },
      { name: '建议', role: '可以尝试的沟通或调整' },
    ],
  },
  decision: {
    nameZh: '抉择两难',
    count: 5,
    slots: () => [
      { name: '决策核心', role: '两条路径共同面对的决策条件' },
      { name: '甲案机会', role: '选择甲案可以借力之处' },
      { name: '甲案代价', role: '选择甲案需要承担的成本' },
      { name: '乙案机会', role: '选择乙案可以借力之处' },
      { name: '乙案代价', role: '选择乙案需要承担的成本' },
    ],
  },
};

export const ZIWEI_CARDS_SCHOOL_LABELS = {
  xingqing: {
    label: '星情主辅制化派',
    task: '以牌位串联主星星情、吉辅和煞曜，结合各牌警示解释相互制约。',
    basis: '紫微星曜星情及主辅煞分工',
  },
  'sihua-geju': {
    label: '四化引动与格局派',
    task: '依据实际命中的禄权科忌和牌间组合，说明局势如何被加强、消耗或牵制。',
    basis: '十天干通行四化表及紫微星曜组合',
  },
} as const;

export interface DrawnZiweiCard {
  positionIndex: number;
  positionName: string;
  positionRole: string;
  card: ZiweiCardDefinition;
  siHua: ZiweiCardSihua | null;
}

export interface ZiweiCardCombination {
  id: string;
  name: string;
  kind: 'auspicious' | 'caution' | 'balance';
  /** 组成此组合的星牌 ID，按牌位顺序。 */
  cards: string[];
  note: string;
}
