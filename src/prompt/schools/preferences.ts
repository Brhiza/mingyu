import type { Method } from '../../method-meta';
import { asRecord } from '../../lib/record-coerce';
import { buildSchoolIdentifiers } from './identifiers';

// 首屏恢复设置和周易查询只需校验 ID。完整取证文案在打开选择器或生成提示词时加载。
declare const __MINGYU_SCHOOL_IDS__: Record<string, string[]>;
export const schoolIdentifiers = typeof __MINGYU_BROWSER_ASSETS__ !== 'undefined' && __MINGYU_BROWSER_ASSETS__
  ? __MINGYU_SCHOOL_IDS__
  : buildSchoolIdentifiers();

export type SchoolField = 'schools' | 'baziSchools' | 'ziweiSchools';
export type SchoolSelections = Partial<Record<SchoolField, string[]>>;
export type SchoolPreferences = Partial<Record<Method, SchoolSelections>>;
export const schoolMethods = [...Object.keys(schoolIdentifiers) as Method[], 'bazi-ziwei' as const];

// 设置来自本地存储或备份，只采纳当前术数仍支持的选项。外部 API 另由严格 schema 校验。
export function selectedSchoolOptions(method: Method, value: unknown): SchoolSelections {
  const selected: SchoolSelections = {};
  const source = asRecord(value);
  if (!source) return selected;
  const fields: SchoolField[] = method === 'bazi-ziwei' ? ['baziSchools', 'ziweiSchools'] : ['schools'];
  for (const field of fields) {
    const raw = source[field];
    if (!Array.isArray(raw)) continue;
    const key = field === 'baziSchools' ? 'bazi' : field === 'ziweiSchools' ? 'ziwei' : method;
    if (!Object.hasOwn(schoolIdentifiers, key)) continue;
    const ids = new Set(schoolIdentifiers[key]);
    const filtered = [...new Set(raw.filter((id): id is string => typeof id === 'string' && ids.has(id)))];
    if (filtered.length) selected[field] = filtered;
  }
  return selected;
}

export function hasSchoolGroups(method: Method): boolean {
  return method === 'bazi-ziwei'
    ? Boolean(schoolIdentifiers.bazi?.length || schoolIdentifiers.ziwei?.length)
    : Boolean(schoolIdentifiers[method]?.length);
}

export function toggleSchool(preferences: SchoolPreferences = {}, method: Method, field: SchoolField, id: string): SchoolPreferences {
  const next = { ...preferences };
  const selection = { ...next[method] };
  const old = selection[field] ?? [];
  const ids = old.includes(id) ? old.filter(value => value !== id) : [...old, id];
  if (ids.length) selection[field] = ids;
  else delete selection[field];
  if (Object.keys(selection).length) next[method] = selection;
  else delete next[method];
  return next;
}

export function normalizeSchoolPreferences(value: unknown): SchoolPreferences {
  const source = asRecord(value);
  const prefs: SchoolPreferences = {};
  if (source) for (const method of schoolMethods) {
    const selected = selectedSchoolOptions(method, source[method]);
    if (Object.keys(selected).length) prefs[method] = selected;
  }
  return prefs;
}
