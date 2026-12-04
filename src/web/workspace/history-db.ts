export const HISTORY_DB_NAME = 'mingyu-local-db';
export const HISTORY_DB_VERSION = 1;
export const HISTORY_META_STORE = 'divination_records';
export const HISTORY_RESULT_STORE = 'divination_results';

export interface HistoryDbRecordShape {
  id: string;
  updatedAt: string;
}

export interface HistoryTombstoneRow extends HistoryDbRecordShape {
  deletedAt: string;
  tombstoned: true;
}

export function isHistoryTombstoneRow(row: unknown): row is HistoryTombstoneRow {
  return Boolean(row && typeof row === 'object' && 'tombstoned' in row && row.tombstoned === true);
}

export function splitHistoryRows<T extends HistoryDbRecordShape>(rows: readonly (T | HistoryTombstoneRow)[]) {
  const records: T[] = [];
  const tombstones = new Map<string, HistoryTombstoneRow>();
  for (const row of rows) {
    if (isHistoryTombstoneRow(row)) tombstones.set(row.id, row);
    else records.push(row);
  }
  return { records, tombstones };
}
