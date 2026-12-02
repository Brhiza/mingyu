import type { z } from 'zod';
import { formatSchoolGuidance } from '../prompt-selection';
import type { yapaiInput } from '../schemas/divination';
import { YAPAI_ROUND_COUNT, YAPAI_ROUND_SIZE } from './yapai-settings';
import { randomContext } from './random';
import { buildMethodSituationDigest } from './situation-digest';
import { YAPAI_SCHOOL_LABELS, YAPAI_SPREADS, YAPAI_TILES, type YapaiSpread, type YapaiTile } from './yapai-meta';

export * from './yapai-meta';

type Input = z.infer<typeof yapaiInput>;

const tripletRules = {
  different: { nameZh: '不同', grade: '上上', meaningZh: '六种点数各见一次，各有其位，宜整合多方条件。' },
  five: { nameZh: '五子', grade: '上上', meaningZh: '五面同点，局势归于一处，宜把握已成形的主线。' },
  'he-qiao': { nameZh: '合巧', grade: '上中', meaningZh: '四面同点，余两面相加与之相应，宜留意互补条件。' },
  'fen-xiang': { nameZh: '分相', grade: '上中', meaningZh: '两种点数各成三面，两势并立，宜厘清分工。' },
  'ma-jun': { nameZh: '马军', grade: '上中', meaningZh: '六面齐成两组顺连，宜按次序推进。' },
  'yao-er-san': { nameZh: '幺二三', grade: '上中', meaningZh: '一二三点各见两面，宜从起步到衔接依次落实。' },
  'dui-zi': { nameZh: '对子', grade: '中平', meaningZh: '副中见文对、武对或至尊对，有相应之处，可从已知助力着手。' },
  'er-san-kao': { nameZh: '二三靠', grade: '中平', meaningZh: '二三点多处相靠，局中有可借之力，宜待条件齐备。' },
  'zheng-kuai': { nameZh: '正快', grade: '下下', meaningZh: '恰有三面同点，其余三面合计至少十四点。' },
  scattered: { nameZh: '散局', grade: '待机慎行', meaningZh: '六面分布未成计开副型，宜审清条件再行动。' },
} as const;

type TripletRule = keyof typeof tripletRules;

const martialPairs = new Map([[23, '杂九对'], [25, '杂八对'], [27, '杂七对'], [29, '杂五对']]);
type PairKind = 'wen-pair' | 'wu-pair' | 'supreme-pair';

function pairKind(a: YapaiTile, b: YapaiTile): PairKind | null {
  if (a.id === b.id) return null;
  if (a.category === 'wen' && b.category === 'wen' && a.topPip === b.topPip && a.bottomPip === b.bottomPip) {
    return 'wen-pair';
  }
  const firstId = Math.min(a.id, b.id);
  if (Math.abs(a.id - b.id) === 1 && martialPairs.has(firstId)) return 'wu-pair';
  const [lower, higher] = a.topPip <= b.topPip ? [a, b] : [b, a];
  if (lower.topPip === 1 && lower.bottomPip === 2 && higher.topPip === 2 && higher.bottomPip === 4) return 'supreme-pair';
  return null;
}

const tripletOpenings: Record<TripletRule, number> = {
  different: 6, five: 5, 'he-qiao': 4, 'fen-xiang': 3, 'ma-jun': 3, 'yao-er-san': 3,
  'dui-zi': 3, 'er-san-kao': 3, 'zheng-kuai': 1, scattered: 0,
};

export function evaluateYapaiTriplet(tiles: [YapaiTile, YapaiTile, YapaiTile]) {
  return evaluateTriplet(tiles, false);
}

function evaluateTriplet(tiles: [YapaiTile, YapaiTile, YapaiTile], legacy: boolean) {
  return tripletCandidates(tiles, legacy)[0];
}

