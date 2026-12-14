import type { birthForNaming } from '../naming-foundation';

type Context = Awaited<ReturnType<typeof birthForNaming>>;
type Preference = { stable: string[]; source: string };
type Segment = NonNullable<Context>['segments'][number];

export function manualElementTarget(preference: Pick<Preference, 'source'>) {
  return preference.source === '用户指定' || preference.source.includes('手动');
}

/** 用户目标决定筛选，不改写出生盘。共同忌神在用神裁定层取交集，交集为空即无共同项。 */
export function namingElements(context: Context, preference: Preference, manual = manualElementTarget(preference)) {
  const segments = context?.segments ?? [];
  const commonAvoid = segments[0]?.usefulGod.unfavorable.filter(el =>
    segments.every(s => s.usefulGod.unfavorable.includes(el))) ?? [];
  const favorableAll = manual ? [...new Set(preference.stable)]
    : [...new Set([...preference.stable, ...(context?.stableUsefulGod ?? [])])].filter(el => !commonAvoid.includes(el));
  const avoidElements = [...new Set(commonAvoid)].filter(el => !favorableAll.includes(el));
  const conditionalAvoidElements = [...new Set(segments.flatMap(s => s.usefulGod.unfavorable))]
    .filter(el => !commonAvoid.includes(el) && !favorableAll.includes(el));
  return { manual, favorableAll, avoidElements, conditionalAvoidElements };
}

/** 统计实际分段，不以段数当作时长或概率。可同时显示某五行在不同时段为喜、为忌。 */
export function birthElementCheck(context: Context, elements: readonly (string | null | undefined)[]) {
  const segments = context?.segments;
  if (!segments?.length) return '';
  const hits = (el: string, field: keyof Pick<Segment['usefulGod'], 'favorable' | 'unfavorable'>) =>
    segments.filter(s => s.usefulGod[field]?.includes(el)).length;
  const parts = [...new Set(elements)].flatMap(el => {
    if (!el) return [];
    const fav = hits(el, 'favorable'), avoid = hits(el, 'unfavorable');
    return [segments.length === 1 ? `${el}：${fav ? '喜' : avoid ? '忌' : '未列喜忌'}`
      : `${el}：喜${fav}/${segments.length}段、忌${avoid}/${segments.length}段`];
  });
  return parts.length ? `出生用神复核（${parts.join('；')}）${segments.length > 1 ? '，段数不代表概率' : ''}` : '';
}
