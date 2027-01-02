import { analyzeRunesAettsAndTension, NON_REVERSIBLE_RUNE_IDS } from '../runes-meta';
import { evaluateSchoolRules, signals } from './shared';

export function evaluateRunesSchoolAlgorithms(
  data: {
    spreadNameZh: string;
    allowReversed: boolean;
    orientationMode?: 'modern-reversal' | 'historical-upright';
    drawn: Array<{
      positionName: string;
      reversed: boolean;
      rune: { nameOldNorse: string; symbol: string; aett: 'freyr' | 'heimdall' | 'tyr'; elementZh: string; reversible: boolean };
    }>;
  },
  schools: readonly ('elder-futhark' | 'aettir')[] | undefined,
) {
  if (!schools?.length) return [];
  const { aettCounts, aettSummary: majority, elementCounts, reversed: reversedCount, symmetric: symmetricCount, interactions } = analyzeRunesAettsAndTension(data.drawn);
  const interactionLine = interactions.length ? `元素与光火交互：${interactions.join('；')}` : '';
  const spreadSummary = `${data.spreadNameZh}（${data.drawn.map((d) => `${d.positionName}:${d.rune.symbol}${d.rune.nameOldNorse}·${d.rune.reversible ? d.reversed ? '逆位' : '正位' : '对称正向'}`).join(' / ')}）`;
  const orientationSummary = data.allowReversed
    ? `现代正逆位模式（当前逆位 ${reversedCount} 枚；${NON_REVERSIBLE_RUNE_IDS.size} 枚几何对称符强制正向）`
    : data.orientationMode === 'historical-upright'
      ? '历史抛撒/仅正位模式（无单符逆位，依古符诗双刃语义参断）'
      : '仅正位模式（本次未启用逆位）';
  const symmetricSummary = `含几何对称无逆位符 ${symmetricCount}/${data.drawn.length} 枚；使用 24 符，不含空白符`;
  const aettSummary = `三埃特重心：弗雷(物质创造)${aettCounts.freyr} / 海姆达尔(宿命淬炼)${aettCounts.heimdall} / 提尔(群体秩序)${aettCounts.tyr}`;
  const elementSummary = `自然元素：${Object.entries(elementCounts).map(([k, v]) => `${k}×${v}`).join('、')}`;

  return evaluateSchoolRules('runes', schools, 'elder-futhark', {
    'elder-futhark': () => ({ spreadSummary, orientationSummary, symmetricSummary, extra: signals(interactionLine) }),
    aettir: () => ({ aettSummary, elementSummary, orientationSummary, extra: signals(majority, interactionLine) }),
  });
}
