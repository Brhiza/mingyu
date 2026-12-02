import { createClientId } from '../lib/client-id';
import { normalizeCoordinate, normalizeTimeZone } from '../shared/date-coord-normalize';
import { toast } from '../components/ui/toast';
import type { SynastryRelationship } from '../systems/focus-presets';
import {
  ACTIVE_CASE_ID_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY,
  MAX_COMPATIBILITY_RECORDS, MAX_PERSONAL_CASES,
  PERSONAL_CASES_STORAGE_KEY, TEMPORARY_CASE_STORAGE_KEY,
  buildBirthText, comparePersonalCaseRetention, createDefaultPersonalCase, decodeCompatibilityRecord, decodeDivinationHistory, decodeDivinationRecord,
  decodePersonalCase, pruneHistoryResultSnapshots, encodeDivinationRecord, hasRenderableDivinationResult, historyReplacementIds,
  parseJsonArray, rankPersonalCaseRows, sortDivinationRecords,
  type CompatibilityRecord, type DivinationRecord, type NormalizedDivinationEntry, type PersonalCase,
} from './history-codec';
import {
  getHistoryLocalStorage, isIndexedDbAvailable, readAllHistoryRecordsFromDb,
  readLocalValue as readStorage, readLocalValueStrict, removeLocalValue as removeStorage, writeLocalJson, writeLocalValue as writeStorage,
  type HistoryImportSummary,
} from './history-tx';
import type { DivinationSaveEntry, HistoryStoreOpsBridge } from './history-backup-ops';

export {
  BIRTH_TIME_OPTIONS, MAX_DIVINATION_RECORDS, buildBirthText, createDefaultPersonalCase, decodeCompatibilityRecord,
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
  } catch {
    return null;
  }
})();

function notifyHistoryDbChanged(): void {
  const previous = Number(readStorage(HISTORY_SYNC_KEY)?.split(':', 1)[0]);
  lastHistorySyncAt = Math.max(Date.now(), lastHistorySyncAt + 1, Number.isSafeInteger(previous) ? previous + 1 : 0);
  const nonce = `${lastHistorySyncAt}:${createClientId('history')}`;
  writeStorage(HISTORY_SYNC_KEY, nonce);
  try {
    historySyncChannel?.postMessage(nonce);
  } catch {
    // The storage event also carries the change.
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

export type CaseSortMode = 'recent' | 'name' | 'birth';

function emitStoreChange(): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new Event(CASES_STORE_EVENT));
  window.dispatchEvent(new Event(HISTORY_RECORDS_EVENT));
}

function generateId(prefix = 'case'): string {
  return createClientId(prefix);
}

