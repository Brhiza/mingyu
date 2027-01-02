import { asRecord } from '../../lib/record-coerce';
import { hasInvalidCaseTimeZone, type PersonalCase } from './case-codec';
import { validatePersonalBirthDate, validatePersonalCaseCivilClock, type ValidationResult } from './case-birth-validation';

export const BACKUP_FORMAT_TAG = 'mingyu-local-backup';
export const BACKUP_SCHEMA_VERSION = 1;
export const MAX_BACKUP_FILE_BYTES = 128 * 1024 * 1024;

export interface FloorPlanBackupImage {
  profileId?: string;
  imageId: string;
  mime: string;
  base64: string;
}

export interface LocalDataBackupPayload {
  format: typeof BACKUP_FORMAT_TAG;
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  historyWithoutOriginal?: number;
  floorPlanImages?: FloorPlanBackupImage[];
  floorPlanImagesMissing?: number;
  items: Record<string, string>;
}

/**
 * 将本地备份信封逐版迁移至当前 `BACKUP_SCHEMA_VERSION`。
 * 早期未写 `schemaVersion` 或 `0` 版本的条目编码与 `v1` 一致。
 */
export function migrateBackupPayload(backup: Record<string, unknown> | undefined): {
  items: Record<string, unknown>;
  floorPlanImages?: unknown;
} {
  const items = asRecord(backup?.items);
  if (backup?.format !== BACKUP_FORMAT_TAG || !items) {
    throw new Error('这不是有效的命语本地备份文件，无法导入。');
  }
  const { schemaVersion, floorPlanImages } = backup;
  if (schemaVersion !== undefined && schemaVersion !== 0 && schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new Error('不支持此命语备份版本，无法导入。');
  }
  return { items, ...(floorPlanImages !== undefined ? { floorPlanImages } : {}) };
}

export function parseAndValidateBackupPayload(rawText: string): { items: Record<string, unknown>; floorPlanImages?: unknown } {
  if (rawText.length > MAX_BACKUP_FILE_BYTES) {
    throw new Error('备份文件超出 128 MB 上限，无法导入。');
  }
  let backup: Record<string, unknown> | undefined;
  try {
    backup = asRecord(JSON.parse(rawText));
  } catch {
    throw new Error('备份文件格式无效，请选择正确的命语 JSON 备份文件。');
  }
  return migrateBackupPayload(backup);
}

export function encodeBackupPayload(items: Record<string, string>): LocalDataBackupPayload {
  return { format: BACKUP_FORMAT_TAG, schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: new Date().toISOString(), items };
}

/** 统一校验命例的 IANA 时区、公/农历出生日期与本地民用钟点合法性（用于备份导入与旧版迁移）。 */
export function validateCanonicalPersonalCase(
  person: Partial<PersonalCase>,
  options: { label?: string; maxYear?: number; checkCivilClock?: boolean } = {},
): ValidationResult {
  if (hasInvalidCaseTimeZone(person)) {
    return { ok: false, message: '出生资料或反推出生区间含无效的 IANA 时区。' };
  }
  const date = validatePersonalBirthDate(person, options.label ?? '出生资料', options.maxYear ?? 2199);
  if (!date.ok) return date;
  if (options.checkCivilClock !== false) {
    const clock = validatePersonalCaseCivilClock(person);
    if (!clock.ok) return clock;
  }
  return { ok: true };
}
