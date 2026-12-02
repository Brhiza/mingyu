// 六爻排盘：起卦结果和历法是输入，证据由调用方独立生成。
import type { LiuyaoData } from './types';
import { trueSolarTime } from '../astronomy/true-solar';
import { getTrueSolarDayHour, projectTrueSolarClock } from '../true-solar-clock';
import { resolveLiuyaoZiHourMode } from '../defaults';
import { getDivinationTime, getLegacyDivinationTime, getVoidBranches } from '../calendar';
import { castLiuyao } from './cast';
import { getSixAnimals, isSheng, isKe, isLiuhe, isLiuhai, isSanxing, getSanxingType, getSeasonState, getBranchWuxing, isLiuchong } from './relations';
import { getShiErGong } from './life-stage';
import {
  collectLiuyaoInHexagramSanhe,
  getLiuyaoSanheWithTriggerFromEntries,
} from './sanhe';
import { getLegacyLiuyaoChangeRelation, getLiuyaoChangeDirection, getLiuyaoChangeRelations } from './change';
import hexagramsData from '../huangji-hexagrams.json';
import tables from './tables.json';
const wuxing: Record<string, string[]> = tables.wuxing;
const liuqinRelations: Record<string, Record<string, string>> = tables.liuqinRelations;
const hexagramNaJia: Record<string, string[]> = tables.hexagramNaJia;
const palaces: Record<string, { name: string; wuxing: string }> = tables.palaces;
const hexagramPalaceMap: Record<string, string> = tables.hexagramPalaceMap;
const palaceHexagrams: Record<string, string[]> = tables.palaceHexagrams;

const SHI_YANG_TO_GUA_SHEN: Record<number, string> = {
  1: '子',
  2: '丑',
  3: '寅',
  4: '卯',
  5: '辰',
  6: '巳',
};

const SHI_YIN_TO_GUA_SHEN: Record<number, string> = {
  1: '午',
  2: '未',
  3: '申',
  4: '酉',
  5: '戌',
  6: '亥',
};

export function getLiuyaoGuaShenBranch(shiPosition: number, shiYaoIsYang: boolean): string {
  if (!Number.isInteger(shiPosition) || shiPosition < 1 || shiPosition > 6) {
    throw new Error(`六爻世爻位置无效：${shiPosition}`);
  }
  if (typeof shiYaoIsYang !== 'boolean') {
    throw new Error('六爻世爻阴阳标记必须是布尔值');
  }
  const branch = (shiYaoIsYang ? SHI_YANG_TO_GUA_SHEN : SHI_YIN_TO_GUA_SHEN)[shiPosition];
  if (!branch) {
    throw new Error(`六爻月卦身资料缺失：世爻${shiPosition}，${shiYaoIsYang ? '阳' : '阴'}`);
  }
  return branch;
}

/** 判断爻支是否被日辰相冲；暗动、日破与动爻日冲须在此基础上再按动静旺衰区分。 */
function isDayClash(branch: string, dayBranch: string): boolean {
  return isLiuchong(branch, dayBranch);
}

/**
 * 静爻日冲：月令旺相、旬空冲起或有效明动生扶可为暗动，静爻月破另存其破。
 * 《增删卜易》暗动章、用神元神忌神仇神章的丑土、寅木例均为旬空日冲；
 * 天时章蹇卦戌父例明确静爻月破不能仅因再逢日冲而起用。
 * 这里只定参与资格，旬空、月破与月令旺衰仍各存原身份。
 */
export function isLiuyaoHiddenMove(
  branch: string,
  monthBranch: string,
  dayBranch: string,
  isChanging: boolean,
  isVoid: boolean,
  hasMovingSupport = false,
): boolean {
  if (isChanging || !isLiuchong(branch, dayBranch) || isLiuchong(branch, monthBranch)) {
    return false;
  }
  const yaoElem = getBranchWuxing(branch);
  const season = getSeasonState(yaoElem, monthBranch);
  if (season === '旺' || season === '相' || hasMovingSupport) {
    return true;
  }
  return isVoid && voidCanRise(yaoElem, dayBranch, monthBranch);
}

function voidCanRise(element: string, dayBranch: string, monthBranch: string) {
  return !isKe(getBranchWuxing(dayBranch), element) && !isKe(getBranchWuxing(monthBranch), element);
}

/**
 * 判断是否为月破：爻的地支被月建地支冲克
 */
function isMonthBreak(branch: string, monthBranch: string): boolean {
  return isLiuchong(branch, monthBranch);
}

export interface LiuyaoVoidAssessment {
  status: '假空' | '真空';
  reasons: string[];
  condition: string;
}

/**
 * 依据《增删卜易·旬空章》判定旬空爻为“假空”或“真空”：
 * - 假空：月令旺相、值月建/日辰、得月日生扶、本爻明动/暗动（且未化回头克/化绝）、日冲冲实（非月破）、或得卦中明动/暗动爻生扶。
 * - 真空：月破兼空，或月令休囚死且无月日及动爻生扶、静而不动（或发动化回头克/化绝/化空/化退）兼受克制。
 */
