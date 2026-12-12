import { calculate } from '../src/core';
import { methodIds, type Method } from '../src/schemas/index';
import { webExamples } from '../src/web/web-examples';
import { distillPromptForUser } from '../src/prompt/prompt-profile';
import { execFileSync } from 'node:child_process';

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
  console.log(`Static Benchmark (48 methods): avgStd=${avgStd}, avgBrief=${avgBrief}, brief>2500=${over2500Brief.length}`);
  if (over2500Brief.length) {
    console.log('Remaining brief > 2500:', over2500Brief);
  }
}

async function runLiveCodexCheck(limit = 2) {
  const codexBin = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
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

const isLive = process.argv.includes('--live');
(async () => {
  await runStaticBenchmark();
  if (isLive) await runLiveCodexCheck(3);
})();
