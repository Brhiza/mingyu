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
import { shuffleDeck, suppliedCardDrawMethods as suppliedDrawMethods } from './random-divination';
import {
  analyzeLenormandRelations,
  buildGrandTableauLayout,
  buildLenormandLayout,
  isPersonCard,
  summarizeLenormandSpreadInsights,
  type LenormandCard as Card,
  type LenormandCombination as Combination,
  type LenormandRelation as Relation,
} from './lenormand/relations';
import { renderLenormandPrompt } from './lenormand/prompt';

export { analyzeLenormandRelations, summarizeLenormandSpreadInsights };

type SchemaInput = z.infer<typeof lenormandInput>;
type Input = Omit<SchemaInput, 'lenormand'> & {
  lenormand?: NonNullable<SchemaInput['lenormand']> & { grandTableauLayout?: GrandTableauLayout };
};
type Spread = LenormandSpreadId;
type Data = {
  spreadType: Spread; spreadName: string; cards: Card[]; combinations: Combination[];
  grandTableauLayout?: GrandTableauLayout;
  layoutEvidence: string[]; timestamp: number;
  draw: { deckSize: number; method: string; order: { index: number; position: string; cardId: number; cardName: string; house?: string; row?: number; column?: number }[] };
  evidenceAnalysis: ReturnType<typeof analyze>;
};

export type GrandTableauLayout = '9x4' | '8x4+4';
export type GrandTableauGeometry = ReturnType<typeof analyzeGrandTableauGeometry>;

export interface GTCoord {
  idx: number;
  row: number;
  col: number;
  isFateRow: boolean;
}

export interface MirrorPairs {
  horizontalIdx: number | null;
  verticalIdx: number | null;
  diagonalIdx: number | null;
  fateRowMirrorIdx?: number | null;
}

const FATE_ROW_INDICES = tables.FATE_ROW_INDICES;
const GRAND_TABLEAU_INDICATORS = new Set(tables.GRAND_TABLEAU_INDICATORS);
const KNIGHT_OFFSETS = tables.KNIGHT_OFFSETS;

export function indexToCoord(idx: number, layout: GrandTableauLayout = '9x4'): GTCoord {
  if (!Number.isInteger(idx) || idx < 0 || idx > 35) throw new RangeError(`大桌牌位索引无效：${idx}`);
  if (layout === '8x4+4' && idx >= 32) return { idx, row: 4, col: idx - 30, isFateRow: true };
  const cols = layout === '8x4+4' ? 8 : 9;
  return { idx, row: Math.floor(idx / cols), col: idx % cols, isFateRow: false };
}

export function coordToIndex(row: number, col: number, layout: GrandTableauLayout = '9x4'): number | null {
  if (!Number.isInteger(row) || !Number.isInteger(col)) return null;
  if (layout === '8x4+4' && row === 4 && col >= 2 && col <= 5) return col + 30;
  const cols = layout === '8x4+4' ? 8 : 9;
  return row >= 0 && row < 4 && col >= 0 && col < cols ? row * cols + col : null;
}

export function getMirrorPositions(idx: number, layout: GrandTableauLayout = '9x4'): MirrorPairs {
  const { row, col, isFateRow } = indexToCoord(idx, layout);
  if (isFateRow) {
    return { horizontalIdx: null, verticalIdx: null, diagonalIdx: null, fateRowMirrorIdx: coordToIndex(row, 7 - col, layout) };
  }
  const oppositeCol = (layout === '8x4+4' ? 7 : 8) - col;
  return {
    horizontalIdx: col === oppositeCol ? null : coordToIndex(row, oppositeCol, layout),
    verticalIdx: coordToIndex(3 - row, col, layout),
    diagonalIdx: coordToIndex(3 - row, oppositeCol, layout),
  };
}

export interface HouseChainStep {
  houseId: number;
  houseName: string;
  cardId: number;
  cardName: string;
}

export interface HouseChain {
  startHouseId: number;
  startHouseName: string;
  occupiedHouseId: number;
  occupiedHouseName: string;
  isHome: boolean;
  cycleLength: number;
  cycle: HouseChainStep[];
}