export function classifyLiuyaoVoidStatus(params: {
  yao: Pick<
    LiuyaoData['yaosDetail'][number],
    | 'position'
    | 'najiaDizhi'
    | 'wuxing'
    | 'isChanging'
    | 'isHiddenMove'
    | 'isMonthBreak'
    | 'isDayClash'
    | 'seasonState'
    | 'changeRelations'
    | 'changeDirection'
    | 'changedLifeStage'
  >;
  monthBranch: string;
  dayBranch: string;
  activeYaos?: ReadonlyArray<Pick<LiuyaoData['yaosDetail'][number], 'position' | 'wuxing' | 'isChanging' | 'isHiddenMove'>>;
}): LiuyaoVoidAssessment {
  const { yao, monthBranch, dayBranch, activeYaos = [] } = params;
  const monthElem = getBranchWuxing(monthBranch);
  const dayElem = getBranchWuxing(dayBranch);
  const season = yao.seasonState ?? getSeasonState(yao.wuxing, monthBranch);
  const changeRels = yao.changeRelations ?? [];
  const severeChangeLoss =
    changeRels.includes('回头克') ||
    (yao.changedLifeStage === '绝' && !changeRels.includes('回头生')) ||
    yao.changeDirection === '化退神';

  const falseVoidReasons: string[] = [];
  const trueVoidReasons: string[] = [];

  if (yao.isMonthBreak) {
    trueVoidReasons.push('月破兼空');
  }
  if (season === '旺' || season === '相') {
    falseVoidReasons.push(`月令${season}`);
  } else {
    trueVoidReasons.push(`月令${season}`);
  }
  if (yao.najiaDizhi === monthBranch) falseVoidReasons.push('值月建');
  if (yao.najiaDizhi === dayBranch) falseVoidReasons.push('值日辰');
  if (isSheng(monthElem, yao.wuxing)) falseVoidReasons.push('月建生扶');
  if (isSheng(dayElem, yao.wuxing)) falseVoidReasons.push('日辰生扶');
  if (yao.isHiddenMove) falseVoidReasons.push('日冲冲空为实');
  if (yao.isChanging && !severeChangeLoss) falseVoidReasons.push('明动不为空');
  if (yao.isChanging && severeChangeLoss) {
    trueVoidReasons.push(
      changeRels.includes('回头克')
        ? '动而化回头克'
        : yao.changedLifeStage === '绝'
          ? '动而化绝'
          : '动而化退神',
    );
  }
  const hasActiveSupport = activeYaos.some(
    (other) =>
      other.position !== yao.position &&
      (other.isChanging || other.isHiddenMove) &&
      isSheng(other.wuxing, yao.wuxing),
  );
  if (hasActiveSupport) falseVoidReasons.push('卦中动爻生扶');

  const hasActiveKe = activeYaos.some(
    (other) =>
      other.position !== yao.position &&
      (other.isChanging || other.isHiddenMove) &&
      isKe(other.wuxing, yao.wuxing),
  );
  if (hasActiveKe) trueVoidReasons.push('受动爻克制');
  if (isKe(dayElem, yao.wuxing)) trueVoidReasons.push('受日辰克制');

  // 月破兼空且无值日/日生/动生救应，或休囚死无任何旺相/生扶/动起条件，定为真空
  const isTrueVoid =
    (yao.isMonthBreak &&
      yao.najiaDizhi !== dayBranch &&
      !isSheng(dayElem, yao.wuxing) &&
      !hasActiveSupport) ||
    falseVoidReasons.length === 0;

  if (isTrueVoid) {
    return {
      status: '真空',
      reasons: trueVoidReasons.length ? trueVoidReasons : ['休囚无生扶且静空'],
      condition: '真空无气，须待出空且得旺相值令或有力生扶之期',
    };
  }
  return {
    status: '假空',
    reasons: falseVoidReasons,
    condition: '假空不空，待出空、值日或冲空填实之际起用',
  };
}

export interface LiuyaoMonthBreakAssessment {
  hasRescue: boolean;
  reasons: string[];
  condition: string;
}

/**
 * 依据《增删卜易·月破章》判定月破爻是否存在日建/动变救应条件。
 */
export function evaluateLiuyaoMonthBreakStatus(params: {
  yao: Pick<
    LiuyaoData['yaosDetail'][number],
    | 'position'
    | 'najiaDizhi'
    | 'wuxing'
    | 'isChanging'
    | 'changeRelations'
    | 'changeDirection'
  >;
  dayBranch: string;
  activeYaos?: ReadonlyArray<Pick<LiuyaoData['yaosDetail'][number], 'position' | 'wuxing' | 'isChanging' | 'isHiddenMove'>>;
}): LiuyaoMonthBreakAssessment {
  const { yao, dayBranch, activeYaos = [] } = params;
  const dayElem = getBranchWuxing(dayBranch);
  const reasons: string[] = [];

  if (yao.najiaDizhi === dayBranch) reasons.push('值日辰（破而逢日不破）');
  if (isLiuhe(yao.najiaDizhi, dayBranch)) reasons.push('得日辰六合解破');
  if (isSheng(dayElem, yao.wuxing)) reasons.push('得日辰生扶');
  if (
    yao.isChanging
    && (
      yao.changeRelations?.includes('回头生')
      || yao.changeDirection === '化进神'
      || (!yao.changeRelations?.includes('回头克') && yao.changeDirection !== '化退神')
    )
  ) {
    reasons.push(
      yao.changeDirection === '化进神'
        ? '发动化进神'
        : yao.changeRelations?.includes('回头生')
          ? '发动化回头生'
          : '明动有基（出月不破）',
    );
  }
  if (
    activeYaos.some(
      (other) =>
        other.position !== yao.position &&
        (other.isChanging || other.isHiddenMove) &&
        isSheng(other.wuxing, yao.wuxing),
    )
  ) {
    reasons.push('得卦中动爻生扶');
  }

  return {
    hasRescue: reasons.length > 0,
    reasons,
    condition: reasons.length
      ? `月破有救（${reasons.join('、')}），待出月填实或逢值/合之期起用`
      : '月破且无直接日动生合救应，须待出月补破',
  };
}

export type LiuyaoHexagramRelation = '六合卦' | '六冲卦';
export type LiuyaoFanFuScope = '内卦' | '外卦' | '内外';
export type LiuyaoFanFuKind = '卦反吟' | '爻反吟' | '伏吟';

export interface LiuyaoFanFuRelationItem {
  kind: LiuyaoFanFuKind;
  scope: LiuyaoFanFuScope;
  label: string;
  description: string;
}

export interface LiuyaoFanFuRelations {
  /** 反吟结构，可能同时存在内卦、外卦不同类型 */
  fanyin: LiuyaoFanFuRelationItem[];
  /** 伏吟结构，按动变后纳甲地支不变识别 */
  fuyin: LiuyaoFanFuRelationItem[];
  /** 便于前端与提示词直接展示的标签 */
  labels: string[];
}

