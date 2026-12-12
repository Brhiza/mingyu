import referenceData from './data/chart-data.json';
import hexagramsData from '../huangji-hexagrams.json';
import tables from './data/tables.json';
import { indexBy } from '../shared/declarative';
import { LIUCHONG_MAP } from '../ganzhi-foundation';
import { isLiuchong, isLiuhe, isSanxing, getSanxingType } from './relations';

export const TRIGRAM_NAJIA_STEMS: Readonly<Record<string, readonly [string, string]>> = {
  乾: ['甲', '壬'], 坤: ['乙', '癸'], 震: ['庚', '庚'], 巽: ['辛', '辛'],
  坎: ['戊', '戊'], 离: ['己', '己'], 艮: ['丙', '丙'], 兑: ['丁', '丁'],
};

export function getHexagramNajiaStems(lowerTrigram?: string, upperTrigram?: string): { inner: string; outer: string } {
  return {
    inner: TRIGRAM_NAJIA_STEMS[lowerTrigram || '乾']?.[0] ?? '',
    outer: TRIGRAM_NAJIA_STEMS[upperTrigram || '乾']?.[1] ?? '',
  };
}

export function getMonthBreakBranch(monthGanzhi?: string): string | undefined {
  const branch = monthGanzhi?.[1];
  return branch ? (LIUCHONG_MAP as Partial<Record<string, string>>)[branch] : undefined;
}
import type { LiuyaoFanFuKind, LiuyaoFanFuRelationItem, LiuyaoFanFuRelations } from './types';

const elementByBranch = new Map(Object.entries(tables.wuxing).flatMap(([element, branches]) =>
  branches.map((branch) => [branch, element] as const),
));
const hexagramsByName = indexBy(hexagramsData, (item) => item.name);
export const hexagramsByBinary = indexBy(hexagramsData, (item) => item.binarySymbol);
const liuqinRelations: Record<string, Record<string, string>> = tables.liuqinRelations;
const hexagramNaJia: Record<string, string[]> = tables.hexagramNaJia;
const palaces: Record<string, { name: string; wuxing: string }> = tables.palaces;
export const hexagramPalaceMap: Record<string, string> = tables.hexagramPalaceMap;
export const palaceHexagrams: Record<string, string[]> = tables.palaceHexagrams;

export type LiuyaoHexagramRelation = '六合卦' | '六冲卦';
export type LiuyaoPalaceStage =
  '首卦' | '一世' | '二世' | '三世' | '四世' | '五世' | '游魂' | '归魂';

const LIUYAO_FANYIN_TRIGRAM_PAIRS: Record<string, string[]> = referenceData.LIUYAO_FANYIN_TRIGRAM_PAIRS;

/** 《增删卜易》：初四、二五、三上逐对六合或六冲，才构成整卦关系。 */
export function getLiuyaoHexagramRelation(hexagramName: string): LiuyaoHexagramRelation | null {
  const branches = getNaJiaBranches(hexagramName);
  const rules = [['六合卦', isLiuhe], ['六冲卦', isLiuchong]] as const;
  return rules.find(([, match]) => [0, 1, 2].every((index) => match(branches[index], branches[index + 3])))?.[0] ?? null;
}

export function getLiuyaoHexagramRelations(
  originalName: string,
  changedName: string | undefined,
  hasChangingYaos: boolean,
) {
  const original = getLiuyaoHexagramRelation(originalName);
  const changed = hasChangingYaos && changedName ? getLiuyaoHexagramRelation(changedName) : null;
  const transition =
    original && changed
      ? `${original.slice(0, -1)}变${changed.slice(0, -1)}`
      : null;

  return {
    original,
    changed,
    transition,
  };
}

export function collectSanxingInBranches(
  branches: string[],
): Array<{ branches: string[]; type: string }> {
  const uniqueBranches = Array.from(new Set(branches));
  const result: Array<{ branches: string[]; type: string }> = [];
  const mutualGroups = referenceData.mutualGroups;

  for (const group of mutualGroups) {
    const present = group.filter((branch) => uniqueBranches.includes(branch));
    if (
      present.length === group.length &&
      present.some((branch, index) =>
        present.slice(index + 1).some((other) => isSanxing(branch, other)),
      )
    ) {
      const type = getSanxingType(present[0]);
      if (type) {
        result.push({ branches: present, type });
      }
    }
  }

  for (const branch of ['辰', '午', '酉', '亥'] as const) {
    if (branches.filter((item) => item === branch).length >= 2 && isSanxing(branch, branch)) {
      const type = getSanxingType(branch);
      if (type) {
        result.push({ branches: [branch, branch], type });
      }
    }
  }

  return result;
}

function getRequiredHexagramData(hexagramName: string) {
  const hexagram = hexagramsByName.get(hexagramName);
  if (!hexagram) throw new Error(`找不到卦象 "${hexagramName}"。`);
  return hexagram;
}

function getNaJiaBranches(hexagramName: string) {
  getRequiredHexagramData(hexagramName);
  const branches = hexagramNaJia[hexagramName];
  if (!branches || branches.length !== 6) throw new Error(`找不到卦象 "${hexagramName}" 的完整纳甲信息。`);
  return branches;
}

function isTrigramFanyin(originalTrigram: string, changedTrigram: string) {
  return LIUYAO_FANYIN_TRIGRAM_PAIRS[originalTrigram]?.includes(changedTrigram) ?? false;
}

const fanfuRules: Record<LiuyaoFanFuKind, { label: string; description: string }> = referenceData.fanfuRules;
const trigramScopes = [['lower', '内卦', 0], ['upper', '外卦', 3]] as const;

