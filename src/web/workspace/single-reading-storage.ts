import { isReadingMessageList, type ReadingMessage } from '../../lib/reading-messages';
import { withSettingsWriteLock } from '../../lib/settings-lock';

interface StoredSingleReading {
  key: string;
  updatedAt: string;
  model: string;
  context?: string;
  messages: Array<ReadingMessage & { model?: string }>;
}

export const SINGLE_READINGS_STORAGE_KEY = 'mingyu.v2.ai.singleReadings';
export const MAX_STORED_SINGLE_READINGS = 25;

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

function applySingleReadingChange(update: (rows: StoredSingleReading[]) => StoredSingleReading[]): boolean {
  for (let attempt = 0; attempt < 2; attempt++) {
    const rawBefore = window.localStorage.getItem(SINGLE_READINGS_STORAGE_KEY);
    const rawRows = parseStoredSingleReadingRows(rawBefore);
    const preservedUnknown = rawRows.filter((item) => !isStoredSingleReading(item));
    const next = [...preservedUnknown, ...update(decodeSingleReadings(rawRows))];
    if (window.localStorage.getItem(SINGLE_READINGS_STORAGE_KEY) !== rawBefore) {
      if (attempt === 0) continue;
      return false;
    }
    window.localStorage.setItem(SINGLE_READINGS_STORAGE_KEY, JSON.stringify(next));
    return true;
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
