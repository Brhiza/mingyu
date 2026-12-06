import { toast } from '../../components/ui/toast';
import { createClientId } from '../../lib/client-id';
import { warnDev } from '../../lib/dev-log';
import { PERSONAL_CASES_STORAGE_KEY } from './case-codec';
import { isIndexedDbAvailable, readLocalValueStrict, writeLocalValue as writeStorage } from './history-tx';

export const CASES_STORE_EVENT = 'mingyu:v2:cases-store';
export const HISTORY_RECORDS_EVENT = 'mingyu:history-records';

export const HISTORY_SYNC_KEY = 'mingyu:history-sync';

export function readStorage(key: string, storage?: Storage): string | null {
  try {
    return readLocalValueStrict(key, storage);
  } catch (error) {
    warnDev('cases-store', `读取本地记录失败（${key}）`, error);
    return null;
  }
}

export function createHistorySyncChannel() {
  let lastHistorySyncAt = 0;
  const historySyncChannel = (() => {
    if (typeof window === 'undefined' || !isIndexedDbAvailable() || typeof BroadcastChannel === 'undefined') return null;
    try {
      return new BroadcastChannel(HISTORY_SYNC_KEY);
    } catch (error) {
      warnDev('cases-store', '无法建立历史记录广播通道，将使用存储事件同步', error);
      return null;
    }
  })();

  const notifyHistoryDbChanged = (): void => {
    const previous = Number(readStorage(HISTORY_SYNC_KEY)?.split(':', 1)[0]);
    lastHistorySyncAt = Math.max(Date.now(), lastHistorySyncAt + 1, Number.isSafeInteger(previous) ? previous + 1 : 0);
    const nonce = `${lastHistorySyncAt}:${createClientId('history')}`;
    if (!writeStorage(HISTORY_SYNC_KEY, nonce) && typeof window !== 'undefined') {
      warnDev('cases-store', '写入历史记录同步标记失败');
    }
    try {
      historySyncChannel?.postMessage(nonce);
    } catch (error) {
      warnDev('cases-store', '广播历史记录变更失败', error);
    }
  };

  return { historySyncChannel, notifyHistoryDbChanged };
}

export const HISTORY_RESULT_MEM_CACHE_LIMIT = 40;
export const DEFAULT_CASE_NAME = '案例';
export const PERSONAL_CASE_CAPACITY_ERROR = '档案已达上限，请取消置顶或删除一条档案后重试。';
export const PERSONAL_CASE_DELETED_ERROR = '此档案已删除，无法保存原记录。可将当前资料另存为新档案。';

export class PersonalCaseWriteError extends Error {}
export class PersonalCaseCapacityError extends PersonalCaseWriteError {}
export class PersonalCaseConflictError extends PersonalCaseWriteError {}
export class CaseRevisionChangedError extends PersonalCaseWriteError {}

/** The browser entry points hold this lock across each read/modify/write. */
export function withCaseRecordsWriteLock<T>(write: () => T): T | Promise<T> {
  const locks = globalThis.window?.navigator?.locks;
  return typeof locks?.request === 'function' ? locks.request(PERSONAL_CASES_STORAGE_KEY, write) : write();
}

export type CaseSortMode = 'recent' | 'name' | 'birth';

export function dispatchStoreEvent(event: string): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(event));
  }
}

export const emitHistoryChange = () => dispatchStoreEvent(HISTORY_RECORDS_EVENT);
export const emitStoreChange = () => dispatchStoreEvent(CASES_STORE_EVENT);
export const generateId = createClientId;

export function failCaseWrite(message: string, cause?: unknown): never {
  if (cause !== undefined) warnDev('cases-store', message, cause);
  toast.error(message);
  throw new Error(message, { cause });
}

export function nextCaseVersion(previous?: string): string {
  return new Date(Math.max(Date.now(), (Date.parse(previous ?? '') || 0) + 1)).toISOString();
}
