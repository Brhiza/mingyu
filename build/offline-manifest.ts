import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { staticDataDirectory, staticDataVersionFile } from '../src/data/static-data-manifest.mjs';
import { qizhengPeriodDirectory } from '../scripts/qizheng-period-version.mjs';
import { isCompleteOfflineCore, isOfflineManifestItem, isOfflineShellAssetList, OFFLINE_CARD_BACKS, totalBytes } from '../src/lib/offline-manifest-rules';

function collectManifestEntryFiles(
  manifest: Record<string, { file?: string; css?: string[]; imports?: string[] }>,
  entryKey: string,
  seen = new Set<string>(),
  out = new Set<string>(),
): string[] {
  if (!entryKey || seen.has(entryKey)) return [...out];
  seen.add(entryKey);
  const item = manifest[entryKey];
  if (!item?.file) throw new Error(`Missing shell chunk in Vite manifest: ${entryKey}`);
  if (item.file) out.add(`/${item.file}`);
  for (const css of item.css ?? []) {
    out.add(`/${css}`);
  }
  for (const imp of item.imports ?? []) {
    collectManifestEntryFiles(manifest, imp, seen, out);
  }
  return [...out];
}

function listDirFilesWithSizes(dir: string, urlPrefix: string, filterFn: (name: string) => boolean) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(filterFn)
    .sort()
    .map((name) => ({
      url: `${urlPrefix}/${name}`,
      bytes: statSync(join(dir, name)).size,
    }));
}

const OFFLINE_SHELL_HOST_ENTRIES = [
  'index.html',
  'src/app/components/PwaStatusBar.tsx',
  'src/app/components/PortalModalsHost.tsx',
] as const;

export function collectOfflineShellAssets(
  manifest: Record<string, { file?: string; css?: string[]; imports?: string[] }>,
): string[] {
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const entryKey of OFFLINE_SHELL_HOST_ENTRIES) {
    collectManifestEntryFiles(manifest, entryKey, seen, out);
  }
  return [...out];
}

function normalizeSwAssetOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`无效的远程资源源地址：${trimmed}`);
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !/^\/+$/.test(url.pathname)) {
    throw new Error(`远程资源源地址必须为纯 HTTPS origin：${trimmed}`);
  }
  return url.origin;
}

export function swVersionStampPlugin(rootDir: string, assetOrigin = ''): Plugin {
  const normalizedAssetOrigin = normalizeSwAssetOrigin(assetOrigin);
  return {
    name: 'mingyu-sw-version-stamp',
    enforce: 'post',
    writeBundle(outputOptions) {
      const outDir = outputOptions.dir ?? join(rootDir, 'dist');
      const swPath = join(outDir, 'sw.js');
      const swSource = readFileSync(join(rootDir, 'public/sw.js'), 'utf8');
      if (!swSource.includes('__MINGYU_SW_VERSION__')) {
        throw new Error('Service worker source is missing its version placeholder');
      }
      if (!swSource.includes('__MINGYU_ASSET_ORIGIN__')) {
        throw new Error('Service worker source is missing its asset origin placeholder');
      }
      const hash = createHash('sha256').update(swSource).update(normalizedAssetOrigin);
      const charVersionPath = join(rootDir, 'src/data/characters/version.json');
      const staticVersionPath = join(rootDir, staticDataVersionFile);
      const asteroidVersionPath = join(rootDir, 'src/systems/astrology/data/version.json');
      for (const file of [
        join(outDir, 'index.html'),
        join(outDir, 'manifest.webmanifest'),
        join(outDir, 'theme-init.js'),
        join(rootDir, qizhengPeriodDirectory, 'version.json'),
        charVersionPath,
        staticVersionPath,
        asteroidVersionPath,
      ]) {
        hash.update(readFileSync(file));
      }
      const viteManifestPath = join(outDir, '.vite/manifest.json');
      const viteManifest = JSON.parse(readFileSync(viteManifestPath, 'utf8')) as Record<
        string,
        { file?: string; css?: string[]; imports?: string[] }
      >;
      const precacheAssets = collectOfflineShellAssets(viteManifest);
      if (!isOfflineShellAssetList(precacheAssets)) {
        throw new Error('PRECACHE_ASSETS must include the Vite entry script and stylesheet');
      }
      const charVersion = (JSON.parse(readFileSync(charVersionPath, 'utf8')) as { version: string }).version;
      const staticVersion = (JSON.parse(readFileSync(staticVersionPath, 'utf8')) as { version: string }).version;
      const asteroidVersion = (JSON.parse(readFileSync(asteroidVersionPath, 'utf8')) as { version: string }).version;
      const qizhengPeriodVersion = (
        JSON.parse(readFileSync(join(rootDir, qizhengPeriodDirectory, 'version.json'), 'utf8')) as { version: string }
      ).version;

      const coreAssets = [
        ...OFFLINE_CARD_BACKS.map((url) => ({ url, bytes: statSync(join(outDir, url)).size })),
        ...listDirFilesWithSizes(join(outDir, 'assets'), '/assets', (name) => !name.endsWith('.map')),
        ...listDirFilesWithSizes(
          join(outDir, staticDataDirectory, staticVersion),
          `/${staticDataDirectory}/${staticVersion}`,
          (name) => name.endsWith('.json'),
        ),
        ...listDirFilesWithSizes(
          join(outDir, 'asteroid-data', asteroidVersion),
          `/asteroid-data/${asteroidVersion}`,
          (name) => name.endsWith('.json'),
        ),
        ...listDirFilesWithSizes(
          join(outDir, 'qizheng-period-data', qizhengPeriodVersion),
          `/qizheng-period-data/${qizhengPeriodVersion}`,
          (name) => name.endsWith('.json'),
        ),
      ];
      const characterAssets = listDirFilesWithSizes(
        join(outDir, 'character-data', charVersion),
        `/character-data/${charVersion}`,
        (name) => name.endsWith('.json'),
      );
      if (!isCompleteOfflineCore(coreAssets, precacheAssets)) throw new Error('Invalid offline core asset list');
      for (const item of characterAssets) {
        const { url } = item;
        if (!isOfflineManifestItem(item, 'characters')) throw new Error(`Invalid offline asset: ${url}`);
      }
      for (const url of [...precacheAssets, ...OFFLINE_CARD_BACKS]) {
        hash.update(readFileSync(join(outDir, url)));
      }
      const version = hash.update(JSON.stringify([coreAssets, characterAssets])).digest('hex').slice(0, 8);
      writeFileSync(
        swPath,
        swSource
          .replace('__MINGYU_SW_VERSION__', version)
          .replace('__MINGYU_ASSET_ORIGIN__', () => normalizedAssetOrigin),
        'utf8',
      );
      writeFileSync(
        join(outDir, 'pwa-offline-manifest.json'),
        JSON.stringify({
          version,
          coreCount: coreAssets.length,
          coreBytes: totalBytes(coreAssets),
          characterCount: characterAssets.length,
          characterBytes: totalBytes(characterAssets),
          shellAssets: precacheAssets,
          coreAssets,
          characterAssets,
        }),
        'utf8',
      );
    },
  };
}
