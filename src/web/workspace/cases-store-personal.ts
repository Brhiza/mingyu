import { readJsonRecord, requireJsonArray } from '../browser-storage';
import { toast } from '../../components/ui/toast';
import { warnDev } from '../../lib/dev-log';
import type { ValidatePersonalCaseOptions } from './case-birth-validation';
import {
  ACTIVE_CASE_ID_STORAGE_KEY, MAX_PERSONAL_CASES, PERSONAL_CASES_STORAGE_KEY, TEMPORARY_CASE_STORAGE_KEY,
  caseRowId, comparePersonalCaseRetention, createDefaultPersonalCase, decodePersonalCase, encodePersonalCase,
  parseJsonArray, rankPersonalCaseRows, type PersonalCase,
} from './case-codec';
import { pruneHistoryResultSnapshots } from './divination-codec';
import {
  getHistoryLocalStorage, readLocalValueStrict,
  removeLocalValue as removeStorage, writeLocalJson, writeLocalValue as writeStorage,
} from './history-tx';
import {
  CaseRevisionChangedError, PERSONAL_CASE_CAPACITY_ERROR, PERSONAL_CASE_DELETED_ERROR,
  PersonalCaseCapacityError, PersonalCaseWriteError, PersonalCaseConflictError,
  emitStoreChange, failCaseWrite, nextCaseVersion, readStorage, type CaseSortMode,
} from './cases-store-shared';
import {
  foldLegacyPersonalCaseKeys, isSamePersonalCaseRevision, mergeRecencyTimestamp,
  removeLegacyKeys, type PersonalCaseReadOptions,
} from './cases-legacy-fold';
import { preparePersonalCase, type CaseDrafts, type PersonalCaseSaveDraft } from './cases-conflict-merge';

export { clampNumericField } from './case-display';
export { isSamePersonalCaseRevision } from './cases-legacy-fold';
export type { PersonalCaseSaveDraft } from './cases-conflict-merge';

export function sortPersonalCases(records: readonly PersonalCase[], mode: CaseSortMode = 'recent'): PersonalCase[] {
  if (mode === 'recent') return [...records].sort(comparePersonalCaseRetention);
  return [...records].sort((left, right) => {
    const pinOrder = Number(Boolean(right.pinned)) - Number(Boolean(left.pinned));
    if (pinOrder) return pinOrder;
    if (mode === 'name') return left.name.localeCompare(right.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
    const date = ({ year, month, day }: PersonalCase) => Number(year) * 10000 + Number(month) * 100 + Number(day);
    return date(right) - date(left);
  });
}

const parsePersonalCaseRowsStrict = (raw: string | null) => requireJsonArray(raw, '本地档案数据损坏。');

export function readStoredPersonalCaseRows(storage = getHistoryLocalStorage(), strict?: PersonalCaseReadOptions): unknown[] {
  const raw = strict
    ? readLocalValueStrict(PERSONAL_CASES_STORAGE_KEY, storage, strict)
    : readStorage(PERSONAL_CASES_STORAGE_KEY, storage);
  const parsed = strict ? parsePersonalCaseRowsStrict(raw) : parseJsonArray(raw) ?? [];
  const { rows } = foldLegacyPersonalCaseKeys(parsed, storage, strict, raw);
  return rankPersonalCaseRows(rows).slice(0, MAX_PERSONAL_CASES).map(({ row }) => row);
}

function readPersonalCasesForWrite() {
  const storage = getHistoryLocalStorage();
  try {
    const raw = readLocalValueStrict(PERSONAL_CASES_STORAGE_KEY, storage);
    const rows = parsePersonalCaseRowsStrict(raw);
    const { rows: folded, legacyKeys } = foldLegacyPersonalCaseKeys(rows, storage, { retainInvalidLegacyRows: true }, raw);
    const ranked = rankPersonalCaseRows(folded);
    const cases = ranked.flatMap(({ person }) => person ?? []);
    return { storage, raw, cases, storedRows: folded, legacyKeys };
  } catch (error) {
    failCaseWrite('读取本地档案失败，请检查浏览器存储状态后重试。', error);
  }
}

export function loadPersonalCases(): PersonalCase[] {
  const storage = getHistoryLocalStorage();
  const raw = readStorage(PERSONAL_CASES_STORAGE_KEY, storage);
  const parsed = parseJsonArray(raw);
  const { rows: folded, legacyKeys } = foldLegacyPersonalCaseKeys(parsed ?? [], storage, undefined, raw);
  const ranked = rankPersonalCaseRows(folded).slice(0, MAX_PERSONAL_CASES);
  if (parsed && legacyKeys.length && storage) {
    try {
      writePersonalCaseRows(ranked.map(({ row }) => row), storage, raw, { legacyKeys });
    } catch (error) {
      if (!(error instanceof PersonalCaseWriteError)) throw error;
    }
  }
  return ranked.flatMap(({ person }) => person ?? []);
}

export function writePersonalCaseRows(
  rows: readonly unknown[],
  storage = getHistoryLocalStorage(),
  expectedRaw?: string | null,
  options?: {
    disallowImplicitEviction?: boolean;
    changedIds?: ReadonlySet<string>;
    deletedIds?: ReadonlySet<string>;
    legacyKeys?: readonly string[];
  },
): boolean {
  if (!storage) return false;
  try {
    const liveRaw = readLocalValueStrict(PERSONAL_CASES_STORAGE_KEY, storage);
    if (expectedRaw !== undefined && liveRaw !== expectedRaw) {
      throw new CaseRevisionChangedError('档案已更新，请重试。');
    }
    const ranked = rankPersonalCaseRows(rows);
    const overflow = ranked.slice(MAX_PERSONAL_CASES);
    if (overflow.length > 0) {
      const hasProtectedOverflow = options?.disallowImplicitEviction || overflow.some(({ row, person }) => {
        const id = person?.id ?? caseRowId(row);
        return Boolean(person?.pinned || (id && options?.changedIds?.has(id)));
      });
      if (hasProtectedOverflow) throw new PersonalCaseCapacityError(PERSONAL_CASE_CAPACITY_ERROR);
    }
    const committedRows = ranked.slice(0, MAX_PERSONAL_CASES).map(({ row, person }) =>
      person && decodePersonalCase(row, true) ? encodePersonalCase(person) : row);
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(committedRows));
    removeLegacyKeys(storage, options?.legacyKeys ?? []);
    const removedIds = new Set(options?.deletedIds);
    for (const { row } of overflow) {
      const id = caseRowId(row);
      if (id) removedIds.add(id);
    }
    if (removedIds.size && storage === getHistoryLocalStorage()) {
      pruneHistoryResultSnapshots((snapshot) => Boolean(snapshot.caseId && removedIds.has(snapshot.caseId)));
    }
    return true;
  } catch (cause) {
    if (cause instanceof PersonalCaseWriteError) throw cause;
    warnDev('cases-store', '写入本地档案失败', cause);
    return false;
  }
}

