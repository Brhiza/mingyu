import { COMPAT_SYSTEMS_STORAGE_KEY } from './system-preference-keys';
import { readSystemPreference, writeSystemPreference } from './system-preferences';
import { METHOD_META } from '../../method-meta';
import type { CompatibilityChartTabId } from './chart-tabs';

export const ALL_COMPAT_SYSTEMS: readonly CompatibilityChartTabId[] = [
  'bazi-synastry',
  'ziwei-synastry',
  'astrolabe-synastry',
  'vedic',
  'suyao',
  'maya',
  'human-design',
];
export const DEFAULT_COMPAT_SYSTEMS: readonly CompatibilityChartTabId[] = [
  'bazi-synastry',
  'ziwei-synastry',
];
export const COMPAT_SYSTEM_META = Object.fromEntries(ALL_COMPAT_SYSTEMS.map((id) => {
  const meta = METHOD_META[id];
  const compat = meta.compatibility as { label?: string };
  return [id, { id, label: compat.label ?? meta.label, shortLabel: meta.shortLabel }];
})) as Record<CompatibilityChartTabId, { id: CompatibilityChartTabId; label: string; shortLabel: string }>;

export function normalizeCompatSystems(ids: readonly string[]): CompatibilityChartTabId[] {
  const valid = new Set(ids);
  const ordered = ALL_COMPAT_SYSTEMS.filter((id) => valid.has(id));
  return ordered.length > 0 ? ordered : [...DEFAULT_COMPAT_SYSTEMS];
}

export function readSavedCompatSystems(): CompatibilityChartTabId[] {
  return readSystemPreference(COMPAT_SYSTEMS_STORAGE_KEY, DEFAULT_COMPAT_SYSTEMS, normalizeCompatSystems);
}

export function saveCompatSystems(systems: readonly CompatibilityChartTabId[]): CompatibilityChartTabId[] {
  return writeSystemPreference(COMPAT_SYSTEMS_STORAGE_KEY, normalizeCompatSystems(systems), '合盘系统偏好未保存，请检查浏览器存储。');
}
