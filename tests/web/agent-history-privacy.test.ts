import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { AiCompletionSizeError, streamAgentCompletion, streamChat, type AgentApiMessage } from '../../src/ai';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';
import { runAgentTurn } from '../../src/web/web-agent';
import { commitAgentSessions, createEmptyAgentSession, loadAgentSessions } from '../../src/web/web-agent-storage';
import worker from '../../src/worker';

const local = { baseUrl: 'http://127.0.0.1:11434/v1', model: 'local-agent' };
const remote = { baseUrl: 'https://provider.example/v1', model: 'remote-agent' };
const service = 'https://mingyu.example';
const currentTime = '2026-06-15T12:00:00+08:00';
const encoder = new TextEncoder();
const completion = (message: object, finish_reason = 'stop') => Response.json({ choices: [{ message, finish_reason }] });
const call = (id: string, name: string, args: object) => ({
  id, type: 'function' as const, function: { name, arguments: JSON.stringify(args) },
});
const redacted = { redacted: true, reason: '该档案已从当前对话解绑' };

function openBody(contentType: string, chunks: readonly (string | Uint8Array)[]) {
  let cancellations = 0;
  const response = new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
    },
    cancel() { cancellations++; },
  }), { headers: { 'content-type': contentType } });
  return { response, get cancellations() { return cancellations; } };
}

function toolResults(messages: readonly AgentApiMessage[]) {
  return new Map(messages.flatMap((message) => message.role === 'tool'
    ? [[message.tool_call_id, JSON.parse(message.content)] as const] : []));
}

test('provider switch redacts detached case history and retains an authorized profile', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(currentTime) });
  const c1 = createDefaultPersonalCase({
    id: 'c1', name: '档案甲唯一姓名', year: '1971', month: '11', day: '23',
    birthHour: '13', birthMinute: '47', birthPlace: '档案甲出生地',
  });
  const c2 = createDefaultPersonalCase({ id: 'c2', name: '档案乙唯一姓名' });
  const privateDetails = [c1.name, '1971', '1971-11-23', c1.birthPlace, '13:47'];
  const query = (id: string) => ({ method: 'bazi', input: { caseId: id, question: '看命盘', currentTime } });
  const request = (config: typeof local, attachedCase: typeof c1 | null, priorApiHistory: AgentApiMessage[] = []) => runAgentTurn({
    config, attachedCase, priorApiHistory, userText: '请帮我看命盘', callbacks: { onAssistantUpdate() {} },
  });

  let captured: AgentApiMessage[] = [];
  let phase = 0;
  let turnRequest = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, (phase === 0 ? local : remote).baseUrl + '/chat/completions');
    captured = JSON.parse(String(init.body)).messages;
    const sent = JSON.stringify(captured);
    if (phase === 0 && ++turnRequest === 1) {
      return completion({ tool_calls: [call('list1', 'list_personal_cases', { method: 'bazi' }), call('chart1', 'calculate', query('c1'))] }, 'tool_calls');
    }
    if (phase === 0 && turnRequest === 2) {
      for (const detail of privateDetails.filter((value) => value !== '1971-11-23')) assert.ok(sent.includes(detail), detail);
      const token = toolResults(captured).get('chart1')?.repromptToken;
      assert.ok(token);
      return completion({
        reasoning_content: privateDetails.join(' '),
        tool_calls: [call('follow1', 'reprompt', { repromptToken: token, question: `继续看 ${c1.name}`, currentTime })],
      }, 'tool_calls');
    }
    if (phase === 0) return completion({ content: privateDetails.join(' ') });
    if (phase === 2 && ++turnRequest === 1) {
      return completion({ tool_calls: [call('list2', 'list_personal_cases', {})] }, 'tool_calls');
    }
    return completion({ content: '已经整理。' });
  });

  const initial = await request(local, c1);
  assert.deepEqual(initial.toolTraces.map(({ status }) => status), ['success', 'success', 'success']);
  let saved: string | null = null;
  const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; } } as Storage;
  assert.ok(commitAgentSessions(() => [{ ...createEmptyAgentSession(c1.id), apiHistory: initial.nextApiHistory }], storage));
  const history = loadAgentSessions(storage)[0].apiHistory;
  const original = structuredClone(history);

  phase = 1;
  await request(remote, c1, history);
  const authorizedResults = toolResults(captured);
  assert.equal(authorizedResults.get('list1').cases[0].name, c1.name);
  assert.equal(authorizedResults.get('chart1').method, 'bazi');
  assert.ok(authorizedResults.get('follow1').promptText);

  for (const attached of [c2, null]) {
    phase = attached ? 2 : 3;
    turnRequest = 0;
    await request(remote, attached, history);
    const sent = JSON.stringify(captured);
    for (const detail of [...privateDetails, authorizedResults.get('chart1').repromptToken]) assert.ok(!sent.includes(detail), detail);
    const outputs = toolResults(captured);
    for (const id of ['list1', 'chart1', 'follow1']) assert.ok(!sent.includes(id), id);
    const callIds = captured.flatMap((message) =>
      message.role === 'assistant' ? message.tool_calls?.map(({ id }) => id) ?? [] : []);
    const redactedIds = ['redacted-call-1', 'redacted-call-2', 'redacted-call-3'];
    assert.deepEqual(callIds, attached ? [...redactedIds, 'list2'] : redactedIds);
    for (const id of redactedIds) assert.deepEqual(outputs.get(id), redacted, id);
    if (attached) assert.equal(outputs.get('list2').cases[0].name, c2.name);
  }
  assert.deepEqual(history, original);
});