function persistPersonalCases(
  rows: readonly PersonalCase[],
  changed: readonly PersonalCase[],
  evicted: readonly PersonalCase[],
  storage = getHistoryLocalStorage(),
  expectedRaw?: string | null,
  explicitlyDeletedId?: string,
  legacyKeys?: readonly string[],
  storedRows: readonly unknown[] = [],
): void {
  const changedIds = new Set(changed.map(({ id }) => id));
  const deletedIds = new Set(evicted.map(({ id }) => id));
  if (explicitlyDeletedId) deletedIds.add(explicitlyDeletedId);
  try {
    const next = new Map<string, unknown>(rows.map((person) => [person.id, person]));
    const retained = storedRows.filter((row) => {
      const id = caseRowId(row);
      if (changedIds.has(id) || deletedIds.has(id) || decodePersonalCase(row, true)) return false;
      next.delete(id);
      return true;
    });
    if (writePersonalCaseRows([...next.values(), ...retained], storage, expectedRaw, { changedIds, deletedIds, legacyKeys })) return;
  } catch (cause) {
    if (cause instanceof CaseRevisionChangedError || cause instanceof PersonalCaseConflictError) throw cause;
    if (cause instanceof PersonalCaseWriteError) failCaseWrite(cause.message);
    throw cause;
  }
  failCaseWrite('档案保存失败，浏览器存储空间不足或不可用。');
}

export function getPersonalCaseById(id: string | null | undefined): PersonalCase | null {
  if (!id || id === 'temporary') return null;
  return loadPersonalCases().find((item) => item.id === id) ?? null;
}

