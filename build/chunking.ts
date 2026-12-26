import { fileURLToPath } from 'node:url';
import { normalizePath, type Plugin } from 'vite';

export function browserZodPlugin(requireMatch = true): Plugin {
  const localesUrl = import.meta.resolve('zod/v4/locales');
  const coreEntry = normalizePath(fileURLToPath(new URL('../core/core.js', localesUrl)));
  let matched = false;
  return {
    name: 'mingyu-browser-zod',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      // Enforced CSP blocks Zod's Function constructor probe.
      if (normalizePath(id) === coreEntry) {
        matched = true;
        return `${code}\nconfig({ jitless: true });\n`;
      }
      return undefined;
    },
    buildEnd() {
      const hasZod = [...this.getModuleIds()].some((id) => normalizePath(id).includes('/zod/'));
      if (!matched && (requireMatch || hasZod)) {
        this.error(`未能命中 Zod 核心入口 (${coreEntry})，无法注入 jitless: true。`);
      }
    },
  };
}

export function webManualChunks(id: string): string | undefined {
  if (!id.includes('node_modules')) return undefined;
  if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) return 'vendor-react';
  if (id.includes('/astronomy-engine/')) return 'vendor-astronomy-engine';
  if (id.includes('/caelus/')) return 'vendor-caelus';
  if (id.includes('/tyme4ts/')) return 'vendor-tyme';
  if (id.includes('/zod/')) return 'vendor-zod';
  // Let Rollup share UI modules based on their actual entry points.
  return undefined;
}
