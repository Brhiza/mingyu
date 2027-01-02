import { nowWholeSecondIso } from '../core/whole-second-iso';
import { dominoEvidence } from './school-algorithms/oracle-evidence';
import tables from './data/yapai-rules.json';
import type { z } from 'zod';
import { formatSchoolGuidance } from '../prompt/prompt-selection';
import type { yapaiInput } from '../schemas/divination';
import { YAPAI_ROUND_COUNT, YAPAI_ROUND_SIZE, YAPAI_ROUND_LABEL } from './yapai-settings';
import { randomContext } from './random';
import { drawWithoutReplacement } from './shared/deck-shuffle';
import { DomainError, inputError } from '../core/domain-error-base';
import { parseIsoTimestamp } from './shared/fixed-offset-time';
import { sameJsonValue } from '../core/json-value';
import { digestYapai } from './situation-digest/cards-yapai';
import type { DigestRecord } from './situation-digest/types';
import { evaluateYapaiPair, pairKind, scanYapaiTileFeatures } from './yapai/pair';
import { yapaiSectionTitle, yapaiTrendFacts } from './yapai/trend';
export { evaluateYapaiPair } from './yapai/pair';
import { buildYapaiTopicFocus } from './yapai/topic-focus';
import { computeYapaiSnapshotIntegrity } from './yapai-integrity';
import { YAPAI_SCHOOL_LABELS, YAPAI_SPREADS, YAPAI_TILES, yapaiOpeningLabel, type YapaiSpread, type YapaiTile } from './yapai-meta';

export * from './yapai-meta';

type Input = z.infer<typeof yapaiInput>;

const tripletRules = tables.tripletRules;

type TripletRule = keyof typeof tripletRules;

const tripletOpenings: Record<TripletRule, number> = tables.tripletOpenings;

export function evaluateYapaiTriplet(tiles: [YapaiTile, YapaiTile, YapaiTile]) {
  return evaluateTriplet(tiles);
}

function evaluateTriplet(tiles: [YapaiTile, YapaiTile, YapaiTile]) {
  return tripletCandidates(tiles)[0];
}

function tripletCandidates(tiles: [YapaiTile, YapaiTile, YapaiTile]) {
  const halves = tiles.flatMap(({ topPip, bottomPip }) => [topPip, bottomPip]);
  const counts: [number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0];
  for (const pip of halves) counts[pip]++;

  const frequencies = counts.slice(1);
  const repeatedFour = counts.indexOf(4);
  const [a, b, c] = tiles;
  const result = (type: TripletRule) => ({
    kind: 'triplet' as const, type, ...tripletRules[type],
    meaningZh: tripletRules[type].meaningZh,
    counts,
  });

  const matches: ReturnType<typeof result>[] = [];
  if (frequencies.every((count) => count === 1)) matches.push(result('different'));
  if (frequencies.includes(5)) matches.push(result('five'));
  if (repeatedFour >= 2 && halves.filter((pip) => pip !== repeatedFour).reduce((sum, pip) => sum + pip, 0) === repeatedFour) {
    matches.push(result('he-qiao'));
  }
  if (frequencies.filter((count) => count === 3).length === 2) matches.push(result('fen-xiang'));

  const lowRuns = Math.min(counts[1], counts[2], counts[3]);
  const highRuns = Math.min(counts[4], counts[5], counts[6]);
  if (lowRuns === 2) matches.push(result('yao-er-san'));
  if (highRuns === 2) matches.push(result('ma-jun'));
  const pairs = [[a, b], [a, c], [b, c]] as const;
  if (pairs.some(([first, second]) => {
    const pair = pairKind(first, second);
    return pair;
  })) matches.push(result('dui-zi'));
  // 《绘芳录》第十八回以长二、长三、天牌成二三靠，二、三、六各两面。
  if (counts[2] === 2 && counts[3] === 2 && counts[6] === 2) matches.push(result('er-san-kao'));
  const repeatedThree = counts.indexOf(3);
  if (repeatedThree !== -1 && halves.reduce((sum, pip) => sum + pip, 0) - 3 * repeatedThree >= 14) {
    matches.push(result('zheng-kuai'));
  }
  return [...matches, result('scattered')];
}

type Evaluation = ReturnType<typeof evaluateYapaiTriplet> | ReturnType<typeof evaluateYapaiPair> | ReturnType<typeof evaluateYapaiRound>;
type DrawMode = 'random' | 'manual' | 'interactive';

const drawMethods = tables.drawMethods;

function tileById(id: number): YapaiTile | undefined {
  return Number.isInteger(id) && id >= 1 && id <= YAPAI_TILES.length ? YAPAI_TILES[id - 1] : undefined;
}

