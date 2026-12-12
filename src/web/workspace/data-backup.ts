import { buildLocalDataBackupAsync } from './backup-codec';
import { triggerBackupDownload } from './backup-blob-lifecycle';
import { HISTORY_DB_BACKUP_UNAVAILABLE } from './history-backup-ops';

export { BACKUP_FORMAT_TAG, BACKUP_SCHEMA_VERSION, type LocalDataBackupPayload } from './workspace-migrations';
export { HISTORY_DB_BACKUP_UNAVAILABLE };
export { BACKUP_SETTINGS_RESTORED_EVENT } from './workspace-preferences';
export { BACKUP_ARRAY_KEYS, BACKUP_SCALAR_KEYS, type LocalDataImportSummary } from './backup-validation';
export { buildLocalDataBackupAsync };
export { importLocalDataBackupAsync } from './backup-import-transaction';

/** 触发下载包含 IndexedDB 全量历史的 JSON 备份。 */
export async function downloadLocalDataBackupAsync(
  storage?: Storage,
  options?: { localOnly?: boolean },
): Promise<ReturnType<typeof triggerBackupDownload>> {
  const payload = await buildLocalDataBackupAsync(storage, options);
  return triggerBackupDownload(payload, options?.localOnly ? 'mingyu-local-only-backup' : 'mingyu-backup');
}
