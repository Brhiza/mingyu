import { analyzeGrandTableauGeometry, indexToCoord, type GrandTableauLayout } from './lenormand/tableau';
import { neighboringCells } from './lenormand/neighbors';
import copy from './data/lenormand-interpretation.json';
import tables from './data/lenormand-evidence.json';
import { DomainError, inputError } from '../core/domain-error-base';
import { parseIsoTimestamp } from './shared/fixed-offset-time';
import { sameJsonValue } from '../core/json-value';
import type { z } from 'zod';
import type { lenormandInput } from '../schemas/index';
import reference from './lenormand-data.json';
import { LENORMAND_SPREAD_MAP, type LenormandSpreadId } from './lenormand-spreads-meta';
import { randomContext } from './random';
import { shuffleDeck, suppliedCardDrawMethods as suppliedDrawMethods } from './shared/deck-shuffle';
import {
  analyzeLenormandRelations,
  buildGrandTableauLayout,
  buildLenormandLayout,
  isPersonCard,
  lenormandDecisionEdges,
  summarizeLenormandSpreadInsights,
  type LenormandCard as Card,
  type LenormandCombination as Combination,
  type LenormandRelation as Relation,
} from './lenormand/relations';
import { isLenormandTopic, lenormandTopicIds } from './lenormand/topic-focus';
import { parseQuestionContext, type QuestionTopic } from './question-context';
import { resolvePromptSelection } from '../prompt/prompt-selection';
import { renderLenormandPrompt } from './lenormand/prompt';

export { analyzeLenormandRelations, summarizeLenormandSpreadInsights };
export * from './lenormand/tableau';

type SchemaInput = z.infer<typeof lenormandInput>;
type Input = Omit<SchemaInput, 'lenormand'> & {
  lenormand?: NonNullable<SchemaInput['lenormand']> & { grandTableauLayout?: GrandTableauLayout };
};
type Spread = LenormandSpreadId;
type Data = {
  spreadType: Spread; spreadName: string; cards: Card[]; combinations: Combination[];
  grandTableauLayout?: GrandTableauLayout;
  // 大桌的指示牌由原始题域决定。仅保存枚举，不保留原题。
  focusTopic?: QuestionTopic;
  layoutEvidence: string[]; timestamp: number;
  draw: { deckSize: number; method: string; order: { index: number; position: string; cardId: number; cardName: string; house?: string; row?: number; column?: number }[] };
  evidenceAnalysis: ReturnType<typeof analyze>;
};

function resolveGrandTableauLayout(spreadType: Spread, value: unknown): GrandTableauLayout | undefined {
  if (value === undefined) return spreadType === 'grandTableau' ? '9x4' : undefined;
  if (spreadType !== 'grandTableau' || (value !== '9x4' && value !== '8x4+4')) throw inputError('大桌牌阵布局无效。', 'lenormand.grandTableauLayout');
  return value;
}

const directional = new Set(tables.directional);
const fixed = reference.fixed as Record<string, { raw: string; conditioned: string }>;

function placeCards(spreadType: Spread, ids: readonly number[], grandTableauLayout?: GrandTableauLayout): Card[] {
  const spread = LENORMAND_SPREAD_MAP[spreadType];
  if (ids.length !== spread.positions.length) throw inputError(`${spread.name}需要按牌位提供 ${spread.positions.length} 张牌。`, 'lenormand.manualCardIds');
  if (new Set(ids).size !== ids.length) throw inputError('同一牌阵不能重复提供同一张牌。', 'lenormand.manualCardIds');
  return ids.map((id, index) => {
    const card = reference.cards.find((entry) => entry.id === id);
    if (!card) throw inputError(`第 ${index + 1} 张雷诺曼牌无效。`, 'lenormand.manualCardIds');
    const coord = grandTableauLayout ? indexToCoord(index, grandTableauLayout)
      : spreadType === 'nine' ? { row: Math.floor(index / 3), col: index % 3 } : undefined;
    return {
      ...card, keywords: [...card.keywords], position: spread.positions[index],
      ...(spreadType === 'grandTableau' ? { house: reference.cards[index].name } : {}),
      ...(coord ? { row: coord.row + 1, column: coord.col + 1 } : {}),
    };
  });
}

