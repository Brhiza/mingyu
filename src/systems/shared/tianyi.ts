/** 昼夜分取贵人的两套起例。只取双贵的盘仍用各自的双支表。 */
export const TIANYI_STANDARD = 'jia-wu-geng-chou-wei';
export const TIANYI_ALTERNATE = 'jia-yang-wu-geng-niu';
export const TIANYI_TABLE_IDS = [TIANYI_STANDARD, TIANYI_ALTERNATE] as const;
export type TianyiDayNightTableId = (typeof TIANYI_TABLE_IDS)[number];

const standard = {
  甲: { day: '丑', night: '未' },
  戊: { day: '丑', night: '未' },
  庚: { day: '丑', night: '未' },
  乙: { day: '子', night: '申' },
  己: { day: '子', night: '申' },
  丙: { day: '亥', night: '酉' },
  丁: { day: '亥', night: '酉' },
  壬: { day: '巳', night: '卯' },
  癸: { day: '巳', night: '卯' },
  辛: { day: '午', night: '寅' },
};

export const TIANYI_DAY_NIGHT_TABLES: Record<
  TianyiDayNightTableId,
  Readonly<Record<string, { day: string; night: string }>>
> = {
  [TIANYI_STANDARD]: standard,
  [TIANYI_ALTERNATE]: {
    ...standard,
    甲: { day: '未', night: '丑' },
    乙: { day: '申', night: '子' },
    丙: { day: '酉', night: '亥' },
    壬: { day: '卯', night: '巳' },
    辛: { day: '寅', night: '午' },
  },
};

export function isTianyiTable(value: unknown): value is TianyiDayNightTableId {
  return typeof value === 'string' && TIANYI_TABLE_IDS.some(id => id === value);
}

export function tianyiBranch(stem: string, dayNight: '昼占' | '夜占', table: TianyiDayNightTableId) {
  const pairs = TIANYI_DAY_NIGHT_TABLES[table];
  if (!Object.hasOwn(pairs, stem)) return undefined;
  return dayNight === '昼占' ? pairs[stem].day : pairs[stem].night;
}