// 馆藏《牙牌神数》〈开数〉、〈占法〉。逐轮保留原书五级。
function openingGrade(openings: number) {
  return openings >= 12 ? '上上' : openings >= 10 ? '上中' : openings >= 8 ? '中平' : openings >= 5 ? '中下' : '下下';
}


const classicalRuleVersion = 'yapai-classical-full-v2';
const classicalTieBreak = '每轮从左向右，先筛选整排合法副型，再取同一起位开数最高的一副，同分先双牌、三牌同分按副型顺序；计开后跳过已用牌。';
const classicalRule = `${classicalTieBreak}保留三轮原始次序与等级，零开另行处理，合计仅供统计。`;

function evaluateYapaiRound(tiles: YapaiTile[], indices: readonly number[]) {
  const sets: { positions: number[]; tileIds: number[]; nameZh: string; openings: number }[] = [];
  const unmatchedPositions: number[] = [];
  let openings = 0;
  for (let index = 0; index < indices.length;) {
    const a = tiles[indices[index]];
    const b = tiles[indices[index + 1]];
    const c = tiles[indices[index + 2]];
    const pair = b && evaluateYapaiPair([a, b]);
    const pairOpenings = pair && pair.pair ? 3 : 0;
    // 整排对子仅由相邻双牌计开，不能遮蔽同窗口内的合法三牌副。
    const triplets = c ? tripletCandidates([a, b, c]) : [];
    const triplet = triplets
      .filter(({ type }) => type !== 'dui-zi')
      .sort((left, right) => tripletOpenings[right.type] - tripletOpenings[left.type])[0];
    const tripletScore = triplet && triplet.type !== 'dui-zi' ? tripletOpenings[triplet.type] : 0;
    const useTriplet = tripletScore > pairOpenings;
    const score = useTriplet ? tripletScore : pairOpenings;
    if (!score) {
      unmatchedPositions.push(index + 1);
      index++;
      continue;
    }
    const size = useTriplet ? 3 : 2;
    sets.push({
      positions: Array.from({ length: size }, (_, offset) => index + offset + 1),
      tileIds: indices.slice(index, index + size).map((position) => tiles[position].id),
      nameZh: useTriplet ? triplet!.nameZh : pair!.nameZh,
      openings: score,
    });
    openings += score;
    index += size;
  }
  return { kind: 'round' as const, nameZh: `${openings} 开`, meaningZh: classicalRule,
    openings, grade: openingGrade(openings), sets, unmatchedPositions };
}

function resolveTiles(ids: readonly number[], spread: YapaiSpread): YapaiTile[] {
  const { count, nameZh } = YAPAI_SPREADS[spread];
  if (ids.length !== count) throw inputError(`${nameZh}需要 ${count} 张牙牌。`, 'yapai.manualTileIds');
  const seen = new Set<number>();
  return Array.from(ids, (id, index) => {
    if (spread === 'classical-full' && index % YAPAI_ROUND_SIZE === 0) seen.clear();
    const tile = tileById(id);
    if (!tile) throw inputError('牙牌 ID 必须是 1 至 32 的整数。', 'yapai.manualTileIds');
    if (seen.has(id)) throw inputError(`同一牌阵不能重复使用牙牌 ID ${id}。`, 'yapai.manualTileIds');
    seen.add(id);
    return tile;
  });
}

function drawTiles(count: number, randomSource?: () => number): YapaiTile[] {
  return drawWithoutReplacement([...YAPAI_TILES], count, randomContext(randomSource).integer);
}

function buildYapaiData(spread: YapaiSpread, tiles: YapaiTile[], timestamp: number, drawMode: DrawMode) {
  const config = YAPAI_SPREADS[spread];
  const groups = config.groups.map(({ nameZh, roleZh, indices }) => {
    const [a, b, c] = indices;
    const result = spread === 'classical-full' ? evaluateYapaiRound(tiles, indices)
      : c === undefined ? evaluateYapaiPair([tiles[a]!, tiles[b]!])
      : evaluateTriplet([tiles[a]!, tiles[b]!, tiles[c]!]);
    return { nameZh, roleZh, indices: [...indices], result };
  });
  const totalPips = tiles.reduce((sum, tile) => sum + tile.totalPips, 0);
  const redPips = tiles.reduce((sum, tile) => sum + tile.redPips, 0);
  const rounds = groups.flatMap(({ result }, index) => result.kind === 'round'
    ? [{ round: index + 1, openings: result.openings, grade: result.grade, zeroOpening: result.openings === 0 }]
    : []);
  const totalOpenings = rounds.reduce((sum, round) => sum + round.openings, 0);
  const classical = { rule: classicalRule, ruleVersion: classicalRuleVersion, tieBreak: classicalTieBreak, rounds, totalOpenings };
  return {
    spread, spreadNameZh: config.nameZh, timestamp, drawMode, drawMethod: drawMethods[drawMode],
    tiles, groups, totalPips, redPips, blackPips: totalPips - redPips,
    selectionMode: drawMode,
    ...(spread === 'classical-full' ? { classical } : {}),
  };
}

