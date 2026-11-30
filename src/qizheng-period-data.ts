import versionData from './systems/qizheng/period-data/version.json';
import { freezeJsonValue } from './json-value';
import { JsonAssetError, parseJsonObjectAsset } from './json-asset';
import { FIRST_PERIOD_YEAR, LAST_PERIOD_YEAR, PERIOD_SHARD_YEARS, type QizhengPeriodShard } from './systems/qizheng/period-data/format';

export type { QizhengPeriodShard } from './systems/qizheng/period-data/format';
export const qizhengPeriodDataVersion = versionData.version;

export function qizhengPeriodShardName(year: number) {
  if (!Number.isInteger(year) || year < FIRST_PERIOD_YEAR || year > LAST_PERIOD_YEAR) return null;
  const index = Math.min(Math.floor((year - FIRST_PERIOD_YEAR) / PERIOD_SHARD_YEARS), 7);
  const start = FIRST_PERIOD_YEAR + index * PERIOD_SHARD_YEARS;
  return `shard-${start}-${index === 7 ? LAST_PERIOD_YEAR : start + PERIOD_SHARD_YEARS - 1}`;
}

export async function parseQizhengPeriodShard(response: Response) {
  const message = '七政周期分片格式无效。';
  const data = await parseJsonObjectAsset(response, '七政周期资源缺失或无效，请重新构建静态资源。', message);
  if (!data.years || typeof data.years !== 'object' || Array.isArray(data.years)) throw new JsonAssetError(message);
  return data as QizhengPeriodShard;
}

const browserShards = new Map<string, Promise<QizhengPeriodShard>>();

export function browserQizhengPeriodDataset(shard: string) {
  let pending = browserShards.get(shard);
  if (!pending) {
    pending = fetch(`/qizheng-period-data/${qizhengPeriodDataVersion}/${shard}.json`)
      .then(parseQizhengPeriodShard).then(freezeJsonValue);
    browserShards.set(shard, pending);
    void pending.catch(() => { if (browserShards.get(shard) === pending) browserShards.delete(shard); });
  }
  return pending;
}
