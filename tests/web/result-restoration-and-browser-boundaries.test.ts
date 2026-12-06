import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';

import type { AgentApiMessage } from '../../src/ai';
import { createCdpConnection } from '../../scripts/browser-cdp.mjs';
import { buildInitialRangeSeed, resolveRangeScanLocation, resolveScanEndpoints } from '../../src/app/components/BirthRangeScanPanel';
import { deleteFloorPlanImageBlob } from '../../src/app/components/fengshui/fengshui-store';
import { restoreResultFromLocationAction, type ActiveResultMeta } from '../../src/app/workspace-result-restore';
import { loadResultSnapshot, parseWorkspaceLocation, saveResultSnapshot } from '../../src/app/workspace-router';
import { launchExternalAiClient } from '../../src/web/external-ai-share';

import { qizhengRangeInput } from '../../src/schemas/birth';
import { wholeSecondIso } from '../../src/schemas/shared';
import { calculateLifetime } from '../../src/systems/qimen/lifetime/chart';
import { qizhengRange } from '../../src/systems/qizheng-range';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { createDefaultPersonalCase, loadDivinationRecords, loadDivinationRecordResult, saveDivinationRecord } from '../../src/web/workspace/cases-store';
import { resolveChartEditTarget } from '../../src/web/workspace/chart-tabs';
import { commitAgentSessions, createEmptyAgentSession, loadAgentSessions, mergeCompletedAgentTurn } from '../../src/web/web-agent-storage';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';
import { assembleMultiCompatResult } from '../../src/web/workspace/multi-compat';
import worker from '../../src/worker';

const readSource = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const historyKey = 'mingyu.v2.history.records';
const routeDefaults = { defaultChartFeature: 'bazi' as const, defaultDivinationFeature: 'liuyao' };

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function setGlobal(t: TestContext, name: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
  };
}

test('远端 MCP 在缺失版本头、旧协议和现代协议下均拒绝批次', async () => {
  const sendBatch = (count: number, version?: string) => worker.fetch(new Request('https://mingyu.example/mcp', {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      ...(version ? { 'MCP-Protocol-Version': version } : {}),
    },
    body: JSON.stringify(Array.from({ length: count }, (_, id) => ({ jsonrpc: '2.0', id, method: 'ping' }))),
  }), {});
  for (const [count, version] of [
    [4, undefined],
    [4, '2025-03-26'],
    [1, '2025-06-18'],
    [1, '2025-11-25'],
    [5, undefined],
  ] as const) {
    const response = await sendBatch(count, version);
    const batchInfo = `${count} 条请求，MCP 版本 ${version ?? '未指定'}`;
    assert.equal(response.status, 400, batchInfo);
    assert.equal((await response.json()).error.code, -32600, batchInfo);
  }
});

const birth = { year: 1900, month: 1, day: 1, hour: 12, minute: 0, second: 0 };
const periodRange = { startDate: '1900-01-01', endDate: '1900-01-02' };

test('奇门终身局本命、候选与动态年盘接受浮点表示的 245 分钟偏移', async () => {
  const result = await calculateLifetime({
    birth: { ...birth, timezone: 245 / 60 },
    birthRange: { start: '1900-01-01T07:55:00Z', end: '1900-01-01T07:55:30Z', index: 1 },
    periodRange,
  });
  assert.equal(result.basis.timezone, 245 / 60);
  assert.equal(result.birthRange?.timestamp, Date.parse('1900-01-01T07:55:01Z'));
  assert.ok(result.dynamicFacts?.some(({ kind }) => kind === 'annual'));
  await assert.rejects(calculateLifetime({ birth: { ...birth, timezone: 1.5 / 60 }, periodRange }), /整分钟/);
});