function tripletCandidates(tiles: [YapaiTile, YapaiTile, YapaiTile], legacy: boolean) {
  const halves = tiles.flatMap(({ topPip, bottomPip }) => [topPip, bottomPip]);
  const counts: [number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0];
  for (const pip of halves) counts[pip]++;

  const frequencies = counts.slice(1);
  const repeatedFour = counts.indexOf(4);
  const [a, b, c] = tiles;
  const result = (type: TripletRule) => ({
    kind: 'triplet' as const, type, ...tripletRules[type],
    meaningZh: legacy && type === 'dui-zi' ? '副中见文对或至尊对，有相应之处，可从已知助力着手。'
      : legacy && type === 'scattered' ? '六面分布未成前七副型，宜审清条件再行动。' : tripletRules[type].meaningZh,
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
  if (!legacy && lowRuns === 2) matches.push(result('yao-er-san'));
  if (lowRuns + highRuns === 2) matches.push(result('ma-jun'));
  const pairs = [[a, b], [a, c], [b, c]] as const;
  if (pairs.some(([first, second]) => {
    const pair = pairKind(first, second);
    return pair && (!legacy || pair !== 'wu-pair');
  })) matches.push(result('dui-zi'));
  if ((counts[2] >= 2 && counts[3] >= 2) || (lowRuns === 1 && (counts[2] >= 2 || counts[3] >= 2))) {
    matches.push(result('er-san-kao'));
  }
  const repeatedThree = counts.indexOf(3);
  if (!legacy && repeatedThree !== -1 && halves.reduce((sum, pip) => sum + pip, 0) - 3 * repeatedThree >= 14) {
    matches.push(result('zheng-kuai'));
  }
  return [...matches, result('scattered')];
}

export function evaluateYapaiPair(tiles: [YapaiTile, YapaiTile]) {
  return evaluatePair(tiles, false);
}

function evaluatePair(tiles: [YapaiTile, YapaiTile], legacy: boolean) {
  const [a, b] = tiles;
  const totalPips = a.totalPips + b.totalPips;
  const tenCount = Math.floor(totalPips / 10);
  const remainderPips = totalPips % 10;
  const isHeShi = remainderPips === 0;
  const parity: 'even' | 'odd' = totalPips % 2 === 0 ? 'even' : 'odd';
  const kind = pairKind(a, b);
  const pair = legacy && kind === 'wu-pair' ? null : kind;
  const [lower, higher] = a.totalPips <= b.totalPips ? [a.totalPips, b.totalPips] : [b.totalPips, a.totalPips];
  const gang: '天杠' | '地杠' | null = lower === 8 && higher === 12 ? '天杠' : lower === 2 && higher === 8 ? '地杠' : null;
  const base = { kind: 'pair' as const, pair, gang, totalPips, tenCount, remainderPips, isHeShi, parity };

  if (pair === 'supreme-pair') return { ...base, nameZh: '至尊对', meaningZh: '大头六与幺二相配，两张异形而成对，宜从彼此补足之处着眼。' };
  if (pair === 'wen-pair') return { ...base, nameZh: '文对', meaningZh: '两张文牌点纹相同，主题相应，宜审视重复出现的线索。' };
  if (pair === 'wu-pair') return { ...base, nameZh: martialPairs.get(Math.min(a.id, b.id))!, meaningZh: '两张武牌同点异纹，宜同时考察相应与互补之处。' };
  if (gang) return { ...base, nameZh: gang, meaningZh: `八点牌与${gang === '天杠' ? '天牌' : '地牌'}相配成${gang}，可结合两端点式参看。` };
  if (isHeShi) return { ...base, nameZh: '合十', meaningZh: '两牌点数相加逢整十，可参看两牌如何互补。' };
  return { ...base, nameZh: '点数合参', meaningZh: '结合两牌的文武、红黑与总点奇偶参看。' };
}

type Evaluation = ReturnType<typeof evaluateYapaiTriplet> | ReturnType<typeof evaluateYapaiPair> | ReturnType<typeof evaluateYapaiRound>;
type DrawMode = 'random' | 'manual' | 'interactive';

const drawMethods = {
  random: '洗牌后不放回抽取',
  manual: '按牌位手工录入',
  interactive: '界面逐张亲手选牌',
} as const;

function tileById(id: number): YapaiTile | undefined {
  return Number.isInteger(id) && id >= 1 && id <= YAPAI_TILES.length ? YAPAI_TILES[id - 1] : undefined;
}

// 馆藏《牙牌神数》〈开数〉、〈占法〉。逐轮保留原书五级。
function openingGrade(openings: number) {
  return openings >= 12 ? '上上' : openings >= 10 ? '上中' : openings >= 8 ? '中平' : openings >= 5 ? '中下' : '下下';
}

const oldClassicalRule = '每轮从左向右，同一起位取开数较高的相邻双牌或三牌副，同分先取双牌；已计开的牌不重复使用。逐轮分级，三轮合计另按同一阈值展示。';

const classicalRuleVersion = 'yapai-classical-full-v2';
const classicalTieBreak = '每轮从左向右，先筛选整排合法副型，再取同一起位开数最高的一副，同分先双牌、三牌同分按副型顺序；计开后跳过已用牌。';
const classicalRule = `${classicalTieBreak}保留三轮原始次序与等级，零开另行处理，合计仅供统计。`;

function evaluateYapaiRound(tiles: YapaiTile[], indices: readonly number[], oldClassical = false) {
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
    const triplets = c ? tripletCandidates([a, b, c], false) : [];
    const triplet = oldClassical ? triplets[0] : triplets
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
  return { kind: 'round' as const, nameZh: `${openings} 开`, meaningZh: oldClassical ? oldClassicalRule : classicalRule,
    openings, grade: openingGrade(openings), sets, unmatchedPositions };
}

function resolveTiles(ids: readonly number[], spread: YapaiSpread): YapaiTile[] {
  const { count, nameZh } = YAPAI_SPREADS[spread];
  if (ids.length !== count) throw new Error(`${nameZh}需要 ${count} 张牙牌。`);
  const seen = new Set<number>();
  return Array.from(ids, (id, index) => {
    if (spread === 'classical-full' && index % YAPAI_ROUND_SIZE === 0) seen.clear();
    const tile = tileById(id);
    if (!tile) throw new Error('牙牌 ID 必须是 1 至 32 的整数。');
    if (seen.has(id)) throw new Error(`同一牌阵不能重复使用牙牌 ID ${id}。`);
    seen.add(id);
    return tile;
  });
}

function drawTiles(count: number, randomSource?: () => number): YapaiTile[] {
  const random = randomContext(randomSource);
  const bag = [...YAPAI_TILES];
  for (let i = 0; i < count; i++) {
    const j = i + random.integer(bag.length - i);
    [bag[i], bag[j]] = [bag[j]!, bag[i]!];
  }
  return bag.slice(0, count);
}

function buildYapaiData(spread: YapaiSpread, tiles: YapaiTile[], timestamp: number, drawMode: DrawMode, legacy = false, oldClassical = false) {
  const config = YAPAI_SPREADS[spread];
  const groups = config.groups.map(({ nameZh, roleZh, indices }) => {
    const [a, b, c] = indices;
    const result = spread === 'classical-full' ? evaluateYapaiRound(tiles, indices, oldClassical)
      : c === undefined ? evaluatePair([tiles[a]!, tiles[b]!], legacy)
      : evaluateTriplet([tiles[a]!, tiles[b]!, tiles[c]!], legacy);
    return { nameZh, roleZh, indices: [...indices], result };
  });
  const totalPips = tiles.reduce((sum, tile) => sum + tile.totalPips, 0);
  const redPips = tiles.reduce((sum, tile) => sum + tile.redPips, 0);
  const rounds = groups.flatMap(({ result }, index) => result.kind === 'round'
    ? [{ round: index + 1, openings: result.openings, grade: result.grade, zeroOpening: result.openings === 0 }]
    : []);
  const totalOpenings = rounds.reduce((sum, round) => sum + round.openings, 0);
  const classical = oldClassical
    ? { rule: oldClassicalRule, totalOpenings, grade: openingGrade(totalOpenings) }
    : { rule: classicalRule, ruleVersion: classicalRuleVersion, tieBreak: classicalTieBreak, rounds, totalOpenings };
  return {
    spread, spreadNameZh: legacy && spread === 'classic-three' ? '上中下三副定局' : config.nameZh, timestamp, drawMode, drawMethod: drawMethods[drawMode],
    tiles, groups, totalPips, redPips, blackPips: totalPips - redPips,
    ...(!legacy ? { selectionMode: drawMode } : {}),
    ...(spread === 'classical-full' ? { classical } : {}),
  };
}

type YapaiSnapshot = ReturnType<typeof buildYapaiData>;
export type YapaiData = YapaiSnapshot & { selectionMode: DrawMode; integrity: string };

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
] as const;

const SHA256_H0 = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
] as const;

