import { branchPalaces, hasTianPanStem } from './palace';
import type { QimenJiuGongGe } from './types';

type Palace = QimenJiuGongGe;
type Lookup = Partial<Record<string, Palace>>;
type Repeated = Partial<Record<string, Palace[]>>;

function indexPalace(first: Lookup, repeated: Repeated, key: string | undefined, palace: Palace) {
  if (!key) return;
  if (!first[key]) first[key] = palace;
  else (repeated[key] ??= []).push(palace);
}

/** Preserve board order and register hosted heaven stems/stars alongside the main placements. */
export function indexQimenPalaces(
  palaces: readonly Palace[],
  options?: { hostedCenterPalace?: 2 | 8 },
) {
  const byGong: Partial<Record<number, Palace>> = Object.create(null);
  const byStar: Lookup = Object.create(null);
  const byDoor: Lookup = Object.create(null);
  const byGod: Lookup = Object.create(null);
  const byHeavenStem: Lookup = Object.create(null);
  const byEarthStem: Lookup = Object.create(null);
  const repeatedHeavenStems: Repeated = Object.create(null);
  const repeatedEarthStems: Repeated = Object.create(null);
  const repeatedDoors: Repeated = Object.create(null);
  for (const palace of palaces) {
    const { gong, tianPan, diPan, renPan, shenPan } = palace;
    byGong[gong] ??= palace;
    if (tianPan.star) byStar[tianPan.star] ??= palace;
    if (tianPan.companionStar) byStar[tianPan.companionStar] ??= palace;
    if (shenPan.god) byGod[shenPan.god] ??= palace;
    indexPalace(byDoor, repeatedDoors, renPan.door, palace);
    indexPalace(byEarthStem, repeatedEarthStems, diPan.stem, palace);
    indexPalace(byHeavenStem, repeatedHeavenStems, tianPan.stem, palace);
    if (tianPan.companionStem && tianPan.companionStem !== tianPan.stem) {
      indexPalace(byHeavenStem, repeatedHeavenStems, tianPan.companionStem, palace);
    }
  }
  // 转盘中五宫地盘干寄临坤二或艮八宫时，同步索引供 palaceForStemPair 检出。
  if (options?.hostedCenterPalace) {
    const center = byGong[5];
    const host = byGong[options.hostedCenterPalace];
    if (center?.diPan.stem && host && host.diPan.stem !== center.diPan.stem) {
      indexPalace(byEarthStem, repeatedEarthStems, center.diPan.stem, host);
    }
  }

  return { byGong, byDoor, byGod, byStar, byHeavenStem, byEarthStem, repeatedEarthStems, repeatedHeavenStems, repeatedDoors };
}

export type QimenPalaceIndex = ReturnType<typeof indexQimenPalaces>;

export function palaceForBranch(index: QimenPalaceIndex, branch: string) {
  return index.byGong[branchPalaces[branch]];
}

export function palaceForStemPair(index: QimenPalaceIndex, heaven: string, earth: string) {
  const palace = index.byEarthStem[earth];
  return palace && hasTianPanStem(palace, heaven) ? palace
    : index.repeatedEarthStems[earth]?.find((candidate) => hasTianPanStem(candidate, heaven));
}
