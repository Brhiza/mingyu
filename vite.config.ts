import { zodLocalesPlugin } from './scripts/zod-locales-plugin.mjs';
import { isCompleteOfflineCore, isOfflineManifestItem, isOfflineShellAssetList, OFFLINE_CARD_BACKS, totalBytes } from './src/web/offline-manifest-rules';
import { defineConfig, loadEnv, normalizePath, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, sep } from 'node:path';
import { characterVersion } from './scripts/character-version.mjs';
import { asteroidAssets } from './scripts/asteroid-version.mjs';
import { checkedQizhengPeriodAssets, qizhengPeriodDirectory } from './scripts/qizheng-period-version.mjs';
import { staticDataAssets } from './scripts/static-data-version.mjs';
import { generateApiDocsHtml, generateApiDocsMarkdown } from './scripts/generate-api-docs';
import { generateOpenApiDocument } from './scripts/generate-openapi';
import { buildSkillZipBuffer } from './scripts/build-skill-package.mjs';
import { resolveApiOrigin, resolveBrandConfig, type BrandConfig } from './src/brand-config';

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

// Worker 与独立网页共用静态字库和小行星星历；本地 MCP 按需加载本地模块。
const characterAssets = versionedJsonAssetsPlugin({
  name: 'character-dictionary-assets',
  urlPrefix: '/character-data/',
  outputPrefix: 'character-data',
  directory: fileURLToPath(new URL('./src/data/characters/', import.meta.url)),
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
  directory: fileURLToPath(new URL('./src/systems/astrology/data/', import.meta.url)),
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
  directory: fileURLToPath(new URL('.', import.meta.url)),
  versionFile: fileURLToPath(new URL(`./${qizhengPeriodDirectory}/version.json`, import.meta.url)),
  mismatchMessage: '七政周期版本与内容不一致；运行 node scripts/qizheng-period-version.mjs --write。',
  filePattern: /shard-\d{4}-\d{4}\.json/,
  loadAssets: checkedQizhengPeriodAssets,
});

const staticDataPlugin = versionedJsonAssetsPlugin({
  name: 'static-data-assets',
  urlPrefix: '/static-data/',
  outputPrefix: 'static-data',
  directory: fileURLToPath(new URL('.', import.meta.url)),
  versionFile: fileURLToPath(new URL('./src/data/static-data-version.json', import.meta.url)),
  mismatchMessage: '静态典籍资源版本与内容不一致；运行 pnpm data:static-version 更新。',
  filePattern: /(?:yilin|zhuge-signs|ssgw-data|bazi-climate-rules|bazi-climate-details|zhouyi-texts|zhouyi-wings)\.json/,
  loadAssets: (rootDir) => staticDataAssets(rootDir),
});

function aiConnectArtifactsPlugin(brand: BrandConfig): Plugin {
  const apiOrigin = resolveApiOrigin(undefined, brand);
  const rootDir = dirname(fileURLToPath(import.meta.url));
  const skillZip = () => buildSkillZipBuffer(rootDir, undefined, brand.explicitAppOrigin);

  return {
    name: 'mingyu-ai-connect-artifacts',
    configureServer(server: ViteDevServer) {
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
        const method = request.method ?? 'GET';
        if (!['GET', 'HEAD'].includes(method)) {
          next();
          return;
        }
        if (pathname === '/api-docs' || pathname === '/api-docs/' || pathname === '/api-docs/index.html') {
          const html = generateApiDocsHtml(apiOrigin);
          response.setHeader('content-type', 'text/html; charset=utf-8');
          response.setHeader('cache-control', 'no-store');
          response.end(method === 'HEAD' ? undefined : html);
          return;
        }
        if (pathname === '/api-docs.md') {
          const md = generateApiDocsMarkdown(apiOrigin);
          response.setHeader('content-type', 'text/markdown; charset=utf-8');
          response.setHeader('cache-control', 'no-store');
          response.end(method === 'HEAD' ? undefined : md);
          return;
        }
        if (pathname === '/openapi.json') {
          const spec = JSON.stringify(generateOpenApiDocument(apiOrigin), null, 2);
          response.setHeader('content-type', 'application/json; charset=utf-8');
          response.setHeader('access-control-allow-origin', '*');
          response.setHeader('cache-control', 'no-store');
          response.end(method === 'HEAD' ? undefined : spec);
          return;
        }
        if (pathname === '/downloads/mingyu-skill.zip') {
          response.setHeader('cache-control', 'no-store');
          try {
            const zip = skillZip();
            response.setHeader('content-type', 'application/zip');
            response.setHeader('content-disposition', 'attachment; filename="mingyu-skill.zip"');
            response.setHeader('content-length', String(zip.length));
            response.end(method === 'HEAD' ? undefined : zip);
          } catch (error) {
            server.config.logger.error(String(error));
            response.statusCode = 503;
            response.setHeader('content-type', 'text/plain; charset=utf-8');
            response.end(method === 'HEAD' ? undefined : '请先运行 pnpm build:cli，再下载离线 Skill。');
          }
          return;
        }
        next();
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'api-docs/index.html', source: generateApiDocsHtml(apiOrigin) });
      this.emitFile({ type: 'asset', fileName: 'api-docs.md', source: generateApiDocsMarkdown(apiOrigin) });
      this.emitFile({ type: 'asset', fileName: 'openapi.json', source: JSON.stringify(generateOpenApiDocument(apiOrigin), null, 2) });
      this.emitFile({ type: 'asset', fileName: 'downloads/mingyu-skill.zip', source: skillZip() });
    },
  };
}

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