test('1900 年立春前用 1899 年盘，外部扫描日期下限仍为 1900', async () => {
  const result = await calculateLifetime({ birth, periodRange });
  const annual = result.dynamicFacts?.find(({ kind }) => kind === 'annual');
  assert.match(annual?.label ?? '', /^1900年立春前（己亥）$/);
  assert.equal(annual?.interval?.startTimestamp, Date.parse('1900-01-01T00:00:00+08:00'));
  await assert.rejects(calculateLifetime({ birth, periodRange: { ...periodRange, startDate: '1899-12-31' } }), /1900 至 2200/);
});

test('整秒校验在解析前拒绝非零小数，七政直调和 MCP 归一化也不截断', async () => {
  const input = {
    question: '查看出生范围', birth: { ...birth, latitude: 39.9, longitude: 116.4, timezone: 8 },
    range: { start: '1900-01-01T12:00:00.0000+08:00', end: '1900-01-01T12:00:01.000+08:00' },
  };
  assert.ok(qizhengRangeInput.safeParse(input).success);
  for (const fraction of ['.0009', '.1']) {
    for (const bound of ['start', 'end'] as const) {
      const invalid = { ...input, range: { ...input.range, [bound]: input.range[bound].replace(/\.0+/, fraction) } };
      assert.equal(qizhengRangeInput.safeParse(invalid).success, false);
      await assert.rejects(qizhengRange(invalid), /半开区间/);
    }
  }
  const schema = wholeSecondIso('须为整秒');
  assert.ok(schema.safeParse('2000-01-01T00:00:00Z').success);
  const at = '2000-01-01T00:00:00.0009Z';
  assert.equal(schema.safeParse(normalizeAgentToolInput('qimen', { at }).at).success, false);
});

test('临时结果按浏览器历史条目分别恢复，只保留最近六项', async (t) => {
  const sessionStorage = memoryStorage();
  const history = { state: { mingyuResultEntryId: 'one' } };
  setGlobal(t, 'window', { sessionStorage, history });
  const route = parseWorkspaceLocation('/result/tarot', '?mode=divination', routeDefaults);
  const base = { url: '/result/tarot?mode=divination', mode: 'divination' as const, activeMethod: 'tarot' as const,
    domainHint: 'divination' as const, featureId: 'tarot' };
  for (const entryId of ['one', 'two']) saveResultSnapshot({ ...base, entryId, initialResult: { data: { entryId } } });
  const opened: unknown[] = [];
  const deps = {
    isCurrent: () => true,
    activeResultMetaRef: { current: base as ActiveResultMeta },
    setCompatibilityMethod() {},
    setPreferredPersonalChartTab() {},
    async openResult(ctx: { initialResult?: unknown }, commit: () => void) { commit(); opened.push(ctx.initialResult); },
    navigateToRoute() { assert.fail('丢失浏览器历史快照'); },
  };
  await restoreResultFromLocationAction(deps, route);
  history.state.mingyuResultEntryId = 'two';
  await restoreResultFromLocationAction(deps, route);
  assert.deepEqual(opened, [{ data: { entryId: 'one' } }, { data: { entryId: 'two' } }]);
  for (const entryId of ['three', 'four', 'five', 'six', 'seven']) saveResultSnapshot({ ...base, entryId });
  assert.equal(sessionStorage.length, 6);
  assert.equal(loadResultSnapshot('one'), null);
  assert.equal(loadResultSnapshot('seven')?.entryId, 'seven');
});

