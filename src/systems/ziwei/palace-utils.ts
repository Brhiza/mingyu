import { getMutagensByStem } from './stars';
import type { MutagenSchool, ZiweiPalaceRaw, ZiweiStar } from './types';

export function normalizeZiweiPalaceName(name: string): string {
  const bare = name.endsWith('宫') ? name.slice(0, -1) : name;
  return bare === '仆役' ? '交友' : bare;
}

export function resolveOppositePalaceIndex(index: number): number {
  return ((index % 12) + 12 + 6) % 12;
}

export function resolveOppositePalace<T extends { index: number }>(
  palaces: readonly T[],
  palaceOrIndex: T | number,
): T | undefined {
  const index = resolveOppositePalaceIndex(typeof palaceOrIndex === 'number' ? palaceOrIndex : palaceOrIndex.index);
  return palaces[index]?.index === index ? palaces[index] : palaces.find((palace) => palace.index === index);
}

/** 六合暗合地支映射（子丑、寅亥、卯戌、辰酉、巳申、午未）。 */
export const HIDDEN_COMBINE_BRANCH_MAP: Readonly<Record<string, string>> = {
  子: '丑', 丑: '子',
  寅: '亥', 亥: '寅',
  卯: '戌', 戌: '卯',
  辰: '酉', 酉: '辰',
  巳: '申', 申: '巳',
  午: '未', 未: '午',
};

/** 寅宫起 0 的六合暗合宫位索引：寅(0)↔亥(9)、卯(1)↔戌(8)、辰(2)↔酉(7)、巳(3)↔申(6)、午(4)↔未(5)、子(10)↔丑(11)。 */
export function resolveHiddenCombinePalaceIndex(index: number): number {
  const norm = ((index % 12) + 12) % 12;
  return (9 - norm + 12) % 12;
}

export function resolveHiddenCombinePalace<T extends { index: number; earthlyBranch?: string }>(
  palaces: readonly T[],
  palaceOrIndex: T | number,
): T | undefined {
  const source = typeof palaceOrIndex === 'number'
    ? (palaces[palaceOrIndex]?.index === palaceOrIndex ? palaces[palaceOrIndex] : palaces.find((p) => p.index === palaceOrIndex))
    : palaceOrIndex;
  const mappedBranch = source?.earthlyBranch ? HIDDEN_COMBINE_BRANCH_MAP[source.earthlyBranch] : undefined;
  if (mappedBranch) {
    const byBranch = palaces.find((p) => p.earthlyBranch === mappedBranch);
    if (byBranch) return byBranch;
  }
  const sourceIdx = typeof palaceOrIndex === 'number' ? palaceOrIndex : palaceOrIndex.index;
  const targetIdx = resolveHiddenCombinePalaceIndex(sourceIdx);
  return palaces[targetIdx]?.index === targetIdx ? palaces[targetIdx] : palaces.find((p) => p.index === targetIdx);
}

/**
 * 空宫借星单一口径：
 * - 本宫有正星时直接取本宫主星；
 * - 本宫无正星（空宫）时，仅借对宫主星（含其生年四化与亮度），绝不借对宫六煞与禄存。
 */
export function resolveEffectivePalaceMajorStars<
  TStar extends { name: string; brightness?: string; mutagen?: string },
  TPalace extends { index: number; majorStars: readonly TStar[] },
>(
  palaces: readonly TPalace[],
  palace: TPalace,
): { stars: readonly TStar[]; isBorrowed: boolean; sourcePalace: TPalace | undefined } {
  if (palace.majorStars.length > 0) {
    return { stars: palace.majorStars, isBorrowed: false, sourcePalace: palace };
  }
  const opposite = resolveOppositePalace(palaces, palace);
  return {
    stars: opposite?.majorStars ?? [],
    isBorrowed: Boolean(opposite?.majorStars.length),
    sourcePalace: opposite,
  };
}

export function serializeZiweiStar(value: ZiweiStar) {
  return {
    name: value.name,
    type: value.type,
    scope: value.scope,
    ...(value.brightness ? { brightness: value.brightness } : {}),
    ...(value.mutagen ? { mutagen: value.mutagen } : {}),
  };
}

export interface NatalFlyingTransformation {
  mutagen: '禄' | '权' | '科' | '忌';
  star: string;
  targetIndex: number;
  targetName: string;
  targetBranch: string;
  relation: 'self' | 'opposite' | 'other';
}

export function buildNatalPalaceBaseRecords(
  rawPalaces: readonly ZiweiPalaceRaw[],
  mutagenSchool: MutagenSchool,
) {
  const targetsByStar = new Map<string, ZiweiPalaceRaw | null>();
  for (const palace of rawPalaces) {
    for (const { name } of [...palace.majorStars, ...palace.minorStars]) {
      const previous = targetsByStar.get(name);
      if (previous !== palace) targetsByStar.set(name, previous === undefined ? palace : null);
    }
  }
  return rawPalaces.map((palace) => {
    const stars = getMutagensByStem(palace.heavenlyStem, mutagenSchool);
    if (stars.length !== 4) throw new Error(`紫微${palace.name}宫干四化数据不完整。`);
    const flyingTransformations: NatalFlyingTransformation[] = (['禄', '权', '科', '忌'] as const).map((mutagen, index) => {
      const target = targetsByStar.get(stars[index]);
      if (!target) {
        throw new Error(`紫微${palace.name}化${mutagen}落宫无法确认。`);
      }
      return {
        mutagen,
        star: stars[index],
        targetIndex: target.index,
        targetName: target.name,
        targetBranch: target.earthlyBranch,
        relation: target.index === palace.index
          ? 'self'
          : resolveOppositePalaceIndex(palace.index) === target.index
            ? 'opposite'
            : 'other',
      };
    });
    return {
      index: palace.index,
      name: palace.name,
      isBodyPalace: palace.isBodyPalace,
      isOriginalPalace: palace.isOriginalPalace,
      heavenlyStem: palace.heavenlyStem,
      earthlyBranch: palace.earthlyBranch,
      majorStars: palace.majorStars.map(serializeZiweiStar),
      minorStars: palace.minorStars.map(serializeZiweiStar),
      adjectiveStars: palace.adjectiveStars.map(serializeZiweiStar),
      flyingTransformations,
    };
  });
}

export function buildNatalPalaceRecords(
  rawPalaces: readonly ZiweiPalaceRaw[],
  mutagenSchool: MutagenSchool,
) {
  const bases = buildNatalPalaceBaseRecords(rawPalaces, mutagenSchool);
  return bases.map((base, idx) => {
    const palace = rawPalaces[idx]!;
    return {
      ...base,
      changsheng12: palace.changsheng12,
      boshi12: palace.boshi12,
      jiangqian12: palace.jiangqian12,
      suiqian12: palace.suiqian12,
      decadal: { ...palace.decadal, range: [...palace.decadal.range] as [number, number] },
      ages: [...palace.ages],
    };
  });
}
