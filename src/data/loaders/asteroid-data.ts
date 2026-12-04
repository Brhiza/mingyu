import versionData from '../../systems/astrology/data/version.json';
import type { AsteroidName } from '../../core/runtime-context';
import { fetchJsonAssetWithReload, JsonAssetError, parseJsonObjectAsset } from './json-asset';
import { isAsteroidData } from './data-shard-validation';

export const asteroidDataVersion = versionData.version;
export async function parseAsteroidData(response: Response) {
  const data = await parseJsonObjectAsset(
    response,
    '小行星星历资源缺失或无效，请重新构建静态资源。',
    '小行星星历资源格式无效。',
  );
  if (!isAsteroidData(data)) throw new JsonAssetError('小行星星历资源格式无效。');
  return data;
}
export async function browserAsteroidData(name: AsteroidName) {
  return fetchJsonAssetWithReload(`/asteroid-data/${asteroidDataVersion}/${name}.json`, parseAsteroidData);
}
