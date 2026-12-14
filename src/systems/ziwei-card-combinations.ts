import tables from './data/ziwei-card-combinations.json';
import { decisionArms, decisionCore } from './shared/decision-spread';
import type { DrawnZiweiCard, ZiweiCardCombination } from './ziwei-cards-meta';

type CombinationMeta = Omit<ZiweiCardCombination, 'cards'>;
type Match = { cards: string[]; name?: string };
type Rule = CombinationMeta & { match: (drawn: DrawnZiweiCard[]) => Match };

function select(drawn: DrawnZiweiCard[], members: readonly string[]) {
  return drawn.map(({ card }) => card.id).filter((id) => members.includes(id));
}

function malefics(drawn: DrawnZiweiCard[]) {
  return drawn.filter(({ card }) => card.group === 'malefic').map(({ card }) => card.id);
}

const pairedCombinations = tables.pairedCombinations as readonly (CombinationMeta & { members: readonly string[] })[];

const special = tables.specialCombinations as Record<keyof typeof tables.specialCombinations, CombinationMeta>;

const combinationRules: Rule[] = [
  { ...special['sha-po-lang'],
    match: (drawn) => {
      const cards = select(drawn, ['tanlang', 'qisha', 'pojun']);
      return { cards: cards.length >= 2 ? cards : [], name: cards.length === 3 ? '杀破狼（全格）' : '杀破狼（半格）' };
    } },
  { ...special['ji-yue-tong-liang'],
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
  { ...special['yang-tuo'],
    match: (drawn) => {
      const cards = select(drawn, ['qingyang', 'tuoluo']);
      return { cards: cards.length === 2 ? cards : [] };
    } },
  { ...special['double-malefic'],
    match: (drawn) => {
      const cards = malefics(drawn);
      return { cards: cards.length >= 2 && !(cards.includes('qingyang') && cards.includes('tuoluo')) ? cards : [] };
    } },
  { ...special['kong-jie'],
    match: (drawn) => ({ cards: select(drawn, ['dikong', 'dijie']) }) },
  { ...special['lu-meets-kong-jie'],
    match: (drawn) => {
      const kongjie = select(drawn, ['dikong', 'dijie']);
      const lu = drawn.filter(({ card, siHua }) => siHua === '化禄' || card.id === 'lucun').map(({ card }) => card.id);
      return {
        cards: kongjie.length && lu.length ? select(drawn, [...lu, ...kongjie]) : [],
        name: lu.some((id) => id !== 'lucun') ? '化禄逢空劫' : '禄存逢空劫',
      };
    } },
  { ...special['ji-meets-malefic'],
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

/** 决策核心同属两案。各案须用本案三张重新匹配，全阵全格在单案内可能仅为半格。 */
export function decisionCombinationScope(ordered: readonly string[], members: readonly string[]) {
  const [inA, inB] = decisionArms.map(({ pair }) => pair.some((i) => members.includes(ordered[i]!)));
  if (inA && inB) return '跨案对照，不作任一单案成格';
  return inA ? '甲案' : inB ? '乙案' : '共同核心';
}

export function decisionCombinations(drawn: DrawnZiweiCard[]) {
  return decisionArms.map(({ branch, pair }) => {
    const hits = findZiweiCardCombinations([drawn[decisionCore]!, ...pair.map((i) => drawn[i]!)]);
    return `${branch}案：${hits.map(item => item.name).join('、') || '未命中已收录组合'}`;
  }).join('；');
}
