import { goldenDawnEvidence, tarotClusterEvidence, tarotElementalEvidence, tarotOrder } from '../tarot/school-evidence';
import { decisionAdvice, decisionArms, decisionCore } from '../shared/decision-spread';
import tarotEvidence from '../data/tarot-evidence.json';
import tarotCopy from '../data/tarot-interpretation.json';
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
