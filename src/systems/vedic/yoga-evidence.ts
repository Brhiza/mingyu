import { shortestArcDegrees } from '../astronomy/circle-math';

export const DEEP_COMBUSTION_DEG = 3;
export const MILD_COMBUSTION_DEG = 5;

function level(sep: number) {
  return sep <= DEEP_COMBUSTION_DEG ? 'deep' : sep > MILD_COMBUSTION_DEG ? 'mild' : 'normal';
}

/** 日灼成立由星体、顺逆及各自容许度决定。这里只对距日角度分级。 */
export function classifyVedicCombustion(planetLon: number, sunLon: number, digits = 1) {
  const sep = shortestArcDegrees(planetLon, sunLon);
  const tier = level(sep);
  let degrees = sep.toFixed(digits);
  // 例如 5.01° 不得显示为 5.0° > 5°。
  for (let precision = digits + 1; level(Number(degrees)) !== tier; precision++) {
    if (precision > 8) { degrees = String(sep); break; }
    degrees = sep.toFixed(precision);
  }
  return {
    isDeep: tier === 'deep', isMild: tier === 'mild', degrees,
    mildEvidence: tier === 'mild' ? `${degrees}°>${MILD_COMBUSTION_DEG}°` : '',
  };
}

/** 摘要和分项按结构化反证取舍，不能从解读文字猜格局。 */
export function isVedicYogaAffliction(item: { code?: string }) {
  return item.code === 'combustion' || item.code === 'deep_combustion' || item.code === 'debilitation'
    || item.code === 'node_conjunction' || item.code === 'navamsha_debilitation'
    || item.code === 'afflicted_rescuer' || item.code === 'vargottama_debilitation';
}
