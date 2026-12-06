import { serviceUnavailableError } from '../core/domain-error-base';
import {
  browserStaticDataset,
  type StaticDatasetLoader,
  type StaticDatasetName,
} from '../data/loaders/static-data';

const defaultStaticCache = new Map<StaticDatasetName, unknown>();

/**
 * 按运行环境按需读取或拉取大型静态典籍与规则集：
 * - Cloudflare Worker：通过 env.ASSETS 按需读取并在实例内复用；
 * - 浏览器前端/Worker：通过 /static-data/<version>/ 按需请求；
 * - 本地 Node / MCP / CLI：通过动态导入读取本地分片，保持单包自包含。
 */
export async function loadStaticDataset<T = unknown>(
  name: StaticDatasetName,
  load?: StaticDatasetLoader,
): Promise<T> {
  if (load) return await load(name) as T;
  if (typeof __MINGYU_WORKER_ASSETS__ !== 'undefined' && __MINGYU_WORKER_ASSETS__) {
    throw serviceUnavailableError('静态典籍资源加载器未配置。');
  } else {
    if (defaultStaticCache.has(name)) {
      return defaultStaticCache.get(name) as T;
    }

    let loader: StaticDatasetLoader;
    if (typeof __MINGYU_BROWSER_ASSETS__ !== 'undefined' && __MINGYU_BROWSER_ASSETS__) {
      loader = browserStaticDataset;
    } else {
      loader = (await import('./static-data-local')).localStaticDataset;
    }

    const value = await loader(name);
    defaultStaticCache.set(name, value);
    return value as T;
  }
}
