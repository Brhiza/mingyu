import tarotEvidence from '../data/tarot-evidence.json';
import tarotCopy from '../data/tarot-interpretation.json';
import { analyzeRunesAettsAndTension, type RuneAett } from '../runes-meta';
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
  data: { spreadName: string; cards: Array<Card & { reversed: boolean; element: string }> },
  schools: readonly ('rws' | 'yuansu' | 'narrative' | 'marseille')[] | undefined,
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
  return evaluateSchoolRules('tarot', schools, 'marseille', {
    rws: () => ({ data, majorCount, reversedCount: cards.filter((card) => card.reversed).length, extra: tarotExtras }),
    yuansu: () => ({ findings: elementSummary || '无显性四元素占比（以主牌核心象义参断）', extra: tarotExtras }),
    narrative: () => ({
      cards: cards.some((c) => c.position === '选择A') && cards.length === 6
        ? `现状[${cards[0]!.name}${cards[0]!.reversed ? '逆' : ''}] ｜ A分支[${cards[1]!.name}${cards[1]!.reversed ? '逆' : ''} → ${cards[2]!.name}${cards[2]!.reversed ? '逆' : ''}] vs B分支[${cards[3]!.name}${cards[3]!.reversed ? '逆' : ''} → ${cards[4]!.name}${cards[4]!.reversed ? '逆' : ''}] ｜ 建议[${cards[5]!.name}${cards[5]!.reversed ? '逆' : ''}]`
        : cards.map((card) => `${card.position}[${card.name}${card.reversed ? '逆' : ''}]`).join(' → '),
      extra: signals(ratioLine),
    }),
    marseille: () => ({ majorCount, data, findings: cards.length - majorCount, extra: [blankNote] }),
  });
}

export function evaluateLenormandSchoolAlgorithms(
  data: { spreadType: string; cards: Array<Card & { house?: string; row?: number; column?: number }> }, combinationsCount: number,
  schools: readonly ('combination' | 'eventline' | 'significator')[] | undefined,
) {
  const { cards, spreadType } = data;
  let centerLine = '';
  let houseChainLine = '';
  if (spreadType === 'grandTableau' && cards.length === 36) {
    const layout = cards[8]?.row === 2 ? '8x4+4' : '9x4';
    const centerIndices = layout === '8x4+4' ? [11, 12, 19, 20] : [13, 22];
    const centerNames = centerIndices.map((i) => cards[i]?.name).filter(Boolean).join('、');
    centerLine = `大桌中心定调（${layout}）：${centerNames}`;
    const seen = new Set<string>();
    const chains: string[] = [];
    for (const startId of [28, 29, 31, 32, 33]) {
      const startHouseName = cards[startId - 1]?.house ?? `第${startId}宫`;
      const cycle: Array<{ houseId: number; cardName: string }> = [];
      const visited = new Set<number>();
      let cur = startId;
      while (!visited.has(cur) && cycle.length < 36) {
        visited.add(cur);
        const resident = cards[cur - 1];
        if (!resident) break;
        cycle.push({ houseId: cur, cardName: resident.name });
        cur = resident.id;
      }
      if (!cycle.length) continue;
      const isHome = cycle.length === 1 && cards[startId - 1]?.id === startId;
      const sig = cycle.map((s) => s.houseId).sort((a, b) => a - b).join(',');
      if (seen.has(sig) && cycle.length > 1) continue;
      seen.add(sig);
      chains.push(
        isHome
          ? `第${startId}宫(${startHouseName})自闭环`
          : `${startHouseName}→${cycle.slice(0, 4).map((s) => s.cardName).join('→')}${cycle.length > 4 ? '…' : ''}(${cycle.length}步闭环)`,
      );
    }
    if (chains.length) houseChainLine = `闭环宫位链：${chains.slice(0, 3).join('；')}`;
  } else if (spreadType === 'nine' && cards.length >= 5) {
    centerLine = `九宫中心牌：${cards[4]!.name}(#${cards[4]!.id})`;
  } else if (cards.length >= 3 && cards.length % 2 === 1) {
    const mid = cards[Math.floor(cards.length / 2)]!;
    centerLine = `牌阵中心枢纽：${mid.name}(#${mid.id})`;
  }
  const extra = signals(centerLine, houseChainLine);

  return evaluateSchoolRules('lenormand', schools, 'significator', {
    combination: () => ({ combinationsCount, extra }),
    eventline: () => ({ cards: cards.map((card) => `${card.name}(#${card.id})`).join(' → '), extra }),
    significator: () => {
      const sig = cards.find((card) => card.id === 28 || card.id === 29);
      return { sig, findings: sig?.house ? `（${sig.house}宫）` : '', extra };
    },
  });
}

export function evaluateRunesSchoolAlgorithms(
  data: {
    spreadNameZh: string;
    allowReversed: boolean;
    drawn: Array<{
      positionName: string;
      reversed: boolean;
      rune: { nameOldNorse: string; symbol: string; aett: 'freyr' | 'heimdall' | 'tyr'; elementZh: string; reversible: boolean };
    }>;
  },
  schools: readonly ('elder-futhark' | 'aettir')[] | undefined,
) {
  if (!schools?.length) return [];
  const { aettCounts, reversed: reversedCount, symmetric: symmetricCount, interactions } = analyzeRunesAettsAndTension(
    data.drawn.map((item) => ({
      ...item,
      rune: { ...item.rune, aett: item.rune.aett as RuneAett },
    })) as unknown as Parameters<typeof analyzeRunesAettsAndTension>[0],
  );
  const elementCounts: Record<string, number> = {};
  for (const item of data.drawn) {
    elementCounts[item.rune.elementZh] = (elementCounts[item.rune.elementZh] ?? 0) + 1;
  }
  const interactionLine = interactions.length ? `元素与光火交互：${interactions.join('；')}` : '';
  const spreadSummary = `${data.spreadNameZh}（${data.drawn.map((d) => `${d.positionName}:${d.rune.symbol}${d.rune.nameOldNorse}`).join(' / ')}）`;
  const orientationSummary = data.allowReversed
    ? `现代正逆位模式（当前逆位 ${reversedCount} 枚；9 枚几何对称符强制正向）`
    : '历史抛撒/仅正位模式（无单符逆位，依古符诗双刃语义参断）';
  const symmetricSummary = `含几何对称无逆位符 ${symmetricCount}/${data.drawn.length} 枚；已严守历史体系剔除 1982 年空白符`;
  const aettSummary = `三埃特重心：弗雷(物质创造)${aettCounts.freyr} / 海姆达尔(宿命淬炼)${aettCounts.heimdall} / 提尔(群体秩序)${aettCounts.tyr}`;
  const elementSummary = `自然元素：${Object.entries(elementCounts).map(([k, v]) => `${k}×${v}`).join('、')}`;

  return evaluateSchoolRules('runes', schools, 'elder-futhark', {
    'elder-futhark': () => ({ spreadSummary, orientationSummary, symmetricSummary, extra: signals(interactionLine) }),
    aettir: () => ({ aettSummary, elementSummary, orientationSummary, extra: signals(interactionLine) }),
  });
}
