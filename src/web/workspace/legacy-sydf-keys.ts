import { getHistoryLocalStorage } from './history-tx';

export const LEGACY_SYDF_CASES_KEY = 'shiyue-cases';
export const LEGACY_SYDF_GUANGXING_BIRTH_KEY = 'guangxing-birth';
export const LEGACY_SYDF_ACTIVE_CASE_KEY = 'shiyue-active-case-v1';
export const LEGACY_SYDF_PREFERENCES_KEY = 'shiyue-preferences';
export const LEGACY_SYDF_AI_KEYS_KEY = 'shiyue-ai-keys-v1';
export const LEGACY_SYDF_HISTORY_KEYS = [
  'shiyue-history',
  'sydf-history',
  'guangxing-history',
  'shiyue-name-number-history',
] as const;

export const LEGACY_V1_PERSONAL_CASES_KEY = 'prompt_studio_personal_history_v1';
export const LEGACY_V1_COMPAT_KEY = 'prompt_studio_compatibility_history_v1';
export const LEGACY_V1_HISTORY_KEY = 'prompt_studio_divination_history_v1';
export const LEGACY_V1_ACTIVE_CASE_KEY = 'mingyu_active_personal_case_v1';
export const LEGACY_V1_AI_SETTINGS_KEY = 'mingyu:ai-settings:v1';

export function asLegacyObject(raw: unknown): Record<string, unknown> | undefined {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : undefined;
}

export function parseLegacyJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeGetItem(storage: Storage | undefined, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function hasNonEmptyLegacyArray(storage: Storage | undefined, key: string): boolean {
  const parsed = parseLegacyJson<unknown>(safeGetItem(storage, key));
  return Array.isArray(parsed) && parsed.length > 0;
}

export function hasValidGuangxingBirthObj(raw: unknown): boolean {
  const obj = asLegacyObject(raw);
  if (!obj) return false;
  const hasDate = typeof obj.date === 'string' && obj.date.trim().length > 0;
  const hasYear =
    (typeof obj.year === 'number' && Number.isFinite(obj.year)) ||
    (typeof obj.year === 'string' && obj.year.trim().length > 0);
  return hasDate || hasYear;
}

export function hasObjectApiKey(value: unknown): boolean {
  const obj = asLegacyObject(value);
  return typeof obj?.apiKey === 'string' && obj.apiKey.trim().length > 0;
}

function hasLegacyAiKeysMapValue(raw: unknown): boolean {
  if (typeof raw === 'string') return raw.trim().length > 0;
  if (Array.isArray(raw)) return raw.length > 0;
  const obj = asLegacyObject(raw);
  if (!obj) return false;
  return Object.values(obj).some((item) =>
    (typeof item === 'string' && item.trim().length > 0) || hasObjectApiKey(item),
  );
}

export function hasLegacyAiCredentials(storage: Storage | undefined = getHistoryLocalStorage()): boolean {
  if (!storage) return false;
  if (hasLegacyAiKeysMapValue(parseLegacyJson<unknown>(safeGetItem(storage, LEGACY_SYDF_AI_KEYS_KEY)))) {
    return true;
  }
  const prefs = asLegacyObject(parseLegacyJson<unknown>(safeGetItem(storage, LEGACY_SYDF_PREFERENCES_KEY)));
  if (hasObjectApiKey(prefs?.aiConfig) || (Array.isArray(prefs?.aiChannels) && prefs.aiChannels.some(hasObjectApiKey))) {
    return true;
  }
  const v1Ai = parseLegacyJson<unknown>(safeGetItem(storage, LEGACY_V1_AI_SETTINGS_KEY));
  return hasObjectApiKey(v1Ai);
}

export function hasLegacyProfileKeys(storage: Storage | undefined = getHistoryLocalStorage()): boolean {
  if (!storage) return false;
  if (hasNonEmptyLegacyArray(storage, LEGACY_SYDF_CASES_KEY)) return true;
  if (hasNonEmptyLegacyArray(storage, LEGACY_V1_PERSONAL_CASES_KEY)) return true;
  return hasValidGuangxingBirthObj(parseLegacyJson<unknown>(safeGetItem(storage, LEGACY_SYDF_GUANGXING_BIRTH_KEY)));
}

export function hasAnyLegacySydfStorageKey(storage: Storage | undefined = getHistoryLocalStorage()): boolean {
  if (!storage) return false;
  if (hasLegacyProfileKeys(storage)) return true;
  if (hasNonEmptyLegacyArray(storage, LEGACY_V1_COMPAT_KEY)) return true;
  if (hasNonEmptyLegacyArray(storage, LEGACY_V1_HISTORY_KEY)) return true;
  if (LEGACY_SYDF_HISTORY_KEYS.some((key) => hasNonEmptyLegacyArray(storage, key))) return true;
  return hasLegacyAiCredentials(storage);
}
