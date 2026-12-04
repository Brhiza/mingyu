import { canonicalRecordJson, decodeRecordRows, rollbackStorageChanges, readJsonRecord, requireJsonArray, retryableModule, onStorageChange } from '../browser-storage';
import {
  INVALID_CASE_TIME_ZONE_MESSAGE, resolveCaseBirthClock, validatePersonalCase, validatePersonalCaseCivilClock, type ValidatePersonalCaseOptions,
} from './case-birth-validation';
import { sameJsonValue } from '../../core/json-value';
import { warnDev } from '../../lib/dev-log';
import { createClientId } from '../../lib/client-id';
import { normalizeCoordinate, normalizeTimeZone } from '../../core/date-coord-normalize';
import { toast } from '../../components/ui/toast';
import type { SynastryRelationship } from '../../systems/focus-presets';
import {
  ACTIVE_CASE_ID_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY,
  MAX_COMPATIBILITY_RECORDS, MAX_PERSONAL_CASES,
  PERSONAL_CASES_STORAGE_KEY, TEMPORARY_CASE_STORAGE_KEY,
  buildBirthText, caseRowId, comparePersonalCaseRetention, createDefaultPersonalCase, decodeCompatibilityRecord, decodeDivinationHistory, decodeHistoryMetadata,
  decodePersonalCase, hasInvalidCaseTimeZone, pruneHistoryResultSnapshots, encodeDivinationRecord, hasRenderableDivinationResult, historyReplacementIds,
  parseJsonArray, rankPersonalCaseRows, sortDivinationRecords,
  type CompatibilityRecord, type DivinationRecord, type NormalizedDivinationEntry, type PersonalCase,
} from './history-codec';
import {
  getHistoryLocalStorage, isIndexedDbAvailable, isPolicyDeniedLocalStorageError, readHistoryDbSnapshot, readLocalHistoryDeletions, LOCAL_HISTORY_DELETIONS_KEY,
  readLocalValueStrict, removeLocalValue as removeStorage, writeLocalJson, writeLocalValue as writeStorage,
  type HistoryImportSummary,
} from './history-tx';
import type { DivinationSaveEntry } from './history-backup-ops';

export {
  BIRTH_TIME_OPTIONS, MAX_DIVINATION_RECORDS, buildBirthText, caseRowId, createDefaultPersonalCase, decodeCompatibilityRecord,
  decodeHistoryInput, enrichPlaceCoordinates, ensureCaseLocationResolverLoaded, extractSummaryTitleFromResult,
  formatBirthTimeText, formatCaseLifeEventsForPrompt, formatCaseSummary, getBirthTimeDropdownOptions,
  getTimeIndexFromClock, getTrueSolarTimeHintLabel, hasRenderableDivinationResult, normalizeCaseLifeEvents,
  normalizeTimeIndex, type BaziReversePillars, type BaziReverseSource, type BirthTimeDropdownOption,
  type CaseLifeEvent, type CompatibilityRecord, type DivinationRecord, type PersonalCase, type ShichenOption,
  type TimeIndexValue,
} from './history-codec';

export const CASES_STORE_EVENT = 'mingyu:v2:cases-store';
export const HISTORY_RECORDS_EVENT = 'mingyu:history-records';

const HISTORY_SYNC_KEY = 'mingyu:history-sync';
let lastHistorySyncAt = 0;

const historySyncChannel = (() => {
  if (typeof window === 'undefined' || !isIndexedDbAvailable() || typeof BroadcastChannel === 'undefined') return null;
  try {
    return new BroadcastChannel(HISTORY_SYNC_KEY);
  } catch (error) {
    warnDev('cases-store', '无法建立历史记录广播通道，将使用存储事件同步', error);
    return null;
  }
})();

function readStorage(key: string, storage?: Storage): string | null {
  try {
    return readLocalValueStrict(key, storage);
  } catch (error) {
    warnDev('cases-store', `读取本地记录失败（${key}）`, error);
    return null;
  }
}

function notifyHistoryDbChanged(): void {
  const previous = Number(readStorage(HISTORY_SYNC_KEY)?.split(':', 1)[0]);
  lastHistorySyncAt = Math.max(Date.now(), lastHistorySyncAt + 1, Number.isSafeInteger(previous) ? previous + 1 : 0);
  const nonce = `${lastHistorySyncAt}:${createClientId('history')}`;
  if (!writeStorage(HISTORY_SYNC_KEY, nonce) && typeof window !== 'undefined') {
    warnDev('cases-store', '写入历史记录同步标记失败');
  }
  try {
    historySyncChannel?.postMessage(nonce);
  } catch (error) {
    warnDev('cases-store', '广播历史记录变更失败', error);
  }
}

const HISTORY_RESULT_MEM_CACHE_LIMIT = 40;
const DEFAULT_CASE_NAME = '案例';
export const PERSONAL_CASE_PREFIX = 'mingyu.v2.personalCase:';
const PERSONAL_CASE_RECENCY_PREFIX = 'mingyu.v2.personalCaseRecency:';
const PERSONAL_CASE_CAPACITY_ERROR = '档案已达上限，请取消置顶或删除一条档案后重试。';
export const PERSONAL_CASE_DELETED_ERROR = '此档案已删除，无法保存原记录。可将当前资料另存为新档案。';

export class PersonalCaseWriteError extends Error {}
export class PersonalCaseCapacityError extends PersonalCaseWriteError {}
export class PersonalCaseConflictError extends PersonalCaseWriteError {}

/** The browser entry points hold this lock across each read/modify/write. */
export function withCaseRecordsWriteLock<T>(write: () => T): T | Promise<T> {
  const locks = globalThis.window?.navigator?.locks;
  return typeof locks?.request === 'function' ? locks.request(PERSONAL_CASES_STORAGE_KEY, write) : write();
}

class CaseRevisionChangedError extends PersonalCaseWriteError {}

export type CaseSortMode = 'recent' | 'name' | 'birth';

function dispatchStoreEvent(event: string): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(event));
  }
}

const emitHistoryChange = () => dispatchStoreEvent(HISTORY_RECORDS_EVENT);
const emitStoreChange = () => dispatchStoreEvent(CASES_STORE_EVENT);
const generateId = createClientId;