test('历史事务中止后完整回退，两种存储同时失败时保留旧盘，迟到读取不提交', async (t) => {
  const stored = memoryStorage();
  const oldResult = { data: { drawn: ['old'] } };
  const old = { id: 'old', method: 'tarot', question: '抽牌', inputJson: '{}', updatedAt: '2026-01-01' };
  const plotRead = deferred();
  const releaseRead = deferred();
  const transactionStaged = deferred();
  const releaseWrite = deferred();
  let writes = 0;
  let dbFails = true;
  const metaRows = new Map<string, typeof old & { updatedAt: string }>([[old.id, old]]);
  const resultRows = new Map<string, { id: string; updatedAt?: string; result: unknown }>([[old.id, { id: old.id, result: oldResult }]]);
  const attempted: Array<[string, string, string]> = [];
  const database = {
    onclose() {},
    transaction(stores: string | string[], mode: string) {
      const stagedMeta = new Map(metaRows);
      const stagedResults = new Map(resultRows);
      const tx = {
        onabort() {},
        oncomplete() {},
        objectStore(store: string) {
          assert.ok(stores.includes(store));
          const rows = store === HISTORY_META_STORE ? stagedMeta : stagedResults as Map<string, { id: string }>;
          return {
            getAll() {
              const request = { result: [...rows.values()], onsuccess() {} };
              queueMicrotask(() => request.onsuccess());
              return request;
            },
            get(id: string) {
              if (store === HISTORY_META_STORE) {
                const request = { result: stagedMeta.get(id), onsuccess() {} };
                queueMicrotask(() => request.onsuccess());
                return request;
              }
              const row = stagedResults.get(id);
              const request = { result: row, onsuccess() {} };
              if (generation === 1 && id === old.id) {
                plotRead.resolve();
                void releaseRead.promise.then(() => request.onsuccess());
              } else {
                queueMicrotask(() => request.onsuccess());
              }
              return request;
            },
            put(row: { id: string; result?: unknown; updatedAt?: string }) {
              attempted.push(['put', store, row.id]);
              if (store === HISTORY_META_STORE) stagedMeta.set(row.id, row as typeof old);
              else stagedResults.set(row.id, row as { id: string; result: unknown });
            },
            delete(id: string) {
              attempted.push(['delete', store, id]);
              rows.delete(id);
            },
          };
        },
      };
      if (mode === 'readwrite') {
        writes++;
        setImmediate(() => {
          transactionStaged.resolve();
          void releaseWrite.promise.then(() => {
            if (dbFails) {
              tx.onabort();
              return;
            }
            metaRows.clear();
            for (const [id, row] of stagedMeta) metaRows.set(id, row);
            resultRows.clear();
            for (const [id, row] of stagedResults) resultRows.set(id, row);
            tx.oncomplete();
          });
        });
      }
      return tx;
    },
  };
  setGlobal(t, 'localStorage', {
    ...stored, setItem() { throw new Error('quota'); },
  });
  setGlobal(t, 'indexedDB', {
    open() {
      const request = { result: database, onsuccess() {} };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  });
  const win = new EventTarget();
  setGlobal(t, 'window', Object.assign(win, { sessionStorage: memoryStorage(), history: {} }));
  const notices: string[] = [];
  win.addEventListener('mingyu:toast', (event) => notices.push((event as CustomEvent).detail.message));

  let generation = 1;
  const meta: ActiveResultMeta = { mode: 'personal', domainHint: 'personal-chart', featureId: 'bazi' };
  const activeResultMetaRef = { current: meta };
  const restoring = restoreResultFromLocationAction({
    isCurrent: () => generation === 1,
    activeResultMetaRef,
    setCompatibilityMethod() {},
    setPreferredPersonalChartTab() {},
    async openResult() { assert.fail('迟到的历史打开了结果'); },
    navigateToRoute() { assert.fail('迟到的历史改写了路由'); },
  }, parseWorkspaceLocation('/result/tarot', '?mode=divination&record=old', routeDefaults));
  await plotRead.promise;
  generation++;
  releaseRead.resolve();
  await restoring;
  assert.equal(activeResultMetaRef.current, meta);

  const save = () => saveDivinationRecord({ id: 'new', method: 'tarot', question: '抽牌', inputJson: '{}',
    result: oldResult });
  const pending = save();
  await transactionStaged.promise;
  const visibleWhilePending = loadDivinationRecords().map(({ id }) => id);
  const stagedChanges = [...attempted];
  releaseWrite.resolve();
  assert.equal(await pending, null);
  assert.deepEqual(visibleWhilePending, ['old']);
  assert.deepEqual(stagedChanges, [
    ['put', HISTORY_META_STORE, 'new'], ['put', HISTORY_RESULT_STORE, 'new'],
    ['delete', HISTORY_META_STORE, 'old'], ['delete', HISTORY_RESULT_STORE, 'old'],
  ]);
  assert.equal(stored.getItem(historyKey), null);
  assert.deepEqual(await loadDivinationRecordResult('old'), oldResult);
  assert.match(notices[0], /未保存/);
  dbFails = false;
  assert.equal((await save())?.id, 'new');
  assert.equal(writes, 2);
  assert.deepEqual(loadDivinationRecords().map(({ id }) => id), ['new']);
  assert.equal(stored.getItem(historyKey), null);
  assert.deepEqual(await loadDivinationRecordResult('new'), oldResult);
  database.onclose();
});

test('冷启动巴黎档案等待地点库，未知地点不能获得默认北京坐标', async () => {
  const paris = { birthPlace: '巴黎', year: '1990', month: '7', day: '1' };
  assert.equal(buildInitialRangeSeed(paris).location, null);
  const resolved = await resolveRangeScanLocation(paris);
  assert.ok(resolved);
  assert.ok(resolved.longitude > 2 && resolved.longitude < 3);
  assert.ok(resolved.latitude > 48 && resolved.latitude < 49);
  assert.deepEqual(resolved.zone, { timeZoneId: 'Europe/Paris' });
  assert.equal(resolveScanEndpoints('1990-07-01', '10:00:00', '10:00:01', resolved.zone).start.timezone, 2);
  assert.equal(await resolveRangeScanLocation({ birthPlace: '这不是地点 000000' }), null);
});

test('综合合盘的复制文本保留分盘证据，只在总览注入当前问题', () => {
  const context = {
    person1: createDefaultPersonalCase({ name: '甲' }), person2: createDefaultPersonalCase({ name: '乙' }),
    selectedSystems: ['maya' as const], relationship: 'marriage' as const, question: '新的合盘问题',
  };
  const oldQuestion = '旧的问题\n\n【用户补充】\n旧的详情';
  const assembled = assembleMultiCompatResult({
    ...context,
    computedMap: { maya: {
      systemId: 'maya', payload: { question: oldQuestion },
      result: { data: {}, prompt: { text: `【盘面】\n马雅盘面依据\n\n【任务】\n分盘输出任务\n\n【问题】\n${oldQuestion}\n\n【资料限制】\n出生时刻不详` } },
    } },
  });
  assert.match(assembled.prompt.text, /马雅盘面依据/);
  assert.match(assembled.prompt.text, /出生时刻不详/);
  assert.doesNotMatch(assembled.prompt.text, /旧的|分盘输出任务/);
  assert.equal(assembled.prompt.text.match(/新的合盘问题/g)?.length, 1);
});

test('户型图删除使用所属房源的键并报告事务中止', async (t) => {
  const started = deferred();
  const deleted: string[] = [];
  const tx = {
    onabort() {},
    objectStore: () => ({
      delete(key: string) {
        deleted.push(key);
        started.resolve();
        return {};
      },
    }),
  };
  let transactions = 0;
  setGlobal(t, 'indexedDB', { open: () => {
    const request = {
      result: { transaction() { transactions++; return tx; }, close() {} },
      onsuccess() {},
    };
    queueMicrotask(() => request.onsuccess());
    return request;
  } });
  const pending = deleteFloorPlanImageBlob('default');
  await started.promise;
  assert.equal(transactions, 1);
  assert.equal(deleted[0], 'profile:default');
  assert.deepEqual(deleted, ['profile:default']);
  tx.onabort();
  await assert.rejects(pending, /浏览器存储失败/);
});

test('复制期间关闭或隔离预开窗口仍返回安全的网页回退', async (t) => {
  const copy = deferred();
  const popup = { closed: false, get document() { throw new Error('navigation denied'); } };
  setGlobal(t, 'window', { open: () => popup });
  setGlobal(t, 'navigator', { clipboard: { writeText: () => copy.promise } });
  const webUrl = 'https://chat.example/';
  const pending = launchExternalAiClient({ url: webUrl }, '提示词');
  popup.closed = true;
  copy.resolve();
  const fallback = { copied: true, mode: 'none', webUrl };
  assert.deepEqual(await pending, fallback);
  popup.closed = false;
  assert.deepEqual(await launchExternalAiClient({ url: webUrl }, '提示词'), fallback);
});

test('CDP 在加载前可收集错误，连接关闭或命令超时拒绝全部请求', async () => {
  class MockSocket extends EventTarget {
    send() {}
    close() { this.dispatchEvent(new Event('close')); }
    message(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) })); }
  }
  async function connect(timeout = 1000) {
    const socket = new MockSocket();
    const cdp = createCdpConnection(socket, timeout);
    socket.dispatchEvent(new Event('open'));
    await cdp.ready;
    return { socket, cdp };
  }
  for (const script of ['check-browser-ai.mjs', 'check-browser-form.mjs']) {
    const source = readSource(`scripts/${script}`);
    assert.ok(source.indexOf("send('Runtime.enable')") < source.indexOf("send('Page.navigate'"));
  }
  const { socket, cdp } = await connect();
  for (const type of ['warning', 'error']) {
    socket.message({ method: 'Runtime.consoleAPICalled', params: { type, args: [{ value: type }] } });
  }
  socket.message({ method: 'Runtime.exceptionThrown', params: { exceptionDetails: { text: 'uncaught' } } });
  assert.deepEqual(cdp.runtimeErrors, ['error', 'uncaught']);
  const closing = Promise.allSettled([cdp.send('A'), cdp.send('B')]);
  socket.close();
  assert.deepEqual((await closing).map((item) => item.status), ['rejected', 'rejected']);
  const { cdp: slow } = await connect(10);
  const timed = await Promise.allSettled([slow.send('A'), slow.send('B')]);
  assert.ok(timed.every((item) => item.status === 'rejected' && /命令超时（A）/.test(item.reason.message)));
  await assert.rejects(slow.send('C'), /命令超时/);
  slow.close();
});

