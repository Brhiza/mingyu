import { SINGLE_READINGS_STORAGE_KEY } from './single-reading-storage';
import { AGENT_SESSIONS_STORAGE_KEY, withAgentSessionWriteLock } from '../web-agent-storage';
import { withSettingsWriteLock } from '../web-settings';
import { importDivinationRecords, withCaseRecordsWriteLock } from './cases-store';
import { COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY, PERSONAL_CASES_STORAGE_KEY, ensureCaseLocationResolverLoaded } from './case-codec';
import { parseAndValidateBackupPayload } from './workspace-migrations';
import { getHistoryLocalStorage } from './history-tx';
import { containsSettings, emptyImportSummary, isInvalidHistory, readIncomingArray, recordHistoryImport, type LocalDataImportSummary } from './backup-validation';
import { preflightBackupLocalItems } from './backup-preflight';
import { restoreBackupFloorPlans } from './backup-blob-lifecycle';
import { restoreLocalItems } from './backup-local-restore';

/** 导入本地备份（档案与设置进 localStorage，历史记录完整写入 IndexedDB 并按 ID 去重）。 */
export async function importLocalDataBackupAsync(
  rawText: string,
  storage: Storage | undefined = getHistoryLocalStorage(),
): Promise<LocalDataImportSummary> {
  if (!storage) throw new Error('当前环境不支持本地存储，无法导入备份。');
  const { items: incomingItems, floorPlanImages } = parseAndValidateBackupPayload(rawText);
  const { [DIVINATION_RECORDS_STORAGE_KEY]: rawHistory, ...otherItems } = incomingItems;
  const incomingHistory = readIncomingArray(rawHistory);
  // Invalid or unavailable history must be detected before unrelated local writes.
  const hasHistory = Object.hasOwn(incomingItems, DIVINATION_RECORDS_STORAGE_KEY);
  const summary = emptyImportSummary();
  if (hasHistory && isInvalidHistory(incomingHistory)) {
    summary.failedItems.push(DIVINATION_RECORDS_STORAGE_KEY);
    return summary;
  }
  if ([PERSONAL_CASES_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY].some((key) => Object.hasOwn(otherItems, key))) {
    await ensureCaseLocationResolverLoaded();
  }
  if (incomingHistory?.length) {
    const invalid = preflightBackupLocalItems(otherItems, storage, summary);
    if (invalid) return invalid;
    if (recordHistoryImport(summary, await importDivinationRecords(incomingHistory, storage))) return summary;
  }

  const needsSettingsLock = containsSettings(otherItems) || Object.hasOwn(otherItems, SINGLE_READINGS_STORAGE_KEY);
  const restoreSettings = () => needsSettingsLock
    ? withSettingsWriteLock(() => restoreBackupFloorPlans(otherItems, storage, floorPlanImages))
    : restoreLocalItems(otherItems, storage);
  const restore = () => Object.hasOwn(otherItems, PERSONAL_CASES_STORAGE_KEY) || Object.hasOwn(otherItems, COMPATIBILITY_RECORDS_STORAGE_KEY)
    ? withCaseRecordsWriteLock(restoreSettings) : restoreSettings();
  const restored = Object.hasOwn(otherItems, AGENT_SESSIONS_STORAGE_KEY)
    ? await withAgentSessionWriteLock(restore)
    : await restore();
  return {
    ...restored,
    historyAdded: summary.historyAdded,
    historyConflicts: summary.historyConflicts,
    historySkippedCapacity: summary.historySkippedCapacity,
    failedItems: [...summary.failedItems, ...restored.failedItems],
  };
}
