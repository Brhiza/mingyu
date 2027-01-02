import { inputError } from '../core/domain-error-base';
import { normalizeDegrees as normalize, shortestArcDegrees as distance } from './astronomy/circle-math';
import { HOUTIAN_TRIGRAM_NUMBERS } from './trigrams';
/** 正北 0°、顺时针的二十四山；各山中心间隔 15°。 */
export const mountains = [...'子癸丑艮寅甲卯乙辰巽巳丙午丁未坤申庚酉辛戌乾亥壬'] as readonly string[];
export const trigrams = [...'坎艮震巽离坤兑乾'] as readonly string[];
export const CLOCKWISE_GONGS = trigrams.map(name => HOUTIAN_TRIGRAM_NUMBERS[name]);
export const TRIGRAM_BY_GONG: Readonly<Record<number, string>> = Object.fromEntries(
  trigrams.map((name, i) => [CLOCKWISE_GONGS[i], name]),
);
export const TRIGRAM_DIRECTION: Readonly<Record<string, string>> = Object.fromEntries(
  trigrams.map((name, i) => [name, ['正北', '东北', '正东', '东南', '正南', '西南', '正西', '西北'][i]]),
);
export const SHORT_TRIGRAM_DIRECTION: Readonly<Record<string, string>> = Object.fromEntries(
  trigrams.map(name => [name, TRIGRAM_DIRECTION[name].replace(/^正/u, '')]),
);

/** 每宫三山按地、天、人元龙排列，坎宫从壬山起。五黄不自带坐山。 */
export function mountainAtGong(gong: number, yuan: number) {
  const ring = CLOCKWISE_GONGS.indexOf(gong);
  return ring < 0 ? undefined : mountains[(ring * 3 + yuan + 23) % 24];
}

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

function assertDegree(degree: number) {
  if (!Number.isFinite(degree) || degree < 0 || degree > 360) throw inputError('罗盘度数须在 0 至 360 度之间。');
}

/** 到指定山的扇区距离。山界处对两侧均为零。 */
export function mountainSectorDistance(degree: number, index: number) {
  return Math.max(0, distance(degree, index * 15) - 7.5);
}

const isEastGroupGua = (gua: string) => '坎离震巽'.includes(gua);

/** 计算坐山度数相对顺/逆时针最近山界、八卦界及东西四宅翻转界的精确角距。 */
export function measureBoundaryMargins(degree: number) {
  const { degree: deg, index, mountain, startDegree, endDegree } = mountainAt(degree);
  const currentGua = mountainTrigram(mountain);
  const currentEast = isEastGroupGua(currentGua);
  const ccwBoundaryDelta = normalize(deg - startDegree);
  const cwBoundaryDelta = normalize(endDegree - deg);
  const findFirst = (dir: -1 | 1, pred: (gua: string) => boolean) => {
    for (let step = 1; step <= 12; step++) {
      const nextIdx = (index + dir * step + 24) % 24;
      const nextMountain = mountains[nextIdx]!;
      const nextGua = mountainTrigram(nextMountain);
      if (pred(nextGua)) {
        const base = dir === -1 ? ccwBoundaryDelta : cwBoundaryDelta;
        return {
          mountain: nextMountain,
          gua: nextGua,
          group: (isEastGroupGua(nextGua) ? '东四' : '西四') as '东四' | '西四',
          degrees: Number((base + (step - 1) * 15).toFixed(2)),
        };
      }
    }
    return null;
  };
  const ccwMountain = mountains[(index + 23) % 24]!;
  const cwMountain = mountains[(index + 1) % 24]!;
  const ccwGua = mountainTrigram(ccwMountain);
  const cwGua = mountainTrigram(cwMountain);
  const ccwGuaFlip = findFirst(-1, (g) => g !== currentGua);
  const cwGuaFlip = findFirst(1, (g) => g !== currentGua);
  const ccwGroupFlip = findFirst(-1, (g) => isEastGroupGua(g) !== currentEast);
  const cwGroupFlip = findFirst(1, (g) => isEastGroupGua(g) !== currentEast);
  return {
    degree: deg,
    currentMountain: mountain,
    currentGua,
    currentGroup: (currentEast ? '东四' : '西四') as '东四' | '西四',
    ccwMountain,
    ccwGua,
    ccwDeg: Number(ccwBoundaryDelta.toFixed(2)),
    cwMountain,
    cwGua,
    cwDeg: Number(cwBoundaryDelta.toFixed(2)),
    ccwGuaFlipDeg: ccwGuaFlip?.degrees ?? null,
    ccwGuaFlip,
    cwGuaFlipDeg: cwGuaFlip?.degrees ?? null,
    cwGuaFlip,
    ccwGroupFlipDeg: ccwGroupFlip?.degrees ?? null,
    ccwGroupFlip,
    cwGroupFlipDeg: cwGroupFlip?.degrees ?? null,
    cwGroupFlip,
  };
}

export const degreeToSitting = (degree: number, reading?: string) => {
  assertDegree(degree);
  return normalize(reading === 'facing' ? degree + 180 : degree);
};
export function mountainAt(degree: number) {
  assertDegree(degree);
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
  assertDegree(degree);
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
  const candidates = mountains.flatMap((sitMountain, index) => mountainSectorDistance(corrected, index) <= uncertainty + epsilon
    ? [{ ...describeMountain(sitMountain), isCenterReading: index === primary.index }] : []);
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

/** 保留向首的原始读数，避免把已转过 180° 的坐山误标为输入。 */
export function formatSitMeasurement(
  raw: { reading: 'sit' | 'facing' | 'door-to-interior'; degree: number },
  measurement: ReturnType<typeof measureSitDirection>,
) {
  const source = raw.reading === 'facing' ? '住宅朝向' : raw.reading === 'sit' ? '住宅坐山' : '大门朝屋内';
  const { northReference, magneticDeclinationDegrees, uncertaintyDegrees } = measurement.input;
  const reference = northReference === 'magnetic' ? `磁北基准，磁偏角${magneticDeclinationDegrees}°`
    : northReference === 'true' ? '真北基准' : '未指定北向基准';
  return `原始读数${raw.degree}°，来源${source}；${reference}；修正后坐山${measurement.correctedDegree}°；误差±${uncertaintyDegrees}°；${measurement.stability}。`;
}
