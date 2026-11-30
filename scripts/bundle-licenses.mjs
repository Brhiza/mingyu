import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const licenseFiles = [
  ['LICENSE', 'LICENSE'],
  ['licenses/astrology-data-LICENSE', 'src/systems/astrology/data/LICENSE'],
  ['licenses/CAELUS-LICENSE', 'src/systems/astronomy/CAELUS-LICENSE'],
];

/** @param {string} rootDir */
export function bundleLicenseEntries(rootDir) {
  return licenseFiles.map(([name, source]) => ({ name, data: readFileSync(join(rootDir, source)) }));
}

/**
 * @param {string} rootDir
 * @returns {import('vite').Plugin}
 */
export function cliLicensePlugin(rootDir) {
  const notices = bundleLicenseEntries(rootDir)
    .map(({ name, data }) => `${name}\n\n${data.toString('utf8').trimEnd()}`);
  const banner = `/*!\n${notices.join('\n\n')}\n*/\n`;
  return {
    name: 'mingyu-cli-licenses',
    generateBundle(_options, bundle) {
      // Prepend after Vite minifies the CLI so the license stays at the top.
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === 'chunk' && chunk.isEntry) chunk.code = banner + chunk.code;
      }
    },
  };
}
