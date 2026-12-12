import { makeSnapshotTimeBasis, parseSnapshotTime, verifySnapshotTime } from '../prompt/reprompt/snapshot-verifier';
import type { z } from 'zod';
import { formatBeijingDateTime, parseIsoTimestamp } from './shared/fixed-offset-time';
import { stripNegatedClauses, stripQuestionBackground } from './question-context';
import { formatSchoolGuidance } from '../prompt/prompt-selection';
import { ziweiCardsInput } from '../schemas/divination';
import { getProlepticGregorianDaySixtyCycle } from './calendar';
import { KE_MAP as controls, SHENG_MAP as generates } from './ganzhi-foundation';
import { randomContext } from './random';
import { drawWithoutReplacement } from './random-divination';
import { DomainError, inputError } from '../core/domain-error-base';
import { sameJsonValue } from '../core/json-value';
import { buildMethodSituationDigest } from './situation-digest';
import {
  buildZiweiCardsDirectionNote,
  buildZiweiCardsTopicFocus,
  buildZiweiCardsYearEndNote,
} from './ziwei-cards/topic-focus';
import { findZiweiCardCombinations } from './ziwei-card-combinations';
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

// 核心连两案入口，各案机会与代价相连，同类位置跨案平行比较。
const decisionEdges = [[0, 1], [0, 3], [1, 2], [3, 4], [1, 3], [2, 4]] as const;
// 五张局以阵眼(0)辐射根基(1)/助力(2)/阻力(3)/趋势(4)，并考察助力与阻力互制后共同汇聚趋势。
const fiveEdges = [[0, 1], [0, 2], [0, 3], [0, 4], [2, 3], [2, 4], [3, 4]] as const;

const WUXING_CARD_DIRS: Readonly<Record<string, string>> = {
  木: '正东/东南',火: '正南',土: '中宫/西南·东北',金: '正西/西北',水: '正北',
};
const KUI_YUE_DIRS: Readonly<Record<string, { kui: string; yue: string }>> = {
  甲: { kui: '东北(丑)', yue: '西南(未)' },
  戊: { kui: '东北(丑)', yue: '西南(未)' },
  庚: { kui: '东北(丑)', yue: '西南(未)' },
  乙: { kui: '正北(子)', yue: '西南(申)' },
  己: { kui: '正北(子)', yue: '西南(申)' },
  丙: { kui: '西北(亥)', yue: '正西(酉)' },
  丁: { kui: '西北(亥)', yue: '正西(酉)' },
  壬: { kui: '正东(卯)', yue: '东南(巳)' },
  癸: { kui: '正东(卯)', yue: '东南(巳)' },
  辛: { kui: '正南(午)', yue: '东北(寅)' },
};

function analyzeElementFlow(drawn: DrawnZiweiCard[], spread?: ZiweiCardSpread) {
  const edges = spread === 'decision'
    ? decisionEdges
    : spread === 'five'
      ? fiveEdges
      : drawn.slice(1).map((_, index) => [index, index + 1] as const);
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
    if (ids.length !== count) throw inputError(`${nameZh}需要按牌位提供 ${count} 张紫微牌。`, 'ziweiCards.manualCardIds');
    if (new Set(ids).size !== ids.length) throw inputError('同一牌阵的紫微牌 ID 不可重复。', 'ziweiCards.manualCardIds');
    return ids.map((id) => {
      const card = cardById.get(id);
      if (!card) throw inputError(`无效的紫微牌 ID：${id}。`, 'ziweiCards.manualCardIds');
      if (scope === 'major' && card.group !== 'major') throw inputError(`主星牌组不可录入「${card.nameZh}」。`, 'ziweiCards.manualCardIds');
      return card;
    });
  }

  const bag = ZIWEI_CARDS.filter((card) => scope === 'full' || card.group === 'major');
  return drawWithoutReplacement(bag, count, randomContext(source).integer);
}