export function sortPersonalCases(
  records: readonly PersonalCase[],
  mode: CaseSortMode = 'recent',
): PersonalCase[] {
  if (mode === 'recent') return [...records].sort(comparePersonalCaseRetention);
  return [...records].sort((left, right) => {
    if (Boolean(left.pinned) !== Boolean(right.pinned)) return left.pinned ? -1 : 1;
    if (mode === 'name') {
      return left.name.localeCompare(right.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
    }
    const leftDate = Number(left.year) * 10000 + Number(left.month) * 100 + Number(left.day);
    const rightDate = Number(right.year) * 10000 + Number(right.month) * 100 + Number(right.day);
    return rightDate - leftDate;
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
  const content = ({ lastUsedAt: _lastUsedAt, ...person }: PersonalCase) =>
    JSON.stringify(person, (_key, value: unknown) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      const fields = value as Record<string, unknown>;
      return Object.fromEntries(Object.keys(fields).sort().map((key) => [key, fields[key]]));
    });
  return content(left) === content(right);
}

export function caseRowId(row: unknown): string {
  const id = (row as { id?: unknown } | null | undefined)?.id;
  return typeof id === 'string' ? id.trim() : '';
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
    const policyDenied = (cause as { name?: unknown } | null)?.name === 'SecurityError';
    if (strict && !(strict.allowPolicyDeniedLocalStorageFallback && policyDenied)) {
      throw new Error('读取本地备份记录失败，请检查浏览器存储状态后重试。', { cause });
    }
  }
  for (const key of keys) {
    const raw = strict ? readLocalValueStrict(key, storage, strict) : readStorage(key, storage);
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
    }
  }
  const cases = Array.from(byId, ([id, row]) => {
    const key = personalCaseRecencyKey(id);
    const recency = strict ? readLocalValueStrict(key, storage, strict) : readStorage(key, storage);
    return mergePersonalCaseRecency(row as object, recency);
  });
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

function readPersonalCaseRowsStrict(storage: Storage | undefined): unknown[] {
  return parsePersonalCaseRowsStrict(readLocalValueStrict(PERSONAL_CASES_STORAGE_KEY, storage));
}

function parsePersonalCaseRowsStrict(raw: string | null): unknown[] {
  const rows = parseJsonArray(raw);
  if (!rows) throw new Error('本地档案数据损坏。');
  return rows;
}

function readPersonalCasesForWrite(targetId?: string) {
  const storage = getHistoryLocalStorage();
  try {
    const rows = readPersonalCaseRowsStrict(storage);
    const expectedBeforeByKey = new Map<string, string | null>();
    if (targetId) {
      const key = PERSONAL_CASE_PREFIX + targetId;
      expectedBeforeByKey.set(key, readLocalValueStrict(key, storage));
    }
    const cases = rankStoredPersonalCaseRows(rows, storage, {}).flatMap(({ person }) => person ?? []);
    return { cases, expectedBeforeByKey };
  } catch {
    failCaseWrite('读取本地档案失败，请检查浏览器存储状态后重试。');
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
  const writes: Array<{ key: string; before: string | null; after: string; eviction: boolean }> = [];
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
      const write = { key, before, after: JSON.stringify(value), eviction };
      writes.push(write);
      return write;
    };
    const apply = () => {
      for (; applied < writes.length; applied++) {
        const { key, before, after, eviction } = writes[applied]!;
        if (key === PERSONAL_CASES_STORAGE_KEY) {
          const live = eviction || disallowImplicitEviction ? storage.getItem(key) : before;
          if (live !== before) throw capacityError();
        } else if (eviction) {
          if (storage.getItem(key) !== before) throw capacityError();
        } else {
          const live = storage.getItem(key);
          if (live === 'null' && (live !== before || expectedBeforeByKey?.has(key))) {
            throw new PersonalCaseWriteError(PERSONAL_CASE_DELETED_ERROR);
          }
          if (disallowImplicitEviction && live !== before) {
            throw new PersonalCaseWriteError('档案已更新，请重试。');
          }
          if (live !== before) writes[applied]!.before = live;
        }
        storage.setItem(key, after);
      }
    };
    // Keep legacy array-only eviction candidates readable until the deletion is validated.
    const beforeList = storage.getItem(PERSONAL_CASES_STORAGE_KEY);
    const previous = deleted.length
      ? rankStoredPersonalCaseRows(parsePersonalCaseRowsStrict(beforeList), storage, {})
        .filter(({ row }) => deleted.includes(caseRowId(row)))
      : [];
    for (const id of plannedEvictions) {
      validateEviction(id, previous.find(({ row }) => caseRowId(row) === id)?.row);
    }
    const stagedRows = [...rows, ...previous.map(({ row }) => row)];
    const stagedList = stage(PERSONAL_CASES_STORAGE_KEY, stagedRows, plannedEvictions.size > 0, beforeList);
    for (const person of changed) {
      const key = PERSONAL_CASE_PREFIX + person.id;
      stage(key, person, false, expectedBeforeByKey?.get(key));
    }
    apply();

    // Both tabs can take the last slot before either observes the other's write.
    const liveList = readList();
    const ranked = readLive(liveList).filter(({ row }) => caseRowId(row) !== explicitlyDeletedId);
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
    if (deleted.length || overflow.length || liveList !== stagedList.after ||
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
      const { before: beforeList } = stage(
        PERSONAL_CASES_STORAGE_KEY, ranked.slice(0, MAX_PERSONAL_CASES).map(({ row }) => row), evictedIds.size > 0,
      );
      if (evictedIds.size) {
        const latest = readLive().filter(({ row }) => caseRowId(row) !== explicitlyDeletedId);
        const latestEvictions = new Map(latest.slice(MAX_PERSONAL_CASES).flatMap(({ row }) => {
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
      try { storage.removeItem(personalCaseRecencyKey(id)); } catch {}
    }
    if (removed.size && storage === getHistoryLocalStorage()) {
      pruneHistoryResultSnapshots((snapshot) => Boolean(snapshot.caseId && removed.has(snapshot.caseId)));
    }
    return true;
  } catch (cause) {
    // A failed write should restore only the values this operation still owns.
    for (const { key, before, after } of writes.slice(0, applied).reverse()) {
      try {
        if (storage.getItem(key) !== after) continue;
        if (before === null) storage.removeItem(key);
        else storage.setItem(key, before);
      } catch {}
    }
    if (cause instanceof PersonalCaseWriteError) throw cause;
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
    if (cause instanceof PersonalCaseWriteError) failCaseWrite(cause.message);
    throw cause;
  }
  failCaseWrite('档案保存失败，浏览器存储空间不足或不可用。');
}

function failCaseWrite(message: string): never {
  toast.error(message);
  throw new Error(message);
}

function nextCaseVersion(previous?: string): string {
  return new Date(Math.max(Date.now(), (Date.parse(previous ?? '') || 0) + 1)).toISOString();
}

export function getPersonalCaseById(id: string | null | undefined): PersonalCase | null {
  if (!id || id === 'temporary') return null;
  return loadPersonalCases().find((item) => item.id === id) ?? null;
}

/**
 * 读取当前选中的档案 ID；null 表示「临时档案」。
 */
export function getActiveCaseId(): string | null {
  const stored = readStorage(ACTIVE_CASE_ID_STORAGE_KEY);
  if (!stored || stored === 'temporary') return null;
  return getPersonalCaseById(stored) ? stored : null;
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
    } catch {
      failCaseWrite('无法保存当前选中的档案，请检查浏览器存储后重试。');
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

export function loadTemporaryCase(): PersonalCase {
  const raw = readStorage(TEMPORARY_CASE_STORAGE_KEY);
  if (raw) {
    try {
      const parsed = decodePersonalCase(JSON.parse(raw));
      if (parsed) return { ...parsed, id: 'temporary', isTemporary: true };
    } catch {
      // ignore
    }
  }
  return createDefaultPersonalCase({ id: 'temporary', isTemporary: true });
}

export function trySaveTemporaryCase(draft: Partial<PersonalCase>): { person: PersonalCase; persisted: boolean } {
  const normalized = createDefaultPersonalCase({
    ...loadTemporaryCase(),
    ...draft,
    id: 'temporary',
    isTemporary: true,
    updatedAt: new Date().toISOString(),
  });
  return {
    person: normalized,
    persisted: writeLocalJson(TEMPORARY_CASE_STORAGE_KEY, normalized),
  };
}

export function saveTemporaryCase(draft: Partial<PersonalCase>): PersonalCase {
  return trySaveTemporaryCase(draft).person;
}

export function getActiveOrTemporaryCase(): PersonalCase {
  const activeId = getActiveCaseId();
  if (activeId) {
    const found = getPersonalCaseById(activeId);
    if (found) return found;
  }
  return loadTemporaryCase();
}

function resolveAvailableCaseName(existingCases: readonly PersonalCase[]): string {
  const used = new Set(existingCases.map((item) => item.name.trim().toLowerCase()));
  if (!used.has(DEFAULT_CASE_NAME.toLowerCase())) return DEFAULT_CASE_NAME;
  let index = 2;
  while (used.has(`${DEFAULT_CASE_NAME}${index}`.toLowerCase())) {
    index += 1;
  }
  return `${DEFAULT_CASE_NAME}${index}`;
}

/**
 * 新增或编辑个人命例档案。
 */
export function savePersonalCase(
  input: Partial<PersonalCase>,
  existingId?: string | null,
): PersonalCase {
  const targetId = existingId && existingId !== 'temporary' ? existingId : undefined;
  const { cases, expectedBeforeByKey } = readPersonalCasesForWrite(targetId);
  const retained = cases.slice(0, MAX_PERSONAL_CASES);
  const existing = targetId ? retained.find((item) => item.id === targetId) : undefined;

  if (targetId && !existing) failCaseWrite(PERSONAL_CASE_DELETED_ERROR);

  const explicitName = (input.name ?? existing?.name ?? '').trim();
  const generatedName = !explicitName;
  const finalName = explicitName || existing?.name || resolveAvailableCaseName(retained);
  const latestCreation = retained.reduce((latest, person) => person.createdAt > latest ? person.createdAt : latest, '');
  const now = nextCaseVersion(existing?.updatedAt ?? latestCreation);

  const candidate = createDefaultPersonalCase({
    ...existing,
    ...input,
    name: finalName,
    generatedName,
    isTemporary: false,
    updatedAt: now,
    lastUsedAt: now,
  });

  const id = targetId ?? generateId('case');
  const saved: PersonalCase = {
    ...candidate,
    id,
    createdAt: existing?.createdAt ?? now,
    pinned: input.pinned !== undefined ? Boolean(input.pinned) : Boolean(existing?.pinned),
    birthText: buildBirthText(candidate),
  };

  const next = sortPersonalCases([
    saved,
    ...cases.filter((item) => item.id !== id),
  ]);
  const evicted = next.slice(MAX_PERSONAL_CASES);
  if (evicted.some((person) => person.id === id)) failCaseWrite(PERSONAL_CASE_CAPACITY_ERROR);
  persistPersonalCases(next.slice(0, MAX_PERSONAL_CASES), [saved], evicted, undefined, expectedBeforeByKey);
  if (evicted.length) {
    toast.info(`档案最多保留 ${MAX_PERSONAL_CASES} 条，已移除最久未使用的档案。`);
  }
  const deferred = caseEditorActivation;
  if (deferred) {
    deferred.saved = saved;
    queueMicrotask(() => {
      if (deferred.saved === saved) deferred.saved = undefined;
    });
  }
  emitStoreChange();
  return saved;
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
  const snapshot = readPersonalCasesForWrite(id);
  const cases = snapshot.cases.slice(0, MAX_PERSONAL_CASES);
  const current = cases.find((item) => item.id === id);
  const pinned = current && {
    ...current,
    pinned: !current.pinned,
    lastUsedAt: current.lastUsedAt ?? current.updatedAt,
    updatedAt: nextCaseVersion(current.updatedAt),
  };
  const next = pinned ? cases.map((item) => item.id === id ? pinned : item) : cases;
  persistPersonalCases(next, pinned ? [pinned] : [], [], undefined, snapshot.expectedBeforeByKey);
  emitStoreChange();
  return loadPersonalCases();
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
  return rows.flatMap((row) => decodeCompatibilityRecord(row) ?? []);
}

function readCompatibilityRawStrict(storage?: Storage): string | null {
  try {
    return readLocalValueStrict(COMPATIBILITY_RECORDS_STORAGE_KEY, storage);
  } catch {
    failCaseWrite('读取本地合盘记录失败，请检查浏览器存储状态后重试。');
  }
}

function decodeCompatibilityRecordsStrict(raw: string | null): CompatibilityRecord[] {
  const rows = parseJsonArray(raw);
  if (!rows) failCaseWrite('本地合盘记录数据损坏，无法保存更改。');
  return rows.flatMap((row) => decodeCompatibilityRecord(row) ?? []);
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
  const p1 = createDefaultPersonalCase({
    ...person1Draft,
    name: person1Draft.name?.trim() || '命主一',
  });
  const p2 = createDefaultPersonalCase({
    ...person2Draft,
    name: person2Draft.name?.trim() || '命主二',
  });
  const relationship = options.relationship ?? 'general';
  const key = compatibilityRecordKey(p1, p2, relationship);
  const matches = (item: CompatibilityRecord) =>
    compatibilityRecordKey(item.person1, item.person2, item.relationship ?? 'general') === key;
  const saved = persistCompatibilityRecords((live, before) => {
    const previous = before.find(matches);
    const existing = previous ? live.find(({ id }) => id === previous.id) : live.find(matches);
    if (previous && !existing) failCaseWrite('该合盘记录已删除，请刷新后重试。');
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
    }).slice(0, MAX_COMPATIBILITY_RECORDS);
    if (!next.includes(record)) failCaseWrite('合盘记录已达容量上限，无法保存新记录。');
    return { records: next, value: record };
  });
  emitStoreChange();
  return saved;
}

export function deleteCompatibilityRecord(id: string): CompatibilityRecord[] {
  const next = persistCompatibilityRecords((live) => {
    const records = live.filter((item) => item.id !== id);
    return { records: records.slice(0, MAX_COMPATIBILITY_RECORDS), value: records };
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
  if (divinationResultMemCache.has(id)) {
    divinationResultMemCache.delete(id);
  }
  divinationResultMemCache.set(id, result);
  while (divinationResultMemCache.size > HISTORY_RESULT_MEM_CACHE_LIMIT) {
    const oldestKey = divinationResultMemCache.keys().next().value;
    if (typeof oldestKey === 'string') {
      divinationResultMemCache.delete(oldestKey);
    } else {
      break;
    }
  }
}

function readHistoryForWrite(storage = getHistoryLocalStorage()): NormalizedDivinationEntry[] {
  return decodeDivinationHistory(readStorage(DIVINATION_RECORDS_STORAGE_KEY, storage));
}

function mergeHistoryFallbacks(
  records: readonly DivinationRecord[] | null,
  local: readonly NormalizedDivinationEntry[],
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
  return merged;
}

function decodeHistoryMetadata(rows: readonly DivinationRecord[]): DivinationRecord[] {
  return rows.flatMap((row) => decodeDivinationRecord(row)?.meta ?? []);
}

function recordsSignatureChanged(prev: readonly DivinationRecord[] | null, next: readonly DivinationRecord[]): boolean {
  if (!prev) return next.length > 0;
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i++) {
    const a = prev[i]!;
    const b = next[i]!;
    if (a.id !== b.id || a.updatedAt !== b.updatedAt || a.summaryTitle !== b.summaryTitle ||
        a.question !== b.question || a.independentDraw !== b.independentDraw) {
      return true;
    }
  }
  return false;
}

/**
 * 异步打开 IndexedDB 并加载 V2 占卜历史记录；
 * 若运行环境不支持 IndexedDB（如 Node 单测或受限沙盒），安全退回 localStorage。
 */
export async function ensureDivinationHistoryReady(fresh = false): Promise<DivinationRecord[]> {
  if (!isIndexedDbAvailable()) {
    const ls = readDivinationRecordsFromLocalStorageRaw();
    const list = sortDivinationRecords([...mergeHistoryFallbacks(null, ls).values()]);
    divinationRecordsCache = list;
    return list;
  }

  if (!fresh && historyHydrated && divinationRecordsCache) {
    return divinationRecordsCache;
  }

  if (!historyHydratePromise) {
    const generation = historyGeneration;
    const pending = (async () => {
      const dbRecords = await readAllHistoryRecordsFromDb<DivinationRecord>();
      const ls = readDivinationRecordsFromLocalStorageRaw();

      const merged = mergeHistoryFallbacks(dbRecords && decodeHistoryMetadata(dbRecords), ls);
      const finalList = sortDivinationRecords([...merged.values()]);
      if (generation !== historyGeneration) return ensureDivinationHistoryReady();
      const prev = divinationRecordsCache;
      if (dbRecords) {
        const versions = new Map(finalList.map(({ id, updatedAt }) => [id, updatedAt]));
        for (const record of prev ?? []) {
          if (versions.get(record.id) !== record.updatedAt) divinationResultMemCache.delete(record.id);
        }
        pruneHistoryResultSnapshots((snapshot) => snapshot.recordId !== undefined && snapshot.mode !== 'compatibility' &&
          (!versions.has(snapshot.recordId) || Boolean(snapshot.recordUpdatedAt && versions.get(snapshot.recordId) !== snapshot.recordUpdatedAt)));
      }
      divinationRecordsCache = finalList;
      historyHydrated = dbRecords !== null;

      if (recordsSignatureChanged(prev, finalList)) {
        emitStoreChange();
      }
      return finalList;
    })().finally(() => {
      if (historyHydratePromise === pending) historyHydratePromise = null;
    });
    historyHydratePromise = pending;
  }

  return historyHydratePromise;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  let lastNonce: string | null = null;
  const refreshHistory = (nonce: string | null) => {
    if (nonce !== null && nonce === lastNonce) return;
    if (nonce !== null) lastNonce = nonce;
    historyGeneration++;
    historyHydrated = false;
    historyHydratePromise = null;
    divinationResultMemCache.clear();
    void ensureDivinationHistoryReady();
  };
  window.addEventListener('storage', (e) => {
    if (e.key === HISTORY_SYNC_KEY) refreshHistory(e.newValue);
    else if (e.key === DIVINATION_RECORDS_STORAGE_KEY || e.key === null) {
      if (!isIndexedDbAvailable()) {
        const ids = new Set(loadDivinationRecords().map(({ id }) => id));
        pruneHistoryResultSnapshots((snapshot) => snapshot.recordId !== undefined && snapshot.mode !== 'compatibility' && !ids.has(snapshot.recordId));
      } else refreshHistory(null);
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
    return sortDivinationRecords([...mergeHistoryFallbacks(null, local).values()])
      .map((meta) => encodeDivinationRecord(meta, byId.get(meta.id)));
  }

  if (divinationRecordsCache === null) {
    const local = readDivinationRecordsFromLocalStorageRaw();
    divinationRecordsCache = sortDivinationRecords([...mergeHistoryFallbacks(null, local).values()]);
    void ensureDivinationHistoryReady();
  }
  return divinationRecordsCache;
}

function publishHistory(next: DivinationRecord[], deleteIds: ReadonlySet<string>, hydrated: boolean) {
  historyGeneration++;
  historyHydratePromise = null;
  divinationRecordsCache = next;
  historyHydrated = hydrated;
  for (const id of deleteIds) divinationResultMemCache.delete(id);
  emitStoreChange();
}

const historyOpsBridge: HistoryStoreOpsBridge = {
  generateId,
  getActiveCaseId,
  getPersonalCaseById,
  ensureDivinationHistoryReady,
  loadDivinationRecords,
  readDivinationRecordsFromLocalStorageRaw,
  readHistoryForWrite,
  decodeHistoryMetadata,
  mergeHistoryFallbacks,
  getCachedDivinationResult: (id) => divinationResultMemCache.get(id),
  cacheDivinationResultInMemory,
  publishHistory,
  emitStoreChange,
  notifyHistoryDbChanged,
};

let historyOpsPromise: Promise<typeof import('./history-backup-ops')> | null = null;
const loadHistoryOps = () =>
  (historyOpsPromise ??= import('./history-backup-ops').then(
    (mod) => {
      if (!mod?.saveDivinationRecordWithStore) {
        historyOpsPromise = null;
        throw new Error('history-backup-ops chunk unavailable');
      }
      return mod;
    },
    (err) => {
      historyOpsPromise = null;
      throw err;
    },
  ));

export async function loadDivinationRecordResult(id: string): Promise<unknown | undefined> {
  if (!id) return undefined;
  try {
    return await (await loadHistoryOps()).loadDivinationRecordResultWithStore(historyOpsBridge, id);
  } catch {
    return undefined;
  }
}

export async function saveDivinationRecord(entry: DivinationSaveEntry): Promise<DivinationRecord | null> {
  try {
    return await (await loadHistoryOps()).saveDivinationRecordWithStore(historyOpsBridge, entry);
  } catch {
    return null;
  }
}

export async function deleteDivinationRecord(id: string): Promise<DivinationRecord[]> {
  try {
    return await (await loadHistoryOps()).deleteDivinationRecordWithStore(historyOpsBridge, id);
  } catch {
    return loadDivinationRecords();
  }
}

export async function exportAllDivinationRecordsForBackup(
  storage = getHistoryLocalStorage(),
  options?: { localOnly?: boolean },
): Promise<DivinationRecord[]> {
  return (await loadHistoryOps()).exportAllDivinationRecordsForBackupWithStore(historyOpsBridge, storage, options);
}

export async function importDivinationRecords(
  incoming: readonly unknown[],
  storage?: Storage,
): Promise<HistoryImportSummary> {
  return (await loadHistoryOps()).importDivinationRecordsWithStore(historyOpsBridge, incoming, storage);
}

export async function mergeDivinationRecordsIntoStore(incoming: readonly unknown[]): Promise<number> {
  return (await importDivinationRecords(incoming)).added;
}

export function onCasesStoreChange(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => listener();
  window.addEventListener(CASES_STORE_EVENT, handler);
  window.addEventListener(HISTORY_RECORDS_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(CASES_STORE_EVENT, handler);
    window.removeEventListener(HISTORY_RECORDS_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

// ==================== 数值字段裁剪 ====================

export function clampNumericField(
  key: 'year' | 'month' | 'day' | 'birthHour' | 'birthMinute' | 'birthSecond',
  rawValue: string,
): string {
  const digits = rawValue.replace(/\D+/g, '');
  if (!digits) return '';
  if (key === 'year') return digits.slice(0, 4);
  const sliced = digits.slice(0, 2);
  const num = Number(sliced);
  if (key === 'month' && num > 12) return '12';
  if (key === 'day' && num > 31) return '31';
  if (key === 'birthHour' && num > 23) return '23';
  if ((key === 'birthMinute' || key === 'birthSecond') && num > 59) return '59';
  return sliced;
}