export function sortPersonalCases(
  records: readonly PersonalCase[],
  mode: CaseSortMode = 'recent',
): PersonalCase[] {
  if (mode === 'recent') return [...records].sort(comparePersonalCaseRetention);
  return [...records].sort((left, right) => {
    const pinOrder = Number(Boolean(right.pinned)) - Number(Boolean(left.pinned));
    if (pinOrder) return pinOrder;
    if (mode === 'name') {
      return left.name.localeCompare(right.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
    }
    const date = ({ year, month, day }: PersonalCase) => Number(year) * 10000 + Number(month) * 100 + Number(day);
    return date(right) - date(left);
  });
}

// A separate key for each case keeps selections in different tabs from overwriting each other.
export function personalCaseRecencyKey(id: string): string {
  return PERSONAL_CASE_RECENCY_PREFIX + id;
}

export function mergePersonalCaseRecency<T extends object>(person: T, timestamp: string | null): T {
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

type PersonalCaseReadOptions = { allowPolicyDeniedLocalStorageFallback?: boolean };

function mergeAllStoredPersonalCaseRows(
  rows: readonly unknown[],
  storage: Storage | undefined,
  strict?: PersonalCaseReadOptions,
): unknown[] {
  const read = (key: string) => strict ? readLocalValueStrict(key, storage, strict) : readStorage(key, storage);
  const byId = new Map<string, unknown>();
  const unkeyed: unknown[] = [];
  const add = (id: string, row: unknown) => {
    if (!byId.has(id) || caseRowVersion(row) > caseRowVersion(byId.get(id))) byId.set(id, row);
  };
  for (const row of rows) {
    const id = caseRowId(row);
    if (id) add(id, row);
    else unkeyed.push(row);
  }
  const keys = new Set([...byId.keys()].map((id) => PERSONAL_CASE_PREFIX + id));
  try {
    const length = storage?.length ?? 0;
    for (let index = 0; index < length; index++) {
      const key = storage?.key(index);
      if (key?.startsWith(PERSONAL_CASE_PREFIX)) keys.add(key);
    }
  } catch (cause) {
    if (strict && !(strict.allowPolicyDeniedLocalStorageFallback && isPolicyDeniedLocalStorageError(cause))) {
      throw new Error('读取本地备份记录失败，请检查浏览器存储状态后重试。', { cause });
    }
    warnDev('cases-store', '枚举本地档案存储键失败，仅使用已知档案', cause);
  }
  for (const key of keys) {
    const raw = read(key);
    if (raw === null) continue;
    const id = key.slice(PERSONAL_CASE_PREFIX.length);
    try {
      const row: unknown = JSON.parse(raw);
      // Keep a deletion marker so a stale array written by another tab cannot restore this case.
      if (row === null) byId.delete(id);
      else if (caseRowId(row) === id && id) {
        const listed = byId.get(id);
        const version = caseRowVersion(row);
        const listedVersion = caseRowVersion(listed);
        // Resolve conflicting content in favor of the per-case record at the same timestamp.
        if (!byId.has(id) || version > listedVersion ||
            (version === listedVersion && raw !== JSON.stringify(listed) &&
              !isSamePersonalCaseRevision(decodePersonalCase(row), decodePersonalCase(listed)))) {
          byId.set(id, row);
        }
      } else throw new Error('档案 ID 与存储键不匹配。');
    } catch (cause) {
      if (strict) throw new Error(`本地备份数据损坏（${key}）。`, { cause });
      warnDev('cases-store', '独立档案记录无法解析，已跳过该存储项', cause instanceof Error ? cause.name : undefined);
    }
  }
  const cases = Array.from(byId, ([id, row]) => mergePersonalCaseRecency(row as object, read(personalCaseRecencyKey(id))));
  return [...cases, ...unkeyed];
}

export function rankStoredPersonalCaseRows(
  rows: readonly unknown[],
  storage = getHistoryLocalStorage(),
  strict?: PersonalCaseReadOptions,
) {
  return rankPersonalCaseRows(mergeAllStoredPersonalCaseRows(rows, storage, strict));
}

export function mergeStoredPersonalCaseRows(
  rows: readonly unknown[],
  storage = getHistoryLocalStorage(),
  strict?: PersonalCaseReadOptions,
): unknown[] {
  return rankStoredPersonalCaseRows(rows, storage, strict).slice(0, MAX_PERSONAL_CASES).map(({ row }) => row);
}

const parsePersonalCaseRowsStrict = (raw: string | null) => requireJsonArray(raw, '本地档案数据损坏。');

function readPersonalCasesForWrite(...targetIds: string[]) {
  const storage = getHistoryLocalStorage();
  try {
    const raw = readLocalValueStrict(PERSONAL_CASES_STORAGE_KEY, storage);
    const rows = parsePersonalCaseRowsStrict(raw);
    const expectedBeforeByKey = new Map([[PERSONAL_CASES_STORAGE_KEY, raw]]);
    for (const targetId of targetIds) {
      const key = PERSONAL_CASE_PREFIX + targetId;
      expectedBeforeByKey.set(key, readLocalValueStrict(key, storage));
    }
    const cases = rankStoredPersonalCaseRows(rows, storage, {}).flatMap(({ person }) => person ?? []);
    return { cases, expectedBeforeByKey };
  } catch (error) {
    failCaseWrite('读取本地档案失败，请检查浏览器存储状态后重试。', error);
  }
}

export function loadPersonalCases(): PersonalCase[] {
  const storage = getHistoryLocalStorage();
  const rows = parseJsonArray(readStorage(PERSONAL_CASES_STORAGE_KEY, storage)) ?? [];
  return rankStoredPersonalCaseRows(rows, storage).flatMap(({ person }) => person ?? []).slice(0, MAX_PERSONAL_CASES);
}

export function writePersonalCaseChanges(
  rows: readonly unknown[],
  changed: readonly PersonalCase[],
  deleted: readonly string[],
  storage = getHistoryLocalStorage(),
  expectedEvictions?: readonly PersonalCase[],
  explicitlyDeletedId?: string,
  expectedBeforeByKey?: ReadonlyMap<string, string | null>,
  disallowImplicitEviction = false,
): boolean {
  if (!storage) return false;
  const writes: Array<{ key: string; previous: string | null; value: string; eviction: boolean }> = [];
  const removed = new Set<string>();
  let applied = 0;
  try {
    const readList = () => readLocalValueStrict(PERSONAL_CASES_STORAGE_KEY, storage);
    const readLive = (raw = readList()) => rankStoredPersonalCaseRows(parsePersonalCaseRowsStrict(raw), storage, {});
    const capacityError = () => new PersonalCaseCapacityError(PERSONAL_CASE_CAPACITY_ERROR);
    const plannedEvictions = new Set(deleted.filter((id) => id !== explicitlyDeletedId));
    const expected = new Map(expectedEvictions?.map((person) => [person.id, person]));
    const validateEviction = (id: string, row: unknown) => {
      const person = decodePersonalCase(row);
      if (person?.pinned || (expected.has(id) && !isSamePersonalCaseRevision(person, expected.get(id)))) {
        throw capacityError();
      }
      if (person) expected.set(id, person);
    };
    const stage = (key: string, value: unknown, eviction = false, before = storage.getItem(key)) => {
      const write = { key, previous: before, value: JSON.stringify(value), eviction };
      writes.push(write);
      return write;
    };
    const apply = () => {
      for (; applied < writes.length; applied++) {
        const { key, previous: before, value: after, eviction } = writes[applied]!;
        const live = storage.getItem(key);
        if (key === PERSONAL_CASES_STORAGE_KEY) {
          if (live !== before) throw new CaseRevisionChangedError();
        } else if (eviction) {
          if (live !== before) throw capacityError();
        } else {
          const checkRevision = expectedBeforeByKey?.has(key);
          if (live === 'null' && (live !== before || checkRevision)) {
            throw new PersonalCaseConflictError(PERSONAL_CASE_DELETED_ERROR);
          }
          if (live !== before) {
            if (checkRevision || disallowImplicitEviction) throw new CaseRevisionChangedError('档案已更新，请重试。');
            writes[applied]!.previous = live;
          }
        }
        storage.setItem(key, after);
      }
    };
    // Keep legacy array-only eviction candidates readable until the deletion is validated.
    const beforeList = storage.getItem(PERSONAL_CASES_STORAGE_KEY);
    if (expectedBeforeByKey?.has(PERSONAL_CASES_STORAGE_KEY) &&
        beforeList !== expectedBeforeByKey.get(PERSONAL_CASES_STORAGE_KEY)) {
      throw new CaseRevisionChangedError('档案已更新，请重试。');
    }
    const previous = new Map(deleted.length ? readLive(beforeList).flatMap(({ row }) => {
      const id = caseRowId(row);
      return deleted.includes(id) ? [[id, row] as const] : [];
    }) : []);
    for (const id of plannedEvictions) validateEviction(id, previous.get(id));
    const stagedRows = [...rows, ...previous.values()];
    const stagedList = stage(PERSONAL_CASES_STORAGE_KEY, stagedRows, plannedEvictions.size > 0, beforeList);
    for (const person of changed) {
      const key = PERSONAL_CASE_PREFIX + person.id;
      const before = expectedBeforeByKey?.has(key) ? expectedBeforeByKey.get(key)! : storage.getItem(key);
      stage(key, person, false, before);
    }
    apply();

    // Both tabs can take the last slot before either observes the other's write.
    const liveList = readList();
    const rankRemaining = (raw?: string | null) => readLive(raw)
      .filter(({ row }) => caseRowId(row) !== explicitlyDeletedId);
    const ranked = rankRemaining(liveList);
    const overflow = ranked.slice(MAX_PERSONAL_CASES);
    if (disallowImplicitEviction && overflow.length > 0) throw capacityError();
    const evictedIds = new Set(overflow.map(({ row }) => caseRowId(row)).filter(Boolean));
    if (changed.some(({ id }) => evictedIds.has(id))) throw capacityError();
    for (const id of plannedEvictions) {
      const candidate = ranked.find(({ row }) => caseRowId(row) === id);
      validateEviction(id, candidate?.row);
      if (candidate && !evictedIds.has(id)) throw capacityError();
    }
    const stagedIds = new Set(stagedRows.map(caseRowId));
    if (deleted.length || overflow.length || liveList !== stagedList.value ||
        ranked.some(({ row }) => !stagedIds.has(caseRowId(row)))) {
      if (explicitlyDeletedId) {
        stage(PERSONAL_CASE_PREFIX + explicitlyDeletedId, null);
        removed.add(explicitlyDeletedId);
      }
      for (const { row } of overflow) {
        const id = caseRowId(row);
        if (!id) continue;
        validateEviction(id, row);
        stage(PERSONAL_CASE_PREFIX + id, null, true);
        removed.add(id);
      }
      const { previous: beforeList } = stage(
        PERSONAL_CASES_STORAGE_KEY, ranked.slice(0, MAX_PERSONAL_CASES).map(({ row }) => row), evictedIds.size > 0,
      );
      if (evictedIds.size) {
        const latestEvictions = new Map(rankRemaining().slice(MAX_PERSONAL_CASES).flatMap(({ row }) => {
          const id = caseRowId(row);
          return id ? [[id, row] as const] : [];
        }));
        if (storage.getItem(PERSONAL_CASES_STORAGE_KEY) !== beforeList ||
            latestEvictions.size !== evictedIds.size) throw capacityError();
        for (const id of evictedIds) {
          if (!latestEvictions.has(id)) throw capacityError();
          validateEviction(id, latestEvictions.get(id));
        }
      }
      apply();
    }
    const committed = readLive();
    const committedIds = new Set(committed.map(({ row }) => caseRowId(row)));
    if (committed.length > MAX_PERSONAL_CASES ||
        [...evictedIds].some((id) => committedIds.has(id)) ||
        (evictedIds.size && changed.some(({ id }) => !committedIds.has(id)))) throw capacityError();
    for (const id of removed) {
      try {
        storage.removeItem(personalCaseRecencyKey(id));
      } catch (error) {
        warnDev('cases-store', '档案已删除，但清理最近使用时间失败', error);
      }
    }
    if (removed.size && storage === getHistoryLocalStorage()) {
      pruneHistoryResultSnapshots((snapshot) => Boolean(snapshot.caseId && removed.has(snapshot.caseId)));
    }
    return true;
  } catch (cause) {
    for (const error of rollbackStorageChanges(storage, writes.slice(0, applied))) {
      warnDev('cases-store', '档案写入失败后未能恢复原有存储项', error);
    }
    if (cause instanceof PersonalCaseWriteError) throw cause;
    warnDev('cases-store', '写入本地档案失败', cause);
    return false;
  }
}

function persistPersonalCases(
  cases: readonly PersonalCase[],
  changed: readonly PersonalCase[],
  evicted: readonly PersonalCase[],
  explicitlyDeletedId?: string,
  expectedBeforeByKey?: ReadonlyMap<string, string | null>,
): void {
  const deleted = evicted.map(({ id }) => id);
  if (explicitlyDeletedId) deleted.push(explicitlyDeletedId);
  try {
    if (writePersonalCaseChanges(cases, changed, deleted, undefined, evicted, explicitlyDeletedId, expectedBeforeByKey)) return;
  } catch (cause) {
    if (cause instanceof CaseRevisionChangedError || cause instanceof PersonalCaseConflictError) throw cause;
    if (cause instanceof PersonalCaseWriteError) failCaseWrite(cause.message);
    throw cause;
  }
  failCaseWrite('档案保存失败，浏览器存储空间不足或不可用。');
}

function failCaseWrite(message: string, cause?: unknown): never {
  if (cause !== undefined) warnDev('cases-store', message, cause);
  toast.error(message);
  throw new Error(message, { cause });
}

function nextCaseVersion(previous?: string): string {
  return new Date(Math.max(Date.now(), (Date.parse(previous ?? '') || 0) + 1)).toISOString();
}

export function getPersonalCaseById(id: string | null | undefined): PersonalCase | null {
  if (!id || id === 'temporary') return null;
  return loadPersonalCases().find((item) => item.id === id) ?? null;
}

function readActiveCase() {
  return getPersonalCaseById(readStorage(ACTIVE_CASE_ID_STORAGE_KEY));
}

export function getActiveCaseId(): string | null {
  return readActiveCase()?.id ?? null;
}

let caseEditorActivation: { saved?: PersonalCase } | undefined;

// The editor requests activation immediately after saving, before notifying the workspace.
// Defer that one request so the workspace can activate the case with the resulting chart.
export function deferCaseEditorActivation(): () => void {
  const deferred: { saved?: PersonalCase } = {};
  caseEditorActivation = deferred;
  return () => {
    if (caseEditorActivation === deferred) caseEditorActivation = undefined;
  };
}

/**
 * 切换「临时档案」(null) 与已保存命例档案。
 */
export function setActiveCaseId(caseId: string | null): PersonalCase {
  const deferred = caseEditorActivation;
  if (deferred?.saved && deferred.saved.id === caseId) {
    const saved = deferred.saved;
    deferred.saved = undefined;
    return saved;
  }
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
  const key = personalCaseRecencyKey(caseId);
  const current = mergePersonalCaseRecency(target, readStorage(key, storage));
  const now = new Date().toISOString();
  const updated = mergePersonalCaseRecency(current, now);
  const recencySaved = updated !== current && writeStorage(key, now, storage);
  emitStoreChange();
  return recencySaved ? updated : current;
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
    ...existing,
    ...draft,
    id: 'temporary',
    isTemporary: true,
    updatedAt: nextCaseVersion(existing?.updatedAt),
  });
  const persisted = writeLocalJson(TEMPORARY_CASE_STORAGE_KEY, normalized);
  if (!persisted) warnDev('cases-store', '临时档案未能写入浏览器存储');
  return { person: normalized, persisted };
}

