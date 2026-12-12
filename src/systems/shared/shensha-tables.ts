import { EARTHLY_BRANCHES, HEAVENLY_STEMS, SANHE_GROUPS, assertBranch } from '../ganzhi-foundation';

function stemTable(values: string): Readonly<Record<string, string>> {
  return Object.fromEntries(HEAVENLY_STEMS.map((stem, index) => [stem, values[index]]));
}

const tianyi: Readonly<Record<string, string>> = {
  甲: '丑未', 乙: '子申', 丙: '亥酉', 丁: '亥酉', 戊: '丑未',
  己: '子申', 庚: '丑未', 辛: '寅午', 壬: '卯巳', 癸: '卯巳',
};
export function tianyiBranches(stem: string, variant: 'standard' | 'classical-geng-yinwu' = 'standard') {
  if (variant === 'classical-geng-yinwu' && stem === '庚') return '寅午';
  return Object.hasOwn(tianyi, stem) ? tianyi[stem] : undefined;
}
const wenchang = stemTable('巳午申酉申酉亥子寅卯');
export function wenchangBranch(stem: string, variant: 'standard' | 'qizheng-xin-xu' = 'standard') {
  if (variant === 'qizheng-xin-xu' && stem === '辛') return '戌';
  return Object.hasOwn(wenchang, stem) ? wenchang[stem] : undefined;
}

export const LU_SHEN = stemTable('寅卯巳午巳午申酉亥子');
export const YANG_REN = stemTable('卯寅午巳午巳酉申子亥');
export const YANG_STEM_YANG_REN: Readonly<Partial<Record<string, string>>> = Object.fromEntries(
  (['甲', '丙', '戊', '庚', '壬'] as const).map((stem) => [stem, YANG_REN[stem]]),
);
export const YANG_REN_GUANDAI = stemTable('卯辰午未午未酉戌子丑');
export const GUO_YIN = stemTable('戌亥丑寅丑寅辰巳未申');
export const LIUREN_RI_DE = stemTable('寅申巳亥巳寅申巳亥巳');
export const MONTH_TIAN_DE: Readonly<Record<string, string>> = {
  寅: '丁', 卯: '申', 辰: '壬', 巳: '辛', 午: '亥', 未: '甲',
  申: '癸', 酉: '寅', 戌: '丙', 亥: '乙', 子: '巳', 丑: '庚',
};
export const MONTH_TIAN_MA: Readonly<Record<string, string>> = {
  寅: '午', 申: '午', 卯: '申', 酉: '申', 辰: '戌', 戌: '戌',
  巳: '子', 亥: '子', 午: '寅', 子: '寅', 未: '辰', 丑: '辰',
};

const trines = {
  水局: { yima: '寅', taohua: '酉', huagai: '辰', jiangxing: '子', jiesha: '巳', zaisha: '午', mouxing: '戌', wangshen: '亥', yuede: '壬' },
  木局: { yima: '巳', taohua: '子', huagai: '未', jiangxing: '卯', jiesha: '申', zaisha: '酉', mouxing: '丑', wangshen: '寅', yuede: '甲' },
  火局: { yima: '申', taohua: '卯', huagai: '戌', jiangxing: '午', jiesha: '亥', zaisha: '子', mouxing: '辰', wangshen: '巳', yuede: '丙' },
  金局: { yima: '亥', taohua: '午', huagai: '丑', jiangxing: '酉', jiesha: '寅', zaisha: '卯', mouxing: '未', wangshen: '申', yuede: '庚' },
} as const;

const tianyiDayNightStandard: Readonly<Record<string, { day: string; night: string }>> = {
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

const tianyiDayNightAlternate: Readonly<Record<string, { day: string; night: string }>> = {
  ...tianyiDayNightStandard,
  甲: { day: '未', night: '丑' },
  乙: { day: '申', night: '子' },
  丙: { day: '酉', night: '亥' },
  壬: { day: '卯', night: '巳' },
  辛: { day: '寅', night: '午' },
};

export type TianyiDayNightTableId = 'jia-wu-geng-chou-wei' | 'jia-yang-wu-geng-niu';

export const TIANYI_DAY_NIGHT_TABLES: Record<
  TianyiDayNightTableId,
  Readonly<Record<string, { day: string; night: string }>>
> = {
  'jia-wu-geng-chou-wei': tianyiDayNightStandard,
  'jia-yang-wu-geng-niu': tianyiDayNightAlternate,
};

type TrineShensha = typeof trines[keyof typeof trines] & { bureau: keyof typeof trines };
export const SANHE_SHENSHA: Readonly<Partial<Record<string, TrineShensha>>> = Object.fromEntries(
  (Object.keys(trines) as Array<keyof typeof trines>).flatMap((bureau) =>
    SANHE_GROUPS[bureau].map((branch) => [branch, { bureau, ...trines[bureau] }])),
);

export function getYiMa(branch: string): string {
  const safeBranch = assertBranch(branch);
  const horse = SANHE_SHENSHA[safeBranch]?.yima;
  if (!horse) throw new Error('地支无效：' + branch);
  return horse;
}

export function hongluanBranch(yearBranch: string): string | undefined {
  const yIdx = EARTHLY_BRANCHES.indexOf(yearBranch as (typeof EARTHLY_BRANCHES)[number]);
  return yIdx >= 0 ? EARTHLY_BRANCHES[(3 - yIdx + 12) % 12] : undefined;
}

export function tianxiBranch(yearBranch: string): string | undefined {
  const yIdx = EARTHLY_BRANCHES.indexOf(yearBranch as (typeof EARTHLY_BRANCHES)[number]);
  return yIdx >= 0 ? EARTHLY_BRANCHES[(9 - yIdx + 12) % 12] : undefined;
}
