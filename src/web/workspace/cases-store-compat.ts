import { decodeRecordRows } from '../browser-storage';
import { normalizeCoordinate, normalizeTimeZone } from '../../core/date-coord-normalize';
import type { SynastryRelationship } from '../../systems/focus-presets';
import { listCaseBirthRepeatedOffsets, selectRepeatedCivilTimeOffset } from './case-birth';
import {
  COMPATIBILITY_RECORDS_STORAGE_KEY, MAX_COMPATIBILITY_RECORDS,
  createDefaultPersonalCase, decodeCompatibilityRecord, parseJsonArray,
  type CompatibilityRecord, type CompatibilityViewState, type PersonalCase,
} from './case-codec';
import { pruneHistoryResultSnapshots } from './divination-codec';
import { getHistoryLocalStorage, readLocalValueStrict, writeLocalValue as writeStorage } from './history-tx';
import { emitStoreChange, failCaseWrite, generateId, nextCaseVersion, readStorage } from './cases-store-shared';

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

function readCompatibilitySnapshotStrict(raw: string | null): {
  records: CompatibilityRecord[];
  retained: unknown[];
} {
  const rows = parseJsonArray(raw);
  if (!rows) failCaseWrite('本地合盘记录数据损坏，无法保存更改。');
  const records: CompatibilityRecord[] = [];
  const retained: unknown[] = [];
  for (const row of rows) {
    const decoded = decodeCompatibilityRecord(row);
    if (decoded) records.push(decoded);
    else if (row !== null && typeof row === 'object' && !Array.isArray(row)) retained.push(row);
  }
  return { records, retained };
}

export function getCompatibilityRecordById(id: string | undefined): CompatibilityRecord | undefined {
  return id ? loadCompatibilityRecords().find((record) => record.id === id) : undefined;
}

export function compatibilityRecordRevision(record: CompatibilityRecord): string {
  // The chart is rebuilt from the saved inputs. Its previous result and view state can change independently.
  const { result: _result, viewState: _viewState, ...source } = record;
  return JSON.stringify(source);
}

export function persistCompatibilityRecords<T>(
  mutate: (live: readonly CompatibilityRecord[], before: readonly CompatibilityRecord[], retained: readonly unknown[]) =>
    { records?: readonly unknown[]; value: T },
  storage = getHistoryLocalStorage(),
  beforeRaw = readCompatibilityRawStrict(storage),
): T {
  const beforeSnap = readCompatibilitySnapshotStrict(beforeRaw);
  let raw = beforeRaw;
  let liveSnap = beforeSnap;
  for (let attempt = 0; attempt < 5; attempt++) {
    const { records, value } = mutate(liveSnap.records, beforeSnap.records, liveSnap.retained);
    const next = records && JSON.stringify([...records, ...liveSnap.retained]);
    const currentRaw = readCompatibilityRawStrict(storage);
    if (currentRaw !== raw) {
      raw = currentRaw;
      liveSnap = readCompatibilitySnapshotStrict(raw);
      continue;
    }
    if (next !== undefined && !writeStorage(COMPATIBILITY_RECORDS_STORAGE_KEY, next, storage)) {
      failCaseWrite('合盘记录保存失败，浏览器存储空间不足或不可用。');
    }
    return value;
  }
  failCaseWrite('合盘记录正在更新，请重试。');
}

function compatibilityBirthOffset(person: PersonalCase) {
  const { timeZoneId, timezone } = person;
  if (!timeZoneId || timezone === undefined) return;
  return selectRepeatedCivilTimeOffset(listCaseBirthRepeatedOffsets(person, timeZoneId), timezone);
}

function compatibilityRecordKey(first: PersonalCase, second: PersonalCase, relationship: SynastryRelationship) {
  const birth = (person: PersonalCase) => {
    const { timeZoneId, timezone } = person;
    const disambiguationOffset = compatibilityBirthOffset(person);
    return [
      person.name.toLowerCase(), person.gender, person.calendar, person.isLeapMonth,
      person.year, person.month, person.day, person.birthTimeKind, person.timeIndex,
      person.birthHour, person.birthMinute, person.birthSecond,
      normalizeCoordinate(person.longitude, 'longitude'),
      normalizeCoordinate(person.latitude, 'latitude'),
      normalizeTimeZone({ timeZoneId, timezone, disambiguationOffset }), Boolean(person.applyChinaDst), person.useTrueSolarTime, person.timeReverseBirthRange, person.reverseSource,
    ];
  };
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
    viewState?: CompatibilityViewState;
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
  const saved = persistCompatibilityRecords((live, before, retained) => {
    const previous = before.find(matches);
    const existing = previous ? live.find(({ id }) => id === previous.id) : live.find(matches);
    if (previous && !existing) failCaseWrite('该合盘记录已删除，请刷新后重试。');
    if (!existing && live.length + retained.length >= MAX_COMPATIBILITY_RECORDS) failCaseWrite('合盘记录已达容量上限，无法保存新记录。');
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
      ...((options.viewState ?? existing?.viewState) ? { viewState: options.viewState ?? existing?.viewState } : {}),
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

export function updateCompatibilityRecordViewState(
  id: string,
  viewState: CompatibilityViewState,
): CompatibilityRecord | undefined {
  if (!id) return undefined;
  let updated: CompatibilityRecord | undefined;
  persistCompatibilityRecords((live) => {
    const index = live.findIndex((item) => item.id === id);
    if (index < 0) return { records: undefined, value: undefined };
    const next = [...live];
    updated = { ...live[index]!, viewState };
    next[index] = updated;
    return { records: next, value: updated };
  });
  return updated;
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
