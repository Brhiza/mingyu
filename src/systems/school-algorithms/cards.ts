import tarotEvidence from '../data/tarot-evidence.json';
import tarotCopy from '../data/tarot-interpretation.json';
import { evaluateSchoolRules } from './shared';

const majorElementLabelById = new Map<number, string>(
  tarotEvidence.MAJOR_ARCANA_ELEMENTS.map(({ id, element }) => [
    id,
    tarotCopy.ELEMENT_LABELS[element as keyof typeof tarotCopy.ELEMENT_LABELS],
  ]),
);

type Card = { id: number; name: string; position: string };
export function evaluateTarotSchoolAlgorithms(
  data: { spreadName: string; cards: Array<Card & { reversed: boolean; element: string }> },
  schools: readonly ('rws' | 'yuansu' | 'narrative' | 'marseille')[] | undefined,
) {
  const { cards } = data;
  const majorCount = cards.filter((card) => card.id <= 22).length;
  const elementCounts: Record<string, number> = {};
  for (const card of cards) {
    const label = majorElementLabelById.get(card.id) ?? card.element.split('（')[0];
    if (label) elementCounts[label] = (elementCounts[label] ?? 0) + 1;
  }
  const elementSummary = Object.entries(elementCounts).map(([name, count]) => `${name}${count}张`).join('、');
  return evaluateSchoolRules('tarot', schools, 'marseille', {
    rws: () => ({ data, majorCount, reversedCount: cards.filter((card) => card.reversed).length }),
    yuansu: () => ({ findings: elementSummary || '无显性四元素占比（以主牌核心象义参断）' }),
    narrative: () => ({ cards: cards.map((card) => `${card.position}[${card.name}${card.reversed ? '逆' : ''}]`).join(' → ') }),
    marseille: () => ({ majorCount, data, findings: cards.length - majorCount }),
  });
}

export function evaluateLenormandSchoolAlgorithms(
  data: { spreadType: string; cards: Array<Card & { house?: string }> }, combinationsCount: number,
  schools: readonly ('combination' | 'eventline' | 'significator')[] | undefined,
) {
  const { cards } = data;
  return evaluateSchoolRules('lenormand', schools, 'significator', {
    combination: () => ({ combinationsCount }),
    eventline: () => ({ cards: cards.map((card) => `${card.name}(#${card.id})`).join(' → ') }),
    significator: () => {
      const sig = cards.find((card) => card.id === 28 || card.id === 29);
      return { sig, findings: sig?.house ? `（${sig.house}宫）` : '' };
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
  const aettCounts = { freyr: 0, heimdall: 0, tyr: 0 };
  const elementCounts: Record<string, number> = {};
  let symmetricCount = 0;
  let reversedCount = 0;
  for (const item of data.drawn) {
    aettCounts[item.rune.aett] += 1;
    elementCounts[item.rune.elementZh] = (elementCounts[item.rune.elementZh] ?? 0) + 1;
    if (!item.rune.reversible) symmetricCount += 1;
    if (item.reversed) reversedCount += 1;
  }
  const spreadSummary = `${data.spreadNameZh}（${data.drawn.map((d) => `${d.positionName}:${d.rune.symbol}${d.rune.nameOldNorse}`).join(' / ')}）`;
  const orientationSummary = data.allowReversed
    ? `现代正逆位模式（当前逆位 ${reversedCount} 枚；9 枚几何对称符强制正向）`
    : '历史抛撒/仅正位模式（无单符逆位，依古符诗双刃语义参断）';
  const symmetricSummary = `含几何对称无逆位符 ${symmetricCount}/${data.drawn.length} 枚；已严守历史体系剔除 1982 年空白符`;
  const aettSummary = `三埃特重心：弗雷(物质创造)${aettCounts.freyr} / 海姆达尔(宿命淬炼)${aettCounts.heimdall} / 提尔(群体秩序)${aettCounts.tyr}`;
  const elementSummary = `自然元素：${Object.entries(elementCounts).map(([k, v]) => `${k}×${v}`).join('、')}`;

  return evaluateSchoolRules('runes', schools, 'elder-futhark', {
    'elder-futhark': () => ({ spreadSummary, orientationSummary, symmetricSummary }),
    aettir: () => ({ aettSummary, elementSummary, orientationSummary }),
  });
}