/**
 * 判断六爻卦变层面的反吟、伏吟。
 *
 * 《增删卜易》“反吟伏吟”：
 * - 卦反吟：乾巽、坎离、震兑、坤艮相变，另保留原书乾坤相变卦例。
 * - 爻反吟：对应爻纳甲地支逐位相冲。
 * - 伏吟：卦有动变，但变后六爻纳甲地支不变，并分内卦、外卦、内外。
 */
export function getLiuyaoFanFuRelations(
  originalName: string,
  changedName: string | undefined,
  hasChangingYaos: boolean,
): LiuyaoFanFuRelations {
  const empty: LiuyaoFanFuRelations = { fanyin: [], fuyin: [], labels: [] };
  const original = getRequiredHexagramData(originalName);
  const originalBranches = getNaJiaBranches(originalName);

  if (!hasChangingYaos || !changedName) return empty;

  const changed = getRequiredHexagramData(changedName);
  const changedBranches = getNaJiaBranches(changedName);

  const matches = trigramScopes.map(([key, scope, offset]) => {
    const before = originalBranches.slice(offset, offset + 3);
    const after = changedBranches.slice(offset, offset + 3);
    const clash = before.every((branch, index) => isLiuchong(branch, after[index]));
    const transform = isTrigramFanyin(original[key], changed[key]);
    const fuyin = original[key] !== changed[key] && before.every((branch, index) => branch === after[index]);
    return { scope, kind: clash ? '爻反吟' : transform ? '卦反吟' : null, fuyin,
      text: `${scope}${original[key]}变${changed[key]}` } as const;
  });
  const describe = (kind: LiuyaoFanFuKind, sides: typeof matches): LiuyaoFanFuRelationItem[] => {
    if (!sides.length) return [];
    const scope = sides.length === 2 ? '内外' : sides[0].scope;
    const rule = fanfuRules[kind];
    return [{ kind, scope, label: scope + rule.label,
      description: `${sides.map(({ text }) => text).join('，')}，${rule.description}` }];
  };
  const [lower, upper] = matches;
  const fanyin = lower.kind && lower.kind === upper.kind
    ? describe(lower.kind, matches)
    : matches.flatMap((side) => side.kind ? describe(side.kind, [side]) : []);
  const fuyin = describe('伏吟', matches.filter((side) => side.fuyin));

  return {
    fanyin,
    fuyin,
    labels: [...fanyin, ...fuyin].map((item) => item.label),
  };
}

/**
 * 寻宫：根据卦名查找其所属的八宫
 * @param hexagramName 卦名，如“乾为天”
 * @returns 返回该卦所属的宫位对象，包含五行属性
 */
export function findPalace(hexagramName: string) {
  const palaceName = hexagramPalaceMap[hexagramName as keyof typeof hexagramPalaceMap];
  const palace = palaces[palaceName as keyof typeof palaces];
  if (!palace) throw new Error(`找不到卦象 "${hexagramName}" 的所属宫位。`);
  return { ...palace };
}

export function getNaJiaAndLiuQin(name: string, { wuxing }: { name: string; wuxing: string }) {
  const branches = hexagramNaJia[name];
  if (!branches) throw new Error(`找不到卦象 "${name}" 的纳甲信息。`);
  return Array.from({ length: 6 }, (_, index) => {
    const dizhi = branches[index];
    const element = elementByBranch.get(dizhi);
    if (!element) throw new Error(`无法根据地支 "${dizhi}" 推导五行属性。`);
    const palaceRelatives = liuqinRelations[wuxing];
    if (!palaceRelatives) throw new Error(`找不到宫位五行 "${wuxing}" 的六亲关系。`);
    const liuqin = palaceRelatives[element];
    if (!liuqin) throw new Error(`找不到 "${wuxing}" 与 "${element}" 的六亲关系。`);
    return { dizhi, wuxing: element, liuqin };
  });
}

const palaceStages = referenceData.palaceStages as LiuyaoPalaceStage[];
const palaceStageByName = new Map(Object.entries(palaceHexagrams).map(([palace, names]) => [
  palace, new Map(names.map((name, index) => [name, palaceStages[index]])),
]));
export const worldByStage: Record<LiuyaoPalaceStage, number> = referenceData.worldByStage;

export function getLiuyaoPalaceStage(hexagramName: string, palaceName?: string): LiuyaoPalaceStage {
  const resolvedPalaceName = palaceName || hexagramPalaceMap[hexagramName];
  const stages = palaceStageByName.get(resolvedPalaceName);
  if (!stages) throw new Error(`找不到宫位 "${resolvedPalaceName}" 的卦象列表。`);
  const stage = stages.get(hexagramName);
  if (!stage) throw new Error(`卦象 "${hexagramName}" 不在宫位 "${resolvedPalaceName}" 的列表中。`);
  return stage;
}

type SpecialPattern = {
  specialPattern?: '静卦' | '独静卦' | '全动卦' | '乾卦用九' | '坤卦用六';
  specialAdvice?: string;
  isChaotic: boolean;
  chaoticReason?: string;
};
const specialPatterns: Partial<Record<number, SpecialPattern>> = referenceData.specialPatterns as Partial<Record<number, SpecialPattern>>;
const allMovingPurePatterns = new Map<string, SpecialPattern>(referenceData.allMovingPurePatterns as [string, SpecialPattern][]);

export function getSpecialPattern(changingCount: number, mainHexagramName: string): SpecialPattern {
  const pure = changingCount === 6 ? allMovingPurePatterns.get(mainHexagramName) : undefined;
  return { ...pure ?? specialPatterns[changingCount] ?? { isChaotic: false } };
}
