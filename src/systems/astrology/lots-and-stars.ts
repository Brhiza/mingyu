import { lotPair } from './lot-pair';
import { normalizeDegrees, shortestArcDegrees, zodiacSignIndex } from '../astronomy/circle-math';
import { fixedStarAt } from './ephemeris';
import { WESTERN_SIGNS_ZH } from './constants';
import { houseAt } from './geometry';

export const FIXED_STAR_RULE = '经典恒星（J2000黄经纬转至当日，含岁差、章动、周年光行差及太阳引力偏折，未计自行和视差）';

export interface ClassicalFixedStarDef {
  id: 'regulus' | 'aldebaran' | 'antares' | 'fomalhaut' | 'spica' | 'algol';
  nameEn: string;
  nameZh: string;
  j2000Longitude: number;
  j2000Latitude: number;
  magnitude: number;
  maxOrbDeg: number;
  natureZh: string;
}

/** 六颗经典恒星 J2000.0 回归黄道坐标（HYG v4.1 / Caelus 基准）。 */
export const CLASSICAL_FIXED_STARS: readonly ClassicalFixedStarDef[] = [
  { id: 'regulus', nameEn: 'Regulus', nameZh: '轩辕十四', j2000Longitude: 149.829048, j2000Latitude: 0.4648, magnitude: 1.36, maxOrbDeg: 1.5, natureZh: '皇室星·狮心王星（尊荣权柄，忌傲慢失度）' },
  { id: 'aldebaran', nameEn: 'Aldebaran', nameZh: '毕宿五', j2000Longitude: 69.790315, j2000Latitude: -5.4676, magnitude: 0.87, maxOrbDeg: 1.5, natureZh: '皇室星·东天门（诚实果敢主显贵，忌违誓）' },
  { id: 'antares', nameEn: 'Antares', nameZh: '心宿二', j2000Longitude: 249.753436, j2000Latitude: -4.5697, magnitude: 1.06, maxOrbDeg: 1.5, natureZh: '皇室星·西天门（魄力决断，防偏执激烈）' },
  { id: 'fomalhaut', nameEn: 'Fomalhaut', nameZh: '北落师门', j2000Longitude: 333.852588, j2000Latitude: -21.1372, magnitude: 1.17, maxOrbDeg: 1.5, natureZh: '皇室星·南天门（理想名望与灵性愿景）' },
  { id: 'spica', nameEn: 'Spica', nameZh: '角宿一', j2000Longitude: 203.836145, j2000Latitude: -2.0543, magnitude: 0.98, maxOrbDeg: 1.5, natureZh: '吉星·才艺护佑（声誉学养与丰饶化厄）' },
  { id: 'algol', nameEn: 'Algol', nameZh: '大陵五', j2000Longitude: 56.168203, j2000Latitude: 22.4301, magnitude: 2.09, maxOrbDeg: 1.2, natureZh: '凶星·极端张力（高压专注与防失控反噬）' },
] as const;

export interface FixedStarConjunction {
  starId: ClassicalFixedStarDef['id'];
  starNameZh: string;
  starNameEn: string;
  starLongitude: number;
  starSign: string;
  starDegreeInSign: number;
  precessionCorrectionDeg: number;
  bodyId: string;
  bodyNameZh: string;
  bodyLongitude: number;
  orbDeg: number;
  allowedOrbDeg: number;
  tight: boolean;
  natureZh: string;
}

export function evaluateFixedStarConjunctions(
  jdUt: number,
  targets: ReadonlyArray<{ id: string; name: string; longitude: number }>,
): FixedStarConjunction[] {
  const hits: FixedStarConjunction[] = [];
  for (const star of CLASSICAL_FIXED_STARS) {
    const { longitude: starLon, precessionCorrectionDeg } = fixedStarAt(star.j2000Longitude, star.j2000Latitude, jdUt);
    const starSignIdx = zodiacSignIndex(starLon);
    for (const target of targets) {
      const orb = shortestArcDegrees(target.longitude, starLon);
      if (orb <= star.maxOrbDeg) {
        hits.push({
          starId: star.id,
          starNameZh: star.nameZh,
          starNameEn: star.nameEn,
          starLongitude: starLon,
          starSign: WESTERN_SIGNS_ZH[starSignIdx]!,
          starDegreeInSign: starLon - starSignIdx * 30,
          precessionCorrectionDeg,
          bodyId: target.id,
          bodyNameZh: target.name,
          bodyLongitude: normalizeDegrees(target.longitude),
          orbDeg: orb,
          allowedOrbDeg: star.maxOrbDeg,
          tight: orb <= 0.5,
          natureZh: star.natureZh,
        });
      }
    }
  }
  return hits.sort((a, b) => a.orbDeg - b.orbDeg);
}

