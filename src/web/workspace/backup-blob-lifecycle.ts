import { downloadBlob } from '../../lib/download-blob';
import { deleteFloorPlanImageBlob, floorPlanImageId, PROFILES_STORAGE_KEY } from './fengshui-store';
import { type LocalDataBackupPayload } from './workspace-migrations';
import { readLocalValueStrict } from './history-tx';
import { warnDev } from '../../lib/dev-log';
import { stageFloorPlanImages } from './floor-plan-backup';
import { backupHouseProfiles, type LocalDataImportSummary } from './backup-validation';
import { restoreLocalItems } from './backup-local-restore';

interface BackupDownload {
  fileName: string;
  itemCount: number;
  historyWithoutOriginal: number;
  floorPlanImagesMissing: number;
}

export function triggerBackupDownload(payload: LocalDataBackupPayload, filePrefix = 'mingyu-backup'): BackupDownload {
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `${filePrefix}-${stamp}.json`;
  downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }), fileName, 1500);
  return {
    fileName, itemCount: Object.keys(payload.items).length,
    historyWithoutOriginal: payload.historyWithoutOriginal ?? 0,
    floorPlanImagesMissing: payload.floorPlanImagesMissing ?? 0,
  };
}

export async function restoreBackupFloorPlans(
  otherItems: Record<string, unknown>, storage: Storage, floorPlanImages: unknown,
): Promise<LocalDataImportSummary> {
  const profiles = backupHouseProfiles(otherItems[PROFILES_STORAGE_KEY]);
  if (!profiles.length) return restoreLocalItems(otherItems, storage);
  let rawLocal: string | null;
  try {
    rawLocal = readLocalValueStrict(PROFILES_STORAGE_KEY, storage);
  } catch (error) {
    warnDev('data-backup', '读取现有风水方案失败，已跳过户型图预写入', error);
    return restoreLocalItems(otherItems, storage);
  }
  const local = new Map(backupHouseProfiles(rawLocal).map((profile) => [profile.id, profile]));
  if (rawLocal !== null && !local.size) return restoreLocalItems(otherItems, storage);
  const { restored, written } = await stageFloorPlanImages(profiles, local, floorPlanImages);
  try {
    return restoreLocalItems(otherItems, storage, false, restored);
  } finally {
    if (written.size) {
      try {
        const rawLive = readLocalValueStrict(PROFILES_STORAGE_KEY, storage);
        const liveProfiles = backupHouseProfiles(rawLive);
        if (rawLive !== null && !liveProfiles.length) throw new Error('无法解析当前风水方案。');
        const live = new Set(liveProfiles.map(floorPlanImageId));
        const obsolete = new Set([...written, ...[...local.values()].map(floorPlanImageId)]);
        const cleanup = await Promise.allSettled(
          [...obsolete].filter((id) => id && !live.has(id)).map((id) => deleteFloorPlanImageBlob(id)),
        );
        for (const result of cleanup) {
          if (result.status === 'rejected') warnDev('data-backup', '清理导入后未引用的户型图失败', result.reason);
        }
      } catch (error) {
        warnDev('data-backup', '无法确认户型图的当前引用，已跳过清理', error);
      }
    }
  }
}
