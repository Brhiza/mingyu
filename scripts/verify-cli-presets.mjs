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

const PRESET_SMOKE = {
  ziwei: {
    method: 'ziwei',
    input: { birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 }, gender: 'male', question: '事业走势如何？' },
    rejected: 'bazi',
  },
  'bazi-ziwei': {
    method: 'bazi-ziwei',
    input: { birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 }, gender: 'male', question: '事业走势如何？' },
    rejected: 'tarot',
  },
  divination: {
    method: 'tarot',
    input: { question: '这次合作能成吗？', currentTime: '2026-06-15T04:00:00Z' },
    rejected: 'bazi',
  },
  fengshui: {
    method: 'bazhai',
    input: { question: '这套房子坐北朝南如何？', person: { kind: 'gua', mingGua: '坎' }, house: { kind: 'mountain', sitMountain: '子' } },
    rejected: 'tarot',
  },
  astrology: {
    method: 'astrolabe',
    input: { birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 }, question: '本命盘要点是什么？' },
    rejected: 'bazi',
  },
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
        const smoke = PRESET_SMOKE[preset];
        const calc = JSON.parse(
          execFileSync(process.execPath, [bundlePath, 'calculate', smoke.method, '--input', JSON.stringify(smoke.input)], {
            encoding: 'utf8',
            timeout: 30_000,
            env: cleanEnv,
          }),
        );
        assert.equal(calc.method, smoke.method, `${preset} 预设计算 ${smoke.method} 失败`);
        assert.ok(calc.prompt?.text?.length > 0, `${preset} 预设提示词为空`);
        let rejected = false;
        try {
          execFileSync(process.execPath, [bundlePath, 'calculate', smoke.rejected, '--input', '{}'], {
            encoding: 'utf8',
            timeout: 15_000,
            env: cleanEnv,
            stdio: 'pipe',
          });
        } catch {
          rejected = true;
        }
        assert.equal(rejected, true, `${preset} 预设未拒收已裁剪方法 ${smoke.rejected}`);
      }
    }
    console.log(`全部 ${entries.length} 个 CLI 裁剪预设均通过构建、methods 与 calculate/裁剪拒收冒烟验证。`);
  } finally {
    rmSync(outDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
