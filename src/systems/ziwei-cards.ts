import { makeSnapshotTimeBasis, parseSnapshotTime, verifySnapshotTime } from '../reprompt/snapshot-verifier';
import type { z } from 'zod';
import { formatSchoolGuidance } from '../prompt-selection';
import { ziweiCardsInput } from '../schemas/divination';
import { getProlepticGregorianDaySixtyCycle, getSolarYmdDaySixtyCycle } from './calendar';
import { randomContext } from './random';
import { buildMethodSituationDigest } from './situation-digest';
import { findZiweiCardCombinations, ZIWEI_CARD_COMBINATION_COUNT } from './ziwei-card-combinations';
import { MUTAGEN_LABELS, STEM_MUTAGENS } from './ziwei/constants';
import {
  ZIWEI_CARD_DECK_LABELS,
  ZIWEI_CARD_GROUP_LABELS,
  ZIWEI_CARD_SPREADS,
  ZIWEI_CARDS,
  ZIWEI_CARDS_SCHOOL_LABELS,
  type DrawnZiweiCard,
  type ZiweiCardCombination,
  type ZiweiCardDefinition,
  type ZiweiCardDeckScope,
  type ZiweiCardElement,
  type ZiweiCardGroup,
  type ZiweiCardSpread,
  type ZiweiCardThreeMode,
} from './ziwei-cards-meta';
import type { HeavenlyStem } from './ziwei/types';

export * from './ziwei-cards-meta';

type Input = z.infer<typeof ziweiCardsInput>;
type CardOptions = NonNullable<Input['ziweiCards']>;

const cardById = new Map(ZIWEI_CARDS.map((card) => [card.id, card]));

interface ZiweiCardsSnapshot {
  divinationTime: string;
  cardIds: string[];
  deckScope: ZiweiCardDeckScope;
  selectionMode: 'random' | 'manual' | 'interactive';
  manualSiHuaStem?: HeavenlyStem;
}

const drawMethods = { random: '随机不放回抽牌', manual: '按牌位手工录入', interactive: '界面逐张抽牌' } as const;

export interface ZiweiCardsData {
  spread: ZiweiCardSpread;
  spreadNameZh: string;
  threeMode?: ZiweiCardThreeMode;
  deckScope: ZiweiCardDeckScope;
  enableSihua: boolean;
  siHuaStem: HeavenlyStem | null;
  siHuaStemSource: 'manual' | 'divination-day' | null;
  timestamp: number;
  drawMethod: string;
  snapshot: ZiweiCardsSnapshot;
  drawn: DrawnZiweiCard[];
  elementCounts: Record<ZiweiCardElement, number>;
  groupCounts: Record<ZiweiCardGroup, number>;
  combinations: ZiweiCardCombination[];
  elementFlow: ReturnType<typeof analyzeElementFlow>;
}

const generates = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' } as const;
const controls = { 木: '土', 火: '金', 土: '水', 金: '木', 水: '火' } as const;

// 核心连两案入口，各案机会与代价相连，同类位置跨案平行比较。
const decisionEdges = [[0, 1], [0, 3], [1, 2], [3, 4], [1, 3], [2, 4]] as const;

function analyzeElementFlow(drawn: DrawnZiweiCard[], spread?: ZiweiCardSpread) {
  const edges = spread === 'decision' ? decisionEdges : drawn.slice(1).map((_, index) => [index, index + 1] as const);
  const links = edges.map(([first, second]) => {
    const left = drawn[first], right = drawn[second];
    const a = left.card.element, b = right.card.element;
    const relation: '比和' | '相生' | '相克' = a === b ? '比和' : generates[a] === b || generates[b] === a ? '相生' : '相克';
    const forward = a === b || generates[a] === b || controls[a] === b;
    const [from, to] = forward ? [left, right] : [right, left];
    return { relation, from: from.positionName, to: to.positionName, elements: [from.card.element, to.card.element] };
  });
  const counts = { 相生: 0, 相克: 0, 比和: 0 };
  const controlCounts = new Map<string, number>();
  for (const { relation, elements: [from, to] } of links) {
    counts[relation]++;
    if (relation === '相克') {
      const key = `${from}克${to}`;
      controlCounts.set(key, (controlCounts.get(key) ?? 0) + 1);
    }
  }
  const maxControls = Math.max(0, ...controlCounts.values());
  const mainControls = [...controlCounts].filter(([, count]) => count === maxControls).map(([key]) => key);
  return { links, counts, mainControls };
}

