import copy from '../data/lenormand-interpretation.json';
import tables from '../data/lenormand-evidence.json';
import type { LenormandSpreadId } from '../lenormand-spreads-meta';
import { fillTemplate, indexBy } from '../shared/declarative';
import { decisionAdvice, decisionArms, decisionCore, decisionForkEdges } from '../shared/decision-spread';
import { isPersonCard, neighboringCells } from './neighbors';
import type { GrandTableauGeometry, GrandTableauLayout } from '../lenormand';

export type LenormandSpread = LenormandSpreadId;
export type LenormandCard = { id: number; name: string; keywords: string[]; meaning: string; position: string; house?: string; row?: number; column?: number };
export type LenormandRelation = '牌序相邻' | '分支相邻' | NonNullable<ReturnType<typeof neighboringCells>>['relation'];
export type LenormandCombination = { card1: string; card2: string; position1: string; position2: string; relation: LenormandRelation; rowDistance: number; columnDistance: number; meaning: string; source: '固定组合' | '相邻牌义合读'; conditioned?: string };
export type LenormandLayout = { kind: string; positions: string[]; cards: string[]; detail: string };
export type LenormandValence = '顺畅' | '中性' | '阻滞';

const LENORMAND_POSITIVE_IDS = new Set(tables.LENORMAND_POSITIVE_IDS);
const LENORMAND_CHALLENGING_IDS = new Set(tables.LENORMAND_CHALLENGING_IDS);

export function cardValence(id: number): LenormandValence {
  if (LENORMAND_POSITIVE_IDS.has(id)) return '顺畅';
  if (LENORMAND_CHALLENGING_IDS.has(id)) return '阻滞';
  return '中性';
}

export function pairEchoLabel(v1: LenormandValence, v2: LenormandValence): string {
  return tables.valenceEcho[v1][v2];
}

export { isPersonCard };
export const lenormandDecisionEdges = [
  ...decisionForkEdges,
  ...decisionArms.map(({ pair }) => [pair[1], decisionAdvice] as const),
];

export function lenormandMirrorPairs(spread: LenormandSpread) {
  return spread === 'three' ? tables.mirrorPairs.three
    : spread === 'five' || spread === 'relationship' ? tables.mirrorPairs.five : [];
}

export const nearPerson = (cards: LenormandCard[], card: LenormandCard) => cards.filter((other) =>
  other.id !== card.id && neighboringCells(other, card));

function valenceCounts(cards: readonly LenormandCard[]) {
  let pos = 0, neg = 0;
  for (const card of cards) {
    const valence = cardValence(card.id);
    if (valence === '顺畅') pos++;
    else if (valence === '阻滞') neg++;
  }
  const tilt = pos > neg ? '顺畅占优' : neg > pos ? '阻滞偏重' : pos === 0 ? '全为中性媒介' : '顺逆均衡';
  return { pos, neg, neu: cards.length - pos - neg, tilt };
}

export function summarizeLenormandSpreadInsights(
  spreadType: LenormandSpread,
  cards: readonly LenormandCard[],
  combinations: readonly LenormandCombination[],
) {
  const { pos, neg, neu, tilt } = valenceCounts(cards);
  const netLine = `顺逆净倾向：顺畅 ${pos} / 中性 ${neu} / 阻滞 ${neg}（${tilt}）。`;
  const lineTilt = (indices: readonly number[]) => {
    const { pos: p, neg: n } = valenceCounts(indices.map((idx) => cards[idx]!));
    return `${p > n ? '偏顺' : n > p ? '偏阻' : '均衡'}(顺${p}/阻${n})`;
  };
  const nineLineTags = spreadType === 'nine'
    ? [
        ...tables.paths.map(({ kind, indices }) => `${kind}：${indices.map((i) => cards[i]!.name).join('→')}（${lineTilt(indices)}）`),
        `四角总势：${[0, 2, 6, 8].map((i) => cards[i]!.name).join('/')}（${lineTilt([0, 2, 6, 8])}）`,
      ]
    : [];
  const fixedInSpread = combinations.filter((c) => c.source === '固定组合').length;
  return { pos, neu, neg, tilt, fixedInSpread, netLine, nineLineTags };
}