type YapaiSnapshot = ReturnType<typeof buildYapaiData>;
export type YapaiData = YapaiSnapshot & { selectionMode: DrawMode; integrity: string };

async function snapshotIntegrity(data: YapaiSnapshot): Promise<string> {
  return computeYapaiSnapshotIntegrity(data);
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

function validTimestamp(timestamp: unknown): timestamp is number {
  return typeof timestamp === 'number' && Number.isInteger(timestamp) && Number.isFinite(new Date(timestamp).getTime());
}

export async function verifySavedYapai(value: unknown, savedCurrentTime: string): Promise<YapaiSnapshot> {
  const tamper = (message: string, path = 'result.data', cause?: unknown) =>
    new DomainError('REPROMPT_SNAPSHOT_TAMPERED', message, { path, cause });
  const saved = record(value);
  const { spread, tiles, timestamp, drawMode } = saved ?? {};
  if (!validTimestamp(timestamp) || parseIsoTimestamp(savedCurrentTime) !== timestamp) {
    throw tamper('防篡改校验失败：牙牌抽牌时间戳无效或与保存时刻不一致。', 'result.data.timestamp');
  }
  if (typeof spread !== 'string' || !Object.hasOwn(YAPAI_SPREADS, spread) || !Array.isArray(tiles)
      || typeof drawMode !== 'string' || !Object.hasOwn(drawMethods, drawMode)) {
    throw tamper('防篡改校验失败：牙牌牌阵、抽牌方式或牌面无效。');
  }

  let canonicalTiles: YapaiTile[];
  try {
    canonicalTiles = resolveTiles(tiles.map((tile) => record(tile)?.id as number), spread as YapaiSpread);
  } catch (error) {
    throw tamper('防篡改校验失败：牙牌 ID 或牌阵数量无效。', 'result.data', error);
  }
  const data = buildYapaiData(spread as YapaiSpread, canonicalTiles, timestamp, drawMode as DrawMode);
  const integrity = await snapshotIntegrity(data);
  if (sameJsonValue(value, { ...data, integrity })) return data;
  throw tamper('防篡改校验失败：牙牌快照的牌面、点数、副型、等级、牌阵或时间戳不一致。');
}

function describeClassical(classical: NonNullable<YapaiSnapshot['classical']>) {
  return [
    `有序三轮等级：${classical.rounds.map(item =>
      `第${item.round}轮 ${item.openings} 开（${yapaiOpeningLabel(item)}）`).join(' → ')}`,
    `三轮合计 ${classical.totalOpenings} 开（辅助统计）`,
  ];
}

function describeResult(result: Evaluation): string {
  if (result.kind === 'round') return `${result.nameZh}（${yapaiOpeningLabel(result)}）`;
  if (result.kind !== 'pair') return `${result.nameZh}（${result.grade}）`;
  return `${result.nameZh}（${result.totalPips} 点 · ${result.parity === 'even' ? '偶数' : '奇数'}）`;
}

export function summarizeYapaiTrend(data: YapaiSnapshot): string {
  const { wen, wu, trend, pipBalance } = yapaiTrendFacts(data);
  const tone = pipBalance > 0 ? '偏明动' : pipBalance < 0 ? '黑多沉潜宜稳' : '红黑均平';
  const pipTone = `红${data.redPips}黑${data.blackPips}(${tone})`;
  return [`文${wen}武${wu}`, pipTone, trend].filter(Boolean).join('｜');
}

function renderYapaiPrompt(data: YapaiSnapshot, question: string, options: Input['prompt']) {
  const groups = data.groups.map(({ nameZh, roleZh, indices, result }) => {
    const groupTiles = indices.map((index) => data.tiles[index]!);
    const gWen = groupTiles.filter((t) => t.category === 'wen').length;
    const gRed = groupTiles.reduce((s, t) => s + t.redPips, 0);
    const gBlack = groupTiles.reduce((s, t) => s + t.blackPips, 0);
    const groupStat = `文${gWen}武${groupTiles.length - gWen}·红${gRed}黑${gBlack}`;
    if (result.kind === 'round') {
      const orderedTiles = indices.map((index) => `${data.tiles[index].nameZh} #${data.tiles[index].id}`).join('、');
      const evidence = result.sets.map((set) => `第 ${set.positions.join('、')} 位（ID ${set.tileIds.join('、')}）：${set.nameZh}，${set.openings} 开。`);
      return [`${nameZh}｜${describeResult(result)}（${groupStat}）`, `牌序：${orderedTiles}`, ...evidence,
        ...(result.unmatchedPositions.length ? [`未计开牌位：${result.unmatchedPositions.join('、')}。`] : [])].join('\n');
    }
    const lines = indices.map((index) => {
      const tile = data.tiles[index]!;
      return `- ${tile.nameZh} #${tile.id}（${tile.category === 'wen' ? '文' : '武'}·上${tile.topPip}下${tile.bottomPip}·红${tile.redPips}黑${tile.blackPips}）：${tile.meaningZh}`;
    });
    const pairDetails = result.kind === 'pair'
      ? [`合十：${result.isHeShi ? '是' : '否'}；杠：${result.gang ?? '无'}；去十余 ${result.remainderPips} 点。`]
      : (() => {
        const features = scanYapaiTileFeatures(data.tiles, indices);
        return features.length ? [`副内特征（配对/杠/合十）：${features.join('、')}。`] : [];
      })();
    const meaningLine = result.meaningZh === '六面分布未成计开副型，宜审清条件再行动。' ? '' : result.meaningZh;
    return [`${nameZh} · ${roleZh}｜${describeResult(result)}（${groupStat}）`, ...lines, meaningLine, ...pairDetails].filter(Boolean).join('\n');
  });
  const schoolSection = formatSchoolGuidance(options?.schools, YAPAI_SCHOOL_LABELS, {
    heading: '解读流派', basisLabel: '传统依据',
  });
  const digestLines = digestYapai(data as unknown as DigestRecord);
  const trendNote = summarizeYapaiTrend(data);
  const pipHistogramLine = data.spread === 'classic-three' || data.spread === 'classical-full'
    ? (() => {
        const pipCounts = [0, 0, 0, 0, 0, 0, 0];
        for (const t of data.tiles) { pipCounts[t.topPip]++; pipCounts[t.bottomPip]++; }
        return `全局点面频次(1–6点)：${pipCounts.slice(1).map((c, i) => `${i + 1}点×${c}`).join('、')}。`;
      })()
    : '';
  return {
    text: [
      digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
      data.classical ? `【三轮开数】\n${YAPAI_ROUND_LABEL}，逐轮独立，轮内不放回，不跨轮计开。\n${describeClassical(data.classical).join('\n')}` : '',
      groups.length ? `【${yapaiSectionTitle[data.spread]}】\n${data.spreadNameZh} · 共 ${data.totalPips} 点（红 ${data.redPips}，黑 ${data.blackPips}）${trendNote ? `｜${trendNote}` : ''}${pipHistogramLine ? `\n${pipHistogramLine}` : ''}\n\n${groups.join('\n\n')}` : '',
      buildYapaiTopicFocus(data, question),
      dominoEvidence(data, options?.schools),
      schoolSection,
      `【问题】\n${question}`,
    ].filter(Boolean).join('\n\n'),
  };
}

export async function yapai(input: Input, now = nowWholeSecondIso(), randomSource?: () => number) {
  const spread = input.yapai?.spread ?? 'classic-three';
  const manual = input.yapai?.manualTileIds;
  const timestamp = parseIsoTimestamp(now);
  if (!validTimestamp(timestamp)) throw inputError('牙牌抽牌时间无效。', 'currentTime');
  const tiles = manual ? resolveTiles(manual, spread)
    : spread === 'classical-full' ? Array.from({ length: YAPAI_ROUND_COUNT }, () => drawTiles(YAPAI_ROUND_SIZE, randomSource)).flat()
    : drawTiles(YAPAI_SPREADS[spread].count, randomSource);
  const drawMode = manual ? input.yapai?.selectionMode ?? 'manual' : 'random';
  const snapshot = buildYapaiData(spread, tiles, timestamp, drawMode);
  const data: YapaiData = { ...snapshot, selectionMode: drawMode, integrity: await snapshotIntegrity(snapshot) };
  return {
    data,
    summary: {
      title: `牙牌神数 · ${data.spreadNameZh}`,
      tags: [`牌阵：${data.spreadNameZh}`, `牌数：${data.tiles.length} 张`],
      lines: [
        ...(data.classical ? describeClassical(data.classical) : []),
        ...data.groups.map(({ nameZh, roleZh, result }) => `${nameZh} · ${roleZh}：${describeResult(result)}`),
      ],
    },
    prompt: renderYapaiPrompt(data, input.question, input.prompt),
  };
}

export async function promptForSavedYapai(
  value: unknown,
  question: string,
  options: Input['prompt'],
  _now: string,
  savedCurrentTime: string,
) {
  return renderYapaiPrompt(await verifySavedYapai(value, savedCurrentTime), question, options);
}
