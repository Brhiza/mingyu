import type { GlobalRulesSettings } from '../../../web/web-settings';
import { schoolMethods, type SchoolPreferences } from '../../../prompt/schools';
import { isQuotaExceededError } from '../../../web/browser-storage';

const PLACE_FIELDS = ['defaultPlaceDisplayName', 'defaultPlaceLongitude', 'defaultPlaceLatitude'] as const;

class SettingsConflictError extends Error {}

export function sameSetting(a: unknown, b: unknown): boolean {
  return Object.is(a, b) || (Array.isArray(a) && Array.isArray(b) && JSON.stringify(a) === JSON.stringify(b));
}

export function mergeSettingsFields<T extends object>(
  baseline: T,
  draft: T,
  latest: T,
  atomicFields: readonly (keyof T)[] = [],
): T {
  const merged = { ...latest };
  for (const key of Object.keys(baseline) as (keyof T)[]) {
    const fields = atomicFields.includes(key) ? atomicFields : [key];
    if (fields.every((field) => sameSetting(baseline[field], draft[field]))) continue;
    if (fields.some((field) => !sameSetting(baseline[field], latest[field])) &&
        fields.some((field) => !sameSetting(draft[field], latest[field]))) {
      throw new SettingsConflictError();
    }
    merged[key] = draft[key];
  }
  return merged;
}

export function mergeRulesDraft(baseline: GlobalRulesSettings, draft: GlobalRulesSettings, latest: GlobalRulesSettings) {
  const mergeGroup = <K extends keyof GlobalRulesSettings>(group: K) => {
    latest[group] = mergeSettingsFields(baseline[group], draft[group], latest[group]);
  };
  for (const group of Object.keys(latest) as (keyof GlobalRulesSettings)[]) {
    if (group !== 'time' && group !== 'prompt') mergeGroup(group);
  }
  latest.time = mergeSettingsFields(baseline.time, draft.time, latest.time, PLACE_FIELDS);
  // The preset is derived from the individual prompt settings.
  const { schoolSelections: base, ...basePrompt } = baseline.prompt;
  const { schoolSelections: changed, ...draftPrompt } = draft.prompt;
  const selections: SchoolPreferences = { ...latest.prompt.schoolSelections };
  for (const method of schoolMethods) {
    const old = JSON.stringify(base?.[method]);
    const next = JSON.stringify(changed?.[method]);
    if (old === next) continue;
    const saved = JSON.stringify(selections[method]);
    if (saved !== old && saved !== next) throw new SettingsConflictError();
    if (changed?.[method]) selections[method] = changed[method];
    else delete selections[method];
  }
  latest.prompt = mergeSettingsFields(
    { ...basePrompt, preset: latest.prompt.preset },
    { ...draftPrompt, preset: latest.prompt.preset },
    latest.prompt,
  );
  if (Object.keys(selections).length) latest.prompt.schoolSelections = selections;
  else delete latest.prompt.schoolSelections;
  return latest;
}

export function readSettingsDraft<T>(load: () => T) {
  const baseline = load();
  return { baseline, draft: baseline };
}

export function refreshSettingsDraft<T>(edits: { baseline: T; draft: T }, latest: T) {
  return JSON.stringify(edits.baseline) === JSON.stringify(edits.draft)
    ? { baseline: latest, draft: latest }
    : edits;
}

export function settingsSaveError(error: unknown): string {
  if (error instanceof SettingsConflictError) {
    return '设置已在其他页面修改，与你的修改有冲突。请重新打开设置，查看最新值后再修改。';
  }
  if (error instanceof AggregateError) {
    return '保存设置失败，部分原设置无法恢复。请检查浏览器存储后重试。';
  }
  return isQuotaExceededError(error)
    ? '保存设置失败，浏览器存储空间不足。请释放空间后重试。'
    : '保存设置失败，请检查浏览器存储权限后重试。';
}

export function castingPreset(mode: 'manual' | 'auto'): Partial<GlobalRulesSettings['casting']> {
  const manual = mode === 'manual';
  return {
    preferManualMode: mode, liuyaoDefaultMethod: manual ? 'coins' : 'time',
    meihuaDefaultMethod: manual ? 'number' : 'time', jinkoujueDefaultMethod: manual ? 'branch' : 'time',
    tarotDefaultDrawMode: manual ? 'interactive' : 'random', lenormandDefaultDrawMode: manual ? 'interactive' : 'random',
    ssgwDefaultMode: manual ? 'interactive' : 'random', kongmingDefaultMode: manual ? 'manual' : 'random',
  };
}
