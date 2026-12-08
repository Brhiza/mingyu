import { pillarLabels as PILLAR_LABELS } from './pillar-labels';
import { kvLines } from '../shared/declarative';
import type { UsefulGodResult } from './useful-god';

export function formatUsefulGod(result: UsefulGodResult, options?: { compact?: boolean }): string {
  const categories = [
    ['喜用', /^(喜用|主用)/u], ['忌神', /^忌神/u], ['喜忌冲突', /^喜忌冲突$/u],
  ] as const;
  const placementText = categories.flatMap(([label, status]) => {
    const hits = result.placement.items.filter((item) => status.test(item.status)).map((item) =>
      `${PILLAR_LABELS[item.pillar]}${item.branch ?? ''}${item.stem}（${item.tenGod}）`);
    return hits.length ? [`${label}［${hits.join('、')}］`] : [];
  }).join('；') || '未见明显喜忌落位';
  const conditionalText = [
    result.conditionalFavorableStems?.length ? `条件有利干${result.conditionalFavorableStems.join('、')}` : '',
    result.conditionalUnfavorableStems?.length ? `条件不利干${result.conditionalUnfavorableStems.join('、')}` : '',
  ].filter(Boolean).join('；');
  const tradeoff = result.tradeoffAnalysis;
  const follow = tradeoff?.followEdgeAssessment;
  const trimPriority = (text: string) => text.replace(/^(?:优先取|次选)/, '').trim();
  const paths = tradeoff?.mediationPaths.map(({ conflictType, severity, involved, primaryRemedy, alternativeRemedy }) =>
    `${conflictType}[${severity}：${involved.join('、')}]→首选${trimPriority(primaryRemedy)}（备选：${trimPriority(alternativeRemedy)}）`);
  const rawSynthesis = tradeoff?.synthesis ?? '';
  const cleanedSynthesis = paths?.length
    ? rawSynthesis.replace(/；?原局见[^；。]*病药宜[^；。]*/g, '').replace(/^；+|；+$/g, '').trim()
    : rawSynthesis;
  const tradeoffLines = kvLines([
    ['权衡要点', cleanedSynthesis ? `${cleanedSynthesis}。` : undefined],
    ['中和动态取用', tradeoff?.neutralGuidance && `${tradeoff.neutralGuidance.dynamicTrigger}。`],
    ['从格边界提示', follow && follow.kind !== '真从纯格' ? `${follow.fortuneSwitchRule}。` : undefined],
    ['病药通关路径', paths?.length ? `${paths.join('；')}。` : undefined],
  ]);
  return [
    `主裁定：${result.primaryReason}（${result.incrementStatus}）；主用神：${result.useful}；主忌神：${result.avoid}。`,
    `喜用五行：${result.favorableWuxing.join('、') || '随运平衡'}（十神：${result.favorable.join('、') || '随运平衡'}）；忌神五行：${result.unfavorableWuxing.join('、') || '随运避偏'}（十神：${result.unfavorable.join('、') || '随运避偏'}）。${conditionalText ? `${conditionalText}。` : ''}`,
    ...(options?.compact ? [] : [
      `用神落位（喜用${result.placement.favorableCount}处、忌神${result.placement.unfavorableCount}处）：${placementText}。`,
      `裁定层级：${result.decisionEvidence.appliedLayers.join(' → ')}。`,
    ]),
    ...tradeoffLines,
  ].join('\n');
}
