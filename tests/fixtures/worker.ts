import assert from 'node:assert/strict';
import worker from '../../src/worker';
import type { Method } from '../../src/schemas/index';

export function workerPost(enabledMethods: string) {
  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: enabledMethods };
  return (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify(body),
  }), env);
}

export async function assertCalculationParity(send: ReturnType<typeof workerPost>, method: Method, input: unknown) {
  const http = await send('/api/calculate', { method, input });
  assert.equal(http.status, 200, method);
  const saved = await http.json();
  const mcp = await send('/mcp', {
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: method, arguments: input },
  });
  assert.equal(mcp.status, 200, method);
  assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data, method);
  return saved;
}

export function checkWorkerCalculation(method: Method, input: Record<string, unknown>) {
  return assertCalculationParity(workerPost(method), method, { currentTime: '2026-06-15T04:00:00Z', ...input });
}
