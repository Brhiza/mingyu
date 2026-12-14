export const HEAVENLY_STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const;
export type HeavenlyStem = (typeof HEAVENLY_STEMS)[number];

export const EARTHLY_BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;
export type EarthlyBranch = (typeof EARTHLY_BRANCHES)[number];

export const SIXTY_CYCLE: readonly string[] = Array.from(
  { length: 60 },
  (_, index) => `${HEAVENLY_STEMS[index % 10]}${EARTHLY_BRANCHES[index % 12]}`,
);

export const SIXTY_CYCLE_INDEX: ReadonlyMap<string, number> = new Map(
  SIXTY_CYCLE.map((ganzhi, index) => [ganzhi, index]),
);

/** 五虎遁，monthIndex 从寅月 0 起。允许闰月顺推和反推相邻年的干序。 */
export function getMonthStemIndex(yearStemIndex: number, monthIndex: number) {
  return ((yearStemIndex * 2 + 2 + monthIndex) % 10 + 10) % 10;
}

/** 五鼠遁，hourBranch 从子时 0 起。日界与取何日干由调用方指定。 */
export function getHourStemIndex(dayStemIndex: number, hourBranch: number) {
  return ((dayStemIndex * 2 + hourBranch) % 10 + 10) % 10;
}