export function saveTemporaryCase(draft: Partial<PersonalCase>): PersonalCase {
  return trySaveTemporaryCase(draft).person;
}

export function getActiveOrTemporaryCase(): PersonalCase {
  return readActiveCase() ?? loadTemporaryCase();
}

function resolveAvailableCaseName(existingCases: readonly PersonalCase[]): string {
  const used = new Set(existingCases.map((item) => item.name.trim().toLowerCase()));
  let name = DEFAULT_CASE_NAME;
  for (let suffix = 2; used.has(name.toLowerCase()); suffix++) name = `${DEFAULT_CASE_NAME}${suffix}`;
  return name;
}

/**
 * 新增或编辑个人命例档案。
 */
export function savePersonalCase(
  input: Partial<PersonalCase>,
  existingId?: string | null,
  baseCase?: PersonalCase | null,
  validation?: ValidatePersonalCaseOptions,
): PersonalCase {
  return savePersonalCaseDrafts([{ input, baseCase, validation }], existingId);
}

export interface PersonalCaseSaveDraft {
  input: Partial<PersonalCase>;
  baseCase?: PersonalCase | null;
  validation?: ValidatePersonalCaseOptions;
}

type CaseDrafts = readonly [PersonalCaseSaveDraft, ...PersonalCaseSaveDraft[]];
type CaseSaveTarget = { drafts: CaseDrafts; existingId?: string | null };

