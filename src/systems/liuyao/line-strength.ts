import tables from './data/chart-data.json';
import type { LiuyaoData } from './types';
import { LIUCHONG_MAP } from '../ganzhi-foundation';
import { getBranchWuxing, getSeasonState, isKe, isLiuchong, isLiuhe, isSheng } from './relations';
import { matchRules } from '../shared/declarative';
import { renderNote } from '../school-algorithms/shared';
import { assessSchoolMove } from './school-focus';
import { godElements } from './god-roles';
import { hiddenEarthEndsAtSi } from './life-stage';
import { hasReturnSupport } from './change-labels';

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
type ActiveLine = Pick<Line, 'position' | 'wuxing' | 'najiaDizhi' | 'isChanging'> & Movement;
type TransferTarget = Pick<Line, 'wuxing' | 'dongMuPositions' | 'receivesSiFire'>;
type MonthBreakLine = TransferTarget & Pick<Line, 'position' | 'najiaDizhi' | 'isChanging' | 'changeRelations' | 'changeDirection' | 'isHuaMu' | 'isHuaJue' | 'isRiJue'>;
type VoidLine = MonthBreakLine & Pick<Line, 'isHiddenMove' | 'isMonthBreak' | 'isDayClash' | 'seasonState' | 'isDayBreak' | 'changedYao'>;

/** 《增删卜易·元神忌神衰旺章》：休囚动化回头克，无力生用/克用。 */
export function isEffectiveLiuyaoMover(line: Movement): boolean {
  if (!line.isChanging) return Boolean(line.isHiddenMove);
  return line.seasonState === '旺' || line.seasonState === '相'
    || !line.changeRelations?.includes('回头克');
}

/** 同动保留在逐爻事实中。只有原、忌各有可实际作用的一爻，才列连续相生救应。 */
export function moverLimits(line: Line, monthBranch: string) {
  const { broken, end } = assessSchoolMove(line, monthBranch);
  const changes = line.changeRelations ?? [];
  return [
    changes.includes('回头克') ? '化回头克' : '',
    changes.includes('回头冲') ? '化回头冲' : '',
    line.changeDirection === '化退神' ? '化退神' : '',
    changes.includes('化空') || line.changedYao?.isVoid ? '化空' : '',
    broken ? '化破' : '', end ? '化绝' : '', line.isHuaMu ? '化墓' : '',
    line.isRiMu ? '入日墓' : '', line.isDongMu ? '入动墓' : '', line.isRiJue ? '日绝' : '',
    line.isMonthBreak ? '月破' : '', line.isDayBreak ? '日破' : '', line.isVoid ? '旬空' : '',
  ].filter(Boolean);
}

export function isUnimpededLiuyaoMover(line: Line, monthBranch: string) {
  return isEffectiveLiuyaoMover(line) && !moverLimits(line, monthBranch).length;
}

/** 一爻可以生甲而不能生乙。动墓与土遇巳火的例外只限制这条生扶关系。 */
export function sourceStageLimit(source: Pick<Line, 'position' | 'najiaDizhi'>, target: TransferTarget, monthBranch?: string) {
  if (target.dongMuPositions?.includes(source.position)) return '主用入此动墓';
  if (target.wuxing !== '土' || source.najiaDizhi !== '巳') return '';
  const ends = target.receivesSiFire === undefined && monthBranch
    ? hiddenEarthEndsAtSi(target.wuxing, source.najiaDizhi, getSeasonState(target.wuxing, monthBranch))
    : target.receivesSiFire === false;
  return ends ? '土弱逢巳论绝' : '';
}

export function assessLiuyaoTransfer(lines: readonly Line[], target: TransferTarget, monthBranch: string) {
  const { source, taboo } = godElements(target.wuxing);
  const active = lines.filter(y => y.isChanging || y.isHiddenMove);
  const sources = active.filter(y => y.wuxing === source);
  const taboos = active.filter(y => y.wuxing === taboo);
  const ready = (line: Line) => isUnimpededLiuyaoMover(line, monthBranch);
  const readySources = sources.filter(line => ready(line) && !sourceStageLimit(line, target, monthBranch));
  const readyTaboos = taboos.filter(ready);
  const connected = readySources.length > 0 && readyTaboos.length > 0;
  return { sources, taboos, readySources, readyTaboos, connected };
}

