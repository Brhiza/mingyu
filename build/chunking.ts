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

interface AstNode {
  type?: string;
  source?: { value?: unknown };
  specifiers?: Array<{
    type?: string;
    imported?: { name?: string; value?: unknown };
    local?: { name?: string; value?: unknown };
    exported?: { name?: string; value?: unknown };
  }>;
}

interface ManualChunkModuleInfo {
  isEntry: boolean;
  importers: readonly string[];
  importedIds: readonly string[];
  ast?: unknown;
}

interface ManualChunkMeta {
  getModuleInfo: (id: string) => ManualChunkModuleInfo | null;
  getModuleIds?: () => IterableIterator<string>;
}

const LUCIDE_ICON_SEGMENT = '/lucide-react/dist/esm/icons/';
const LUCIDE_BARREL_SUFFIX = '/lucide-react/dist/esm/lucide-react.mjs';
const LUCIDE_RUNTIME_PATTERN = /\/lucide-react\/dist\/esm\/(?:createLucideIcon|Icon|context)\.mjs$|\/lucide-react\/dist\/esm\/shared\//;
const lazyIconCache = new WeakMap<ManualChunkMeta['getModuleInfo'], Set<string> | null>();

function astBody(ast: unknown): AstNode[] | null {
  const body = (ast as { body?: unknown } | null | undefined)?.body;
  return Array.isArray(body) ? (body as AstNode[]) : null;
}

function identifierName(node: { name?: string; value?: unknown } | undefined): string | null {
  if (!node) return null;
  if (typeof node.name === 'string') return node.name;
  if (typeof node.value === 'string') return node.value;
  return null;
}

function collectEntryUsedLucideIconPaths(meta: ManualChunkMeta): Set<string> | null {
  const cached = lazyIconCache.get(meta.getModuleInfo);
  if (cached !== undefined) return cached;
  const allIds = meta.getModuleIds ? [...meta.getModuleIds()] : [];
  if (allIds.length === 0) {
    lazyIconCache.set(meta.getModuleInfo, null);
    return null;
  }
  const barrelId = allIds.find((modId) => normalizePath(modId).endsWith(LUCIDE_BARREL_SUFFIX));
  const barrelBody = barrelId ? astBody(meta.getModuleInfo(barrelId)?.ast) : null;
  if (!barrelId || !barrelBody) {
    lazyIconCache.set(meta.getModuleInfo, null);
    return null;
  }
  // Map exported symbol name -> normalized icon file suffix (e.g. '/icons/arrow-left.mjs')
  const exportToIconSuffix = new Map<string, string>();
  for (const node of barrelBody) {
    if (node.type !== 'ExportNamedDeclaration' || typeof node.source?.value !== 'string') continue;
    if (!node.source.value.startsWith('./icons/') || !node.source.value.endsWith('.mjs')) continue;
    const suffix = `${LUCIDE_ICON_SEGMENT}${node.source.value.slice('./icons/'.length)}`;
    for (const spec of node.specifiers ?? []) {
      const exported = identifierName(spec.exported);
      if (exported) exportToIconSuffix.set(exported, suffix);
    }
  }
  // Walk static imports from all entry modules (excluding the barrel itself).
  const visited = new Set<string>();
  const stack = allIds.filter((modId) => meta.getModuleInfo(modId)?.isEntry);
  const entryUsedIconSuffixes = new Set<string>();
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (visited.has(current) || current === barrelId) continue;
    visited.add(current);
    const info = meta.getModuleInfo(current);
    if (!info) continue;
    if (info.importedIds.includes(barrelId)) {
      const body = astBody(info.ast);
      if (!body) {
        lazyIconCache.set(meta.getModuleInfo, null);
        return null;
      }
      for (const node of body) {
        if (node.source?.value !== 'lucide-react') continue;
        if (node.type === 'ExportAllDeclaration') {
          lazyIconCache.set(meta.getModuleInfo, null);
          return null;
        }
        if (node.type !== 'ImportDeclaration' && node.type !== 'ExportNamedDeclaration') continue;
        for (const spec of node.specifiers ?? []) {
          if (spec.type === 'ImportNamespaceSpecifier') {
            lazyIconCache.set(meta.getModuleInfo, null);
            return null;
          }
          const name = node.type === 'ImportDeclaration'
            ? identifierName(spec.imported)
            : identifierName(spec.local);
          const suffix = name ? exportToIconSuffix.get(name) : undefined;
          if (suffix) entryUsedIconSuffixes.add(suffix);
        }
      }
    }
    for (const dep of info.importedIds) {
      const normDep = normalizePath(dep);
      if (normDep.includes(LUCIDE_ICON_SEGMENT) && normDep.endsWith('.mjs')) {
        entryUsedIconSuffixes.add(normDep.slice(normDep.indexOf(LUCIDE_ICON_SEGMENT)));
        continue;
      }
      if (dep !== barrelId && !visited.has(dep)) stack.push(dep);
    }
  }
  lazyIconCache.set(meta.getModuleInfo, entryUsedIconSuffixes);
  return entryUsedIconSuffixes;
}

export function webManualChunks(id: string, meta?: ManualChunkMeta): string | undefined {
  const normalized = normalizePath(id);
  if (!normalized.includes('node_modules')) return undefined;
  if (normalized.includes('/react/') || normalized.includes('/react-dom/') || normalized.includes('/scheduler/')) return 'vendor-react';
  if (normalized.includes('/astronomy-engine/')) return 'vendor-astronomy-engine';
  if (normalized.includes('/caelus/')) return 'vendor-caelus';
  if (normalized.includes('/tyme4ts/')) return 'vendor-tyme';
  if (normalized.includes('/zod/')) return 'vendor-zod';
  // 将 lucide 小型运行时与 react 同块输出，避免 Rollup 额外拆出第 5 个首页共享 chunk 损耗 gzip 余量。
  if (LUCIDE_RUNTIME_PATTERN.test(normalized)) return 'vendor-react';
  // 仅合并确定未被入口静态引用的 lucide 图标碎片，防止膨胀首页静态闭包。
  if (meta?.getModuleInfo && normalized.includes(LUCIDE_ICON_SEGMENT) && normalized.endsWith('.mjs')) {
    const entryIcons = collectEntryUsedLucideIconPaths(meta);
    if (!entryIcons) return undefined;
    const suffix = normalized.slice(normalized.indexOf(LUCIDE_ICON_SEGMENT));
    return entryIcons.has(suffix) ? undefined : 'vendor-icons-lazy';
  }
  // Let Rollup share UI modules based on their actual entry points.
  return undefined;
}
