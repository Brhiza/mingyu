import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { digestMismatch, repromptRecoveryMessage, staticDataMismatch } from '../../src/core/reprompt-recovery';
import { restoreToolTraceResult } from '../../src/web/web-agent-tools';
import worker from '../../src/worker';

test('d2 旧典籍和摘要不符时只给恢复路径，不信任令牌内的出生资料或拿旧记录的参数自动重排', async () => {
  const method = 'minglu', currentTime = '2026-06-01T00:00:00Z';
  const input = { ...methodExamples.minglu, currentTime };
  const result = await calculate(method, input);
  const token = await packRepromptToken(result);
  const prefix = 'mingyu:v2:d2:';
  assert.ok(token.startsWith(prefix));
  const recipe = JSON.parse(inflateRawSync(Buffer.from(token.slice(prefix.length), 'base64url')).toString());
  const flip = (v: string) => (v[0] === '0' ? '1' : '0') + v.slice(1);
  const query = { method, question: '换题后沿用原参考日', currentTime };
  assert.deepEqual((await reprompt({ ...query, repromptToken: token })).prompt, (await reprompt({ ...query, result })).prompt);
  for (const [patch, expected] of [
    [{ staticDataVersion: flip(recipe.staticDataVersion) }, staticDataMismatch],
    [{ digest: flip(recipe.digest) }, digestMismatch],
    [{ staticDataVersion: '伪造的姓名和生日' }, undefined],
  ] as const) {
    const repromptToken = prefix + deflateRawSync(JSON.stringify({ ...recipe, ...patch })).toString('base64url');
    const response = await worker.fetch(new Request('https://mingyu.example/api/prompt', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...query, repromptToken }),
    }), { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.code, 'REPROMPT_TOKEN_INVALID');
    assert.equal(body.path, 'repromptToken');
    assert.doesNotMatch(body.message, /伪造|1990|[a-f0-9]{64}/);
    if (expected) {
      assert.equal(body.message, expected);
      assert.match(body.message, /保存的完整盘面.*核对原始出生资料.*时区.*选项.*参考时刻.*重新排盘/);
    } else assert.match(body.message, /重建版本或资料无效/);
    const trace = { id: 'm', name: 'calculate', label: '命录', argsText: '', status: 'success' as const,
      method: 'minglu' as const, payload: input, repromptToken };
    await assert.rejects(restoreToolTraceResult(trace), (error: unknown) => {
      assert.equal(repromptRecoveryMessage(error), expected);
      return true;
    });
    assert.deepEqual((await restoreToolTraceResult({ ...trace, fullResult: result }))?.result, result);
  }
  assert.equal(repromptRecoveryMessage(Object.assign(new Error('任意内容'), { code: 'REPROMPT_TOKEN_INVALID' })), undefined);
  assert.equal(repromptRecoveryMessage(new Error(staticDataMismatch)), undefined);
});
