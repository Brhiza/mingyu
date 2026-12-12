/**
 * @file 干支十二长生、刑冲合害破与地支藏干
 * @description 提供十二长生、天干合冲、地支六合/六冲/六害/六破/三刑/三合/三会及藏干读取。
 */

import {
  ANHE_MAP,
  BRANCH_HIDDEN_STEMS,
  BRANCH_SANXING,
  CHANGSHENG_ORDER,
  EARTHLY_BRANCHES,
  LIUCHONG_MAP,
  LIUHAI_MAP,
  LIUHE_MAP,
  LIUPO_MAP,
  SANHE_GROUPS,
  SANHE_WUXING,
  SANHUI_GROUPS,
  SANXING_TYPES,
  STEM_CHANGSHENG_START_FIRE,
  STEM_CHANGSHENG_START_WATER,
  STEM_WUXING,
  TIAN_GAN_CHONG,
  TIAN_GAN_HE,
  WUXING_CHANGSHENG_START,
  assertBranch,
  assertStem,
  getBranchIndex,
  type ChangShengState,
  type EarthlyBranch,
  type HeavenlyStem,
  type SanxingType,
  type Wuxing,
} from './ganzhi-tables';

export type EarthRule = 'follow-fire' | 'follow-water' | 'independent';

/** 五行长生均顺行；六爻以水土同宫。 */
export function getElementLifeStage(
  element: string,
  branch: string,
  earthRule: 'follow-fire' | 'follow-water' = 'follow-fire',
): ChangShengState {
  if (!Object.hasOwn(WUXING_CHANGSHENG_START, element)) throw new Error('五行无效：' + element);
  const start = element === '土' && earthRule === 'follow-water' ? '申' : WUXING_CHANGSHENG_START[element as Wuxing];
  const offset = (getBranchIndex(assertBranch(branch)) - getBranchIndex(start) + 12) % 12;
  return CHANGSHENG_ORDER[offset];
}

/** 计算天干在地支上的十二长生状态；支持火土同宫（默认）、水土同宫及五行顺行口径。 */
export function getLifeStage(
  stem: string,
  branch: string,
  options: { earthRule?: EarthRule } = {},
): ChangShengState {
  const s = assertStem(stem);
  const b = assertBranch(branch);
  const targetIdx = EARTHLY_BRANCHES.indexOf(b);
  const rule = options.earthRule ?? 'follow-fire';

  if (rule === 'independent') {
    return getElementLifeStage(STEM_WUXING[s], b);
  }

  const table = rule === 'follow-water' ? STEM_CHANGSHENG_START_WATER : STEM_CHANGSHENG_START_FIRE;
  const { start, dir } = table[s];
  const startIdx = EARTHLY_BRANCHES.indexOf(start);
  const offset = dir === 1 ? (targetIdx - startIdx + 12) % 12 : (startIdx - targetIdx + 12) % 12;
  return CHANGSHENG_ORDER[offset];
}

export function isStemHe(a: string, b: string): boolean {
  return TIAN_GAN_HE[assertStem(a)].partner === assertStem(b);
}

export function getStemHeElement(a: string, b: string): Wuxing | null {
  const sa = assertStem(a);
  const sb = assertStem(b);
  return TIAN_GAN_HE[sa].partner === sb ? TIAN_GAN_HE[sa].wuxing : null;
}

export function isStemChong(a: string, b: string): boolean {
  return TIAN_GAN_CHONG[assertStem(a)] === assertStem(b);
}

export function isLiuhe(a: string, b: string): boolean {
  return LIUHE_MAP[assertBranch(a)] === assertBranch(b);
}

export function isLiuchong(a: string, b: string): boolean {
  return LIUCHONG_MAP[assertBranch(a)] === assertBranch(b);
}

export function isAnhe(a: string, b: string): boolean {
  return ANHE_MAP[assertBranch(a)] === assertBranch(b);
}

export function isLiuhai(a: string, b: string): boolean {
  return LIUHAI_MAP[assertBranch(a)] === assertBranch(b);
}

export function isLiupo(a: string, b: string): boolean {
  return LIUPO_MAP[assertBranch(a)] === assertBranch(b);
}

export function getSanxingType(branch: string): SanxingType {
  return SANXING_TYPES[assertBranch(branch)] as SanxingType;
}

export function getSanxingPairType(a: string, b: string): SanxingType | undefined {
  return isSanxing(a, b) ? getSanxingType(a) : undefined;
}

export function isSanxing(a: string, b: string): boolean {
  const ba = assertBranch(a);
  const bb = assertBranch(b);
  return BRANCH_SANXING[ba].includes(bb);
}

function matchBranchGroup(branches: readonly string[], groups: Record<string, readonly EarthlyBranch[]>): string | null {
  const unique = new Set(branches.map((branch) => assertBranch(branch)));
  for (const [name, members] of Object.entries(groups)) {
    if (members.every((m) => unique.has(m))) return name;
  }
  return null;
}

export function isSanhe(branches: readonly string[]): string | null {
  return matchBranchGroup(branches, SANHE_GROUPS);
}

export interface SanheRelation {
  kind: '全三合' | '生旺半合' | '旺墓半合' | '拱合';
  element: Wuxing;
  bureau: string;
}

const sanheGroups = Object.entries(SANHE_GROUPS);
function findSanheRelation(branches: readonly string[], acceptFull: boolean): SanheRelation | null {
  const unique = new Set(branches.map((branch) => assertBranch(branch)));
  let partial: SanheRelation | null = null;
  for (const [bureau, [birth, cardinal, tomb]] of sanheGroups) {
    const b = unique.has(birth), c = unique.has(cardinal), t = unique.has(tomb);
    const element = SANHE_WUXING[bureau];
    if (b && c && t) {
      if (acceptFull) return { kind: '全三合', element, bureau };
      continue;
    }
    if (c && (b || t) && (!partial || partial.kind === '拱合')) {
      partial = { kind: b ? '生旺半合' : '旺墓半合', element, bureau };
    } else if (b && t && !partial) {
      partial = { kind: '拱合', element, bureau };
    }
  }
  return partial;
}

/** 完整三合优先，其次取含中神的半合，最后才取两端拱合。 */
export function classifySanheRelation(branches: readonly string[]): SanheRelation | null {
  return findSanheRelation(branches, true);
}

export function isHalfSanhe(branches: readonly string[], options?: { allowGongHe?: boolean }): string | null {
  const relation = findSanheRelation(branches, false);
  if (!relation || (relation.kind === '拱合' && !options?.allowGongHe)) return null;
  return relation.bureau;
}

export function isSanhui(branches: readonly string[]): string | null {
  return matchBranchGroup(branches, SANHUI_GROUPS);
}

export function getHiddenStems(branch: string): HeavenlyStem[] {
  return [...BRANCH_HIDDEN_STEMS[assertBranch(branch)]];
}

export function getHiddenMainStem(branch: string): HeavenlyStem {
  return BRANCH_HIDDEN_STEMS[assertBranch(branch)][0];
}

export function getHiddenMediumStem(branch: string): HeavenlyStem | undefined {
  return BRANCH_HIDDEN_STEMS[assertBranch(branch)][1];
}

export function getHiddenResidualStem(branch: string): HeavenlyStem | undefined {
  return BRANCH_HIDDEN_STEMS[assertBranch(branch)][2];
}
