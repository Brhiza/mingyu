import { readFileSync } from 'node:fs';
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
const entryClosureCache = new WeakMap<ManualChunkMeta['getModuleInfo'], Set<string>>();

function readSourceCode(modId: string, info: ManualChunkModuleInfo & { code?: string | null }): string | null {
  if (typeof info.code === 'string') return info.code;
  const cleanId = modId.split('?')[0]!;
  if (!cleanId || cleanId.startsWith('\0')) return null;
  try {
    return readFileSync(cleanId, 'utf8');
  } catch {
    return null;
  }
}

function collectLucideNamedImportsFromCode(code: string): string[] | null {
  const names: string[] = [];
  const re = /(?:^|\n)\s*(import|export)\s+(?:type\s+)?([^;]*?)\s+from\s+['"]lucide-react['"]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(code)) !== null) {
    const kind = match[1]!;
    const clause = match[2]!.trim();
    if (clause.startsWith('*') || clause.startsWith('type ')) continue;
    const braceStart = clause.indexOf('{');
    const braceEnd = clause.lastIndexOf('}');
    if (braceStart < 0 || braceEnd < braceStart) continue;
    const inner = clause.slice(braceStart + 1, braceEnd);
    for (const part of inner.split(',')) {
      const cleaned = part.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '').trim();
      if (!cleaned || /^type\s+/.test(cleaned)) continue;
      const pieces = cleaned.split(/\s+as\s+/);
      const imported = (kind === 'import' ? pieces[0] : pieces[0])?.trim();
      if (imported) names.push(imported);
    }
  }
  return names;
}

function collectEntryStaticClosure(meta: ManualChunkMeta): Set<string> {
  const cached = entryClosureCache.get(meta.getModuleInfo);
  if (cached) return cached;
  const allIds = meta.getModuleIds ? [...meta.getModuleIds()] : [];
  const visited = new Set<string>();
  const stack = allIds.filter((modId) => meta.getModuleInfo(modId)?.isEntry);
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (visited.has(current)) continue;
    visited.add(current);
    const info = meta.getModuleInfo(current);
    if (!info) continue;
    for (const dep of info.importedIds) {
      if (!visited.has(dep)) stack.push(dep);
    }
  }
  entryClosureCache.set(meta.getModuleInfo, visited);
  return visited;
}

function safeAstBody(info: ManualChunkModuleInfo): AstNode[] | null {
  try {
    return astBody(info.ast);
  } catch {
    return null;
  }
}

