import { LU_SHEN as lu, YANG_STEM_YANG_REN as blade } from '../shared/shensha-tables';
import { getTenStar, type TenStarName } from '../ganzhi-foundation';
import { stemElementOf } from './natal-facts';
import type { BaziPillar, PillarName } from './pillars';
import type { buildTransformation } from './transformation';
import type { buildQuzhi } from './quzhi';
import type { buildCongEr } from './conger';
import type { SpecialPatternMatch } from './special-patterns';
import type { buildExtremePattern } from './extreme';

type Pillars = Record<PillarName, BaziPillar>;
const exposedOrder = ['month', 'hour', 'year'] as const;

export type OrdinaryPatternRule = TenStarName | 'jian-lu' | 'month-blade';

/** 普通月令取格只生成候选，不抢先排除特殊格、合化或格局成败。 */
export function buildOrdinaryPattern(pillars: Pillars, commanderStem: string) {
  const day = pillars.day.gan, branch = pillars.month.zhi, hidden = pillars.month.hiddenStems;
  const tenGod = (stem: string) => getTenStar(day, stem);
  const exposures = (stem: string) => exposedOrder.filter((position) => pillars[position].gan === stem);
  const principal = hidden[0];
  if (!principal) throw new Error('月支缺少本气藏干。');
  const commanderGod = tenGod(commanderStem);
  const principalRule: OrdinaryPatternRule = principal.tenGod === '比肩' && lu[day] === branch ? 'jian-lu'
    : principal.tenGod === '劫财' && blade[day] === branch ? 'month-blade' : tenGod(principal.stem);
  const patternFor = (god: string) => god === '比肩' && lu[day] === branch ? '建禄格' : god === '劫财' && blade[day] === branch ? '月刃格' : `${god}格`;
  const exposedHidden = hidden.map((item, index) => ({ ...item, hiddenIndex: index, positions: exposures(item.stem) }));
  const prioritized = exposedHidden.find((item) => item.positions.length && item.tenGod !== '比肩' && item.tenGod !== '劫财');
  const isStorage = '辰戌丑未'.includes(branch);
  const commanderIsMonthHidden = hidden.some((item) => item.stem === commanderStem);
  const middle = hidden[1];
  const principalExposed = exposures(principal.stem);
  const middleExposed = middle ? exposures(middle.stem) : [];
  // 主气与中气并透（如辛生寅月甲丙并透）时，主取月令本气，中气列为兼格。
  const companionPatterns = !isStorage
    && middle
    && principal.tenGod !== '比肩' && principal.tenGod !== '劫财'
    && middle.tenGod !== '比肩' && middle.tenGod !== '劫财'
    && principal.tenGod !== middle.tenGod
    && principalExposed.length > 0 && middleExposed.length > 0
    ? [{
        pattern: patternFor(middle.tenGod),
        rule: middle.tenGod as TenStarName,
        stem: middle.stem,
        positions: middleExposed,
        isCommander: commanderStem === middle.stem,
      }]
    : [];
  let pattern: string, source: string, selectedStem: string;
  if (lu[day] === branch) { pattern = '建禄格'; source = '月支禄位'; selectedStem = principal.stem; }
  else if (blade[day] === branch) { pattern = '月刃格'; source = '月支刃位'; selectedStem = principal.stem; }
  else if (!isStorage && principal.tenGod === '劫财') { pattern = '劫财格'; source = '月支本气'; selectedStem = principal.stem; }
  else if (companionPatterns.length && middle) {
    pattern = patternFor(principal.tenGod);
    source = principal.tenGod === '正财' && middle.tenGod === '正官'
      ? `月令${principal.stem}${middle.stem}并透，财主官兼`
      : `月令${principal.stem}${middle.stem}并透，${principal.tenGod}兼${middle.tenGod}`;
    selectedStem = principal.stem;
  }
  else if (commanderIsMonthHidden && exposures(commanderStem).length && commanderGod !== '比肩' && commanderGod !== '劫财') { pattern = patternFor(commanderGod); source = '司权透干'; selectedStem = commanderStem; }
  else if (prioritized) { pattern = `${isStorage && prioritized.stem !== commanderStem ? '杂气' : ''}${prioritized.tenGod}格`; source = '月支藏干透干'; selectedStem = prioritized.stem; }
  else if (commanderGod !== '比肩' && commanderGod !== '劫财' && stemElementOf(commanderStem) === stemElementOf(principal.stem)) { pattern = patternFor(commanderGod); source = '司权'; selectedStem = commanderStem; }
  else {
    pattern = isStorage && (principal.tenGod === '比肩' || principal.tenGod === '劫财') ? '月令杂气土旺（未透他格）' : patternFor(principal.tenGod);
    source = '月支本气';
    selectedStem = principal.stem;
  }
  const rule: OrdinaryPatternRule = lu[day] === branch ? 'jian-lu' : blade[day] === branch ? 'month-blade' : tenGod(selectedStem);
  return { candidate: pattern, rule, source, selectedStem, dayMaster: day, monthBranch: branch,
    monthPrincipal: { stem: principal.stem, tenGod: principal.tenGod, rule: principalRule, pattern: patternFor(principal.tenGod) },
    commander: { stem: commanderStem, tenGod: commanderGod, isMonthHidden: commanderIsMonthHidden, positions: exposures(commanderStem), pattern: patternFor(commanderGod) },
    ...(companionPatterns.length ? { companionPatterns } : {}),
    monthHiddenStems: exposedHidden,
    limitation: '仅为普通月令取格候选；特殊格另按所列条件模型核验，也未判断成败、调候或用神。' };
}

