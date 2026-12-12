import { parseQuestionContext, type QuestionTopic } from '../question-context';
import type { TarotSpreadId } from '../tarot-spreads-meta';
import {
  dignityElement,
  ELEMENT_LABELS,
  elementName,
  isCourtCard,
  type TarotCard,
} from './dignities';
import type { TarotEvidenceAnalysis } from './prompt';

type FocusTopic = Exclude<QuestionTopic, 'general'>;
type WesternElement = '火' | '水' | '风' | '土';

interface TarotTopicSpec {
  title: string;
  primarySuit: string;
  primaryEl: WesternElement;
  secondarySuit?: string;
  secondaryEl?: WesternElement;
  keyMajors: readonly string[];
  slotHintRe: RegExp;
  focusCue: string;
  actionCue: string;
  disclaimer?: string;
}

const TAROT_TOPIC_SPECS: Readonly<Record<FocusTopic, TarotTopicSpec>> = {
  shiye: {
    title: '事业', primarySuit: '权杖', primaryEl: '火', secondarySuit: '钱币', secondaryEl: '土',
    keyMajors: ['皇帝', '战车', '魔术师', '世界', '太阳'], slotHintRe: /事业|当前|优势|挑战|机会|行动|结果|目标/u,
    focusCue: '聚焦推进动能、权责定位与成果落地', actionCue: '以权杖火性定突破方向，借钱币土性落实节点与产出',
  },
  caifu: {
    title: '求财', primarySuit: '钱币', primaryEl: '土', secondarySuit: '权杖', secondaryEl: '火',
    keyMajors: ['女皇', '命运之轮', '恶魔', '太阳', '世界'], slotHintRe: /财运|现实|基础|结果|机会|挑战|建议/u,
    focusCue: '聚焦现金流承接、资产守成与投入回报边界', actionCue: '看钱币土象稳固度及邻位对财源是滋养还是消耗，忌盲目扩张',
  },
  ganqing: {
    title: '感情', primarySuit: '圣杯', primaryEl: '水', secondarySuit: '权杖', secondaryEl: '火',
    keyMajors: ['恋人', '女皇', '星星', '月亮', '节制'], slotHintRe: /内心|对方|爱情|关系|发展|走向|建议/u,
    focusCue: '聚焦情感流动性、双方心理投射与关系调和度', actionCue: '辨圣杯水象是顺畅共鸣还是逆位情绪淤塞，先疏通真实需求',
  },
  guaishen: {
    title: '健康', primarySuit: '钱币', primaryEl: '土', secondarySuit: '圣杯', secondaryEl: '水',
    keyMajors: ['节制', '力量', '星星', '隐士', '太阳'], slotHintRe: /健康|身体|心灵|精神|海底|心轮|当前|建议/u,
    focusCue: '聚焦体能承载、作息节律与情绪消耗平衡', actionCue: '以节律调养与温和蓄能为主，出现过载信号宜及时减负休整',
    disclaimer: '牌意/象征倾向参考·非医疗诊断',
  },
  lost: {
    title: '失物', primarySuit: '钱币', primaryEl: '土', secondarySuit: '宝剑', secondaryEl: '风',
    keyMajors: ['隐士', '女祭司', '月亮', '魔术师', '星星'], slotHintRe: /当前|现在|近|隐藏|基础|结果|建议/u,
    focusCue: '按牌面元素动静推演可能遗落场景（土偏低处收纳、风偏书面高处、水偏潮湿角、火偏光亮外带）',
    actionCue: '优先顺末位与强尊贵牌对应的场所特征回溯近期动线排查',
  },
  litigation: {
    title: '官非', primarySuit: '宝剑', primaryEl: '风', secondarySuit: '权杖', secondaryEl: '火',
    keyMajors: ['正义', '皇帝', '审判', '教皇', '塔'], slotHintRe: /挑战|阻碍|外界|当前|结果|建议/u,
    focusCue: '聚焦法理条文、举证清晰度与规则博弈', actionCue: '以宝剑风象厘清合同细节与证据链，遇逆位宝剑须防言辞纰漏或流程反复',
  },
  academic: {
    title: '学业', primarySuit: '宝剑', primaryEl: '风', secondarySuit: '权杖', secondaryEl: '火',
    keyMajors: ['教皇', '隐士', '魔术师', '女祭司', '星星'], slotHintRe: /思维|思想|目标|当前|挑战|结果|建议/u,
    focusCue: '聚焦思维条理、专注钻研与考评临场发挥', actionCue: '重宝剑风象梳理框架与查漏，辅以权杖火象保持复习推进节奏',
  },
  house: {
    title: '家宅', primarySuit: '钱币', primaryEl: '土', secondarySuit: '圣杯', secondaryEl: '水',
    keyMajors: ['女皇', '皇帝', '教皇', '世界', '塔'], slotHintRe: /现实|基础|当前|未来|结果|建议/u,
    focusCue: '聚焦居住安稳度、资金置业承压与空间氛围', actionCue: '以钱币土象核查房屋根基与预算边界，遇塔/逆位四号牌须防变动磨合',
  },
  travel: {
    title: '出行', primarySuit: '权杖', primaryEl: '火', secondarySuit: '宝剑', secondaryEl: '风',
    keyMajors: ['战车', '愚者', '命运之轮', '世界', '节制'], slotHintRe: /当前|现在|未来|发展|结果|建议/u,
    focusCue: '聚焦行程推进速度、路线变量与途中协调', actionCue: '顺战车与权杖火象节奏安排动身，遇风火逆位或互克宜留足转乘缓冲',
  },
  family: {
    title: '家庭', primarySuit: '圣杯', primaryEl: '水', secondarySuit: '钱币', secondaryEl: '土',
    keyMajors: ['女皇', '皇帝', '教皇', '太阳', '世界'], slotHintRe: /现实|基础|当前|发展|结果|建议/u,
    focusCue: '聚焦亲缘体谅、代际照护与家务资源分工', actionCue: '兼顾圣杯情感连结与钱币现实边界，避免长幼或成员间单方过度承压',
  },
  social: {
    title: '人际', primarySuit: '圣杯', primaryEl: '水', secondarySuit: '宝剑', secondaryEl: '风',
    keyMajors: ['恋人', '力量', '星星', '节制', '太阳'], slotHintRe: /对方|外界|环境|当前|发展|建议/u,
    focusCue: '聚焦社交圈层互动、信任边界与合作互惠', actionCue: '以圣杯观人际善意，以宝剑定沟通界限，甄别真正助力与隐性内耗',
  },
  decision: {
    title: '抉择', primarySuit: '宝剑', primaryEl: '风', secondarySuit: '权杖', secondaryEl: '火',
    keyMajors: ['恋人', '正义', '命运之轮', '隐士', '审判'], slotHintRe: /选择|当前|建议|结果|未来/u,
    focusCue: '聚焦双案利弊辨析、代价权衡与拍板定力', actionCue: '对照各自路径的逆位阻力与元素强弱，优先选择底气更稳且可落地的方案',
  },
};

