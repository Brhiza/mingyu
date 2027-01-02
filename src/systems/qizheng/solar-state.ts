import { shortestArcDegrees } from '../astronomy/circle-math';
import { comparisonText } from '../shared/comparison-text';

// 按星分设焦伤核心距度（3°）与传统伏日/伏见隐没距度（近现代与《授时历》折衷：水金10°、木11°、土15°、火17°）。
export const QIZHENG_SOLAR_ORBS: Readonly<Record<string, { burn: number; hidden: number }>> = {
  水: { burn: 3, hidden: 10 },
  金: { burn: 3, hidden: 10 },
  火: { burn: 3, hidden: 17 },
  木: { burn: 3, hidden: 11 },
  土: { burn: 3, hidden: 15 },
};

/** 只对五星计算；盘面与各派共用同一个按星距度档位，太阳、太阴和四余不套这套判断。 */
export function qizhengSolarState(key: string | null, longitude: number, sunLon?: number) {
  const thresholds = key ? QIZHENG_SOLAR_ORBS[key] : undefined;
  if (!thresholds || sunLon === undefined) return {};
  const sep = shortestArcDegrees(longitude, sunLon);
  const solarState = sep <= thresholds.burn ? '伏日焦伤' as const : sep <= thresholds.hidden ? '伏日' as const : '显明' as const;
  return { sunSeparationDeg: sep, solarState, solarKey: key! };
}

export type QizhengSolarState = ReturnType<typeof qizhengSolarState>;

export function solarContactLabel(star: QizhengSolarState) {
  return star.solarState === '伏日焦伤' ? '伏日焦伤' : star.solarState === '伏日' ? '近伏日' : '';
}

export function solarContactText(star: QizhengSolarState, digits = 2, style: 'concise' | 'natal' = 'concise') {
  const label = style === 'natal' && star.solarState === '伏日焦伤' ? '太阳伏日/焦伤' : solarContactLabel(star);
  if (!label || star.sunSeparationDeg === undefined) return '';
  const thresholds = (star.solarKey && QIZHENG_SOLAR_ORBS[star.solarKey]) || { burn: 3, hidden: 10 };
  return `${label}(${comparisonText(star.sunSeparationDeg, digits, 0, thresholds.burn, thresholds.hidden)}°)`;
}
