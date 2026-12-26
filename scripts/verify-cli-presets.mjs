import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLI_PRESETS = {
  bazi: ['bazi', 'bazi-synastry', 'bazi-reverse'],
  ziwei: ['ziwei', 'ziwei-synastry'],
  'bazi-ziwei': ['bazi', 'bazi-synastry', 'bazi-reverse', 'ziwei', 'ziwei-synastry', 'bazi-ziwei'],
  divination: ['liuyao', 'meihua', 'qimen', 'liuren', 'xiaoliuren', 'jinkoujue', 'tarot', 'lenormand'],
  fengshui: ['bazhai', 'xuankong', 'residential', 'almanac'],
  astrology: ['astrolabe', 'astrolabe-synastry', 'astrolabe-range', 'qizheng', 'qizheng-range'],
};

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isDirectRun) {
  const scriptsDir = import.meta.dirname;
  const buildVariantScript = join(scriptsDir, 'build-cli-variant.mjs');
  const smokeBaziScript = join(scriptsDir, 'smoke-bazi-cli.mjs');
  const outDir = mkdtempSync(join(tmpdir(), 'mingyu-cli-presets-'));
  const cleanEnv = { ...process.env, NODE_PATH: '', NODE_OPTIONS: '', ENABLED_METHODS: '' };

  try {
    const entries = Object.entries(CLI_PRESETS);
    for (const [preset, expected] of entries) {
      execFileSync(
        process.execPath,
        [buildVariantScript, `--preset=${preset}`, '--out-dir', outDir],
        { stdio: 'inherit', timeout: 180_000 },
      );
      const bundlePath = join(outDir, `mingyu-${preset}.mjs`);
      if (preset === 'bazi') {
        execFileSync(process.execPath, [smokeBaziScript, bundlePath], {
          stdio: 'inherit',
          timeout: 60_000,
          env: cleanEnv,
        });
      } else {
        const out = JSON.parse(
          execFileSync(process.execPath, [bundlePath, 'methods'], {
            encoding: 'utf8',
            timeout: 15_000,
            env: cleanEnv,
          }),
        );
        assert.deepEqual(out.methods, expected, `${preset} 预设方法列表不匹配`);
      }
    }
    console.log(`全部 ${entries.length} 个 CLI 裁剪预设均通过构建与 methods 断言（含八字冒烟验证）。`);
  } finally {
    rmSync(outDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
