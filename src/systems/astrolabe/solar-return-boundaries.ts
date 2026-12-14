import { normalizeDegrees } from '../astronomy/circle-math';

/** 返照 ASC 左右各一度，分别查换座与本命跨宫。二者不一定同时发生。 */
export function solarReturnAscBoundary(longitude: number, natalHouseOf: (longitude: number) => number | undefined) {
  const degreeInSign = normalizeDegrees(longitude, 30);
  const nearSign = degreeInSign >= 29 || degreeInSign <= 1;
  const before = natalHouseOf(normalizeDegrees(longitude - 1));
  const after = natalHouseOf(normalizeDegrees(longitude + 1));
  const knownHouses = before !== undefined && after !== undefined;
  const crossesHouse = knownHouses && before !== after;
  const tag = crossesHouse ? nearSign ? '·ASC临换座与跨宫边界' : '·ASC临跨宫边界'
    : nearSign ? knownHouses ? '·ASC临换座边界(同本命宫内微差换主)' : '·ASC临换座边界' : '';
  return { degreeInSign, nearSign, tag };
}

/** 以出生地当地日期标注年末返照，补排时另受所问年份上限约束。 */
export function solarReturnYearBoundary(wallTimestamp: number, maxYear?: number) {
  const year = new Date(wallTimestamp).getUTCFullYear();
  const daysLeft = Math.max(1, Math.round((Date.UTC(year + 1, 0, 1) - wallTimestamp) / 86_400_000));
  const beyondMaxTail = daysLeft < 45 && maxYear !== undefined && year + 1 > maxYear;
  const note = beyondMaxTail ? `（仅涉${year}年末${daysLeft}天，次年超出本次查询范围）`
    : daysLeft < 45 ? `（距${year + 1}年初约${daysLeft}天，覆盖次年主要时段，以下次返照为界）` : '';
  return { beyondMaxTail, note };
}
