import copy from '../data/tarot-interpretation.json';
import tables from '../data/tarot-evidence.json';
import reference from '../tarot-data.json';
import { formatSchoolGuidance, resolvePromptSelection } from '../../prompt/prompt-selection';
import { evaluateTarotSchoolAlgorithms } from '../school-algorithms/cards-tarot';
import { formatSchoolAlgorithmSection } from '../school-algorithms/format';
import { digestTarot } from '../situation-digest/cards-tarot';
import { TAROT_SPREAD_MAP, type TarotSpreadId } from '../tarot-spreads-meta';
import { formatTarotLinks, getSpreadProgressionEdges, TAROT_SPREAD_TOPOLOGY } from './topology';
import { decisionAdvice, decisionArms, decisionCore } from '../shared/decision-spread';
import type { tarotInput } from '../../schemas/index';
import type { z } from 'zod';
import {
  analyzeElementalDignities,
  analyzeNumerologyClusters,
  analyzeTarotProgressionHints,
  dignityElement,
  ELEMENT_LABELS,
  elementName,
  elementRelation,
  isCourtCard,
  type DignityReversalStrategy,
  type TarotCard,
} from './dignities';
import { buildTarotTopicFocus } from './topic-focus';
import { parseQuestionContext } from '../question-context';

type Input = z.infer<typeof tarotInput>;
const MINOR_ELEMENTS = tables.MINOR_ELEMENTS;
const PIP_NUMERALS: Record<string, number> = {
  王牌: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

/** 针对停滞、困局与高频关键大/小阿卡纳的精确逆位牌义表，避免机械“不宜直断顺遂”造成语义颠倒。 */
const REVERSED_CARD_CUES: Readonly<Record<string, string>> = {
  圣杯四: '打破倦怠与封闭观望、重新察觉被忽略的契机并尝试接触，但仍须防动力不足或浅尝辄止',
  宝剑二: '僵局松动、逃避难以为继，被迫直面信息落差并做出表态',
  宝剑四: '休整不足或被迫提前复工，亦指从长期停滞中恢复行动',
  钱币四: '过度抓紧松动、打破守成惯性，须防情绪化破财或边界失守',
  隐士: '过度孤立封闭或抗拒外界建议，亦提示该走出独处、主动求援核实',
  恶魔: '试图挣脱束缚与利益捆绑、看清隐性代价，但戒断过程易反复',
  正义: '权责失衡、条款偏颇或逃避客观核查，须防流程瑕疵与公平性争议',
  权杖三: '外部拓展延迟、远期规划受阻，宜回头核查眼前资源与合作兑现',
  权杖四: '原有稳固结构松动、阶段庆功延期或内部默契受扰，须先稳住基础规则',
  倒吊人: '等待停滞、主动让渡或视角受限下的内部拉锯，须核查停滞是蓄势转换还是被动消耗',
};

function parseTarotSuitPip(name: string): { suit: string; rank: number } | undefined {
  const match = /^(权杖|圣杯|宝剑|钱币|星币)(王牌|十|[二三四五六七八九])$/u.exec(name);
  if (!match) return undefined;
  const rank = PIP_NUMERALS[match[2]!];
  return rank ? { suit: match[1]!, rank } : undefined;
}

export function isHardshipTarotCard(card: Pick<TarotCard, 'name' | 'keywords'>): boolean {
  return /^(?:高?塔|恶魔|死神|倒吊人|月亮|钱币五|宝剑(?:二|三|四|五|七|八|九|十)|圣杯(?:四|五|七|八)|权杖(?:九|十))$/u.test(card.name)
    || /贫困|逆境|孤立|心碎|悲伤|痛苦|背叛|绝望|毁灭|崩塌|束缚|噩梦|耗竭|重负|僵局|冷漠/u.test(card.keywords.join('、'));
}

export function reversedTarotCue(card: Pick<TarotCard, 'id' | 'name' | 'keywords'>): string {
  const custom = REVERSED_CARD_CUES[card.name];
  if (custom) return custom;
  if (card.name.endsWith('王牌')) return '机会延迟、资源尚未落地、启动受阻需先补齐条件';
  if (isCourtCard(card)) return `角色能量受抑或沟通失衡（原「${card.keywords.join('、')}」转为内耗/过犹不及）`;
  if (isHardshipTarotCard(card)) return `原象「${card.keywords.join('、')}」困局呈松动/止损或转为隐忧，忌简单反转吉凶`;
  return `原象「${card.keywords.join('、')}」呈受阻、延迟或内化调整，不直断顺遂`;
}

export type TarotEvidenceAnalysis = {
  cards: Array<{ position: string; name: string; orientation: string; keywords: string[]; element: string; archetype: string }>;
  adjacent: Array<{ first: string; second: string; elements: string[]; relation: string }>;
  recurringThemes: Array<{ element: string; count: number }>;
  elementalDignities: ReturnType<typeof analyzeElementalDignities>;
  numerologyClusters: ReturnType<typeof analyzeNumerologyClusters>;
  reversalConstraints: string[];
  sources: string[];
  limitations: string[];
};

export function summarizeTarotRelations(
  cards: TarotCard[],
  { adjacent, elementalDignities, numerologyClusters }: TarotEvidenceAnalysis,
  spreadType?: TarotSpreadId,
) {
  const total = cards.length;
  const elementCounts: Record<string, number> = { 火: 0, 水: 0, 风: 0, 土: 0, 大阿卡纳: 0 };
  for (const card of cards) {
    const el = elementName(card);
    elementCounts[el] = (elementCounts[el] ?? 0) + 1;
  }

  const minorCounts = MINOR_ELEMENTS.map((el) => ({ el, count: elementCounts[el] }));
  const maxMinor = Math.max(...minorCounts.map((item) => item.count));
  const dominantElements = maxMinor > 0 ? minorCounts.filter((item) => item.count === maxMinor).map((item) => item.el) : [];
  const missingElements = minorCounts.filter((item) => item.count === 0).map((item) => item.el);
  const majorCards = cards.filter((c) => c.id <= 22);
  const majorCoveredMissing = missingElements.filter((el) =>
    majorCards.some((c) => ELEMENT_LABELS[dignityElement(c)] === el),
  );
  const unbackedMissing = missingElements.filter((el) => !majorCoveredMissing.includes(el));
  const missingSuitCues: Readonly<Record<string, string>> = {
    火: '缺火偏缺主动推进与热忱驱动',
    水: '缺水偏缺情感共鸣与直觉流动',
    风: '缺风偏缺理性界定与沟通辨析',
    土: '缺土偏缺现实落地与资源承接',
  };
  const unbackedMissingCue = unbackedMissing.length
    ? `（结构留白：${unbackedMissing.map((el) => missingSuitCues[el] ?? `缺${el}`).join('、')}）`
    : '';
  const domCountTag = `${dominantElements.length > 1 ? '各 ' : ''}${maxMinor} 张`;
  const majorElemText = majorCards.length
    ? `；大牌元素属性：${majorCards.map((c) => `${c.name}(${ELEMENT_LABELS[dignityElement(c)]})`).join('、')}`
    : '';
  const elementSummary =
    maxMinor === 0
      ? `全为大阿卡纳（${total} 张）${majorElemText}；四元素缺：${unbackedMissing.length ? unbackedMissing.join('、') : '无'}${unbackedMissingCue}`
      : `小牌四元素：火 ${elementCounts['火']}、水 ${elementCounts['水']}、风 ${elementCounts['风']}、土 ${elementCounts['土']}；主导：${dominantElements.join('/')}（${domCountTag}）；小牌缺：${missingElements.length ? missingElements.join('、') : '无'}${majorCoveredMissing.length ? `（其中${majorCoveredMissing.join('、')}已由大阿卡纳占星元素补足）` : ''}${unbackedMissingCue}${majorElemText}`;

  const courtCards = cards.filter(isCourtCard);
  const pipCount = total - majorCards.length - courtCards.length;
  const majorRatio = total > 0 ? Math.round((majorCards.length / total) * 100) : 0;
  const majorSummary = `大阿卡纳 ${majorCards.length}/${total} 张（${majorRatio}%${majorCards.length ? `，落位：${majorCards.map((c) => `${c.position}·${c.name}`).join('、')}` : ''}）；宫廷牌 ${courtCards.length} 张；数字牌 ${pipCount} 张`;

  const reversedCards = cards.filter((c) => c.reversed);
  const uprightCount = total - reversedCards.length;
  const reversedRatio = total > 0 ? Math.round((reversedCards.length / total) * 100) : 0;
  const orientationSwitches = adjacent.filter((edge) => {
    const a = cards.find((c) => c.position === edge.first);
    const b = cards.find((c) => c.position === edge.second);
    return a && b && a.reversed !== b.reversed;
  }).length;
  const tensionSummary =
    reversedCards.length === 0
      ? `全正位（${total}/${total} 张），单凭正位不判顺逆`
      : reversedCards.length === total
        ? `全逆位（${total}/${total} 张），整体内化或受阻张力集中`
        : `正位 ${uprightCount} 张、逆位 ${reversedCards.length} 张（逆位占 ${reversedRatio}%），相邻正逆切换 ${orientationSwitches} 次；逆位落位：${reversedCards.map((c) => `${c.position}·${c.name}`).join('、')}`;

  const adjacentCounts = new Map<string, number>();
  for (const { relation } of adjacent) adjacentCounts.set(relation, (adjacentCounts.get(relation) ?? 0) + 1);
  const adjacentSummary = [...adjacentCounts.entries()].map(([rel, cnt]) => `${rel} ${cnt} 组`).join('、');

  let arcSummary: string;
  if (total === 0) {
    arcSummary = '当前无牌';
  } else if (total === 1) {
    const only = cards[0]!;
    arcSummary = `单牌聚焦：「${only.position}」${only.name}（${only.reversed ? '逆位' : '正位'}，${elementName(only)}）`;
  } else if (spreadType === 'decision' && total === 6) {
    const o = (c: TarotCard) => `${c.name}(${c.reversed ? '逆' : '正'})`;
    const armStats = decisionArms.map(({ letter, pair: [first, second] }) => {
      const pairCards = [cards[first]!, cards[second]!];
      const rev = pairCards.filter((c) => c.reversed).length;
      const maj = pairCards.filter((c) => c.id <= 22).length;
      return `${letter}线［${o(pairCards[0]!)}→${o(pairCards[1]!)}｜正${2 - rev}/逆${rev}${maj ? `/大牌${maj}` : ''}］`;
    });
    const endRel = elementRelation(cards[decisionArms[0]!.pair[1]]!, cards[decisionArms[1]!.pair[1]]!);
    arcSummary = `路径对照：现状·${o(cards[decisionCore]!)} → ${armStats.join(' vs ')}；双线终局元素关系：${endRel}；独立建议：${o(cards[decisionAdvice]!)}${adjacentSummary ? `；同支呼应统计：${adjacentSummary}` : ''}`;
  } else if (spreadType && TAROT_SPREAD_TOPOLOGY[spreadType]) {
    arcSummary = `关联路径：${formatTarotLinks(spreadType, cards.map((card) => card.position))}；关联位呼应统计：${adjacentSummary}`;
  } else {
    const first = cards[0]!;
    const last = cards[total - 1]!;
    const shift = copy.orientationShift[Number(Boolean(first.reversed))][Number(Boolean(last.reversed))];
    arcSummary = `首尾演变：「${first.position}」${first.name}（${first.reversed ? '逆位' : '正位'}·${elementName(first)}）→「${last.position}」${last.name}（${last.reversed ? '逆位' : '正位'}·${elementName(last)}），首尾元素关系：${elementRelation(first, last)}，正逆转向：${shift}${adjacentSummary ? `；相邻呼应统计：${adjacentSummary}` : ''}`;
  }

  const lines = [
    `元素分布与失衡：${elementSummary}。`,
    `牌阶与大阿卡纳占比：${majorSummary}。`,
    `正逆位张力：${tensionSummary}。`,
    `${arcSummary}。`,
  ];
  return {
    elementCounts,
    dominantElements,
    missingElements,
    majorCount: majorCards.length,
    majorRatio,
    reversedCount: reversedCards.length,
    reversedRatio,
    orientationSwitches,
    elementalDignities,
    numerologyClusters,
    text: lines.join('\n'),
  };
}

export function formatTarotDignityEvidence({ cards, elementalDignities, numerologyClusters }: TarotEvidenceAnalysis, spreadType?: TarotSpreadId) {
  const compact = elementalDignities.length > 5;
  const lines: string[] = [];
  for (const item of elementalDignities) {
    if (compact && item.label === '中和' && !item.reversedHostility && item.neighbors.length > 0) continue;
    const selfReversed = cards[item.index]?.orientation === '逆位';
    const selfHardship = Boolean(cards[item.index] && isHardshipTarotCard(cards[item.index]!));
    const singleSideEdge = item.neighbors.length === 1;
    const support = item.neighbors.filter((n) => n.baseWeight > 0);
    const reversedSupport = support.filter((n) => cards[n.index]?.orientation === '逆位');
    const supportText = item.neighbors.length === 2 && support.length === 2
      ? '双侧元素相济'
      : `${item.neighbors.length}个邻位中${support.length}个助益`;
    const baseLabel = item.neighbors.length === 0 && elementalDignities.length > 1
      ? '独立建议位（不参与分支元素夹克）'
      : singleSideEdge
        ? compact ? '边位参考·仅单侧呼应' : `边位参考（仅单侧邻位呼应，不作独立尊贵裁定${selfReversed ? '；主牌逆位主内化/显化受阻' : ''}；尊贵主看中位牌）`
        : selfReversed && item.tier === 'very_strong'
          ? (compact ? `${item.label}·逆位内滞` : '元素同频强旺但主牌逆位（能量内滞/过犹不及，非外显顺遂）')
          : selfReversed && item.tier === 'strengthened'
            ? (compact ? `${item.label}·逆位内化` : '邻位增力但主牌逆位（助力偏内化/未完全显化）')
            : !compact && item.neighbors.length >= 2 && item.tier === 'strengthened'
              ? `${item.label}（${supportText}${reversedSupport.length ? `，其中${reversedSupport.length}个助益邻牌逆位，显化或有延迟` : ''}）`
              : item.label;
    const isEdgeHardshipBoost = singleSideEdge && !selfReversed && selfHardship && (item.tier === 'very_strong' || item.tier === 'strengthened');
    const effectiveLabel = isEdgeHardshipBoost
      ? compact ? '边位参考·仅放大警讯张力' : '边位参考（仅单侧邻位呼应，不作独立尊贵裁定；警讯牌逢邻位助益仅放大张力，非纯吉转顺）'
      : !selfReversed && selfHardship && !singleSideEdge && (item.tier === 'very_strong' || item.tier === 'strengthened')
        ? `${baseLabel}（辛苦/警讯牌得势：仅放大张力与显化强度，非纯吉转顺）`
        : baseLabel;
    const neighbors = item.neighbors.map((neighbor) => {
      const nRev = cards[neighbor.index]?.orientation === '逆位';
      const revTag = nRev ? '(逆)' : '(正)';
      const relLabel = nRev && (neighbor.relation === '相互助长' || neighbor.relation === '同类强化')
        ? `${neighbor.relation}但邻牌逆位滞阻`
        : neighbor.relation;
      return `${neighbor.side}${neighbor.name}${revTag}·${neighbor.element}${relLabel}`;
    });
    lines.push(compact
      ? `${item.position}·${item.name}${selfReversed ? '(逆)' : ''}（${item.element}·${effectiveLabel}${item.reversedHostility ? '·逆位加重' : ''}）`
      : `${item.position}·${item.name}${selfReversed ? '（逆位）' : ''}：${item.element}，${effectiveLabel}。${neighbors.length ? `${neighbors.join('；')}。` : '单牌无邻位。'}${item.reversedHostility ? '主牌逆位，受克感可能加深。' : ''}`);
  }
  if (!lines.length && compact) lines.push('各相邻牌元素中性平衡，无强弱极化。');
  else if (!compact && lines.length) {
    lines.unshift('（注：以下按西洋四元素尊贵规则判别水土/火风相济、水火/风土相斥，严禁套用中国五行生克；冲突仲裁：元素尊贵定能量底气强弱，牌位正逆定显化顺逆，邻位增力可强底气但不可直接将逆位翻转为外显顺遂）');
  }
  const seqCues: string[] = [];
  for (const [from, to] of getSpreadProgressionEdges(spreadType, cards.length)) {
    const a = cards[from]!;
    const b = cards[to]!;
    const pa = parseTarotSuitPip(a.name);
    const pb = parseTarotSuitPip(b.name);
    if (!pa || !pb || pa.suit !== pb.suit || pb.rank !== pa.rank + 1) continue;
    const aRev = a.orientation === '逆位';
    const bRev = b.orientation === '逆位';
    if (!aRev && bRev) {
      seqCues.push(`顺连推进卡点：${a.position}·${a.name}(正) → ${b.position}·${b.name}(逆)（同组递进遇逆位受阻/阶段巩固未稳）`);
    } else if (!aRev && !bRev) {
      seqCues.push(`顺连推进：${a.position}·${a.name}(正) → ${b.position}·${b.name}(正)（同组顺势递进）`);
    } else if (aRev && bRev) {
      seqCues.push(`双逆顺连：${a.position}·${a.name}(逆) → ${b.position}·${b.name}(逆)（同组递进两端均逆，分位核对各自阻力）`);
    } else if (aRev && !bRev) {
      seqCues.push(`顺连破阻：${a.position}·${a.name}(逆) → ${b.position}·${b.name}(正)（同组由滞转通）`);
    }
  }
  if (seqCues.length) {
    lines.push(seqCues.join('；') + '。');
  }
  if (numerologyClusters.length) {
    lines.push(`同数与同阶群聚：${numerologyClusters.map((cluster) => {
      const allRevNote = (cluster as { allReversed?: boolean }).allReversed
        ? (cluster.rankKey === '4'
            ? '；全逆位共振：原有稳固框架松动，被迫打破停滞并重新磨合秩序'
            : '；全逆位共振：该组主题偏内化受阻或原有结构松动，须先破局止损再重整')
        : '';
      const memberText = cluster.members.length
        ? `${cluster.members.map((card) => `${card.position}·${card.name}`).join('、')}，`
        : '';
      return `${cluster.kind}·${cluster.count}张${cluster.rankLabel}，${memberText}共振主题为${cluster.themeZh}，可关注${cluster.keywords.join('、')}${allRevNote}`;
    }).join('；')}。`);
  }
  const courtCards = elementalDignities.filter((item) => isCourtCard({ id: item.id, name: item.name }));
  const sameRankCourtIds = new Set(
    numerologyClusters
      .filter((cluster) => cluster.kind === '同阶')
      .flatMap((cluster) => cluster.members.map((m) => m.id)),
  );
  const hasMixedCourtLine = courtCards.length >= 2 && courtCards.some((c) => !sameRankCourtIds.has(c.id));
  if (hasMixedCourtLine) {
    lines.push(`宫廷牌群聚（${courtCards.length} 张：${courtCards.map((c) => `${c.position}·${c.name}`).join('、')}）：多方人物角色互动或外部人际姿态牵动显著。`);
  }
  if (!numerologyClusters.some((cluster) => cluster.kind === '牌势')) {
    const extraHints = analyzeTarotProgressionHints(
      elementalDignities.map((item) => ({ id: item.id, name: item.name, position: item.position })),
    ).hints.filter((hint) => !(hasMixedCourtLine && hint.startsWith('宫廷牌占比偏高')));
    if (extraHints.length) {
      lines.push(`牌势·结构趋势：${extraHints.join('；')}。`);
    }
  }
  const majorCards = cards.filter((c) => !/^(?:权杖|圣杯|宝剑|星币|钱币)/.test(c.name));
  if (cards.length <= 5 && majorCards.length >= 2) {
    const label = majorCards.length === cards.length
      ? `全大阿卡纳(${majorCards.length}/${cards.length})群聚`
      : `大阿卡纳高配(${majorCards.length}/${cards.length})群聚`;
    lines.push(`${label}：${majorCards.map((c) => `${c.position}·${c.name}`).join('、')}，主核心转折与深层定调而非琐碎日常。`);
  }
  return lines.join('\n');
}

export function analyzeTarotRelations(
  cards: TarotCard[],
  strategy: DignityReversalStrategy = 'preserve',
  analyzeFn: (cards: TarotCard[], strategy: DignityReversalStrategy, spreadType?: TarotSpreadId) => TarotEvidenceAnalysis,
  spreadType?: TarotSpreadId,
) {
  const evidence = analyzeFn(cards, strategy, spreadType);
  const structure = summarizeTarotRelations(cards, evidence, spreadType);
  return { ...structure, text: [structure.text, formatTarotDignityEvidence(evidence, spreadType)].filter(Boolean).join('\n') };
}

export function summarizeTarotCompactStructure(cards: readonly TarotCard[], spreadType?: TarotSpreadId): string {
  if (cards.length <= 1) return '';
  const total = cards.length;
  const elementCounts: Record<string, number> = { 火: 0, 水: 0, 风: 0, 土: 0 };
  for (const card of cards) {
    const el = elementName(card);
    if (el in elementCounts) elementCounts[el]++;
  }
  const minorCounts = (['火', '水', '风', '土'] as const).map((el) => ({ el, count: elementCounts[el] }));
  const maxMinor = Math.max(...minorCounts.map((i) => i.count));
  const dominant = maxMinor > 0 ? minorCounts.filter((i) => i.count === maxMinor).map((i) => i.el) : [];
  const majorCards = cards.filter((c) => c.id <= 22);
  const majorElements = [...new Set(majorCards.map((c) => ELEMENT_LABELS[dignityElement(c)]))];
  const majorElemSet = new Set(majorElements);
  const unbackedMissing = (['火', '水', '风', '土'] as const).filter((k) => elementCounts[k] === 0 && !majorElemSet.has(k));
  const first = cards[0]!;
  const last = cards[total - 1]!;
  const majorRatio = Math.round((majorCards.length / total) * 100);
  const dom = dominant.length ? `主导小牌 ${dominant.join('/')}` : '';
  const majorShare = `大牌 ${majorCards.length}/${total}(${majorRatio}%)`;
  const majorNote = majorElements.length ? `大牌元素属${majorElements.join('、')}` : '';
  const miss = total >= 3 && unbackedMissing.length
    ? `缺${unbackedMissing.join('、')}${total === 3 ? '（3张小样本缺门仅作当前焦点侧重参考）' : '（该维度驱动偏隐）'}`
    : '';
  const structure = spreadType && TAROT_SPREAD_TOPOLOGY[spreadType]
    ? `牌阵关联：${formatTarotLinks(spreadType, cards.map((card) => card.position))}`
    : `牌阵走向：首尾 ${first.name}(${first.reversed ? '逆' : '正'})→${last.name}(${last.reversed ? '逆' : '正'})`;
  const revCount = cards.filter((c) => c.reversed).length;
  const courtCount = cards.filter(isCourtCard).length;
  const orientationShare = `正${total - revCount}/逆${revCount}`;
  const courtShare = courtCount > 0 ? `宫廷${courtCount}` : '';
  return [structure, orientationShare, majorShare, courtShare, dom, majorNote, miss]
    .filter(Boolean)
    .join('｜') + '。';
}

export function renderTarotPrompt(params: {
  spreadType: TarotSpreadId;
  spreadName: string;
  deckSize: number;
  reversalMode?: string;
  canonicalCards: TarotCard[];
  evidence: TarotEvidenceAnalysis;
  rawData: { spreadName: string; cards: TarotCard[] };
  question: string;
  options: Input['prompt'];
}) {
  const { spreadType, spreadName, deckSize, reversalMode, canonicalCards, evidence, rawData, question, options } = params;
  const selection = resolvePromptSelection('tarot', options);
  const topic = selection?.focusTopic ?? parseQuestionContext(question).inferredTopic;
  const cards = canonicalCards.map((card) => {
    const elemTag = ELEMENT_LABELS[dignityElement(card)];
    const el = card.id <= 22
      ? (card.name === '愚者' || card.name === '倒吊人' || card.name === '审判'
          ? `大阿卡纳（元素属${elemTag}）`
          : `大阿卡纳（占星属${elemTag}）`)
      : elementName(card);
    const showArchetype = Boolean(card.archetype && !/^数字.+的发展阶段$/u.test(card.archetype));
    const meaning = card.reversed
      ? `关键词：${card.keywords.join('、')}；逆位重点：${reversedTarotCue(card)}`
      : `关键词：${card.keywords.join('、')}`;
    return `${card.position}：${card.name}（${card.reversed ? '逆位' : '正位'}）；${meaning}；元素：${el}${showArchetype ? `；牌阶：${card.archetype}` : ''}`;
  }).join('\n');
  const isMajorOnly = deckSize === 22;
  const schools = formatSchoolGuidance(options?.schools, reference.schools, copy.school);
  const digestLines = digestTarot({ spreadType, spreadName, cards: canonicalCards });
  const compactStruct = canonicalCards.length > 1 && canonicalCards.length <= 5 ? summarizeTarotCompactStructure(canonicalCards, spreadType) : '';
  const choiceStsCue = spreadType !== 'decision' && canonicalCards.length === 3 && /(?:还是|或|二选一|vs|留任.*跳槽|跳槽.*留任)/iu.test(question)
    ? `\n牌阵基准提示：二选一议题当前抽用 3 张${spreadName}（仅反映当前整体处境脉络与主线趋向，未含双线独立对照牌支）；请先依已抽 3 张给出基准走向与观察点评估，严禁为未抽牌选项脑补牌意，并在末段建议改用「${TAROT_SPREAD_MAP.decision.name}（${TAROT_SPREAD_MAP.decision.cardCount}张）」分线重测。`
    : '';
  const sections = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【占卜资料】\n牌阵：${spreadName}；共 ${canonicalCards.length} 张${isMajorOnly ? '（22 张大阿卡纳牌组）' : ''}${reversalMode === 'upright-only' ? '；仅正位' : ''}。\n${cards}${compactStruct ? `\n${compactStruct}` : ''}${choiceStsCue}`,
    canonicalCards.length > 5 ? `【牌阵结构与牌间呼应关系】\n${summarizeTarotRelations(canonicalCards, evidence, spreadType).text}` : '',
    `【元素尊贵与牌阶群聚】\n${formatTarotDignityEvidence(evidence, spreadType)}`,
    buildTarotTopicFocus(canonicalCards, evidence, spreadType, topic),
    selection ? `【解读选择】\n${selection.section}` : '',
    formatSchoolAlgorithmSection(evaluateTarotSchoolAlgorithms({ ...rawData, spreadType }, options?.schools)),
    options?.schools?.some(id => id === 'marseille' || id === 'golden-dawn')
      ? '牌名、牌位、方向及原图均依本次实抽。异体系按牌名对照，序号为各自体系内编号，不改牌库 ID 或另抽牌。'
      : '',
    schools,
    options?.includeClassics ? copy.classics : '',
  ].filter(Boolean);
  const text = sections.join('\n\n');
  return { text: `${text}\n\n【问题】\n${question}` };
}