function resolveDraw(spread: ZiweiCardSpread, scope: ZiweiCardDeckScope, ids?: string[], source?: () => number) {
  const { count, nameZh } = ZIWEI_CARD_SPREADS[spread];
  if (ids) {
    if (ids.length !== count) throw new Error(`${nameZh}需要按牌位提供 ${count} 张紫微牌。`);
    if (new Set(ids).size !== ids.length) throw new Error('同一牌阵的紫微牌 ID 不可重复。');
    return ids.map((id) => {
      const card = cardById.get(id);
      if (!card) throw new Error(`无效的紫微牌 ID：${id}。`);
      if (scope === 'major' && card.group !== 'major') throw new Error(`主星牌组不可录入「${card.nameZh}」。`);
      return card;
    });
  }

  const bag = ZIWEI_CARDS.filter((card) => scope === 'full' || card.group === 'major');
  const random = randomContext(source);
  // 只洗本次需要的牌位，每张牌仅入选一次。
  for (let index = 0; index < count; index++) {
    const target = index + random.integer(bag.length - index);
    [bag[index], bag[target]] = [bag[target], bag[index]];
  }
  return bag.slice(0, count);
}

function buildData(
  settings: CardOptions,
  snapshot: ZiweiCardsSnapshot,
  cards: ZiweiCardDefinition[],
  options?: { legacyJulianDayStem?: boolean },
): ZiweiCardsData {
  const spread = settings.spread ?? 'three';
  const { nameZh, slots } = ZIWEI_CARD_SPREADS[spread];
  const threeMode = spread === 'three' ? settings.threeMode ?? 'time' : undefined;
  const { deckScope } = snapshot;
  const enableSihua = settings.enableSihua ?? true;
  const timestamp = parseSnapshotTime(snapshot.divinationTime, '紫微牌占时须为带 UTC 偏移的 ISO 时刻。');
  if (!Number.isFinite(timestamp)) throw new Error('紫微牌占时无效。');

  let siHuaStem: HeavenlyStem | null = null;
  let siHuaStemSource: ZiweiCardsData['siHuaStemSource'] = null;
  if (enableSihua) {
    if (snapshot.manualSiHuaStem) {
      siHuaStem = snapshot.manualSiHuaStem;
      siHuaStemSource = 'manual';
    } else {
      const beijing = new Date(timestamp + 8 * 3_600_000);
      const day = options?.legacyJulianDayStem
        ? getSolarYmdDaySixtyCycle(beijing.getUTCFullYear(), beijing.getUTCMonth() + 1, beijing.getUTCDate())
        : getProlepticGregorianDaySixtyCycle({
          year: beijing.getUTCFullYear(),
          month: beijing.getUTCMonth() + 1,
          day: beijing.getUTCDate(),
          hour: 12,
        });
      siHuaStem = day[0] as HeavenlyStem;
      siHuaStemSource = 'divination-day';
    }
  }

  const transformedStars: readonly string[] = siHuaStem ? STEM_MUTAGENS[siHuaStem] : [];
  const elementCounts = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
  const groupCounts = { major: 0, auspicious: 0, malefic: 0 };
  const drawn = slots(threeMode).map(({ name, role }, index): DrawnZiweiCard => {
    const card = cards[index];
    const mutagen = MUTAGEN_LABELS[transformedStars.indexOf(card.nameZh)];
    elementCounts[card.element]++;
    groupCounts[card.group]++;
    return {
      positionIndex: index + 1,
      positionName: name,
      positionRole: role,
      card: { ...card, keywords: [...card.keywords] },
      siHua: mutagen ? `化${mutagen}` : null,
    };
  });

  return {
    spread, spreadNameZh: nameZh, ...(threeMode ? { threeMode } : {}), deckScope,
    enableSihua, siHuaStem, siHuaStemSource, timestamp, drawMethod: drawMethods[snapshot.selectionMode],
    snapshot, drawn, elementCounts, groupCounts,
    combinations: findZiweiCardCombinations(drawn),
    elementFlow: analyzeElementFlow(drawn, spread),
  };
}

const savedSnapshotSchema = ziweiCardsInput.pick({ ziweiCards: true, divinationTime: true });