test('historical tool outputs require authorized turn provenance', async (t) => {
  const attached = createDefaultPersonalCase({ id: 'c2' });
  const former = '前档案保密地点';
  const list = call('list', 'list_personal_cases', {});
  const pair = call('pair', 'calculate', { method: 'bazi-synastry', input: { caseId: 'c2', partnerCaseId: 'c1' } });
  const single = call('single', 'calculate', { method: 'bazi', input: { caseId: 'c2' } });
  const copied = call('copied', 'calculate', { method: 'bazi', input: { birthPlace: former } });
  const retained = call('retained', 'calculate', { method: 'bazi', input: { caseId: 'c2' } });
  const taggedTurn = (text: string, attachedCaseIds: string[]) =>
    '\x1emingyu:agent-turn:v1:' + JSON.stringify({ text, attachedCaseIds });
  const history = (turn: string): AgentApiMessage[] => [
    { role: 'system', content: former },
    { role: 'user', content: turn },
    { role: 'assistant', content: null, tool_calls: [copied, list, pair, single] },
    { role: 'tool', tool_call_id: copied.id, content: JSON.stringify({ promptText: former }) },
    { role: 'tool', tool_call_id: list.id, content: JSON.stringify({ cases: [{ id: 'c1', birthPlace: former }, { id: 'c2' }] }) },
    { role: 'tool', tool_call_id: pair.id, content: JSON.stringify({ promptText: former }) },
    { role: 'tool', tool_call_id: single.id, content: JSON.stringify({ promptText: '混合轮次单人盘' }) },
    { role: 'user', content: taggedTurn('只看当前档案', ['c2']) },
    { role: 'assistant', content: null, tool_calls: [retained] },
    { role: 'tool', tool_call_id: retained.id, content: JSON.stringify({ promptText: '保留单人盘' }) },
  ];
  const fetcher = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.ok(!String(init.body).includes(former));
    const messages: AgentApiMessage[] = JSON.parse(String(init.body)).messages;
    const results = toolResults(messages);
    for (const id of ['copied', 'list', 'pair', 'single']) assert.equal(results.get(id), undefined, id);
    const callIds = messages.flatMap((message) =>
      message.role === 'assistant' ? message.tool_calls?.map(({ id }) => id) ?? [] : []);
    const redactedIds = ['redacted-call-1', 'redacted-call-2', 'redacted-call-3', 'redacted-call-4'];
    assert.deepEqual(callIds, [...redactedIds, 'retained']);
    for (const id of redactedIds) assert.deepEqual(results.get(id), redacted, id);
    assert.deepEqual(results.get('retained'), { promptText: '保留单人盘' });
    return completion({ content: '已整理。' });
  });
  for (const turn of ['看盘', taggedTurn('看盘', ['c1', 'c2'])]) {
    await runAgentTurn({ config: remote, priorApiHistory: history(turn), attachedCase: attached, userText: '继续', callbacks: { onAssistantUpdate() {} } });
  }
  assert.equal(fetcher.mock.callCount(), 2);
});