/** Call under the case write lock when committing one or more drafts for the same case. */
export function savePersonalCaseDrafts(
  drafts: CaseDrafts,
  existingId?: string | null,
): PersonalCase {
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
    const { cases, expectedBeforeByKey } = readPersonalCasesForWrite(...changes.flatMap(({ id }) => id ? [id] : []));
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
    persistPersonalCases(next.slice(0, MAX_PERSONAL_CASES), saved, evicted, undefined, expectedBeforeByKey);
    if (evicted.length) toast.info(`档案最多保留 ${MAX_PERSONAL_CASES} 条，已移除最久未使用的档案。`);
    const deferred = caseEditorActivation;
    if (deferred && saved.length === 1) {
      deferred.saved = saved[0];
      queueMicrotask(() => {
        if (deferred.saved === saved[0]) deferred.saved = undefined;
      });
    }
    emitStoreChange();
    return saved;
  });
}

function preparePersonalCase(
  drafts: CaseDrafts,
  retained: readonly PersonalCase[],
  existing?: PersonalCase,
): PersonalCase {
  let input = drafts[0].input;
  if (existing) {
    const edits = drafts.map(({ input, baseCase }) => baseCase?.id === existing.id
      ? personalCaseEdits(input, baseCase, existing)
      : drafts.length > 1 ? caseChanges(input, existing) : input);
    input = {};
    for (const changes of edits) {
      rejectCaseEditConflict(changes, input);
      input = { ...input, ...changes };
    }
  }

  const explicitName = (input.name ?? existing?.name ?? '').trim();
  const generatedName = input.name === undefined ? existing?.generatedName ?? !explicitName : !explicitName;
  const finalName = explicitName || existing?.name || resolveAvailableCaseName(retained);
  const latestCreation = retained.reduce((latest, person) => person.createdAt > latest ? person.createdAt : latest, '');
  const now = nextCaseVersion(existing?.updatedAt ?? latestCreation);

  const merged = {
    ...existing,
    ...input,
    ...(input.dateType !== undefined && input.calendar === undefined ? { calendar: input.dateType } : {}),
  };
  const candidate = createDefaultPersonalCase({
    ...merged,
    name: finalName,
    generatedName,
    isTemporary: false,
    updatedAt: now,
    lastUsedAt: now,
  });

  const invalidClock = candidate.birthTimeKind === 'exact' && resolveCaseBirthClock(candidate).kind !== 'exact' ||
    ([[candidate.birthHour, 24], [candidate.birthMinute, 60], [candidate.birthSecond, 60]] as const)
      .some(([part, limit]) => part !== '' && (!/^\d+$/.test(part) || Number(part) >= limit));
  const rejectCandidate = (message: string): never => {
    throw new PersonalCaseConflictError(existing ? `${message}请重新打开档案后重试。` : message);
  };
  for (const { validation } of drafts) {
    const checked = validatePersonalCase(candidate, validation);
    const message = hasInvalidCaseTimeZone(merged) ? INVALID_CASE_TIME_ZONE_MESSAGE
      : !checked.ok ? checked.message : invalidClock ? '出生时刻无效，请重新填写。' : undefined;
    if (message) rejectCandidate(message);
  }
  const civil = validatePersonalCaseCivilClock(candidate);
  if (!civil.ok) rejectCandidate(civil.message);

  return {
    ...candidate,
    id: existing?.id ?? generateId('case'),
    createdAt: existing?.createdAt ?? now,
    pinned: input.pinned !== undefined ? Boolean(input.pinned) : Boolean(existing?.pinned),
    birthText: buildBirthText(candidate),
  };
}

