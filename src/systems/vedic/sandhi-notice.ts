import type { VedicData } from '../vedic';
import { comparisonText } from '../shared/comparison-text';
import { MANGALIK_SEVERITY_LABELS } from './dosha';

/** 主盘与第二人独立取本人的已算邻秒，展示时不再推算宫位或外推行星。 */
export function formatSandhiNotice({ lagna, sandhi, doshas }: Pick<VedicData, 'lagna' | 'sandhi' | 'doshas'>) {
  if (!sandhi) return '';
  const { neighbor, boundary, marginDeg } = sandhi;
  const margin = comparisonText(marginDeg, 2, 0, 1);
  const intro = `上升处${boundary === 'start' ? '初度' : '末度'}Rashi Sandhi，距座界${margin}°`;
  if (!neighbor) return `${intro}。星历范围内前后各12小时未核到有效换座整秒，须核实出生时刻。`;
  const { deltaSeconds, signZh, d9SignZh, manglik, previousFirstHouse } = neighbor;
  const shift = `${deltaSeconds < 0 ? '提前' : '推迟'}${Math.abs(deltaSeconds)}秒`;
  const oldLevel = MANGALIK_SEVERITY_LABELS[doshas.manglik.effectiveSeverity];
  const newLevel = MANGALIK_SEVERITY_LABELS[manglik.effectiveSeverity];
  const planets = previousFirstHouse.map(({ planet, house }) => `${planet}第${house}宫`).join('、');
  return `${intro}。${neighbor.axisFlip ? '高纬上升轴翻转' : '换座'}首个整秒（${shift}，${neighbor.instant}）对照：上升${signZh}，D9上升${lagna.d9SignZh}→${d9SignZh}`
    + (planets ? `，原1宫星落${planets}` : '')
    + (oldLevel === newLevel ? '' : `，火位解救后等级${oldLevel}→${newLevel}`) + '。仅作出生校时对照。';
}
