import tables from './annual-data.json';
import type { WuyunElement, WuyunStrength, LiuqiName, LiuqiProfile } from './index';

const CANONICAL_STEM_MOVEMENT: Record<
  string,
  { element: WuyunElement; yinYang: '阳' | '阴'; strength: WuyunStrength }
> = tables.CANONICAL_STEM_MOVEMENT as typeof CANONICAL_STEM_MOVEMENT;

const CANONICAL_QI_PROFILES: Record<LiuqiName, LiuqiProfile> = tables.CANONICAL_QI_PROFILES as typeof CANONICAL_QI_PROFILES;

const CANONICAL_BRANCH_SITIAN_ZAIQUAN = tables.CANONICAL_BRANCH_SITIAN_ZAIQUAN as unknown as Record<string, readonly [LiuqiName, LiuqiName]>;

const CANONICAL_SUIHUI_BRANCH_ELEMENT: Partial<Record<string, WuyunElement>> = tables.CANONICAL_SUIHUI_BRANCH_ELEMENT as typeof CANONICAL_SUIHUI_BRANCH_ELEMENT;

export function getStemMovement(stem: string) {
  const movement = CANONICAL_STEM_MOVEMENT[stem];
  return movement && { ...movement };
}

export function getQiProfile(name: LiuqiName): LiuqiProfile {
  return { ...CANONICAL_QI_PROFILES[name] };
}

export function getBranchSitianZaiquan(branch: string) {
  const pair = CANONICAL_BRANCH_SITIAN_ZAIQUAN[branch];
  return pair && ([...pair] as readonly [LiuqiName, LiuqiName]);
}

export function getSuihuiBranchElement(branch: string) {
  return CANONICAL_SUIHUI_BRANCH_ELEMENT[branch];
}
