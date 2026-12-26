import { fileURLToPath } from 'node:url';
import { normalizePath } from 'vite';

const entry = normalizePath(fileURLToPath(import.meta.resolve('zod/v4/locales')));
const stub = normalizePath(fileURLToPath(new URL('./stubs/zod-locales.ts', import.meta.url)));

/** @returns {import('vite').Plugin} */
export function zodLocalesPlugin({ requireMatch = true } = {}) {
  let matched = false;
  return {
    name: 'mingyu-zod-locales',
    apply: 'build',
    enforce: 'pre',
    load(id) {
      if (normalizePath(id) === entry) {
        matched = true;
        return `export * from ${JSON.stringify(stub)};`;
      }
    },
    buildEnd() {
      const hasZod = [...this.getModuleIds()].some((id) => normalizePath(id).includes('/zod/'));
      if (!matched && (requireMatch || hasZod)) {
        this.error(`未能命中 Zod 语种入口 (${entry})，请检查 Zod 内部路径。`);
      }
    },
  };
}
