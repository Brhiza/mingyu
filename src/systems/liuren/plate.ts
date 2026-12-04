import catalog from './data/plate-catalog.json';
import ruleData from './data/plate-tables.json';
import type { LiurenPlateItem } from './types';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS } from '../calendar';
import { getBranchIndex, isKe, isSheng } from '../calendar';
import { BAZI_RELATION_MAPPINGS, GANZHI_RELATION_TABLES } from './relations';
import { getXunHead } from '../ganzhi-foundation';

export const DIZHI = EARTHLY_BRANCHES;
export const TIANGAN = HEAVENLY_STEMS;
export { DAYTIME_BRANCHES } from '../nobleman-day-night';
const VALID_WUXING = new Set(catalog.VALID_WUXING);

/**
 * 十二天将（《大六壬大全》天将体系）：
 * 贵人、螣蛇、朱雀、六合、勾陈、青龙、天空、白虎、太常、玄武、太阴、天后。
 * 十二天将分属各干支，以下只保留可由《天将总论》《十二将释》直接核验的属性。
 */
export const TIANJIANG = ruleData.TIANJIANG as unknown as readonly [
  '贵人', '螣蛇', '朱雀', '六合', '勾陈', '青龙', '天空', '白虎', '太常', '玄武', '太阴', '天后',
];

export type TianJiangName = (typeof TIANJIANG)[number];

/** 十二天将五行、阴阳及类象据《大六壬大全》卷二《天将总论》《十二将释》。 */
export const TIANJIANG_ATTRIBUTES = ruleData.TIANJIANG_ATTRIBUTES as Record<
  TianJiangName,
  {
    wuxing: string; // 天将五行
    yinYang: '阳' | '阴';
    category: string; // 人事分类
    description: string; // 传统类象摘要
  }
>;

export type LiurenGuiRenTable = 'jia-wu-geng-chou-wei' | 'jia-yang-wu-geng-niu';

export const GUIREN_BRANCH_BY_STEM: Record<string, { day: string; night: string }> = ruleData.GUIREN_BRANCH_BY_STEM;
export const GUIREN_BRANCH_BY_STEM_OLD: Record<string, { day: string; night: string }> = ruleData.GUIREN_BRANCH_BY_STEM_OLD;
const REVERSE_GENERAL_GROUND_BRANCHES = new Set(catalog.REVERSE_GENERAL_GROUND_BRANCHES);
export const DAY_STEM_RESIDENCE_MAP: Record<string, string> = ruleData.DAY_STEM_RESIDENCE_MAP;

function assertBranch(value: string, label: string): void {
  if (!DIZHI.includes(value as (typeof DIZHI)[number])) {
    throw new Error(`${label}必须是有效地支。`);
  }
}

function assertStem(value: string, label: string): void {
  if (!TIANGAN.includes(value as (typeof TIANGAN)[number])) {
    throw new Error(`${label}必须是有效天干。`);
  }
}

function assertDayNight(value: string): asserts value is '昼占' | '夜占' {
  if (value !== '昼占' && value !== '夜占') {
    throw new Error('昼夜占必须是“昼占”或“夜占”。');
  }
}

export function describeRelation(sourceBranch: string, targetBranch: string) {
  const sourceElement = getGanZhiWuxing(sourceBranch);
  const targetElement = getGanZhiWuxing(targetBranch);
  if (sourceElement === targetElement) {
    return '比和';
  }
  if (isSheng(sourceElement, targetElement)) {
    return `${sourceElement}生${targetElement}`;
  }
  if (isSheng(targetElement, sourceElement)) {
    return `${targetElement}生${sourceElement}`;
  }
  if (isKe(sourceElement, targetElement)) {
    return `${sourceElement}克${targetElement}`;
  }
  if (isKe(targetElement, sourceElement)) {
    return `${targetElement}克${sourceElement}`;
  }

  return `${sourceElement}与${targetElement}杂见`;
}

export function getGanZhiWuxing(value: string) {
  const stemIndex = TIANGAN.indexOf(value as (typeof TIANGAN)[number]);
  if (stemIndex >= 0) {
    const element = BAZI_RELATION_MAPPINGS.BASIC_MAPPINGS.STEM_WUXING[stemIndex];
    if (!VALID_WUXING.has(element)) {
      throw new Error(`天干 ${value} 的五行数据缺失。`);
    }
    return element;
  }
  const element = GANZHI_RELATION_TABLES.BRANCH_WUXING[value];
  if (!VALID_WUXING.has(element)) {
    throw new Error(`无法识别干支 "${value}" 的五行属性。`);
  }
  return element;
}

