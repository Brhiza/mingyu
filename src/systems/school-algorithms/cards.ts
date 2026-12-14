import { analyzeGrandTableauGeometry, indexToCoord, type GrandTableauGeometry, type GrandTableauLayout } from '../lenormand/tableau';
import { goldenDawnEvidence, tarotClusterEvidence, tarotElementalEvidence, tarotOrder } from '../tarot/school-evidence';
import { decisionAdvice, decisionArms, decisionCore } from '../shared/decision-spread';
import tarotEvidence from '../data/tarot-evidence.json';
import tarotCopy from '../data/tarot-interpretation.json';
import { analyzeRunesAettsAndTension, NON_REVERSIBLE_RUNE_IDS } from '../runes-meta';
import type { TarotSpreadId } from '../tarot-spreads-meta';
import { formatTarotLinks, TAROT_SPREAD_TOPOLOGY } from '../tarot/topology';
import { evaluateSchoolRules, signals } from './shared';

const majorElementLabelById = new Map<number, string>(
  tarotEvidence.MAJOR_ARCANA_ELEMENTS.map(({ id, element }) => [
    id,
    tarotCopy.ELEMENT_LABELS[element as keyof typeof tarotCopy.ELEMENT_LABELS],
  ]),
);

const SUIT_ELEMENTS = ['火', '水', '风', '土'] as const;
const MISSING_ELEMENT_CUES: Record<string, string> = {
  火: '缺火偏缺主动推进与热忱驱动',
  水: '缺水偏缺情感共鸣与直觉流动',
  风: '缺风偏缺理性界定与沟通辨析',
  土: '缺土偏缺现实落地与资源承接',
};

type Card = { id: number; name: string; position: string };
export function evaluateTarotSchoolAlgorithms(
  data: { spreadName: string; spreadType?: TarotSpreadId; cards: Array<Card & { reversed: boolean; element: string }> },
  schools: readonly ('rws' | 'yuansu' | 'narrative' | 'marseille' | 'golden-dawn')[] | undefined,
) {
  const { cards } = data;
  const majorCards = cards.filter((card) => card.id <= 22);
  const majorCount = majorCards.length;
  const majorRatio = cards.length ? Math.round((majorCount / cards.length) * 100) : 0;
  const elementCounts: Record<string, number> = {};
  const minorCounts: Record<string, number> = { 火: 0, 水: 0, 风: 0, 土: 0 };
  for (const card of cards) {
    const label = majorElementLabelById.get(card.id) ?? card.element.split('（')[0];
    if (label) elementCounts[label] = (elementCounts[label] ?? 0) + 1;
    if (card.id > 22) {
      const minorLabel = card.element.split('（')[0];
      if (minorLabel && Object.hasOwn(minorCounts, minorLabel)) minorCounts[minorLabel] += 1;
    }
  }
  const majorElems = new Set(majorCards.map((c) => majorElementLabelById.get(c.id)).filter(Boolean));
  const missingMinor = SUIT_ELEMENTS.filter((el) => minorCounts[el] === 0);
  const majorCovered = missingMinor.filter((el) => majorElems.has(el));
  const unbackedMissing = missingMinor.filter((el) => !majorElems.has(el));
  const blankNote = !cards.length
    ? '当前未抽取牌张，待实抽后再核元素留白'
    : unbackedMissing.length
      ? `结构留白：${unbackedMissing.map((el) => MISSING_ELEMENT_CUES[el]).join('、')}`
      : missingMinor.length
        ? `小牌缺${missingMinor.join('、')}（已由大阿卡纳${majorCovered.join('、')}元素补足）`
        : '四元素结构完整无留白';
  const ratioLine = cards.length
    ? `大牌占比：${majorCount}/${cards.length}（${majorRatio}%${majorRatio >= 50 ? '·宿命课题偏重' : majorCount === 0 ? '·全小牌偏向日常可控' : ''}）`
    : '大牌占比：0/0';
  const elementSummary = Object.entries(elementCounts).map(([name, count]) => `${name}${count}张`).join('、');
  const tarotExtras = signals(ratioLine, blankNote);
  const narrativeLine = () => {
    const format = (card: typeof cards[number]) => card.name + (card.reversed ? '逆' : '');
    const decision = data.spreadType ? data.spreadType === 'decision' : cards.some((c) => c.position === '选择A');
    if (decision && cards.length === 6) {
      const arms = decisionArms.map(({ letter, pair }) =>
        `${letter}分支[${pair.map((i) => format(cards[i]!)).join(' → ')}]`);
      return `现状[${format(cards[decisionCore]!)}] ｜ ${arms.join(' vs ')} ｜ 建议[${format(cards[decisionAdvice]!)}]`;
    }
    const labels = cards.map((card) => `${card.position}[${format(card)}]`);
    return data.spreadType && TAROT_SPREAD_TOPOLOGY[data.spreadType]
      ? formatTarotLinks(data.spreadType, labels) : labels.join(' → ');
  };
  return evaluateSchoolRules('tarot', schools, 'marseille', {
    rws: () => ({ data, majorCount, reversedCount: cards.filter((card) => card.reversed).length, extra: [...tarotOrder(cards, 'rws'), ...tarotExtras] }),
    yuansu: () => ({ findings: elementSummary || '无显性四元素占比（以主牌核心象义参断）', extra: [...tarotExtras, tarotElementalEvidence(cards, data.spreadType), tarotClusterEvidence(cards)] }),
    narrative: () => ({ cards: narrativeLine(), extra: signals(ratioLine) }),
    marseille: () => ({ majorCount, data, findings: cards.length - majorCount, extra: tarotOrder(cards, 'marseille', data.spreadType) }),
    'golden-dawn': () => ({ extra: goldenDawnEvidence(cards, data.spreadType) }),
  });
}