const DERIVED_CASE_FIELDS = new Set<keyof PersonalCase>([
  'id', 'createdAt', 'updatedAt', 'lastUsedAt', 'isTemporary', 'birthText', 'generatedName',
]);

const CASE_EDIT_GROUPS = [
  ['calendar', 'dateType', 'year', 'month', 'day', 'isLeapMonth'],
  ['birthTimeKind', 'timeIndex', 'birthHour', 'birthMinute', 'birthSecond', 'useTrueSolarTime', 'timezone', 'timeZoneId', 'longitude', 'latitude'],
] as const satisfies readonly (readonly (keyof PersonalCase)[])[];

function caseChanges(input: Partial<PersonalCase>, base: PersonalCase): Partial<PersonalCase> {
  return Object.fromEntries((Object.keys(input) as (keyof PersonalCase)[])
    .filter((key) => !DERIVED_CASE_FIELDS.has(key) && !sameJsonValue(input[key], base[key]))
    .map((key) => [key, input[key]]));
}

function rejectCaseEditConflict(
  left: Partial<PersonalCase>, right: Partial<PersonalCase>, message = '存在冲突',
): void {
  const conflict = (field: string): never => {
    throw new PersonalCaseConflictError(`档案${field}${message}，请重新打开档案后重试。`);
  };
  for (const key of Object.keys(left) as (keyof PersonalCase)[]) {
    if (Object.hasOwn(right, key) && !sameJsonValue(left[key], right[key])) conflict(`字段「${key}」`);
  }
  for (const [index, group] of CASE_EDIT_GROUPS.entries()) {
    const mine = group.filter((key) => Object.hasOwn(left, key));
    const theirs = group.filter((key) => Object.hasOwn(right, key));
    if (mine.length && theirs.length && (mine.length !== theirs.length || mine.some((key) => !Object.hasOwn(right, key)))) {
      conflict(index === 0 ? '出生日期' : '出生时刻与地点');
    }
  }
}

function personalCaseEdits(input: Partial<PersonalCase>, base: PersonalCase, existing: PersonalCase): Partial<PersonalCase> {
  const edits = caseChanges(input, base);
  // Decoding can omit optional fields that were present in the opening revision.
  const live = { ...Object.fromEntries(Object.keys(base).map((key) => [key, undefined])), ...existing };
  rejectCaseEditConflict(edits, caseChanges(live, base), '已被其他标签页修改');
  return edits;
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
    const snapshot = readPersonalCasesForWrite(id);
    const cases = snapshot.cases.slice(0, MAX_PERSONAL_CASES);
    const current = cases.find((item) => item.id === id);
    if (!current) failCaseWrite(PERSONAL_CASE_DELETED_ERROR);
    const pinned = {
      ...current,
      pinned: !current.pinned,
      lastUsedAt: current.lastUsedAt ?? current.updatedAt,
      updatedAt: nextCaseVersion(current.updatedAt),
    };
    const next = cases.map((item) => item.id === id ? pinned : item);
    persistPersonalCases(next, [pinned], [], undefined, snapshot.expectedBeforeByKey);
    emitStoreChange();
    return loadPersonalCases();
  });
}

export function deletePersonalCase(id: string): PersonalCase[] {
  const { cases } = readPersonalCasesForWrite();
  const explicitlyDeleted = cases.slice(0, MAX_PERSONAL_CASES).some((item) => item.id === id);
  const remaining = explicitlyDeleted ? cases.filter((item) => item.id !== id) : cases;
  persistPersonalCases(
    remaining.slice(0, MAX_PERSONAL_CASES), [], remaining.slice(MAX_PERSONAL_CASES),
    explicitlyDeleted ? id : undefined,
  );
  removeStorage(personalCaseRecencyKey(id));
  if (readStorage(ACTIVE_CASE_ID_STORAGE_KEY) === id) removeStorage(ACTIVE_CASE_ID_STORAGE_KEY);
  pruneHistoryResultSnapshots((snapshot) => snapshot.caseId === id);
  emitStoreChange();
  return loadPersonalCases();
}

