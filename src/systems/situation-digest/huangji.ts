import { digestFields } from './fields';
import type { DigestRecord } from './types';

type Name = { name?: string };
type Hexagram = { hexagram?: Name };

export function digestHuangjiJingshi(rec: DigestRecord): string[] {
  const forecast = rec.forecast as { hexagrams?: { annual?: Name & { ganzhi?: string }; decade?: Hexagram;
    sixtyYear?: Hexagram; yun?: Hexagram } } | undefined;
  const h = forecast?.hexagrams;
  if (h?.annual?.name) {
    const additional = [['十年卦', h.decade], ['六十年统卦', h.sixtyYear], ['运卦', h.yun]] as const;
    const suffix = additional.flatMap(([label, item]) => item?.hexagram?.name ? [`、${label}「${item.hexagram.name}」`] : []).join('');
    return digestFields([['周期主线', `值年卦「${h.annual.name}${h.annual.ganzhi ? `·${h.annual.ganzhi}` : ''}」${suffix}。`]]);
  }
  const position = rec.position as Record<'hui' | 'yun' | 'shi', { indexInYuan?: number }> | undefined;
  if (!(position?.hui || position?.yun || position?.shi)) return [];
  const cycles = [['hui', '会'], ['yun', '运'], ['shi', '世']] as const;
  return digestFields([['周期坐标', cycles.map(([key, label]) => `第${position[key]?.indexInYuan ?? '?'}${label}`).join('、') + '。']]);
}

export function digestHuangjiJingshiChart(data: DigestRecord): string[] {
  const chart = (data.chart as DigestRecord | undefined) ?? data;
  const time = chart.dateTimeForecast as { hexagrams?: { daily?: { name?: string }; hourJing?: { name?: string } } } | undefined;
  const sixDay = chart.sixDayCycle as { hexagrams?: { jing?: { name?: string }; daily?: { name?: string }; hourly?: { name?: string } } } | undefined;
  const extra = [
    ['日卦', time?.hexagrams?.daily?.name],
    ['时经卦', time?.hexagrams?.hourJing?.name],
    ['六日经卦', sixDay?.hexagrams?.jing?.name],
    ['当日变卦', sixDay?.hexagrams?.daily?.name],
    ['时变卦', sixDay?.hexagrams?.hourly?.name],
  ];
  return digestHuangjiJingshi(chart).concat(extra.flatMap(([label, name]) => name ? [`${label}「${name}」。`] : []));
}