function buildCombinations(spreadType: Spread, cards: Card[]) {
  const candidates: { first: Card; second: Card; relation: Relation; rowDistance: number; columnDistance: number }[] = [];
  const grid = spreadType === 'nine' || spreadType === 'grandTableau';
  if (spreadType === 'decision') {
    for (const [from, to] of lenormandDecisionEdges) {
      if (cards[from] && cards[to]) {
        candidates.push({ first: cards[from], second: cards[to], relation: '分支相邻', rowDistance: 0, columnDistance: 0 });
      }
    }
  } else {
    for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
      let first = cards[i], second = cards[j];
      if (!grid) {
        if (j !== i + 1) continue;
        candidates.push({ first, second, relation: '牌序相邻', rowDistance: 0, columnDistance: 0 });
        continue;
      }
      const neighbor = neighboringCells(first, second);
      if (!neighbor) continue;
      // 两条对角线均按左到右读，纵线按上到下读。
      if (first.column! > second.column!) {
        [first, second] = [second, first];
      }
      candidates.push({ first, second, ...neighbor });
    }
  }
  const combinations = candidates.flatMap(({ first, second, relation, rowDistance, columnDistance }) => {
    const direct = `${first.name}+${second.name}`, reverse = `${second.name}+${first.name}`;
    const matched = fixed[direct] ?? (!directional.has(reverse) ? fixed[reverse] : undefined);
    const person = isPersonCard(first) || isPersonCard(second);
    if (spreadType === 'grandTableau' && !matched && !person) return [];
    const firstMeaning = first.meaning.replace(/[。！？]$/u, '');
    const meaning = matched?.raw ?? (relation === '牌序相邻'
      ? spreadType === 'three'
        ? `${first.position}${first.name}的“${first.keywords.slice(0, 2).join('、')}”与${second.position}${second.name}的“${second.keywords.slice(0, 2).join('、')}”前后相接，先按${firstMeaning}，再看${second.meaning}`
        : `${first.position}${first.name}（${first.keywords.slice(0, 2).join('、')}）与${second.position}${second.name}（${second.keywords.slice(0, 2).join('、')}）是牌序相邻的两组线索，可按各自牌位并读`
      : `${first.position}${first.name}与${second.position}${second.name}为${relation}，互参“${first.keywords.slice(0, 2).join('、')}”与“${second.keywords.slice(0, 2).join('、')}”两组线索`);
    return [{ card1: first.name, card2: second.name, position1: first.position, position2: second.position, relation, rowDistance, columnDistance, meaning, source: matched ? '固定组合' as const : '相邻牌义合读' as const, ...(matched ? { conditioned: matched.conditioned } : {}) }];
  });
  return { combinations, adjacentCount: candidates.length };
}