export function readStoredPersonalCaseAvailability(
  caseId?: string,
  storage = getHistoryLocalStorage(),
): { hasStorage: boolean; available: boolean } {
  if (!storage) return { hasStorage: false, available: false };
  try {
    const listRaw = storage.getItem(PERSONAL_CASES_STORAGE_KEY);
    const parsed = listRaw === null ? [] : parseJsonArray(listRaw);
    if (parsed === null) return { hasStorage: true, available: false };
    const { rows, legacyKeys } = foldLegacyPersonalCaseKeys(parsed, storage, undefined, listRaw);
    if (listRaw === null && legacyKeys.length === 0) return { hasStorage: false, available: false };
    if (!caseId) return { hasStorage: true, available: false };
    const available = rows.some((row) => {
      const record = decodePersonalCase(row);
      return record?.id === caseId && Boolean(record.year && record.month && record.day);
    });
    return { hasStorage: true, available };
  } catch {
    return { hasStorage: true, available: false };
  }
}

function readActiveCase() {
  return getPersonalCaseById(readStorage(ACTIVE_CASE_ID_STORAGE_KEY));
}

export function getActiveCaseId(): string | null {
  return readActiveCase()?.id ?? null;
}

/**
 * 切换「临时档案」(null) 与已保存命例档案。
 */
export function setActiveCaseId(caseId: string | null): PersonalCase {
  const storage = getHistoryLocalStorage();
  if (!caseId || caseId === 'temporary') {
    try {
      storage?.removeItem(ACTIVE_CASE_ID_STORAGE_KEY);
    } catch (error) {
      failCaseWrite('无法保存当前选中的档案，请检查浏览器存储后重试。', error);
    }
    emitStoreChange();
    return loadTemporaryCase();
  }
  const target = getPersonalCaseById(caseId);
  if (!target) failCaseWrite('此档案已删除，请重新选择命主。');
  if (storage && readStorage(ACTIVE_CASE_ID_STORAGE_KEY, storage) !== caseId &&
      !writeStorage(ACTIVE_CASE_ID_STORAGE_KEY, caseId, storage)) {
    failCaseWrite('无法保存当前选中的档案，请检查浏览器存储后重试。');
  }
  let activeRecord = target;
  if (storage) {
    const now = new Date().toISOString();
    const raw = readStorage(PERSONAL_CASES_STORAGE_KEY, storage);
    const live = parseJsonArray(raw);
    if (live) {
      const nextRows = live.map((row) => {
        if (caseRowId(row) !== caseId || !row || typeof row !== 'object') return row;
        return mergeRecencyTimestamp(row, now);
      });
      try {
        if (writePersonalCaseRows(nextRows, storage, raw)) {
          activeRecord = mergeRecencyTimestamp(target, now);
        }
      } catch (error) {
        if (!(error instanceof PersonalCaseWriteError)) throw error;
      }
    }
  }
  emitStoreChange();
  return activeRecord;
}

export function loadStoredTemporaryCase(): PersonalCase | null {
  const raw = readStorage(TEMPORARY_CASE_STORAGE_KEY);
  if (raw) {
    try {
      const person = decodePersonalCase(readJsonRecord(raw));
      if (person) return { ...person, id: 'temporary', isTemporary: true };
      warnDev('cases-store', '临时档案格式无效，已使用默认档案');
    } catch (error) {
      warnDev('cases-store', '临时档案无法解析，已使用默认档案', error instanceof Error ? error.name : undefined);
    }
  }
  return null;
}

export function loadTemporaryCase(): PersonalCase {
  return loadStoredTemporaryCase() ?? createDefaultPersonalCase({ id: 'temporary', isTemporary: true });
}
export function trySaveTemporaryCase(draft: Partial<PersonalCase>): { person: PersonalCase; persisted: boolean } {
  const existing = loadStoredTemporaryCase();
  const normalized = createDefaultPersonalCase({
    ...existing, ...draft, id: 'temporary', isTemporary: true, updatedAt: nextCaseVersion(existing?.updatedAt),
  });
  const persisted = writeLocalJson(TEMPORARY_CASE_STORAGE_KEY, encodePersonalCase(normalized));
  if (!persisted) warnDev('cases-store', '临时档案未能写入浏览器存储');
  return { person: normalized, persisted };
}
export const saveTemporaryCase = (draft: Partial<PersonalCase>): PersonalCase => trySaveTemporaryCase(draft).person;
export const getActiveOrTemporaryCase = (): PersonalCase => readActiveCase() ?? loadTemporaryCase();

export function savePersonalCase(
  input: Partial<PersonalCase>, existingId?: string | null, baseCase?: PersonalCase | null, validation?: ValidatePersonalCaseOptions,
): PersonalCase {
  return savePersonalCaseDrafts([{ input, baseCase, validation }], existingId);
}

type CaseSaveTarget = { drafts: CaseDrafts; existingId?: string | null };