export type LiuyaoPalaceStage =
  '首卦' | '一世' | '二世' | '三世' | '四世' | '五世' | '游魂' | '归魂';

const WHOLE_HEXAGRAM_PAIR_INDEXES: Array<[number, number]> = [
  [0, 3],
  [1, 4],
  [2, 5],
];

const LIUYAO_FANYIN_TRIGRAM_PAIRS: Record<string, string[]> = {
  乾: ['巽', '坤'],
  巽: ['乾', '震'],
  坎: ['离'],
  离: ['坎'],
  震: ['兑', '巽'],
  兑: ['震', '艮'],
  坤: ['艮', '乾'],
  艮: ['坤', '兑'],
};

function trimHexagramRelationSuffix(relation: LiuyaoHexagramRelation) {
  return relation.replace(/卦$/, '');
}

/**
 * 判断整卦层面的六合卦/六冲卦。
 * 《增删卜易》六合章、六冲章以初四、二五、三上三组爻支相合/相冲定整卦关系，
 * 如天地否为六合卦、乾为天为六冲卦。
 */
export function getLiuyaoHexagramRelation(hexagramName: string): LiuyaoHexagramRelation | null {
  const branches = getNaJiaBranches(hexagramName);

  if (
    WHOLE_HEXAGRAM_PAIR_INDEXES.every(([lower, upper]) => isLiuhe(branches[lower], branches[upper]))
  ) {
    return '六合卦';
  }

  if (
    WHOLE_HEXAGRAM_PAIR_INDEXES.every(([lower, upper]) =>
      isLiuchong(branches[lower], branches[upper]),
    )
  ) {
    return '六冲卦';
  }

  return null;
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
      ? `${trimHexagramRelationSuffix(original)}变${trimHexagramRelationSuffix(changed)}`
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
  const mutualGroups = [
    ['寅', '巳', '申'],
    ['丑', '戌', '未'],
    ['子', '卯'],
  ];

  for (const group of mutualGroups) {
    const present = group.filter((branch) => uniqueBranches.includes(branch));
    if (
      present.length >= 2 &&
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

function getHexagramDataByName(hexagramName: string) {
  return hexagramsData.find((item) => item.name === hexagramName);
}

function getRequiredHexagramData(hexagramName: string) {
  const hexagram = getHexagramDataByName(hexagramName);
  if (!hexagram) {
    throw new Error(`找不到卦象 "${hexagramName}"。`);
  }
  return hexagram;
}

function getNaJiaBranches(hexagramName: string) {
  getRequiredHexagramData(hexagramName);
  const branches = hexagramNaJia[hexagramName];
  if (!branches || branches.length !== 6) {
    throw new Error(`找不到卦象 "${hexagramName}" 的完整纳甲信息。`);
  }
  return branches;
}

function isTrigramFanyin(originalTrigram: string, changedTrigram: string) {
  return LIUYAO_FANYIN_TRIGRAM_PAIRS[originalTrigram]?.includes(changedTrigram) ?? false;
}

function getScope(lowerMatched: boolean, upperMatched: boolean): LiuyaoFanFuScope | null {
  if (lowerMatched && upperMatched) return '内外';
  if (lowerMatched) return '内卦';
  if (upperMatched) return '外卦';
  return null;
}

function getScopes(scope: LiuyaoFanFuScope): Array<'内卦' | '外卦'> {
  return scope === '内外' ? ['内卦', '外卦'] : [scope];
}

function buildFanyinLabel(kind: Exclude<LiuyaoFanFuKind, '伏吟'>, scope: LiuyaoFanFuScope) {
  if (kind === '爻反吟') {
    return scope === '内外' ? '内外爻反吟' : `${scope}爻反吟`;
  }
  return scope === '内外' ? '内外反吟' : `${scope}反吟`;
}

function buildFanyinDescription(
  kind: Exclude<LiuyaoFanFuKind, '伏吟'>,
  scope: LiuyaoFanFuScope,
  original: { upper: string; lower: string },
  changed: { upper: string; lower: string },
) {
  const parts = getScopes(scope).map((item) =>
    item === '内卦'
      ? `内卦${original.lower}变${changed.lower}`
      : `外卦${original.upper}变${changed.upper}`,
  );
  const rule = kind === '爻反吟' ? '对应纳甲地支逐位相冲' : '按乾巽、坎离、震兑、坤艮相变';
  return `${parts.join('，')}，${rule}`;
}

function buildFuyinDescription(
  scope: LiuyaoFanFuScope,
  original: { upper: string; lower: string },
  changed: { upper: string; lower: string },
) {
  const parts = getScopes(scope).map((item) =>
    item === '内卦'
      ? `内卦${original.lower}变${changed.lower}`
      : `外卦${original.upper}变${changed.upper}`,
  );
  return `${parts.join('，')}，动变后纳甲地支不变`;
}

function pushFanyinItem(
  items: LiuyaoFanFuRelationItem[],
  kind: Exclude<LiuyaoFanFuKind, '伏吟'> | null,
  scope: LiuyaoFanFuScope | null,
  original: { upper: string; lower: string },
  changed: { upper: string; lower: string },
) {
  if (!kind || !scope) {
    return;
  }
  items.push({
    kind,
    scope,
    label: buildFanyinLabel(kind, scope),
    description: buildFanyinDescription(kind, scope, original, changed),
  });
}

/**
 * 判断六爻卦变层面的反吟、伏吟。
 *
 * 《增删卜易》“反吟伏吟”：
 * - 卦反吟：乾巽、坎离、震兑、坤艮相变。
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

  if (!hasChangingYaos || !changedName) {
    return empty;
  }

  const changed = getRequiredHexagramData(changedName);
  const changedBranches = getNaJiaBranches(changedName);

  const lowerYaoFanyin = originalBranches
    .slice(0, 3)
    .every((branch, index) => isLiuchong(branch, changedBranches[index]));
  const upperYaoFanyin = originalBranches
    .slice(3)
    .every((branch, index) => isLiuchong(branch, changedBranches[index + 3]));
  const lowerGuaFanyin = isTrigramFanyin(original.lower, changed.lower);
  const upperGuaFanyin = isTrigramFanyin(original.upper, changed.upper);

  const lowerFanyinKind = lowerYaoFanyin ? '爻反吟' : lowerGuaFanyin ? '卦反吟' : null;
  const upperFanyinKind = upperYaoFanyin ? '爻反吟' : upperGuaFanyin ? '卦反吟' : null;
  const fanyin: LiuyaoFanFuRelationItem[] = [];
  if (lowerFanyinKind && lowerFanyinKind === upperFanyinKind) {
    pushFanyinItem(fanyin, lowerFanyinKind, '内外', original, changed);
  } else {
    pushFanyinItem(fanyin, lowerFanyinKind, lowerFanyinKind ? '内卦' : null, original, changed);
    pushFanyinItem(fanyin, upperFanyinKind, upperFanyinKind ? '外卦' : null, original, changed);
  }

  const lowerFuyin =
    original.lower !== changed.lower &&
    originalBranches.slice(0, 3).every((branch, index) => branch === changedBranches[index]);
  const upperFuyin =
    original.upper !== changed.upper &&
    originalBranches.slice(3).every((branch, index) => branch === changedBranches[index + 3]);
  const fuyinScope = getScope(lowerFuyin, upperFuyin);
  const fuyin: LiuyaoFanFuRelationItem[] = fuyinScope
    ? [
        {
          kind: '伏吟',
          scope: fuyinScope,
          label: fuyinScope === '内外' ? '内外伏吟' : `${fuyinScope}伏吟`,
          description: buildFuyinDescription(fuyinScope, original, changed),
        },
      ]
    : [];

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
function findPalace(hexagramName: string) {
  const palaceName = hexagramPalaceMap[hexagramName as keyof typeof hexagramPalaceMap];
  const palace = palaces[palaceName as keyof typeof palaces];
  if (!palace) {
    throw new Error(`找不到卦象 "${hexagramName}" 的所属宫位。`);
  }
  return { ...palace };
}

/**
 * 纳甲与安六亲
 * @param mainHexagramName 主卦卦名
 * @param palace 主卦所属宫位
 * @returns 返回一个包含六个爻的地支、五行、六亲信息的数组
 */
function getNaJiaAndLiuQin(mainHexagramName: string, palace: { name: string; wuxing: string }) {
  const yaosWithInfo: Array<{ dizhi: string; wuxing: string; liuqin: string }> = [];
  const najiaDizhiArray = hexagramNaJia[mainHexagramName];

  if (!najiaDizhiArray) {
    throw new Error(`找不到卦象 "${mainHexagramName}" 的纳甲信息。`);
  }

  for (let i = 0; i < 6; i++) {
    const dizhi = najiaDizhiArray[i];
    const yaoWuxing = Object.keys(wuxing).find((key) =>
      wuxing[key as keyof typeof wuxing].includes(dizhi),
    );
    if (!yaoWuxing) {
      throw new Error(`无法根据地支 "${dizhi}" 推导五行属性。`);
    }
    const palaceLiuqin = liuqinRelations[palace.wuxing as keyof typeof liuqinRelations];
    if (!palaceLiuqin) {
      throw new Error(`找不到宫位五行 "${palace.wuxing}" 的六亲关系。`);
    }
    const liuqin = palaceLiuqin[yaoWuxing as keyof typeof palaceLiuqin];
    if (!liuqin) {
      throw new Error(`找不到 "${palace.wuxing}" 与 "${yaoWuxing}" 的六亲关系。`);
    }
    yaosWithInfo.push({ dizhi, wuxing: yaoWuxing, liuqin });
  }
  return yaosWithInfo;
}

/**
 * 记录飞伏生克与空破条件（依据《增删卜易·飞伏神章》与《卜筮正宗》）。
 * 当前参数不足以完成出伏或成败判定，因此只返回条件事实及所需的后续核验。
 */
export function evaluateLiuyaoHiddenSpiritInteraction(params: {
  hiddenWuxing: string;
  hiddenVoid: boolean;
  flyingWuxing: string;
  flyingDizhi: string;
  flyingVoid: boolean;
  monthBranch?: string;
}): string {
  const { hiddenWuxing, hiddenVoid, flyingWuxing, flyingDizhi, flyingVoid, monthBranch } = params;
  const conditions: string[] = [];

  // 《增删卜易·飞伏神章》同时论伏神旬空与飞神空破：伏神空亡须核日月、动爻及出空，
  // 飞神空破只说明覆盖力减弱。当前接口没有完整日月动爻层，不能据此直接断成败。
  if (hiddenVoid) conditions.push('伏神旬空，出伏需核日月、动爻、旺衰及出空条件');
  const isFlyingMonthBroken = monthBranch ? isLiuchong(flyingDizhi, monthBranch) : false;
  if (flyingVoid) conditions.push('飞神旬空，覆盖力减弱');
  if (isFlyingMonthBroken) conditions.push('飞神月破，覆盖力减弱');

  let relation: string;
  if (isSheng(flyingWuxing, hiddenWuxing)) {
    relation = '飞神生伏，存在飞神生扶条件';
  } else if (isKe(hiddenWuxing, flyingWuxing)) {
    relation = '伏神克飞，存在伏神克制飞神条件';
  } else if (isKe(flyingWuxing, hiddenWuxing)) {
    relation = '飞神克伏，存在飞神压制条件';
  } else if (isSheng(hiddenWuxing, flyingWuxing)) {
    relation = '伏神生飞，存在伏神泄气条件';
  } else if (hiddenWuxing === flyingWuxing) {
    relation = '飞伏比和，二者五行同气';
  } else {
    relation = '飞伏无直接五行生克';
  }

  return [...conditions, relation, '出伏仍需结合日月、动爻及旺衰综合核验'].join('；');
}

function buildHiddenSpirits(params: {
  originalName: string;
  palace: { name: string; wuxing: string };
  yaosDetail: Array<{
    position: number;
    sixRelative: string;
    najiaDizhi: string;
    wuxing: string;
  }>;
  voidBranches: string[];
  monthBranch?: string;
}) {
  const { originalName, palace, yaosDetail, voidBranches, monthBranch } = params;
  const homeHexagramName = palaceHexagrams[palace.name as keyof typeof palaceHexagrams]?.[0];

  if (!homeHexagramName || homeHexagramName === originalName) {
    return [];
  }

  const appearedRelatives = new Set(yaosDetail.map((item) => item.sixRelative));
  const homeYaos = getNaJiaAndLiuQin(homeHexagramName, palace);

  return homeYaos
    .map((homeYao, index) => {
      const underYao = {
        position: yaosDetail[index].position,
        sixRelative: yaosDetail[index].sixRelative,
        najiaDizhi: yaosDetail[index].najiaDizhi,
        wuxing: yaosDetail[index].wuxing,
      };
      const isHiddenVoid = voidBranches.includes(homeYao.dizhi);
      const isFlyingVoid = voidBranches.includes(underYao.najiaDizhi);
      return {
        sixRelative: homeYao.liuqin,
        position: index + 1,
        najiaDizhi: homeYao.dizhi,
        wuxing: homeYao.wuxing,
        isVoid: isHiddenVoid,
        underYao,
        interactionEffect: evaluateLiuyaoHiddenSpiritInteraction({
          hiddenWuxing: homeYao.wuxing,
          hiddenVoid: isHiddenVoid,
          flyingWuxing: underYao.wuxing,
          flyingDizhi: underYao.najiaDizhi,
          flyingVoid: isFlyingVoid,
          monthBranch,
        }),
      };
    })
    .filter((item) => !appearedRelatives.has(item.sixRelative));
}

/**
 * 安世应
 * @param hexagramName 卦名
 * @param palaceName 宫位名
 * @returns 返回世爻和应爻所在的爻位（1-6）
 */
export function getLiuyaoPalaceStage(hexagramName: string, palaceName?: string): LiuyaoPalaceStage {
  // 京房八宫卦序，决定了世爻的位置
  const palaceOrder: LiuyaoPalaceStage[] = [
    '首卦',
    '一世',
    '二世',
    '三世',
    '四世',
    '五世',
    '游魂',
    '归魂',
  ];
  const resolvedPalaceName =
    palaceName || hexagramPalaceMap[hexagramName as keyof typeof hexagramPalaceMap];
  const hexagramsInPalace = palaceHexagrams[resolvedPalaceName as keyof typeof palaceHexagrams];
  if (!hexagramsInPalace) {
    throw new Error(`找不到宫位 "${resolvedPalaceName}" 的卦象列表。`);
  }

  const generation = hexagramsInPalace.indexOf(hexagramName);
  if (generation === -1) {
    throw new Error(`卦象 "${hexagramName}" 不在宫位 "${resolvedPalaceName}" 的列表中。`);
  }

  return palaceOrder[generation];
}

function getShiYing(hexagramName: string, palaceName: string): { shi: number; ying: number } {
  const shiYaoMap: Record<LiuyaoPalaceStage, number> = {
    首卦: 6,
    一世: 1,
    二世: 2,
    三世: 3,
    四世: 4,
    五世: 5,
    游魂: 4,
    归魂: 3,
  };
  const palaceStage = getLiuyaoPalaceStage(hexagramName, palaceName);
  const shiYao = shiYaoMap[palaceStage];
  // 应爻永远在世爻之上或之下三位
  const yingYao = shiYao + 3 > 6 ? shiYao - 3 : shiYao + 3;
  return { shi: shiYao, ying: yingYao };
}

/**
 * 生成一个代表世应位置的字符串数组
 * @param shiYing 世应位置对象
 * @returns 一个六元素的数组，在世应位置上标记“世”或“应”
 */
function getWorldAndResponseArray(shiYing: { shi: number; ying: number }): string[] {
  const result = ['', '', '', '', '', ''];
  result[shiYing.shi - 1] = '世';
  result[shiYing.ying - 1] = '应';
  return result;
}

export function getSpecialPattern(
  changingCount: number,
  mainHexagramName: string,
): {
  specialPattern?: '静卦' | '独静卦' | '全动卦' | '乾卦用九' | '坤卦用六';
  specialAdvice?: string;
  isChaotic: boolean;
  chaoticReason?: string;
} {
  if (changingCount === 0) {
    return {
      specialPattern: '静卦',
      specialAdvice: '六爻安静，以本卦卦意和世应用神为主，不取变爻之象。',
      isChaotic: false,
    };
  }

  if (changingCount === 5) {
    return {
      specialPattern: '独静卦',
      specialAdvice: '五爻俱动，一爻独静。常见取法以独静爻为关键，同时兼看变卦所示趋势。',
      isChaotic: false,
    };
  }

  if (changingCount === 6) {
    if (mainHexagramName === '乾为天') {
      return {
        specialPattern: '乾卦用九',
        specialAdvice:
          '乾卦六爻皆动，宜以用九“见群龙无首，吉”为主，兼参之卦总势，不按常规逐爻细断。',
        isChaotic: false,
      };
    }

    if (mainHexagramName === '坤为地') {
      return {
        specialPattern: '坤卦用六',
        specialAdvice: '坤卦六爻皆动，宜以用六“利永贞”为主，兼参之卦总势，不按常规逐爻细断。',
        isChaotic: false,
      };
    }

    return {
      specialPattern: '全动卦',
      specialAdvice: '六爻全动，宜总观本卦与变卦气势，不宜按常规逐爻细碎分断。',
      isChaotic: true,
      chaoticReason: '六爻全动，属于乱动卦。传统上此类卦不宜按常规多爻细断，宜另取用神旺衰总观。',
    };
  }

  return {
    isChaotic: false,
  };
}

function toHexagramBinary(yaos: string[]): string {
  if (yaos.length !== 6) {
    throw new Error(`六爻卦象必须恰好包含 6 爻，实际 ${yaos.length} 爻。`);
  }
  if (!yaos.every((yao) => yao === '阳' || yao === '阴')) {
    throw new Error('六爻卦象只能包含阴爻或阳爻。');
  }
  const lines = yaos.map((yao) => (yao === '阳' ? '1' : '0'));
  // 六十四卦编码按“上卦、下卦”，每个经卦内部仍按初爻到三爻排列。
  return [...lines.slice(3, 6), ...lines.slice(0, 3)].join('');
}

export type LiuyaoHiddenMoveBasis =
  | { kind: '月令旺相'; seasonState: '旺' | '相' }
  | { kind: '旬空冲起' }
  | { kind: '明动生扶'; positions: number[] };

declare const chartBrand: unique symbol;
export type LiuyaoChart = Omit<LiuyaoData, 'yaosDetail'> & {
  readonly [chartBrand]: true;
  yaosDetail: Array<LiuyaoData['yaosDetail'][number] & {
    changeCombination?: '合中带克';
    hiddenMoveBasis?: LiuyaoHiddenMoveBasis[];
  }>;
};

export type LiuyaoZiHourMode = '23:00' | '00:00';

export function generateLiuyaoChart(
  date: Date,
  cast: ReturnType<typeof castLiuyao>,
  timezoneOffsetMinutes = 480,
  ziHourMode: LiuyaoZiHourMode = resolveLiuyaoZiHourMode(),
  timeOptions?: { timeStandard?: 'beijing' | 'true-solar'; longitude?: number },
  legacyCalendar = false,
  legacyTrueSolar = false,
): LiuyaoChart {
  if (ziHourMode !== '23:00' && ziHourMode !== '00:00') {
    throw new Error(`未知的早晚子时换日口径：${String(ziHourMode)}`);
  }
  const useTrueSolar =
    timeOptions?.timeStandard === 'true-solar' && timeOptions.longitude !== undefined;
  const correction = useTrueSolar ? trueSolarTime(date, timeOptions.longitude!) : undefined;
  const readTime = legacyCalendar ? getLegacyDivinationTime : getDivinationTime;
  const { ganzhi: actualGanzhi, timestamp } = readTime(date, timezoneOffsetMinutes);
  const local = new Date(timestamp + timezoneOffsetMinutes * 60_000);
  let ganzhi = actualGanzhi;
  if (correction && legacyTrueSolar) {
    const effectiveDate = new Date(correction.effectiveTimestamp);
    const { ganzhi: rawEffectiveGanzhi, timestamp: effectiveTimestamp } = readTime(effectiveDate, timezoneOffsetMinutes);
    const effectiveLocal = new Date(effectiveTimestamp + timezoneOffsetMinutes * 60_000);
    const rawGanzhi = {
      year: actualGanzhi.year,
      month: actualGanzhi.month,
      day: rawEffectiveGanzhi.day,
      hour: rawEffectiveGanzhi.hour,
    };
    ganzhi = ziHourMode === '00:00' && effectiveLocal.getUTCHours() === 23
      ? { ...rawGanzhi, day: readTime(new Date(effectiveTimestamp - 2 * 3_600_000), timezoneOffsetMinutes).ganzhi.day }
      : rawGanzhi;
  } else if (correction) {
    ganzhi = { ...actualGanzhi, ...getTrueSolarDayHour(projectTrueSolarClock(timestamp, correction.longitude, correction.equationOfTimeMinutes), ziHourMode) };
  } else if (ziHourMode === '00:00' && local.getUTCHours() === 23) {
    ganzhi = { ...actualGanzhi, day: readTime(new Date(timestamp - 2 * 3_600_000), timezoneOffsetMinutes).ganzhi.day };
  }
  const resolvedGeneration = cast;
  const rawYaos = cast.yaos;
  const mainYaos = rawYaos.map((yao) => (yao === 7 || yao === 9 ? '阳' : '阴'));
  const changedYaos = rawYaos.map((yao, index) => {
    if (yao === 6) return '阳';
    if (yao === 9) return '阴';
    return mainYaos[index];
  });

  const mainBinary = toHexagramBinary(mainYaos);
  const changedBinary = toHexagramBinary(changedYaos);

  const getInterHexagram = (yaos: string[]) => {
    const interLower = yaos.slice(1, 4);
    const interUpper = yaos.slice(2, 5);
    return [...interLower, ...interUpper];
  };
  const interYaos = getInterHexagram(mainYaos);
  const interBinary = toHexagramBinary(interYaos);

  const mainHexagram = hexagramsData.find((h) => h.binarySymbol === mainBinary);
  const changedHexagram = hexagramsData.find((h) => h.binarySymbol === changedBinary);
  const interHexagram = hexagramsData.find((h) => h.binarySymbol === interBinary);

  if (!mainHexagram || !changedHexagram || !interHexagram) {
    throw new Error(`卦象查找失败: 主=${mainBinary}, 变=${changedBinary}, 互=${interBinary}`);
  }

  const dayGan = ganzhi.day.substring(0, 1);
  const dayBranch = ganzhi.day.substring(1);
  const monthBranch = ganzhi.month.substring(1);
  const animals = getSixAnimals(dayGan);
  const palace = findPalace(mainHexagram.name);
  const yaosInfo = getNaJiaAndLiuQin(mainHexagram.name, palace);
  const shiYing = getShiYing(mainHexagram.name, palace.name);
  const palaceStage = getLiuyaoPalaceStage(mainHexagram.name, palace.name);
  const voids = getVoidBranches(ganzhi.day);

  //【核心修正：增加变卦分析】
  // 六爻占断，吉凶之机尽在“动变”二字。静爻观其本，动爻察其变。
  // 原算法只排主卦，不知其变，则吉凶难辨，故此为修正之核心。
  // 1. 获取变卦的纳甲六亲信息。
  // 2. 关键法理：变卦的宫位五行，永远跟从主卦的宫位五行来定六亲。
  //    例如，乾宫（金）的“天地否”变“风地观”，虽变卦“观”属巽宫（木），
  //    但在定六亲时，仍以主卦的乾金为“我”，来论其兄弟、子孙等。
  const changedYaosInfo = getNaJiaAndLiuQin(changedHexagram.name, palace);

  const changingYaosResult = rawYaos
    .map((yao, index) => ({
      position: index + 1,
      isChanging: yao === 6 || yao === 9,
      type: yao === 6 ? '老阴' : yao === 9 ? '老阳' : '静爻',
    }))
    .filter((yao) => yao.isChanging);

  const { specialPattern, specialAdvice, isChaotic, chaoticReason } = getSpecialPattern(
    changingYaosResult.length,
    mainHexagram.name,
  );
  const hexagramRelations = getLiuyaoHexagramRelations(
    mainHexagram.name,
    changedHexagram.name,
    changingYaosResult.length > 0,
  );
  const fanfuRelations = getLiuyaoFanFuRelations(
    mainHexagram.name,
    changedHexagram.name,
    changingYaosResult.length > 0,
  );
  const movingBranches = yaosInfo.flatMap((info, index) =>
    rawYaos[index] === 6 || rawYaos[index] === 9
      ? [{ position: index + 1, branch: info.dizhi }]
      : [],
  );
  const lineStates = yaosInfo.map((info, index) => {
    const isChanging = rawYaos[index] === 6 || rawYaos[index] === 9;
    const changedInfo = isChanging ? changedYaosInfo[index] : null;
    const seasonState = getSeasonState(info.wuxing, monthBranch);
    const changeRelations = changedInfo
      ? getLiuyaoChangeRelations(info.wuxing, changedInfo.wuxing, info.dizhi, changedInfo.dizhi, voids.includes(changedInfo.dizhi))
      : [];
    // 《增删卜易·元神忌神衰旺章》：休囚而动化克者无力生用。
    const canSupport = isChanging && (seasonState === '旺' || seasonState === '相' || !changeRelations.includes('回头克'));
    return { isChanging, changedInfo, seasonState, changeRelations, canSupport };
  });
  const yaosDetail: LiuyaoChart['yaosDetail'] = yaosInfo.map((info, index) => {
    const { isChanging, changedInfo, seasonState, changeRelations } = lineStates[index];
    const isDayClashFlag = isDayClash(info.dizhi, dayBranch);
    const isMonthBreakFlag = isMonthBreak(info.dizhi, monthBranch);
    const changeDirection = changedInfo
      ? getLiuyaoChangeDirection(info.dizhi, changedInfo.dizhi)
      : null;

    const isVoid = voids.includes(info.dizhi);
    const supportingPositions = !isChanging && isDayClashFlag && !isMonthBreakFlag
      ? yaosInfo.flatMap((other, otherIndex) => lineStates[otherIndex].canSupport && isSheng(other.wuxing, info.wuxing) ? [otherIndex + 1] : [])
      : [];
    // 动爻逢日冲另属“动散章”，原文强调不能见冲即断散，因此只记录日辰冲动事实。
    const isHiddenMove = isLiuyaoHiddenMove(
      info.dizhi,
      monthBranch,
      dayBranch,
      isChanging,
      isVoid,
      supportingPositions.length > 0,
    );
    const hiddenMoveBasis: LiuyaoHiddenMoveBasis[] = [];
    if (isHiddenMove) {
      if (seasonState === '旺' || seasonState === '相') hiddenMoveBasis.push({ kind: '月令旺相', seasonState });
      if (isVoid && voidCanRise(info.wuxing, dayBranch, monthBranch)) hiddenMoveBasis.push({ kind: '旬空冲起' });
      if (supportingPositions.length) hiddenMoveBasis.push({ kind: '明动生扶', positions: supportingPositions });
    }
    const isDayBreakFlag = !isChanging && isDayClashFlag && !isHiddenMove;
    const changeRelation = getLegacyLiuyaoChangeRelation(changeRelations);
    const dayLifeStage = getShiErGong(info.wuxing, dayBranch);
    // 动爻对本爻的生旺墓绝须来自另一爻；本爻自身的十二长生已由 shiErGong 单独记录。
    const movingLifeStages = movingBranches
      .filter(({ position }) => position !== index + 1)
      .map(({ position, branch }) => ({
        position,
        branch,
        stage: getShiErGong(info.wuxing, branch),
      }));
    const changedLifeStage = changedInfo ? getShiErGong(info.wuxing, changedInfo.dizhi) : undefined;
    const isDongMu = movingLifeStages.some(({ stage }) => stage === '墓');
    const isHuaMu = changedLifeStage === '墓';
    const isRiMuFlag = dayLifeStage === '墓';

    const isSelfSanxingBranch = info.dizhi === dayBranch || info.dizhi === monthBranch;
    const yaoSanxing =
      !isSelfSanxingBranch && (isSanxing(info.dizhi, dayBranch) || isSanxing(info.dizhi, monthBranch));

    const line: LiuyaoChart['yaosDetail'][number] = {
      position: index + 1,
      rawValue: rawYaos[index],
      yaoType: mainYaos[index] as '阳' | '阴',
      isChanging: isChanging,
      changeType: rawYaos[index] === 6 ? '老阴' : rawYaos[index] === 9 ? '老阳' : '静爻',
      sixGod: animals[index],
      sixRelative: info.liuqin,
      najiaDizhi: info.dizhi,
      wuxing: info.wuxing,
      isWorld: shiYing.shi === index + 1,
      isResponse: shiYing.ying === index + 1,
      isVoid,
      isDayClash: isDayClashFlag,
      isDayBreak: isDayBreakFlag,
      isMonthBreak: isMonthBreakFlag,
      isHiddenMove: isHiddenMove,
      seasonState: seasonState,
      changeDirection: changeDirection,
      changeRelation: changeRelation,
      // 旧调用方的盘型保留原关系类型，完整数组保留新增的回头合。
      changeRelations: changeRelations as LiuyaoData['yaosDetail'][number]['changeRelations'],
      ...(changeRelations.includes('回头合') && changeRelations.includes('回头克') ? { changeCombination: '合中带克' as const } : {}),
      // 新增长支关系检测（临月建或日辰得令时不误标自刑）
      isSanxing: yaoSanxing,
      sanxingType: yaoSanxing ? getSanxingType(info.dizhi) || undefined : undefined,
      isLiuhe: isLiuhe(info.dizhi, dayBranch) || isLiuhe(info.dizhi, monthBranch),
      liuhePartner: isLiuhe(info.dizhi, dayBranch)
        ? dayBranch
        : isLiuhe(info.dizhi, monthBranch)
          ? monthBranch
          : undefined,
      isLiuhai: isLiuhai(info.dizhi, dayBranch) || isLiuhai(info.dizhi, monthBranch),
      isRuMu: isRiMuFlag || isDongMu || isHuaMu,
      dayLifeStage,
      movingLifeStages,
      changedLifeStage,
      isDongMu,
      isHuaMu,
      shiErGong: getShiErGong(info.wuxing, info.dizhi),
      isRiMu: isRiMuFlag,
      changedYao: changedInfo
        ? {
            dizhi: changedInfo.dizhi,
            wuxing: changedInfo.wuxing,
            liuqin: changedInfo.liuqin,
            isVoid: voids.includes(changedInfo.dizhi),
          }
        : null,
    };
    // Keep the saved chart shape stable. The evidence payload serializes this derived basis.
    if (hiddenMoveBasis.length) Object.defineProperty(line, 'hiddenMoveBasis', { value: hiddenMoveBasis });
    return line;
  });
  const hiddenSpirits = buildHiddenSpirits({
    originalName: mainHexagram.name,
    palace,
    yaosDetail,
    voidBranches: voids,
    monthBranch,
  });

  // 三合局取有力明动、暗动及变爻，且须至少两处不同爻位参与。
  const yaoBranches = yaosInfo.map((i) => i.dizhi);
  const sanheYaos = yaosDetail.filter((yao, index) => lineStates[index].canSupport || yao.isHiddenMove);
  const activeEntries = sanheYaos.flatMap((yao) => yao.changedYao
      ? [
          { position: yao.position, branch: yao.najiaDizhi },
          { position: yao.position, branch: yao.changedYao.dizhi },
        ]
      : [{ position: yao.position, branch: yao.najiaDizhi }]);
  const sanheWithDay = getLiuyaoSanheWithTriggerFromEntries(activeEntries, dayBranch, '日辰');
  const sanheWithMonth = getLiuyaoSanheWithTriggerFromEntries(activeEntries, monthBranch, '月建');
  const sanheInHexagramAll = collectLiuyaoInHexagramSanhe(
    sanheYaos.map((yao) => ({
        position: yao.position,
        branch: yao.najiaDizhi,
        changedBranch: yao.changedYao?.dizhi,
        isChanging: yao.isChanging,
      })),
  );

  const firstSanhe = sanheInHexagramAll[0];
  const sanheInHexagram = firstSanhe && { group: firstSanhe.group, members: [...firstSanhe.members], description: firstSanhe.description };

  const sanxingInYaos = collectSanxingInBranches(yaoBranches);

  // 月卦身（按六爻传统“阳世从子月起，阴世从午月生，从初数至世方真”）：
  // 阳世：初爻子、二爻丑、三爻寅、四爻卯、五爻辰、六爻巳
  // 阴世：初爻午、二爻未、三爻申、四爻酉、五爻戌、六爻亥
  // 世爻的阴阳决定卦身取阳表还是阴表
  const shiYaoType = mainYaos[shiYing.shi - 1];
  if (shiYaoType !== '阳' && shiYaoType !== '阴') {
    throw new Error(`六爻世爻资料缺失：第${shiYing.shi}爻`);
  }
  const guaShenBranch = getLiuyaoGuaShenBranch(shiYing.shi, shiYaoType === '阳');
  const guaShenYao = yaosInfo.find((i) => i.dizhi === guaShenBranch);
  const guaShen = guaShenYao
    ? {
        branch: guaShenBranch,
        sixRelative: guaShenYao.liuqin,
        position: yaosInfo.indexOf(guaShenYao) + 1,
      }
    : null;

  const result: LiuyaoData = {
    originalName: mainHexagram.name,
    changedName: changedHexagram.name,
    interName: interHexagram.name,
    yaoArray: rawYaos,
    changingYaos: changingYaosResult,
    sixGods: animals,
    sixRelatives: yaosInfo.map((info) => info.liuqin),
    najiaDizhi: yaosInfo.map((info) => info.dizhi),
    wuxing: yaosInfo.map((info) => info.wuxing),
    worldAndResponse: getWorldAndResponseArray(shiYing),
    voidBranches: voids,
    palace,
    palaceStage,
    ganzhi,
    specialPattern,
    specialAdvice,
    isChaotic,
    chaoticReason,
    yaosDetail,
    hiddenSpirits,
    hexagramRelations,
    fanfuRelations,
    sanheWithDay,
    sanheWithMonth,
    ...(sanheInHexagram ? { sanheInHexagram, sanheInHexagramAll } : {}),
    sanxingInYaos,
    guaShen,
    generation: resolvedGeneration.generation,
    timestamp,
    timezoneOffsetMinutes,
    ...(ziHourMode === '00:00' ? { ziHourMode } : {}),
    ...(correction
      ? {
          timeContext: {
            standard: 'true-solar' as const,
            longitude: correction.longitude,
            referenceTimestamp: timestamp,
            longitudeCorrectionMinutes: correction.longitudeCorrectionMinutes,
            equationOfTimeMinutes: correction.equationOfTimeMinutes,
            totalCorrectionMinutes: correction.totalCorrectionMinutes,
          },
        }
      : {}),
  };
  return result as LiuyaoChart;
}