export function analyzeLenormandRelations(
  spreadType: LenormandSpread,
  cards: LenormandCard[],
  combinations: LenormandCombination[],
  opts?: { suppressPairsSummary?: boolean; adjacentCount?: number },
) {
  const { pos: positiveCount, neg: challengingCount, neu: neutralCount, tilt: valenceTilt } = valenceCounts(cards);

  const cardByName = indexBy(cards, ({ name }) => name);
  const indicator = (index: number) => {
    const { position, name, id } = cards[index]!;
    return `「${position}」${name}（${cardValence(id)}）`;
  };
  const echo = (first: LenormandCard, second: LenormandCard) => pairEchoLabel(cardValence(first.id), cardValence(second.id));
  const templates: Partial<Record<LenormandSpread, { text: string; indices: number[] }>> = copy.indicators;
  const layoutType = spreadType === 'relationship' ? 'five' : spreadType;
  const template = templates[layoutType];
  let indicatorSummary: string;
  if (template) {
    const positions = Object.fromEntries(template.indices.map((index) => [index, indicator(index)]));
    indicatorSummary = fillTemplate(template.text, positions);
  } else if (spreadType === 'decision') {
    const branch = (left: LenormandCard, right: LenormandCard) => `${left.name}→${right.name}：${echo(left, right)}`;
    const arms = decisionArms.map(({ branch: name, pair: [left, right] }) =>
      `分支${name}（${branch(cards[left]!, cards[right]!)}）`);
    indicatorSummary = `核心指示牌：${indicator(decisionCore)}、${indicator(decisionAdvice)}；${arms.join('、')}`;
  } else if (spreadType === 'grandTableau') {
    const personNotes = cards
      .map((card, index) => ({ card, houseIndex: index + 1 }))
      .filter(({ card }) => isPersonCard(card))
      .map(({ card, houseIndex }) => {
        const neighbors = nearPerson(cards, card);
        const { pos: nPos, neg: nNeg } = valenceCounts(neighbors);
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
      pairSummaries.push(
        combo.source === '固定组合'
          ? `${combo.card1}+${combo.card2}（${combo.conditioned ?? relation}）`
          : `${combo.card1}+${combo.card2}（${relation}）`,
      );
    }
  }
  const fixedCount = combinations.filter((c) => c.source === '固定组合').length;
  const echoStats = [...echoCounts.entries()].map(([k, v]) => `${k} ${v} 组`).join('、');

  const mirrorEchoes = lenormandMirrorPairs(spreadType).map(({ label, left, right }) =>
    `${label}：${cards[left]!.name}↔${cards[right]!.name}（${echo(cards[left]!, cards[right]!)}）`);

  const pairsTail = !opts?.suppressPairsSummary && pairSummaries.length ? `；核心组合：${pairSummaries.join('；')}` : '';
  const scope = spreadType === 'grandTableau' && opts?.adjacentCount !== undefined
    ? `横纵及对角相邻共 ${opts.adjacentCount} 组，仅列固定组合与人物近身；下列分布只统计入选项。\n` : '';
  const lines = [
    `顺逆极性分布：顺畅 ${positiveCount} 张、中性 ${neutralCount} 张、阻滞 ${challengingCount} 张（${valenceTilt}）。`,
    `${indicatorSummary}。`,
    combinations.length
      ? `${scope}${spreadType === 'decision' ? '分支相邻牌组' : '相邻牌组'}顺逆呼应：共 ${combinations.length} 组，分布：${echoStats}${pairsTail}。`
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

export function buildLenormandLayout(spreadType: LenormandSpread, cards: LenormandCard[]): LenormandLayout[] {
  if (spreadType === 'nine') {
    return [{ kind: '九宫中心', positions: [cards[4]!.position], cards: [cards[4]!.name], detail: `中心位置为${cards[4]!.name}` }, ...tables.paths.map(({ kind, indices }) => {
      const path = indices.map((index) => cards[index]!);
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

export function buildGrandTableauLayout(
  cards: LenormandCard[],
  geometry: GrandTableauGeometry,
  indexToCoord: (idx: number, layout?: GrandTableauLayout) => { idx: number; row: number; col: number; isFateRow: boolean },
): LenormandLayout[] {
  const names = (indices: readonly number[]) => indices.map((index) => cards[index]!.name).join('→') || '无';
  const tiltTag = (indices: readonly number[]) => {
    if (!indices.length) return '';
    const { pos, neu, neg } = valenceCounts(indices.map((index) => cards[index]!));
    const bias = pos > neg ? '偏顺' : neg > pos ? '偏阻' : '均衡';
    return `（顺${pos}/中${neu}/阻${neg}·${bias}）`;
  };
  const entry = (kind: string, indices: readonly number[], detail: string): LenormandLayout => ({
    kind, positions: indices.map((index) => cards[index]!.position), cards: indices.map((index) => cards[index]!.name), detail,
  });
  const [topLeft, topRight, bottomLeft, bottomRight] = geometry.cornerIndices;
  const dimensions = geometry.layout === '8x4+4' ? '八列四排主阵' : '九列四排';
  const layout = [
    entry('四角定调', geometry.cornerIndices,
      `四角定调（${dimensions}）：主对角${names([topLeft, bottomRight])}，副对角${names([topRight, bottomLeft])}；上排两角为契机（${names([topLeft, topRight])}），下排两角为根基（${names([bottomLeft, bottomRight])}）${tiltTag(geometry.cornerIndices)}。`),
    entry('中心定调', geometry.centerIndices,
      `${geometry.layout === '8x4+4' ? '中心四牌' : '中心轴心'}（${dimensions}核心）：${names(geometry.centerIndices)}${tiltTag(geometry.centerIndices)}。`),
  ];
  if (geometry.fateRowIndices.length) {
    layout.push(entry('宿命行', geometry.fateRowIndices, `宿命行：从左至右合读${names(geometry.fateRowIndices)}${tiltTag(geometry.fateRowIndices)}，作为未来走向的收束线索。`));
  }
  const seenCycles = new Set<string>();
  for (const chain of geometry.houseChains) {
    const stepSignature = [...chain.cycle].map((s) => s.houseId).sort((a, b) => a - b).join(',');
    if (seenCycles.has(stepSignature) && chain.cycleLength > 1) continue;
    seenCycles.add(stepSignature);
    const chainIndices = chain.cycle.map((s) => s.houseId - 1);
    const detail = chain.isHome
      ? `宫位链（${chain.startHouseName}）：第${chain.startHouseId}宫(${chain.startHouseName}宫)自落${chain.startHouseName}，归宫自闭环。`
      : (() => {
          const shown = chain.cycle.length <= 8
            ? chain.cycle.map((s) => `第${s.houseId}宫(${s.houseName}宫)见${s.cardName}`)
            : [
                ...chain.cycle.slice(0, 5).map((s) => `第${s.houseId}宫(${s.houseName}宫)见${s.cardName}`),
                '…',
                ...chain.cycle.slice(-2).map((s) => `第${s.houseId}宫(${s.houseName}宫)见${s.cardName}`),
              ];
          return `宫位链（${chain.startHouseName}）：${shown.join('→')}→归回第${chain.startHouseId}宫（共${chain.cycleLength}步闭环）。`;
        })();
    layout.push(entry('宫位链', chainIndices, detail));
  }
  for (const { idx, knightIndices, distances, cross, diagonals, mirrors } of geometry.indicators) {
    const focus = `${cards[idx]!.name}（${cards[idx]!.position}）`;
    const horizontal = indexToCoord(idx, geometry.layout).isFateRow
      ? `同排未来宿命推进${names(cross.future)}${tiltTag(cross.future)}`
      : `左侧过去${names(cross.past)}${tiltTag(cross.past)}，右侧未来${names(cross.future)}${tiltTag(cross.future)}`;
    layout.push(
      entry('跳马位', [idx, ...knightIndices], `${focus}跳马位：${names(knightIndices)}${tiltTag(knightIndices)}。`),
      entry('十字轴线', [idx, ...cross.past, ...cross.future, ...cross.above, ...cross.below],
        `${focus}十字轴线（默认左过去/右未来口径）：${horizontal}；上方显意识${names(cross.above)}${tiltTag(cross.above)}，下方潜意识与根基${names(cross.below)}${tiltTag(cross.below)}。`),
      entry('四向斜线', [idx, ...diagonals.upperLeft, ...diagonals.upperRight, ...diagonals.lowerLeft, ...diagonals.lowerRight],
        `${focus}四向斜线：左上过往思路${names(diagonals.upperLeft)}，右上未来期望${names(diagonals.upperRight)}，左下旧日隐患${names(diagonals.lowerLeft)}，右下深层趋势${names(diagonals.lowerRight)}。`),
    );
    if (distances.length) {
      layout.push(entry('格距矩阵', [idx, ...distances.map((d) => d.idx)],
        `${focus}至其他指示牌格距：${distances.map((d) => `${cards[d.idx]!.name}(${d.zone}·${d.chebyshevDist}格·${d.side})`).join('、')}。`));
    }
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
    const mirrorText = [...directions].map(([index, labels]) => `${labels.join('兼')}${cards[index]!.name}`).join('、');
    layout.push(entry('镜像', [idx, ...directions.keys()], `${focus}镜像：${mirrorText || '无'}。`));
  }
  return layout;
}