test('nine non-streaming fragments targeting just two indexes reject the whole round', async (t) => {
  const tool_calls = [
    { index: 0, ...call('a', 'list_methods', {}) },
    { index: 1, ...call('b', 'list_methods', {}) },
    ...Array.from({ length: 7 }, (_, i) => ({ index: i % 2, function: { arguments: '' } })),
  ];
  const fetcher = t.mock.method(globalThis, 'fetch', async () => completion({ tool_calls }, 'tool_calls'));
  const result = await runAgentTurn({
    config: remote, attachedCase: null, priorApiHistory: [], userText: '列出工具',
    callbacks: { onAssistantUpdate({ toolTraces }) { assert.deepEqual(toolTraces, []); } },
  });
  assert.equal(fetcher.mock.callCount(), 1);
  assert.equal(result.finishReason, 'tool_call_limit');
  assert.match(result.errorMessage ?? '', /最多 8 次/);
  assert.deepEqual(result.nextApiHistory, [{ role: 'user', content: '列出工具' }]);
});

test('custom JSON and SSE completions enforce the aggregate 4 MiB UTF-8 limit and cancel upstream', async () => {
  const limit = 4 * 1024 * 1024;
  const messages = [{ role: 'user', content: '你好' }] as const;
  const json = openBody('application/json', ['{"padding":"', '字'.repeat(limit / 6), '字'.repeat(limit / 6), '"}']);
  await assert.rejects(streamAgentCompletion(remote, messages, [], {}, undefined, async () => json.response), {
    constructor: AiCompletionSizeError, message: '模型完成响应超过 4 MiB 大小限制。',
  });
  assert.equal(json.cancellations, 1);

  const frame = 'data: {"choices":[{"delta":{"content":"已收到"},"finish_reason":"stop"}]}\n\n';
  const comments = `:${'字'.repeat(limit / 6)}\n\n`;
  const sse = openBody('text/event-stream', [frame, comments, comments, 'data: [DONE]\n\n']);
  const text: string[] = [];
  await assert.rejects(streamChat(remote, messages, (part) => text.push(part), undefined, async () => sse.response), AiCompletionSizeError);
  assert.deepEqual(text, ['已收到']);
  assert.equal(sse.cancellations, 1);

  const exact = JSON.stringify({ choices: [{ message: { content: '可以' }, finish_reason: 'stop' }] });
  const accepted = new Response(exact + ' '.repeat(limit - Buffer.byteLength(exact)), { headers: { 'content-type': 'application/json' } });
  assert.equal((await streamAgentCompletion(remote, messages, [], {}, undefined, async () => accepted)).content, '可以');
});

