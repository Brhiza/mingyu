import type { z } from 'zod';
import type { tarotInput } from '../schema';
import reference from './tarot-data.json';
import { randomContext } from './random';
import { resolveTarotReversalMode, TAROT_REVERSAL_RATES, type TarotReversalMode } from './defaults';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt-selection';
import { evaluateTarotSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { buildMethodSituationDigest } from './situation-digest';

type Input = z.infer<typeof tarotInput>;
type Spread = keyof typeof reference.spreads;
const majorDeck = reference.cards.filter((card) => card.type === '大阿卡纳');
type Card = { id: number; name: string; position: string; reversed: boolean; keywords: string[]; element: string; archetype: string };
type DignityCard = Pick<Card, 'id' | 'name' | 'position' | 'reversed' | 'element'>;
type ClusterCard = Pick<Card, 'id' | 'name' | 'position'>;

export type TarotElement = 'Fire' | 'Water' | 'Air' | 'Earth';

export interface MajorArcanaElementMeta {
  id: number;
  rwsNumber: number;
  gdNumber: number;
  nameZh: string;
  nameEn: string;
  astrology: string;
  hebrewLetter: string;
  element: TarotElement;
}

export const MAJOR_ARCANA_ELEMENTS: readonly MajorArcanaElementMeta[] = [
  { id: 1, rwsNumber: 0,  gdNumber: 0,  nameZh: '愚者',     nameEn: 'The Fool',            astrology: 'Air (Uranus)',  hebrewLetter: 'Aleph (א)',   element: 'Air'   },
  { id: 2, rwsNumber: 1,  gdNumber: 1,  nameZh: '魔术师',   nameEn: 'The Magician',        astrology: 'Mercury',       hebrewLetter: 'Beth (ב)',    element: 'Air'   },
  { id: 3, rwsNumber: 2,  gdNumber: 2,  nameZh: '女祭司',   nameEn: 'The High Priestess',  astrology: 'Moon',          hebrewLetter: 'Gimel (ג)',   element: 'Water' },
  { id: 4, rwsNumber: 3,  gdNumber: 3,  nameZh: '女皇',     nameEn: 'The Empress',         astrology: 'Venus',         hebrewLetter: 'Daleth (ד)',  element: 'Earth' },
  { id: 5, rwsNumber: 4,  gdNumber: 4,  nameZh: '皇帝',     nameEn: 'The Emperor',         astrology: 'Aries',         hebrewLetter: 'Heh (ה)',     element: 'Fire'  },
  { id: 6, rwsNumber: 5,  gdNumber: 5,  nameZh: '教皇',     nameEn: 'The Hierophant',      astrology: 'Taurus',        hebrewLetter: 'Vav (ו)',     element: 'Earth' },
  { id: 7, rwsNumber: 6,  gdNumber: 6,  nameZh: '恋人',     nameEn: 'The Lovers',          astrology: 'Gemini',        hebrewLetter: 'Zain (ז)',    element: 'Air'   },
  { id: 8, rwsNumber: 7,  gdNumber: 7,  nameZh: '战车',     nameEn: 'The Chariot',         astrology: 'Cancer',        hebrewLetter: 'Cheth (ח)',   element: 'Water' },
  { id: 9, rwsNumber: 8,  gdNumber: 11, nameZh: '力量',     nameEn: 'Strength',            astrology: 'Leo',           hebrewLetter: 'Teth (ט)',    element: 'Fire'  },
  { id: 10, rwsNumber: 9,  gdNumber: 9,  nameZh: '隐士',     nameEn: 'The Hermit',          astrology: 'Virgo',         hebrewLetter: 'Yod (י)',     element: 'Earth' },
  { id: 11, rwsNumber: 10, gdNumber: 10, nameZh: '命运之轮', nameEn: 'Wheel of Fortune',    astrology: 'Jupiter',       hebrewLetter: 'Kaph (כ)',    element: 'Fire'  },
  { id: 12, rwsNumber: 11, gdNumber: 8,  nameZh: '正义',     nameEn: 'Justice',             astrology: 'Libra',         hebrewLetter: 'Lamed (ל)',   element: 'Air'   },
  { id: 13, rwsNumber: 12, gdNumber: 12, nameZh: '倒吊人',   nameEn: 'The Hanged Man',      astrology: 'Water (Neptune)', hebrewLetter: 'Mem (מ)',    element: 'Water' },
  { id: 14, rwsNumber: 13, gdNumber: 13, nameZh: '死神',     nameEn: 'Death',               astrology: 'Scorpio',       hebrewLetter: 'Nun (נ)',     element: 'Water' },
  { id: 15, rwsNumber: 14, gdNumber: 14, nameZh: '节制',     nameEn: 'Temperance',          astrology: 'Sagittarius',   hebrewLetter: 'Samekh (ס)',  element: 'Fire'  },
  { id: 16, rwsNumber: 15, gdNumber: 15, nameZh: '恶魔',     nameEn: 'The Devil',           astrology: 'Capricorn',     hebrewLetter: 'Ayin (ע)',    element: 'Earth' },
  { id: 17, rwsNumber: 16, gdNumber: 16, nameZh: '塔',     nameEn: 'The Tower',           astrology: 'Mars',          hebrewLetter: 'Peh (פ)',     element: 'Fire'  },
  { id: 18, rwsNumber: 17, gdNumber: 17, nameZh: '星星',     nameEn: 'The Star',            astrology: 'Aquarius',      hebrewLetter: 'Tzaddi (צ)',  element: 'Air'   },
  { id: 19, rwsNumber: 18, gdNumber: 18, nameZh: '月亮',     nameEn: 'The Moon',            astrology: 'Pisces',        hebrewLetter: 'Qoph (ק)',    element: 'Water' },
  { id: 20, rwsNumber: 19, gdNumber: 19, nameZh: '太阳',     nameEn: 'The Sun',             astrology: 'Sun',           hebrewLetter: 'Resh (ר)',    element: 'Fire'  },
  { id: 21, rwsNumber: 20, gdNumber: 20, nameZh: '审判',     nameEn: 'Judgement',           astrology: 'Fire (Pluto)',  hebrewLetter: 'Shin (ש)',    element: 'Fire'  },
  { id: 22, rwsNumber: 21, gdNumber: 21, nameZh: '世界',     nameEn: 'The World',           astrology: 'Saturn',        hebrewLetter: 'Tav (ת)',     element: 'Earth' },
];

const ELEMENT_LABELS = { Fire: '火', Water: '水', Air: '风', Earth: '土' } as const;
const MINOR_ELEMENT_KEYS: Readonly<Record<string, TarotElement | undefined>> = { 火: 'Fire', 水: 'Water', 风: 'Air', 土: 'Earth' };
const ELEMENT_WEIGHTS = {
  Fire: { Fire: 2, Water: -2, Air: 1, Earth: 0 },
  Water: { Fire: -2, Water: 2, Air: 0, Earth: 1 },
  Air: { Fire: 1, Water: 0, Air: 2, Earth: -2 },
  Earth: { Fire: 0, Water: 1, Air: -2, Earth: 2 },
} as const;
const ELEMENT_RELATIONS = { 2: '同类强化', 1: '相互助长', 0: '中性并置', [-2]: '相互制约' } as const;

export type DignityReversalStrategy = 'preserve' | 'attenuate';
const DIGNITY_LABELS = {
  very_strong: '极强旺',
  strengthened: '增力',
  neutral: '中和',
  weakened: '受制',
  ill_dignified: '严重受克',
} as const;
export type DignityTier = keyof typeof DIGNITY_LABELS;

function dignityElement(card: DignityCard): TarotElement {
  const major = MAJOR_ARCANA_ELEMENTS[card.id - 1];
  const element = major?.element ?? MINOR_ELEMENT_KEYS[elementName(card)];
  if (!element) throw new Error(`塔罗牌${card.name}缺少四元素归属。`);
  return element;
}

export function analyzeElementalDignities(cards: readonly DignityCard[], strategy: DignityReversalStrategy = 'preserve') {
  const elements = cards.map(dignityElement);
  return cards.map((card, index) => {
    const element = elements[index];
    const neighbors = [index - 1, index + 1].flatMap((neighborIndex) => {
      const neighbor = cards[neighborIndex];
      if (!neighbor) return [];
      const neighborElement = elements[neighborIndex];
      const baseWeight = ELEMENT_WEIGHTS[element][neighborElement];
      const weight = strategy === 'attenuate' && neighbor.reversed ? baseWeight * 0.5 : baseWeight;
      return [{
        index: neighborIndex,
        name: neighbor.name,
        side: neighborIndex < index ? '左邻' : '右邻',
        element: ELEMENT_LABELS[neighborElement],
        relation: ELEMENT_RELATIONS[baseWeight],
        baseWeight,
        weight,
      }];
    });
    const rawScore = neighbors.reduce((sum, neighbor) => sum + neighbor.weight, 0);
    const [left, right] = neighbors;
    const counterbalanced = left && right && (
      left.baseWeight * right.baseWeight < 0 || ELEMENT_WEIGHTS[elements[index - 1]][elements[index + 1]] === -2
    );
    // 一助一克或两邻互克时限制分差，并将三联牌的评级归为中和。
    const score = counterbalanced ? Math.max(-1, Math.min(1, rawScore)) : rawScore;
    const tier: DignityTier = counterbalanced ? 'neutral'
      : score >= 3 || (neighbors.length === 1 && score === 2) ? 'very_strong'
      : score >= 1 ? 'strengthened'
        : score <= -3 ? 'ill_dignified'
          : score <= -1 ? 'weakened'
            : 'neutral';
    return {
      index, id: card.id, name: card.name, position: card.position, element: ELEMENT_LABELS[element],
      neighbors, score, tier, label: DIGNITY_LABELS[tier],
      reversedHostility: strategy === 'attenuate' && card.reversed && neighbors.some((neighbor) => neighbor.baseWeight === -2),
    };
  });
}

const RANK_LABELS = {
  '1': '王牌', '2': '二', '3': '三', '4': '四', '5': '五', '6': '六', '7': '七', '8': '八', '9': '九', '10': '十',
  Page: '侍从', Knight: '骑士', Queen: '王后', King: '国王',
} as const;
type ClusterRank = keyof typeof RANK_LABELS;
type ClusterCount = 2 | 3 | 4;
const RANK_BY_SUFFIX = new Map<string, ClusterRank>(Object.entries(RANK_LABELS).map(([key, label]) => [label, key as ClusterRank]));

export interface ClusteringMeaning {
  rankKey: ClusterRank;
  count: ClusterCount;
  themeZh: string;
  keywords: readonly string[];
}

export const NUMEROLOGY_CLUSTER_TABLE: readonly ClusteringMeaning[] = [
  { rankKey: '1', count: 2, themeZh: '契约与联结的开端', keywords: ['合作', '伙伴关系', '新居或新项目签约'] },
  { rankKey: '1', count: 3, themeZh: '好消息与创造力迸发', keywords: ['吉兆', '喜讯将至', '多方资源到位'] },
  { rankKey: '1', count: 4, themeZh: '极大动能与不可逆转折', keywords: ['重大启程', '极强潜能', '切忌草率决定'] },
  { rankKey: '2', count: 2, themeZh: '结盟或情感/事务协议', keywords: ['双边协商', '默契', '二元选择浮现'] },
  { rankKey: '2', count: 3, themeZh: '局面更迭与重构', keywords: ['多重变动', '重新结盟', '计划调整'] },
  { rankKey: '2', count: 4, themeZh: '众人聚会与商议', keywords: ['团体会议', '共识达成', '频繁沟通'] },
  { rankKey: '3', count: 2, themeZh: '初步成果与协作推进', keywords: ['分工', '初期进展', '三角互动'] },
  { rankKey: '3', count: 3, themeZh: '变数与信息失真风险', keywords: ['环境易变', '言辞误导', '须核实细节'] },
  { rankKey: '3', count: 4, themeZh: '高度创造力与意志贯彻', keywords: ['坚毅决断', '创作爆发', '目标推进'] },
  { rankKey: '4', count: 2, themeZh: '稳固基础与暂停喘息', keywords: ['休憩', '结构稳定', '保守防御'] },
  { rankKey: '4', count: 3, themeZh: '辛勤耕耘与长期建设', keywords: ['繁重劳作', '按部就班', '积累期'] },
  { rankKey: '4', count: 4, themeZh: '安足稳固与安全保障', keywords: ['安全感', '财务/生活安定', '根基稳固'] },
  { rankKey: '5', count: 2, themeZh: '摩擦、分歧或试探', keywords: ['观念冲突', '小竞争', '失衡'] },
  { rankKey: '5', count: 3, themeZh: '日常规律中隐藏的秩序调整', keywords: ['例行事务', '磨合后趋稳', '结构微调'] },
  { rankKey: '5', count: 4, themeZh: '激烈竞争与动荡争执', keywords: ['多方角力', '不和', '压力测试'] },
  { rankKey: '6', count: 2, themeZh: '互助回馈与情感共鸣', keywords: ['双向奔赴', '善意交换', '和解'] },
  { rankKey: '6', count: 3, themeZh: '阶段性成就与认可', keywords: ['突破', '荣誉', '顺利达成'] },
  { rankKey: '6', count: 4, themeZh: '融洽团体与普遍和谐', keywords: ['同袍情谊', '社交畅旺', '喜悦共融'] },
  { rankKey: '7', count: 2, themeZh: '私密情愫或暗中筹划', keywords: ['深情牵绊', '私下评估', '神秘联结'] },
  { rankKey: '7', count: 3, themeZh: '意外好运与贵人暗助', keywords: ['幸运降临', '突发转机', '直觉准确'] },
  { rankKey: '7', count: 4, themeZh: '暗流、阴谋或损耗', keywords: ['欺瞒', '财务流失', '须防暗算'] },
  { rankKey: '8', count: 2, themeZh: '意外消息与短暂动向', keywords: ['突发奇想', '惊喜讯息', '短期变动'] },
  { rankKey: '8', count: 3, themeZh: '关系或合作传来佳音', keywords: ['感情进展', '婚恋/合作喜讯', '积极回音'] },
  { rankKey: '8', count: 4, themeZh: '长途奔波与高频消息', keywords: ['出行远游', '信息密集', '高速推进'] },
  { rankKey: '9', count: 2, themeZh: '正式文书与契约签署', keywords: ['法律文件', '合同', '书面确认'] },
  { rankKey: '9', count: 3, themeZh: '身心丰盛与健康富足', keywords: ['兴旺', '康复', '资源充沛'] },
  { rankKey: '9', count: 4, themeZh: '高度成就与丰厚回报', keywords: ['愿望达成', '荣誉加身', '圆满临近'] },
  { rankKey: '10', count: 2, themeZh: '新工作机会与顺遂转运', keywords: ['入职/升迁', '好运开启', '周期交替'] },
  { rankKey: '10', count: 3, themeZh: '法律纠纷或权责重负', keywords: ['诉讼', '官司/合规问题', '责任过载'] },
  { rankKey: '10', count: 4, themeZh: '辉煌凯旋与彻底圆满', keywords: ['大获全胜', '周期完结', '若逆位则先难后成'] },
  { rankKey: 'Page',   count: 2, themeZh: '少年意气或同伴争执', keywords: ['口舌', '不成熟碰撞', '消息互传'] },
  { rankKey: 'Page',   count: 3, themeZh: '社交活跃与轻快聚会', keywords: ['聚会', '青春活力', '趣味探索'] },
  { rankKey: 'Page',   count: 4, themeZh: '学校、教育与青年群体', keywords: ['校园/培训', '新观念涌动', '求学进修'] },
  { rankKey: 'Knight', count: 2, themeZh: '故人重逢与往事重启', keywords: ['旧友再会', '重拾旧案', '迅速奔赴'] },
  { rankKey: 'Knight', count: 3, themeZh: '小型行动团队或男性聚会', keywords: ['同好会', '行动力集合', '竞技切磋'] },
  { rankKey: 'Knight', count: 4, themeZh: '疾风骤雨般的急速行动', keywords: ['事态极速推进', '不可拖延', '差旅频繁'] },
  { rankKey: 'Queen',  count: 2, themeZh: '暗中较劲或闺阁闲话', keywords: ['流言', '竞争暗涌', '情绪敏感'] },
  { rankKey: 'Queen',  count: 3, themeZh: '有益的女性贵人与支持网络', keywords: ['女性友人相助', '包容滋养', '柔和协同'] },
  { rankKey: 'Queen',  count: 4, themeZh: '深度情感场域与女性集会', keywords: ['核心圈层聚会', '直觉共鸣', '逆位防失和'] },
  { rankKey: 'King',   count: 2, themeZh: '强强联合与商业合伙', keywords: ['商业结盟', '权责对等合作', '战略共治'] },
  { rankKey: 'King',   count: 3, themeZh: '权势人物与高层决策圈', keywords: ['权威介入', '高层会议', '重大议题定夺'] },
  { rankKey: 'King',   count: 4, themeZh: '至高荣誉与同侪敬重', keywords: ['大业成局', '权威加冕', '重要公共事务'] },
];

function clusterRank(card: Pick<Card, 'id' | 'name'>): ClusterRank | undefined {
  if (card.id <= majorDeck.length) return undefined;
  const suffix = card.name.slice(2);
  return suffix === '侍者' ? 'Page' : RANK_BY_SUFFIX.get(suffix);
}

function isCourtCard(card: Card): boolean {
  const rank = clusterRank(card);
  return rank === 'Page' || rank === 'Knight' || rank === 'Queen' || rank === 'King';
}

export function analyzeNumerologyClusters(cards: readonly ClusterCard[]) {
  const groups = new Map<ClusterRank, Array<ClusterCard & { index: number }>>();
  for (const [index, { id, name, position }] of cards.entries()) {
    const rank = clusterRank({ id, name });
    if (!rank) continue;
    const member = { id, name, position, index };
    const group = groups.get(rank);
    if (group) group.push(member);
    else groups.set(rank, [member]);
  }
  return NUMEROLOGY_CLUSTER_TABLE.flatMap((meaning) => {
    const members = groups.get(meaning.rankKey);
    if (members?.length !== meaning.count) return [];
    const kind = Number.isInteger(Number(meaning.rankKey)) ? '同数' : '同阶';
    return [{ ...meaning, keywords: [...meaning.keywords], kind, rankLabel: RANK_LABELS[meaning.rankKey], members }];
  });
}

type Data = {
  spreadType: Spread; spreadName: string; cards: Card[]; timestamp: number;
  draw: { deckSize: number; method: string; reversalMode?: TarotReversalMode; order: { index: number; position: string; cardId: number; cardName: string; orientation: string }[] };
  evidenceAnalysis: ReturnType<typeof analyze>;
};

function elementName(card: Pick<Card, 'element'>) { return card.element.split('（')[0]; }
function elementRelation(first: Card, second: Card) {
  if (elementName(first) === '大阿卡纳' || elementName(second) === '大阿卡纳') return '核心课题介入';
  return ELEMENT_RELATIONS[ELEMENT_WEIGHTS[dignityElement(first)][dignityElement(second)]];
}

const MINOR_ELEMENTS = ['火', '水', '风', '土'] as const;

export function analyzeTarotRelations(cards: Card[], strategy: DignityReversalStrategy = 'preserve') {
  const evidence = analyze(cards, strategy);
  const structure = summarizeTarotRelations(cards, evidence);
  return { ...structure, text: [structure.text, formatTarotDignityEvidence(evidence)].filter(Boolean).join('\n') };
}

function summarizeTarotRelations(cards: Card[], { elementalDignities, numerologyClusters }: Data['evidenceAnalysis']) {
  const total = cards.length;
  const elementCounts: Record<string, number> = { 火: 0, 水: 0, 风: 0, 土: 0, 大阿卡纳: 0 };
  for (const card of cards) {
    const el = elementName(card);
    elementCounts[el] = (elementCounts[el] ?? 0) + 1;
  }

  const minorCounts = MINOR_ELEMENTS.map((el) => ({ el, count: elementCounts[el] }));
  const maxMinor = Math.max(...minorCounts.map((item) => item.count));
  const dominantElements = maxMinor > 0 ? minorCounts.filter((item) => item.count === maxMinor).map((item) => item.el) : [];
  const missingElements = minorCounts.filter((item) => item.count === 0).map((item) => item.el);
  const elementSummary =
    maxMinor === 0
      ? `全为大阿卡纳（${total} 张），无小阿卡纳四元素分布`
      : `四元素分布：火 ${elementCounts['火']}、水 ${elementCounts['水']}、风 ${elementCounts['风']}、土 ${elementCounts['土']}；主导：${dominantElements.join('/')}（各 ${maxMinor} 张）；缺失：${missingElements.length ? missingElements.join('、') : '四元素俱全'}`;

  const majorCards = cards.filter((c) => c.id <= 22);
  const courtCards = cards.filter(isCourtCard);
  const pipCount = total - majorCards.length - courtCards.length;
  const majorRatio = total > 0 ? Math.round((majorCards.length / total) * 100) : 0;
  const majorSummary = `大阿卡纳 ${majorCards.length}/${total} 张（${majorRatio}%${majorCards.length ? `，落位：${majorCards.map((c) => `${c.position}·${c.name}`).join('、')}` : ''}）；宫廷牌 ${courtCards.length} 张；数字牌 ${pipCount} 张`;

  const reversedCards = cards.filter((c) => c.reversed);
  const uprightCount = total - reversedCards.length;
  const reversedRatio = total > 0 ? Math.round((reversedCards.length / total) * 100) : 0;
  let orientationSwitches = 0;
  for (let i = 1; i < total; i += 1) {
    if (cards[i].reversed !== cards[i - 1].reversed) orientationSwitches += 1;
  }
  const tensionSummary =
    reversedCards.length === 0
      ? `全正位（${total}/${total} 张），能量外显直行`
      : reversedCards.length === total
        ? `全逆位（${total}/${total} 张），整体内化或受阻张力集中`
        : `正位 ${uprightCount} 张、逆位 ${reversedCards.length} 张（逆位占 ${reversedRatio}%），相邻正逆切换 ${orientationSwitches} 次；逆位落位：${reversedCards.map((c) => `${c.position}·${c.name}`).join('、')}`;

  const adjacentCounts = new Map<string, number>();
  for (let i = 1; i < total; i += 1) {
    const rel = elementRelation(cards[i - 1], cards[i]);
    adjacentCounts.set(rel, (adjacentCounts.get(rel) ?? 0) + 1);
  }
  const adjacentSummary = [...adjacentCounts.entries()].map(([rel, cnt]) => `${rel} ${cnt} 组`).join('、');

  let arcSummary: string;
  if (total === 0) {
    arcSummary = '当前无牌';
  } else if (total === 1) {
    const only = cards[0];
    arcSummary = `单牌聚焦：「${only.position}」${only.name}（${only.reversed ? '逆位' : '正位'}，${elementName(only)}）`;
  } else {
    const first = cards[0];
    const last = cards[total - 1];
    const shift =
      !first.reversed && !last.reversed
        ? '正位起手→正位收束'
        : first.reversed && last.reversed
          ? '逆位起手→逆位收束'
          : first.reversed && !last.reversed
            ? '逆位起手→正位转明'
            : '正位起手→逆位转收';
    arcSummary = `首尾演变：「${first.position}」${first.name}（${first.reversed ? '逆位' : '正位'}·${elementName(first)}）→「${last.position}」${last.name}（${last.reversed ? '逆位' : '正位'}·${elementName(last)}），首尾元素关系：${elementRelation(first, last)}，正逆转向：${shift}${adjacentSummary ? `；相邻呼应统计：${adjacentSummary}` : ''}`;
  }

  const lines = [
    `元素分布与失衡：${elementSummary}。`,
    `牌阶与大阿卡纳占比：${majorSummary}。`,
    `正逆位张力：${tensionSummary}。`,
    `${arcSummary}。`,
  ];
  return {
    elementCounts,
    dominantElements,
    missingElements,
    majorCount: majorCards.length,
    majorRatio,
    reversedCount: reversedCards.length,
    reversedRatio,
    orientationSwitches,
    elementalDignities,
    numerologyClusters,
    text: lines.join('\n'),
  };
}

function formatTarotDignityEvidence({ elementalDignities, numerologyClusters }: Data['evidenceAnalysis']) {
  const lines = elementalDignities.length ? ['元素尊贵强弱按牌序左右邻位判断。'] : [];
  for (const item of elementalDignities) {
    const neighbors = item.neighbors.map((neighbor) => `${neighbor.side}${neighbor.name}·${neighbor.element}${neighbor.relation}`);
    lines.push(`${item.position}·${item.name}：${item.element}，${item.label}。${neighbors.length ? `${neighbors.join('；')}。` : '单牌无邻位。'}${item.reversedHostility ? '主牌逆位，受克感可能加深。' : ''}`);
  }
  if (numerologyClusters.length) {
    lines.push(`同数与同阶群聚：${numerologyClusters.map((cluster) => `${cluster.kind}·${cluster.count}张${cluster.rankLabel}，${cluster.members.map((card) => `${card.position}·${card.name}`).join('、')}，共振主题为${cluster.themeZh}，可关注${cluster.keywords.join('、')}`).join('；')}。`);
  }
  return lines.join('\n');
}

const tarotSnapshotScope = '离线校验覆盖牌面、牌位、正逆位、抽牌记录和保存时间之间的结构一致性。实际抽牌过程、时间来源和记录真伪需另有凭据。';

function analyze(cards: Card[], strategy: DignityReversalStrategy = 'preserve') {
  const counts = new Map<string, number>();
  for (const card of cards) counts.set(elementName(card), (counts.get(elementName(card)) ?? 0) + 1);
  return {
    cards: cards.map((card) => ({ position: card.position, name: card.name, orientation: card.reversed ? '逆位' : '正位', keywords: card.keywords, element: card.element, archetype: card.archetype })),
    adjacent: cards.slice(1).map((card, index) => ({ first: cards[index].position, second: card.position, elements: [elementName(cards[index]), elementName(card)], relation: elementRelation(cards[index], card) })),
    recurringThemes: [...counts].filter(([, count]) => count > 1).map(([element, count]) => ({ element, count })),
    elementalDignities: analyzeElementalDignities(cards, strategy),
    numerologyClusters: analyzeNumerologyClusters(cards),
    reversalConstraints: cards.filter((card) => card.reversed).map((card) => `${card.position}${card.name}逆位：主题可能受阻、过度、内化或方向偏离，需结合相邻牌位和现实资料。`),
    sources: ['韦特牌组结构及牌阵位置', '黄金黎明元素尊贵规则', '同数与宫廷牌阶群聚规则'],
    limitations: [
      '牌位、牌名、正逆位、关键词与元素是已记录的象征资料，不等于现实事件或他人意图。',
      '逆位可能表示主题受阻、过度、内化或方向偏离，需结合牌位与问题。',
      '元素尊贵和牌阶群聚只描述牌面结构，不应推导现实吉凶或成功率。',
      '抽牌过程和牌面结构不能证明预测有效性。',
      tarotSnapshotScope,
    ],
  };
}

const manualDrawMethods = ['用户逐张抽取牌面', '用户按牌位手工录入'];
const reversalNotes: Record<TarotReversalMode, string> = {
  'upright-only': '仅正位', balanced: '对半 50% 逆位', realistic: '现实洗牌约 30% 逆位',
};
function shuffledDrawMethod(majorOnly: boolean, reversalMode: TarotReversalMode) {
  const prefix = majorOnly ? '22张大阿卡纳' : 'Fisher-Yates ';
  return `${prefix}洗牌定正逆位（${reversalNotes[reversalMode]}）后依牌位顺序取顶牌`;
}

function validateTarotOrientation(reversalMode: TarotReversalMode | undefined, reversed: boolean, index: number) {
  if (reversalMode === 'upright-only' && reversed) throw new Error(`第 ${index + 1} 张塔罗牌为逆位，与仅正位设置不一致。`);
}

export function calculateTarot(input: Input, now: string, randomSource?: () => number) {
  const isMajorOnly = input.tarot?.deckScope === 'major';
  const spreadType = input.tarot?.spread ?? (isMajorOnly ? 'three' : 'single');
  const spread = reference.spreads[spreadType];
  const candidateDeck = isMajorOnly
    ? majorDeck
    : reference.cards;
  const reversalMode: TarotReversalMode = resolveTarotReversalMode(input.tarot?.reversalMode);
  const manual = input.tarot?.manualCards;
  const interactive = input.tarot?.selectionMode === 'interactive';
  if (interactive && !manual) throw new Error('逐张抽取时必须提供塔罗牌面。');
  const cards: Card[] = [];
  let drawMethod: string;
  if (manual) {
    if (manual.length !== spread.cardCount) throw new Error(`${spread.name}需要按牌位录入 ${spread.cardCount} 张牌。`);
    if (new Set(manual.map((item) => item.id)).size !== manual.length) throw new Error('同一牌阵不能重复录入同一张牌。');
    drawMethod = manualDrawMethods[interactive ? 0 : 1];
    for (const [index, item] of manual.entries()) {
      const card = candidateDeck.find((entry) => entry.number === item.id);
      if (!card) throw new Error(`第 ${index + 1} 张塔罗牌无效。`);
      if (interactive) validateTarotOrientation(reversalMode, item.reversed, index);
      cards.push({ id: card.number, name: card.name, position: spread.positions[index], reversed: item.reversed, keywords: [...card.keywords], element: card.element, archetype: card.archetype });
    }
  } else {
    drawMethod = shuffledDrawMethod(isMajorOnly, reversalMode);
    const random = randomContext(randomSource);
    const reversalRate = TAROT_REVERSAL_RATES[reversalMode];
    // 洗牌阶段同步确定整副牌的正逆位，再打乱整副牌堆并依牌位顺序取顶牌
    const shuffled = candidateDeck.map((card) => ({
      card,
      reversed: reversalRate > 0 ? random.sample() < reversalRate : false,
    }));
    for (let index = shuffled.length - 1; index > 0; index--) {
      const target = random.integer(index + 1);
      [shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
    }
    for (let index = 0; index < spread.cardCount; index++) {
      const { card, reversed } = shuffled[index];
      cards.push({ id: card.number, name: card.name, position: spread.positions[index], reversed, keywords: [...card.keywords], element: card.element, archetype: card.archetype });
    }
  }
  const evidenceAnalysis = analyze(cards);
  const data: Data = {
    spreadType, spreadName: spread.name, cards, timestamp: new Date(now).getTime(),
    draw: {
      deckSize: candidateDeck.length,
      method: drawMethod,
      ...(!manual || interactive ? { reversalMode } : {}),
      order: cards.map((card, index) => ({ index: index + 1, position: card.position, cardId: card.id, cardName: card.name, orientation: card.reversed ? '逆位' : '正位' })),
    },
    evidenceAnalysis,
  };
  const summary = {
    title: isMajorOnly ? '大阿卡纳抽牌结果' : '塔罗抽牌结果',
    tags: [
      ...(isMajorOnly ? ['牌组：22张大阿卡纳'] : []),
      `牌阵：${spread.name}`,
      `张数：${cards.length}张`,
    ],
    lines: cards.map((card) => `${card.position}：${card.name}（${card.reversed ? '逆位' : '正位'}）`),
  };
  return { data, summary, prompt: promptForTarot(data, input.question, input.prompt, now) };
}

export function promptForTarot(value: unknown, question: string, options: Input['prompt'], now: string, savedCurrentTime?: string) {
  const selection = resolvePromptSelection('tarot', options);
  const data = (value && typeof value === 'object' ? value : undefined) as Data | undefined;
  if (!data || !Object.hasOwn(reference.spreads, data.spreadType) || !Array.isArray(data.cards)) throw new Error('塔罗牌阵资料不完整。');
  if (!Number.isInteger(data.timestamp) || !Number.isFinite(new Date(data.timestamp).getTime())
    || (savedCurrentTime !== undefined && Date.parse(savedCurrentTime) !== data.timestamp)) {
    throw new Error('塔罗抽牌时间戳与保存时刻不一致或无效。');
  }
  const spread = reference.spreads[data.spreadType];
  const framework = reference.frameworks[data.spreadType];
  if (data.spreadName !== spread.name || data.cards.length !== spread.cardCount) throw new Error('塔罗牌阵名称或牌数不一致。');
  if (new Set(data.cards.map((card) => card?.id)).size !== data.cards.length) throw new Error('塔罗牌阵包含重复牌面。');
  const draw = data.draw;
  if (!draw || (draw.deckSize !== majorDeck.length && draw.deckSize !== reference.cards.length)
    || !Array.isArray(draw.order) || draw.order.length !== data.cards.length || typeof draw.method !== 'string' || !draw.method.trim()) {
    throw new Error('塔罗抽牌记录的牌组或抽牌顺序无效。');
  }
  if (draw.reversalMode !== undefined && !Object.hasOwn(TAROT_REVERSAL_RATES, draw.reversalMode)) throw new Error('塔罗抽牌记录的正逆位配置无效。');
  const majorOnly = draw.deckSize === majorDeck.length;
  const deck = majorOnly ? majorDeck : reference.cards;
  const canonicalCards = data.cards.map((card, index): Card => {
    const canonical = card && deck.find((item) => item.number === card.id);
    if (!canonical || card.name !== canonical.name || card.position !== spread.positions[index] || typeof card.reversed !== 'boolean' || card.element !== canonical.element || card.archetype !== canonical.archetype || JSON.stringify(card.keywords) !== JSON.stringify(canonical.keywords)) {
      throw new Error(`第 ${index + 1} 张塔罗牌的牌组、牌位或牌面资料不一致。`);
    }
    validateTarotOrientation(draw.reversalMode, card.reversed, index);
    const record = draw.order[index];
    if (!record || record.index !== index + 1 || record.position !== card.position
      || record.cardId !== card.id || record.cardName !== card.name || record.orientation !== (card.reversed ? '逆位' : '正位')) {
      throw new Error(`第 ${index + 1} 张塔罗牌与抽牌记录不一致。`);
    }
    return { id: canonical.number, name: canonical.name, position: spread.positions[index],
      reversed: card.reversed, keywords: [...canonical.keywords], element: canonical.element, archetype: canonical.archetype };
  });
  if (!manualDrawMethods.includes(draw.method) && (!draw.reversalMode || draw.method !== shuffledDrawMethod(majorOnly, draw.reversalMode))) {
    throw new Error('塔罗抽牌方式与牌组或正逆位配置不一致。');
  }
  const cards = canonicalCards.map((card) => `${card.position}：${card.name}（${card.reversed ? '逆位' : '正位'}）；关键词：${card.keywords.join('、')}；元素：${card.element}；牌阶：${card.archetype}`).join('\n');
  const evidence = analyze(canonicalCards);
  const isMajorOnly = data.draw?.deckSize === 22;
  const majorCount = canonicalCards.filter((c) => c.id <= 22).length;
  const courtCount = canonicalCards.filter(isCourtCard).length;
  const reversedCount = canonicalCards.filter((c) => c.reversed).length;
  const structureSummary = isMajorOnly
    ? `本次限定使用 22 张大阿卡纳牌组（共 ${canonicalCards.length} 张，无小阿卡纳占比统计意义）；逆位 ${reversedCount}/${canonicalCards.length} 张。`
    : canonicalCards.length === 1
      ? `单牌聚焦（样本量 1 张，不作高低占比统计）；牌阶：${canonicalCards[0].archetype}；${reversedCount ? '逆位' : '正位'}。`
      : `大阿卡纳 ${majorCount}/${canonicalCards.length} 张（${majorCount > canonicalCards.length / 2 ? '宏观阶段转折与核心课题占主导' : majorCount === 0 ? '全为小阿卡纳，聚焦日常具体事务与执行' : '宏观课题与具体执行交织'}）；宫廷牌 ${courtCount} 张；逆位 ${reversedCount}/${canonicalCards.length} 张。`;
  const interactions = evidence.adjacent.map((item) => `${item.first}（${item.elements[0]}）与${item.second}（${item.elements[1]}）：${item.relation}`).join('\n');
  const themes = evidence.recurringThemes.map((item) => `${item.element} ${item.count} 张`).join('；');
  const reversalNotes = evidence.reversalConstraints.join('\n');
  const schools = formatSchoolGuidance(options?.schools, reference.schools, {
    multiNote: '多口径合参：分别依据各口径判断，再比较共同点、分歧与对应牌面依据。',
  });
  const reversalModeLabel = data.draw?.reversalMode === 'upright-only'
    ? '；洗牌模式：仅正位（未启用逆位）'
    : data.draw?.reversalMode === 'balanced'
      ? '；洗牌模式：经典对半（50% 逆位）'
      : data.draw?.reversalMode === 'realistic'
        ? '；洗牌模式：现实洗牌手感（约 30% 逆位）'
        : '';
  const digestLines = buildMethodSituationDigest('tarot', { ...data, cards: canonicalCards }, question);
  const sections = [
    '【传统依据】\n按牌阵位置、正逆位、牌组层次、元素与牌序解读；逆位需结合问题和相邻牌面。',
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【提示词参考时间】\n${now}\n抽牌记录时刻：${new Date(data.timestamp).toISOString()}。`,
    `【离线快照校验】\n${tarotSnapshotScope}`,
    `【占卜资料】\n占法：塔罗；牌阵：${data.spreadName}；共 ${canonicalCards.length} 张${isMajorOnly ? '（仅 22 张大阿卡纳）' : ''}${reversalModeLabel}。\n牌阵结构统计：${structureSummary}\n${cards}`,
    `【牌阵结构与牌间呼应关系】\n${summarizeTarotRelations(canonicalCards, evidence).text}`,
    `【元素尊贵与牌阶群聚】\n${formatTarotDignityEvidence(evidence)}`,
    interactions || reversalNotes ? `【相邻牌元素与逆位结构】\n${[interactions, themes ? `重复牌面主题：${themes}` : '', reversalNotes].filter(Boolean).join('\n')}` : '',
    selection ? `【解读选择】\n${selection.section}` : '',
    formatSchoolAlgorithmSection(evaluateTarotSchoolAlgorithms(data, options?.schools)),
    schools,
    options?.includeClassics ? '【传统资料】\n以韦特体系的牌面、牌位和正逆位资料为依据。' : '',
    `【任务】\n围绕问题逐牌核对牌位、牌名、正逆位、关键词和元素，结合可观察的现实条件。用元素尊贵说明邻位助力与受制，出现同数或同阶群聚时说明共同主题如何落在不同牌位。严禁编造未列出的韦特牌面细节、占星或卡巴拉对应。\n解读主线：${framework.mainLine}\n牌位联动：${framework.connections}\n结论重点：${framework.conclusion}${selection ? `\n${selection.task}` : ''}\n分别说明支持、张力、可能分支与现实前提边界；不要将象征直接当作确定事件。`,
  ].filter(Boolean);
  const text = sections.join('\n\n');
  return { text: `${text}\n\n【问题】\n${question}` };
}
