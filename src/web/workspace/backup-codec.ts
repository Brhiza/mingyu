import { PROFILES_STORAGE_KEY } from './fengshui-store';
import { exportAllDivinationRecordsForBackup, readStoredPersonalCaseRows } from './cases-store';
import { DIVINATION_RECORDS_STORAGE_KEY, PERSONAL_CASES_STORAGE_KEY, parseJsonArray } from './case-codec';
import { decodeDivinationRecord } from './divination-codec';
import { encodeBackupPayload, type LocalDataBackupPayload } from './workspace-migrations';
import { getHistoryLocalStorage, isIndexedDbAvailable, readLocalValueStrict } from './history-tx';
import { collectFloorPlanImages, expectsFloorPlanImage } from './floor-plan-backup';
import { BACKUP_ARRAY_KEYS, BACKUP_OBJECT_KEYS, BACKUP_SCALAR_KEYS, backupArrayKeys, backupHouseProfiles, parseBackupArray, parseBackupObject } from './backup-validation';

function collectBackupItems(storage?: Storage, allowPolicyDeniedLocalStorageFallback = false) {
  const items: Record<string, string> = {};
  const options = { allowPolicyDeniedLocalStorageFallback };
  for (const key of [...BACKUP_ARRAY_KEYS, ...BACKUP_SCALAR_KEYS]) {
    if (allowPolicyDeniedLocalStorageFallback && key === DIVINATION_RECORDS_STORAGE_KEY) continue;
    if (key === PERSONAL_CASES_STORAGE_KEY) {
      const raw = readLocalValueStrict(key, storage, options);
      if (raw !== null) parseBackupArray(key, raw);
      const cases = readStoredPersonalCaseRows(storage, options);
      if (raw !== null || cases.length > 0) {
        items[key] = JSON.stringify(cases);
      }
      continue;
    }
    const raw = readLocalValueStrict(key, storage, options);
    if (raw !== null) {
      if (backupArrayKeys.has(key)) parseBackupArray(key, raw);
      else if (BACKUP_OBJECT_KEYS.has(key)) parseBackupObject(key, raw);
      items[key] = raw;
    }
  }
  return items;
}

function encodeDataBackup(items: Record<string, string>): LocalDataBackupPayload {
  const history = parseJsonArray(items[DIVINATION_RECORDS_STORAGE_KEY] ?? null) ?? [];
  const historyWithoutOriginal = history.filter((row) => decodeDivinationRecord(row)?.fullResult === undefined).length;
  const floorPlanImagesMissing = backupHouseProfiles(items[PROFILES_STORAGE_KEY]).filter(expectsFloorPlanImage).length;
  return { ...encodeBackupPayload(items), historyWithoutOriginal, floorPlanImagesMissing };
}

/** 导出包含 IndexedDB 全部占卜历史的完整本地备份。 */
export async function buildLocalDataBackupAsync(
  storage?: Storage,
  options?: { localOnly?: boolean },
): Promise<LocalDataBackupPayload> {
  const currentStorage = getHistoryLocalStorage();
  const target = storage ?? currentStorage;
  const canReadIndexedDb = !options?.localOnly && target === currentStorage && isIndexedDbAvailable();
  const items = collectBackupItems(target, canReadIndexedDb);
  const allHistory = await exportAllDivinationRecordsForBackup(target, options);
  if (allHistory.length > 0 || Object.hasOwn(items, DIVINATION_RECORDS_STORAGE_KEY)) {
    items[DIVINATION_RECORDS_STORAGE_KEY] = JSON.stringify(allHistory);
  }
  const payload = encodeDataBackup(items);
  if (options?.localOnly || target !== currentStorage) return payload;
  const profiles = backupHouseProfiles(items[PROFILES_STORAGE_KEY]);
  return profiles.length ? { ...payload, ...await collectFloorPlanImages(profiles) } : payload;
}
