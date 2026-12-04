import { zodLocalesPlugin } from './scripts/zod-locales-plugin.mjs';
import { defineConfig } from 'vite';
import { bundleLicensePlugin } from './scripts/bundle-licenses.mjs';

export default defineConfig({
  publicDir: false,
  define: { __MINGYU_BROWSER_ASSETS__: 'false', __MINGYU_WORKER_ASSETS__: 'false' },
  ssr: { target: 'node', noExternal: true },
  plugins: [zodLocalesPlugin(), bundleLicensePlugin(import.meta.dirname, 'cli')],
  build: {
    ssr: 'src/cli.ts',
    outDir: 'dist-cli',
    target: 'node22',
    minify: 'esbuild',
    rollupOptions: {
      output: {
        entryFileNames: 'mingyu.mjs',
        inlineDynamicImports: true,
      },
    },
  },
});