export function evaluateLenormandSchoolAlgorithms(
  data: {
    spreadType: string; cards: Array<Card & { house?: string; row?: number; column?: number }>;
    focusIds?: readonly number[];
    geometry?: GrandTableauGeometry;
    grandTableauLayout?: GrandTableauLayout;
    combinations?: readonly { card1: string; card2: string; source: string }[];
  }, combinationsCount: number,
  schools: readonly ('combination' | 'eventline' | 'significator')[] | undefined,
) {
  const { cards, spreadType } = data;
  const tableauLayout = data.geometry?.layout ?? data.grandTableauLayout ?? (cards[8]?.row === 2 ? '8x4+4' : '9x4');
  let centerLine = '';
  let houseChainLine = '';
  if (spreadType === 'grandTableau' && cards.length === 36) {
    const { layout, centerIndices, houseChains } = data.geometry ??
      analyzeGrandTableauGeometry(cards, tableauLayout, data.focusIds);
    centerLine = `大桌中心定调（${layout}）：${centerIndices.map(i => cards[i]!.name).join('、')}`;
    const seen = new Set<string>();
    const chains: string[] = [];
    for (const { startHouseId, startHouseName, cycle, isHome } of houseChains) {
      const signature = cycle.map(s => s.houseId).sort((a, b) => a - b).join(',');
      if (seen.has(signature)) continue;
      seen.add(signature);
      chains.push(isHome ? `第${startHouseId}宫(${startHouseName})自闭环`
        : `${startHouseName}→${cycle.slice(0, 4).map(s => s.cardName).join('→')}${cycle.length > 4 ? '…' : ''}(${cycle.length}步闭环)`);
    }
    if (chains.length) houseChainLine = `闭环宫位链：${chains.slice(0, 3).join('；')}${chains.length > 3 ? `（共${chains.length}环，列前3环）` : ''}`;
  } else if (spreadType === 'nine' && cards.length >= 5) {
    centerLine = `九宫中心牌：${cards[4]!.name}(#${cards[4]!.id})`;
  } else if (cards.length >= 3 && cards.length % 2 === 1) {
    const mid = cards[Math.floor(cards.length / 2)]!;
    centerLine = `牌阵中心枢纽：${mid.name}(#${mid.id})`;
  }
  const extra = signals(centerLine, houseChainLine);

  const fmt = (card: Card) => `${card.name}(#${card.id})`;
  return evaluateSchoolRules('lenormand', schools, 'significator', {
    combination: () => {
      const fixed = data.combinations?.filter(c => c.source === '固定组合');
      return { combinationsCount, extra: signals(
        fixed && `固定组合${fixed.length}组，其他合读${combinationsCount - fixed.length}组`,
        fixed?.length && `固定组合${fixed.length > 4 ? '取前4组' : ''}：${fixed.slice(0, 4).map(c => c.card1 + '＋' + c.card2).join('、')}`,
        ...extra,
      ) };
    },
    eventline: () => {
      if (spreadType === 'decision') {
        const arms = decisionArms.map(({ letter, pair }) =>
          `${letter}线 ${[decisionCore, ...pair, decisionAdvice].map(j => fmt(cards[j]!)).join(' → ')}`);
        return { cards: arms.join('；'), extra };
      }
      if (spreadType === 'nine' || spreadType === 'grandTableau') {
        const rows = new Map<number, string[]>();
        for (const [i, card] of cards.entries()) {
          const row = card.row ?? (spreadType === 'nine' ? Math.floor(i / 3) : indexToCoord(i, tableauLayout).row) + 1;
          if (!rows.has(row)) rows.set(row, []);
          rows.get(row)!.push(fmt(card));
        }
        return { cards: [...rows].map(([row, line]) => `第${row}行 ${line.join(' → ')}`).join('；'), extra };
      }
      return { cards: cards.map(fmt).join(' → '), extra };
    },
    significator: () => {
      const targets = cards.filter(c => c.id === 28 || c.id === 29 || data.focusIds?.includes(c.id));
      const locations = targets.map(c => `${fmt(c)}在${c.position}${c.house && !c.position.includes(`${c.house}宫`) ? `（${c.house}宫）` : ''}`);
      return { findings: locations.length ? `指示牌落位：${locations.join('、')}` : '未见人物或所问主题牌，不代设主角', extra };
    },
  });
}