test('宿曜、人类图与玛雅从个人盘编辑时保留个人表单，从合盘编辑时保留合盘表单', () => {
  for (const method of ['suyao', 'human-design', 'maya']) {
    assert.deepEqual(resolveChartEditTarget(method, 'personal'), { mode: 'personal', method, featureId: method });
    assert.deepEqual(resolveChartEditTarget(method, 'compatibility'), { mode: 'compatibility', method, featureId: 'compatibility' });
    assert.equal(resolveChartEditTarget(method, 'divination'), null);
  }
});

test('跨标签乱序完成后，重读会话保留发送序号、工具组以及已有旧轮次', () => {
  const storage = memoryStorage() as Storage;
  const session = createEmptyAgentSession();
  const old = { role: 'user' as const, content: '早期问题' };
  session.apiHistory = [old, { role: 'assistant', content: '早期回复' }];
  const turn = (id: string, sequence: number) => ({
    id, role: 'assistant' as const, content: id, createdAt: session.createdAt, turnSequence: sequence,
  });
  const a = turn('a', 1), b = turn('b', 3);
  session.messages = [a, b];
  const group = (id: string): AgentApiMessage[] => [
    { role: 'user', content: id },
    { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'calculate', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: id, content: '结果' },
    { role: 'assistant', content: id },
  ];
  commitAgentSessions(() => [session], storage);
  for (const message of [b, a]) {
    commitAgentSessions(([current]) => [mergeCompletedAgentTurn(current, message, group(message.id), (history) => history)], storage);
  }
  const restored = loadAgentSessions(storage)[0];
  assert.deepEqual(restored.apiHistoryTurnIds, ['a', 'b']);
  assert.deepEqual(restored.messages.map(({ turnSequence }) => turnSequence), [1, 3]);
  assert.equal(restored.apiHistory[0].content, old.content);
  assert.deepEqual(restored.apiHistory.filter((msg) => msg.role === 'tool').map((msg) => msg.tool_call_id), ['a', 'b']);
});
