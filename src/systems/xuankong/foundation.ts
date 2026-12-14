import { inputError } from '../../core/domain-error-base';
import tables from './foundation-data.json';
import { getSolarTermBoundary, yearsAtBoundary } from '../calendar';
import { resolveCivilDayWindow } from '../shared/civil-time';
import { signedLongitudeOffset } from '../astronomy/circle-math';
import { describeMountain, mountains, mountainAtGong, mountainTrigram, SHORT_TRIGRAM_DIRECTION, TRIGRAM_BY_GONG, type measureSitDirection } from '../compass';
import { HOUTIAN_TRIGRAM_NUMBERS as trigramGong } from '../trigrams';
import {
  detectXuankongCombinations,
  type PalaceKey,
  type XuankongPalaceResult,
} from './combinations';

export const LUOSHU_GRID_ORDER = [4, 9, 2, 3, 5, 7, 8, 1, 6] as const;
export const TRIGRAM_BY_EARTH: Record<number, string> = { ...TRIGRAM_BY_GONG, 5: '中' };
export const LUOSHU_DIR_BY_EARTH: Record<number, string> = Object.fromEntries(
  Object.entries(TRIGRAM_BY_EARTH).map(([earth, name]) => [earth, name === '中' ? '中' : SHORT_TRIGRAM_DIRECTION[name]]),
);
const PALACE_KEYS: readonly PalaceKey[] = ['kan', 'kun', 'zhen', 'xun', 'center', 'qian', 'dui', 'gen', 'li'];
const PALACE_DEFS = LUOSHU_GRID_ORDER.map((earth, i) => ({
  key: PALACE_KEYS[earth - 1], name: TRIGRAM_BY_EARTH[earth], direction: LUOSHU_DIR_BY_EARTH[earth], earth,
  row: Math.floor(i / 3) as 0 | 1 | 2, col: (i % 3) as 0 | 1 | 2,
}));

// 《沈氏玄空学》卷一〈论起星·挨星口诀〉。五组依次为贪狼、巨门、武曲、破军、右弼。
// 武曲一组原文有“连戌”，右弼只有四山。二十四山中十三山实际换星，十一山保留原星。
const substituteGroups = tables.substituteGroups as unknown as readonly (readonly [string, number])[];
const MIN_CONSTRUCTION_YEAR = 1800;
const MAX_CONSTRUCTION_YEAR = 2200;
const forwardMountains = tables.forwardMountains;
type Direction = '顺飞' | '逆飞';

export function mountainFlightDirection(mountain: string): Direction {
  return forwardMountains.includes(mountain) ? '顺飞' : '逆飞';
}

type FocusChart = {
  period: { yun: number };
  sitMountain: string;
  facingMountain: string;
  palaces: readonly (Pick<XuankongPalaceResult, 'name' | 'mountain' | 'water'> & { yearStar?: number })[];
};

export function selectPalaceFocusStars(charts: readonly FocusChart[], method: 'xuankong' | 'residential') {
  const stars = new Set<number>();
  const includeYearEvidence = method === 'xuankong';
  for (const { period, sitMountain, facingMountain, palaces } of charts) {
    stars.add(period.yun);
    const axes = [mountainTrigram(sitMountain), mountainTrigram(facingMountain)];
    for (const { name, mountain, water, yearStar } of palaces) {
      if (axes.includes(name)) {
        stars.add(mountain).add(water);
        if (includeYearEvidence && typeof yearStar === 'number') stars.add(yearStar);
      } else if ([mountain, water, yearStar].includes(5)) {
        stars.add(5);
      } else if (includeYearEvidence && period.yun !== 2 && [mountain, water, yearStar].includes(2)) {
        stars.add(2);
      }
    }
  }
  return [...stars].slice(0, includeYearEvidence ? 5 : 4);
}

/** 按洛书宫序飞布，数组索引 0–8 分别对应一至九宫。 */
export function flyStars(center: number, direction: Direction) {
  if (!Number.isInteger(center) || center < 1 || center > 9 || !['顺飞', '逆飞'].includes(direction)) {
    throw new Error('飞星须提供 1 至 9 的入中星与明确顺逆。');
  }
  const result = Array<number>(9);
  const order = [5, 6, 7, 8, 9, 1, 2, 3, 4];
  order.forEach((gong, index) => {
    result[gong - 1] = ((center - 1 + (direction === '顺飞' ? index : -index) + 18) % 9) + 1;
  });
  return result;
}

function assertConstructionYear(year: number) {
  if (!Number.isInteger(year) || year < MIN_CONSTRUCTION_YEAR || year > MAX_CONSTRUCTION_YEAR) {
    throw inputError('建造或起运年份须在 1800 至 2200 之间。', 'construction.year');
  }
}

/** 按 1864 年一运的二十年周期；交运首年只给年份时保留交界双候选标记。 */
export function resolvePeriod(year: number) {
  assertConstructionYear(year);
  return xuankongPeriod(year);
}

