import reference from './data/rules-reference.json';
import { JulianDay, type SolarDay } from 'tyme4ts';
import { getJulianDaySixtyCycleIndex, getSolarTerm } from '../calendar';
import {
  EARTHLY_BRANCHES,
  ZODIACS,
  getBranchIndex,
  getSixtyCycleIndex,
  getStemIndex,
  getTwentyEightStarSevenStar,
} from '../ganzhi-foundation';
import { mod } from '../shared/declarative';
import { almanacStarAnimal } from './tradition';
import rulesData from './rules-data.json' with { type: 'json' };

const { DUTY_NAMES, TWELVE_STAR_NAMES, ZONE_NAMES, TWENTY_EIGHT_LUCK,
  TWENTY_EIGHT_NAMES, WEEKDAY_TWENTY_EIGHT_BASE, OMINOUS_DIRECTIONS, NINE_STAR_META } = reference;

interface AlmanacRulesDataset {
  godNames: readonly string[];
  godLucks: readonly ('吉' | '凶')[];
  godDayTable: readonly string[];
  tabooNames: readonly string[];
  dayTabooTable: readonly string[];
  hourTabooTable: readonly string[];
}

const DATA = rulesData as AlmanacRulesDataset;
const GOD_LUCK_MAP = new Map<string, '吉' | '凶'>(
  DATA.godNames.map((name, index) => [name, DATA.godLucks[index]]),
);
const DAY_TABOO_ROWS = DATA.dayTabooTable.map((row) => row.split(';'));
const HOUR_TABOO_ROWS = DATA.hourTabooTable.map((row) => row.split(';'));
const GOD_DAY_ROWS = DATA.godDayTable.map((row) => new Map(row.split(';').filter((cell) => cell.length > 2)
  .map((cell) => [parseInt(cell.slice(0, 2), 16), cell.slice(2)])));

function decodeHexIndices(hexPairs: string, names: readonly string[]): string[] {
  const result: string[] = [];
  for (let i = 0; i < hexPairs.length; i += 2) {
    const idx = parseInt(hexPairs.slice(i, i + 2), 16);
    const name = names[idx];
    if (name) result.push(name);
  }
  return result;
}

function branchIndexStrict(branch: string): number {
  const index = getBranchIndex(branch);
  if (index < 0) throw new Error(`地支无效：${branch}`);
  return index;
}

function stemIndexStrict(stem: string): number {
  const index = getStemIndex(stem);
  if (index < 0) throw new Error(`天干无效：${stem}`);
  return index;
}

/** 建除十二神（建除满平定执破危成收开闭）。 */
export function getDayDuty(monthBranch: string, dayBranch: string): string {
  const offset = mod(branchIndexStrict(dayBranch) - branchIndexStrict(monthBranch), 12);
  return DUTY_NAMES[offset];
}

/** 日十二值神（青龙、明堂、天刑……）。 */
export function getDayTwelveStar(monthBranch: string, dayBranch: string): string {
  const index = mod(branchIndexStrict(dayBranch) + (8 - (branchIndexStrict(monthBranch) % 6)) * 2, 12);
  return TWELVE_STAR_NAMES[index];
}

export function getHourTwelveStar(dayBranch: string, hourBranch: string): string {
  return getDayTwelveStar(dayBranch, hourBranch);
}

/** 值日二十八宿及所属七曜、动物、四象方位、传统吉凶。 */
export function getDayTwentyEightStar(weekdayIndex: number, dayBranch: string) {
  const base = WEEKDAY_TWENTY_EIGHT_BASE[mod(weekdayIndex, 7)];
  const index = mod(base - 7 * branchIndexStrict(dayBranch), 28);
  const name = TWENTY_EIGHT_NAMES[index];
  return {
    name,
    element: getTwentyEightStarSevenStar(name),
    animal: almanacStarAnimal(name),
    direction: ZONE_NAMES[Math.floor(index / 7)],
    luck: TWENTY_EIGHT_LUCK[index] === 0 ? '吉' : '凶',
  };
}

/** 计算距甲子最近日偏移（-29..+30），用于日家九星冬夏至折算。 */
export function stepsCloseToJiazi(sixtyCycleIndex: number): number {
  const idx = mod(sixtyCycleIndex, 60);
  const forward = mod(60 - idx, 60);
  const backward = -idx;
  return forward <= Math.abs(backward) ? forward : backward;
}

/** 按索引（0-8）获取九星资料。 */
export function getNineStarByIndex(index: number) {
  const meta = NINE_STAR_META[mod(index, 9)];
  return {
    name: meta.name,
    fullName: `${meta.name}${meta.color}${meta.wuxing}`,
    color: meta.color,
    wuxing: meta.wuxing,
    dipper: meta.dipper,
    direction: meta.direction,
  };
}