export function isBranchKe(sourceBranch: string, targetBranch: string) {
  const sourceElement = getGanZhiWuxing(sourceBranch);
  const targetElement = getGanZhiWuxing(targetBranch);
  return isKe(sourceElement, targetElement);
}

export function isElementKe(sourceElement: string, targetElement: string) {
  if (!VALID_WUXING.has(sourceElement) || !VALID_WUXING.has(targetElement)) {
    throw new Error(
      `大六壬五行比较参数无效：${sourceElement || '空'} -> ${targetElement || '空'}。`,
    );
  }

  return isKe(sourceElement, targetElement);
}

export function getNoblemanBranch(
  dayStem: string,
  dayNight: '昼占' | '夜占',
  guiRenTable: LiurenGuiRenTable = 'jia-wu-geng-chou-wei',
) {
  assertStem(dayStem, '日干');
  assertDayNight(dayNight);
  if (guiRenTable !== 'jia-wu-geng-chou-wei' && guiRenTable !== 'jia-yang-wu-geng-niu') {
    throw new Error(`未知的贵人起例口诀：${String(guiRenTable)}`);
  }
  const table = guiRenTable === 'jia-yang-wu-geng-niu' ? GUIREN_BRANCH_BY_STEM_OLD : GUIREN_BRANCH_BY_STEM;
  const pair = table[dayStem];
  return dayNight === '昼占' ? pair.day : pair.night;
}

export function getUpperByUnder(plate: LiurenPlateItem[], under: string) {
  assertBranch(under, '地盘地支');
  const item = plate.find((entry) => entry.under === under);
  if (!item) {
    throw new Error(`天盘中找不到地盘地支 "${under}"。`);
  }
  return item.branch;
}

export function getUnderByUpper(plate: LiurenPlateItem[], upper: string) {
  return getPlateItemByBranch(plate, upper).under;
}

export function buildHeavenlyPlate(args: {
  monthLeader: string;
  divinationBranch: string;
  noblemanBranch: string;
  dayNight: '昼占' | '夜占';
}) {
  assertBranch(args.monthLeader, '月将');
  assertBranch(args.divinationBranch, '占时地支');
  assertBranch(args.noblemanBranch, '贵人地支');
  assertDayNight(args.dayNight);
  const size = DIZHI.length;
  const offset = getBranchIndex(args.divinationBranch) - getBranchIndex(args.monthLeader);
  const nobleman = getBranchIndex(args.noblemanBranch);
  const noblemanGround = DIZHI[(nobleman + offset + size) % size];
  const direction = REVERSE_GENERAL_GROUND_BRANCHES.has(noblemanGround) ? -1 : 1;
  return DIZHI.map((under, index): LiurenPlateItem => {
    const heavenIndex = (index - offset + size) % size;
    const branch = DIZHI[heavenIndex];
    const god = TIANJIANG[(direction * (heavenIndex - nobleman) + size) % size];
    if (!god || !TIANJIANG.includes(god)) throw new Error(`上神 ${branch} 的十二天将映射缺失。`);
    return { branch, under, god };
  });
}

export function placeLiurenXunStems(plate: readonly LiurenPlateItem[], dayGanZhi: string) {
  const xunStart = getBranchIndex(getXunHead(dayGanZhi)[1]);
  return plate.map((item) => {
    const index = (getBranchIndex(item.branch) - xunStart + DIZHI.length) % DIZHI.length;
    return { ...item, xunStem: index < TIANGAN.length ? TIANGAN[index] : null, isVoid: index >= TIANGAN.length };
  });
}

export function getPlateItemByBranch<T extends LiurenPlateItem>(plate: readonly T[], branch: string) {
  assertBranch(branch, '天盘地支');
  const item = plate.find((entry) => entry.branch === branch);
  if (!item) {
    throw new Error(`天盘中找不到上神地支 "${branch}"。`);
  }
  return item;
}

export function getDayStemResidence(dayStem: string) {
  assertStem(dayStem, '日干');
  const residence = DAY_STEM_RESIDENCE_MAP[dayStem];
  if (!residence) {
    throw new Error(`日干寄宫数据缺失：${dayStem}`);
  }
  return residence;
}
