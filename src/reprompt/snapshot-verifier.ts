import { DomainError } from '../domain-error';
import { isoTime } from '../schemas/shared';

export function isSnapshotTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && Number.isFinite(new Date(value).getTime());
}

export function parseSnapshotTime(value: unknown, message: string): number {
  const parsed = isoTime.safeParse(value);
  const timestamp = parsed.success ? Date.parse(parsed.data) : NaN;
  if (!isSnapshotTimestamp(timestamp)) throw new Error(message);
  return timestamp;
}

export function makeSnapshotTimeBasis(currentTime: string, divinationTime: string | undefined, message: string) {
  const currentTimestamp = parseSnapshotTime(currentTime, message);
  const timestamp = divinationTime === undefined ? currentTimestamp : parseSnapshotTime(divinationTime, message);
  return {
    timestamp,
    timeBasis: {
      currentTime: new Date(currentTimestamp).toISOString(),
      divinationTime: divinationTime ?? currentTime,
      source: divinationTime === undefined ? 'current-time' as const : 'explicit' as const,
    },
  };
}

export type SnapshotTimeBasis = ReturnType<typeof makeSnapshotTimeBasis>['timeBasis'];

export function verifySnapshotTime(
  timestamp: unknown, basis: unknown, savedCurrentTime: string | undefined, message: string,
  path = 'result.data', basisPath = `${path}.timeBasis`,
) {
  const reject = (field: string): never => {
    throw new DomainError('REPROMPT_SNAPSHOT_TAMPERED', message, { path: field });
  };
  if (!isSnapshotTimestamp(timestamp)) reject(`${path}.timestamp`);
  const outer = savedCurrentTime === undefined ? undefined : parseSnapshotTime(savedCurrentTime, message);
  if (basis === undefined) {
    // Old results only provide one verifiable anchor if the two times agree.
    if (outer !== undefined && outer !== timestamp) reject(`${path}.timestamp`);
    return;
  }
  if (!basis || typeof basis !== 'object' || Array.isArray(basis)) reject(basisPath);
  const saved = basis as Partial<SnapshotTimeBasis>;
  const original = isoTime.safeParse(saved.currentTime);
  const divination = isoTime.safeParse(saved.divinationTime);
  if (!original.success || (outer !== undefined && outer !== Date.parse(original.data))) reject(`${basisPath}.currentTime`);
  if (!divination.success || Date.parse(divination.data) !== timestamp) reject(`${basisPath}.divinationTime`);
  if (saved.source !== 'explicit' && (saved.source !== 'current-time' || outer !== undefined && outer !== timestamp
    || original.success && Date.parse(original.data) !== timestamp)) reject(`${basisPath}.source`);
}

/** 按保存的原始占时与外层信封核对点盘。 */
export function verifyPointSnapshotTime(
  snapshot: { data: Record<string, unknown>; currentTime: string; timeBasis?: unknown; pointTimeInput?: unknown },
  correctedClock = false,
) {
  const { data, currentTime: savedCurrentTime, timeBasis: basis, pointTimeInput: savedTimeInput } = snapshot;
  const savedPointTime = data.pointSnapshotTime;
  const hasTimeMetadata = savedPointTime !== undefined || basis !== undefined || savedTimeInput !== undefined;
  // 无时间元数据且缺少有效的数值时间时，由各术数校验盘面结构。
  if (!hasTimeMetadata && !Number.isFinite(data.timestamp)) return;
  const message = '起盘时间戳与原始资料不一致。';
  const reject = (path: string): never => {
    throw new DomainError('REPROMPT_SNAPSHOT_TAMPERED', message, { path });
  };
  const context = data.timeContext as { referenceTimestamp?: unknown } | undefined;
  const actualTimestamp = correctedClock && context ? context.referenceTimestamp : data.timestamp;
  if (!isSnapshotTimestamp(data.timestamp)) reject('result.data.timestamp');
  const currentTimestamp = Date.parse(savedCurrentTime);
  if (!hasTimeMetadata) {
    if (Number.isFinite(currentTimestamp) && actualTimestamp !== currentTimestamp) reject('result.data.timestamp');
    return;
  }
  if (savedPointTime !== undefined) {
    const anchor = 'result.data.pointSnapshotTime';
    const saved = savedPointTime as { version?: unknown; timestamp?: unknown } | null;
    if (saved?.version !== 1) reject(`${anchor}.version`);
    if (saved?.timestamp !== data.timestamp) reject('result.data.timestamp');
  }
  const envelope = basis as (Partial<SnapshotTimeBasis> & { originalInput?: unknown }) | null | undefined;
  for (const [input, anchor] of [
    [savedPointTime, 'result.data.pointSnapshotTime'],
    [savedTimeInput, 'result.pointTimeInput'],
    [envelope?.originalInput, 'result.timeBasis.originalInput'],
  ] as const) {
    if (input === undefined) continue;
    if (!input || typeof input !== 'object' || Array.isArray(input)) reject(anchor);
    const original = input as { currentTime?: unknown; divinationTime?: unknown };
    const current = isoTime.safeParse(original.currentTime);
    if (!current.success || Date.parse(current.data) !== currentTimestamp) reject(`${anchor}.currentTime`);
    const explicit = isoTime.optional().safeParse(original.divinationTime);
    if (!explicit.success) return reject(`${anchor}.divinationTime`);
    const expectedTimestamp = explicit.data === undefined ? currentTimestamp : Date.parse(explicit.data);
    const expectedSource = explicit.data === undefined ? 'current-time' : 'explicit';
    if (expectedTimestamp !== actualTimestamp) reject('result.data.timestamp');
    if (basis !== undefined && envelope?.source !== expectedSource) {
      reject('result.timeBasis.source');
    }
  }
  // 历史显式占时盘可能只保存了旧版信封，沿用该信封核对时间。
  if (basis !== undefined) verifySnapshotTime(actualTimestamp, basis, savedCurrentTime, message, 'result.data', 'result.timeBasis');
}

const pointMethods = new Set(['jinkoujue', 'liuren', 'liuyao', 'meihua', 'qimen', 'xiaoliuren']);

export function savePointSnapshotTime(method: string, result: object, currentTime: string, input: object) {
  if (!pointMethods.has(method) || !('data' in result) || !result.data || typeof result.data !== 'object'
    || ('kind' in result.data && result.data.kind === 'range') || !('timestamp' in result.data)) return {};
  const divinationTime = 'divinationTime' in input
    && typeof input.divinationTime === 'string' ? input.divinationTime : undefined;
  const pointTimeInput = { currentTime, ...(divinationTime === undefined ? {} : { divinationTime }) };
  return {
    // 金口诀和大六壬的真太阳时盘面时间戳可能不同于原始占时。
    data: { ...result.data, pointSnapshotTime: { version: 1, timestamp: result.data.timestamp, ...pointTimeInput } },
    pointTimeInput,
    timeBasis: { ...makeSnapshotTimeBasis(currentTime, divinationTime, '起盘时间无效。').timeBasis, originalInput: { ...pointTimeInput } },
  };
}
