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