/** 兼有生与墓时，只用独立的月日条件仲裁，不让墓爻自证为生源。 */
function tombGeneratesInstead(
  target: Pick<Line, 'najiaDizhi' | 'wuxing' | 'seasonState'>,
  sourceElement: string, month: string, day: string,
) {
  return isSheng(sourceElement, target.wuxing) && (
    target.seasonState === '旺' || target.seasonState === '相'
    || target.najiaDizhi === month || target.najiaDizhi === day
    || isLiuhe(target.najiaDizhi, month) || isLiuhe(target.najiaDizhi, day)
    || isSheng(getBranchWuxing(month), target.wuxing) || isSheng(getBranchWuxing(day), target.wuxing)
  );
}

/** 土爻休囚死可入辰墓；辰土不自墓，旺相土爻不入墓。 */
export function canLiuyaoLineEnterTomb(line: Pick<Line, 'wuxing' | 'najiaDizhi' | 'seasonState'>): boolean {
  if (line.wuxing !== '土') return true;
  return line.najiaDizhi !== '辰' && line.seasonState !== '旺' && line.seasonState !== '相';
}

/**
 * 《增删卜易·生旺墓绝章》动墓仲裁：
 * 1) 墓爻本身须有效发动（非旬空、非月破、非日破、非动化回头克、非化退神）；
 * 2) 丑土对申/酉金兼具相生与墓库时，目标得月令旺相或月日生合则论生不论墓，仅休囚无气始论入动墓。
 */
export function isEffectiveDongMu(
  target: Pick<Line, 'najiaDizhi' | 'wuxing' | 'seasonState'>,
  mover: Pick<Line, 'isChanging' | 'isVoid' | 'isMonthBreak' | 'isDayBreak' | 'wuxing' | 'changeRelations' | 'changeDirection'>,
  monthBranch: string,
  dayBranch: string,
): boolean {
  if (!mover.isChanging) return false;
  if (!canLiuyaoLineEnterTomb(target)) return false;
  if (mover.isVoid || mover.isMonthBreak || mover.isDayBreak) return false;
  if (mover.changeRelations?.includes('回头克') || mover.changeDirection === '化退神') return false;
  return !tombGeneratesInstead(target, mover.wuxing, monthBranch, dayBranch);
}

/** 《增删卜易·生旺墓绝章》土爻有气，遇巳火论生。巳本身不能再给自己证明有气。 */
function earthCanReceiveSiFire(line: Line, month: string, day: string, lines: readonly Line[]) {
  if (line.wuxing !== '土') return false;
  const dayElement = getBranchWuxing(day);
  return line.seasonState === '旺' || line.seasonState === '相' || getBranchWuxing(month) === '火'
    || dayElement === '土' || (day !== '巳' && isSheng(dayElement, line.wuxing))
    || lines.some(other => other.position !== line.position && other.najiaDizhi !== '巳'
      && isEffectiveLiuyaoMover(other) && isSheng(other.wuxing, line.wuxing));
}

