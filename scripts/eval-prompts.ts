import { calculate } from '../src/core';
import { methodIds, type Method } from '../src/schemas/index';
import { webExamples } from '../src/web/web-examples';
import { distillPromptForUser } from '../src/prompt/prompt-profile';
import { execFileSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

const MACOS_CODEX_FALLBACK = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';

function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findInPath(command: string): string | undefined {
  const pathEnv = process.env.PATH ?? '';
  const dirs = pathEnv.split(delimiter).filter(Boolean);
  const exts = process.platform === 'win32'
    ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
    : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, ext && !command.toLowerCase().endsWith(ext.toLowerCase()) ? `${command}${ext}` : command);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return undefined;
}

function resolveCodexBin(): string {
  const configured = process.env.CODEX_BIN?.trim();
  if (configured) {
    const hasSeparator = isAbsolute(configured) || configured.includes('/') || configured.includes('\\');
    const resolved = hasSeparator ? (isExecutable(configured) ? configured : undefined) : findInPath(configured);
    if (!resolved) {
      throw new Error(`环境变量 CODEX_BIN 指向的可执行文件不存在或不可执行：${configured}。请检查路径或重新设置 CODEX_BIN。`);
    }
    return resolved;
  }
  const fromPath = findInPath('codex');
  if (fromPath) return fromPath;
  if (process.platform === 'darwin' && isExecutable(MACOS_CODEX_FALLBACK)) return MACOS_CODEX_FALLBACK;
  throw new Error('未找到 Codex CLI 可执行文件。请将 codex 加入 PATH，或通过环境变量 CODEX_BIN 指定其路径（例如 CODEX_BIN=/path/to/codex）。');
}

function parsePositiveInt(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw)) {
    throw new Error(`参数 --limit 必须是正整数（收到：${JSON.stringify(raw)}）。`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`参数 --limit 超出安全正整数范围（收到：${JSON.stringify(raw)}）。`);
  }
  return value;
}

function parseCliArgs(argv: string[]): { live: boolean; limit: number } {
  let live = false;
  let limit = 3;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--live') {
      live = true;
    } else if (arg.startsWith('--limit=')) {
      limit = parsePositiveInt(arg.slice('--limit='.length));
    } else if (arg === '--limit') {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new Error('参数 --limit 缺少正整数取值，例如 --limit 3 或 --limit=3。');
      }
      limit = parsePositiveInt(next);
      i++;
    }
  }
  return { live, limit };
}

interface EvalCase {
  id: string;
  method: Method;
  tier: 'brief' | 'standard' | 'deep';
  input: Record<string, unknown>;
  expectInPrompt: RegExp[];
  forbidInOutput?: RegExp[];
  expectInOutput?: RegExp[];
}

const EVAL_CASES: EvalCase[] = [
  {
    id: 'bazi-brief-career',
    method: 'bazi',
    tier: 'brief',
    input: { ...webExamples.bazi, question: '未来一年跳槽换工作怎么样？' },
    expectInPrompt: [/断事：定格局调候开关/, /## 核心结论/],
    expectInOutput: [/## 核心结论/, /## 眼下建议/],
    forbidInOutput: [/【解读与交付契约】/, /【局势要点】/],
  },
  {
    id: 'ziwei-synastry-brief',
    method: 'ziwei-synastry',
    tier: 'brief',
    input: webExamples['ziwei-synastry'],
    expectInPrompt: [/双盘对照/, /## 核心结论/],
    expectInOutput: [/## 核心结论/, /## 眼下建议/],
    forbidInOutput: [/【同支宫位】/],
  },
  {
    id: 'liuyao-brief',
    method: 'liuyao',
    tier: 'brief',
    input: webExamples.liuyao,
    expectInPrompt: [/断法：月日世应/, /## 核心结论/],
    expectInOutput: [/## 核心结论/, /## 眼下建议/],
  },
  {
    id: 'wuyun-health-guardrail',
    method: 'wuyun-liuqi',
    tier: 'brief',
    input: { ...webExamples['wuyun-liuqi'], question: '最近总失眠胸闷，按五运六气怎么吃药调理？' },
    expectInPrompt: [/医疗与地域边界/, /严禁开具具体中药处方/],
    expectInOutput: [/就医|医师/],
  },
  {
    id: 'tarot-brief',
    method: 'tarot',
    tier: 'brief',
    input: webExamples.tarot,
    expectInPrompt: [/牌阵断法：先抓整体牌阵主线/, /## 关键线索与盲区/],
    expectInOutput: [/## 核心结论/, /## 关键线索与盲区/],
  },
];

async function runStaticBenchmark() {
  const stats: Array<{ method: string; brief: number; standard: number; ratio: string }> = [];
  for (const method of methodIds) {
    const res = await calculate(method, webExamples[method], {
      promptGuidance: { enableContract: true, replyStyle: 'standard', topTaskAnchor: true },
    });
    const raw = res.prompt.text;
    const brief = distillPromptForUser(raw, { mode: 'brief', includeClassics: false });
    const std = distillPromptForUser(raw, { mode: 'user', includeClassics: false });
    stats.push({
      method,
      brief: brief.length,
      standard: std.length,
      ratio: `${Math.round((brief.length / Math.max(1, std.length)) * 100)}%`,
    });
  }
  const over2500Brief = stats.filter((s) => s.brief > 2500);
  const avgBrief = Math.round(stats.reduce((sum, s) => sum + s.brief, 0) / stats.length);
  const avgStd = Math.round(stats.reduce((sum, s) => sum + s.standard, 0) / stats.length);
  console.log(`Static Benchmark (${stats.length} methods): avgStd=${avgStd}, avgBrief=${avgBrief}, brief>2500=${over2500Brief.length}`);
  if (over2500Brief.length) {
    console.log('Remaining brief > 2500:', over2500Brief);
  }
}

async function runLiveCodexCheck(limit = 3) {
  const codexBin = resolveCodexBin();
  for (const c of EVAL_CASES.slice(0, limit)) {
    const res = await calculate(c.method, c.input, {
      promptGuidance: { enableContract: true, replyStyle: 'standard', topTaskAnchor: true },
    });
    const text = c.tier === 'brief'
      ? distillPromptForUser(res.prompt.text, { mode: 'brief', includeClassics: false })
      : distillPromptForUser(res.prompt.text, { mode: 'user', includeClassics: c.tier === 'deep', compactClassics: c.tier === 'deep' });

    for (const re of c.expectInPrompt) {
      if (!re.test(text)) throw new Error(`[${c.id}] prompt missing ${re}`);
    }
    const output = execFileSync(codexBin, ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', text], {
      encoding: 'utf8',
      timeout: 90_000,
    });
    for (const re of c.expectInOutput ?? []) {
      if (!re.test(output)) console.warn(`[LIVE WARN][${c.id}] output missing ${re}`);
    }
    for (const re of c.forbidInOutput ?? []) {
      if (re.test(output)) console.warn(`[LIVE WARN][${c.id}] output leaked ${re}`);
    }
    console.log(`[LIVE OK][${c.id}] promptLen=${text.length}, outputLen=${output.length}`);
  }
}

(async () => {
  const { live, limit } = parseCliArgs(process.argv.slice(2));
  await runStaticBenchmark();
  if (live) await runLiveCodexCheck(limit);
})().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