function sha256Hex(bytes: Uint8Array): string {
  const bitLenHi = Math.floor((bytes.length * 8) / 0x1_0000_0000);
  const bitLenLo = (bytes.length * 8) >>> 0;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  const hash: number[] = [...SHA256_H0];
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = hash;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e!, 6) ^ rotr(e!, 11) ^ rotr(e!, 25);
      const ch = (e! & f!) ^ (~e! & g!);
      const t1 = (h! + s1 + ch + SHA256_K[i]! + w[i]!) | 0;
      const s0 = rotr(a!, 2) ^ rotr(a!, 13) ^ rotr(a!, 22);
      const maj = (a! & b!) ^ (a! & c!) ^ (b! & c!);
      const t2 = (s0 + maj) | 0;
      h = g; g = f; f = e; e = (d! + t1) | 0;
      d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    hash[0] = (hash[0]! + a!) | 0;
    hash[1] = (hash[1]! + b!) | 0;
    hash[2] = (hash[2]! + c!) | 0;
    hash[3] = (hash[3]! + d!) | 0;
    hash[4] = (hash[4]! + e!) | 0;
    hash[5] = (hash[5]! + f!) | 0;
    hash[6] = (hash[6]! + g!) | 0;
    hash[7] = (hash[7]! + h!) | 0;
  }
  return hash.map((word) => (word >>> 0).toString(16).padStart(8, '0')).join('');
}

