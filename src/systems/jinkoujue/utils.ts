import tables from './utils-data.json';
import type { JinkoujueData } from './types';
import { HEAVENLY_STEMS, getBranchIndex } from '../calendar';
import { tryGetElementRelation } from '../ganzhi-foundation';
import { TIANYI_DAY_NIGHT_TABLES } from '../shared/shensha-tables';
import type {
  JinkoujueFourPosition,
  JinkoujueGuiRenTable,
  JinkoujuePositionName,
  JinkoujueYinYang,
} from './types';

export function getJinkouPositionRole(name: JinkoujuePositionName): string {
  return tables.positionRoles[name];
}

export function getJinkoujueElementRelation(
  sourceElement: string,
  targetElement: string,
): '比和' | '生' | '被生' | '克' | '被克' {
  const relation = tryGetElementRelation(sourceElement, targetElement);
  if (!relation) {
    throw new Error(`金口诀四位五行无效：${sourceElement || '空'} -> ${targetElement || '空'}。`);
  }
  return relation;
}

const FORWARD_NOBLEMAN_BRANCHES = new Set(['亥', '子', '丑', '寅', '卯', '辰']);
const guiShenSequence = Object.keys(tables.guiShen) as Array<keyof typeof tables.guiShen>;
const guiShenAttributes = tables.guiShen as Record<(typeof guiShenSequence)[number], {
  stem: string; branch: string; element: string; yinYang: JinkoujueYinYang;
}>;

export function getJinkouNoblemanBranch(
  dayStem: string,
  dayNight: '昼占' | '夜占',
  guiRenTable: JinkoujueGuiRenTable = 'jia-wu-geng-chou-wei',
): string {
  if (guiRenTable !== 'jia-wu-geng-chou-wei' && guiRenTable !== 'jia-yang-wu-geng-niu') {
    throw new Error(`未知的金口诀贵人起例口诀: ${String(guiRenTable)}`);
  }
  const pair = TIANYI_DAY_NIGHT_TABLES[guiRenTable][dayStem];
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
export function getYuanStemOnBranch(dayStem: string, branch: string): string {
  const dayStemIndex = HEAVENLY_STEMS.indexOf(dayStem as (typeof HEAVENLY_STEMS)[number]);
  if (dayStemIndex < 0) {
    throw new Error(`无法识别日干 "${dayStem}" 的五子元遁起干。`);
  }
  const branchIndex = getBranchIndex(branch);
  if (branchIndex < 0) {
    throw new Error(`五子元遁计算失败：日干 ${dayStem}，地支 ${branch}`);
  }
  const startStemIndex = (dayStemIndex % 5) * 2;
  return HEAVENLY_STEMS[(startStemIndex + branchIndex) % HEAVENLY_STEMS.length];
}

export interface JinkoujuePositionFormatOptions {
  includeElementBasis?: boolean;
  omitNonVoid?: boolean;
  voidTextOverride?: string;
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
  options: JinkoujuePositionFormatOptions = {},
): string {
  const { includeElementBasis = true, omitNonVoid = false, voidTextOverride } = options;
  const voidPart = voidTextOverride
    ?? (position.elementBasis === '人元干' ? '' : position.isVoid ? '旬空' : omitNonVoid ? '' : '不空');
  return [
    `${position.name}${position.elementBasis === '人元干' ? position.stem || '' : `${position.stem || ''}${position.branch}`}`,
    position.god ? `乘${position.god}` : '',
    `${position.yinYang}${position.element}${includeElementBasis ? `（按${position.elementBasis}）` : ''}`,
    position.stemElement && position.elementBasis !== '人元干'
      ? `遁干${position.stem}属${position.stemElement}`
      : '',
    `月令${position.seasonState}`,
    voidPart,
  ]
    .filter(Boolean)
    .join('；');
}

export function formatJinkoujueMainLine(
  yinYangRule: string,
  usePositionText: string,
  positions: JinkoujueData['positions'],
  movements: readonly JinkoujueData['movements'][number][],
): string {
  const { renYuan, guiShen, jiangShen, diFen } = positions;
  const movementSummary = movements.length
    ? movements.map((item) => `${item.name}（${item.trigger}）`).join('、')
    : '未触发五动或三动';
  return [
    `阴阳发用：${yinYangRule}，取${usePositionText}为用`,
    `四位：人元${renYuan.stem}、贵神${guiShen.stem}${guiShen.branch}乘${guiShen.god}、将神${jiangShen.stem}${jiangShen.branch}、地分${diFen.branch}`,
    `动爻：${movementSummary}`,
  ].join('；');
}

export function formatJinkoujueSummary(
  mainLine: string,
  positions: JinkoujueData['positions'],
  xunKong: readonly string[],
): string {
  const { diFen, jiangShen, guiShen, renYuan } = positions;
  return [
    mainLine,
    `四位：地分${diFen.branch}、将神${jiangShen.stem}${jiangShen.branch}、贵神${guiShen.stem}${guiShen.branch}乘${guiShen.god}、人元${renYuan.stem}`,
    `空亡：${xunKong.join('、') || '无'}`,
  ].join('。');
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
