import { analyzeGrandTableauGeometry, indexToCoord, type GrandTableauGeometry, type GrandTableauLayout } from '../lenormand/tableau';
import { decisionAdvice, decisionArms, decisionCore } from '../shared/decision-spread';
import { evaluateSchoolRules, signals } from './shared';

type Card = { id: number; name: string; position: string };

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
