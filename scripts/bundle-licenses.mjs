import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const projectLicenses = [
  ['LICENSE', 'LICENSE'],
  ['licenses/astrology-data-LICENSE', 'src/systems/astrology/data/LICENSE'],
  ['licenses/CAELUS-LICENSE', 'src/systems/astronomy/CAELUS-LICENSE'],
];

// CLI and MCP both bundle SDK validation code. Skill ZIP ships the same CLI notices.
// Resolve transitive packages from their importers so this also works with pnpm.
const dependencies = [
  { name: 'zod' },
  { name: 'tyme4ts' },
  { name: 'astronomy-engine' },
  { name: 'caelus' }, // Covered by CAELUS-LICENSE above.
  { name: '@modelcontextprotocol/sdk', entry: '@modelcontextprotocol/sdk/types.js' },
  { name: 'ajv', from: '@modelcontextprotocol/sdk' },
  { name: 'ajv-formats', from: '@modelcontextprotocol/sdk' },
  { name: 'zod-to-json-schema', from: '@modelcontextprotocol/sdk' },
  { name: 'fast-deep-equal', from: 'ajv' },
  { name: 'fast-uri', from: 'ajv' },
  { name: 'json-schema-traverse', from: 'ajv' },
];

/** @param {string} id */
function packageRoot(id) {
  const path = id.replace(/^\0/, '').replaceAll('\\', '/');
  const start = path.lastIndexOf('/node_modules/');
  if (start === -1) return;
  const name = /^(?:@[^/]+\/)?[^/]+(?=\/)/.exec(path.slice(start + '/node_modules/'.length))?.[0];
  if (name) return path.slice(0, start + '/node_modules/'.length) + name;
}

/** @param {string} directory */
function astronomyEngineLicense(directory) {
  const licenseFile = join(directory, 'LICENSE');
  if (existsSync(licenseFile)) return readFileSync(licenseFile);
  // The published package embeds its full MIT notice in the source header.
  const source = readFileSync(join(directory, 'astronomy.js'), 'utf8');
  const notice = /^\/\*\*([\s\S]*?)\*\//.exec(source)?.[1];
  if (!notice?.includes('MIT License') || !notice.includes('Copyright') || !notice.includes('THE SOFTWARE IS PROVIDED')) {
    throw new Error('astronomy-engine 缺少完整 MIT 许可声明');
  }
  return Buffer.from(notice.trim().replace(/^@preserve\s*/, '').replace(/^ {4}/gm, '') + '\n');
}

/** @param {string} rootDir */
function collectLicenses(rootDir) {
  const entries = projectLicenses.map(([name, source]) => ({ name, data: readFileSync(join(rootDir, source)) }));
  const resolveEntry = createRequire(join(rootDir, 'package.json'));
  const resolved = new Map();
  const packageRoots = new Set();
  for (const { name, entry, from } of dependencies) {
    const requireFrom = from ? createRequire(resolved.get(from)) : resolveEntry;
    const entryPath = requireFrom.resolve(entry ?? name);
    const directory = packageRoot(entryPath);
    if (!directory) throw new Error(`无法定位第三方依赖 ${name} 的许可文件`);
    resolved.set(name, entryPath);
    packageRoots.add(directory);
    if (name === 'caelus') continue;
    const data = name === 'astronomy-engine' ? astronomyEngineLicense(directory) : readFileSync(join(directory, 'LICENSE'));
    entries.push({ name: `licenses/${name.replace(/^@/, '').replaceAll('/', '-')}-LICENSE`, data });
  }
  return { entries, packageRoots };
}

/** @param {string} rootDir */
export function bundleLicenseEntries(rootDir) {
  return collectLicenses(rootDir).entries;
}

/**
 * @param {string} rootDir
 * @param {'cli' | 'mcp'} target
 * @returns {import('vite').Plugin}
 */
export function bundleLicensePlugin(rootDir, target) {
  return {
    name: `mingyu-${target}-licenses`,
    generateBundle(_options, bundle) {
      const { entries, packageRoots } = collectLicenses(rootDir);
      const chunks = Object.values(bundle).filter((output) => output.type === 'chunk');
      for (const chunk of chunks) {
        for (const [id, module] of Object.entries(chunk.modules)) {
          const directory = packageRoot(id);
          if (module.renderedLength > 0 && directory && !packageRoots.has(directory)) {
            this.error(`已打包依赖缺少许可声明：${directory}`);
          }
        }
      }
      if (target === 'mcp') {
        for (const { name, data } of entries) this.emitFile({ type: 'asset', fileName: name, source: data });
      } else {
        const notices = entries.map(({ name, data }) => `${name}\n\n${data.toString('utf8').trimEnd()}`);
        const banner = `/*!\n${notices.join('\n\n')}\n*/\n`;
        // Prepend after Vite minifies the CLI so the notices stay at the top.
        for (const chunk of chunks) {
          if (chunk.isEntry) chunk.code = banner + chunk.code;
        }
      }
    },
  };
}
