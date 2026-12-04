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
