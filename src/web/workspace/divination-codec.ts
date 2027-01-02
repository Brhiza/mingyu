import { asRecord, asString } from '../../lib/record-coerce';
import { canonicalRecordJson, decodeRecordRows, optionalString, parseJsonArray, pickStringFields, readSessionStorage } from '../browser-storage';
import { isHistoryTombstoneRow } from './history-db';
import { sameJsonValue } from '../../core/json-value';
import { methodLabels, type Method } from '../../method-meta';
import { MAX_DIVINATION_RECORDS, OLDEST_RECORD_REVISION } from './case-codec';

export interface DivinationRecord {
  id: string;
  type: 'divination' | 'instant';
  method: Method | string;
  methodLabel: string;
  requestedMethod?: string;
  question: string;
  summaryTitle?: string;
  supplementaryInfo?: string;
  caseId?: string | null;
  caseName?: string;
  instantType?: 'bazi' | 'ziwei' | 'bazi-ziwei' | 'astrolabe' | 'qizheng';
  timeStandard?: 'beijing' | 'true-solar';
  inputJson: string;
  result?: unknown;
  promptOptions?: unknown;
  independentDraw?: true;
  pinned?: boolean;
  createdAt: string;
  updatedAt: string;
}

export function extractSummaryTitleFromResult(result: unknown): string | undefined {
  if (!result || typeof result !== 'object') return undefined;
  const raw = (result as { summary?: { title?: unknown } }).summary?.title;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

/** 完整原盘随历史保存，起盘时间信封仅在计算结果已提供时存在。 */
export interface HistoryResultSnapshot {
  method?: string;
  currentTime?: string;
  snapshotQuestion?: string;
  timeBasis?: unknown;
  pointTimeInput?: unknown;
  outputLanguage?: string;
  summary?: unknown;
  prompt?: { text: string };
  data?: unknown;
  /** 原盘选项用于重建与校验。后续换派只改变当前解读。 */
  promptOptions?: unknown;
  readingOptions?: unknown;
}

export function hasRenderableDivinationResult(result: unknown): boolean {
  if (!result || typeof result !== 'object') return false;
  const candidate = result as { data?: unknown; prompt?: { text?: unknown } };
  if (candidate.data != null) return true;
  return typeof candidate.prompt?.text === 'string' && candidate.prompt.text.trim().length > 0;
}

export interface NormalizedDivinationEntry {
  meta: DivinationRecord;
  fullResult?: unknown;
}

export function decodeDivinationRecord(item: unknown): NormalizedDivinationEntry | null {
  const rec = asRecord(item);
  if (!rec || isHistoryTombstoneRow(rec) || typeof rec.id !== 'string' || !rec.id || typeof rec.method !== 'string' || !rec.method) return null;

  const createdAt = asString(rec.createdAt) ?? OLDEST_RECORD_REVISION;
  const updatedAt = asString(rec.updatedAt) ?? createdAt;
  const method = rec.method;
  const methodLabel = asString(rec.methodLabel) ?? (methodLabels as Record<string, string>)[method] ?? method;
  const summaryTitle =
    (optionalString(rec.summaryTitle)?.trim() || undefined) ??
    extractSummaryTitleFromResult(rec.fullResult) ?? extractSummaryTitleFromResult(rec.result);
  const fullResult = hasRenderableDivinationResult(rec.fullResult) ? rec.fullResult
    : hasRenderableDivinationResult(rec.result) ? rec.result : undefined;

  const metadata = pickStringFields(rec, ['requestedMethod', 'supplementaryInfo', 'caseId', 'caseName']);
  if (!metadata.caseId) delete metadata.caseId;
  const meta: DivinationRecord = {
    id: rec.id,
    type: rec.type === 'instant' ? 'instant' : 'divination',
    method,
    methodLabel,
    ...metadata,
    question: optionalString(rec.question)?.trim() || '综合排盘分析',
    ...(summaryTitle ? { summaryTitle } : {}),
    ...(typeof rec.instantType === 'string' ? { instantType: rec.instantType as DivinationRecord['instantType'] } : {}),
    ...(rec.timeStandard === 'true-solar' || rec.timeStandard === 'beijing'
      ? { timeStandard: rec.timeStandard }
      : {}),
    inputJson: optionalString(rec.inputJson) ?? '{}',
    ...(rec.promptOptions !== undefined ? { promptOptions: rec.promptOptions } : {}),
    ...(rec.independentDraw === true ? { independentDraw: true } : {}),
    pinned: Boolean(rec.pinned),
    createdAt,
    updatedAt,
  };

  return {
    meta,
    ...(fullResult !== undefined ? { fullResult } : {}),
  };
}

export function sortDivinationRecords(records: readonly DivinationRecord[]): DivinationRecord[] {
  return [...records].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function canonicalHistoryInput(inputJson: string): string | undefined {
  let input: unknown;
  try { input = JSON.parse(inputJson); } catch { return undefined; }
  return canonicalRecordJson(input);
}

export function matchesHistoryIdentity(existing: DivinationRecord, incoming: DivinationRecord): boolean {
  if (
    existing.method !== incoming.method || existing.type !== incoming.type ||
    existing.question !== incoming.question ||
    (existing.requestedMethod ?? existing.method) !== (incoming.requestedMethod ?? incoming.method) ||
    (existing.caseId || null) !== (incoming.caseId || null) ||
    (!existing.caseId && (existing.caseName?.trim() || '') !== (incoming.caseName?.trim() || '')) ||
    existing.instantType !== incoming.instantType || existing.timeStandard !== incoming.timeStandard
  ) return false;
  const input = canonicalHistoryInput(existing.inputJson);
  return input !== undefined && input === canonicalHistoryInput(incoming.inputJson);
}

export function planDivinationImport(
  existing: readonly DivinationRecord[],
  withOriginal: Set<string>,
  incoming: readonly NormalizedDivinationEntry[],
  tombstones: ReadonlySet<string> = new Set(),
  originals: ReadonlyMap<string, unknown> = new Map(),
) {
  const records = new Map(existing.map((meta) => [meta.id, meta]));
  const changes = new Map<string, { meta: DivinationRecord; result?: unknown }>();
  const skippedIds = new Set<string>();
  let conflicts = 0;
  for (const { meta, fullResult } of incoming) {
    if (tombstones.has(meta.id)) continue;
    const previous = records.get(meta.id);
    const backfill = fullResult !== undefined && !withOriginal.has(meta.id);
    const markIndependent = meta.independentDraw && !previous?.independentDraw;
    const previousResult = changes.get(meta.id)?.result ?? originals.get(meta.id);
    if (previous && (!matchesHistoryIdentity(previous, meta) ||
        previous.supplementaryInfo !== meta.supplementaryInfo ||
        !sameJsonValue(previous.promptOptions, meta.promptOptions))) {
      conflicts++;
      continue;
    }
    if (fullResult !== undefined && previousResult !== undefined && !sameJsonValue(previousResult, fullResult)) {
      conflicts++;
      continue;
    }
    if (previous && !backfill && !markIndependent) continue;
    if (!previous && records.size >= MAX_DIVINATION_RECORDS) {
      skippedIds.add(meta.id);
      continue;
    }
    const kept = previous ? {
      ...previous,
      ...(backfill ? { summaryTitle: previous.summaryTitle ?? meta.summaryTitle } : {}),
      ...(markIndependent ? { independentDraw: true as const } : {}),
    } : meta;
    records.set(meta.id, kept);
    const result = backfill ? fullResult : changes.get(meta.id)?.result;
    changes.set(meta.id, { meta: kept, result });
    if (result !== undefined) withOriginal.add(meta.id);
  }
  return {
    entries: [...changes.values()],
    skippedCapacity: skippedIds.size,
    conflicts,
    result: sortDivinationRecords([...records.values()]),
  };
}

export function decodeDivinationHistory(raw: string | null, options?: { strict?: boolean }): NormalizedDivinationEntry[] {
  const parsed = parseJsonArray(raw);
  const rows = decodeHistoryRows(parsed ?? []);
  if (options?.strict && rows.length !== parsed?.length) {
    throw new Error('读取本地备份记录失败，请检查浏览器存储状态后重试。');
  }
  return rows;
}

export function decodeHistoryMetadata(rows: readonly DivinationRecord[]): DivinationRecord[] {
  return decodeRecordRows(rows, decodeDivinationRecord).map(({ meta }) => meta);
}

export function decodeHistoryRows(parsed: readonly unknown[]): NormalizedDivinationEntry[] {
  return decodeRecordRows(parsed, decodeDivinationRecord);
}

export function encodeDivinationRecord(meta: DivinationRecord, result?: unknown): DivinationRecord {
  return { ...meta, ...(result !== undefined ? { result } : {}) };
}

const originalResultVersions = new WeakMap<object, { id: string; updatedAt: string }>();

function originalResultIdentity(result: unknown): object | undefined {
  if (!result || typeof result !== 'object') return;
  const { data } = result as { data?: unknown };
  return data && typeof data === 'object' ? data : result;
}

export function rememberHistoryResultVersion(result: unknown, record: { id: string; updatedAt: string }): void {
  const identity = originalResultIdentity(result);
  if (identity) originalResultVersions.set(identity, record);
}

export function readHistoryResultVersion(result: unknown, id: string): string | undefined {
  const identity = originalResultIdentity(result);
  const record = identity && originalResultVersions.get(identity);
  return record?.id === id ? record.updatedAt : undefined;
}

export const RESULT_SNAPSHOT_STORAGE_KEY = 'mingyu.v2.activeResultSnapshot';

interface ResultSnapshotReference {
  recordId?: string;
  recordUpdatedAt?: string;
  caseId?: string;
  mode?: string;
}

export function pruneHistoryResultSnapshots(shouldRemove: (snapshot: ResultSnapshotReference) => boolean): void {
  const storage = readSessionStorage();
  if (!storage) return;
  try {
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) {
      if (!key || (key !== RESULT_SNAPSHOT_STORAGE_KEY && !key.startsWith(`${RESULT_SNAPSHOT_STORAGE_KEY}:`))) continue;
      try {
        const snapshot = JSON.parse(storage.getItem(key) ?? 'null') as ResultSnapshotReference | null;
        if ((snapshot?.recordId || snapshot?.caseId) && shouldRemove(snapshot)) storage.removeItem(key);
      } catch {}
    }
  } catch {}
}
