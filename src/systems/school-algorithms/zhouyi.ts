import { getHexagramById } from '../huangji/hexagram';
import { eightPalacePlacement, getHexagramNajiaStems, getNaJiaAndLiuQin } from '../liuyao/hexagram';
import { serviceUnavailableError } from '../../core/domain-error-base';
import { selectedSchoolGuides } from '../../prompt/schools';
import { isYangLine, zhouyiLineName, type ZhouyiChange } from '../zhouyi-changes';
import type { Hexagram } from '../zhouyi-text';

/** 京氏八宫配本卦纳甲。不假设占日、时辰或变爻，也不把查询行为当成起卦。 */
export function zhouyiEightPalace(id: number, selectedLine?: number) {
  const h = getHexagramById(id);
  if (!h) throw serviceUnavailableError('周易卦画资料不完整。');
  const placement = eightPalacePlacement(h.name);
  const { inner, outer } = getHexagramNajiaStems(h.lower, h.upper);
  const lines = getNaJiaAndLiuQin(h.name, placement.palace)
    .map((line, i) => ({ position: i + 1, stem: i < 3 ? inner : outer, ...line }))
    .filter(line => !selectedLine || selectedLine === line.position);
  return { ...placement, lines };
}

export function zhouyiSchoolEvidence(
  options: unknown,
  result: { kind: 'hexagram'; hexagram: Omit<Hexagram, 'sourceRevision'>; eightPalace: ReturnType<typeof zhouyiEightPalace>; change?: ZhouyiChange }
    | { kind: 'wings'; items: readonly { wing: string; title: string }[] }
    | { kind: 'search'; items: readonly { name: string; matches: readonly { field: string }[] }[] },
) {
  const lines = selectedSchoolGuides('zhouyi', options).map(({ id, label }) => {
    if (result.kind !== 'hexagram') {
      const boundary = !result.items.length ? '本页无可读条目。'
        : id !== 'yili' ? '本页为检索结果，没有完整卦体资料，不据片段立卦。'
          : result.kind === 'wings'
            ? `从《${result.items[0].wing}》${result.items[0].title}起，分篇核对本页${result.items.length}条传文。`
            : `首见${result.items[0].name}的${result.items[0].matches.map(m => m.field).join('、')}，只释本页摘录，不补全文。`;
      return `${label}：${boundary}`;
    }
    const { hexagram: h, eightPalace: p } = result;
    if (id === 'jingfang') {
      const detail = p.lines.map(row => `${zhouyiLineName(h, row.position)}${row.stem}${row.dizhi}${row.wuxing}·${row.liuqin}`);
      return `${label}：${p.palace.name}宫属${p.palace.wuxing}，${p.palaceStage}，世在${p.shiYing.shi}爻、应在${p.shiYing.ying}爻。按本卦宫五行定六亲：${detail.join('、')}。仅列静态纳甲，不以查询时刻定日月。`;
    }
    if (id === 'xiangshu') {
      const figure = getHexagramById(h.id)!;
      const detail = h.yaos.map(({ position }) => {
        const yang = isYangLine(h, position);
        return `${zhouyiLineName(h, position)}${position === 2 || position === 5 ? '得中' : ''}${yang === (position % 2 === 1) ? '当位' : '失位'}`;
      });
      return `${label}：下${figure.lower}上${figure.upper}，${detail.join('、')}。爻位条件不单独定吉凶。`;
    }
    if (result.change) {
      const { primary, secondary } = result.change;
      const anchor = (p: typeof primary) => `${p.source}《${p.name}》${p.label}`;
      return `${label}：先读${anchor(primary)}${secondary ? '，兼读' + anchor(secondary) : ''}，再以本页传文释义，不改变占主次。`;
    }
    const anchors = h.yaos.map(({ position }) => zhouyiLineName(h, position));
    return `${label}：${h.name}卦辞与彖辞相参，大象看行事。按${anchors.join('、')}对读爻辞与小象${h.wenYan ? '，另有文言可参' : ''}。`;
  });
  return lines.length ? '【流派算法口径核验】\n' + lines.join('\n') : '';
}
