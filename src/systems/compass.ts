import { inputError } from '../core/domain-error-base';
import { normalizeDegrees as normalizeDeg, shortestArcDegrees } from './astronomy/circle-math';
/** 正北 0°、顺时针的二十四山；各山中心间隔 15°。 */
export const mountains = [...'子癸丑艮寅甲卯乙辰巽巳丙午丁未坤申庚酉辛戌乾亥壬'] as readonly string[];
export const trigrams = [...'坎艮震巽离坤兑乾'] as readonly string[];
const normalize = (degree: number) => normalizeDeg(degree);
const distance = (a: number, b: number) => shortestArcDegrees(a, b);

export function mountainTrigram(mountain: string) {
  const index = mountains.indexOf(mountain);
  if (index < 0) throw inputError('坐山须为二十四山之一。');
  return trigrams[Math.floor(((index + 1) % 24) / 3)];
}

export function describeMountain(sitMountain: string) {
  const houseGua = mountainTrigram(sitMountain);
  const facingMountain = mountains[(mountains.indexOf(sitMountain) + 12) % 24];
  return { sitMountain, facingMountain, houseGua };
}

export const degreeToSitting = (degree: number, reading?: string) => {
  if (!Number.isFinite(degree) || degree < 0 || degree > 360) throw inputError('罗盘度数须在 0 至 360 度之间。');
  return reading === 'facing' ? normalize(degree + 180) : normalize(degree);
};
export function mountainAt(degree: number) {
  if (!Number.isFinite(degree) || degree < 0 || degree > 360) throw inputError('罗盘度数须在 0 至 360 度之间。');
  const normalized = normalize(degree), index = Math.floor(normalize(normalized + 7.5) / 15);
  const startDegree = normalize(index * 15 - 7.5), endDegree = normalize(index * 15 + 7.5);
  const nearLow = distance(normalized, startDegree) < 1e-10;
  const nearHigh = !nearLow && distance(normalized, endDegree) < 1e-10;
  const isBoundary = nearLow || nearHigh;
  const boundaryMountains = nearHigh
    ? [mountains[index], mountains[(index + 1) % 24]]
    : [mountains[(index + 23) % 24], mountains[index]];
  return { degree: normalized, mountain: mountains[index], index, centerDegree: index * 15,
    startDegree, endDegree, isBoundary,
    ...(isBoundary ? { boundaryMountains } : {}) };
}

/** 角度以坐山方向输入；测量误差范围含端点，恰在分界时保留两侧。 */
export function measureSitDirection(input: { degree: number; northReference?: 'unspecified' | 'true' | 'magnetic'; magneticDeclinationDegrees?: number; uncertaintyDegrees?: number }) {
  const { degree } = input, reference = input.northReference ?? 'unspecified', declination = input.magneticDeclinationDegrees, uncertainty = input.uncertaintyDegrees ?? 0;
  if (!Number.isFinite(degree) || degree < 0 || degree > 360) throw inputError('罗盘度数须在 0 至 360 度之间。');
  if (!['unspecified', 'true', 'magnetic'].includes(reference)) throw inputError('北向基准无效。');
  if (!Number.isFinite(uncertainty) || uncertainty < 0 || uncertainty > 45) throw inputError('测量误差须在 0 至 45 度之间。');
  if (reference === 'magnetic' ? declination === undefined || !Number.isFinite(declination) || Math.abs(declination) > 30 : declination !== undefined) throw inputError('仅磁北读数须提供 -30 至 30 度的磁偏角。');
  const corrected = normalize(degree + (declination ?? 0));
  const primary = mountainAt(corrected);
  const delta = distance(corrected, primary.centerDegree);
  const minDeviation = Math.max(0, delta - uncertainty), maxDeviation = delta + uncertainty;
  const epsilon = 1e-10;
  const jianXiang = {
    reachesOuterBand: maxDeviation >= 6 - epsilon,
    extendsBeyondLowerPlate: maxDeviation > 4.5 + epsilon,
    whollyWithinSubstituteBand: minDeviation > 4.5 + epsilon && maxDeviation < 7.5 - epsilon,
  };
  const TRIGRAM_BOUNDARIES = [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5];
  const minTrigramDist = Math.min(...TRIGRAM_BOUNDARIES.map((b) => distance(corrected, b)));
  const nearTrigramBoundary = minTrigramDist <= uncertainty + 3 + epsilon;
  const jianXiangWarning = jianXiang.reachesOuterBand
    ? (nearTrigramBoundary
        ? '读数或误差范围偏离山中线至少 6° 且逼近八卦界线（兼向或跨卦大空亡边缘，建议实地复测核定）。'
        : '读数或误差范围偏离山中线至少 6°，逼近同卦二十四山 7.5° 分界（骑缝小空亡边缘，距八卦界线较远不涉大空亡，建议实地复测）。')
    : jianXiang.extendsBeyondLowerPlate
      ? '读数或误差范围偏离山中线超过 4.5°（常规下卦界外，部分玄空流派按兼向替卦起星论，请结合实地核定）。'
      : undefined;
  const candidates = mountains.flatMap((sitMountain, index) => distance(corrected, index * 15) <= uncertainty + 7.5 + 1e-10 ? [{ sitMountain, facingMountain: mountains[(index + 12) % 24], houseGua: mountainTrigram(sitMountain), isCenterReading: index === primary.index }] : []);
  const houseGuas = [...new Set(candidates.map((item) => item.houseGua))];
  return { input: { degree, northReference: reference, magneticDeclinationDegrees: declination ?? null, uncertaintyDegrees: uncertainty },
    correctedDegree: corrected, primary, candidates, houseGuas, jianXiang,
    stability: houseGuas.length > 1 ? '宅卦不稳定' : candidates.length > 1 ? '山向边界敏感' : '稳定',
    warnings: [
      ...(reference === 'unspecified' ? ['北向基准未声明，须核对是否需要磁偏角修正。'] : []),
      ...(candidates.length > 1 ? ['测量范围涉及多个坐山，应并列核对。'] : []),
      ...(jianXiangWarning ? [jianXiangWarning] : []),
    ] };

}