// ==================== 双人合盘历史管理 ====================

export function loadCompatibilityRecords(): CompatibilityRecord[] {
  const rows = parseJsonArray(readStorage(COMPATIBILITY_RECORDS_STORAGE_KEY)) ?? [];
  return decodeRecordRows(rows, decodeCompatibilityRecord);
}

function readCompatibilityRawStrict(storage?: Storage): string | null {
  try {
    return readLocalValueStrict(COMPATIBILITY_RECORDS_STORAGE_KEY, storage);
  } catch (error) {
    failCaseWrite('读取本地合盘记录失败，请检查浏览器存储状态后重试。', error);
  }
}

function decodeCompatibilityRecordsStrict(raw: string | null): CompatibilityRecord[] {
  const rows = parseJsonArray(raw);
  if (!rows) failCaseWrite('本地合盘记录数据损坏，无法保存更改。');
  return decodeRecordRows(rows, decodeCompatibilityRecord);
}

export function getCompatibilityRecordById(id: string | undefined): CompatibilityRecord | undefined {
  return id ? loadCompatibilityRecords().find((record) => record.id === id) : undefined;
}

export function compatibilityRecordRevision(record: CompatibilityRecord): string {
  // The chart is rebuilt from the saved inputs. Its previous result can be large.
  const { result: _result, ...source } = record;
  return JSON.stringify(source);
}

export function persistCompatibilityRecords<T>(
  mutate: (live: readonly CompatibilityRecord[], before: readonly CompatibilityRecord[]) =>
    { records?: readonly unknown[]; value: T },
  storage = getHistoryLocalStorage(),
  beforeRaw = readCompatibilityRawStrict(storage),
): T {
  const before = decodeCompatibilityRecordsStrict(beforeRaw);
  let raw = beforeRaw;
  let live = before;
  for (let attempt = 0; attempt < 5; attempt++) {
    const { records, value } = mutate(live, before);
    const next = records && JSON.stringify(records);
    const currentRaw = readCompatibilityRawStrict(storage);
    if (currentRaw !== raw) {
      raw = currentRaw;
      live = decodeCompatibilityRecordsStrict(raw);
      continue;
    }
    if (next !== undefined && !writeStorage(COMPATIBILITY_RECORDS_STORAGE_KEY, next, storage)) {
      failCaseWrite('合盘记录保存失败，浏览器存储空间不足或不可用。');
    }
    return value;
  }
  failCaseWrite('合盘记录正在更新，请重试。');
}

function compatibilityRecordKey(first: PersonalCase, second: PersonalCase, relationship: SynastryRelationship) {
  const birth = (person: PersonalCase) => [
    person.name.toLowerCase(), person.gender, person.calendar, person.isLeapMonth,
    person.year, person.month, person.day, person.birthTimeKind, person.timeIndex,
    person.birthHour, person.birthMinute, person.birthSecond,
    normalizeCoordinate(person.longitude, 'longitude'),
    normalizeCoordinate(person.latitude, 'latitude'),
    normalizeTimeZone(person), person.useTrueSolarTime, person.timeReverseBirthRange,
  ];
  return JSON.stringify([relationship, birth(first), birth(second)]);
}