export function xuankongCycleIndex(year: number) {
  return Math.floor((year - 1864) / 20);
}

/** 立春前的最早公历输入可落入上一节气年。 */
export function resolveEffectivePeriod(year: number) {
  if (!Number.isInteger(year) || year < MIN_CONSTRUCTION_YEAR - 1 || year > MAX_CONSTRUCTION_YEAR) {
    throw inputError('有效节气年份超出建造或起运支持范围。', 'construction.year');
  }
  return xuankongPeriod(year);
}

/** 年盘与建造分开约束输入范围，运序及起止年同源。 */
export function xuankongPeriod(year: number) {
  const elapsed = xuankongCycleIndex(year);
  const yun = ((elapsed % 9) + 9) % 9 + 1;
  const startYear = 1864 + elapsed * 20;
  return {
    year,
    yun,
    yuan: yun <= 3 ? '上元' as const : yun <= 6 ? '中元' as const : '下元' as const,
    startYear,
    endYear: startYear + 19,
    boundaryUncertain: year === startYear,
  };
}

function resolveMountainLeg(mountain: string, originalCenterStar: number) {
  const index = mountains.indexOf(mountain);
  if (index < 0) throw inputError('坐向须为二十四山。', 'orientation');
  const yuan = (index + 1) % 3;
  const referenceMountain = originalCenterStar === 5 ? mountain : mountainAtGong(originalCenterStar, yuan);
  if (!referenceMountain) throw new Error('无法确定飞星参考山。');
  return { referenceMountain, direction: mountainFlightDirection(referenceMountain) };
}

const yuanDragons = ['地元龙', '天元龙', '人元龙'] as const;

function replacementLeg(mountain: string, sourcePalace: number, originalCenterStar: number, leg: ReturnType<typeof resolveMountainLeg>) {
  const { referenceMountain, direction } = leg;
  // 宁波府基例以原星本宫同元之山定顺逆，替后仍沿用。五黄无元旦卦宫，依本山阴阳飞五。
  const replacementStar = originalCenterStar === 5
    ? 5
    : substituteGroups.find(([group]) => group.includes(referenceMountain))?.[1];
  if (!replacementStar) throw new Error('无法确定替星。');
  return {
    sourcePalace,
    yuanDragon: yuanDragons[(mountains.indexOf(mountain) + 1) % 3],
    originalCenterStar,
    referenceMountain,
    replacementStar,
    direction,
    reason: originalCenterStar === 5 ? '五黄仍入中' as const
      : replacementStar === originalCenterStar ? '同星无需替换' as const : '依口诀替星' as const,
  };
}

function classify(yun: number, sit: number, facing: number, shan: number[], xiang: number[]) {
  if (shan[sit - 1] === yun && xiang[facing - 1] === yun) return '旺山旺向';
  if (shan[facing - 1] === yun && xiang[sit - 1] === yun) return '上山下水';
  if (shan[facing - 1] === yun && xiang[facing - 1] === yun) return '双星到向';
  if (shan[sit - 1] === yun && xiang[sit - 1] === yun) return '双星到坐';
  return '替卦未成四正局';
}

/** 按立春切分 1800–2200 年建造/起运年份候选（东八区基准，跨立春保留双候选）。 */
export function solarTermYearCandidates(input: { year: number; month: number; day: number; timezone?: number }) {
  assertConstructionYear(input.year);
  const timezone = input.timezone ?? 8;
  const boundary = getSolarTermBoundary(input.year, 3).utcTimestamp;
  const { startUtcMs, endUtcMs } = resolveCivilDayWindow({ year: input.year, month: input.month, day: input.day, timezone });
  const years = yearsAtBoundary(input.year, startUtcMs, endUtcMs, boundary);
  return { years, status: years.length > 1 ? '交界双候选' as const : '已核定' as const };
}

type Measurement = ReturnType<typeof measureSitDirection>;

function resolveSubstituteSide(sitMountain: string, measurement?: Measurement | null) {
  if (!measurement || measurement.primary.mountain !== sitMountain) return undefined;
  const { correctedDegree, primary, input, jianXiang } = measurement;
  const offset = signedLongitudeOffset(correctedDegree, primary.centerDegree);
  if (!offset) return undefined;
  const step = Math.sign(offset);
  const sittingNeighbor = mountains[(primary.index + step + 24) % 24];
  const facingNeighbor = describeMountain(sittingNeighbor).facingMountain;
  return {
    sittingNeighbor, facingNeighbor, offsetDegrees: offset, uncertaintyDegrees: input.uncertaintyDegrees,
    crossesTrigram: measurement.houseGuas.length > 1,
    adjacentTrigramDiffers: mountainTrigram(sittingNeighbor) !== mountainTrigram(sitMountain),
    mixesPolarity: mountainFlightDirection(sittingNeighbor) !== mountainFlightDirection(sitMountain),
    verified: input.northReference !== 'unspecified' && jianXiang.whollyWithinSubstituteBand && measurement.candidates.length === 1,
  };
}

