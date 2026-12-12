import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';
import { characterVersion } from '../scripts/character-version.mjs';
import { asteroidAssets } from '../scripts/asteroid-version.mjs';
import { checkedQizhengPeriodAssets, qizhengPeriodDirectory } from '../scripts/qizheng-period-version.mjs';
import { staticDataAssets } from '../scripts/static-data-version.mjs';
import { staticDataDirectory, staticDataSpecs, staticDataVersionFile } from '../src/data/static-data-manifest.mjs';

interface VersionedAssetSpec {
  name: string;
  urlPrefix: string;
  outputPrefix: string;
  directory: string;
  versionFile?: string;
  mismatchMessage: string;
  filePattern: RegExp;
  loadAssets: (directory: string) => { version: string; files: Record<string, string | Buffer> };
}

function versionedJsonAssetsPlugin(spec: VersionedAssetSpec): Plugin {
  const verify = () => {
    const versionFile = spec.versionFile ?? join(spec.directory, 'version.json');
    const { version } = JSON.parse(readFileSync(versionFile, 'utf8')) as { version: string };
    const loaded = spec.loadAssets(spec.directory);
    if (!/^[a-f0-9]{64}$/.test(version) || loaded.version !== version) {
      throw new Error(spec.mismatchMessage);
    }
    return loaded;
  };
  return {
    name: spec.name,
    configureServer(server: ViteDevServer) {
      const { version, files } = verify();
      server.middlewares.use(spec.urlPrefix, (request, response) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
        const match = new RegExp(`^/([a-f0-9]{64})/(${spec.filePattern.source})$`).exec(pathname);
        if (!['GET', 'HEAD'].includes(request.method ?? '') || !match || match[1] !== version || !Object.hasOwn(files, match[2])) {
          response.statusCode = 404;
          response.end('Not found');
          return;
        }
        response.setHeader('content-type', 'application/json; charset=utf-8');
        response.setHeader('cache-control', 'no-store');
        response.end(request.method === 'HEAD' ? undefined : files[match[2]]);
      });
    },
    generateBundle() {
      const { version, files } = verify();
      for (const [name, source] of Object.entries(files)) {
        this.emitFile({ type: 'asset', fileName: `${spec.outputPrefix}/${version}/${name}`, source });
      }
    },
  };
}

export function versionedAssetPlugins(rootDir: string): Plugin[] {
  // Worker 与独立网页共用静态字库和小行星星历；本地 MCP 按需加载本地模块。
  const characterAssets = versionedJsonAssetsPlugin({
    name: 'character-dictionary-assets',
    urlPrefix: '/character-data/',
    outputPrefix: 'character-data',
    directory: join(rootDir, 'src/data/characters'),
    mismatchMessage: '字库版本与内容不一致；运行 pnpm data:character-version 更新。',
    filePattern: /(?:index|search-order|(?:definitions|references)-(?:0\d|[12]\d|3[01]))\.json/,
    loadAssets: (directory) => ({
      version: characterVersion(directory),
      files: Object.fromEntries(
        readdirSync(directory)
          .filter((file) => /^(?:index|search-order|(?:definitions|references)-\d\d)\.json$/.test(file))
          .map((file) => [file, readFileSync(join(directory, file))]),
      ),
    }),
  });

  const asteroidData = versionedJsonAssetsPlugin({
    name: 'asteroid-data-assets',
    urlPrefix: '/asteroid-data/',
    outputPrefix: 'asteroid-data',
    directory: join(rootDir, 'src/systems/astrology/data'),
    mismatchMessage: '小行星星历版本与内容不一致；运行 node scripts/asteroid-version.mjs --write。',
    filePattern: /(?:ceres|pallas|juno|vesta)\.json/,
    loadAssets: (directory) => {
      const { version, assets } = asteroidAssets(directory);
      return { version, files: assets };
    },
  });

  const qizhengPeriodData = versionedJsonAssetsPlugin({
    name: 'qizheng-period-data-assets',
    urlPrefix: '/qizheng-period-data/',
    outputPrefix: 'qizheng-period-data',
    directory: rootDir,
    versionFile: join(rootDir, qizhengPeriodDirectory, 'version.json'),
    mismatchMessage: '七政周期版本与内容不一致；运行 node scripts/qizheng-period-version.mjs --write。',
    filePattern: /shard-\d{4}-\d{4}\.json/,
    loadAssets: checkedQizhengPeriodAssets,
  });

  const staticDataPlugin = versionedJsonAssetsPlugin({
    name: 'static-data-assets',
    urlPrefix: `/${staticDataDirectory}/`,
    outputPrefix: staticDataDirectory,
    directory: rootDir,
    versionFile: join(rootDir, staticDataVersionFile),
    mismatchMessage: '静态典籍资源版本与内容不一致；运行 pnpm data:static-version 更新。',
    filePattern: new RegExp(`(?:${staticDataSpecs.map(({ name }) => name).join('|')})\\.json`),
    loadAssets: (rootDir) => staticDataAssets(rootDir),
  });
  return [characterAssets, asteroidData, qizhengPeriodData, staticDataPlugin];
}

export function listLocalZiweiCardAssets(rootDir: string): string[] {
  const dir = join(rootDir, 'public/cards/ziwei-cards');
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir).filter((name) => /\.webp$/i.test(name));
  for (const subdir of ['sihua', 'combinations']) {
    const subPath = join(dir, subdir);
    if (!existsSync(subPath)) continue;
    for (const name of readdirSync(subPath)) {
      if (/\.webp$/i.test(name)) files.push(`${subdir}/${name}`);
    }
  }
  return files.sort();
}

export function localDevAssetPreviewPlugin(localAssetDir?: string): Plugin {
  const trimmed = localAssetDir?.trim();
  const rootDir = trimmed ? resolve(trimmed) : '';
  return {
    name: 'mingyu-local-dev-assets',
    apply: 'serve',
    configureServer(server) {
      if (!rootDir || !existsSync(rootDir)) return;
      server.middlewares.use('/_dev-assets', (request, response, next) => {
        const method = request.method ?? 'GET';
        if (method !== 'GET' && method !== 'HEAD') {
          next();
          return;
        }
        let pathname = '/';
        try {
          pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
        } catch {
          response.statusCode = 400;
          response.end('Bad request');
          return;
        }
        const target = resolve(rootDir, `.${pathname}`);
        if (
          !target.startsWith(`${rootDir}${sep}`) ||
          !/\.(?:webp|json)$/i.test(target) ||
          !existsSync(target) ||
          !statSync(target).isFile()
        ) {
          response.statusCode = 404;
          response.end('Not found');
          return;
        }
        response.setHeader(
          'content-type',
          target.endsWith('.webp') ? 'image/webp' : 'application/json; charset=utf-8',
        );
        response.setHeader('cache-control', 'no-store');
        response.end(method === 'HEAD' ? undefined : readFileSync(target));
      });
    },
  };
}
