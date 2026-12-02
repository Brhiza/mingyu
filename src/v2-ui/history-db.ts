export const HISTORY_DB_NAME = 'mingyu-local-db';
export const HISTORY_DB_VERSION = 1;
export const HISTORY_META_STORE = 'divination_records';
export const HISTORY_RESULT_STORE = 'divination_results';

export interface HistoryDbRecordShape {
  id: string;
  updatedAt: string;
}