/** 按已确定的坐山计算下卦或替卦；兼向例外按测量所偏的一侧核定。 */
export function calculateXuanKongPlate(year: number, sitMountain: string, mode: '下卦' | '替卦', evaluationYun?: number, measurement?: Measurement | null) {
  const period = resolveEffectivePeriod(year);
  const index = mountains.indexOf(sitMountain);
  if (index < 0 || !['下卦', '替卦'].includes(mode)) throw inputError('须提供有效二十四坐山及起法。', 'orientation');
  const { facingMountain, houseGua } = describeMountain(sitMountain);
  const sitGong = trigramGong[houseGua];
  const facingGong = trigramGong[mountainTrigram(facingMountain)];
  const yun = flyStars(period.yun, '顺飞');
  const mountainStar = yun[sitGong - 1];
  const facingStar = yun[facingGong - 1];
  const mountainLeg = resolveMountainLeg(sitMountain, mountainStar);
  const facingLeg = resolveMountainLeg(facingMountain, facingStar);
  const replacement = mode === '替卦'
    ? {
        mountain: replacementLeg(sitMountain, sitGong, mountainStar, mountainLeg),
        facing: replacementLeg(facingMountain, facingGong, facingStar, facingLeg),
      }
    : undefined;
  const shan = flyStars(replacement?.mountain.replacementStar ?? mountainStar, mountainLeg.direction);
  const xiang = flyStars(replacement?.facing.replacementStar ?? facingStar, facingLeg.direction);

  const replacementApplied = Boolean(
    replacement && (
      replacement.mountain.originalCenterStar !== replacement.mountain.replacementStar ||
      replacement.facing.originalCenterStar !== replacement.facing.replacementStar
    ),
  );
  const plateFormation = classify(period.yun, sitGong, facingGong, shan, xiang);
  // 《沈氏玄空学》卷一蔡金台案：沿用原星的到山到向，须再核实际兼出卦或阴阳互兼。
  const conditionalExample = replacement && plateFormation === '旺山旺向' && !replacementApplied
    && ((period.yun === 4 && '甲庚'.includes(sitMountain)) || (period.yun === 8 && '丑未'.includes(sitMountain)));
  const substituteSide = conditionalExample ? resolveSubstituteSide(sitMountain, measurement) : undefined;
  const downgraded = substituteSide?.verified && (substituteSide.adjacentTrigramDiffers || substituteSide.mixesPolarity);
  const formation = downgraded ? '替卦到山到向未成旺局' : plateFormation;
  const substituteLimitation = !conditionalExample ? undefined : !substituteSide?.verified
    ? '沿用原星，盘面到山到向。实际兼向邻山及测量误差待核，暂不裁定兼向例外。'
    : `沿用原星，坐兼${substituteSide.sittingNeighbor}、向兼${substituteSide.facingNeighbor}。${substituteSide.adjacentTrigramDiffers ? '所偏邻山跨卦。' : '所偏邻山同卦。'}${substituteSide.mixesPolarity ? '所兼阴阳相异。' : '所兼阴阳相同。'}测量误差完整落在本山兼向带。`;

  const palaceGrid: XuankongPalaceResult[] = PALACE_DEFS.map((def) => ({
    ...def,
    period: yun[def.earth - 1],
    mountain: shan[def.earth - 1],
    water: xiang[def.earth - 1],
  }));
  const palaces = [...palaceGrid].sort((a, b) => a.earth - b.earth);
  const facingPalace = PALACE_KEYS[facingGong - 1];
  const sittingPalace = PALACE_KEYS[sitGong - 1];
  const formationEvidence = {
    plateFormation,
    period: period.yun,
    sitting: { palace: sittingPalace, mountain: shan[sitGong - 1], water: xiang[sitGong - 1] },
    facing: { palace: facingPalace, mountain: shan[facingGong - 1], water: xiang[facingGong - 1] },
    ...(substituteSide ? { substituteSide } : {}),
    ...(substituteLimitation ? { limitation: substituteLimitation } : {}),
  };
  const combinations = detectXuankongCombinations(
    period.yun,
    plateFormation,
    facingPalace,
    palaces,
    evaluationYun ?? period.yun,
  );

  return {
    period,
    sitMountain,
    facingMountain,
    mode,
    plates: { yun, shan, xiang },
    formation,
    formationEvidence,
    replacement,
    replacementApplied,
    palaces,
    combinations,
    arrival: {
      shanToMountain: shan[sitGong - 1] === period.yun,
      xiangToFacing: xiang[facingGong - 1] === period.yun,
    },
    limitation: '替卦须由调用方核定兼向；山向盘与格局为传统计算结果，不包含形峦或现实结果。',
  };
}
