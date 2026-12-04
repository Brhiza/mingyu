import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const qizhengPeriodDirectory = 'src/systems/qizheng/period-data';
const root = fileURLToPath(new URL('..', import.meta.url));
export const qizhengPeriodSpecs = Array.from({ length: 8 }, (_, i) => {
  const startYear = 1900 + i * 25;
  const endYear = i === 7 ? 2100 : startYear + 24;
  const fileName = `shard-${startYear}-${endYear}.json`;
  return { startYear, endYear, fileName, relativePath: join(qizhengPeriodDirectory, fileName) };
});

/** @param {string} rootDir */
export function qizhengPeriodAssets(rootDir) {
  const hash = createHash('sha256');
  /** @type {Record<string, Buffer>} */
  const files = {};
  for (const { fileName, relativePath } of qizhengPeriodSpecs) {
    const raw = readFileSync(join(rootDir, relativePath));
    hash.update(fileName).update('\0').update(raw);
    files[fileName] = raw;
  }
  const sha256 = Object.fromEntries(Object.entries(files).map(([name, raw]) => [name, createHash('sha256').update(raw).digest('hex')]));
  return { version: hash.digest('hex'), files, sha256 };
}

/** @param {string} rootDir */
export function checkedQizhengPeriodAssets(rootDir, write = false) {
  const assets = qizhengPeriodAssets(rootDir);
  const { version, files, sha256 } = assets;
  for (const { fileName, startYear, endYear } of qizhengPeriodSpecs) {
    const years = Object.keys(JSON.parse(files[fileName].toString('utf8')).years);
    if (years.length !== endYear - startYear + 1 || years.some((year, index) => year !== String(startYear + index))) {
      throw new Error(`七政周期分片年份不完整：${fileName}`);
    }
  }
  const versionPath = join(rootDir, qizhengPeriodDirectory, 'version.json');
  const manifest = `${JSON.stringify({ version, sha256 }, null, 2)}\n`;
  if (write) {
    writeFileSync(versionPath, manifest);
  } else if (readFileSync(versionPath, 'utf8') !== manifest) {
    throw new Error('七政周期清单与内容不一致；运行 node scripts/qizheng-period-version.mjs --write。');
  }
  return assets;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`七政周期版本：${checkedQizhengPeriodAssets(root, process.argv[2] === '--write').version}`);
}