// 比较规范 JSON 的实际结构，允许序列化改变键顺序。
function sameSnapshot(actual: unknown, expected: unknown): boolean {
  if (actual === expected) return true;
  if (!actual || !expected || typeof actual !== 'object' || typeof expected !== 'object') return false;
  if (Array.isArray(actual) !== Array.isArray(expected)) return false;
  if (Array.isArray(actual) && Array.isArray(expected) && actual.length !== expected.length) return false;
  const object = actual as Record<string, unknown>;
  const reference = expected as Record<string, unknown>;
  const keys = Object.keys(reference);
  return Object.keys(object).length === keys.length
    && keys.every((key) => Object.hasOwn(object, key) && sameSnapshot(object[key], reference[key]));
}

function verifySavedData(value: unknown, savedCurrentTime?: string): ZiweiCardsData {
  const fail = '防篡改校验失败：紫微牌快照与重算盘面不一致。';
  if (!value || typeof value !== 'object') throw new Error(fail);
  const { timeBasis, ...data } = value as Partial<ZiweiCardsData> & { timeBasis?: unknown };
  const snapshot = data.snapshot;
  if (!snapshot || !Array.isArray(snapshot.cardIds)
    || typeof snapshot.selectionMode !== 'string' || !Object.hasOwn(drawMethods, snapshot.selectionMode)) {
    throw new Error(fail);
  }

  const parsed = savedSnapshotSchema.safeParse({
    divinationTime: snapshot.divinationTime,
    ziweiCards: {
      spread: data.spread,
      threeMode: data.threeMode,
      deckScope: snapshot.deckScope,
      enableSihua: data.enableSihua,
      siHuaStem: snapshot.manualSiHuaStem,
      manualCardIds: snapshot.cardIds,
    },
  });
  if (!parsed.success || !parsed.data.divinationTime || !parsed.data.ziweiCards) throw new Error(fail);

  const settings = parsed.data.ziweiCards;
  const normalizedSnapshot: ZiweiCardsSnapshot = {
    divinationTime: parsed.data.divinationTime,
    cardIds: settings.manualCardIds!,
    deckScope: settings.deckScope ?? 'full',
    selectionMode: snapshot.selectionMode,
    ...(settings.siHuaStem ? { manualSiHuaStem: settings.siHuaStem } : {}),
  };
  let expected: ZiweiCardsData;
  try {
    const cards = resolveDraw(settings.spread ?? 'three', normalizedSnapshot.deckScope, normalizedSnapshot.cardIds);
    expected = buildData(settings, normalizedSnapshot, cards);
  } catch {
    throw new Error(fail);
  }
  verifySnapshotTime(expected.timestamp, timeBasis, savedCurrentTime, '防篡改校验失败：紫微牌占时与原计算时间资料不一致。');
  const matchesZiweiSnapshot = (candidate: ZiweiCardsData) => {
    const { elementFlow, ...legacy } = candidate;
    return sameSnapshot(data, candidate)
      || sameSnapshot(data, legacy)
      || (candidate.spread === 'decision' && sameSnapshot(data, { ...legacy, elementFlow: analyzeElementFlow(candidate.drawn) }));
  };
  if (matchesZiweiSnapshot(expected)) return expected;
  if (expected.siHuaStemSource === 'divination-day') {
    try {
      const cards = resolveDraw(settings.spread ?? 'three', normalizedSnapshot.deckScope, normalizedSnapshot.cardIds);
      const legacyExpected = buildData(settings, normalizedSnapshot, cards, { legacyJulianDayStem: true });
      if (matchesZiweiSnapshot(legacyExpected)) return legacyExpected;
    } catch {
      // 历史儒略日干若越界或无效则按防篡改校验失败报错。
    }
  }
  throw new Error(fail);
}

