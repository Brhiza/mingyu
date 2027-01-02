import { dignityElement, ELEMENT_LABELS } from '../tarot/dignities';
import { arrayField, digestFields } from './fields';
import type { DigestRecord } from './types';

type Card = { position?: string; positionName?: string; name?: string };
const position = (card: Card) => card.position ?? card.positionName ?? '';

export function digestTarot(rec: DigestRecord): string[] {
  const cards = arrayField<Card & { reversed?: boolean; element?: string; id?: number; position?: string; name?: string }>(rec.cards);
  if (!cards.length) return [];
  const major = cards.filter((card) => typeof card.id === 'number' && card.id <= 22).length;
  const reversed = cards.filter((card) => card.reversed === true).length;
  const counts = new Map<string, number>();
  for (const card of cards) {
    let key = '';
    if (typeof card.id === 'number' && card.name && card.element) {
      try {
        key = ELEMENT_LABELS[dignityElement({ id: card.id, name: card.name, position: position(card), element: card.element, reversed: Boolean(card.reversed) })];
      } catch {
        key = '';
      }
    }
    if (!key && card.element) {
      key = card.element.replace(/（[^）]*）/gu, '').trim() || card.element;
    }
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const elements = [...counts].sort((a, b) => b[1] - a[1]).map(([element, count]) => element + count).join('/');
  const fmtSimple = (card: (typeof cards)[number]) =>
    `${position(card) ? position(card) + '·' : ''}${card.name ?? ''}${card.reversed === true ? '(逆)' : ''}`;
  const spread = cards.length <= 6
    ? cards.map(fmtSimple).join('，')
    : `${cards.slice(0, 4).map(fmtSimple).join('，')}…末位：${fmtSimple(cards.at(-1)!)}（共${cards.length}张）`;
  const isDecision = rec.spreadType === 'decision' || cards.some((card) => position(card) === '选择A');
  const fmt = (c: (typeof cards)[number]) => `${position(c)}·${c.name ?? ''}${c.reversed ? '(逆)' : ''}`;
  const missingElems = ['火', '水', '风', '土'].filter((el) => !counts.has(el));
  const traits = [
    major > cards.length / 2 ? '大阿卡纳占优（深层定调）' : '',
    reversed > cards.length / 2 ? '逆位过半（内化阻力）' : '',
    cards.length >= 3 && missingElems.length ? `缺${missingElems.join('、')}` : '',
  ].filter(Boolean);
  return digestFields([
    ['牌阵落象', spread + '。'],
    ...(isDecision && cards.length === 6
      ? [['选择对照', `${fmt(cards[0]!)}｜A线[${fmt(cards[1]!)}→${fmt(cards[2]!)}] vs B线[${fmt(cards[3]!)}→${fmt(cards[4]!)}]｜${fmt(cards[5]!)}。`] as [string, string]]
      : []),
    ['能量结构', `大阿卡纳 ${major}/${cards.length}、逆位 ${reversed}/${cards.length}${elements ? '；四元素分布 ' + elements : ''}${traits.length ? `（${traits.join('；')}）` : ''}。`],
  ]);
}
