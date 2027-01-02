import { asRecord } from '../lib/record-coerce';
export { isQuotaExceededError } from '../lib/storage-quota';

export function readBrowserStorage(): Storage | undefined {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function requireBrowserStorage(): Storage {
  let storage: Storage | undefined;
  try {
    storage = typeof window !== 'undefined' && 'localStorage' in window
      ? window.localStorage
      : globalThis.localStorage;
  } catch (cause) {
    if (typeof cause === 'object' && cause !== null && 'name' in cause && cause.name === 'SecurityError') {
      const error = new Error('浏览器已拦截本地存储访问，请检查隐私模式或站点权限设置（SecurityError）。', { cause });
      error.name = 'SecurityError';
      throw error;
    }
    throw cause;
  }
  if (!storage) throw new Error('浏览器本地存储不可用。');
  return storage;
}

export function writeBrowserValue(
  key: string,
  value: string | null,
  storage = readBrowserStorage(),
): boolean {
  if (!storage) return false;
  try {
    setStorageValue(storage, key, value);
    return true;
  } catch {
    return false;
  }
}

export function readSessionStorage(): Storage | undefined {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) return window.sessionStorage;
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}

export function readSessionValue(key: string, storage = readSessionStorage()): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeSessionValue(
  key: string,
  value: string | null,
  storage = readSessionStorage(),
): boolean {
  if (!storage) return false;
  try {
    setStorageValue(storage, key, value);
    return true;
  } catch {
    return false;
  }
}

export function parseJsonArray(raw: string | null): unknown[] | null {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function requireJsonArray(raw: string | null, message: string): unknown[] {
  const rows = parseJsonArray(raw);
  if (rows === null) throw new Error(message);
  return rows;
}

export function decodeRecordRows<Raw, T>(rows: readonly Raw[], decode: (row: Raw) => T | null): T[] {
  return rows.map((row) => decode(row)).filter((row): row is T => row !== null);
}

export function readLocalValue(key: string, storage = readBrowserStorage()): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function setStorageValue(storage: Storage, key: string, value: string | null): void {
  if (value === null) storage.removeItem(key);
  else storage.setItem(key, value);
}

type StorageChange = { key: string; previous: string | null; value: string | null };

export function storageChanges<Value extends string | null>(
  storage: Storage, entries: ReadonlyArray<readonly [string, Value]>,
): Array<StorageChange & { value: Value }> {
  return entries.map(([key, value]) => ({ key, value, previous: storage.getItem(key) }))
    .filter(({ value, previous }) => value !== previous);
}

/** Roll back only values still owned by this write, in reverse order. */
export function rollbackStorageChanges(storage: Storage, written: readonly StorageChange[]): unknown[] {
  const errors: unknown[] = [];
  for (let index = written.length - 1; index >= 0; index--) {
    const { key, value, previous } = written[index];
    try {
      if (storage.getItem(key) === value) setStorageValue(storage, key, previous);
    } catch (error) {
      errors.push(error);
    }
  }
  return errors;
}

export { retryableModule } from '../lib/retryable-module';

export function readDatabaseRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function canonicalRecordJson(input: unknown): string {
  return JSON.stringify(input, (_key, value: unknown) => {
    const fields = asRecord(value);
    if (!fields) return value;
    return Object.fromEntries(Object.keys(fields).sort().map((key) => [key, fields[key]]));
  });
}

export const optionalString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;
export const stringList = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined;

export function readJsonRecord(text: string): Record<string, unknown> | undefined {
  try {
    return asRecord(JSON.parse(text));
  } catch {
    return undefined;
  }
}

export function applyStorageChanges(
  storage: Storage, changes: readonly StorageChange[], onRollback: (errors: unknown[], cause: unknown) => never,
  finish?: () => void,
): void {
  let applied = 0;
  try {
    for (const { key, value } of changes) {
      setStorageValue(storage, key, value);
      applied++;
    }
    finish?.();
  } catch (cause) {
    onRollback(rollbackStorageChanges(storage, changes.slice(0, applied)), cause);
  }
}

/** Return only the named, string-valued fields from a stored object. */
export function pickStringFields<Key extends string>(
  record: Readonly<Record<string, unknown>>, fields: readonly Key[],
): Partial<Record<Key, string>> {
  return Object.fromEntries(fields.flatMap((key) => {
    const value = optionalString(record[key]);
    return value === undefined ? [] : [[key, value]];
  })) as Partial<Record<Key, string>>;
}

export function onStorageChange(
  matches: ((key: string | null) => boolean) | readonly string[] | boolean,
  events: readonly string[], listener: () => void,
): () => void {
  const target = globalThis.window;
  if (!target) return () => {};
  const onStorage = ({ key }: StorageEvent) => {
    const include = typeof matches === 'function' ? matches(key)
      : typeof matches === 'boolean' ? matches : key === null || matches.includes(key);
    if (include) listener();
  };
  if (matches !== false) target.addEventListener('storage', onStorage);
  for (const event of events) target.addEventListener(event, listener);
  return () => {
    if (matches !== false) target.removeEventListener('storage', onStorage);
    for (const event of events) target.removeEventListener(event, listener);
  };
}

export function nonNegativeInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
