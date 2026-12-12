import { pillarLabels as PILLAR_LABELS } from './pillar-labels';
import { kvLines } from '../shared/declarative';
import { WUXING } from '../ganzhi-foundation';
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
  const avoidSet = new Set(result.unfavorableWuxing);
  const paths = tradeoff?.mediationPaths.map(({ conflictType, severity, involved, primaryRemedy, alternativeRemedy }) => {
    const cleanPrimary = trimPriority(primaryRemedy);
    const cleanAlt = trimPriority(alternativeRemedy);
    const altEl = cleanAlt.match(/（([木火土金水])）/)?.[1];
    const altText = altEl && avoidSet.has(altEl)
      ? (/^(?:严禁|严忌|忌)/u.test(cleanAlt) ? cleanAlt : `${cleanAlt.split('（')[0]}属本局忌神${altEl}，本局忌用`)
      : `备选：${cleanAlt}`;
    const stemTags = involved.filter((x) => /^[年月日時时]干/u.test(x) || (x.includes('干') && !x.includes('支')));
    const branchTags = involved.filter((x) => !stemTags.includes(x));
    const splitInvolved = severity === '显性明透' && stemTags.length > 0 && branchTags.length > 0
      ? `干明透${stemTags.join('、')}＋支通根${branchTags.join('、')}`
      : involved.join('、');
    return `${conflictType}[${severity}：${splitInvolved}]→首选${cleanPrimary}（${altText}）`;
  });
  const rawSynthesis = tradeoff?.synthesis ?? '';
  const climateOverrode = result.primaryReason === '调候'
    || result.primaryReason === '中和调候'
    || Boolean(result.conditionalFavorableStems?.length);
  const isStrongAvoid = result.avoid === '印星' || result.avoid === '比劫';
  const reconciledSynthesis = !climateOverrode && rawSynthesis.includes('冬夏急候先顾调候')
    ? `寒暖偏候未覆写${result.primaryReason}主轴：喜用（${result.favorableWuxing.join('、') || '平衡'}）为纲，调候忌神五行仅限岁运${isStrongAvoid ? '财食泄耗得力、不致助忌泛滥' : '护身得力'}时佐用`
    : rawSynthesis;
  const cleanedSynthesis = paths?.length
    ? reconciledSynthesis.replace(/；?原局见[^；。]*病药宜[^；。]*/g, '').replace(/^；+|；+$/g, '').trim()
    : reconciledSynthesis;
  const tradeoffLines = kvLines([
    ['权衡要点', cleanedSynthesis ? `${cleanedSynthesis}。` : undefined],
    ['中和动态取用', tradeoff?.neutralGuidance && `${tradeoff.neutralGuidance.dynamicTrigger}。`],
    ['从格边界提示', follow && follow.kind !== '真从纯格' ? `${follow.fortuneSwitchRule}。` : undefined],
    ['病药通关路径', paths?.length ? `${paths.join('；')}。` : undefined],
  ]);
  const neutralWuxing = WUXING.filter(
    (w) => !result.favorableWuxing.includes(w) && !result.unfavorableWuxing.includes(w),
  );
  const neutralText = neutralWuxing.length ? `；闲平五行：${neutralWuxing.join('、')}` : '';
  const clarityLine = !options?.compact && result.clarityProfile
    ? [`用神成色：${result.clarityProfile.summary}。`]
    : [];
  const storehouseLine = !options?.compact && result.storehouseProfile
    ? [`四库墓库：${result.storehouseProfile.summary}。`]
    : [];
  return [
    `主裁定：${result.primaryReason}（${result.incrementStatus}）；主用神：${result.useful}；主忌神：${result.avoid}。`,
    `喜用五行：${result.favorableWuxing.join('、') || '随运平衡'}（十神：${result.favorable.join('、') || '随运平衡'}）；忌神五行：${result.unfavorableWuxing.join('、') || '随运避偏'}（十神：${result.unfavorable.join('、') || '随运避偏'}）${neutralText}。${conditionalText ? `${conditionalText}。` : ''}`,
    ...(options?.compact ? [] : [
      `用神落位（喜用${result.placement.favorableCount}处、忌神${result.placement.unfavorableCount}处）：${placementText}。`,
      ...clarityLine,
      ...storehouseLine,
      `裁定层级：${result.decisionEvidence.appliedLayers.join(' → ')}。`,
    ]),
    ...tradeoffLines,
  ].join('\n');
}
