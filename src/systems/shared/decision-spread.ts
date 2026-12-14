/** 抉择阵共同牌序。塔罗与雷诺曼另有第六张建议牌，紫微牌仅取前五张。 */
export const decisionCore = 0;
export const decisionArms = [
  { letter: 'A', branch: '甲', pair: [1, 2] },
  { letter: 'B', branch: '乙', pair: [3, 4] },
] as const;
export const decisionAdvice = 5;

/** 雷诺曼与紫微牌均先列两入口，再列各支内连边。续接与跨支比较由各阵自定。 */
export const decisionForkEdges = [
  ...decisionArms.map(({ pair }) => [decisionCore, pair[0]] as const),
  ...decisionArms.map(({ pair }) => pair),
];