export function evaluateRunesSchoolAlgorithms(
  data: {
    spreadNameZh: string;
    allowReversed: boolean;
    orientationMode?: 'modern-reversal' | 'historical-upright';
    drawn: Array<{
      positionName: string;
      reversed: boolean;
      rune: { nameOldNorse: string; symbol: string; aett: 'freyr' | 'heimdall' | 'tyr'; elementZh: string; reversible: boolean };
    }>;
  },
  schools: readonly ('elder-futhark' | 'aettir')[] | undefined,
) {
  if (!schools?.length) return [];
  const { aettCounts, aettSummary: majority, elementCounts, reversed: reversedCount, symmetric: symmetricCount, interactions } = analyzeRunesAettsAndTension(data.drawn);
  const interactionLine = interactions.length ? `元素与光火交互：${interactions.join('；')}` : '';
  const spreadSummary = `${data.spreadNameZh}（${data.drawn.map((d) => `${d.positionName}:${d.rune.symbol}${d.rune.nameOldNorse}·${d.rune.reversible ? d.reversed ? '逆位' : '正位' : '对称正向'}`).join(' / ')}）`;
  const orientationSummary = data.allowReversed
    ? `现代正逆位模式（当前逆位 ${reversedCount} 枚；${NON_REVERSIBLE_RUNE_IDS.size} 枚几何对称符强制正向）`
    : data.orientationMode === 'historical-upright'
      ? '历史抛撒/仅正位模式（无单符逆位，依古符诗双刃语义参断）'
      : '仅正位模式（本次未启用逆位）';
  const symmetricSummary = `含几何对称无逆位符 ${symmetricCount}/${data.drawn.length} 枚；使用 24 符，不含空白符`;
  const aettSummary = `三埃特重心：弗雷(物质创造)${aettCounts.freyr} / 海姆达尔(宿命淬炼)${aettCounts.heimdall} / 提尔(群体秩序)${aettCounts.tyr}`;
  const elementSummary = `自然元素：${Object.entries(elementCounts).map(([k, v]) => `${k}×${v}`).join('、')}`;

  return evaluateSchoolRules('runes', schools, 'elder-futhark', {
    'elder-futhark': () => ({ spreadSummary, orientationSummary, symmetricSummary, extra: signals(interactionLine) }),
    aettir: () => ({ aettSummary, elementSummary, orientationSummary, extra: signals(majority, interactionLine) }),
  });
}