const fmtCard = (c: TarotCard) => `${c.position}·${c.name}(${c.reversed ? '逆' : '正'})`;

function summarizeElementSupply(cards: readonly TarotCard[], spec: TarotTopicSpec): string {
  const minorPrimary = cards.filter((c) => c.id > 22 && elementName(c) === spec.primaryEl);
  const minorSecondary = spec.secondaryEl ? cards.filter((c) => c.id > 22 && elementName(c) === spec.secondaryEl) : [];
  const majorCards = cards.filter((c) => c.id <= 22);
  const majorPrimary = majorCards.filter((c) => ELEMENT_LABELS[dignityElement(c)] === spec.primaryEl);
  const hitMajors = majorCards.filter((c) => spec.keyMajors.includes(c.name));

  const stateTag = minorPrimary.length >= 2 ? '充沛' : minorPrimary.length === 1 ? '适中' : '缺位';
  const backfill = minorPrimary.length === 0
    ? (majorPrimary.length
        ? `，已由大阿卡纳占星${spec.primaryEl}元素补位（${majorPrimary.map((c) => c.name).join('、')}）`
        : `，且大阿卡纳亦未见${spec.primaryEl}元素补位`)
    : (majorPrimary.length ? `（大阿卡纳${majorPrimary.map((c) => c.name).join('、')}同补${spec.primaryEl}）` : '');
  const secondaryText = spec.secondarySuit ? `；兼参${spec.secondarySuit}/${spec.secondaryEl}小牌 ${minorSecondary.length} 张` : '';
  const majorHitText = hitMajors.length
    ? `主题关键大阿卡纳命中 ${hitMajors.map((c) => `${c.position}·${c.name}(${c.reversed ? '逆' : '正'})`).join('、')}`
    : `主题关键大阿卡纳（${spec.keyMajors.slice(0, 3).join('/')}）本阵未见`;

  return `${spec.disclaimer ? `${spec.disclaimer}；` : ''}主花色${spec.primarySuit}（${spec.primaryEl}元素）小牌 ${minorPrimary.length} 张·${stateTag}${backfill}${secondaryText}；${majorHitText}`;
}

