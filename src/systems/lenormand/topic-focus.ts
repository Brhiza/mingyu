import type { QuestionTopic } from '../question-context';
import reference from '../lenormand-data.json';
import { LENORMAND_SPREAD_MAP } from '../lenormand-spreads-meta';
import { decisionAdvice, decisionArms, decisionCore } from '../shared/decision-spread';
import {
  cardValence,
  lenormandDecisionEdges,
  lenormandMirrorPairs,
  pairEchoLabel,
  summarizeLenormandSpreadInsights,
  type LenormandCard,
  type LenormandCombination,
  type LenormandSpread,
} from './relations';

type FocusTopic = Exclude<QuestionTopic, 'general'>;

interface LenormandTopicSpec {
  title: string;
  significatorIds: readonly number[];
  focusCue: string;
  disclaimer?: string;
}

const LENORMAND_TOPIC_SPECS: Readonly<Record<FocusTopic, LenormandTopicSpec>> = {
  ganqing: { title: '感情', significatorIds: [24, 25, 30], focusCue: '看真心动机(#24心)、承诺绑定(#25戒指)与成熟长久(#30百合)' },
  caifu: { title: '求财', significatorIds: [34, 15, 31], focusCue: '看现金流(#34鱼)、资产靠山(#15熊)与明朗增收(#31太阳)' },
  shiye: { title: '事业', significatorIds: [35, 14, 19], focusCue: '看岗位稳固(#35锚)、职场策略(#14狐狸)与制度/机构边界(#19塔)' },
  guaishen: { title: '健康', significatorIds: [5, 8], focusCue: '看生命根基活力(#5树)与阶段休止耗损(#8棺材)，注重作息节律调养', disclaimer: '牌意/象征倾向参考·非医疗诊断' },
  house: { title: '家宅', significatorIds: [4, 17], focusCue: '看住所根基安稳(#4房子)与搬迁翻新变动(#17鹳)' },
  travel: { title: '出行', significatorIds: [3, 1], focusCue: '看远行路线与距离(#3船)及动身节奏消息(#1骑士)' },
  litigation: { title: '官非', significatorIds: [11, 19, 27], focusCue: '看交锋拉锯(#11鞭子)、司法/规则边界(#19塔)与文书证据(#27信)' },
  lost: { title: '失物', significatorIds: [23, 33, 26], focusCue: '看损耗移位(#23老鼠)、寻回关键线索(#33钥匙)与隐蔽遮挡(#26书)' },
  academic: { title: '学业', significatorIds: [26, 27, 33], focusCue: '看知识研习(#26书)、考卷通知文书(#27信)与破题关键(#33钥匙)' },
  social: { title: '人际', significatorIds: [18, 20, 7], focusCue: '看可信挚友(#18狗)、公开社交圈(#20花园)与迂回防备(#7蛇)' },
  family: { title: '家庭', significatorIds: [4, 17, 13], focusCue: '看家庭根基(#4房子)、家务格局调整(#17鹳)与亲子/新生(#13孩子)' },
  decision: { title: '抉择', significatorIds: [22, 33], focusCue: '看分岔取舍(#22路)与破局关键钥匙(#33钥匙)' },
};

export function isLenormandTopic(value: unknown): value is QuestionTopic {
  return value === 'general' || typeof value === 'string' && Object.hasOwn(LENORMAND_TOPIC_SPECS, value);
}

export const lenormandTopicIds = (topic: QuestionTopic) =>
  topic === 'general' ? [] : LENORMAND_TOPIC_SPECS[topic].significatorIds;

const cardNameById = new Map(reference.cards.map((c) => [c.id, c.name]));
const cardTag = (c: LenormandCard) => `${c.position}·#${c.id}${c.name}(${cardValence(c.id)})`;

function findLeftRightNeighbors(
  spreadType: LenormandSpread,
  cards: readonly LenormandCard[],
  targetIdx: number,
): { left?: LenormandCard; right?: LenormandCard } {
  if (cards.length <= 1) return {};
  const target = cards[targetIdx]!;
  if (spreadType === 'nine' || spreadType === 'grandTableau') {
    const left = cards.find((c) => c.row === target.row && c.column === (target.column ?? 0) - 1);
    const right = cards.find((c) => c.row === target.row && c.column === (target.column ?? 0) + 1);
    return { left, right };
  }
  return {
    left: targetIdx > 0 ? cards[targetIdx - 1] : undefined,
    right: targetIdx < cards.length - 1 ? cards[targetIdx + 1] : undefined,
  };
}

function describeNeighbors(spread: LenormandSpread, cards: readonly LenormandCard[], idx: number) {
  if (spread === 'decision') {
    return lenormandDecisionEdges.flatMap(([from, to]) => {
      if (to === idx) return [`前接${cards[from]!.position}·${cards[from]!.name}`];
      if (from === idx) return [`后接${cards[to]!.position}·${cards[to]!.name}`];
      return [];
    }).join('、');
  }
  const { left, right } = findLeftRightNeighbors(spread, cards, idx);
  if (spread === 'element') {
    return [left ? `牌序前接${left.name}` : '', right ? `牌序后接${right.name}` : ''].filter(Boolean).join('·');
  }
  return [left ? `左邻${left.name}` : '', right ? `右邻${right.name}` : ''].filter(Boolean).join('·') || '无左右紧邻';
}

