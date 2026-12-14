import { YAPAI_ROUND_COUNT, YAPAI_ROUND_SIZE, YAPAI_SPREAD_COUNTS } from './yapai-settings';

export type YapaiPip = 1 | 2 | 3 | 4 | 5 | 6;
export type YapaiSpread = keyof typeof YAPAI_SPREAD_COUNTS;

export function yapaiOpeningLabel({ openings, grade }: { openings: number; grade: string }) {
  return openings === 0 ? `零开，另行处理；常规分级${grade}` : grade;
}

export interface YapaiTile {
  readonly id: number;
  readonly code: string;
  readonly nameZh: string;
  readonly category: 'wen' | 'wu';
  readonly topPip: YapaiPip;
  readonly bottomPip: YapaiPip;
  readonly totalPips: number;
  readonly redPips: number;
  readonly blackPips: number;
  readonly meaningZh: string;
}

export function yapaiRedPipsOnHalf(pip: YapaiPip, opposite: YapaiPip): number {
  if (pip === 1 || pip === 4) return pip;
  return pip === 6 && opposite === 6 ? 3 : 0;
}

function makeTile(
  id: number, code: string, nameZh: string, category: YapaiTile['category'],
  topPip: YapaiPip, bottomPip: YapaiPip, meaningZh: string,
): YapaiTile {
  const totalPips = topPip + bottomPip;
  const redPips = yapaiRedPipsOnHalf(topPip, bottomPip) + yapaiRedPipsOnHalf(bottomPip, topPip);
  return Object.freeze({ id, code, nameZh, category, topPip, bottomPip, totalPips, redPips, blackPips: totalPips - redPips, meaningZh });
}

function wenPair(
  firstId: number, code: string, nameZh: string, topPip: YapaiPip, bottomPip: YapaiPip, meaningZh: string,
): [YapaiTile, YapaiTile] {
  return [
    makeTile(firstId, `${code}-a`, nameZh, 'wen', topPip, bottomPip, meaningZh),
    makeTile(firstId + 1, `${code}-b`, nameZh, 'wen', topPip, bottomPip, meaningZh),
  ];
}

export const YAPAI_TILES: readonly YapaiTile[] = Object.freeze([
  ...wenPair(1, 'tian', '天牌', 6, 6, '双六合十二，两扇取二十四节气之象，宜审时势。'),
  ...wenPair(3, 'di', '地牌', 1, 1, '双幺相对，取立足与承载之象，宜先稳根基。'),
  ...wenPair(5, 'ren', '人牌', 4, 4, '两方朱点相应，取人事与分际之象，宜协调各方。'),
  ...wenPair(7, 'he', '鹅/和牌', 1, 3, '一红三黑相配，取和合之象，宜从沟通求共识。'),
  ...wenPair(9, 'meihua', '梅花', 5, 5, '五点如梅，取静候开花之象，宜积累后再求进展。'),
  ...wenPair(11, 'changsan', '长三', 3, 3, '双三斜列，取前后相承之象，宜按次序推进。'),
  ...wenPair(13, 'bandeng', '板凳', 2, 2, '双二齐列，取稳坐其位之象，宜安守当前可以落实之事。'),
  ...wenPair(15, 'futou', '斧头', 5, 6, '五六相接，取斧刃理材之象，宜择要下手。'),
  ...wenPair(17, 'hongtoushi', '红头十', 4, 6, '四红映六黑，取主次分明之象，宜厘清重点。'),
  ...wenPair(19, 'gaojiaoqi', '高脚七', 1, 6, '一红居六黑之上，取孤点领势之象，宜检视支撑。'),
  ...wenPair(21, 'linglinliu', '零霖六', 1, 5, '一红对五黑，取零星累积之象，宜由小处着手。'),
  makeTile(23, 'za-jiu-a', '杂九A', 'wu', 3, 6, '三六合九，两端疏密有别，宜衡量双方投入。'),
  makeTile(24, 'za-jiu-b', '杂九B', 'wu', 4, 5, '四五合九，红黑相邻，宜分清同势中的不同条件。'),
  makeTile(25, 'za-ba-a', '杂八A', 'wu', 2, 6, '二六合八，轻重相悬，宜补足薄弱一端。'),
  makeTile(26, 'za-ba-b', '杂八B', 'wu', 3, 5, '三五合八，虚实相间，宜为变化留出余地。'),
  makeTile(27, 'za-qi-a', '杂七A', 'wu', 2, 5, '二五合七，简繁相对，宜以小步检验方向。'),
  makeTile(28, 'za-qi-b', '杂七B', 'wu', 3, 4, '三四合七，斜列与方阵相接，宜在变动中守住分寸。'),
  makeTile(29, 'za-wu-a', '杂五A', 'wu', 1, 4, '幺四皆朱，动意显露，宜先定行动的边界。'),
  makeTile(30, 'za-wu-b', '杂五B', 'wu', 2, 3, '二三相续，取微势相接之象，宜循序累积。'),
  makeTile(31, 'datouliu', '大头六', 'wu', 2, 4, '二黑四红，与幺二相配为至尊对，宜察互补条件。'),
  makeTile(32, 'yaoer', '幺二/丁三', 'wu', 1, 2, '幺红二黑，与大头六相配为至尊对，微势亦可得助。'),
]);

export const YAPAI_SPREADS = {
  'classic-three': {
    nameZh: '九张三副简式', count: YAPAI_SPREAD_COUNTS['classic-three'],
    groups: [
      { nameZh: '上副', roleZh: '初运', indices: [0, 1, 2] },
      { nameZh: '中副', roleZh: '中程', indices: [3, 4, 5] },
      { nameZh: '下副', roleZh: '归宿', indices: [6, 7, 8] },
    ],
  },
  'single-set': {
    nameZh: '单副直断', count: YAPAI_SPREAD_COUNTS['single-set'],
    groups: [{ nameZh: '单副', roleZh: '所问之事', indices: [0, 1, 2] }],
  },
  pair: {
    nameZh: '双牌合参', count: YAPAI_SPREAD_COUNTS.pair,
    groups: [{ nameZh: '双牌', roleZh: '两牌关系', indices: [0, 1] }],
  },
  'classical-full': {
    nameZh: '古法整排计开', count: YAPAI_SPREAD_COUNTS['classical-full'],
    groups: Array.from({ length: YAPAI_ROUND_COUNT }, (_, round) => ({
      nameZh: `第${round + 1}轮`, roleZh: '整排计开',
      indices: Array.from({ length: YAPAI_ROUND_SIZE }, (_, index) => round * YAPAI_ROUND_SIZE + index),
    })),
  },
} as const;

export const YAPAI_SCHOOL_LABELS = {
  fushu: {
    label: '副数吉凶派',
    task: '依已判出的成副名称和等级，结合各副牌位解读。双牌阵则参看文对、武对、至尊对、合十、杠与奇偶。',
    basis: '《牙牌神数》成副传统与本牌阵的判定次序',
  },
  xiangyi: {
    label: '象意点阵文武派',
    task: '结合每张牌的文武、红黑、上下点式与牌名象意，解读各副内的呼应。',
    basis: '传统天九牙牌的文武牌序和红黑点式',
  },
} as const;
