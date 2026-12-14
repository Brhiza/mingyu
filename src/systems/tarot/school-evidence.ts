import { analyzeElementalDignities, analyzeNumerologyClusters, MAJOR_ARCANA_ELEMENTS, type DignityCard } from './dignities';
import type { TarotSpreadId } from '../tarot-spreads-meta';
import { getSpreadAdjacentEdges } from './topology';

function numbered(card: DignityCard, deck: 'marseille' | 'rws') {
  const major = MAJOR_ARCANA_ELEMENTS[card.id - 1];
  if (major) {
    const rank = deck === 'rws' ? major.rwsNumber : major.id === 1 ? undefined : major.marseilleNumber;
    return { kind: 'major', rank, label: rank === undefined ? '无号' : `大牌${rank}` };
  }
  // 牌库每组从王牌起至十，后四张为宫廷牌。只比较同一组的数字牌。
  const index = (card.id - 23) % 14 + 1;
  return index > 10 ? { kind: 'court', label: '宫廷' } : { kind: card.name.slice(0, 2), rank: index, label: `${index}点` };
}

export function tarotOrder(cards: readonly DignityCard[], deck: 'marseille' | 'rws', spreadType?: TarotSpreadId) {
  const rows = cards.map(card => numbered(card, deck));
  const order = cards.map((card, i) => `${card.name}·${rows[i].label}${card.reversed ? '逆' : '正'}`).join('、');
  if (deck === 'rws') return [`韦特实抽牌号与方向：${order}`];
  const steps = getSpreadAdjacentEdges(spreadType, cards.length).flatMap(([i, j]) => {
    const a = rows[i], b = rows[j];
    if (a.rank === undefined || b.rank === undefined || a.kind !== b.kind) return [];
    const delta = b.rank - a.rank;
    return [`${cards[i].position}→${cards[j].position}：${a.rank}→${b.rank}（${delta > 0 ? '升' : '降'}${Math.abs(delta)}）`];
  });
  return [
    `按牌名映射马赛序：${order}`,
    steps.length ? `同类相邻数序：${steps.join('、')}` : '未见可比的相邻大牌或同花数字牌',
    '大牌正义8、力量11，愚者无号；原牌位和方向不变，不按韦特图像补述马赛牌面',
  ];
}

export function tarotElementalEvidence(cards: readonly DignityCard[], spreadType?: TarotSpreadId) {
  const items = analyzeElementalDignities(cards, 'preserve', spreadType);
  return items.map(({ position, element, label, neighbors }) =>
    `${position}·${element}：${neighbors.length > 1 ? label : neighbors.length ? '单侧参考' : '无邻位'}`).join('、');
}

export function tarotClusterEvidence(cards: readonly DignityCard[]) {
  const clusters = analyzeNumerologyClusters(cards);
  return clusters.length ? `同数同阶：${clusters.map(c => c.rankLabel + '×' + c.count).join('、')}` : '未成同数或同阶群聚';
}

export function goldenDawnEvidence(cards: readonly DignityCard[], spreadType?: TarotSpreadId) {
  const trumps = cards.flatMap(card => {
    const meta = MAJOR_ARCANA_ELEMENTS[card.id - 1];
    // 三元素牌沿用古典元素，不混入近代外行星对应。
    return meta ? [`${card.name} ${meta.gdNumber}·${meta.hebrewLetter}·${meta.astrology.split(' (')[0]}`] : [];
  });
  return [
    trumps.length ? `主牌对应：${trumps.join('、')}` : '本阵全为小牌，不附主牌字母',
    `牌位元素尊贵：${tarotElementalEvidence(cards, spreadType)}`,
    '逆位保留元素权重，显化方向另据牌面；单侧邻位仅作参考',
  ];
}