/** Call under the case write lock when committing one or more drafts for the same case. */
export function savePersonalCaseDrafts(drafts: CaseDrafts, existingId?: string | null): PersonalCase {
  return savePersonalCaseTargets([{ drafts, existingId }])[0]!;
}

function retryCaseWrite<T>(write: () => T): T {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return write();
    } catch (error) {
      if (!(error instanceof CaseRevisionChangedError)) throw error;
    }
  }
  failCaseWrite('档案正在被其他标签页更新，请重试。');
}

/** Commit distinct targets together under the case write lock. */
export function savePersonalCaseTargets(
  targets: readonly [CaseSaveTarget, ...CaseSaveTarget[]],
): PersonalCase[] {
  const changes = targets.map(({ drafts, existingId }) => ({
    drafts, id: existingId && existingId !== 'temporary' ? existingId : undefined,
  }));
  return retryCaseWrite(() => {
    const { storage, raw, cases, storedRows, legacyKeys } = readPersonalCasesForWrite();
    const retained = cases.slice(0, MAX_PERSONAL_CASES);
    const byId = new Map(retained.map((person) => [person.id, person]));
    if (changes.some(({ id }) => id && !byId.has(id))) throw new PersonalCaseConflictError(PERSONAL_CASE_DELETED_ERROR);
    const saved: PersonalCase[] = [];
    for (const { drafts, id } of changes) {
      const existing = id ? byId.get(id) : undefined;
      saved.push(preparePersonalCase(drafts, [...retained, ...saved], existing));
    }
    const savedIds = new Set(saved.map(({ id }) => id));
    const next = sortPersonalCases([...saved, ...cases.filter(({ id }) => !savedIds.has(id))]);
    const evicted = next.slice(MAX_PERSONAL_CASES);
    if (evicted.some(({ id }) => savedIds.has(id))) failCaseWrite(PERSONAL_CASE_CAPACITY_ERROR);
    persistPersonalCases(next.slice(0, MAX_PERSONAL_CASES), saved, evicted, storage, raw, undefined, legacyKeys, storedRows);
    if (evicted.length) toast.info(`档案最多保留 ${MAX_PERSONAL_CASES} 条，已移除最久未使用的档案。`);
    emitStoreChange();
    return saved;
  });
}

/** 兼容保存后立即切到该档案的调用方。 */
export function upsertPersonalCase(input: Partial<PersonalCase>, existingId?: string | null): PersonalCase {
  const saved = savePersonalCase(input, existingId);
  if (!writeStorage(ACTIVE_CASE_ID_STORAGE_KEY, saved.id)) {
    failCaseWrite('档案已保存，但无法保存当前选中的档案。');
  }
  emitStoreChange();
  return saved;
}

export function togglePersonalCasePin(id: string): PersonalCase[] {
  return retryCaseWrite(() => {
    const { storage, raw, cases, storedRows, legacyKeys } = readPersonalCasesForWrite();
    const currentList = cases.slice(0, MAX_PERSONAL_CASES);
    const current = currentList.find((item) => item.id === id);
    if (!current) failCaseWrite(PERSONAL_CASE_DELETED_ERROR);
    const pinned = {
      ...current,
      pinned: !current.pinned,
      lastUsedAt: current.lastUsedAt ?? current.updatedAt,
      updatedAt: nextCaseVersion(current.updatedAt),
    };
    const next = currentList.map((item) => item.id === id ? pinned : item);
    persistPersonalCases(next, [pinned], [], storage, raw, undefined, legacyKeys, storedRows);
    emitStoreChange();
    return loadPersonalCases();
  });
}

export function deletePersonalCase(id: string): PersonalCase[] {
  retryCaseWrite(() => {
    const { storage, raw, cases, storedRows, legacyKeys } = readPersonalCasesForWrite();
    const explicitlyDeleted = cases.slice(0, MAX_PERSONAL_CASES).some((item) => item.id === id);
    const remaining = explicitlyDeleted ? cases.filter((item) => item.id !== id) : cases;
    persistPersonalCases(
      remaining.slice(0, MAX_PERSONAL_CASES),
      [],
      remaining.slice(MAX_PERSONAL_CASES),
      storage,
      raw,
      explicitlyDeleted ? id : undefined,
      legacyKeys,
      storedRows,
    );
  });
  if (readStorage(ACTIVE_CASE_ID_STORAGE_KEY) === id) removeStorage(ACTIVE_CASE_ID_STORAGE_KEY);
  pruneHistoryResultSnapshots((snapshot) => snapshot.caseId === id);
  emitStoreChange();
  return loadPersonalCases();
}