export type BaziPatternMode = 'standard' | 'main-qi-first' | 'special-first';

export function resolveCongErPattern(conger: ReturnType<typeof buildCongEr> | undefined) {
  // 从财优先路线有自己的成立条件，从儿的状态只裁定从儿。
  if (conger?.competingWealth) return { pattern: '从财格', source: '从财优先条件模型' };
  if (conger?.route && conger.status === '条件成立') return { pattern: '从儿格', source: '从儿条件模型' };
  return null;
}

/** 当前已迁移路线按化气、曲直、从财、从儿和普通取格排序；支持按口径切换月令本气优先或外格优先。 */
export function summarizePattern(ordinary: ReturnType<typeof buildOrdinaryPattern>, transformation: ReturnType<typeof buildTransformation>, quzhi: ReturnType<typeof buildQuzhi>, conger?: ReturnType<typeof buildCongEr>, extreme?: ReturnType<typeof buildExtremePattern>, patternMode: BaziPatternMode = 'standard', specialPatterns: readonly SpecialPatternMatch[] = []) {
  const specialChoice = transformation?.status === '成化' ? { pattern: transformation.pattern, source: '五合化气条件模型' }
    : quzhi?.status === '条件成立' ? { pattern: quzhi.pattern, source: '曲直条件模型' }
      : resolveCongErPattern(conger) ?? (extreme?.status === '条件成立'
        ? { pattern: extreme.candidate, source: '专旺或通用从格条件模型' }
        : null);
  const external = patternMode === 'special-first' && specialPatterns.find((match) => match.id === 'jin-shen' && match.status === '条件成立');
  const externalChoice = external ? { pattern: external.name, source: '外格优先条件模型' } : null;
  const choice = patternMode === 'main-qi-first'
    ? { pattern: ordinary.monthPrincipal.pattern, source: '普通月令取格候选', ordinaryRule: ordinary.monthPrincipal.rule }
    : (specialChoice ?? externalChoice ?? { pattern: ordinary.candidate, source: '普通月令取格候选', ordinaryRule: ordinary.rule });
  const companions = patternMode === 'special-first'
    ? specialPatterns.filter((match) => match.name !== choice.pattern).map((match) => ({ name: match.name, status: match.status, basis: match.basis }))
    : [];
  return { ...choice,
    ...(choice.pattern === ordinary.candidate && ordinary.companionPatterns?.length ? { companionPatterns: ordinary.companionPatterns } : {}),
    ...(companions.length ? { externalCompanions: companions } : {}),
    ...(patternMode !== 'standard' ? { mode: patternMode } : {}), limitation: patternMode === 'special-first'
      ? '化气、曲直、从财、从儿、专旺及通用从格优先，其次采用火制得力的金神格，再取普通月令格；其余外格列为兼象；格局成败与最终用神见格局裁定与用神层。'
      : patternMode === 'main-qi-first'
        ? '本气优先直接取月支本气格，透干候选和特殊格条件另列参照；格局成败与最终用神见格局裁定与用神层。'
        : '按化气、曲直、从财、从儿、专旺、通用从格与普通月令路线完成一级排序；格局成败与最终用神见格局裁定与用神层。' };
}
