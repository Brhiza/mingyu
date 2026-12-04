import { METHOD_META, type CompatibilityChartTabGroup, type PersonalChartTabGroup } from '../../method-meta';
import { methodsWith, type MethodWith } from '../../method-registry';

export type { CompatibilityChartTabGroup, PersonalChartTabGroup } from '../../method-meta';

export type PersonalChartTabId = MethodWith<'personal'>;
export type CompatibilityChartTabId = MethodWith<'compatibility'>;
export type DivinationFormMethod = MethodWith<'divination'>;

export const DIVINATION_FORM_METHODS: readonly DivinationFormMethod[] = methodsWith('divination')
  .sort((left, right) => METHOD_META[left].divination.order - METHOD_META[right].divination.order);

export function isDivinationFormMethod(method: string): method is DivinationFormMethod {
  return DIVINATION_FORM_METHODS.some((id) => id === method);
}

export const PERSONAL_CHART_TABS: ReadonlyArray<{
  id: PersonalChartTabId;
  label: string;
  shortLabel: string;
  group: PersonalChartTabGroup;
}> = methodsWith('personal')
  .sort((left, right) => METHOD_META[left].personal.order - METHOD_META[right].personal.order)
  .map((id) => {
    const { personal, label, shortLabel } = METHOD_META[id];
    return { id, label: 'label' in personal ? personal.label : label, shortLabel, group: personal.group };
  });

export const COMPATIBILITY_CHART_TABS: ReadonlyArray<{
  id: CompatibilityChartTabId;
  label: string;
  shortLabel: string;
  group: CompatibilityChartTabGroup;
}> = methodsWith('compatibility')
  .sort((left, right) => METHOD_META[left].compatibility.order - METHOD_META[right].compatibility.order)
  .map((id) => {
    const { compatibility, label, shortLabel } = METHOD_META[id];
    return { id, label: 'label' in compatibility ? compatibility.label : label, shortLabel, group: compatibility.group };
  });

export function isPersonalChartMethod(method: string): method is PersonalChartTabId {
  return PERSONAL_CHART_TABS.some((item) => item.id === method);
}

export function isCompatibilityChartMethod(method: string): method is CompatibilityChartTabId {
  return COMPATIBILITY_CHART_TABS.some((item) => item.id === method);
}

export function resolveChartEditTarget(method: string, mode?: 'personal' | 'compatibility' | 'divination') {
  if (mode === 'personal' && isPersonalChartMethod(method)) return { mode, method, featureId: method };
  if (mode === 'compatibility' && isCompatibilityChartMethod(method)) {
    return { mode, method, featureId: 'compatibility' };
  }
  return null;
}
