import type { ZiweiPatternPalace, ZiweiPatternStar } from '../../src/systems/ziwei-patterns';

export const BRANCHES = ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'] as const;
export const PALACE_NAMES = [
  '命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄',
  '迁移', '仆役', '官禄', '田宅', '福德', '父母',
] as const;

export const star = (name: string, extra?: Partial<ZiweiPatternStar>): ZiweiPatternStar => ({ name, ...extra });

export function makePalaces(soulIndex = 0, overrides: Record<number, Partial<ZiweiPatternPalace>> = {}): ZiweiPatternPalace[] {
  return BRANCHES.map((earthlyBranch, index) => ({
    index, earthlyBranch,
    name: PALACE_NAMES[(soulIndex - index + 12) % 12],
    isBodyPalace: index === soulIndex,
    majorStars: [], minorStars: [], adjectiveStars: [],
    ...overrides[index],
  }));
}
