import { fileURLToPath } from 'node:url';
import { normalizePath } from 'vite';

const entry = normalizePath(fileURLToPath(import.meta.resolve('@modelcontextprotocol/sdk/validation/ajv')));
const stub = normalizePath(fileURLToPath(new URL('./stubs/mcp-ajv-validator.ts', import.meta.url)));
const sdkAjvSuffix = '/@modelcontextprotocol/sdk/dist/esm/validation/ajv-provider.js';

/** @returns {import('vite').Plugin} */
export function mcpAjvStubPlugin({ requireMatch = false } = {}) {
  let matched = false;
  return {
    name: 'mingyu-mcp-ajv-stub',
    apply: 'build',
    enforce: 'pre',
    load(id) {
      const normalized = normalizePath(id);
      if (normalized === entry || normalized.endsWith(sdkAjvSuffix)) {
        matched = true;
        return `export * from ${JSON.stringify(stub)};`;
      }
    },
    buildEnd() {
      const hasMcpSdk = [...this.getModuleIds()].some((id) =>
        normalizePath(id).includes('/@modelcontextprotocol/sdk/'),
      );
      if (!matched && (requireMatch || hasMcpSdk)) {
        this.error(`未能命中 MCP AJV 校验入口 (${entry})，请检查 @modelcontextprotocol/sdk 内部路径。`);
      }
    },
  };
}
