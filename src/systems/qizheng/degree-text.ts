import { comparisonText } from '../shared/comparison-text';
import type { DingDuContact } from './tradition';

/** 五星的留态同时保留速度方向。罗计真交点局部顺行与五星顺行分开。 */
export function qizhengMotionText(star: { name?: unknown; retrograde?: unknown; motionState?: unknown }, detailed = false) {
  if (star.retrograde === undefined) return '';
  if (star.motionState === '留') return star.retrograde ? '逆留' : '顺留';
  if (star.retrograde) return detailed ? '逆行' : '逆';
  if (typeof star.name === 'string' && /^(罗睺|计都)/u.test(star.name)) {
    return detailed ? '常逆（真交点瞬时微顺）' : '瞬微顺';
  }
  if (star.motionState === '疾' || star.motionState === '迟') {
    return detailed ? `顺行(${star.motionState})` : star.motionState;
  }
  return detailed ? '顺行' : star.motionState === '顺' ? '顺' : '';
}

/** 紧密分档、顶度的 1° / 3° 分界，以及非零偏差均不可被展示精度抹去。 */
export function aspectOrbText(orb: number, allowed: number | undefined, digits = 2) {
  const cuts = allowed ? [allowed / 3, 2 * allowed / 3, allowed] : [];
  return String(Number(comparisonText(orb, digits, 0, 3, ...cuts)));
}

export function dingDuOrbText(hit: DingDuContact) {
  return comparisonText(hit.orbDeg, 2, 0, 1, 3);
}

const polarityLabel = { afflicting: '伤克', supportive: '助益', neutral: '中性' } as const;
export function dingDuText(hit: DingDuContact) {
  return `${hit.star}${hit.tightness === 'exact' ? '紧贴(≤1°)' : '近度(≤3°)'}${hit.targetLabel}(${dingDuOrbText(hit)}°·对命${hit.relationToMingZhu}/对度${hit.relationToDuZhu}·${polarityLabel[hit.polarity]})`;
}
