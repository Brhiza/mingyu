import { fileURLToPath } from 'node:url';
import { defineConfig, normalizePath } from 'vite';
import { bundleLicenseEntries } from './scripts/bundle-licenses.mjs';

const zodLocalesEntry = normalizePath(fileURLToPath(import.meta.resolve('zod/v4/locales')));
const zodLocalesStub = normalizePath(fileURLToPath(new URL('./scripts/stubs/zod-locales.ts', import.meta.url)));

export default defineConfig({
  publicDir: false,
  define: { __MINGYU_BROWSER_ASSETS__: 'false', __MINGYU_WORKER_ASSETS__: 'false' },
  ssr: { target: 'node', noExternal: true },
  plugins: [{
    name: 'mingyu-mcp-zod-locales',
    apply: 'build',
    enforce: 'pre',
    load(id) {
      if (id === zodLocalesEntry) return `export * from ${JSON.stringify(zodLocalesStub)};`;
    },
  }, {
    name: 'mingyu-mcp-licenses',
    generateBundle() {
      for (const { name, data } of bundleLicenseEntries(import.meta.dirname)) {
        this.emitFile({ type: 'asset', fileName: name, source: data });
      }
    },
  }],
  build: {
    ssr: 'src/mcp-stdio.ts',
    outDir: 'dist-mcp',
    target: 'node20',
    manifest: true,
    rollupOptions: { output: { entryFileNames: 'server.mjs', chunkFileNames: 'chunks/[name]-[hash].mjs' } },
  },
});
