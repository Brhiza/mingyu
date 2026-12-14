import assert from 'node:assert/strict';
import { methodIds, type Method } from '../../src/method-meta';
import { runCli } from '../../src/cli-runner';
import { workerPost } from './worker';

// 日常覆盖随机与无流派入口、即时分型、双流派、牌阵、合盘、省略秒和分页。
export const deliveryMethods: readonly Method[] = process.env.MINGYU_FULL_DELIVERY === '1'
  ? methodIds
  : [
      'random-divination', 'calendar', 'character-query', 'bazi-reverse',
      'instant', 'bazi-ziwei', 'bazi', 'tarot', 'liuyao', 'minglu',
      'qizheng', 'astrolabe', 'astrolabe-synastry', 'vedic', 'human-design',
      'qizheng-range', 'astrolabe-range',
    ];

export const post = workerPost(methodIds.join(','));
export const currentTime = '2026-06-15T04:00:00Z';

export async function cli(args: string[], body: unknown) {
  let stdout = '', stderr = '';
  const status = await runCli(args, {
    stdinText: JSON.stringify(body), env: { ...process.env, ENABLED_METHODS: '' },
    stdout: chunk => { stdout += chunk; }, stderr: chunk => { stderr += chunk; },
  });
  assert.equal(status, 0, stderr);
  return JSON.parse(stdout);
}

export async function mcp(mode: 'router' | 'full', name: string, args: unknown) {
  const res = await post('/mcp?mode=' + mode, {
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
  });
  const rpc = await res.json();
  if (!rpc.result || rpc.result.isError) assert.fail(JSON.stringify(rpc));
  return rpc.result.structuredContent;
}