export interface ArabicPartEntry {
  id: 'fortune' | 'spirit' | 'marriage' | 'career';
  name: string;
  longitude: number;
  signIndex: number;
  sign: string;
  degreeInSign: number;
  house: number | null;
  dayFormulaApplied: boolean;
  formulaZh: string;
}

export function arabicPartRule(dayChart: boolean, fortune: Pick<ArabicPartEntry, 'dayFormulaApplied'>) {
  if (dayChart) return '昼式';
  return fortune.dayFormulaApplied ? '夜盘福点固定昼式，余点夜式翻转' : '夜式翻转';
}

/**
 * 阿拉伯点昼夜翻转校验：福点、精神点、婚姻点、事业点。
 * - 福点：昼 ASC+月-日 / 夜 ASC+日-月（支持 ptolemy-constant 恒昼式）
 * - 精神点：昼 ASC+日-月 / 夜 ASC+月-日
 * - 婚姻点（现代简化式）：昼 ASC+金-土 / 夜 ASC+土-金（注：希腊化/中世纪古典婚姻点另有男/女盘固定式及 ASC+DSC-金式）
 * - 事业点（现代简化式）：昼 MC+月-日 / 夜 MC+日-月（注：古典事业点常用 ASC+火-土或 ASC+土-月）
 */
export function calculateArabicParts(input: {
  asc: number;
  mc: number;
  sun: number;
  moon: number;
  venus: number;
  saturn: number;
  dayChart: boolean;
  lotOfFortuneMode?: 'sect-reversed' | 'ptolemy-constant';
  cusps?: readonly number[];
}): Record<'fortune' | 'spirit' | 'marriage' | 'career', ArabicPartEntry> {
  const { asc, mc, sun, moon, venus, saturn, dayChart, lotOfFortuneMode = 'sect-reversed', cusps } = input;
  const { fortuneDay: lotDay, fortune, spirit } = lotPair(asc, sun, moon, dayChart, lotOfFortuneMode);
  const rev = (anchor: number, a: number, b: number, isDay: boolean) =>
    normalizeDegrees(isDay ? anchor + a - b : anchor + b - a);
  const build = (
    id: ArabicPartEntry['id'],
    name: string,
    rawLon: number,
    dayFormulaApplied: boolean,
    formulaZh: string,
  ): ArabicPartEntry => {
    const longitude = normalizeDegrees(rawLon);
    const signIndex = zodiacSignIndex(longitude);
    const house = cusps?.length === 12 ? houseAt(longitude, cusps) : null;
    return {
      id,
      name,
      longitude,
      signIndex,
      sign: WESTERN_SIGNS_ZH[signIndex]!,
      degreeInSign: longitude - signIndex * 30,
      house,
      dayFormulaApplied,
      formulaZh,
    };
  };

  return {
    fortune: build(
      'fortune',
      '福点',
      fortune,
      lotDay,
      lotDay ? 'ASC + 月亮 - 太阳（昼式）' : 'ASC + 太阳 - 月亮（夜式翻转）',
    ),
    spirit: build(
      'spirit',
      '精神点',
      spirit,
      dayChart,
      dayChart ? 'ASC + 太阳 - 月亮（昼式）' : 'ASC + 月亮 - 太阳（夜式翻转）',
    ),
    marriage: build(
      'marriage',
      '婚姻点',
      rev(asc, venus, saturn, dayChart),
      dayChart,
      dayChart ? 'ASC + 金星 - 土星（现代简化昼式）' : 'ASC + 土星 - 金星（现代简化夜式翻转）',
    ),
    career: build(
      'career',
      '事业点',
      rev(mc, moon, sun, dayChart),
      dayChart,
      dayChart ? 'MC + 月亮 - 太阳（现代简化昼式）' : 'MC + 太阳 - 月亮（现代简化夜式翻转）',
    ),
  };
}
