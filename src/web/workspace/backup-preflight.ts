import { decodeSingleReadings, SINGLE_READINGS_STORAGE_KEY } from './single-reading-storage';
import { AGENT_SESSIONS_STORAGE_KEY, sanitizeAgentSessions } from '../web-agent-storage';
import { COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY, PERSONAL_CASES_STORAGE_KEY } from './case-codec';
import { readLocalValueStrict } from './history-tx';
import { BACKUP_ARRAY_KEYS, BACKUP_SCALAR_KEYS, preflightStorage, readIncomingArray, type LocalDataImportSummary } from './backup-validation';
import { restoreLocalItems } from './backup-local-restore';

export function preflightBackupLocalItems(otherItems: Record<string, unknown>, storage: Storage, summary: LocalDataImportSummary): LocalDataImportSummary | undefined {
  const malformedArrays = BACKUP_ARRAY_KEYS.filter((key) => {
    if (key === DIVINATION_RECORDS_STORAGE_KEY || !Object.hasOwn(otherItems, key)) return false;
    const list = readIncomingArray(otherItems[key]);
    if (!list) return true;
    if (key === PERSONAL_CASES_STORAGE_KEY || key === COMPATIBILITY_RECORDS_STORAGE_KEY) {
      try {
        const existingRaw = readLocalValueStrict(key, storage);
        if (existingRaw !== null && !readIncomingArray(existingRaw)) return true;
      } catch {
        return true;
      }
    }
    if (key === SINGLE_READINGS_STORAGE_KEY) return decodeSingleReadings(list).length !== list.length;
    if (key === AGENT_SESSIONS_STORAGE_KEY) return list.some((row) => !sanitizeAgentSessions([row]).length);
    return false;
  });
  if (malformedArrays.length) return { ...summary, failedItems: malformedArrays };
  const checked = restoreLocalItems(otherItems, preflightStorage(storage), true);
  const invalidCases = new Set(checked.invalidCaseRecords?.map(({ key }) => key));
  const malformed = checked.failedItems.filter((key) => invalidCases.has(key) ||
    (key === PERSONAL_CASES_STORAGE_KEY && !checked.personalCasesSkippedCapacity) ||
    BACKUP_SCALAR_KEYS.some((item) => item === key));
  if (malformed.length) return { ...summary, failedItems: malformed, invalidCaseRecords: checked.invalidCaseRecords };
  return undefined;
}
