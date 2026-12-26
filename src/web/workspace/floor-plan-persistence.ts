import { warnDev } from '../../lib/dev-log';

const IMAGE_DB_NAME = 'mingyu-fengshui-assets';
const IMAGE_STORE_NAME = 'floor-plans';

export function openImageDatabase(signal?: AbortSignal): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const request = indexedDB.open(IMAGE_DB_NAME, 1);
    let finished = false;
    const cleanup = () => {
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const fail = (error: unknown) => {
      if (finished) return;
      cleanup();
      reject(error);
    };
    const onAbort = () => fail(signal?.reason);
    const timer = setTimeout(() => fail(new Error('打开户型图库超时。')), 5000);
    signal?.addEventListener('abort', onAbort, { once: true });
    request.onupgradeneeded = () => {
      if (finished) request.transaction?.abort();
      else if (!request.result.objectStoreNames.contains(IMAGE_STORE_NAME)) {
        request.result.createObjectStore(IMAGE_STORE_NAME);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      if (finished) { db.close(); return; }
      cleanup();
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onblocked = () => fail(new Error('户型图库正在被其他标签页使用。'));
    request.onerror = () => fail(request.error || new Error('浏览器存储不可用'));
  });
}

async function runImageStoreRequest<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (typeof indexedDB === 'undefined') throw new Error('浏览器存储不可用');
  const db = await openImageDatabase(signal);
  try {
    signal?.throwIfAborted();
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE_NAME, mode);
      const abort = () => {
        try {
          tx.abort();
        } catch (error) {
          if (!(error instanceof DOMException && error.name === 'InvalidStateError')) {
            warnDev('fengshui-store', '取消户型图存储事务失败', error);
          }
        }
      };
      let request: IDBRequest<T>;
      try {
        request = action(tx.objectStore(IMAGE_STORE_NAME));
      } catch (error) {
        abort();
        reject(error);
        return;
      }
      let txError: unknown;
      signal?.addEventListener('abort', abort, { once: true });
      tx.onerror = (event) => {
        const failed = event?.target as IDBRequest | null;
        txError ??= failed?.error ?? tx.error;
      };
      tx.oncomplete = () => {
        signal?.removeEventListener('abort', abort);
        resolve(request.result);
      };
      tx.onabort = () => {
        signal?.removeEventListener('abort', abort);
        reject(signal?.reason ?? tx.error ?? txError ?? new Error('浏览器存储失败'));
      };
    });
  } finally {
    db.close();
  }
}

const imageRecordKey = (id: string) => `profile:${id}`;

export function loadFloorPlanImageBlob(imageId: string, signal?: AbortSignal): Promise<Blob | undefined> {
  return runImageStoreRequest<Blob | undefined>('readonly', (store) => store.get(imageRecordKey(imageId)), signal);
}

export async function saveFloorPlanImageBlob(imageId: string, blob: Blob, signal?: AbortSignal): Promise<void> {
  await runImageStoreRequest('readwrite', (store) => store.put(blob, imageRecordKey(imageId)), signal);
}

export async function deleteFloorPlanImageBlob(imageId: string): Promise<void> {
  await runImageStoreRequest('readwrite', (store) => store.delete(imageRecordKey(imageId)));
}
