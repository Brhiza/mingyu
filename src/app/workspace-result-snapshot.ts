import type { Method } from '../method-meta';
import { warnDev } from '../lib/dev-log';
import { readSessionStorage } from '../web/browser-storage';
import { readHistoryResultVersion, RESULT_SNAPSHOT_STORAGE_KEY, type HistoryResultSnapshot } from '../web/workspace/divination-codec';
import type { ResultViewState } from './components/result/result-state';
import { isRangeChartMethod, isWorkspaceMethod, type TopDomainId } from './workspace-catalog';

export type ResultMode = 'personal' | 'compatibility' | 'divination';

export function isResultMode(mode: unknown): mode is ResultMode {
  return mode === 'personal' || mode === 'compatibility' || mode === 'divination';
}

export interface StoredResultSnapshot {
  url: string;
  mode: ResultMode;
  activeMethod: Method;
  featureId: string;
  domainHint: TopDomainId;
  caseId?: string;
  recordId?: string;
  recordUpdatedAt?: string;
  caseUpdatedAt?: string;
  person?: unknown;
  partner?: unknown;
  question?: string;
  initialPayload?: Record<string, unknown>;
  initialResult?: HistoryResultSnapshot;
  viewState?: ResultViewState;
  entryId?: string;
}

const RESULT_SNAPSHOT_LIMIT = 6;

function resultSnapshotKey(entryId?: string): string {
  return entryId ? `${RESULT_SNAPSHOT_STORAGE_KEY}:${entryId}` : RESULT_SNAPSHOT_STORAGE_KEY;
}

export function saveResultSnapshot(snapshot: StoredResultSnapshot): void {
  const storage = readSessionStorage();
  if (!storage) return;
  try {
    const key = resultSnapshotKey(snapshot.entryId);
    const prefix = `${RESULT_SNAPSHOT_STORAGE_KEY}:`;
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter((item): item is string => Boolean(item?.startsWith(prefix) && item !== key))
      .map((item) => {
        try {
          return { key: item, savedAt: Number(JSON.parse(storage.getItem(item) ?? '{}')?.savedAt) || 0 };
        } catch {
          return { key: item, savedAt: 0 };
        }
      })
      .sort((a, b) => a.savedAt - b.savedAt);
    while (keys.length >= RESULT_SNAPSHOT_LIMIT) storage.removeItem(keys.shift()!.key);
    const recordUpdatedAt = snapshot.recordUpdatedAt ?? (snapshot.recordId && snapshot.mode !== 'compatibility'
      ? readHistoryResultVersion(snapshot.initialResult, snapshot.recordId) : undefined);
    const saved = { ...snapshot, recordUpdatedAt, savedAt: Date.now() };
    const raw = JSON.stringify(saved);
    for (;;) {
      try {
        storage.setItem(key, raw);
        return;
      } catch {
        const oldest = keys.shift();
        if (!oldest) break;
        storage.removeItem(oldest.key);
      }
    }
    if (snapshot.mode !== 'divination' || isRangeChartMethod(snapshot.activeMethod)) {
      storage.setItem(key, JSON.stringify({ ...saved, initialResult: undefined }));
    } else {
      warnDev('workspace-router', '会话存储空间不足，本次占卜结果页快照未保存');
    }
  } catch (error) {
    warnDev('workspace-router', '保存结果页快照失败', error);
  }
}

export function loadResultSnapshot(entryId?: string): StoredResultSnapshot | null {
  const storage = readSessionStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(resultSnapshotKey(entryId)) ?? storage.getItem(RESULT_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredResultSnapshot>;
    if (!parsed || typeof parsed.activeMethod !== 'string' || !isWorkspaceMethod(parsed.activeMethod)) {
      return null;
    }
    if (!isResultMode(parsed.mode)) return null;
    return parsed as StoredResultSnapshot;
  } catch (error) {
    warnDev('workspace-router', '读取结果页快照失败', error instanceof Error ? error.name : undefined);
    return null;
  }
}
