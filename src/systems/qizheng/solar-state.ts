import { shortestArcDegrees } from '../astronomy/circle-math';
import { comparisonText } from '../shared/comparison-text';

const FIVE_PLANET_KEYS = new Set(['水', '金', '火', '木', '土']);
const BURN = 3, HIDDEN = 5;

/** 只对五星计算；盘面与各派共用同一个档位，太阳、太阴和四余不套这套判断。 */
export function qizhengSolarState(key: string | null, longitude: number, sunLon?: number) {
  if (!key || !FIVE_PLANET_KEYS.has(key) || sunLon === undefined) return {};
  const sep = shortestArcDegrees(longitude, sunLon);
  const solarState = sep <= BURN ? '伏日焦伤' as const : sep <= HIDDEN ? '伏日' as const : '显明' as const;
  return { sunSeparationDeg: sep, solarState };
}

export type QizhengSolarState = ReturnType<typeof qizhengSolarState>;

export function solarContactLabel(star: QizhengSolarState) {
  return star.solarState === '伏日焦伤' ? '伏日焦伤' : star.solarState === '伏日' ? '近伏日' : '';
}

export function solarContactText(star: QizhengSolarState, digits = 2, style: 'concise' | 'natal' = 'concise') {
  const label = style === 'natal' && star.solarState === '伏日焦伤' ? '太阳伏日/焦伤' : solarContactLabel(star);
  if (!label || star.sunSeparationDeg === undefined) return '';
  return `${label}(${comparisonText(star.sunSeparationDeg, digits, 0, BURN, HIDDEN)}°)`;
}
