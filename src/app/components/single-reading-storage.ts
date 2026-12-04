import { isReadingMessageList, type ReadingMessage } from '../../lib/reading-messages';

interface StoredSingleReading {
  key: string;
  updatedAt: string;
  model: string;
  context?: string;
  messages: Array<ReadingMessage & { model?: string }>;
}

export const SINGLE_READINGS_STORAGE_KEY = 'mingyu.v2.ai.singleReadings';
export const MAX_STORED_SINGLE_READINGS = 25;

export function decodeSingleReadings(value: readonly unknown[]): StoredSingleReading[] {
  return value.filter((item): item is StoredSingleReading => {
    const entry = item as Partial<StoredSingleReading> | null;
    return Boolean(entry && typeof entry.key === 'string' && typeof entry.updatedAt === 'string' &&
      typeof entry.model === 'string' && isReadingMessageList(entry.messages));
  });
}

function readStoredSingleReadingRows(): unknown[] {
  const parsed: unknown = JSON.parse(window.localStorage.getItem(SINGLE_READINGS_STORAGE_KEY) ?? '[]');
  if (!Array.isArray(parsed)) throw new Error('单盘解读存储格式有误。');
  return parsed;
}

export function loadStoredSingleReadings(): StoredSingleReading[] {
  try { return decodeSingleReadings(readStoredSingleReadingRows()); }
  catch { return []; }
}

function changeStoredSingleReadings(update: (rows: StoredSingleReading[]) => StoredSingleReading[]): boolean {
  try {
    const next = update(decodeSingleReadings(readStoredSingleReadingRows()));
    window.localStorage.setItem(SINGLE_READINGS_STORAGE_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export function saveStoredSingleReading(entry: StoredSingleReading): boolean {
  return changeStoredSingleReadings((rows) => {
    const existing = rows.filter((item) => item.key !== entry.key);
    return [entry, ...existing]
      .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
      .slice(0, MAX_STORED_SINGLE_READINGS);
  });
}

export function removeStoredSingleReading(key: string): boolean {
  if (!key) return true;
  return changeStoredSingleReadings((rows) =>
    rows.filter((item) => item.key !== key));
}