function getSolarDayNineStarAnchors(solarDay: SolarDay) {
  const year = solarDay.getYear();
  const anchorFor = (termYear: number, index: number) => {
    // Keep the almanac's tabulated day, including anchors outside SolarDay's
    // 1–9999 label range. Its Julian day and sixty-day cycle are continuous.
    const termJd = getSolarTerm(termYear, index).getJulianDay().getDay();
    const day = Math.floor(termJd + 0.5);
    return day + stepsCloseToJiazi(getJulianDaySixtyCycleIndex(termJd));
  };
  return [
    { day: anchorFor(year + 1, 0), yang: true },
    { day: anchorFor(year, 12), yang: false },
    { day: anchorFor(year, 0), yang: true },
    { day: anchorFor(year - 1, 12), yang: false },
  ];
}

function activeNineStarAnchor(julianDayNumber: number, anchors: ReturnType<typeof getSolarDayNineStarAnchors>) {
  return anchors.find(({ day }) => julianDayNumber >= day)!;
}

/** 值日九星是否处于阳遁顺行期。 */
export function isSolarDayNineStarYangDun(solarDay: SolarDay): boolean {
  return solarDayNineStarPosition(solarDay).yang;
}

/** 冬至最近甲子起一白顺数，夏至最近甲子起九紫逆数。 */
export function solarDayNineStarPosition(solarDay: SolarDay, anchors = getSolarDayNineStarAnchors(solarDay)) {
  const julianDayNumber = Math.floor(solarDay.getJulianDay().getDay() + 0.5);
  const { day, yang } = activeNineStarAnchor(julianDayNumber, anchors);
  const elapsed = julianDayNumber - day;
  return { yang, index: mod(yang ? elapsed : 8 - elapsed, 9) };
}

export function getSolarDayNineStar(solarDay: SolarDay, anchors = getSolarDayNineStarAnchors(solarDay)) {
  return getNineStarByIndex(solarDayNineStarPosition(solarDay, anchors).index);
}

export function createSolarDayNineStarReader() {
  const anchors = new Map<number, ReturnType<typeof getSolarDayNineStarAnchors>>();
  return (solarDay: SolarDay) => {
    const year = solarDay.getYear();
    let value = anchors.get(year);
    if (!value) { value = getSolarDayNineStarAnchors(solarDay); anchors.set(year, value); }
    return getSolarDayNineStar(solarDay, value);
  };
}

/** 每日胎神占方。 */
export function getFetusDayName(dayGanZhi: string): string {
  return reference.fetusNames[getSixtyCycleIndex(dayGanZhi)];
}

/** 日干吉神方位（喜神、财神、福神、阳贵、阴贵）。 */
export function getDailyDirections(dayStem: string) {
  return { ...reference.dailyDirections[stemIndexStrict(dayStem)] };
}

/** 日支生肖、相冲地支、三煞方位。 */
export function getDayBranchRelations(dayBranch: string) {
  const index = branchIndexStrict(dayBranch);
  const oppositeIndex = (index + 6) % 12;
  return {
    zodiac: ZODIACS[index],
    oppositeBranch: EARTHLY_BRANCHES[oppositeIndex],
    oppositeZodiac: ZODIACS[oppositeIndex],
    ominous: OMINOUS_DIRECTIONS[index % 4],
  };
}

export function getGodLuck(name: string): '吉' | '凶' {
  return GOD_LUCK_MAP.get(name) ?? '凶';
}

/** 读取基础日神煞表（按建寅月序 0-11 与日干支）。 */
export function getBaseDayGods(monthIndex: number, dayGanZhi: string): Array<{ name: string; luck: '吉' | '凶' }> {
  const day = getSixtyCycleIndex(dayGanZhi);
  const cell = GOD_DAY_ROWS[mod(monthIndex, 12)]?.get(day) ?? '';
  return decodeHexIndices(cell, DATA.godNames).map((name) => ({ name, luck: getGodLuck(name) }));
}

function decodeTaboos(cell: string) {
  const [allowed = '', forbidden = ''] = cell.split(',');
  return { recommends: decodeHexIndices(allowed, DATA.tabooNames), avoids: decodeHexIndices(forbidden, DATA.tabooNames) };
}

/** 每日宜忌（按月支与日干支查自研规则表）。 */
export function getDayTaboos(monthBranch: string, dayGanZhi: string) {
  const { recommends, avoids } = decodeTaboos(DAY_TABOO_ROWS[branchIndexStrict(monthBranch)]?.[getSixtyCycleIndex(dayGanZhi)] ?? ',');
  // 全日限制可单列，不能与同一栏的具体宜项并列。
  return { recommends: recommends.length > 1 ? recommends.filter((item) => item !== '诸事不宜') : recommends, avoids };
}

/** 逐时宜忌（按日干支与时支查自研规则表）。 */
export function getHourTaboos(dayGanZhi: string, hourBranch: string) {
  return decodeTaboos(HOUR_TABOO_ROWS[branchIndexStrict(hourBranch)]?.[getSixtyCycleIndex(dayGanZhi)] ?? ',');
}
