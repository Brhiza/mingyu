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
import {
  analyzeElementalDignities,
  analyzeNumerologyClusters,
  elementName,
  elementRelation,
  getSpreadAdjacentEdges,
  MAJOR_ARCANA_ELEMENTS,
  NUMEROLOGY_CLUSTER_TABLE,
  TAROT_SPREAD_TOPOLOGY,
  type ClusteringMeaning,
  type DignityReversalStrategy,
  type DignityTier,
  type MajorArcanaElementMeta,
  type TarotCard as Card,
  type TarotElement,
} from './tarot/dignities';
import {
  analyzeTarotRelations as analyzeTarotRelationsInternal,
  renderTarotPrompt,
  summarizeTarotCompactStructure,
  type TarotEvidenceAnalysis,
} from './tarot/prompt';

export {
  analyzeElementalDignities,
  analyzeNumerologyClusters,
  MAJOR_ARCANA_ELEMENTS,
  NUMEROLOGY_CLUSTER_TABLE,
  summarizeTarotCompactStructure,
  TAROT_SPREAD_TOPOLOGY,
  type ClusteringMeaning,
  type DignityReversalStrategy,
  type DignityTier,
  type MajorArcanaElementMeta,
  type TarotElement,
};

type Input = z.infer<typeof tarotInput>;
type Spread = TarotSpreadId;
const majorDeck = reference.cards.filter((card) => card.type === '大阿卡纳');

type Data = {
  spreadType: Spread; spreadName: string; cards: Card[]; timestamp: number;
  draw: { deckSize: number; method: string; reversalMode?: TarotReversalMode; order: { index: number; position: string; cardId: number; cardName: string; orientation: string }[] };
  evidenceAnalysis: TarotEvidenceAnalysis;
};

export function analyzeTarotRelations(cards: Card[], strategy: DignityReversalStrategy = 'preserve', spreadType?: Spread) {
  return analyzeTarotRelationsInternal(cards, strategy, analyze, spreadType);
}

const tarotSnapshotScope = copy.tarotSnapshotScope;

function analyze(cards: Card[], strategy: DignityReversalStrategy = 'preserve', spreadType?: Spread): TarotEvidenceAnalysis {
  const counts = new Map<string, number>();
  for (const card of cards) counts.set(elementName(card), (counts.get(elementName(card)) ?? 0) + 1);
  const adjacentEdges = getSpreadAdjacentEdges(spreadType, cards.length);
  return {
    cards: cards.map((card) => ({ position: card.position, name: card.name, orientation: card.reversed ? '逆位' : '正位', keywords: card.keywords, element: card.element, archetype: card.archetype })),
    adjacent: adjacentEdges.map(([aIdx, bIdx]) => ({
      first: cards[aIdx]!.position,
      second: cards[bIdx]!.position,
      elements: [elementName(cards[aIdx]!), elementName(cards[bIdx]!)],
      relation: elementRelation(cards[aIdx]!, cards[bIdx]!),
    })),
    recurringThemes: [...counts].filter(([, count]) => count > 1).map(([element, count]) => ({ element, count })),
    elementalDignities: analyzeElementalDignities(cards, strategy, spreadType),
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
  const explicitReversalMode = input.tarot?.reversalMode;
  const reversalMode: TarotReversalMode = resolveTarotReversalMode(explicitReversalMode);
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
      if (shuffled || explicitReversalMode === 'upright-only') validateTarotOrientation(reversalMode, item.reversed, index);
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
  const evidenceAnalysis = analyze(cards, 'preserve', spreadType);
  const timestamp = new Date(now).getTime();
  if (!Number.isFinite(timestamp)) throw inputError('起占时间无效。', 'currentTime');
  const data: Data = {
    spreadType, spreadName: spread.name, cards, timestamp,
    draw: {
      deckSize: candidateDeck.length,
      method: drawMethod,
      ...(shuffled || explicitReversalMode !== undefined ? { reversalMode } : {}),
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
  const tamper = (message: string, path = 'result.data') =>
    new DomainError('REPROMPT_SNAPSHOT_TAMPERED', message, { path });
  const data = (value && typeof value === 'object' ? value : undefined) as Data | undefined;
  if (!data || !Object.hasOwn(TAROT_SPREAD_MAP, data.spreadType) || !Array.isArray(data.cards)) throw tamper('塔罗牌阵资料不完整。');
  if (!Number.isInteger(data.timestamp) || !Number.isFinite(new Date(data.timestamp).getTime())
    || (savedCurrentTime !== undefined && parseIsoTimestamp(savedCurrentTime) !== data.timestamp)) {
    throw tamper('塔罗抽牌时间戳与保存时刻不一致或无效。', 'result.data.timestamp');
  }
  const spread = TAROT_SPREAD_MAP[data.spreadType];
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
  const evidence = analyze(canonicalCards, 'preserve', data.spreadType);
  return renderTarotPrompt({
    spreadType: data.spreadType,
    spreadName: spread.name,
    deckSize: data.draw.deckSize,
    reversalMode: data.draw.reversalMode,
    canonicalCards,
    evidence,
    rawData: { spreadName: spread.name, cards: canonicalCards },
    question,
    options,
  });
}
