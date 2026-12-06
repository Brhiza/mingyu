import { fillTemplate } from './shared/declarative';
import copy from './data/tarot-interpretation.json';

import tables from './data/tarot-evidence.json';
import type { z } from 'zod';
import { DomainError, inputError } from '../core/domain-error-base';
import { parseIsoTimestamp } from './shared/fixed-offset-time';
import type { tarotInput } from '../schemas/index';
import reference from './tarot-data.json';
import { TAROT_SPREAD_MAP, type TarotSpreadId } from './tarot-spreads-meta';
import { randomContext } from './random';
import { shuffleDeck, suppliedCardDrawMethods as suppliedDrawMethods } from './random-divination';
import { resolveTarotReversalMode, TAROT_REVERSAL_RATES, type TarotReversalMode } from './defaults';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import { evaluateTarotSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { buildMethodSituationDigest } from './situation-digest';

type Input = z.infer<typeof tarotInput>;
type Spread = TarotSpreadId;
const majorDeck = reference.cards.filter((card) => card.type === '大阿卡纳');
type Card = { id: number; name: string; position: string; reversed: boolean; keywords: string[]; element: string; archetype: string };
type DignityCard = Pick<Card, 'id' | 'name' | 'position' | 'reversed' | 'element'>;
type ClusterCard = Pick<Card, 'id' | 'name' | 'position'>;

export type TarotElement = 'Fire' | 'Water' | 'Air' | 'Earth';

export interface MajorArcanaElementMeta {
  id: number;
  rwsNumber: number;
  /** 黄金黎明 Book T 序号（力量=8、正义=11，韦特沿用此序）。 */
  gdNumber: number;
  /** 马赛 / 托特传统序号（正义=8、力量=11）。 */
  marseilleNumber: number;
  nameZh: string;
  nameEn: string;
  astrology: string;
  hebrewLetter: string;
  element: TarotElement;
}

export const MAJOR_ARCANA_ELEMENTS: readonly MajorArcanaElementMeta[] = tables.MAJOR_ARCANA_ELEMENTS as typeof MAJOR_ARCANA_ELEMENTS;

const ELEMENT_LABELS = copy.ELEMENT_LABELS;
const MINOR_ELEMENT_KEYS: Readonly<Record<string, TarotElement | undefined>> = tables.MINOR_ELEMENT_KEYS as typeof MINOR_ELEMENT_KEYS;
const ELEMENT_WEIGHTS = tables.ELEMENT_WEIGHTS as Record<TarotElement, Record<TarotElement, 2 | 1 | 0 | -2>>;
const ELEMENT_RELATIONS = copy.ELEMENT_RELATIONS;

export type DignityReversalStrategy = 'preserve' | 'attenuate';
const DIGNITY_LABELS = tables.DIGNITY_LABELS;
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

const RANK_LABELS = tables.RANK_LABELS;
type ClusterRank = keyof typeof RANK_LABELS;
type ClusterCount = 2 | 3 | 4;
const RANK_BY_SUFFIX = new Map<string, ClusterRank>(Object.entries(RANK_LABELS).map(([key, label]) => [label, key as ClusterRank]));

export interface ClusteringMeaning {
  rankKey: ClusterRank;
  count: ClusterCount;
  themeZh: string;
  keywords: readonly string[];
}

export const NUMEROLOGY_CLUSTER_TABLE = tables.NUMEROLOGY_CLUSTER_TABLE as readonly ClusteringMeaning[];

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

const MINOR_ELEMENTS = tables.MINOR_ELEMENTS;

export function analyzeTarotRelations(cards: Card[], strategy: DignityReversalStrategy = 'preserve') {
  const evidence = analyze(cards, strategy);
  const structure = summarizeTarotRelations(cards, evidence);
  return { ...structure, text: [structure.text, formatTarotDignityEvidence(evidence)].filter(Boolean).join('\n') };
}

function summarizeTarotRelations(cards: Card[], { adjacent, elementalDignities, numerologyClusters }: Data['evidenceAnalysis']) {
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
  const orientationSwitches = adjacent.filter((_, index) => cards[index].reversed !== cards[index + 1].reversed).length;
  const tensionSummary =
    reversedCards.length === 0
      ? `全正位（${total}/${total} 张），能量外显直行`
      : reversedCards.length === total
        ? `全逆位（${total}/${total} 张），整体内化或受阻张力集中`
        : `正位 ${uprightCount} 张、逆位 ${reversedCards.length} 张（逆位占 ${reversedRatio}%），相邻正逆切换 ${orientationSwitches} 次；逆位落位：${reversedCards.map((c) => `${c.position}·${c.name}`).join('、')}`;

  const adjacentCounts = new Map<string, number>();
  for (const { relation } of adjacent) adjacentCounts.set(relation, (adjacentCounts.get(relation) ?? 0) + 1);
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
    const shift = copy.orientationShift[Number(Boolean(first.reversed))][Number(Boolean(last.reversed))];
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

const tarotSnapshotScope = copy.tarotSnapshotScope;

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

const reversalNotes: Record<TarotReversalMode, string> = tables.reversalNotes;
function shuffledDrawMethod(majorOnly: boolean, reversalMode: TarotReversalMode) {
  const prefix = majorOnly ? '22张大阿卡纳' : 'Fisher-Yates ';
  return `${prefix}洗牌定正逆位（${reversalNotes[reversalMode]}）后依牌位顺序取顶牌`;
}

function validateTarotOrientation(reversalMode: TarotReversalMode | undefined, reversed: boolean, index: number, path?: string) {
  if (reversalMode === 'upright-only' && reversed) {
    const message = `第 ${index + 1} 张塔罗牌为逆位，与仅正位设置不一致。`;
    if (path) throw new DomainError('REPROMPT_SNAPSHOT_TAMPERED', message, { path });
    throw inputError(message, 'tarot.manualCards');
  }
}

export function calculateTarot(input: Input, now: string, randomSource?: () => number) {
  const isMajorOnly = input.tarot?.deckScope === 'major';
  const spreadType = input.tarot?.spread ?? (isMajorOnly ? 'three' : 'single');
  const spread = TAROT_SPREAD_MAP[spreadType];
  const candidateDeck = isMajorOnly
    ? majorDeck
    : reference.cards;
  const reversalMode: TarotReversalMode = resolveTarotReversalMode(input.tarot?.reversalMode);
  const supplied = input.tarot?.manualCards;
  const selectionMode = input.tarot?.selectionMode ?? 'manual';
  const shuffled = !supplied || selectionMode !== 'manual';
  if (input.tarot?.selectionMode && !supplied) throw inputError('指定选牌方式时必须提供塔罗牌面。', 'tarot.selectionMode');
  const placeCard = (card: typeof candidateDeck[number], reversed: boolean, index: number): Card => ({
    id: card.number, name: card.name, position: spread.positions[index], reversed,
    keywords: [...card.keywords], element: card.element, archetype: card.archetype,
  });
  let cards: Card[];
  let drawMethod: string;
  if (supplied) {
    if (supplied.length !== spread.cardCount) throw inputError(`${spread.name}需要按牌位录入 ${spread.cardCount} 张牌。`, 'tarot.manualCards');
    if (new Set(supplied.map((item) => item.id)).size !== supplied.length) throw inputError('同一牌阵不能重复录入同一张牌。', 'tarot.manualCards');
    drawMethod = suppliedDrawMethods[selectionMode];
    cards = Array.from(supplied, (item, index) => {
      const card = candidateDeck.find((entry) => entry.number === item.id);
      if (!card) throw inputError(`第 ${index + 1} 张塔罗牌无效。`, 'tarot.manualCards');
      if (shuffled) validateTarotOrientation(reversalMode, item.reversed, index);
      return placeCard(card, item.reversed, index);
    });
  } else {
    drawMethod = shuffledDrawMethod(isMajorOnly, reversalMode);
    const random = randomContext(randomSource);
    const reversalRate = TAROT_REVERSAL_RATES[reversalMode];
    // 洗牌阶段同步确定整副牌的正逆位，再打乱整副牌堆并依牌位顺序取顶牌
    const deck = candidateDeck.map((card) => ({
      card,
      reversed: reversalRate > 0 ? random.sample() < reversalRate : false,
    }));
    cards = shuffleDeck(deck, random.integer).slice(0, spread.cardCount)
      .map(({ card, reversed }, index) => placeCard(card, reversed, index));
  }
  const evidenceAnalysis = analyze(cards);
  const data: Data = {
    spreadType, spreadName: spread.name, cards, timestamp: new Date(now).getTime(),
    draw: {
      deckSize: candidateDeck.length,
      method: drawMethod,
      ...(shuffled ? { reversalMode } : {}),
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
  const tamper = (message: string, path = 'result.data') =>
    new DomainError('REPROMPT_SNAPSHOT_TAMPERED', message, { path });
  const data = (value && typeof value === 'object' ? value : undefined) as Data | undefined;
  if (!data || !Object.hasOwn(TAROT_SPREAD_MAP, data.spreadType) || !Array.isArray(data.cards)) throw tamper('塔罗牌阵资料不完整。');
  if (!Number.isInteger(data.timestamp) || !Number.isFinite(new Date(data.timestamp).getTime())
    || (savedCurrentTime !== undefined && parseIsoTimestamp(savedCurrentTime) !== data.timestamp)) {
    throw tamper('塔罗抽牌时间戳与保存时刻不一致或无效。', 'result.data.timestamp');
  }
  const spread = TAROT_SPREAD_MAP[data.spreadType];
  const framework = reference.frameworks[data.spreadType];
  if (data.spreadName !== spread.name || data.cards.length !== spread.cardCount) throw tamper('塔罗牌阵名称或牌数不一致。');
  if (new Set(data.cards.map((card) => card?.id)).size !== data.cards.length) throw tamper('塔罗牌阵包含重复牌面。');
  const draw = data.draw;
  if (!draw || (draw.deckSize !== majorDeck.length && draw.deckSize !== reference.cards.length)
    || !Array.isArray(draw.order) || draw.order.length !== data.cards.length || typeof draw.method !== 'string' || !draw.method.trim()) {
    throw tamper('塔罗抽牌记录的牌组或抽牌顺序无效。');
  }
  if (draw.reversalMode !== undefined && !Object.hasOwn(TAROT_REVERSAL_RATES, draw.reversalMode)) throw tamper('塔罗抽牌记录的正逆位配置无效。');
  const majorOnly = draw.deckSize === majorDeck.length;
  const deck = majorOnly ? majorDeck : reference.cards;
  const canonicalCards = data.cards.map((card, index): Card => {
    const cardPath = `result.data.cards.${index}`;
    const canonical = card && deck.find((item) => item.number === card.id);
    if (!canonical || card.name !== canonical.name || card.position !== spread.positions[index] || typeof card.reversed !== 'boolean' || card.element !== canonical.element || card.archetype !== canonical.archetype || JSON.stringify(card.keywords) !== JSON.stringify(canonical.keywords)) {
      throw tamper(`第 ${index + 1} 张塔罗牌的牌组、牌位或牌面资料不一致。`, cardPath);
    }
    validateTarotOrientation(draw.reversalMode, card.reversed, index, cardPath);
    const record = draw.order[index];
    if (!record || record.index !== index + 1 || record.position !== card.position
      || record.cardId !== card.id || record.cardName !== card.name || record.orientation !== (card.reversed ? '逆位' : '正位')) {
      throw tamper(`第 ${index + 1} 张塔罗牌与抽牌记录不一致。`, cardPath);
    }
    return { id: canonical.number, name: canonical.name, position: spread.positions[index],
      reversed: card.reversed, keywords: [...canonical.keywords], element: canonical.element, archetype: canonical.archetype };
  });
  const knownSuppliedMethod = draw.method === suppliedDrawMethods.manual || draw.method === suppliedDrawMethods.interactive;
  if (!knownSuppliedMethod && (!draw.reversalMode ||
      (draw.method !== suppliedDrawMethods.random && draw.method !== shuffledDrawMethod(majorOnly, draw.reversalMode)))) {
    throw tamper('塔罗抽牌方式与牌组或正逆位配置不一致。');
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
  const schools = formatSchoolGuidance(options?.schools, reference.schools, copy.school);
  const reversalModeLabel = draw.reversalMode ? copy.reversalModeLabels[draw.reversalMode] : '';
  const digestLines = buildMethodSituationDigest('tarot', { ...data, cards: canonicalCards }, question);
  const sections = [
    copy.tradition,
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
    options?.includeClassics ? copy.classics : '',
    fillTemplate(copy.task, { ...framework, selection: selection ? `\n${selection.task}` : '' }),
  ].filter(Boolean);
  const text = sections.join('\n\n');
  return { text: `${text}\n\n【问题】\n${question}` };
}