async function snapshotIntegrity(data: YapaiSnapshot): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof subtle.digest === 'function') {
    const digest = await subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return sha256Hex(bytes);
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

function sameSnapshot(value: unknown, expected: unknown): boolean {
  const target = record(expected);
  if (!target) return value === expected;
  const source = record(value);
  if (!source || Array.isArray(value) !== Array.isArray(expected)) return false;
  if (Array.isArray(value) && Array.isArray(expected) && value.length !== expected.length) return false;
  const keys = Object.keys(target);
  return Object.keys(source).length === keys.length && keys.every((key) =>
    Object.hasOwn(source, key) && sameSnapshot(source[key], target[key]),
  );
}

function validTimestamp(timestamp: unknown): timestamp is number {
  return typeof timestamp === 'number' && Number.isInteger(timestamp) && Number.isFinite(new Date(timestamp).getTime());
}

export async function verifySavedYapai(value: unknown, savedCurrentTime?: string): Promise<YapaiSnapshot> {
  const saved = record(value);
  const { spread, tiles, timestamp, drawMode } = saved ?? {};
  if (typeof spread !== 'string' || !Object.hasOwn(YAPAI_SPREADS, spread) || !Array.isArray(tiles) ||
      !validTimestamp(timestamp) || (savedCurrentTime !== undefined && Date.parse(savedCurrentTime) !== timestamp)
      || typeof drawMode !== 'string' || !Object.hasOwn(drawMethods, drawMode)) {
    throw new Error('防篡改校验失败：牙牌牌阵、抽牌方式或时间戳无效。');
  }

  let canonicalTiles: YapaiTile[];
  try {
    canonicalTiles = resolveTiles(tiles.map((tile) => record(tile)?.id as number), spread as YapaiSpread);
  } catch (error) {
    throw new Error('防篡改校验失败：牙牌 ID 或牌阵数量无效。', { cause: error });
  }
  const data = buildYapaiData(spread as YapaiSpread, canonicalTiles, timestamp, drawMode as DrawMode);
  const integrity = await snapshotIntegrity(data);
  if (sameSnapshot(value, { ...data, integrity })) return data;
  if (spread === 'classical-full' && !Object.hasOwn(record(saved?.classical) ?? {}, 'ruleVersion')) {
    const legacy = buildYapaiData(spread, canonicalTiles, timestamp, drawMode as DrawMode, false, true);
    if (sameSnapshot(value, { ...legacy, integrity: await snapshotIntegrity(legacy) })) return data;
  }
  if (spread !== 'classical-full' && !Object.hasOwn(saved!, 'selectionMode')) {
    const legacy = buildYapaiData(spread as YapaiSpread, canonicalTiles, timestamp, drawMode as DrawMode, true);
    if (sameSnapshot(value, { ...legacy, integrity: await snapshotIntegrity(legacy) })) return data;
  }
  throw new Error('防篡改校验失败：牙牌快照的牌面、点数、副型、等级、牌阵或时间戳不一致。');
}

function describeClassical(classical: NonNullable<YapaiSnapshot['classical']>) {
  if (!classical.rounds) return [];
  return [
    `有序三轮等级：${classical.rounds.map(({ round, openings, grade, zeroOpening }) =>
      `第${round}轮 ${openings} 开（${zeroOpening ? `零开，另行处理；常规分级${grade}` : grade}）`).join(' → ')}`,
    `三轮合计 ${classical.totalOpenings} 开（辅助统计）`,
  ];
}

function describeResult(result: Evaluation): string {
  if (result.kind !== 'pair') return `${result.nameZh}（${result.grade}）`;
  return `${result.nameZh}（${result.totalPips} 点 · ${result.parity === 'even' ? '偶数' : '奇数'}）`;
}

function renderYapaiPrompt(data: YapaiSnapshot, question: string, options: Input['prompt'], now: string) {
  const groups = data.groups.map(({ nameZh, roleZh, indices, result }) => {
    if (result.kind === 'round') {
      const orderedTiles = indices.map((index) => `${data.tiles[index].nameZh} #${data.tiles[index].id}`).join('、');
      const evidence = result.sets.map((set) => `第 ${set.positions.join('、')} 位（ID ${set.tileIds.join('、')}）：${set.nameZh}，${set.openings} 开。`);
      return [`${nameZh}｜${describeResult(result)}`, `牌序：${orderedTiles}`, ...evidence,
        `未计开牌位：${result.unmatchedPositions.join('、') || '无'}。`].join('\n');
    }
    const lines = indices.map((index) => {
      const tile = data.tiles[index]!;
      return `- ${tile.nameZh}（ID ${tile.id}，${tile.category === 'wen' ? '文' : '武'}，上 ${tile.topPip} 下 ${tile.bottomPip}，红 ${tile.redPips} 黑 ${tile.blackPips}）：${tile.meaningZh}`;
    });
    const pairDetails = result.kind === 'pair'
      ? [`合十：${result.isHeShi ? '是' : '否'}；杠：${result.gang ?? '无'}；去十余 ${result.remainderPips} 点。`]
      : (() => {
        const pairs = indices.flatMap((left, index) => indices.slice(index + 1).map((right) =>
          evaluateYapaiPair([data.tiles[left], data.tiles[right]]))).filter(({ pair }) => pair);
        return pairs.length ? [`副内配对：${pairs.map(({ nameZh }) => nameZh).join('、')}。`] : [];
      })();
    return [`${nameZh} · ${roleZh}｜${describeResult(result)}`, ...lines, result.meaningZh, ...pairDetails].join('\n');
  });
  const schoolSection = formatSchoolGuidance(options?.schools, YAPAI_SCHOOL_LABELS, {
    heading: '解读流派', basisLabel: '传统依据',
  });
  const digestLines = buildMethodSituationDigest('yapai', data, question);
  return {
    text: [
      `【牙牌神数】\n${data.spreadNameZh} · ${data.drawMethod} · 共 ${data.totalPips} 点（红 ${data.redPips}，黑 ${data.blackPips}）`,
      digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
      `【抽牌时间】\n${new Date(data.timestamp).toISOString()}\n【提示词参考时间】\n${now}`,
      data.classical ? `【三轮开数】\n${describeClassical(data.classical).join('\n')}。${data.classical.rule}` : '',
      groups.join('\n\n'),
      schoolSection,
      '【任务】\n围绕问题按牌位解读这次实际抽出的牙牌，沿用已经判定的副型和等级。将点式结构与象意区分开，给出可供参考的观察。',
      `【问题】\n${question}`,
    ].filter(Boolean).join('\n\n'),
  };
}

export async function yapai(input: Input, now = new Date().toISOString(), randomSource?: () => number) {
  const spread = input.yapai?.spread ?? 'classic-three';
  const manual = input.yapai?.manualTileIds;
  const timestamp = new Date(now).getTime();
  if (!validTimestamp(timestamp)) throw new Error('牙牌抽牌时间无效。');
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
    prompt: renderYapaiPrompt(data, input.question, input.prompt, now),
  };
}

export async function promptForSavedYapai(
  value: unknown,
  question: string,
  options: Input['prompt'],
  now = new Date().toISOString(),
  savedCurrentTime?: string,
) {
  return renderYapaiPrompt(await verifySavedYapai(value, savedCurrentTime), question, options, now);
}