function analyze(spreadType: Spread, cards: Card[], { combinations, adjacentCount }: ReturnType<typeof buildCombinations>, grandTableauLayout?: GrandTableauLayout, topic: QuestionTopic = 'general') {
  const focusIds = grandTableauLayout ? lenormandTopicIds(topic) : [];
  const grandTableauGeometry = grandTableauLayout ? analyzeGrandTableauGeometry(cards, grandTableauLayout, focusIds) : undefined;
  const layout = buildLenormandLayout(spreadType, cards);
  if (grandTableauGeometry) layout.push(...buildGrandTableauLayout(cards, grandTableauGeometry, indexToCoord));
  return {
    cards: cards.map(({ id, name, position, keywords, house, row, column }) => ({ id, name, position, keywords, ...(house ? { house } : {}), ...(row ? { row, column } : {}) })),
    placements: spreadType === 'grandTableau' ? cards.map(({ id, name, position, house, row, column }) => ({ id, name, position, house, row, column })) : [],
    adjacentCount,
    fixedCombinations: combinations.filter((item) => item.source === '固定组合'),
    adjacentReadings: combinations.filter((item) => item.source === '相邻牌义合读'),
    layout,
    ...(grandTableauGeometry ? { grandTableauGeometry } : {}),
    calculationSteps: [
      { stage: '牌阵', detail: `${LENORMAND_SPREAD_MAP[spreadType].name}：${cards.length} 张，按牌位顺序排列。` },
      { stage: '组合', detail: `计算 ${adjacentCount} 组${spreadType === 'decision' ? '分支' : '实际'}相邻关系，${grandTableauLayout ? `仅列固定组合及人物近身共 ${combinations.length} 组，` : ''}其中固定组合 ${combinations.filter((item) => item.source === '固定组合').length} 组。` },
      { stage: '布局', detail: spreadType === 'decision' ? '从核心牌分别进入 A、B 两线，各自汇入建议牌，不跨支顺读。'
        : layout.length ? `记录 ${layout.length} 条九宫或大桌布局关系。` : '当前牌阵按实际牌位和牌序读取。' },
    ],
    sources: ['小雷诺曼牌面、牌阵位置与固定组合资料', '当前牌面顺序和网格布局'],
    limitations: [...copy.limitations],
  };
}

const shuffledDrawMethod = copy.drawMethod;

function drawOrder(cards: Card[]): Data['draw']['order'] {
  return cards.map((card, index) => ({
    index: index + 1, position: card.position, cardId: card.id, cardName: card.name,
    ...(card.house ? { house: card.house } : {}),
    ...(card.row ? { row: card.row, column: card.column } : {}),
  }));
}

function buildLenormandData(
  spreadType: Spread, cards: Card[], timestamp: number, method: string,
  grandTableauLayout?: GrandTableauLayout, focusTopic?: Data['focusTopic'],
): Data {
  const neighbors = buildCombinations(spreadType, cards);
  const evidenceAnalysis = analyze(spreadType, cards, neighbors, grandTableauLayout, focusTopic);
  return {
    spreadType, spreadName: LENORMAND_SPREAD_MAP[spreadType].name, cards, combinations: neighbors.combinations,
    ...(grandTableauLayout ? { grandTableauLayout, focusTopic } : {}),
    layoutEvidence: evidenceAnalysis.layout.map((item) => item.detail), timestamp,
    draw: { deckSize: reference.cards.length, method, order: drawOrder(cards) }, evidenceAnalysis,
  };
}

function resolveReading(question: string, options: Input['prompt']) {
  const selection = resolvePromptSelection('lenormand', options);
  const topic = selection?.focusTopic ?? parseQuestionContext(question).inferredTopic;
  return { question, options, selection, topic };
}

function renderSpread(data: Data, reading: ReturnType<typeof resolveReading>) {
  const { spreadType, spreadName, cards, combinations, grandTableauLayout, evidenceAnalysis } = data;
  const adjacentCount = evidenceAnalysis.adjacentCount;
  const evidence = grandTableauLayout && reading.topic !== data.focusTopic
    ? analyze(spreadType, cards, { combinations, adjacentCount }, grandTableauLayout, reading.topic)
    : evidenceAnalysis;
  return renderLenormandPrompt({
    spreadType, spreadName, cards, combinations, adjacentCount, grandTableauLayout,
    geometry: evidence.grandTableauGeometry, layout: evidence.layout, ...reading,
  });
}

