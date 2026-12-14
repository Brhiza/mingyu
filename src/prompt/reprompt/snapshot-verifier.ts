import { DomainError } from '../../core/domain-error-base';
import { POINT_CLOCK_VERSION, POINT_SNAPSHOT_METHODS } from '../../core/method-capabilities';
import type { Method } from '../../method-meta';
import { isoTime } from '../../schemas/shared';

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
  const message = '起盘时间戳与原始资料不一致。';
  const reject = (path: string): never => {
    throw new DomainError('REPROMPT_SNAPSHOT_TAMPERED', message, { path });
  };
  const context = data.timeContext as { referenceTimestamp?: unknown } | undefined;
  const actualTimestamp = correctedClock && context ? context.referenceTimestamp : data.timestamp;
  if (!isSnapshotTimestamp(data.timestamp)) reject('result.data.timestamp');
  const currentTimestamp = Date.parse(savedCurrentTime);
  const anchor = 'result.data.pointSnapshotTime';
  const saved = savedPointTime as { version?: unknown; timestamp?: unknown } | null | undefined;
  if (saved?.version !== POINT_CLOCK_VERSION) reject(`${anchor}.version`);
  if (saved?.timestamp !== data.timestamp) reject('result.data.timestamp');
  const envelope = basis as (Partial<SnapshotTimeBasis> & { originalInput?: unknown }) | null | undefined;
  for (const [input, anchor] of [
    [savedPointTime, 'result.data.pointSnapshotTime'],
    [savedTimeInput, 'result.pointTimeInput'],
    [envelope?.originalInput, 'result.timeBasis.originalInput'],
  ] as const) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) reject(anchor);
    const original = input as { currentTime?: unknown; divinationTime?: unknown };
    const current = isoTime.safeParse(original.currentTime);
    if (!current.success || Date.parse(current.data) !== currentTimestamp) reject(`${anchor}.currentTime`);
    const explicit = isoTime.optional().safeParse(original.divinationTime);
    if (!explicit.success) return reject(`${anchor}.divinationTime`);
    const expectedTimestamp = explicit.data === undefined ? currentTimestamp : Date.parse(explicit.data);
    const expectedSource = explicit.data === undefined ? 'current-time' : 'explicit';
    if (expectedTimestamp !== actualTimestamp) reject('result.data.timestamp');
    if (envelope?.source !== expectedSource) {
      reject('result.timeBasis.source');
    }
  }
  verifySnapshotTime(actualTimestamp, basis, savedCurrentTime, message, 'result.data', 'result.timeBasis');
}

export function savePointSnapshotTime(method: Method, result: object, currentTime: string, input: object) {
  if (!POINT_SNAPSHOT_METHODS.has(method)) return {};
  if (!('data' in result) || !result.data || typeof result.data !== 'object') {
    throw new DomainError('REPROMPT_SNAPSHOT_TAMPERED', '点盘缺少计算资料，无法保存原盘。', { path: 'result.data' });
  }
  if ('kind' in result.data && result.data.kind === 'range') return {};
  if (!('timestamp' in result.data) || !isSnapshotTimestamp(result.data.timestamp)) {
    throw new DomainError('REPROMPT_SNAPSHOT_TAMPERED', '点盘起局时间无效，无法保存原盘。', { path: 'result.data.timestamp' });
  }
  const divinationTime = 'divinationTime' in input
    && typeof input.divinationTime === 'string' ? input.divinationTime : undefined;
  const pointTimeInput = { currentTime, ...(divinationTime === undefined ? {} : { divinationTime }) };
  return {
    // 金口诀和大六壬的真太阳时盘面时间戳可能不同于原始占时。
    data: { ...result.data, pointSnapshotTime: { version: POINT_CLOCK_VERSION, timestamp: result.data.timestamp, ...pointTimeInput } },
    pointTimeInput,
    timeBasis: { ...makeSnapshotTimeBasis(currentTime, divinationTime, '起盘时间无效。').timeBasis, originalInput: { ...pointTimeInput } },
  };
}