function buildData(
  settings: CardOptions,
  snapshot: ZiweiCardsSnapshot,
  cards: ZiweiCardDefinition[],
): ZiweiCardsData {
  const spread = settings.spread ?? 'three';
  const { nameZh, slots } = ZIWEI_CARD_SPREADS[spread];
  const threeMode = spread === 'three' ? settings.threeMode ?? 'time' : undefined;
  const { deckScope } = snapshot;
  const enableSihua = settings.enableSihua ?? true;
  const timestamp = parseSnapshotTime(snapshot.divinationTime, '紫微牌占时须为带 UTC 偏移的 ISO 时刻。');
  if (!Number.isFinite(timestamp)) throw inputError('紫微牌占时无效。', 'divinationTime');

  let siHuaStem: HeavenlyStem | null = null;
  let siHuaStemSource: ZiweiCardsData['siHuaStemSource'] = null;
  if (enableSihua) {
    if (snapshot.manualSiHuaStem) {
      siHuaStem = snapshot.manualSiHuaStem;
      siHuaStemSource = 'manual';
    } else {
      const beijing = new Date(timestamp + 8 * 3_600_000);
      const day = getProlepticGregorianDaySixtyCycle({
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

  const elementFlow = analyzeElementFlow(drawn, spread);
  const noMajorNote = groupCounts.major === 0 ? ['全辅煞无主星：须借外缘或内耗主导，忌独断硬推。'] : [];
  return {
    spread, spreadNameZh: nameZh, ...(threeMode ? { threeMode } : {}), deckScope,
    enableSihua, siHuaStem, siHuaStemSource, timestamp, drawMethod: drawMethods[snapshot.selectionMode],
    snapshot, drawn, elementCounts, groupCounts,
    combinations: findZiweiCardCombinations(drawn),
    elementFlow: {
      ...elementFlow,
      mainControls: [...noMajorNote, ...elementFlow.mainControls],
    },
  };
}

const savedSnapshotSchema = ziweiCardsInput.pick({ ziweiCards: true, divinationTime: true });

function verifySavedData(value: unknown, savedCurrentTime?: string): ZiweiCardsData {
  const fail = '防篡改校验失败：紫微牌快照与重算盘面不一致。';
  const reject = () => new DomainError('REPROMPT_SNAPSHOT_TAMPERED', fail, { path: 'result.data' });
  if (!value || typeof value !== 'object') throw reject();
  const { timeBasis, ...data } = value as Partial<ZiweiCardsData> & { timeBasis?: unknown };
  const snapshot = data.snapshot;
  if (!snapshot || !Array.isArray(snapshot.cardIds)
    || typeof snapshot.selectionMode !== 'string' || !Object.hasOwn(drawMethods, snapshot.selectionMode)) {
    throw reject();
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
  if (!parsed.success || !parsed.data.divinationTime || !parsed.data.ziweiCards) throw reject();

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
    throw reject();
  }
  verifySnapshotTime(expected.timestamp, timeBasis, savedCurrentTime, '防篡改校验失败：紫微牌占时与原计算时间资料不一致。');
  if (sameJsonValue(data, expected)) return expected;
  throw reject();
}

export function summarizeZiweiCardsBalance(data: ZiweiCardsData): string {
  const sihuaHits = data.drawn.filter((item) => item.siHua).map((item) => `${item.positionName}·${item.card.nameZh}[${item.siHua}]`);
  const supportCount = data.groupCounts.auspicious ?? 0;
  const cautionCount = data.groupCounts.malefic ?? 0;
  const starTilt = supportCount > cautionCount ? '吉辅占优' : cautionCount > supportCount ? '煞曜偏显' : '吉煞均衡';
  const flowTilt = data.elementFlow.counts.相生 > data.elementFlow.counts.相克 ? '流转偏顺'
    : data.elementFlow.counts.相克 > data.elementFlow.counts.相生 ? '克制偏重' : '生克相衡';
  return `牌阵总断：${starTilt}（主${data.groupCounts.major}/吉${supportCount}/煞${cautionCount}）；${flowTilt}${sihuaHits.length ? `；四化引动：${sihuaHits.join('、')}` : ''}。`;
}

function renderPrompt(data: ZiweiCardsData, question: string, options: Input['prompt'], now: string) {
  const four = (() => {
    if (!data.siHuaStem) return '关闭';
    const stars = STEM_MUTAGENS[data.siHuaStem] ?? [];
    const starList = stars.map((star, idx) => `${star}化${MUTAGEN_LABELS[idx]}`).join('·');
    const hitCards = data.drawn.filter((item) => item.siHua).map((item) => `${item.positionName}·${item.card.nameZh}[${item.siHua}]`);
    const hitSummary = hitCards.length ? `本局落入：${hitCards.join('、')}` : `本局${data.drawn.length}牌均未落入`;
    return `${data.siHuaStem}（${data.siHuaStemSource === 'manual' ? '手定' : '占日干'}）｜${data.siHuaStem}干四化：${starList}（${hitSummary}）`;
  })();
  const FRICTION_SLOT_PATTERN = /阻力|张力|代价|障碍|消耗/u;
  const drawing = data.drawn.map(({ positionName, positionRole, card, siHua }) => {
    const isFrictionSlot = FRICTION_SLOT_PATTERN.test(positionName);
    const bodyLines = isFrictionSlot
      ? [
          `  阻力位暗面/掣肘：${card.cautionMeaning}${card.group === 'auspicious' ? `（吉星「${card.nameZh}」落阻力位，原象「${card.keywords.join('、')}」易转为隐性人情成本、权责牵扯或过度依赖外援反成掣肘）` : `（关键词：${card.keywords.join('、')}）`}`,
        ]
      : [
          `  星情：${card.keywords.join('、')}。${card.uprightMeaning}`,
          `  警示：${card.cautionMeaning}`,
        ];
    return `- ${positionName}（${positionRole}）：${card.nameZh}${siHua ? ` · ${siHua}` : ''}（${card.groupZh}｜${card.sectZh}｜${card.element}）\n${bodyLines.join('\n')}`;
  }).join('\n');
  const elements = Object.entries(data.elementCounts).filter(([, count]) => count > 0).map(([key, count]) => `${key}${count}`).join(' · ');
  const groups = (Object.keys(ZIWEI_CARD_GROUP_LABELS) as ZiweiCardGroup[])
    .filter((group) => data.groupCounts[group] > 0)
    .map((group) => `${ZIWEI_CARD_GROUP_LABELS[group]}${data.groupCounts[group]}`).join(' · ');
  const meanings = { auspicious: '助力', caution: '警示', balance: '制衡' } as const;
  const combinations = data.combinations.map(({ name, kind, cards, note }) =>
    `- ${name}（${meanings[kind]}｜${cards.map((id) => cardById.get(id)?.nameZh).join('、')}）：${note}`,
  ).join('\n');
  const digestLines = buildMethodSituationDigest('ziwei-cards', data, question);
  const verdictLine = summarizeZiweiCardsBalance(data);
  const directionNote = buildZiweiCardsDirectionNote(data, question);
  const yearEndNote = buildZiweiCardsYearEndNote(data.snapshot.divinationTime, question);
  const headMeta = [
    data.deckScope === 'major' ? `牌组：${ZIWEI_CARD_DECK_LABELS[data.deckScope]}` : '',
    `占时：${data.snapshot.divinationTime.endsWith('Z') ? `${formatBeijingDateTime(new Date(parseIsoTimestamp(data.snapshot.divinationTime)))}（北京时间）` : data.snapshot.divinationTime}`,
    yearEndNote,
    `四化天干：${four}`,
    elements ? `五行：${elements}` : '',
    groups ? `星群：${groups}` : '',
    directionNote,
  ].filter(Boolean).join('\n');
  return {
    text: [
      digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
      `【紫微牌 · ${data.spreadNameZh}】\n${headMeta}`,
      `【牌位与星情】
${drawing}`,
      data.drawn.length > 1
        ? `【牌阵五行生克流转】
${verdictLine}
${data.spread === 'decision' ? '抉择牌位' : data.spread === 'five' ? '阵眼辐射与合力牌位' : '相邻牌位'}相生 ${data.elementFlow.counts.相生} 组、相克 ${data.elementFlow.counts.相克} 组、比和 ${data.elementFlow.counts.比和} 组。主克：${data.elementFlow.mainControls.join('、') || '无'}。
${data.elementFlow.links.map(({ from, to, elements, relation }) => `- ${from}（${elements[0]}）${relation === '比和' ? '↔' : '→'} ${to}（${elements[1]}）：${relation}`).join('\n')}`
        : '',
      combinations ? `【经典组合与制衡】\n${combinations}` : '',
      buildZiweiCardsTopicFocus(data, question),
      formatSchoolGuidance(options?.schools, ZIWEI_CARDS_SCHOOL_LABELS),
      `【问题】
${question}`,
    ].filter(Boolean).join('\n\n'),
  };
}

export async function ziweiCards(input: Input, now = new Date().toISOString(), randomSource?: () => number) {
  const parsed = ziweiCardsInput.safeParse(input);
  if (!parsed.success) throw inputError(`紫微牌输入无效：${parsed.error.issues[0].message}`, 'ziweiCards');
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
