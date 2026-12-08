import { isReadingMessageList, type ReadingMessage } from '../../lib/reading-messages';
import { withSettingsWriteLock } from '../../lib/settings-lock';

export interface StoredSingleReading {
  key: string;
  updatedAt: string;
  model: string;
  context?: string;
  messages: Array<ReadingMessage & { model?: string }>;
}

export const SINGLE_READINGS_STORAGE_KEY = 'mingyu.v2.ai.singleReadings';
export const MAX_STORED_SINGLE_READINGS = 60;

function isStoredSingleReading(item: unknown): item is StoredSingleReading {
  const entry = item as Partial<StoredSingleReading> | null;
  return Boolean(entry && typeof entry.key === 'string' && typeof entry.updatedAt === 'string' &&
    typeof entry.model === 'string' && isReadingMessageList(entry.messages));
}

export function decodeSingleReadings(value: readonly unknown[]): StoredSingleReading[] {
  return value.filter(isStoredSingleReading);
}

function parseStoredSingleReadingRows(raw: string | null): unknown[] {
  const parsed: unknown = JSON.parse(raw ?? '[]');
  if (!Array.isArray(parsed)) throw new Error('单盘解读存储格式有误。');
  return parsed;
}

function readStoredSingleReadingRows(): unknown[] {
  return parseStoredSingleReadingRows(window.localStorage.getItem(SINGLE_READINGS_STORAGE_KEY));
}

export function loadStoredSingleReadings(): StoredSingleReading[] {
  try { return decodeSingleReadings(readStoredSingleReadingRows()); }
  catch { return []; }
}

function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { name?: unknown; code?: unknown };
  return err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014;
}

function evictOldestReadingRow(rows: StoredSingleReading[]): StoredSingleReading[] {
  if (rows.length <= 1) return rows;
  let oldestIndex = 1;
  let oldestTs = Date.parse(rows[1]!.updatedAt) || 0;
  for (let i = 2; i < rows.length; i++) {
    const ts = Date.parse(rows[i]!.updatedAt) || 0;
    if (ts < oldestTs) {
      oldestTs = ts;
      oldestIndex = i;
    }
  }
  return rows.filter((_, index) => index !== oldestIndex);
}

function applySingleReadingChange(update: (rows: StoredSingleReading[]) => StoredSingleReading[]): boolean {
  for (let attempt = 0; attempt < 2; attempt++) {
    const rawBefore = window.localStorage.getItem(SINGLE_READINGS_STORAGE_KEY);
    const rawRows = parseStoredSingleReadingRows(rawBefore);
    const preservedUnknown = rawRows.filter((item) => !isStoredSingleReading(item));
    let candidateRows = update(decodeSingleReadings(rawRows));
    if (window.localStorage.getItem(SINGLE_READINGS_STORAGE_KEY) !== rawBefore) {
      if (attempt === 0) continue;
      return false;
    }
    while (true) {
      const next = [...preservedUnknown, ...candidateRows];
      try {
        window.localStorage.setItem(SINGLE_READINGS_STORAGE_KEY, JSON.stringify(next));
        return true;
      } catch (error) {
        if (isQuotaExceededError(error) && candidateRows.length > 1) {
          candidateRows = evictOldestReadingRow(candidateRows);
          continue;
        }
        return false;
      }
    }
  }
  return false;
}

function changeStoredSingleReadings(update: (rows: StoredSingleReading[]) => StoredSingleReading[]): boolean | Promise<boolean> {
  try {
    const result = withSettingsWriteLock(() => applySingleReadingChange(update));
    return typeof result === 'boolean' ? result : result.catch(() => false);
  } catch {
    return false;
  }
}

export function saveStoredSingleReading(entry: StoredSingleReading): boolean | Promise<boolean> {
  return changeStoredSingleReadings((rows) => {
    const existing = rows.filter((item) => item.key !== entry.key);
    return [entry, ...existing]
      .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
      .slice(0, MAX_STORED_SINGLE_READINGS);
  });
}

export function removeStoredSingleReading(key: string): boolean | Promise<boolean> {
  if (!key) return true;
  return changeStoredSingleReadings((rows) =>
    rows.filter((item) => item.key !== key));
}
