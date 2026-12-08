import copy from './data/lenormand-interpretation.json';

import { indexBy, fillTemplate } from './shared/declarative';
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
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import { evaluateLenormandSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { buildMethodSituationDigest } from './situation-digest';

type SchemaInput = z.infer<typeof lenormandInput>;
type Input = Omit<SchemaInput, 'lenormand'> & {
  lenormand?: NonNullable<SchemaInput['lenormand']> & { grandTableauLayout?: GrandTableauLayout };
};
type Spread = LenormandSpreadId;
type Card = { id: number; name: string; keywords: string[]; meaning: string; position: string; house?: string; row?: number; column?: number };
type Relation = '牌序相邻' | '横向相邻' | '纵向相邻' | '对角相邻';
type Combination = { card1: string; card2: string; position1: string; position2: string; relation: Relation; rowDistance: number; columnDistance: number; meaning: string; source: '固定组合' | '相邻牌义合读'; conditioned?: string };
type Layout = { kind: string; positions: string[]; cards: string[]; detail: string };
type Data = {
  spreadType: Spread; spreadName: string; cards: Card[]; combinations: Combination[];
  grandTableauLayout?: GrandTableauLayout;
  layoutEvidence: string[]; timestamp: number;
  draw: { deckSize: number; method: string; order: { index: number; position: string; cardId: number; cardName: string; house?: string; row?: number; column?: number }[] };
  evidenceAnalysis: ReturnType<typeof analyze>;
};

export type GrandTableauLayout = '9x4' | '8x4+4';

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

export function analyzeGrandTableauGeometry(cards: readonly Pick<Card, 'id'>[], layout: GrandTableauLayout = '9x4') {
  if (cards.length !== 36) throw new RangeError('大桌几何分析需要三十六张牌。');
  const right = layout === '8x4+4' ? 7 : 8;
  const cornerIndices = [0, right, 3 * (right + 1), 4 * (right + 1) - 1];
  const fateRowIndices = layout === '8x4+4' ? [...FATE_ROW_INDICES] : [];
  const indicators = cards.flatMap(({ id }, idx) => {
    if (!GRAND_TABLEAU_INDICATORS.has(id)) return [];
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
  return { layout, cornerIndices, fateRowIndices, indicators };
}

function resolveGrandTableauLayout(spreadType: Spread, value: unknown): GrandTableauLayout | undefined {
  if (value === undefined) return spreadType === 'grandTableau' ? '9x4' : undefined;
  if (spreadType !== 'grandTableau' || (value !== '9x4' && value !== '8x4+4')) throw inputError('大桌牌阵布局无效。', 'lenormand.grandTableauLayout');
  return value;
}

const LENORMAND_POSITIVE_IDS = new Set(tables.LENORMAND_POSITIVE_IDS);
const LENORMAND_CHALLENGING_IDS = new Set(tables.LENORMAND_CHALLENGING_IDS);

type LenormandValence = '顺畅' | '中性' | '阻滞';

function cardValence(id: number): LenormandValence {
  if (LENORMAND_POSITIVE_IDS.has(id)) return '顺畅';
  if (LENORMAND_CHALLENGING_IDS.has(id)) return '阻滞';
  return '中性';
}

function pairEchoLabel(v1: LenormandValence, v2: LenormandValence): string {
  return tables.valenceEcho[v1][v2];
}

const isPersonCard = (card: Card) => card.name === '男士' || card.name === '女士';
const nearPerson = (cards: Card[], card: Card) => cards.filter((other) =>
  other.id !== card.id && Math.abs(other.row! - card.row!) <= 1 && Math.abs(other.column! - card.column!) <= 1);

export function analyzeLenormandRelations(spreadType: Spread, cards: Card[], combinations: Combination[]) {
  const positiveCount = cards.filter((c) => cardValence(c.id) === '顺畅').length;
  const challengingCount = cards.filter((c) => cardValence(c.id) === '阻滞').length;
  const neutralCount = cards.length - positiveCount - challengingCount;
  const valenceTilt =
    positiveCount > challengingCount
      ? '顺畅占优'
      : challengingCount > positiveCount
        ? '阻滞偏重'
        : positiveCount === 0 && challengingCount === 0
          ? '全为中性媒介'
          : '顺逆均衡';

  const cardByName = indexBy(cards, ({ name }) => name);

  const indicator = (index: number) => {
    const { position, name, id } = cards[index];
    return `「${position}」${name}（${cardValence(id)}）`;
  };
  const echo = (first: Card, second: Card) => pairEchoLabel(cardValence(first.id), cardValence(second.id));
  const templates: Partial<Record<Spread, { text: string; indices: number[] }>> = copy.indicators;
  const layoutType = spreadType === 'relationship' ? 'five' : spreadType;
  const template = templates[layoutType];
  let indicatorSummary: string;
  if (template) {
    const positions = Object.fromEntries(template.indices.map((index) => [index, indicator(index)]));
    indicatorSummary = fillTemplate(template.text, positions);
  } else if (spreadType === 'decision') {
    const branch = (left: Card, right: Card) => `${left.name}→${right.name}：${echo(left, right)}`;
    indicatorSummary = `核心指示牌：起手${indicator(0)}、终局${indicator(5)}；分支甲（${branch(cards[1], cards[2])}）、分支乙（${branch(cards[3], cards[4])}）`;
  } else if (spreadType === 'grandTableau') {
    const personNotes = cards
      .map((card, index) => ({ card, houseIndex: index + 1 }))
      .filter(({ card }) => isPersonCard(card))
      .map(({ card, houseIndex }) => {
        const neighbors = nearPerson(cards, card);
        const nPos = neighbors.filter((n) => cardValence(n.id) === '顺畅').length;
        const nNeg = neighbors.filter((n) => cardValence(n.id) === '阻滞').length;
        return `${card.name}落第${houseIndex}宫（${card.house}宫），近身 ${neighbors.length} 牌（顺畅 ${nPos}、阻滞 ${nNeg}）`;
      });
    const homeCount = cards.filter((c) => c.name === c.house).length;
    indicatorSummary = `核心人物指示牌：${personNotes.join('；')}；归宫牌 ${homeCount} 张`;
  } else {
    indicatorSummary = `四元素牌位：${cards.map((c) => `${c.position}·${c.name}（${cardValence(c.id)}）`).join('、')}`;
  }

  const echoCounts = new Map<string, number>();
  const pairSummaries: string[] = [];
  for (const combo of combinations) {
    const c1 = cardByName.get(combo.card1);
    const c2 = cardByName.get(combo.card2);
    if (!c1 || !c2) continue;
    const relation = echo(c1, c2);
    echoCounts.set(relation, (echoCounts.get(relation) ?? 0) + 1);
    if (pairSummaries.length < 6) {
      pairSummaries.push(`${combo.card1}+${combo.card2}（${combo.source}·${relation}）`);
    }
  }
  const fixedCount = combinations.filter((c) => c.source === '固定组合').length;
  const echoStats = [...echoCounts.entries()].map(([k, v]) => `${k} ${v} 组`).join('、');

  const mirrors: Partial<Record<Spread, typeof tables.mirrorPairs.five>> = tables.mirrorPairs;
  const mirrorEchoes = (mirrors[layoutType] ?? []).map(({ label, left, right }) =>
    `${label}：${cards[left].name}↔${cards[right].name}（${echo(cards[left], cards[right])}）`);

  const lines = [
    `顺逆极性分布：顺畅 ${positiveCount} 张、中性 ${neutralCount} 张、阻滞 ${challengingCount} 张（${valenceTilt}）。`,
    `${indicatorSummary}。`,
    combinations.length
      ? `相邻牌组顺逆呼应：共 ${combinations.length} 组（固定组合 ${fixedCount} 组），分布：${echoStats}；代表组合：${pairSummaries.join('；')}。`
      : '相邻牌组顺逆呼应：单牌阵无相邻组合。',
    ...(mirrorEchoes.length ? [`镜像呼应：${mirrorEchoes.join('；')}。`] : []),
  ];

  return {
    positiveCount,
    neutralCount,
    challengingCount,
    valenceTilt,
    fixedCount,
    mirrorEchoes,
    text: lines.join('\n'),
  };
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

function buildLayout(spreadType: Spread, cards: Card[]): Layout[] {
  if (spreadType === 'nine') {
    return [{ kind: '九宫中心', positions: [cards[4].position], cards: [cards[4].name], detail: `中心位置为${cards[4].name}` }, ...tables.paths.map(({ kind, indices }) => {
      const path = indices.map((index) => cards[index]);
      const names = path.map((card) => card.name);
      return { kind, positions: path.map((card) => card.position), cards: names, detail: `${kind}：${names.join('→')}` };
    })];
  }
  if (spreadType !== 'grandTableau') return [];
  const people = cards.filter(isPersonCard).map((card) => {
    const neighbors = nearPerson(cards, card);
    return { kind: '人物牌近身', positions: [card.position, ...neighbors.map((item) => item.position)], cards: [card.name, ...neighbors.map((item) => item.name)], detail: `${card.name}落${card.position}，第${card.row}排第${card.column}列；近身牌：${neighbors.map((item) => item.name).join('、') || '无'}` };
  });
  const home = cards.filter((card) => card.name === card.house);
  return [...people, ...(home.length ? [{ kind: '归宫牌', positions: home.map((card) => card.position), cards: home.map((card) => card.name), detail: `归宫牌：${home.map((card) => `${card.name}回到本宫`).join('、')}` }] : [])];
}

function buildGrandTableauLayout(cards: Card[], geometry: ReturnType<typeof analyzeGrandTableauGeometry>): Layout[] {
  const names = (indices: readonly number[]) => indices.map((index) => cards[index].name).join('→') || '无';
  const entry = (kind: string, indices: readonly number[], detail: string): Layout => ({
    kind, positions: indices.map((index) => cards[index].position), cards: indices.map((index) => cards[index].name), detail,
  });
  const [topLeft, topRight, bottomLeft, bottomRight] = geometry.cornerIndices;
  const dimensions = geometry.layout === '8x4+4' ? '八列四排主阵' : '九列四排';
  const layout = [entry('四角定调', geometry.cornerIndices,
    `四角定调（${dimensions}）：主对角${names([topLeft, bottomRight])}，副对角${names([topRight, bottomLeft])}；上排两角为契机（${names([topLeft, topRight])}），下排两角为根基（${names([bottomLeft, bottomRight])}）。`)];
  if (geometry.fateRowIndices.length) {
    layout.push(entry('宿命行', geometry.fateRowIndices, `宿命行：从左至右合读${names(geometry.fateRowIndices)}，作为未来走向的收束线索。`));
  }
  for (const { idx, knightIndices, cross, diagonals, mirrors } of geometry.indicators) {
    const focus = `${cards[idx].name}（${cards[idx].position}）`;
    const horizontal = indexToCoord(idx, geometry.layout).isFateRow
      ? `同排未来宿命推进${names(cross.future)}`
      : `左侧过去${names(cross.past)}，右侧未来${names(cross.future)}`;
    layout.push(
      entry('跳马位', [idx, ...knightIndices], `${focus}跳马位：${names(knightIndices)}。`),
      entry('十字轴线', [idx, ...cross.past, ...cross.future, ...cross.above, ...cross.below],
        `${focus}十字轴线：${horizontal}；上方显意识${names(cross.above)}，下方潜意识与根基${names(cross.below)}。`),
      entry('四向斜线', [idx, ...diagonals.upperLeft, ...diagonals.upperRight, ...diagonals.lowerLeft, ...diagonals.lowerRight],
        `${focus}四向斜线：左上过往思路${names(diagonals.upperLeft)}，右上未来期望${names(diagonals.upperRight)}，左下旧日隐患${names(diagonals.lowerLeft)}，右下深层趋势${names(diagonals.lowerRight)}。`),
    );
    const directions = new Map<number, string[]>();
    const pairs = [
      ['水平', mirrors.horizontalIdx], ['垂直', mirrors.verticalIdx],
      ['对角', mirrors.diagonalIdx], ['宿命行内', mirrors.fateRowMirrorIdx],
    ] as const;
    for (const [label, index] of pairs) {
      if (index == null) continue;
      const labels = directions.get(index);
      if (labels) labels.push(label);
      else directions.set(index, [label]);
    }
    const mirrorText = [...directions].map(([index, labels]) => `${labels.join('兼')}${cards[index].name}`).join('、');
    layout.push(entry('镜像', [idx, ...directions.keys()], `${focus}镜像：${mirrorText || '无'}。`));
  }
  return layout;
}

function analyze(spreadType: Spread, cards: Card[], combinations: Combination[], grandTableauLayout?: GrandTableauLayout) {
  const grandTableauGeometry = grandTableauLayout ? analyzeGrandTableauGeometry(cards, grandTableauLayout) : undefined;
  const layout = buildLayout(spreadType, cards);
  if (grandTableauGeometry) layout.push(...buildGrandTableauLayout(cards, grandTableauGeometry));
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
  const evidenceAnalysis = analyze(spreadType, cards, combinations, grandTableauLayout);
  const draw = {
    deckSize: reference.cards.length,
    method: supplied ? suppliedDrawMethods[input.lenormand?.selectionMode ?? 'manual'] : shuffledDrawMethod,
    order: drawOrder(cards),
  };
  const data: Data = {
    spreadType, spreadName: spread.name, cards, combinations, ...(grandTableauLayout ? { grandTableauLayout } : {}),
    layoutEvidence: evidenceAnalysis.layout.map((item) => item.detail), timestamp: new Date(now).getTime(), draw, evidenceAnalysis,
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
  if (data.spreadName !== spread.name) throw tamper('牌阵名称与牌阵类型不一致。');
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
  const evidence = analyze(data.spreadType, cards, combinations, grandTableauLayout);
  const selection = resolvePromptSelection('lenormand', options);
  const schools = formatSchoolGuidance(options?.schools, reference.schools, copy.school).replaceAll('Petit Lenormand ', '小雷诺曼');
  const cardText = cards.map((card, index) => `${card.position}：${card.name}（#${card.id}）；关键词：${card.keywords.join('、')}；核心牌义：${card.meaning}${card.house ? `；落第${index + 1}宫（${card.house}宫）` : ''}${card.row ? `；第${card.row}排第${card.column}列` : ''}`).join('\n');
  const mirrorHints = data.spreadType === 'three'
    ? `中心焦点牌：${cards[1].position}${cards[1].name}；首尾镜像对读：${cards[0].position}${cards[0].name} ↔ ${cards[2].position}${cards[2].name}。`
    : data.spreadType === 'five' || data.spreadType === 'relationship'
      ? `中心焦点牌：${cards[2].position}${cards[2].name}；外层镜像：${cards[0].position}${cards[0].name} ↔ ${cards[4].position}${cards[4].name}；内层镜像：${cards[1].position}${cards[1].name} ↔ ${cards[3].position}${cards[3].name}。`
      : '';
  const cardByName = indexBy(cards, ({ name }) => name);
  const combinationText = combinations.map((item) => item.source === '固定组合'
    ? `${item.position1}${item.card1} + ${item.position2}${item.card2}（${item.relation}）：传统固定组合，关注${item.conditioned}。`
    : `${item.position1}${item.card1} + ${item.position2}${item.card2}（${item.relation}）：联读${cardByName.get(item.card1)!.keywords.slice(0, 2).join('、')}与${cardByName.get(item.card2)!.keywords.slice(0, 2).join('、')}。`).join('\n');
  const digestLines = grandTableauLayout ? [] : buildMethodSituationDigest('lenormand', { cards, combinations }, question);
  const sections = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【占卜资料】\n占法：雷诺曼；牌阵：${spread.name}；共 ${cards.length} 张。\n${cardText}${mirrorHints ? `\n${mirrorHints}` : ''}`,
    data.spreadType === 'grandTableau' || data.spreadType === 'decision'
      ? `【牌阵结构与牌间呼应关系】\n${analyzeLenormandRelations(data.spreadType, cards, combinations).text}`
      : '',
    evidence.layout.length ? `【布局关系】\n${evidence.layout.map((item) => item.detail).join('\n')}` : '',
    combinationText ? `【牌面组合】\n${combinationText}` : '',
    selection ? `【解读选择】\n${selection.section}` : '',
    formatSchoolAlgorithmSection(evaluateLenormandSchoolAlgorithms({ spreadType: data.spreadType, cards }, combinations.length, options?.schools)),
    schools,
    options?.includeClassics ? copy.classics : '',
    selection?.task ? `【任务】\n${selection.task}` : '',
  ].filter(Boolean);
  const text = sections.join('\n\n');
  return { text: `${text}\n\n【问题】\n${question}` };
}