export function analyzeGrandTableauGeometry(
  cards: readonly Pick<Card, 'id'>[],
  layout: GrandTableauLayout = '9x4',
  focusIds: readonly number[] = [],
) {
  if (cards.length !== 36) throw new RangeError('大桌几何分析需要三十六张牌。');
  const activeIndicators = new Set([...GRAND_TABLEAU_INDICATORS, ...focusIds]);
  const right = layout === '8x4+4' ? 7 : 8;
  const cornerIndices = [0, right, 3 * (right + 1), 4 * (right + 1) - 1];
  const centerIndices = layout === '8x4+4' ? [11, 12, 19, 20] : [13, 22];
  const fateRowIndices = layout === '8x4+4' ? [...FATE_ROW_INDICES] : [];
  const cardById = new Map(reference.cards.map((c) => [c.id, c]));
  const posByCardId = new Map(cards.map((c, idx) => [c.id, idx]));
  const houseChains: HouseChain[] = [];
  for (const startId of activeIndicators) {
    const startHouse = cardById.get(startId);
    const occupiedIdx = posByCardId.get(startId);
    if (!startHouse || occupiedIdx === undefined) continue;
    const occupiedHouseId = occupiedIdx + 1;
    const occupiedHouseName = cardById.get(occupiedHouseId)?.name ?? `第${occupiedHouseId}宫`;
    const cycle: HouseChainStep[] = [];
    const visited = new Set<number>();
    let currentHouseId = startId;
    while (!visited.has(currentHouseId) && cycle.length < 36) {
      visited.add(currentHouseId);
      const resident = cards[currentHouseId - 1];
      const residentMeta = resident ? cardById.get(resident.id) : undefined;
      const houseMeta = cardById.get(currentHouseId);
      if (!resident || !residentMeta || !houseMeta) break;
      cycle.push({
        houseId: currentHouseId,
        houseName: houseMeta.name,
        cardId: resident.id,
        cardName: residentMeta.name,
      });
      currentHouseId = resident.id;
    }
    houseChains.push({
      startHouseId: startId,
      startHouseName: startHouse.name,
      occupiedHouseId,
      occupiedHouseName,
      isHome: cycle.length === 1 && cycle[0]?.cardId === startId,
      cycleLength: cycle.length,
      cycle,
    });
  }
  const indicators = cards.flatMap(({ id }, idx) => {
    if (!activeIndicators.has(id)) return [];
    const { row, col, isFateRow } = indexToCoord(idx, layout);
    const ray = (dr: number, dc: number) => {
      const indices: number[] = [];
      for (let r = row + dr, c = col + dc; ; r += dr, c += dc) {
        const index = coordToIndex(r, c, layout);
        if (index === null) return indices;
        indices.push(index);
      }
    };
    const knightIndices = KNIGHT_OFFSETS.flatMap(([dr, dc]) => {
      const index = coordToIndex(row + dr, col + dc, layout);
      return index === null ? [] : [index];
    });
    return [{
      id, idx, knightIndices,
      cross: {
        past: isFateRow ? [] : ray(0, -1).reverse(),
        future: isFateRow ? fateRowIndices.filter((index) => index !== idx) : ray(0, 1),
        above: ray(-1, 0),
        below: ray(1, 0),
      },
      diagonals: {
        upperLeft: ray(-1, -1), upperRight: ray(-1, 1),
        lowerLeft: ray(1, -1), lowerRight: ray(1, 1),
      },
      mirrors: getMirrorPositions(idx, layout),
    }];
  });
  return { layout, cornerIndices, centerIndices, fateRowIndices, houseChains, indicators };
}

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

