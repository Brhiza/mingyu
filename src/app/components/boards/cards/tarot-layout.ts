interface SpatialPose { x: number; y: number; rotation?: number; layer?: number }

const poses = (points: readonly (readonly [number, number])[]): SpatialPose[] =>
  points.map(([x, y]) => ({ x, y }));
const three = poses([[18, 50], [50, 50], [82, 50]]);
const five = poses([[50, 20], [22, 50], [78, 50], [33, 80], [67, 80]]);
const year = poses([
  [50, 17], [69, 21], [82, 33], [87, 50], [82, 67], [69, 79],
  [50, 83], [31, 79], [18, 67], [13, 50], [18, 33], [31, 21],
]);

export const SPATIAL_TAROT_LAYOUTS: Record<string, readonly SpatialPose[]> = {
  single: poses([[50, 50]]),
  three, mindBodySpirit: three,
  holyTriangle: poses([[50, 24], [24, 72], [76, 72]]),
  love: poses([[20, 50], [80, 50], [50, 50], [50, 80], [50, 20]]),
  fourElements: poses([[50, 50], [50, 17], [50, 83], [18, 50], [82, 50]]),
  decision: poses([[50, 78], [26, 76], [19, 45], [74, 76], [81, 45], [50, 20]]),
  relationship: poses([[20, 24], [80, 24], [20, 70], [80, 70], [50, 34], [50, 76]]),
  career: poses([[20, 24], [50, 24], [80, 24], [34, 66], [66, 66], [50, 80]]),
  universal: five, wealth: five, problemSolving: five,
  chakra: poses([[14, 28], [38, 28], [62, 28], [86, 28], [22, 74], [50, 74], [78, 74]]),
  horseshoe: poses([[10, 76], [21, 48], [35, 26], [50, 18], [65, 26], [79, 48], [90, 76]]),
  celtic: [{ x: 38, y: 50, layer: 2 }, { x: 38, y: 50, layer: 3, rotation: 90 },
    ...poses([[38, 18], [38, 82], [17, 50], [59, 50], [84, 82], [84, 61], [84, 39], [84, 18]])],
  hexagram: poses([[50, 15], [78, 34], [78, 66], [50, 85], [22, 66], [22, 34], [50, 50]]),
  year, twelveHouses: year,
};

const areas = new Map([
  ['holyTriangle', 'top left right'], ['love', 'left right center bottom top'], ['fourElements', 'center top bottom left right'],
  ['decision', 'base a1 a2 b1 b2 advice'], ['relationship', 'you1 other1 you2 other2 core outcome'],
  ['celtic', 'p1 p2 p3 p4 p5 p6 p7 p8 p9 p10'], ['horseshoe', 'h1 h2 h3 h4 h5 h6 h7'], ['hexagram', 's1 s2 s3 s4 s5 s6 core'],
]);
const celticHints = ['十字核心', '横跨阻碍', '上方目标', '下方根基', '左方过去', '右方未来', '权杖一·态度', '权杖二·环境', '权杖三·心绪', '权杖四·结局'];
const chakraColors = ['#b91c1c', '#ea580c', '#ca8a04', '#15803d', '#0284c7', '#4338ca', '#7e22ce'];

export function getTarotSlotStyle(spreadType: string, idx: number) {
  return { gridArea: areas.get(spreadType)?.split(' ')[idx], roleHint: spreadType === 'celtic' ? celticHints[idx] : undefined,
    chakraColor: spreadType === 'chakra' ? chakraColors[idx] : undefined };
}

export const tarotGridClasses = new Map([
  ['holyTriangle', '@[560px]:grid-cols-2 @[560px]:max-w-[540px] @[560px]:[grid-template-areas:"top_top"_"left_right"] cb-tarot-holy-triangle'],
  ['fourElements', '@[560px]:[grid-template-areas:"._top_."_"left_center_right"_"._bottom_."]'],
  ['love', '@[560px]:[grid-template-areas:"._top_."_"left_center_right"_"._bottom_."]'],
  ['decision', '@[560px]:[grid-template-areas:"._advice_."_"a2_._b2"_"a1_base_b1"]'],
  ['relationship', '@[560px]:[grid-template-areas:"you1_core_other1"_"you2_outcome_other2"]'],
  ['celtic', '@[560px]:grid-cols-4 @[560px]:[grid-template-areas:"._p3_._p10"_"p5_p1_p6_p9"_"._p2_._p8"_"._p4_._p7"]'],
  ['chakra', '@[560px]:grid-cols-1 @[560px]:max-w-[420px]'],
  ['horseshoe', '@[560px]:grid-cols-4 @[560px]:[grid-template-areas:"h1_._._h7"_"h2_._._h6"_"h3_h4_h5_."]'],
  ['hexagram', '@[560px]:[grid-template-areas:"._s1_."_"s6_core_s2"_"s5_._s3"_"._s4_."]'],
  ['year', '@[560px]:grid-cols-4'], ['twelveHouses', '@[560px]:grid-cols-4'],
]);
