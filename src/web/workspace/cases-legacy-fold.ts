import { canonicalRecordJson } from '../browser-storage';
import { warnDev } from '../../lib/dev-log';
import { caseRowId, decodePersonalCase, type PersonalCase } from './case-codec';
import { isPolicyDeniedLocalStorageError, readLocalValueStrict } from './history-tx';
import { readStorage } from './cases-store-shared';

const LEGACY_PERSONAL_CASE_PREFIX = 'mingyu.v2.personalCase:';
const LEGACY_PERSONAL_CASE_RECENCY_PREFIX = 'mingyu.v2.personalCaseRecency:';

export type PersonalCaseReadOptions = {
  allowPolicyDeniedLocalStorageFallback?: boolean;
  retainInvalidLegacyRows?: boolean;
};

export function mergeRecencyTimestamp<T extends object>(person: T, timestamp: string | null): T {
  if (timestamp === null) return person;
  const time = Date.parse(timestamp);
  const previous = 'lastUsedAt' in person && typeof person.lastUsedAt === 'string' ? Date.parse(person.lastUsedAt) : NaN;
  if (!Number.isFinite(time) || previous >= time) return person;
  return { ...person, lastUsedAt: timestamp };
}

export function isSamePersonalCaseRevision(
  left: PersonalCase | null | undefined,
  right: PersonalCase | null | undefined,
): boolean {
  if (!left || !right || left.id !== right.id || left.updatedAt !== right.updatedAt) return false;
  if (left === right) return true;
  const content = ({ lastUsedAt: _lastUsedAt, ...person }: PersonalCase) => canonicalRecordJson(person);
  return content(left) === content(right);
}

function caseRowVersion(row: unknown): number {
  const value = (row as { updatedAt?: unknown } | undefined)?.updatedAt;
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : -Infinity;
}

const cleanLegacyPersonalCaseStorageCache = new WeakMap<Storage, { length: number; raw: string | null }>();

export function foldLegacyPersonalCaseKeys(
  rows: readonly unknown[],
  storage: Storage | undefined,
  strict?: PersonalCaseReadOptions,
  listRaw: string | null = null,
): { rows: unknown[]; legacyKeys: string[] } {
  if (!storage) return { rows: [...rows], legacyKeys: [] };
  const caseKeys: string[] = [];
  const recencyKeys: string[] = [];
  let length = 0;
  try {
    length = storage.length ?? 0;
    const cached = cleanLegacyPersonalCaseStorageCache.get(storage);
    if (cached && cached.length === length && cached.raw === listRaw) {
      return { rows: [...rows], legacyKeys: [] };
    }
    for (let index = 0; index < length; index++) {
      const key = storage.key(index);
      if (key?.startsWith(LEGACY_PERSONAL_CASE_PREFIX)) caseKeys.push(key);
      else if (key?.startsWith(LEGACY_PERSONAL_CASE_RECENCY_PREFIX)) recencyKeys.push(key);
    }
  } catch (cause) {
    if (strict && !(strict.allowPolicyDeniedLocalStorageFallback && isPolicyDeniedLocalStorageError(cause))) {
      throw new Error('读取本地备份记录失败，请检查浏览器存储状态后重试。', { cause });
    }
    warnDev('cases-store', '枚举旧版个人档案存储键失败，已跳过迁移', cause);
    return { rows: [...rows], legacyKeys: [] };
  }
  const legacyKeys: string[] = [];
  if (!caseKeys.length && !recencyKeys.length) {
    cleanLegacyPersonalCaseStorageCache.set(storage, { length, raw: listRaw });
    return { rows: [...rows], legacyKeys };
  }

  const read = (key: string) => strict ? readLocalValueStrict(key, storage, strict) : readStorage(key, storage);
  const byId = new Map<string, unknown>();
  const unkeyed: unknown[] = [];
  for (const row of rows) {
    const id = caseRowId(row);
    if (!id) {
      unkeyed.push(row);
      continue;
    }
    if (!byId.has(id) || caseRowVersion(row) > caseRowVersion(byId.get(id))) byId.set(id, row);
  }
  for (const key of caseKeys) {
    const raw = read(key);
    if (raw === null) continue;
    const id = key.slice(LEGACY_PERSONAL_CASE_PREFIX.length);
    try {
      const row: unknown = JSON.parse(raw);
      if (row === null) {
        byId.delete(id);
      } else if (id && caseRowId(row) === id && decodePersonalCase(row, true)) {
        const listed = byId.get(id);
        const version = caseRowVersion(row);
        const listedVersion = caseRowVersion(listed);
        if (!byId.has(id) || version > listedVersion ||
            (version === listedVersion && raw !== JSON.stringify(listed) &&
              !isSamePersonalCaseRevision(decodePersonalCase(row), decodePersonalCase(listed)))) {
          byId.set(id, row);
        }
      } else {
        throw new Error('档案格式无效或 ID 与存储键不匹配。');
      }
      legacyKeys.push(key);
    } catch (cause) {
      if (strict && !strict.retainInvalidLegacyRows) throw new Error(`本地备份数据损坏（${key}）。`, { cause });
      warnDev('cases-store', '旧版独立档案记录无法解析，已跳过该存储项', cause instanceof Error ? cause.name : undefined);
    }
  }
  for (const key of recencyKeys) {
    const id = key.slice(LEGACY_PERSONAL_CASE_RECENCY_PREFIX.length);
    const existing = byId.get(id);
    if (existing && typeof existing === 'object') {
      byId.set(id, mergeRecencyTimestamp(existing, read(key)));
      legacyKeys.push(key);
    }
  }
  return { rows: [...byId.values(), ...unkeyed], legacyKeys };
}

export function removeLegacyKeys(storage: Storage | undefined, keys: readonly string[]) {
  if (!storage || !keys.length) return;
  cleanLegacyPersonalCaseStorageCache.delete(storage);
  for (const key of keys) {
    try {
      storage.removeItem(key);
    } catch (error) {
      warnDev('cases-store', '清理旧版个人档案键失败', error);
    }
  }
}
