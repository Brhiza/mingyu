import { arrayField, digestFields, textField } from './fields';
import type { DigestRecord } from './types';

export function digestRunes(rec: DigestRecord): string[] {
  type DrawnRune = { rune?: { symbol?: string; nameOldNorse?: string; aettZh?: string; elementZh?: string }; reversed?: boolean; orientation?: string; orientationLabel?: string };
  const drawn = arrayField<DrawnRune>(rec.drawn);
  if (!drawn.length) return [];
  const base = [`卢恩主线：${textField(rec.spreadNameZh, '卢恩阵')} — ${drawn.map(({ rune, orientationLabel }) => `${rune?.symbol ?? ''}${rune?.nameOldNorse ?? ''}(${orientationLabel ?? ''})`).join(' · ')}。`];
  const rev = drawn.filter((d) => (typeof d.reversed === 'boolean' ? d.reversed : d.orientation === 'reversed')).length;
  const elems = new Set(drawn.map((d) => d.rune?.elementZh).filter(Boolean));
  const direction = rec.allowReversed === false ? '仅正位' : `逆位 ${rev}/${drawn.length}`;
  const hasLightFire = elems.has('光/火') || elems.has('火');
  const hasIceWater = elems.has('冰/水') || elems.has('冰') || elems.has('水');
  const tension = hasLightFire && hasIceWater ? '；光火与冰水交锋' : '';
  return [
    ...base,
    ...digestFields([
      ['符阵结构', `元素[${[...elems].join('、') || '—'}]，${direction}${tension}。`],
    ]),
  ];
}
