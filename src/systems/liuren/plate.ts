import catalog from './data/plate-catalog.json';
import ruleData from './data/plate-tables.json';
import type { LiurenPlateItem } from './types';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS } from '../calendar';
import { getBranchIndex, isKe } from '../calendar';
import { BRANCH_WUXING, assertBranch, assertStem, getElementRelation, getXunHead, STEM_WUXING, type EarthlyBranch, type HeavenlyStem } from '../ganzhi-foundation';
import { TIANYI_DAY_NIGHT_TABLES } from '../shared/shensha-tables';

export const DIZHI = EARTHLY_BRANCHES;
export const TIANGAN = HEAVENLY_STEMS;
export { DAYTIME_BRANCHES } from '../nobleman-day-night';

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

const REVERSE_GENERAL_GROUND_BRANCHES = new Set(catalog.REVERSE_GENERAL_GROUND_BRANCHES);
export function isLiurenNoblemanReversed(noblemanGround: string): boolean {
  return REVERSE_GENERAL_GROUND_BRANCHES.has(noblemanGround);
}
export const DAY_STEM_RESIDENCE_MAP: Record<string, string> = ruleData.DAY_STEM_RESIDENCE_MAP;

function assertDayNight(value: string): asserts value is '昼占' | '夜占' {
  if (value !== '昼占' && value !== '夜占') {
    throw new Error('昼夜占必须是“昼占”或“夜占”。');
  }
}

export function describeRelation(sourceBranch: string, targetBranch: string) {
  const sourceElement = getGanZhiWuxing(sourceBranch);
  const targetElement = getGanZhiWuxing(targetBranch);
  const relation = getElementRelation(sourceElement, targetElement);
  if (relation === '比和') return '比和';
  if (relation === '生' || relation === '克') return `${sourceElement}${relation}${targetElement}`;
  return `${targetElement}${relation === '被生' ? '生' : '克'}${sourceElement}`;
}

export function getGanZhiWuxing(value: string) {
  if (Object.hasOwn(STEM_WUXING, value)) {
    return STEM_WUXING[value as HeavenlyStem];
  }
  if (Object.hasOwn(BRANCH_WUXING, value)) {
    return BRANCH_WUXING[value as EarthlyBranch];
  }
  throw new Error(`无法识别干支 "${value}" 的五行属性。`);
}

export function isBranchKe(sourceBranch: string, targetBranch: string) {
  const sourceElement = getGanZhiWuxing(sourceBranch);
  const targetElement = getGanZhiWuxing(targetBranch);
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
  const pair = TIANYI_DAY_NIGHT_TABLES[guiRenTable][dayStem];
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
  const direction = isLiurenNoblemanReversed(noblemanGround) ? -1 : 1;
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