/** 要等六爻动静与变支全部确定后再判实效。长生原位供查表，入墓和临绝供取用。 */
export function resolveLiuyaoStageEffects(lines: Line[], month: string, day: string) {
  const byPosition = new Map(lines.map(line => [line.position, line]));
  for (const line of lines) {
    const changed = line.changedYao;
    line.isHuaMu = line.changedLifeStage === '墓' && canLiuyaoLineEnterTomb(line) && !!changed
      && !isLiuchong(changed.dizhi, day) && !tombGeneratesInstead(line, changed.wuxing, month, day);
    line.dongMuPositions = (line.movingLifeStages ?? []).flatMap(({ position, stage }) => {
      if (stage !== '墓' || !canLiuyaoLineEnterTomb(line)) return [];
      const mover = byPosition.get(position);
      return mover && isEffectiveDongMu(line, mover, month, day) ? [position] : [];
    });
    line.isDongMu = line.dongMuPositions.length > 0;
    line.isRuMu = Boolean(line.isRiMu || line.isDongMu || line.isHuaMu);
  }
  // 暗动只取明动生扶。土爻受日冲必逢土日，巳火是否可生此时无须借暗动自证。
  for (const line of lines) {
    if (line.isChanging || !line.isDayClash) continue;
    const positions = lines.flatMap(other => other.isChanging && isEffectiveLiuyaoMover(other)
      && isSheng(other.wuxing, line.wuxing) && !sourceStageLimit(other, line)
      ? [other.position] : []);
    line.isHiddenMove = isLiuyaoHiddenMove(line.najiaDizhi, month, day, false, line.isVoid, positions.length > 0);
    line.isDayBreak = !line.isHiddenMove;
    if (!line.isHiddenMove) continue;
    const { seasonState } = line;
    line.hiddenMoveBasis = [];
    if (seasonState === '旺' || seasonState === '相') line.hiddenMoveBasis.push({ kind: '月令旺相', seasonState });
    if (line.isVoid && voidCanRise(line.wuxing, day, month)) line.hiddenMoveBasis.push({ kind: '旬空冲起' });
    if (positions.length) line.hiddenMoveBasis.push({ kind: '明动生扶', positions });
  }
  for (const line of lines) {
    const receivesSiFire = earthCanReceiveSiFire(line, month, day, lines);
    if (line.wuxing === '土') line.receivesSiFire = receivesSiFire;
    line.isRiJue = line.dayLifeStage === '绝' && !(day === '巳' && receivesSiFire);
    line.isHuaJue = line.changedLifeStage === '绝' && !(line.changedYao?.dizhi === '巳' && receivesSiFire);
  }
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
  const isHuaKong = changeRels.includes('化空') || Boolean(yao.changedYao?.isVoid);
  const severeChangeLoss =
    changeRels.includes('回头克') ||
    yao.isHuaJue ||
    yao.changeDirection === '化退神' ||
    isHuaKong;

  let hasActiveSupport = false;
  let hasActiveKe = false;
  for (const other of activeYaos) {
    if (other.position === yao.position || (!other.isChanging && !other.isHiddenMove)) continue;
    hasActiveSupport ||= isEffectiveLiuyaoMover(other) && isSheng(other.wuxing, yao.wuxing) && !sourceStageLimit(other, yao);
    hasActiveKe ||= isEffectiveLiuyaoMover(other) && isKe(other.wuxing, yao.wuxing);
    if (hasActiveSupport && hasActiveKe) break;
  }
  const monthStrong = season === '旺' || season === '相';
  const daySupport = !yao.isRiJue && isSheng(dayElem, yao.wuxing);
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
    : yao.isHuaJue ? '动而化绝'
      : isHuaKong ? '动而化空' : '动而化退神';
  const trueVoidReasons = [
    yao.isMonthBreak && '月破兼空',
    !monthStrong && `月令${season}`,
    yao.isChanging && severeChangeLoss && changeLossReason,
    hasActiveKe && '受动爻克制',
    isKe(dayElem, yao.wuxing) && '受日辰克制',
  ].filter((reason): reason is string => typeof reason === 'string');

  // 月破兼空且无值日/日生/动生救应，或休囚死遇死/囚/破/克/败且无救应，定为真空；
  // 单纯月令泄气之「休」未逢破克者（如秋土）作假空偏弱论，避免误断到底全空
  const hasRealVoidKill =
    season === '死'
    || season === '囚'
    || severeChangeLoss
    || isKe(dayElem, yao.wuxing)
    || hasActiveKe
    || Boolean(yao.isDayBreak);
  const isTrueVoid =
    (yao.isMonthBreak &&
      yao.najiaDizhi !== dayBranch &&
      !daySupport &&
      !hasActiveSupport) ||
    (falseVoidReasons.length === 0 && hasRealVoidKill);

  if (isTrueVoid) {
    return {
      status: '真空',
      reasons: trueVoidReasons.length ? trueVoidReasons : [text.trueVoidDefault],
      condition: text.trueVoid,
    };
  }
  const restReasons = falseVoidReasons.length
    ? falseVoidReasons
    : [`月令${season}，未满足真空条件`];
  const clashBr = LIUCHONG_MAP[yao.najiaDizhi as keyof typeof LIUCHONG_MAP];
  const clashKe = Boolean(clashBr && isKe(getBranchWuxing(clashBr), getBranchWuxing(yao.najiaDizhi)));
  const isWeakVoid = !['旺', '相'].includes(season);
  return {
    status: '假空',
    reasons: restReasons,
    condition: isWeakVoid && clashKe
      ? `假空不空，须待出空/值日填实；${clashBr}冲空兼克（凶冲，非吉用）`
      : text.falseVoid,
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
  const changesToSupport = hasReturnSupport(yao);
  const activeSupport = activeYaos.some((other) => other.position !== yao.position &&
    isEffectiveLiuyaoMover(other) && isSheng(other.wuxing, yao.wuxing) && !sourceStageLimit(other, yao));
  const reasons = matchRules(yao, [
    { when: (line) => line.najiaDizhi === dayBranch, produce: '值日辰（破而逢日不破）' },
    { when: (line) => isLiuhe(line.najiaDizhi, dayBranch), produce: '得日辰六合解破' },
    { when: (line) => !line.isRiJue && isSheng(dayElem, line.wuxing), produce: '得日辰生扶' },
    { when: (line) => line.isChanging && (advancing || changesToSupport || (!changed.includes('回头克') && !retreating && !line.isHuaJue && !line.isHuaMu)),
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
