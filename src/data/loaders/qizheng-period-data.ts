import versionData from '../../systems/qizheng/period-data/version.json';
import { freezeJsonValue } from '../../core/json-value';
import { fetchParsedJsonAsset, JsonAssetError, parseJsonObjectAsset, sha256Hex } from './json-asset';
import { isQizhengPeriodShard, matchesQizhengShardDigest } from './data-shard-validation';
import { FIRST_PERIOD_YEAR, LAST_PERIOD_YEAR, PERIOD_SHARD_YEARS, type QizhengPeriodShard } from '../../systems/qizheng/period-data/format';

export type { QizhengPeriodShard } from '../../systems/qizheng/period-data/format';
export const qizhengPeriodDataVersion = versionData.version;

export function qizhengPeriodShardName(year: number) {
  if (!Number.isInteger(year) || year < FIRST_PERIOD_YEAR || year > LAST_PERIOD_YEAR) return null;
  const index = Math.min(Math.floor((year - FIRST_PERIOD_YEAR) / PERIOD_SHARD_YEARS), 7);
  const start = FIRST_PERIOD_YEAR + index * PERIOD_SHARD_YEARS;
  return `shard-${start}-${index === 7 ? LAST_PERIOD_YEAR : start + PERIOD_SHARD_YEARS - 1}`;
}

export async function parseQizhengPeriodShard(response: Response, filename?: string) {
  const message = '七政周期分片格式无效。';
  const name = filename ?? (response.url ? new URL(response.url).pathname.split('/').at(-1) : undefined);
  const isJson = response.headers.get('content-type')?.toLowerCase().includes('application/json') ?? false;
  if (response.ok && isJson && name) {
    try {
      if (!await matchesQizhengShardDigest(response, name)) throw new Error('SHA-256 mismatch');
    } catch (cause) {
      void response.body?.cancel().catch(() => undefined);
      throw new JsonAssetError(message, { cause });
    }
  }
  const data = await parseJsonObjectAsset(response, '七政周期资源缺失或无效，请重新构建静态资源。', message);
  if (!isQizhengPeriodShard(data, name)) throw new JsonAssetError(message);
  return data as QizhengPeriodShard;
}

interface BrowserShard {
  pending: Promise<QizhengPeriodShard>;
  reloaded: boolean;
  settled: boolean;
  revision?: string | null;
}

const MAX_BROWSER_SHARDS = 16;
const browserShards = new Map<string, BrowserShard>();

function touchBrowserShard(shard: string, entry: BrowserShard): BrowserShard {
  browserShards.delete(shard);
  browserShards.set(shard, entry);
  return entry;
}

function pruneBrowserShards(): void {
  if (browserShards.size <= MAX_BROWSER_SHARDS) return;
  for (const [key, candidate] of browserShards) {
    if (browserShards.size <= MAX_BROWSER_SHARDS) break;
    if (candidate.settled) browserShards.delete(key);
  }
}

function getOrLoadBrowserShard(shard: string): BrowserShard {
  const existing = browserShards.get(shard);
  if (existing) return touchBrowserShard(shard, existing);
  return loadBrowserShard(shard);
}

async function evictBrowserShard(url: string, revision?: string | null, data?: QizhengPeriodShard): Promise<void> {
  const worker = globalThis.navigator?.serviceWorker?.controller;
  if (!worker) return;
  try {
    // A response revision protects a newer write to the same immutable URL.
    // Unstamped entries from old workers or offline packs use their content instead.
    let digest: string | undefined;
    if (!revision && data) {
      digest = await sha256Hex(new TextEncoder().encode(JSON.stringify(data)));
    }
    worker.postMessage({ type: 'MINGYU_EVICT_QIZHENG_SHARD', url, version: qizhengPeriodDataVersion, revision, digest });
  } catch {}
}

const browserShardUrl = (shard: string) => `/qizheng-period-data/${qizhengPeriodDataVersion}/${shard}.json`;

function loadBrowserShard(shard: string, reload = false) {
  const url = browserShardUrl(shard);
  const fetchShard = async (reload: boolean) => {
    try {
      return await fetchParsedJsonAsset(url, (response) => {
        entry.revision = response.headers.get('x-mingyu-qizheng-cache-revision');
        return parseQizhengPeriodShard(response, `${shard}.json`);
      }, reload ? 'reload' : undefined);
    } catch (error) {
      if (error instanceof JsonAssetError) void evictBrowserShard(url, entry.revision);
      throw error;
    }
  };
  const entry: BrowserShard = {
    reloaded: reload,
    settled: false,
    pending: fetchShard(reload).catch((error: unknown) => {
      if (reload || !(error instanceof JsonAssetError)) throw error;
      entry.reloaded = true;
      return fetchShard(true);
    }).then(freezeJsonValue),
  };
  browserShards.delete(shard);
  browserShards.set(shard, entry);
  pruneBrowserShards();
  entry.pending.then(
    () => {
      entry.settled = true;
      pruneBrowserShards();
    },
    () => {
      entry.settled = true;
      if (browserShards.get(shard) === entry) browserShards.delete(shard);
      pruneBrowserShards();
    },
  );
  return entry;
}

export function browserQizhengPeriodDataset(shard: string) {
  return getOrLoadBrowserShard(shard).pending;
}

export async function decodeBrowserQizhengPeriodDataset<T>(shard: string, decode: (data: QizhengPeriodShard) => T): Promise<T> {
  const entry = getOrLoadBrowserShard(shard);
  const data = await entry.pending;
  try {
    return decode(data);
  } catch (error) {
    void evictBrowserShard(browserShardUrl(shard), entry.revision, data);
    if (browserShards.get(shard) === entry) browserShards.delete(shard);
    if (entry.reloaded) throw error;
    const existing = browserShards.get(shard);
    const fresh = existing ? touchBrowserShard(shard, existing) : loadBrowserShard(shard, true);
    const refreshedData = await fresh.pending;
    try {
      return decode(refreshedData);
    } catch (reloadError) {
      void evictBrowserShard(browserShardUrl(shard), fresh.revision, refreshedData);
      if (browserShards.get(shard) === fresh) browserShards.delete(shard);
      throw reloadError;
    }
  }
}
