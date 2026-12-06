import { getHistoryLocalStorage } from './history-tx';

export const LEGACY_SYDF_CASES_KEY = 'shiyue-cases';
export const LEGACY_SYDF_GUANGXING_BIRTH_KEY = 'guangxing-birth';
export const LEGACY_SYDF_ACTIVE_CASE_KEY = 'shiyue-active-case-v1';
export const LEGACY_SYDF_PREFERENCES_KEY = 'shiyue-preferences';
export const LEGACY_SYDF_AI_KEYS_KEY = 'shiyue-ai-keys-v1';
export const LEGACY_SYDF_HISTORY_KEYS = ['shiyue-history', 'sydf-history', 'guangxing-history'] as const;

export const LEGACY_V1_PERSONAL_CASES_KEY = 'prompt_studio_personal_history_v1';
export const LEGACY_V1_COMPAT_KEY = 'prompt_studio_compatibility_history_v1';
export const LEGACY_V1_HISTORY_KEY = 'prompt_studio_divination_history_v1';
export const LEGACY_V1_ACTIVE_CASE_KEY = 'mingyu_active_personal_case_v1';

const NON_EMPTY_LEGACY_DATA_KEYS = [
  LEGACY_SYDF_CASES_KEY,
  LEGACY_SYDF_GUANGXING_BIRTH_KEY,
  ...LEGACY_SYDF_HISTORY_KEYS,
  LEGACY_SYDF_AI_KEYS_KEY,
  LEGACY_V1_PERSONAL_CASES_KEY,
  LEGACY_V1_COMPAT_KEY,
  LEGACY_V1_HISTORY_KEY,
] as const;

export function hasAnyLegacySydfStorageKey(storage: Storage | undefined = getHistoryLocalStorage()): boolean {
  if (!storage) return false;
  for (const key of NON_EMPTY_LEGACY_DATA_KEYS) {
    try {
      const raw = storage.getItem(key)?.trim();
      if (raw && raw !== '[]' && raw !== 'null') return true;
    } catch {
      return false;
    }
  }
  try {
    const prefs = storage.getItem(LEGACY_SYDF_PREFERENCES_KEY);
    return Boolean(prefs && prefs.includes('apiKey'));
  } catch {
    return false;
  }
}