function renderPrompt(data: ZiweiCardsData, question: string, options: Input['prompt'], now: string) {
  const four = data.siHuaStem
    ? `${data.siHuaStem}（${data.siHuaStemSource === 'manual' ? '手动指定' : '北京时间占日干'}）`
    : '关闭';
  const drawing = data.drawn.map(({ positionName, positionRole, card, siHua }) =>
    `- ${positionName}（${positionRole}）：${card.nameZh}${siHua ? ` · ${siHua}` : ''}（${card.groupZh}｜${card.sectZh}｜${card.element}）
  星情：${card.keywords.join('、')}。${card.uprightMeaning}
  警示：${card.cautionMeaning}`,
  ).join('\n');
  const elements = Object.entries(data.elementCounts).map(([key, count]) => `${key}${count}`).join(' · ');
  const groups = (Object.keys(ZIWEI_CARD_GROUP_LABELS) as ZiweiCardGroup[])
    .map((group) => `${ZIWEI_CARD_GROUP_LABELS[group]}${data.groupCounts[group]}`).join(' · ');
  const meanings = { auspicious: '助力', caution: '警示', balance: '制衡' } as const;
  const combinations = data.combinations.map(({ name, kind, cards, note }) =>
    `- ${name}（${meanings[kind]}｜${cards.map((id) => cardById.get(id)?.nameZh).join('、')}）：${note}`,
  ).join('\n');
  const digestLines = buildMethodSituationDigest('ziwei-cards', data, question);
  return {
    text: [
      `【紫微牌 · ${data.spreadNameZh}】
牌组：${ZIWEI_CARD_DECK_LABELS[data.deckScope]}
选牌：${data.drawMethod}
占时：${data.snapshot.divinationTime}
四化天干：${four}
五行：${elements}
星群：${groups}`,
      digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
      `【提示词参考时间】
${now}`,
      `【牌位与星情】
${drawing}`,
      `【牌阵五行生克流转】
${data.spread === 'decision' ? '抉择牌位' : '相邻牌位'}相生 ${data.elementFlow.counts.相生} 组、相克 ${data.elementFlow.counts.相克} 组、比和 ${data.elementFlow.counts.比和} 组。主克：${data.elementFlow.mainControls.join('、') || '无'}。
${data.elementFlow.links.map(({ from, to, elements, relation }) => `- ${from}（${elements[0]}）${relation === '比和' ? '↔' : '→'} ${to}（${elements[1]}）：${relation}`).join('\n') || '单牌无相邻牌位。'}`,
      `【经典组合与制衡】
共核对 ${ZIWEI_CARD_COMBINATION_COUNT} 类组合。
${combinations || '未命中所列组合。'}`,
      formatSchoolGuidance(options?.schools, ZIWEI_CARDS_SCHOOL_LABELS),
      '【任务】\n结合问题解释各牌位、实际四化与组合的相互影响，给出可核验的观察与行动。组合按所抽星牌取义，勿推定斗数命盘宫位、庙旺或三方四正。',
      `【问题】
${question}`,
    ].filter(Boolean).join('\n\n'),
  };
}

export async function ziweiCards(input: Input, now = new Date().toISOString(), randomSource?: () => number) {
  const parsed = ziweiCardsInput.safeParse(input);
  if (!parsed.success) throw new Error(`紫微牌输入无效：${parsed.error.issues[0].message}`);
  const settings = parsed.data.ziweiCards ?? {};
  const { timeBasis } = makeSnapshotTimeBasis(now, parsed.data.divinationTime, '紫微牌占时须为带 UTC 偏移的 ISO 时刻。');
  const deckScope = settings.deckScope ?? 'full';
  const cards = resolveDraw(settings.spread ?? 'three', deckScope, settings.manualCardIds, randomSource);
  const data = buildData(settings, {
    divinationTime: timeBasis.divinationTime,
    cardIds: cards.map(({ id }) => id),
    deckScope,
    selectionMode: settings.manualCardIds ? settings.selectionMode ?? 'manual' : 'random',
    ...(settings.siHuaStem ? { manualSiHuaStem: settings.siHuaStem } : {}),
  }, cards);
  return {
    data: { ...data, timeBasis },
    summary: {
      title: `紫微牌 · ${data.spreadNameZh}`,
      tags: [ZIWEI_CARD_DECK_LABELS[data.deckScope], `${data.drawn.length} 张`],
      lines: data.drawn.map(({ positionName, card, siHua }) =>
        `${positionName}：${card.nameZh}${siHua ? ` · ${siHua}` : ''}`,
      ),
    },
    prompt: renderPrompt(data, parsed.data.question, parsed.data.prompt, now),
  };
}

export async function promptForSavedZiweiCards(
  value: unknown, question: string, options: Input['prompt'], now = new Date().toISOString(), savedCurrentTime?: string,
) {
  const data = verifySavedData(value, savedCurrentTime);
  const parsedOptions = ziweiCardsInput.shape.prompt.parse(options);
  return renderPrompt(data, question, parsedOptions, now);
}
