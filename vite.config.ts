import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { aiConnectArtifactsPlugin } from './build/api-docs';
import { listLocalZiweiCardAssets, localDevAssetPreviewPlugin, versionedAssetPlugins } from './build/assets';
import { brandConfigHtmlPlugin } from './build/brand';
import { browserZodPlugin, createWebChunking } from './build/chunking';
import { swVersionStampPlugin } from './build/offline-manifest';
import { zodLocalesPlugin } from './scripts/zod-locales-plugin.mjs';
import { buildSchoolIdentifiers } from './src/prompt/schools/identifiers';
import { resolveBrandConfig } from './src/brand-config';

const rootDir = dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, rootDir, 'VITE_');
  const brand = resolveBrandConfig(env);
  const { plugin: webChunkGraphPlugin, codeSplitting } = createWebChunking();
  return {
    plugins: [
      zodLocalesPlugin(),
      browserZodPlugin(),
      webChunkGraphPlugin,
      react(),
      tailwindcss(),
      brandConfigHtmlPlugin(rootDir, brand),
      localDevAssetPreviewPlugin(env.VITE_LOCAL_ASSET_DIR),
      ...versionedAssetPlugins(rootDir),
      aiConnectArtifactsPlugin(rootDir, brand),
      swVersionStampPlugin(rootDir, brand.assetOrigin),
    ],
    define: {
      __MINGYU_BROWSER_ASSETS__: 'true',
      __MINGYU_SCHOOL_IDS__: JSON.stringify(buildSchoolIdentifiers()),
      __MINGYU_WORKER_ASSETS__: 'false',
      __MINGYU_BRAND_CONFIG__: JSON.stringify(brand),
      __MINGYU_LOCAL_ZIWEI_CARDS__: JSON.stringify(listLocalZiweiCardAssets(rootDir)),
    },
    worker: { format: 'es', plugins: () => [zodLocalesPlugin({ requireMatch: false }), browserZodPlugin(false)] },
    build: {
      outDir: 'dist',
      manifest: true,
      rolldownOptions: { output: { codeSplitting } },
    },
  };
});