export function calculateLenormand(input: Input, now: string, randomSource?: () => number) {
  const reading = resolveReading(input.question, input.prompt);
  const spreadType = input.lenormand?.spread ?? 'single';
  const spread = LENORMAND_SPREAD_MAP[spreadType];
  const grandTableauLayout = resolveGrandTableauLayout(spreadType, input.lenormand?.grandTableauLayout);
  const supplied = input.lenormand?.manualCardIds;
  const ids = supplied ? [...supplied] : shuffleDeck(
    reference.cards.map((card) => card.id), randomContext(randomSource).integer,
  ).slice(0, spread.positions.length);
  const cards = placeCards(spreadType, ids, grandTableauLayout);
  const timestamp = new Date(now).getTime();
  if (!Number.isFinite(timestamp)) throw inputError('起占时间无效。', 'currentTime');
  const data = buildLenormandData(spreadType, cards, timestamp,
    supplied ? suppliedDrawMethods[input.lenormand?.selectionMode ?? 'manual'] : shuffledDrawMethod,
    grandTableauLayout, grandTableauLayout && reading.topic);
  const { combinations } = data;
  const summary = {
    title: '雷诺曼抽牌结果', tags: [`牌阵：${spread.name}`, `张数：${cards.length}张`],
    lines: [
      ...cards.map((card) => `${card.position}：${card.name}；关键词：${card.keywords.join('、')}`),
      ...combinations.filter((item) => item.source === '固定组合').slice(0, 5).map((item) => `固定组合 ${item.card1}+${item.card2}：关注${item.conditioned}`),
    ],
  };
  return { data, summary, prompt: renderSpread(data, reading) };
}

/** Saved charts are supplied by callers; reconstruct facts from validated card IDs. */
export function promptForLenormand(value: unknown, question: string, options: Input['prompt'], savedCurrentTime: string, savedOptions: Input['prompt']) {
  const tamper = (message: string, path = 'result.data') =>
    new DomainError('REPROMPT_SNAPSHOT_TAMPERED', message, { path });
  const data = (value && typeof value === 'object' ? value : undefined) as Data | undefined;
  if (!data || typeof data.spreadType !== 'string' || !Object.hasOwn(LENORMAND_SPREAD_MAP, data.spreadType) || !Array.isArray(data.cards)) throw tamper('雷诺曼牌阵资料不完整。');
  const spread = LENORMAND_SPREAD_MAP[data.spreadType];
  if (data.spreadName !== spread.name) {
    throw tamper('牌阵名称与牌阵类型不一致。');
  }
  if (data.cards.some((card) => !card || typeof card !== 'object' || !Number.isInteger(card.id))) throw tamper('雷诺曼牌面资料格式无效。');
  if (!Number.isInteger(data.timestamp) || !Number.isFinite(new Date(data.timestamp).getTime())
    || parseIsoTimestamp(savedCurrentTime) !== data.timestamp) {
    throw tamper('雷诺曼抽牌时间戳与保存时刻不一致或无效。', 'result.data.timestamp');
  }
  let grandTableauLayout: ReturnType<typeof resolveGrandTableauLayout>;
  try {
    grandTableauLayout = resolveGrandTableauLayout(data.spreadType, data.grandTableauLayout);
  } catch (error) {
    throw tamper(error instanceof Error ? error.message : '雷诺曼大桌布局资料无效。', 'result.data.grandTableauLayout');
  }
  const explicit = resolvePromptSelection('lenormand', savedOptions)?.focusTopic;
  if (grandTableauLayout && (!isLenormandTopic(data.focusTopic) || (explicit !== undefined && explicit !== data.focusTopic))) {
    throw tamper('大桌原题域缺失或与原解读选择不一致，无法核对指示牌。请按原问题、布局和牌序重新排盘。', 'result.data.focusTopic');
  }
  let cards: ReturnType<typeof placeCards>;
  try {
    cards = placeCards(data.spreadType, data.cards.map((card) => card.id), grandTableauLayout);
  } catch (error) {
    throw tamper(error instanceof Error ? error.message : '雷诺曼牌序或牌数无效。', 'result.data.cards');
  }
  if (!data.draw || (data.draw.method !== shuffledDrawMethod && !Object.values(suppliedDrawMethods).some((method) => method === data.draw.method))) {
    throw tamper('雷诺曼抽牌方式无效。');
  }
  const expected = buildLenormandData(data.spreadType, cards, data.timestamp, data.draw.method, grandTableauLayout, data.focusTopic);
  if (!sameJsonValue(data, expected)) throw tamper('雷诺曼抽牌记录、组合或布局与原牌阵不一致。');
  return renderSpread(expected, resolveReading(question, options));
}
