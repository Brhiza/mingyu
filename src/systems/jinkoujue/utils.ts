import tables from './utils-data.json';
import type { JinkoujueData } from './types';
import { HEAVENLY_STEMS, getBranchIndex, isKe, isSheng } from '../calendar';
import type {
  JinkoujueFourPosition,
  JinkoujueGuiRenTable,
  JinkoujuePositionName,
  JinkoujueYinYang,
} from './types';

export function getJinkouPositionRole(name: JinkoujuePositionName): string {
  return tables.positionRoles[name];
}

const VALID_WUXING = new Set(['木', '火', '土', '金', '水']);

export function getJinkoujueElementRelation(
  sourceElement: string,
  targetElement: string,
): '比和' | '生' | '被生' | '克' | '被克' {
  if (!VALID_WUXING.has(sourceElement) || !VALID_WUXING.has(targetElement)) {
    throw new Error(`金口诀四位五行无效：${sourceElement || '空'} -> ${targetElement || '空'}。`);
  }
  if (sourceElement === targetElement) return '比和';
  if (isSheng(sourceElement, targetElement)) return '生';
  if (isSheng(targetElement, sourceElement)) return '被生';
  if (isKe(sourceElement, targetElement)) return '克';
  return '被克';
}

const FORWARD_NOBLEMAN_BRANCHES = new Set(['亥', '子', '丑', '寅', '卯', '辰']);
const guiShenSequence = Object.keys(tables.guiShen) as Array<keyof typeof tables.guiShen>;
const guiShenAttributes = tables.guiShen as Record<(typeof guiShenSequence)[number], {
  stem: string; branch: string; element: string; yinYang: JinkoujueYinYang;
}>;
const noblemanTable: Record<string, { day: string; night: string }> = tables.nobleman;
const alternateNoblemanTable: typeof noblemanTable = { ...noblemanTable, ...tables.alternateNobleman };

export function getJinkouNoblemanBranch(
  dayStem: string,
  dayNight: '昼占' | '夜占',
  guiRenTable: JinkoujueGuiRenTable = 'jia-wu-geng-chou-wei',
): string {
  if (guiRenTable !== 'jia-wu-geng-chou-wei' && guiRenTable !== 'jia-yang-wu-geng-niu') {
    throw new Error(`未知的金口诀贵人起例口诀: ${String(guiRenTable)}`);
  }
  const table = guiRenTable === 'jia-yang-wu-geng-niu' ? alternateNoblemanTable : noblemanTable;
  const pair = table[dayStem];
  if (!pair) throw new Error(`无法识别日干“${dayStem}”的金口诀贵人起例。`);
  return dayNight === '昼占' ? pair.day : pair.night;
}

export function getGuiShenOnDiFen(noblemanBranch: string, diFenBranch: string) {
  const noblemanIndex = getBranchIndex(noblemanBranch);
  const diFenIndex = getBranchIndex(diFenBranch);
  if (noblemanIndex < 0 || diFenIndex < 0) throw new Error('金口诀贵神起例参数包含无效地支。');
  const isForward = FORWARD_NOBLEMAN_BRANCHES.has(noblemanBranch);
  const step = isForward
    ? (diFenIndex - noblemanIndex + 12) % 12
    : (noblemanIndex - diFenIndex + 12) % 12;
  const god = guiShenSequence[step];
  const attributes = god ? guiShenAttributes[god] : undefined;
  if (!god || !attributes) {
    throw new Error(`金口诀贵神“${god || '空'}”缺少本属数据。`);
  }
  return {
    god,
    direction: isForward ? ('顺布' as const) : ('逆布' as const),
    ...attributes,
  };
}

/** 五子元遁：甲己还加甲，乙庚丙作初，丙辛从戊起，丁壬庚子居，戊癸何方发，壬子是真途。 */
const WUZI_YUAN_STEM: Record<string, string> = tables.wuziYuanStem;

export function getYuanStemOnBranch(dayStem: string, branch: string): string {
  const startStem = WUZI_YUAN_STEM[dayStem];
  if (!startStem) {
    throw new Error(`无法识别日干 "${dayStem}" 的五子元遁起干。`);
  }
  const startStemIndex = HEAVENLY_STEMS.indexOf(startStem as (typeof HEAVENLY_STEMS)[number]);
  const branchIndex = getBranchIndex(branch);
  if (startStemIndex < 0 || branchIndex < 0) {
    throw new Error(`五子元遁计算失败：日干 ${dayStem}，地支 ${branch}`);
  }
  return HEAVENLY_STEMS[(startStemIndex + branchIndex) % HEAVENLY_STEMS.length];
}

export function formatJinkoujuePositionPromptText(
  position: Pick<
    JinkoujueFourPosition,
    | 'name'
    | 'branch'
    | 'stem'
    | 'god'
    | 'element'
    | 'elementBasis'
    | 'yinYang'
    | 'seasonState'
    | 'isVoid'
    | 'stemElement'
  >,
): string {
  return [
    `${position.name}${position.stem || ''}${position.branch}`,
    position.god ? `乘${position.god}` : '',
    `${position.yinYang}${position.element}（按${position.elementBasis}）`,
    position.stemElement && position.elementBasis !== '人元干'
      ? `遁干${position.stem}属${position.stemElement}`
      : '',
    `月令${position.seasonState}`,
    position.elementBasis === '人元干' ? '' : position.isVoid ? '旬空' : '不空',
  ]
    .filter(Boolean)
    .join('；');
}

type Positions = JinkoujueData['positions'];
type PositionKey = keyof Positions;

const positionKeys: Record<JinkoujuePositionName, PositionKey> = {
  地分: 'diFen', 将神: 'jiangShen', 贵神: 'guiShen', 人元: 'renYuan',
};

export function getJinkouPosition(positions: Positions, name: JinkoujuePositionName) {
  const position = positions[positionKeys[name]];
  if (position?.name === name) return position;
  for (const candidate of Object.values(positions)) {
    if (candidate.name === name) return candidate;
  }
  return undefined;
}

export const relationPairs = [
  ['guiToJiang', 'gui-jiang', 'guiShen', 'jiangShen'],
  ['guiToRen', 'gui-ren', 'guiShen', 'renYuan'],
  ['renToJiang', 'ren-jiang', 'renYuan', 'jiangShen'],
  ['jiangToDi', 'jiang-di', 'jiangShen', 'diFen'],
  ['renToDi', 'ren-di', 'renYuan', 'diFen'],
  ['guiToDi', 'gui-di', 'guiShen', 'diFen'],
] as const satisfies ReadonlyArray<readonly [keyof JinkoujueData['relations'], string, PositionKey, PositionKey]>;