function collectBarrelExportMap(barrelId: string, info: ManualChunkModuleInfo & { code?: string | null }): Map<string, string> | null {
  const map = new Map<string, string>();
  const barrelBody = safeAstBody(info);
  if (barrelBody) {
    for (const node of barrelBody) {
      if (node.type !== 'ExportNamedDeclaration' || typeof node.source?.value !== 'string') continue;
      if (!node.source.value.startsWith('./icons/') || !node.source.value.endsWith('.mjs')) continue;
      const suffix = `${LUCIDE_ICON_SEGMENT}${node.source.value.slice('./icons/'.length)}`;
      for (const spec of node.specifiers ?? []) {
        const exported = identifierName(spec.exported);
        if (exported) map.set(exported, suffix);
      }
    }
    return map;
  }
  const code = readSourceCode(barrelId, info);
  if (!code) return null;
  const re = /export\s*\{([^}]+)\}\s*from\s*['"](\.\/icons\/[^'"]+\.mjs)['"]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(code)) !== null) {
    const suffix = `${LUCIDE_ICON_SEGMENT}${match[2]!.slice('./icons/'.length)}`;
    for (const part of match[1]!.split(',')) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const pieces = cleaned.split(/\s+as\s+/);
      const exported = (pieces[1] ?? pieces[0])?.trim();
      if (exported) map.set(exported, suffix);
    }
  }
  return map.size > 0 ? map : null;
}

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
  const barrelInfo = barrelId ? (meta.getModuleInfo(barrelId) as (ManualChunkModuleInfo & { code?: string | null }) | null) : null;
  const exportToIconSuffix = barrelId && barrelInfo ? collectBarrelExportMap(barrelId, barrelInfo) : null;
  if (!barrelId || !exportToIconSuffix) {
    lazyIconCache.set(meta.getModuleInfo, null);
    return null;
  }
  // Walk static imports from all entry modules (excluding the barrel itself).
  const visited = new Set<string>();
  const stack = allIds.filter((modId) => meta.getModuleInfo(modId)?.isEntry);
  const entryUsedIconSuffixes = new Set<string>();
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (visited.has(current) || current === barrelId) continue;
    visited.add(current);
    const info = meta.getModuleInfo(current) as (ManualChunkModuleInfo & { code?: string | null }) | null;
    if (!info) continue;
    if (info.importedIds.includes(barrelId)) {
      const body = safeAstBody(info);
      if (body) {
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
      } else {
        const code = readSourceCode(current, info);
        const names = code ? collectLucideNamedImportsFromCode(code) : null;
        if (!names) {
          lazyIconCache.set(meta.getModuleInfo, null);
          return null;
        }
        for (const name of names) {
          const suffix = exportToIconSuffix.get(name);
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

/** Vite 8 / Rolldown 分块策略：在 buildEnd 采集真实模块图与入口 lucide 图标集合，规避 codeSplitting 回调缺 getModuleIds 的限制。 */
export function createWebChunking(): { plugin: Plugin; codeSplitting: Record<string, unknown> } {
  let entryStaticIds = new Set<string>();
  let entryUsedIconSuffixes: Set<string> | null = null;
  const isReactRuntime = (normalized: string) =>
    normalized.includes('/node_modules/react/') ||
    normalized.includes('/node_modules/react-dom/') ||
    normalized.includes('/node_modules/scheduler/') ||
    LUCIDE_RUNTIME_PATTERN.test(normalized);
  const isVendor = (normalized: string) =>
    isReactRuntime(normalized) ||
    normalized.includes('/node_modules/astronomy-engine/') ||
    normalized.includes('/node_modules/caelus/') ||
    normalized.includes('/node_modules/tyme4ts/') ||
    normalized.includes('/node_modules/zod/');
  const plugin: Plugin = {
    name: 'mingyu-web-chunk-graph',
    apply: 'build',
    buildEnd() {
      const meta: ManualChunkMeta = {
        getModuleInfo: (id) => this.getModuleInfo(id),
        getModuleIds: () => this.getModuleIds(),
      };
      entryUsedIconSuffixes = collectEntryUsedLucideIconPaths(meta);
      const closure = collectEntryStaticClosure(meta);
      const filtered = new Set<string>();
      for (const id of closure) {
        const normalized = normalizePath(id);
        if (this.getModuleInfo(id)?.isEntry) continue;
        if (normalized.endsWith('.css') || normalized.startsWith('\0')) continue;
        if (isVendor(normalized)) continue;
        if (normalized.endsWith(LUCIDE_BARREL_SUFFIX)) continue;
        if (normalized.includes(LUCIDE_ICON_SEGMENT) && normalized.endsWith('.mjs')) continue;
        filtered.add(id);
      }
      entryStaticIds = filtered;
    },
  };
  const codeSplitting = {
    includeDependenciesRecursively: false,
    groups: [
      {
        name: 'vendor-react',
        priority: 40,
        test: (id: string) => isReactRuntime(normalizePath(id)),
      },
      { name: 'vendor-astronomy-engine', priority: 40, test: /[\\/]node_modules[\\/]astronomy-engine[\\/]/ },
      { name: 'vendor-caelus', priority: 40, test: /[\\/]node_modules[\\/]caelus[\\/]/ },
      { name: 'vendor-tyme', priority: 40, test: /[\\/]node_modules[\\/]tyme4ts[\\/]/ },
      { name: 'vendor-zod', priority: 40, test: /[\\/]node_modules[\\/]zod[\\/]/ },
      {
        name: 'vendor-icons-lazy',
        priority: 30,
        test: (id: string) => {
          if (!entryUsedIconSuffixes) return false;
          const n = normalizePath(id);
          if (!n.includes('node_modules') || !n.includes(LUCIDE_ICON_SEGMENT) || !n.endsWith('.mjs')) return false;
          return !entryUsedIconSuffixes.has(n.slice(n.indexOf(LUCIDE_ICON_SEGMENT)));
        },
      },
      {
        name: 'home-shell',
        priority: 10,
        test: (id: string) => {
          if (entryStaticIds.has(id)) return true;
          if (!entryUsedIconSuffixes) return false;
          const n = normalizePath(id);
          if (!n.includes('node_modules') || !n.includes(LUCIDE_ICON_SEGMENT) || !n.endsWith('.mjs')) return false;
          return entryUsedIconSuffixes.has(n.slice(n.indexOf(LUCIDE_ICON_SEGMENT)));
        },
      },
    ],
  };
  return { plugin, codeSplitting };
}
