import tables from './data/chart-data.json';
import type { LiuyaoData } from './types';
import { getBranchWuxing, getSeasonState, isKe, isLiuchong, isLiuhe, isSheng } from './relations';
import { matchRules } from '../shared/declarative';
import { renderNote } from '../school-algorithms/shared';

const text = tables.strengthText;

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
  if (isChanging || !isLiuchong(branch, dayBranch) || isLiuchong(branch, monthBranch)) return false;
  const yaoElem = getBranchWuxing(branch);
  const season = getSeasonState(yaoElem, monthBranch);
  if (season === '旺' || season === '相' || hasMovingSupport) return true;
  return isVoid && voidCanRise(yaoElem, dayBranch, monthBranch);
}

export function voidCanRise(element: string, dayBranch: string, monthBranch: string) {
  return !isKe(getBranchWuxing(dayBranch), element) && !isKe(getBranchWuxing(monthBranch), element);
}

type Line = LiuyaoData['yaosDetail'][number];
type Movement = {
  isChanging?: boolean; isHiddenMove?: boolean; seasonState?: string;
  changeRelations?: readonly string[];
};
type ActiveLine = Pick<Line, 'position' | 'wuxing' | 'isChanging'> & Movement;
type MonthBreakLine = Pick<Line, 'position' | 'najiaDizhi' | 'wuxing' | 'isChanging' | 'changeRelations' | 'changeDirection'>;
type VoidLine = MonthBreakLine & Pick<Line, 'isHiddenMove' | 'isMonthBreak' | 'isDayClash' | 'seasonState' | 'changedLifeStage'>;

/** 《增删卜易·元神忌神衰旺章》：休囚动化回头克，无力生用/克用。 */
export function isEffectiveLiuyaoMover(line: Movement): boolean {
  if (!line.isChanging) return Boolean(line.isHiddenMove);
  return line.seasonState === '旺' || line.seasonState === '相'
    || !line.changeRelations?.includes('回头克');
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
  yao: VoidLine;
  monthBranch: string;
  dayBranch: string;
  activeYaos?: readonly ActiveLine[];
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

  let hasActiveSupport = false;
  let hasActiveKe = false;
  for (const other of activeYaos) {
    if (other.position === yao.position || (!other.isChanging && !other.isHiddenMove)) continue;
    hasActiveSupport ||= isEffectiveLiuyaoMover(other) && isSheng(other.wuxing, yao.wuxing);
    hasActiveKe ||= isEffectiveLiuyaoMover(other) && isKe(other.wuxing, yao.wuxing);
    if (hasActiveSupport && hasActiveKe) break;
  }
  const monthStrong = season === '旺' || season === '相';
  const daySupport = isSheng(dayElem, yao.wuxing);
  const falseVoidReasons = [
    monthStrong && `月令${season}`,
    yao.najiaDizhi === monthBranch && '值月建',
    yao.najiaDizhi === dayBranch && '值日辰',
    isSheng(monthElem, yao.wuxing) && '月建生扶',
    daySupport && '日辰生扶',
    yao.isHiddenMove && '日冲冲空为实',
    yao.isChanging && !severeChangeLoss && '明动不为空',
    hasActiveSupport && '卦中动爻生扶',
  ].filter((reason): reason is string => typeof reason === 'string');
  const changeLossReason = changeRels.includes('回头克') ? '动而化回头克'
    : yao.changedLifeStage === '绝' ? '动而化绝' : '动而化退神';
  const trueVoidReasons = [
    yao.isMonthBreak && '月破兼空',
    !monthStrong && `月令${season}`,
    yao.isChanging && severeChangeLoss && changeLossReason,
    hasActiveKe && '受动爻克制',
    isKe(dayElem, yao.wuxing) && '受日辰克制',
  ].filter((reason): reason is string => typeof reason === 'string');

  // 月破兼空且无值日/日生/动生救应，或休囚死无任何旺相/生扶/动起条件，定为真空
  const isTrueVoid =
    (yao.isMonthBreak &&
      yao.najiaDizhi !== dayBranch &&
      !daySupport &&
      !hasActiveSupport) ||
    falseVoidReasons.length === 0;

  if (isTrueVoid) {
    return {
      status: '真空',
      reasons: trueVoidReasons.length ? trueVoidReasons : [text.trueVoidDefault],
      condition: text.trueVoid,
    };
  }
  return {
    status: '假空',
    reasons: falseVoidReasons,
    condition: text.falseVoid,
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
  yao: MonthBreakLine;
  dayBranch: string;
  activeYaos?: readonly ActiveLine[];
}): LiuyaoMonthBreakAssessment {
  const { yao, dayBranch, activeYaos = [] } = params;
  const dayElem = getBranchWuxing(dayBranch);
  const changed = yao.changeRelations ?? [];
  const advancing = yao.changeDirection === '化进神';
  const retreating = yao.changeDirection === '化退神';
  const changesToSupport = changed.includes('回头生');
  const activeSupport = activeYaos.some((other) => other.position !== yao.position &&
    isEffectiveLiuyaoMover(other) && isSheng(other.wuxing, yao.wuxing));
  const reasons = matchRules(yao, [
    { when: (line) => line.najiaDizhi === dayBranch, produce: '值日辰（破而逢日不破）' },
    { when: (line) => isLiuhe(line.najiaDizhi, dayBranch), produce: '得日辰六合解破' },
    { when: (line) => isSheng(dayElem, line.wuxing), produce: '得日辰生扶' },
    { when: (line) => line.isChanging && (advancing || changesToSupport || !changed.includes('回头克') && !retreating),
      produce: advancing ? '发动化进神' : changesToSupport ? '发动化回头生' : '明动有基（出月不破）' },
    { when: () => activeSupport, produce: '得卦中动爻生扶' },
  ]);

  return {
    hasRescue: reasons.length > 0,
    reasons,
    condition: reasons.length
      ? renderNote(text.rescued, { reasons: reasons.join('、') })
      : text.unrescued,
  };
}