function pickCoreSlots(cards: readonly TarotCard[], spec: TarotTopicSpec): TarotCard[] {
  const picked: TarotCard[] = [];
  const push = (card?: TarotCard) => {
    if (card && !picked.some((p) => p.id === card.id)) picked.push(card);
  };
  push(cards[0]);
  for (const card of cards) {
    if (spec.slotHintRe.test(card.position) && picked.length < 4) push(card);
  }
  push(cards[cards.length - 1]);
  return picked.slice(0, 4);
}

function summarizeCoreAndDignities(
  cards: readonly TarotCard[],
  evidence: TarotEvidenceAnalysis,
  spreadType: TarotSpreadId,
  spec: TarotTopicSpec,
): string {
  const revCount = cards.filter((c) => c.reversed).length;
  const tension = revCount === 0
    ? '全正位外显直推'
    : revCount === cards.length
      ? `全逆位（${revCount}/${cards.length} 张）内滞考验集中`
      : `正 ${cards.length - revCount} / 逆 ${revCount}（${cards.filter((c) => c.reversed).map((c) => c.name).join('、')}呈逆位调整）`;

  const notables = evidence.elementalDignities.filter(
    (d) => d.neighbors.length > 0 && d.tier !== 'neutral',
  );
  const dignityNote = cards.length === 1
    ? '单牌无邻位元素尊贵夹克'
    : notables.length
      ? notables.slice(0, 3).map((d) => {
          const rev = cards[d.index]?.reversed ? '(逆)' : '';
          return `${d.position}·${d.name}${rev}[${d.element}·${d.label}]`;
        }).join('、')
      : '各牌位元素尊贵中性均衡';

  if (spreadType === 'decision' && cards.length === 6) {
    return `双线对照：现状${fmtCard(cards[0]!)}；A线[${fmtCard(cards[1]!)}→终局${fmtCard(cards[2]!)}] vs B线[${fmtCard(cards[3]!)}→终局${fmtCard(cards[4]!)}]；独立建议${fmtCard(cards[5]!)}；正逆张力：${tension}；尊贵强弱：${dignityNote}`;
  }
  if (cards.length === 1) {
    return `核心牌位：${fmtCard(cards[0]!)}（${spec.focusCue}）；正逆张力：${tension}；${dignityNote}`;
  }
  const coreList = pickCoreSlots(cards, spec).map(fmtCard).join('、');
  return `核心牌位：${coreList}（${spec.focusCue}）；正逆张力：${tension}；尊贵强弱：${dignityNote}`;
}

function summarizeCourtAndClusters(
  cards: readonly TarotCard[],
  evidence: TarotEvidenceAnalysis,
  spec: TarotTopicSpec,
): string {
  const courts = cards.filter(isCourtCard);
  const courtNote = courts.length
    ? `宫廷人物牵涉 ${courts.length} 张（${courts.map((c) => `${c.position}·${c.name}${c.reversed ? '(逆)' : '(正)'}`).join('、')}，提示角色姿态或关键人互动）`
    : '无宫廷牌人物牵涉（事态主看处境能量与自我推进）';
  const clusters = evidence.numerologyClusters;
  const clusterNote = clusters.length
    ? `群聚共振：${clusters.map((cl) => `${cl.kind}${cl.count}张${cl.rankLabel}·${cl.themeZh}`).join('；')}`
    : '无同数/同阶群聚';
  return `${courtNote}；${clusterNote}；操作抓手：${spec.actionCue}`;
}

export function buildTarotTopicFocus(
  cards: readonly TarotCard[],
  evidence: TarotEvidenceAnalysis,
  spreadType: TarotSpreadId,
  question: string,
): string {
  const trimmed = question.trim();
  if (!trimmed || !cards.length) return '';
  const ctx = parseQuestionContext(trimmed);
  if (ctx.inferredTopic === 'general') return '';
  const topic = ctx.inferredTopic as FocusTopic;
  const spec = TAROT_TOPIC_SPECS[topic];
  if (!spec) return '';

  return [
    `【塔罗占事专轴·${spec.title}】`,
    `要素丰缺与大牌补位：${summarizeElementSupply(cards, spec)}。`,
    `${summarizeCoreAndDignities(cards, evidence, spreadType, spec)}。`,
    `${summarizeCourtAndClusters(cards, evidence, spec)}。`,
  ].join('\n');
}