function listLocalZiweiCardAssets(rootDir: string): string[] {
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

function swVersionStampPlugin(): Plugin {
  const rootDir = dirname(fileURLToPath(import.meta.url));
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
      const hash = createHash('sha256').update(swSource);
      const charVersionPath = join(rootDir, 'src/data/characters/version.json');
      const staticVersionPath = join(rootDir, 'src/data/static-data-version.json');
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
      const precacheAssets = collectManifestEntryFiles(viteManifest, 'index.html');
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
          join(outDir, 'static-data', staticVersion),
          `/static-data/${staticVersion}`,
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
      writeFileSync(swPath, swSource.replace('__MINGYU_SW_VERSION__', version), 'utf8');
      writeFileSync(
        join(outDir, 'pwa-offline-manifest.json'),
        JSON.stringify(
          {
            version,
            coreCount: coreAssets.length,
            coreBytes: totalBytes(coreAssets),
            characterCount: characterAssets.length,
            characterBytes: totalBytes(characterAssets),
            shellAssets: precacheAssets,
            coreAssets,
            characterAssets,
          },
          null,
          2,
        ) + '\n',
        'utf8',
      );
    },
  };
}

const configRoot = dirname(fileURLToPath(import.meta.url));

function browserZodPlugin(requireMatch = true): Plugin {
  const localesUrl = import.meta.resolve('zod/v4/locales');
  const coreEntry = normalizePath(fileURLToPath(new URL('../core/core.js', localesUrl)));
  let matched = false;
  return {
    name: 'mingyu-browser-zod',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      // Enforced CSP blocks Zod's Function constructor probe.
      if (id === coreEntry) {
        matched = true;
        return `${code}\nconfig({ jitless: true });\n`;
      }
    },
    buildEnd() {
      const hasZod = [...this.getModuleIds()].some((id) => normalizePath(id).includes('/zod/'));
      if (!matched && (requireMatch || hasZod)) {
        this.error(`未能命中 Zod 核心入口 (${coreEntry})，无法注入 jitless: true。`);
      }
    },
  };
}

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeHtmlAttribute(value: string): string {
  return escapeHtmlText(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function brandConfigHtmlPlugin(brand: BrandConfig): Plugin {
  const renderThemeInit = () => {
    const tokens = readFileSync(join(configRoot, 'src/styles/tokens.css'), 'utf8');
    const backgrounds: Record<string, Record<string, string>> = { light: {}, dark: {} };
    for (const [, dark, accent, rule] of tokens.matchAll(
      /(?:^|\n):root(\[data-theme='dark'\])?(?:\[data-accent-theme='([a-z0-9-]+)'\])?\s*\{([^}]+)\}/g,
    )) {
      const page = /--surface-page:\s*(#[a-f0-9]+)\s*;/i.exec(rule)?.[1];
      if (page) backgrounds[dark ? 'dark' : 'light'][accent ?? 'blossom'] = page;
    }
    const config = JSON.stringify({ defaultTheme: brand.defaultTheme, assetOrigin: brand.assetOrigin, backgrounds });
    return readFileSync(join(configRoot, 'public/theme-init.js'), 'utf8')
      .replace("'__MINGYU_THEME_CONFIG__'", () => config);
  };
  const renderManifest = (manifestPath: string) => {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
    return JSON.stringify({
      ...manifest,
      name: brand.appFullName,
      short_name: brand.appName,
      description: brand.description,
    }, null, 2) + '\n';
  };
  return {
    name: 'mingyu-brand-config',
    transformIndexHtml(html) {
      return html
        .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtmlText(brand.appName)}</title>`)
        .replace(/<meta name="apple-mobile-web-app-title" content="[^"]*">/,
          () => `<meta name="apple-mobile-web-app-title" content="${escapeHtmlAttribute(brand.appName)}">`)
        .replace(/<meta name="description" content="[^"]*">/,
          () => `<meta name="description" content="${escapeHtmlAttribute(brand.description)}">`);
    },
    configureServer(server) {
      server.middlewares.use('/theme-init.js', (request, response, next) => {
        if (!['GET', 'HEAD'].includes(request.method ?? '')) return next();
        response.setHeader('content-type', 'application/javascript; charset=utf-8');
        response.setHeader('cache-control', 'no-cache');
        response.end(request.method === 'HEAD' ? undefined : renderThemeInit());
      });
      server.middlewares.use('/manifest.webmanifest', (request, response, next) => {
        if (!['GET', 'HEAD'].includes(request.method ?? '')) return next();
        response.setHeader('content-type', 'application/manifest+json; charset=utf-8');
        response.end(request.method === 'HEAD' ? undefined : renderManifest(join(configRoot, 'public/manifest.webmanifest')));
      });
    },
    writeBundle(outputOptions) {
      const outDir = outputOptions.dir ?? join(configRoot, 'dist');
      const manifestPath = join(outDir, 'manifest.webmanifest');
      writeFileSync(manifestPath, renderManifest(join(configRoot, 'public/manifest.webmanifest')), 'utf8');
      writeFileSync(join(outDir, 'theme-init.js'), renderThemeInit(), 'utf8');
    },
  };
}

function localDevAssetPreviewPlugin(localAssetDir?: string): Plugin {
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

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, configRoot, 'VITE_');
  const brand = resolveBrandConfig(env);
  const localAssetDir = env.VITE_LOCAL_ASSET_DIR;
  return {
    plugins: [
      zodLocalesPlugin(),
      browserZodPlugin(),
      react(),
      tailwindcss(),
      brandConfigHtmlPlugin(brand),
      localDevAssetPreviewPlugin(localAssetDir),
      characterAssets,
      asteroidData,
      qizhengPeriodData,
      staticDataPlugin,
      aiConnectArtifactsPlugin(brand),
      swVersionStampPlugin(),
    ],
    define: {
      __MINGYU_BROWSER_ASSETS__: 'true',
      __MINGYU_WORKER_ASSETS__: 'false',
      __MINGYU_BRAND_CONFIG__: JSON.stringify(brand),
      __MINGYU_LOCAL_ZIWEI_CARDS__: JSON.stringify(listLocalZiweiCardAssets(configRoot)),
    },
    worker: { format: 'es', plugins: () => [zodLocalesPlugin({ requireMatch: false }), browserZodPlugin(false)] },
    build: {
      outDir: 'dist',
      manifest: true,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) {
              return 'vendor-react';
            }
            if (id.includes('/@radix-ui/') || id.includes('/lucide-react/')) {
              return 'vendor-ui';
            }
            if (id.includes('/astronomy-engine/')) return 'vendor-astronomy-engine';
            if (id.includes('/caelus/')) return 'vendor-caelus';
            if (id.includes('/tyme4ts/')) {
              return 'vendor-tyme';
            }
            if (id.includes('/zod/')) {
              return 'vendor-zod';
            }
            return 'vendor-misc';
          },
        },
      },
    },
  };
});
