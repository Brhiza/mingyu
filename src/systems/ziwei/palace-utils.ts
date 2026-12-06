import { getMutagensByStem } from './stars';
import type { MutagenSchool, ZiweiPalaceRaw, ZiweiStar } from './types';

export function normalizeZiweiPalaceName(name: string): string {
  const bare = name.endsWith('宫') ? name.slice(0, -1) : name;
  return bare === '仆役' ? '交友' : bare;
}

export function resolveOppositePalaceIndex(index: number): number {
  return (index + 6) % 12;
}

export function resolveOppositePalace<T extends { index: number }>(
  palaces: readonly T[],
  palaceOrIndex: T | number,
): T | undefined {
  const index = resolveOppositePalaceIndex(typeof palaceOrIndex === 'number' ? palaceOrIndex : palaceOrIndex.index);
  return palaces[index]?.index === index ? palaces[index] : palaces.find((palace) => palace.index === index);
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
