import { decisionCombinationScope } from '../ziwei-card-combinations';
import { arrayField, digestFields, textField } from './fields';
import type { DigestRecord } from './types';

export function digestZiweiCards(rec: DigestRecord): string[] {
  type DrawnCard = { card?: { id?: string; nameZh?: string }; siHua?: string | null };
  const drawn = arrayField<DrawnCard>(rec.drawn);
  if (!drawn.length) return [];
  const base = [`紫微牌主线：${textField(rec.spreadNameZh, '紫微牌')} — ${drawn.map(({ card, siHua }) => `${card?.nameZh ?? ''}${siHua ? `[${siHua}]` : ''}`).join(' · ')}。`];
  const hits = arrayField<{ name?: string; kind?: string; cards?: string[] }>(rec.combinations);
  const ids = drawn.map(({ card }) => card?.id ?? '');
  const combos = hits.slice(0, 2).map((c) => {
    const scope = rec.spread === 'decision' && c.cards ? `·${decisionCombinationScope(ids, c.cards)}` : '';
    return `${c.name}(${c.kind === 'auspicious' ? '助' : c.kind === 'caution' ? '警' : '衡'}${scope})`;
  }).join('、');
  const stem = textField(rec.siHuaStem);
  return [
    ...base,
    ...digestFields([
      ['四化与组合', (stem || combos) && `${stem ? `${stem}干四化` : ''}${stem && combos ? '；' : ''}${combos ? `牌组${hits.length > 2 ? `（共${hits.length}组，列前2）` : ''}：${combos}` : ''}。`],
    ]),
  ];
}
