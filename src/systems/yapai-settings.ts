export const YAPAI_ROUND_SIZE = 32;
export const YAPAI_ROUND_COUNT = 3;

export const YAPAI_ROUND_LABEL = `${YAPAI_ROUND_SIZE} 张 × ${YAPAI_ROUND_COUNT} 轮`;
export const YAPAI_SPREAD_COUNTS = {
  'classic-three': 9,
  'single-set': 3,
  pair: 2,
  'classical-full': YAPAI_ROUND_SIZE * YAPAI_ROUND_COUNT,
} as const;