test('MCP preflight permits DELETE and GET checks protocol versions and malformed origins', async () => {
  const env = { ASSETS: { fetch: async () => new Response('') } };
  const mcp = (method: string, headers: HeadersInit = {}) => worker.fetch(new Request(service + '/mcp', { method, headers }), env);
  const preflight = await mcp('OPTIONS', { origin: 'https://client.example', 'access-control-request-method': 'DELETE' });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-methods'), 'GET, POST, DELETE, OPTIONS');
  assert.equal(preflight.headers.get('access-control-allow-origin'), null);
  const sameOriginPreflight = await mcp('OPTIONS', { origin: service, 'access-control-request-method': 'POST' });
  assert.equal(sameOriginPreflight.status, 204);
  assert.equal(sameOriginPreflight.headers.get('access-control-allow-origin'), service);
  for (const version of ['unsupported', '']) {
    const invalid = await mcp('GET', { 'mcp-protocol-version': version });
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).error.message, /Unsupported protocol version/);
  }
  assert.equal((await mcp('GET', { 'mcp-protocol-version': '2025-03-26' })).status, 405);
  for (const method of ['GET', 'POST', 'DELETE', 'OPTIONS']) {
    for (const origin of ['not a URL', 'null']) {
      const invalid = await mcp(method, { origin });
      assert.equal(invalid.status, 403);
      const body = await invalid.json();
      assert.equal(method === 'OPTIONS' ? body.code : body.error.data.code, 'FORBIDDEN');
    }
  }
});

function proxyChat() {
  return worker.fetch(new Request(service + '/api/ai/chat', {
    method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: '你好' }] }),
    headers: { origin: service, 'content-type': 'application/json' }, signal: AbortSignal.timeout(3_000),
  }), { ASSETS: { fetch: async () => new Response('') }, AI_BUILTIN_ENABLED: 'true', AI_API_KEY: 'test-key', AI_TRUSTED_ORIGINS: service });
}

test('Worker SSE joins data lines and cancels at the complete trimmed terminal event', async (t) => {
  const prior = 'data: [DO\n' + 'data: NE]\n\n';
  const terminal = 'data: [DONE]\ndata:  \n\n';
  const source = openBody('text/event-stream', [prior + 'data: [DO', 'NE]\ndata:', '  \n\ndata: extra\n\n']);
  t.mock.method(globalThis, 'fetch', async () => source.response);
  const response = await proxyChat();
  assert.equal(response.status, 200);
  assert.equal(await response.text(), prior + terminal);
  assert.equal(source.cancellations, 1);
});

test('Worker scans for a [DONE] event before rejecting an oversized chunk', async (t) => {
  const limit = 2 * 1024 * 1024;
  const terminal = 'data: [DONE]\ndata:  \n\n';
  const fetcher = t.mock.method(globalThis, 'fetch', async () => new Response('unexpected'));
  for (const extra of [0, 1]) {
    const prefix = ':' + 'x'.repeat(limit - terminal.length - 3 + extra) + '\n\n';
    const split = terminal.indexOf('\n') + 1;
    const source = openBody('text/event-stream', [prefix, terminal.slice(0, split), terminal.slice(split) + 'trailing bytes']);
    fetcher.mock.mockImplementation(async () => source.response);
    const response = await proxyChat();
    assert.equal(response.status, 200);
    if (extra === 0) assert.equal(await response.text(), prefix + terminal);
    else await assert.rejects(response.text(), /超过 2 MiB/);
    assert.equal(source.cancellations, 1);
  }
});

test('CLI rejects conflicting repeated scalar values and accepts identical repeats', () => {
  const cli = (...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], { encoding: 'utf8' });
  const conflicts = [
    { args: ['calculate', '--method', 'tarot', '--method=xiaoliuren'], error: /--method 重复提供且值不一致/ },
    { args: ['reprompt', '--question', 'A', '--question', 'B'], error: /--question 重复提供且值不一致/ },
    { args: ['calculate', 'tarot', '--compact', '--compact=false'], error: /--compact 重复提供且值不一致/ },
    { args: ['calculate', 'tarot', '--lang', 'en', '--output-language=ja'], error: /--lang 与 --output-language 的值不一致/ },
  ];
  for (const { args, error } of conflicts) {
    const result = cli(...args);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(JSON.parse(result.stderr).message, error);
  }
  const identical = cli('--method=tarot', 'schema', '--method', 'tarot', '--pretty', '--pretty=true');
  assert.equal(identical.status, 0, identical.stderr);
  assert.deepEqual(Object.keys(JSON.parse(identical.stdout).methods), ['tarot']);
});