export function upsertCompatibilityRecord(
  person1Draft: Partial<PersonalCase>,
  person2Draft: Partial<PersonalCase>,
  options: {
    method?: string;
    question?: string;
    inputJson?: string;
    relationship?: SynastryRelationship;
    result?: unknown;
  } = {},
): CompatibilityRecord {
  const participant = (draft: Partial<PersonalCase>, fallback: string) =>
    createDefaultPersonalCase({ ...draft, name: draft.name?.trim() || fallback });
  const p1 = participant(person1Draft, '命主一');
  const p2 = participant(person2Draft, '命主二');
  const relationship = options.relationship ?? 'general';
  const key = compatibilityRecordKey(p1, p2, relationship);
  const matches = (item: CompatibilityRecord) =>
    compatibilityRecordKey(item.person1, item.person2, item.relationship ?? 'general') === key;
  const saved = persistCompatibilityRecords((live, before) => {
    const previous = before.find(matches);
    const existing = previous ? live.find(({ id }) => id === previous.id) : live.find(matches);
    if (previous && !existing) failCaseWrite('该合盘记录已删除，请刷新后重试。');
    if (!existing && live.length >= MAX_COMPATIBILITY_RECORDS) failCaseWrite('合盘记录已达容量上限，无法保存新记录。');
    const id = existing?.id ?? generateId('compat');
    const now = nextCaseVersion(existing?.updatedAt);
    const record: CompatibilityRecord = {
      id,
      type: 'compatibility',
      name: `${p1.name} 和 ${p2.name}`,
      primaryName: p1.name,
      partnerName: p2.name,
      person1: p1,
      person2: p2,
      method: options.method || existing?.method || 'bazi-synastry',
      question: options.question ?? existing?.question,
      inputJson: options.inputJson ?? existing?.inputJson,
      relationship,
      result: options.result ?? existing?.result,
      pinned: Boolean(existing?.pinned),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const next = [record, ...live.filter((item) => item.id !== id)].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    return { records: next, value: record };
  });
  emitStoreChange();
  return saved;
}

export function deleteCompatibilityRecord(id: string): CompatibilityRecord[] {
  const next = persistCompatibilityRecords((live) => {
    const records = live.filter((item) => item.id !== id);
    return { records, value: records };
  });
  emitStoreChange();
  pruneHistoryResultSnapshots((snapshot) => snapshot.mode === 'compatibility' && snapshot.recordId === id);
  return next;
}

// ==================== 占问历史记录管理 ====================

function readDivinationRecordsFromLocalStorageRaw(storage?: Storage): NormalizedDivinationEntry[] {
  return decodeDivinationHistory(readStorage(DIVINATION_RECORDS_STORAGE_KEY, storage));
}

let divinationRecordsCache: DivinationRecord[] | null = null;
const divinationResultMemCache = new Map<string, unknown>();
let historyHydratePromise: Promise<DivinationRecord[]> | null = null;
let historyHydrated = false;
let historyGeneration = 0;

function cacheDivinationResultInMemory(id: string, result: unknown): void {
  if (!hasRenderableDivinationResult(result)) return;
  divinationResultMemCache.delete(id);
  divinationResultMemCache.set(id, result);
  if (divinationResultMemCache.size > HISTORY_RESULT_MEM_CACHE_LIMIT) {
    divinationResultMemCache.delete(divinationResultMemCache.keys().next().value!);
  }
}

function mergeHistoryFallbacks(
  records: readonly DivinationRecord[] | null,
  local: readonly NormalizedDivinationEntry[],
  tombstones: ReadonlySet<string> = readLocalHistoryDeletions(),
) {
  const merged = new Map(records?.map((record) => [record.id, record]));
  for (const { meta, fullResult, localOnly } of local) {
    const existing = merged.get(meta.id);
    if (!existing && records && fullResult === undefined && !localOnly) continue;
    const winner = existing && (fullResult === undefined || existing.updatedAt > meta.updatedAt) ? existing : meta;
    const independentDraw = existing?.independentDraw || meta.independentDraw;
    merged.set(meta.id, independentDraw && !winner.independentDraw ? { ...winner, independentDraw: true } : winner);
  }
  // 替换标记在后续 IndexedDB 删除提交前一直生效，即使同 ID 的元数据更新了。
  for (const id of historyReplacementIds(local)) merged.delete(id);
  for (const id of tombstones) merged.delete(id);
  return merged;
}

function sortedHistory(
  database: readonly DivinationRecord[] | null,
  local = readDivinationRecordsFromLocalStorageRaw(),
  tombstones?: ReadonlySet<string>,
): DivinationRecord[] {
  return sortDivinationRecords([...mergeHistoryFallbacks(database, local, tombstones).values()]);
}

function pruneStaleHistorySnapshots(records: readonly DivinationRecord[], checkRevision = false) {
  const versions = new Map(records.map(({ id, updatedAt }) => [id, updatedAt]));
  pruneHistoryResultSnapshots(({ recordId, recordUpdatedAt, mode }) => recordId !== undefined && mode !== 'compatibility' &&
    (!versions.has(recordId) || Boolean(checkRevision && recordUpdatedAt && versions.get(recordId) !== recordUpdatedAt)));
}

export function hasAuthoritativeDivinationHistory(): boolean {
  if (isIndexedDbAvailable()) return historyHydrated;
  try {
    const storage = getHistoryLocalStorage();
    return Boolean(storage && parseJsonArray(readLocalValueStrict(DIVINATION_RECORDS_STORAGE_KEY, storage)));
  } catch (error) {
    warnDev('cases-store', '检查本地占卜历史可用性失败', error);
    return false;
  }
}

/**
 * 异步打开 IndexedDB 并加载 V2 占卜历史记录；
 * 若运行环境不支持 IndexedDB（如 Node 单测或受限沙盒），安全退回 localStorage。
 */
export async function ensureDivinationHistoryReady(fresh = false): Promise<DivinationRecord[]> {
  if (!isIndexedDbAvailable()) {
    return divinationRecordsCache = sortedHistory(null);
  }

  if (!fresh && historyHydrated && divinationRecordsCache) {
    return divinationRecordsCache;
  }

  if (!historyHydratePromise) {
    const generation = historyGeneration;
    const pending = (async () => {
      const snapshot = await readHistoryDbSnapshot<DivinationRecord>();
      if (!snapshot) warnDev('cases-store', '读取 IndexedDB 占卜历史失败，已使用本地历史镜像');
      const database = snapshot ? decodeHistoryMetadata(snapshot.records) : null;
      const tombstones = new Set([...readLocalHistoryDeletions(), ...(snapshot?.tombstones.keys() ?? [])]);
      const finalList = sortedHistory(database, undefined, tombstones);
      if (generation !== historyGeneration) return ensureDivinationHistoryReady();
      const previous = divinationRecordsCache;
      if (database) {
        retainCachedResults(finalList);
        pruneStaleHistorySnapshots(finalList, true);
      }
      divinationRecordsCache = finalList;
      historyHydrated = database !== null;
      const fields = ['id', 'updatedAt', 'summaryTitle', 'question', 'independentDraw'] as const;
      if ((previous?.length ?? 0) !== finalList.length ||
          finalList.some((row, index) => fields.some((field) => previous?.[index]?.[field] !== row[field]))) emitHistoryChange();
      return finalList;
    })().finally(() => {
      if (historyHydratePromise === pending) historyHydratePromise = null;
    });
    historyHydratePromise = pending;
  }

  return historyHydratePromise;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  const seenNonces = new Set<string>();
  let mirrorRefresh: ReturnType<typeof setTimeout> | undefined;
  const refreshHistory = (nonce: string | null) => {
    if (nonce !== null) {
      if (seenNonces.has(nonce)) return;
      seenNonces.add(nonce);
      if (seenNonces.size > 64) seenNonces.delete(seenNonces.values().next().value!);
    }
    clearTimeout(mirrorRefresh);
    mirrorRefresh = undefined;
    historyGeneration++;
    historyHydrated = false;
    historyHydratePromise = null;
    divinationResultMemCache.clear();
    void ensureDivinationHistoryReady().catch((error) => {
      warnDev('cases-store', '同步其他标签页的占卜历史失败', error);
    });
  };
  window.addEventListener('storage', (e) => {
    if (e.key === HISTORY_SYNC_KEY) refreshHistory(e.newValue);
    else if (e.key === DIVINATION_RECORDS_STORAGE_KEY || e.key === LOCAL_HISTORY_DELETIONS_KEY || e.key === null) {
      if (!isIndexedDbAvailable()) {
        pruneStaleHistorySnapshots(loadDivinationRecords());
      } else {
        clearTimeout(mirrorRefresh);
        mirrorRefresh = setTimeout(() => refreshHistory(null), 25);
      }
    }
    if (e.key === PERSONAL_CASES_STORAGE_KEY || e.key === null || e.key.startsWith(PERSONAL_CASE_PREFIX)) {
      const ids = new Set(loadPersonalCases().map(({ id }) => id));
      pruneHistoryResultSnapshots((snapshot) => snapshot.caseId !== undefined && !ids.has(snapshot.caseId));
    }
    if (e.key === COMPATIBILITY_RECORDS_STORAGE_KEY || e.key === null) {
      const ids = new Set(loadCompatibilityRecords().map(({ id }) => id));
      pruneHistoryResultSnapshots((snapshot) => snapshot.recordId !== undefined && snapshot.mode === 'compatibility' && !ids.has(snapshot.recordId));
    }
  });
  historySyncChannel?.addEventListener('message', (e) => {
    if (typeof e.data === 'string') refreshHistory(e.data);
  });
}

export function loadDivinationRecords(): DivinationRecord[] {
  if (!isIndexedDbAvailable()) {
    const local = readDivinationRecordsFromLocalStorageRaw();
    const byId = new Map(local.map(({ meta, fullResult }) => [meta.id, fullResult]));
    return sortedHistory(null, local).map((meta) => encodeDivinationRecord(meta, byId.get(meta.id)));
  }

  if (divinationRecordsCache === null) {
    divinationRecordsCache = sortedHistory(null);
    void ensureDivinationHistoryReady();
  }
  return divinationRecordsCache;
}

function retainCachedResults(records: readonly DivinationRecord[]) {
  if (!divinationResultMemCache.size) return;
  const liveKeys = new Set(records.map(({ id, updatedAt }) => `${id}:${updatedAt}`));
  for (const key of divinationResultMemCache.keys()) {
    if (!liveKeys.has(key)) divinationResultMemCache.delete(key);
  }
}

function publishHistory(next: DivinationRecord[], deleteIds: ReadonlySet<string>, hydrated: boolean) {
  historyGeneration++;
  historyHydratePromise = null;
  divinationRecordsCache = next;
  historyHydrated = hydrated;
  if (deleteIds.size) retainCachedResults(next);
  emitHistoryChange();
}

const historyOpsBridge = {
  generateId,
  getActiveCaseId,
  getPersonalCaseById,
  loadDivinationRecords,
  readDivinationRecordsFromLocalStorageRaw,
  mergeHistoryFallbacks,
  sortedHistory,
  getCachedDivinationResult: (id: string) => divinationResultMemCache.get(id),
  cacheDivinationResultInMemory,
  publishHistory,
  emitStoreChange: emitHistoryChange,
  notifyHistoryDbChanged,
};

export type HistoryStoreOpsBridge = typeof historyOpsBridge;
type HistoryOps = typeof import('./history-backup-ops');
const historyOps = retryableModule(async () => {
  const module = await import('./history-backup-ops');
  if (!module?.saveDivinationRecordWithStore) throw new Error('history-backup-ops chunk unavailable');
  return module;
});

async function runHistoryOperation<T>(
  operation: (module: HistoryOps, store: HistoryStoreOpsBridge) => Promise<T>,
  failure: string,
  fallback: () => T,
): Promise<T> {
  try {
    return await operation(await historyOps.load(), historyOpsBridge);
  } catch (error) {
    warnDev('cases-store', failure, error);
    return fallback();
  }
}

export const loadDivinationRecordResult = (id: string) => loadDivinationRecordResultAtRevision(id);

export function loadDivinationRecordResultAtRevision(id: string, expectedUpdatedAt?: string): Promise<unknown | undefined> {
  if (!id) return Promise.resolve(undefined);
  return runHistoryOperation((module, store) => module.loadDivinationRecordResultWithStore(store, id, expectedUpdatedAt),
    '读取占卜历史原盘失败', () => undefined);
}

export function saveDivinationRecord(entry: DivinationSaveEntry): Promise<DivinationRecord | null> {
  return runHistoryOperation((module, store) => module.saveDivinationRecordWithStore(store, entry), '保存占卜历史失败', () => null);
}

export function deleteDivinationRecord(id: string): Promise<DivinationRecord[]> {
  return runHistoryOperation((module, store) => module.deleteDivinationRecordWithStore(store, id), '删除占卜历史失败', () => {
    toast.error('占卜历史移除失败，请重试。');
    return loadDivinationRecords();
  });
}

export async function exportAllDivinationRecordsForBackup(
  storage = getHistoryLocalStorage(),
  options?: { localOnly?: boolean },
): Promise<DivinationRecord[]> {
  return (await historyOps.load()).exportAllDivinationRecordsForBackupWithStore(historyOpsBridge, storage, options);
}

export async function importDivinationRecords(
  incoming: readonly unknown[],
  storage?: Storage,
  readProcessedIds?: () => ReadonlySet<string> | 'all',
  expectedOriginals?: ReadonlyMap<string, unknown>,
): Promise<HistoryImportSummary> {
  return (await historyOps.load()).importDivinationRecordsWithStore(historyOpsBridge, incoming, storage, readProcessedIds, expectedOriginals);
}

export async function mergeDivinationRecordsIntoStore(incoming: readonly unknown[]): Promise<number> {
  return (await importDivinationRecords(incoming)).added;
}

export function onCasesStoreChange(listener: () => void): () => void {
  const include = (key: string | null) => key !== HISTORY_SYNC_KEY &&
    !(isIndexedDbAvailable() && (key === DIVINATION_RECORDS_STORAGE_KEY || key === LOCAL_HISTORY_DELETIONS_KEY));
  return onStorageChange(include, [CASES_STORE_EVENT, HISTORY_RECORDS_EVENT], listener);
}

const CASE_NUMERIC_LIMITS = {
  month: 12,
  day: 31,
  birthHour: 23,
  birthMinute: 59,
  birthSecond: 59,
} as const;

export function clampNumericField(
  key: 'year' | 'month' | 'day' | 'birthHour' | 'birthMinute' | 'birthSecond',
  rawValue: string,
): string {
  const digits = rawValue.replace(/\D+/g, '');
  if (key === 'year') return digits.slice(0, 4);
  const sliced = digits.slice(0, 2);
  const limit = CASE_NUMERIC_LIMITS[key];
  return Number(sliced) > limit ? String(limit) : sliced;
}