function buildCombinations(spreadType: Spread, cards: Card[]): Combination[] {
  const candidates: { first: Card; second: Card; relation: Relation; rowDistance: number; columnDistance: number }[] = [];
  const grid = spreadType === 'nine' || spreadType === 'grandTableau';
  if (!grid && spreadType === 'decision') {
    for (const { from, to } of tables.decisionEdges) {
      if (cards[from] && cards[to]) {
        candidates.push({ first: cards[from], second: cards[to], relation: '牌序相邻', rowDistance: 0, columnDistance: 0 });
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
      const rowDistance = Math.abs(first.row! - second.row!);
      const columnDistance = Math.abs(first.column! - second.column!);
      if (rowDistance > 1 || columnDistance > 1 || rowDistance + columnDistance === 0) continue;
      // 两条对角线均按左到右读，纵线按上到下读。
      if (first.column! > second.column!) {
        [first, second] = [second, first];
      }
      candidates.push({ first, second, rowDistance, columnDistance, relation: rowDistance === 0 ? '横向相邻' : columnDistance === 0 ? '纵向相邻' : '对角相邻' });
    }
  }
  return candidates.flatMap(({ first, second, relation, rowDistance, columnDistance }) => {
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
}

function resolveGrandTableauFocusIds(question: string): number[] {
  const ids: number[] = [];
  if (/(?:事业|工作|升职|创业|职场)/u.test(question)) ids.push(35, 14);
  if (/(?:感情|婚姻|恋爱|复合|桃花)/u.test(question)) ids.push(24, 25);
  if (/(?:财|钱|投资|生意|收入)/u.test(question)) ids.push(34, 15);
  if (/(?:家|父母|房子|搬家|家人)/u.test(question)) ids.push(4, 5);
  return ids;
}

function analyze(spreadType: Spread, cards: Card[], combinations: Combination[], grandTableauLayout?: GrandTableauLayout, question = '') {
  const focusIds = question ? resolveGrandTableauFocusIds(question) : [];
  const grandTableauGeometry = grandTableauLayout ? analyzeGrandTableauGeometry(cards, grandTableauLayout, focusIds) : undefined;
  const layout = buildLenormandLayout(spreadType, cards);
  if (grandTableauGeometry) layout.push(...buildGrandTableauLayout(cards, grandTableauGeometry, indexToCoord));
  return {
    cards: cards.map(({ id, name, position, keywords, house, row, column }) => ({ id, name, position, keywords, ...(house ? { house } : {}), ...(row ? { row, column } : {}) })),
    placements: spreadType === 'grandTableau' ? cards.map(({ id, name, position, house, row, column }) => ({ id, name, position, house, row, column })) : [],
    fixedCombinations: combinations.filter((item) => item.source === '固定组合'),
    adjacentReadings: combinations.filter((item) => item.source === '相邻牌义合读'),
    layout,
    ...(grandTableauGeometry ? { grandTableauGeometry } : {}),
    calculationSteps: [
      { stage: '牌阵', detail: `${LENORMAND_SPREAD_MAP[spreadType].name}：${cards.length} 张，按牌位顺序排列。` },
      { stage: '组合', detail: `计算 ${combinations.length} 组实际相邻关系，其中固定组合 ${combinations.filter((item) => item.source === '固定组合').length} 组。` },
      { stage: '布局', detail: layout.length ? `记录 ${layout.length} 条九宫或大桌布局关系。` : '当前牌阵按实际牌位和牌序读取。' },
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

export function calculateLenormand(input: Input, now: string, randomSource?: () => number) {
  const spreadType = input.lenormand?.spread ?? 'single';
  const spread = LENORMAND_SPREAD_MAP[spreadType];
  const grandTableauLayout = resolveGrandTableauLayout(spreadType, input.lenormand?.grandTableauLayout);
  const supplied = input.lenormand?.manualCardIds;
  const ids = supplied ? [...supplied] : shuffleDeck(
    reference.cards.map((card) => card.id), randomContext(randomSource).integer,
  ).slice(0, spread.positions.length);
  const cards = placeCards(spreadType, ids, grandTableauLayout);
  const combinations = buildCombinations(spreadType, cards);
  const evidenceAnalysis = analyze(spreadType, cards, combinations, grandTableauLayout, input.question);
  const draw = {
    deckSize: reference.cards.length,
    method: supplied ? suppliedDrawMethods[input.lenormand?.selectionMode ?? 'manual'] : shuffledDrawMethod,
    order: drawOrder(cards),
  };
  const timestamp = new Date(now).getTime();
  if (!Number.isFinite(timestamp)) throw inputError('起占时间无效。', 'currentTime');
  const data: Data = {
    spreadType, spreadName: spread.name, cards, combinations, ...(grandTableauLayout ? { grandTableauLayout } : {}),
    layoutEvidence: evidenceAnalysis.layout.map((item) => item.detail), timestamp, draw, evidenceAnalysis,
  };
  const summary = {
    title: '雷诺曼抽牌结果', tags: [`牌阵：${spread.name}`, `张数：${cards.length}张`],
    lines: [
      ...cards.map((card) => `${card.position}：${card.name}；关键词：${card.keywords.join('、')}`),
      ...combinations.filter((item) => item.source === '固定组合').slice(0, 5).map((item) => `固定组合 ${item.card1}+${item.card2}：关注${item.conditioned}`),
    ],
  };
  return { data, summary, prompt: promptForLenormand(data, input.question, input.prompt, now) };
}

/** Saved charts are supplied by callers; reconstruct facts from validated card IDs. */
export function promptForLenormand(value: unknown, question: string, options: Input['prompt'], now: string, savedCurrentTime?: string) {
  const tamper = (message: string, path = 'result.data') =>
    new DomainError('REPROMPT_SNAPSHOT_TAMPERED', message, { path });
  const data = (value && typeof value === 'object' ? value : undefined) as Data | undefined;
  if (!data || !Object.hasOwn(LENORMAND_SPREAD_MAP, data.spreadType) || !Array.isArray(data.cards)) throw tamper('雷诺曼牌阵资料不完整。');
  const spread = LENORMAND_SPREAD_MAP[data.spreadType];
  if (data.spreadName !== spread.name && !(data.spreadType === 'five' && data.spreadName === '五牌十字阵')) {
    throw tamper('牌阵名称与牌阵类型不一致。');
  }
  if (data.cards.some((card) => !card || typeof card !== 'object' || !Number.isInteger(card.id))) throw tamper('雷诺曼牌面资料格式无效。');
  if (!Number.isInteger(data.timestamp) || !Number.isFinite(new Date(data.timestamp).getTime())
    || (savedCurrentTime !== undefined && parseIsoTimestamp(savedCurrentTime) !== data.timestamp)) {
    throw tamper('雷诺曼抽牌时间戳与保存时刻不一致或无效。', 'result.data.timestamp');
  }
  const grandTableauLayout = resolveGrandTableauLayout(data.spreadType, data.grandTableauLayout);
  const cards = placeCards(data.spreadType, data.cards.map((card) => card.id), grandTableauLayout);
  for (let index = 0; index < cards.length; index++) {
    const actual = data.cards[index], expected = cards[index];
    const cardPath = `result.data.cards.${index}`;
    for (const key of ['id', 'name', 'position', 'meaning', 'house', 'row', 'column'] as const) {
      if (actual[key] !== expected[key]) throw tamper(`第 ${index + 1} 张牌的 ${key} 与标准牌面不一致。`, cardPath);
    }
    if (JSON.stringify(actual.keywords) !== JSON.stringify(expected.keywords)) throw tamper(`第 ${index + 1} 张牌的关键词与标准牌面不一致。`, cardPath);
  }
  if (data.draw?.deckSize !== reference.cards.length ||
    (data.draw.method !== shuffledDrawMethod && !Object.values(suppliedDrawMethods).some((method) => method === data.draw.method))
    || !sameJsonValue(data.draw.order, drawOrder(cards))) {
    throw tamper('雷诺曼抽牌记录 draw.order 与牌面不一致。');
  }
  const combinations = buildCombinations(data.spreadType, cards);
  const evidence = analyze(data.spreadType, cards, combinations, grandTableauLayout, question);
  return renderLenormandPrompt({
    spreadType: data.spreadType,
    spreadName: spread.name,
    cards,
    combinations,
    layout: evidence.layout,
    grandTableauLayout,
    question,
    options,
  });
}
