import { mcpAjvStubPlugin } from './scripts/mcp-ajv-stub-plugin.mjs';
import { zodLocalesPlugin } from './scripts/zod-locales-plugin.mjs';
import { defineConfig } from 'vite';
import { bundleLicensePlugin } from './scripts/bundle-licenses.mjs';

export default defineConfig({
  publicDir: false,
  define: { __MINGYU_BROWSER_ASSETS__: 'false', __MINGYU_WORKER_ASSETS__: 'false' },
  ssr: { target: 'node', noExternal: true },
  plugins: [zodLocalesPlugin(), mcpAjvStubPlugin(), bundleLicensePlugin(import.meta.dirname, 'mcp')],
  build: {
    ssr: 'src/mcp-stdio.ts',
    outDir: 'dist-mcp',
    target: 'node22',
    manifest: true,
    rolldownOptions: { output: { entryFileNames: 'server.mjs', chunkFileNames: 'chunks/[name]-[hash].mjs' } },
  },
});
