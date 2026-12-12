import { kvLines } from '../shared/declarative';
import type { PatternRelationsResult } from './pattern-relations';

const WINTER_SUMMER_BRANCHES = new Set(['亥', '子', '丑', '巳', '午', '未']);

export function buildClimateUrgencyNote(params: {
  monthBranch?: string | null;
  climate: { applicability: string; currentJieqi?: string | null; candidates: Array<{ label: string; status: string }> };
  climateDecision?: { decision?: string; conflicts: string[]; applied?: readonly string[] };
  usefulGod: {
    primaryReason?: string;
    favorableWuxing: string[];
    unfavorableWuxing?: string[];
    useful?: string;
    avoid?: string;
    conditionalFavorableStems?: string[];
    conditionalUnfavorableStems?: string[];
    tradeoffAnalysis?: { synthesis?: string | null } | null;
  };
  reconcileWithUsefulGod?: boolean;
}): string {
  const { monthBranch, climate, climateDecision, usefulGod, reconcileWithUsefulGod } = params;
  const seasonTag = climate.currentJieqi ?? '当季月令';
  const synthesis = usefulGod.tradeoffAnalysis?.synthesis ?? '';
  const hasSeasonalExtreme = Boolean(monthBranch && WINTER_SUMMER_BRANCHES.has(monthBranch))
    || synthesis.includes('冬夏急候');

  const condFav = usefulGod.conditionalFavorableStems?.length
    ? `条件有利干${usefulGod.conditionalFavorableStems.join('、')}`
    : '';
  const condUnfav = usefulGod.conditionalUnfavorableStems?.length
    ? `避${usefulGod.conditionalUnfavorableStems.join('、')}`
    : '';
  const favText = usefulGod.favorableWuxing.join('、') || '平衡';
  const stemSync = !reconcileWithUsefulGod ? ''
    : condFav || condUnfav
      ? `；已并入用神裁定：${[condFav, condUnfav].filter(Boolean).join('、')}，主轴${usefulGod.primaryReason ?? '平衡'}（喜${favText}）`
      : climateDecision?.applied && climateDecision.applied.length === 0 && climate.candidates.length > 0
          && usefulGod.primaryReason && !usefulGod.primaryReason.includes('调候')
        ? `；上述调候候选仅供参考（未覆写${usefulGod.primaryReason}主轴，仍以用神裁定喜${favText}为准）`
        : '';

  if (usefulGod.primaryReason === '调候' || usefulGod.primaryReason === '中和调候') {
    const mode = usefulGod.primaryReason === '调候' ? '冬夏急候先顾调候' : '调候与扶抑并重';
    return `调候急迫度：高（${seasonTag}，${mode}；优先${favText}）${stemSync}`;
  }
  const isSpecialReason = Boolean(usefulGod.primaryReason && /顺势|顺局|从势|曲直/.test(usefulGod.primaryReason));
  if (hasSeasonalExtreme || (climateDecision?.applied?.length ?? 0) > 0) {
    return `调候急迫度：中高（${seasonTag}属寒暖偏候月令，${isSpecialReason ? '须在顺势前提下兼顾寒暖护持' : '须兼顾调候护持，辅以扶抑平衡'}）${stemSync}`;
  }
  if (climateDecision?.conflicts.length) {
    return `调候急迫度：中（${seasonTag}候有分歧，须防调候与扶抑冲突，以扶抑主轴为主）${stemSync}`;
  }
  return `调候急迫度：低/平（${seasonTag}气候尚平，主从扶抑通关裁定）${stemSync}`;
}

export function formatPatternRelations(
  res: PatternRelationsResult,
  options?: { compact?: boolean },
): string {
  const compact = Boolean(options?.compact);
  const synergies = res.synergies.map(({ name, relation, evidence, condition }) =>
    compact ? `「${name}」[${relation}]（${evidence}）` : `「${name}」[${relation}]（${evidence}；成立/维持条件：${condition}）`);
  const specials = res.specialPatterns.map(({ name, breakingFactors, status, basis, guidance }) => {
    const broken = breakingFactors.length ? `，破格：${breakingFactors.join('、')}` : '';
    return compact ? `${name}（${status}${broken}）` : `${name}（${status}；${basis}${broken}；要点：${guidance}）`;
  });
  const chains = res.conflictChains.map(({ conflict, target, remedyNeeded, rescueStatus, evidence }) =>
    compact
      ? `「${conflict}」→ 病灶：${target}｜需药：${remedyNeeded}｜${rescueStatus}（${evidence}）`
      : `「${conflict}」→ 病灶：${target}｜需药：${remedyNeeded}｜状态：${rescueStatus}（${evidence}）`);
  const details = kvLines([
    ['主格阴阳兼参', res.coReadingNote],
    ['格局协同与兼带关系', synergies.length ? synergies.join('；') : compact ? undefined : '以单一主格清纯运作，未见显著兼格叠加。'],
    ['兼带外象与特格核验', specials.length ? `${specials.join('；')}。` : undefined],
    ['破格因子与救应链', chains.length ? chains.join('；') : compact ? undefined : '原局未见显著破格交战链条，格局气机相对清顺。'],
  ]);
  return [
    compact ? `主格定位：${res.primaryPattern}（${res.primarySource}）` : `主格定位：${res.primaryPattern}（来源：${res.primarySource}）`,
    `层级优先级：${res.layerPriority}`,
    ...details,
  ].join('\n');
}