function summarizeMirrors(spreadType: LenormandSpread, cards: readonly LenormandCard[]): string {
  const echo = (a: LenormandCard, b: LenormandCard) =>
    `${a.name}↔${b.name}(${pairEchoLabel(cardValence(a.id), cardValence(b.id))})`;
  const mirrors = lenormandMirrorPairs(spreadType);
  if (mirrors.length && cards.length === LENORMAND_SPREAD_MAP[spreadType].cardCount) {
    return mirrors.map(({ label, left, right }) => `${label}：${echo(cards[left]!, cards[right]!)}`).join('；');
  }
  if (spreadType === 'nine' && cards.length === 9) {
    return `九宫轴心：中心${cards[4]!.name}(${cardValence(cards[4]!.id)})；对角镜像：${echo(cards[0]!, cards[8]!)}、${echo(cards[2]!, cards[6]!)}`;
  }
  if (spreadType === 'decision' && cards.length === 6) {
    const arms = decisionArms.map(({ letter, pair: [first, second] }) => `${letter}线[${cards[first]!.name}→${cards[second]!.name}]`);
    const advice = cards[decisionAdvice]!;
    return `双线对照：${arms.join(' vs ')}；关键建议${advice.name}(${cardValence(advice.id)})`;
  }
  if (spreadType === 'grandTableau' && cards.length === 36) {
    return `大桌对照：首尾呼应${echo(cards[0]!, cards[35]!)}；归宫牌 ${cards.filter((c) => c.name === c.house).length} 张`;
  }
  if (spreadType === 'element' && cards.length === 4) {
    return `四象首尾：${echo(cards[0]!, cards[3]!)}`;
  }
  return '单牌聚焦无镜像对读';
}

function summarizeCenterFallback(spreadType: LenormandSpread, cards: readonly LenormandCard[]): string {
  if (spreadType === 'single') return `核心单牌：${cardTag(cards[0]!)}`;
  if (spreadType === 'three') return `中位现状：${cardTag(cards[1]!)}；走向：${cardTag(cards[2]!)}`;
  if (spreadType === 'five' || spreadType === 'relationship') return `中心枢纽：${cardTag(cards[2]!)}；最终走向：${cardTag(cards[4]!)}`;
  if (spreadType === 'nine') return `九宫中心：${cardTag(cards[4]!)}`;
  if (spreadType === 'decision') return `当前处境：${cardTag(cards[decisionCore]!)}；建议位：${cardTag(cards[decisionAdvice]!)}`;
  if (spreadType === 'element') return `核心落点：${cards.map(cardTag).slice(0, 2).join('、')}`;
  return `中心聚焦：${cardTag(cards[Math.floor(cards.length / 2)]!)}`;
}

export function buildLenormandTopicFocus(
  spreadType: LenormandSpread,
  cards: readonly LenormandCard[],
  combinations: readonly LenormandCombination[],
  topic: QuestionTopic,
): string {
  if (!cards.length) return '';
  const spec = topic === 'general' ? undefined : LENORMAND_TOPIC_SPECS[topic];
  if (!spec) return '';

  const expectedNames = spec.significatorIds.map((id) => `#${id}${cardNameById.get(id) ?? ''}`).join('/');
  const matched = spec.significatorIds.flatMap((id) => {
    const idx = cards.findIndex((c) => c.id === id);
    return idx >= 0 ? [{ card: cards[idx]!, idx }] : [];
  });
  const fixedCombos = combinations.filter((c) => c.source === '固定组合');
  const insights = summarizeLenormandSpreadInsights(spreadType, cards, combinations);

  let sigLine: string;
  if (matched.length) {
    const details = matched.slice(0, 3).map(({ card, idx }) => {
      const nb = describeNeighbors(spreadType, cards, idx);
      const houseNote = card.house ? `·落${card.house}宫` : '';
      return `${card.position}·#${card.id}${card.name}(${cardValence(card.id)}${houseNote}｜${nb})`;
    });
    const hitCombos = fixedCombos.filter((c) =>
      matched.some(({ card }) => c.card1 === card.name || c.card2 === card.name),
    );
    const comboText = hitCombos.length
      ? `；触发固定组合：${hitCombos.slice(0, 3).map((c) => `${c.card1}+${c.card2}(${c.conditioned ?? c.meaning})`).join('、')}`
      : '；征象牌未成传统固定组合';
    sigLine = `${spec.disclaimer ? `${spec.disclaimer}；` : ''}征象牌定位（${expectedNames}）：${details.join('；')}${comboText}`;
  } else {
    const fallbackFixed = fixedCombos.length
      ? `；全阵固定组合：${fixedCombos.slice(0, 2).map((c) => `${c.card1}+${c.card2}(${c.conditioned ?? c.meaning})`).join('、')}`
      : '';
    sigLine = `${spec.disclaimer ? `${spec.disclaimer}；` : ''}本阵未抽中对应核心征象牌（${expectedNames}），改以${summarizeCenterFallback(spreadType, cards)}定调${fallbackFixed}`;
  }

  const trendLine = `${summarizeMirrors(spreadType, cards)}；${insights.netLine.replace(/。$/u, '')}；专轴抓手：${spec.focusCue}`;
  return [`【雷诺曼占事专轴·${spec.title}】`, `${sigLine}。`, `${trendLine}。`].join('\n');
}
