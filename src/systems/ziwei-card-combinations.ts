import type { DrawnZiweiCard, ZiweiCardCombination } from './ziwei-cards';

type CombinationMeta = Omit<ZiweiCardCombination, 'cards'>;
type Match = { cards: string[]; name?: string };
type Rule = CombinationMeta & { match: (drawn: DrawnZiweiCard[]) => Match };

function select(drawn: DrawnZiweiCard[], members: readonly string[]) {
  return drawn.map(({ card }) => card.id).filter((id) => members.includes(id));
}

function malefics(drawn: DrawnZiweiCard[]) {
  return drawn.filter(({ card }) => card.group === 'malefic').map(({ card }) => card.id);
}

const pairedCombinations: ReadonlyArray<CombinationMeta & { members: readonly [string, string] }> = [
  { id: 'zi-fu', name: '紫府同会', kind: 'auspicious', members: ['ziwei', 'tianfu'],
    note: '统筹与储备相互支持，适合先定权责，再调资源。' },
  { id: 'ri-yue', name: '日月并明', kind: 'balance', members: ['taiyang', 'taiyin'],
    note: '台前担当与幕后积累相参，留心两者的节奏。' },
  { id: 'fu-xiang', name: '府相朝垣', kind: 'auspicious', members: ['tianfu', 'tianxiang'],
    note: '资源与制度相配，适合以清晰规则达成稳定协作。' },
  { id: 'lu-ma', name: '禄马交驰', kind: 'auspicious', members: ['lucun', 'tianma'],
    note: '用手中资源支持迁动，让外部机会有可兑现的基础。' },
  { id: 'zuo-you', name: '左右同辅', kind: 'auspicious', members: ['zuofu', 'youbi'],
    note: '实务分担与机动补位同时可用，宜明确各自分工。' },
  { id: 'chang-qu', name: '昌曲文曜', kind: 'auspicious', members: ['wenchang', 'wenqu'],
    note: '规范与表达相长，适合整理、学习、创作或求同。' },
  { id: 'kui-yue', name: '魁钺贵助', kind: 'auspicious', members: ['tiankui', 'tianyue'],
    note: '公开引荐和幕后支援可相互带动，宜落实支持的条件。' },
  { id: 'huo-tan', name: '火贪', kind: 'balance', members: ['tanlang', 'huoxing'],
    note: '欲求与行动骤然升温，抓住启动时机也需控制投入。' },
  { id: 'ling-tan', name: '铃贪', kind: 'balance', members: ['tanlang', 'lingxing'],
    note: '潜在欲求遇触发点集中显现，宜识别持续性与压力来源。' },
];


const combinationRules: Rule[] = [
  { id: 'sha-po-lang', name: '杀破狼', kind: 'balance',
    note: '开拓、决断与改组相互牵动，宜核对承接能力与变动成本。',
    match: (drawn) => {
      const cards = select(drawn, ['tanlang', 'qisha', 'pojun']);
      return { cards: cards.length >= 2 ? cards : [], name: cards.length === 3 ? '杀破狼（全格）' : '杀破狼（半格）' };
    } },
  { id: 'ji-yue-tong-liang', name: '机月同梁', kind: 'balance',
    note: '谋划、协调与护持相配，适合借流程和积累稳步推进。',
    match: (drawn) => {
      const cards = select(drawn, ['tianji', 'taiyin', 'tiantong', 'tianliang']);
      if (cards.length >= 3) return { cards };
      return { cards: cards.includes('tiantong') && cards.includes('tianliang') ? cards : [], name: '机月同梁（同梁）' };
    } },
  ...pairedCombinations.map(({ members, ...meta }) => ({
    ...meta,
    match: (drawn: DrawnZiweiCard[]) => {
      const cards = select(drawn, members);
      return { cards: cards.length === members.length ? cards : [] };
    },
  })),
  { id: 'yang-tuo', name: '羊陀夹压', kind: 'caution',
    note: '正面冲撞与反复拖延并存，宜分别应对急处与久处。',
    match: (drawn) => {
      const cards = select(drawn, ['qingyang', 'tuoluo']);
      return { cards: cards.length === 2 ? cards : [] };
    } },
  { id: 'double-malefic', name: '双煞交并', kind: 'caution',
    note: '多个阻力同时出现，宜逐一定位并安排缓冲。',
    match: (drawn) => {
      const cards = malefics(drawn);
      return { cards: cards.length >= 2 && !(cards.includes('qingyang') && cards.includes('tuoluo')) ? cards : [] };
    } },
  { id: 'kong-jie', name: '空劫耗散', kind: 'caution',
    note: '现实资源与预期存在落差的可能，宜核验落实条件和耗损。',
    match: (drawn) => ({ cards: select(drawn, ['dikong', 'dijie']) }) },
  { id: 'lu-meets-kong-jie', name: '化禄逢空劫', kind: 'balance',
    note: '收益或手中资源受到空劫牵制，重在核实兑现与留存。',
    match: (drawn) => {
      const kongjie = select(drawn, ['dikong', 'dijie']);
      const lu = drawn.filter(({ card, siHua }) => siHua === '化禄' || card.id === 'lucun').map(({ card }) => card.id);
      return {
        cards: kongjie.length && lu.length ? select(drawn, [...lu, ...kongjie]) : [],
        name: lu.some((id) => id !== 'lucun') ? '化禄逢空劫' : '禄存逢空劫',
      };
    } },
  { id: 'ji-meets-malefic', name: '化忌叠煞', kind: 'caution',
    note: '化忌所指的牵挂或阻滞被煞曜放大，宜优先处理共同的卡点。',
    match: (drawn) => {
      const ji = drawn.find(({ siHua }) => siHua === '化忌');
      const sha = malefics(drawn);
      return { cards: ji && sha.length ? select(drawn, [ji.card.id, ...sha]) : [] };
    } },
];

export const ZIWEI_CARD_COMBINATION_COUNT = combinationRules.length;

export function findZiweiCardCombinations(drawn: DrawnZiweiCard[]): ZiweiCardCombination[] {
  return combinationRules.flatMap(({ match, ...meta }) => {
    const { cards, name = meta.name } = match(drawn);
    return cards.length ? [{ ...meta, name, cards }] : [];
  });
}
