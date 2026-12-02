import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import type { AgentApiMessage } from '../src/ai';
import { createCdpConnection } from '../scripts/browser-cdp.mjs';
import { buildInitialRangeSeed, resolveRangeScanLocation, resolveScanEndpoints } from '../src/app/components/BirthRangeScanPanel';
import { deleteFloorPlanImageBlob } from '../src/app/components/fengshui/fengshui-store';
import { restoreResultFromLocationAction, type ActiveResultMeta } from '../src/app/workspace-result-restore';
import { loadResultSnapshot, parseWorkspaceLocation, saveResultSnapshot } from '../src/app/workspace-router';
import { launchExternalAiClient } from '../src/external-ai-share';
import { getPwaSnapshot, hasControlledOfflineShell, prepareOfflinePack } from '../src/lib/pwa';
import { loadAssetManifest, resolveRemoteAssetUrl } from '../src/remote-assets';
import { qizhengRangeInput } from '../src/schemas/birth';
import { wholeSecondIso } from '../src/schemas/shared';
import { calculateLifetime } from '../src/systems/qimen/lifetime/chart';
import { qizhengRange } from '../src/systems/qizheng-range';
import { normalizeAgentToolInput } from '../src/tool-input-normalizer';
import { createDefaultPersonalCase, loadDivinationRecords, loadDivinationRecordResult, saveDivinationRecord } from '../src/v2-ui/cases-store';
import { resolveChartEditTarget } from '../src/v2-ui/chart-tabs';
import { commitAgentSessions, createEmptyAgentSession, loadAgentSessions, mergeCompletedAgentTurn } from '../src/web-agent-storage';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../src/v2-ui/history-db';
import { assembleMultiCompatResult } from '../src/v2-ui/multi-compat';
import { clearVisualBoard, renderVisualBoard } from '../src/web-boards';
import worker from '../src/worker';

const readSource = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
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
  const attempted: Array<[string, string, string]> = [];
  const database = {
    onclose() {},
    transaction(stores: string | string[], mode: string) {
      const tx = {
        onabort() {},
        objectStore(store: string) {
          assert.ok(stores.includes(store));
          return {
            getAll() {
              const request = { result: [old], onsuccess() {} };
              queueMicrotask(() => request.onsuccess());
              return request;
            },
            get(id: string) {
              const request = { result: { result: oldResult }, onsuccess() {} };
              assert.equal(id, old.id);
              plotRead.resolve();
              void releaseRead.promise.then(() => request.onsuccess());
              return request;
            },
            put(row: { id: string }) { attempted.push(['put', store, row.id]); },
            delete(id: string) { attempted.push(['delete', store, id]); },
          };
        },
      };
      if (mode === 'readwrite') {
        writes++;
        setImmediate(() => {
          transactionStaged.resolve();
          void releaseWrite.promise.then(() => tx.onabort());
        });
      }
      return tx;
    },
  };
  let localFails = true;
  setGlobal(t, 'localStorage', {
    ...stored, setItem(key: string, value: string) {
      if (localFails) throw new Error('quota');
      stored.setItem(key, value);
    },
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
  localFails = false;
  assert.equal((await save())?.id, 'new');
  assert.equal(writes, 2);
  assert.deepEqual(loadDivinationRecords().map(({ id }) => id), ['new']);
  const [fallback] = JSON.parse(stored.getItem(historyKey)!);
  assert.deepEqual(fallback.fullResult, oldResult);
  assert.deepEqual(fallback.replaces, ['old']);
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

test('离线核验要求当前 Worker、同版本以及实际缓存工作台页面壳', async () => {
  const version = '1234abcd';
  let shell = '<html>上游占位页</html>';
  let sourceWorker: { postMessage(data: unknown, ports: MessagePort[]): void };
  const sw = readSource('public/sw.js')
    .replace("'__MINGYU_SW_VERSION__'", JSON.stringify(version))
    .replace("'__MINGYU_PRECACHE_ASSETS__'", JSON.stringify(['/assets/index-abc.js']));
  let includeEntryJs = false;
  const listeners = new Map<string, (event: unknown) => void>();
  runInNewContext(sw, {
    Response, URL, setTimeout, clearTimeout,
    self: { addEventListener: (event: string, handler: (event: unknown) => void) => listeners.set(event, handler) },
    caches: { async open(name: string) {
      return { async match(path: string) {
        if (name !== `mingyu-v2-static-${version}`) return undefined;
        if (path === '/index.html') return new Response(shell, { headers: { 'content-type': 'text/html' } });
        if (path === '/manifest.webmanifest') return new Response('{}', { headers: { 'content-type': 'application/manifest+json' } });
        if (path === '/theme-init.js') return new Response('/* theme */', { headers: { 'content-type': 'application/javascript' } });
        if (path.endsWith('.png')) return new Response('png', { headers: { 'content-type': 'image/png' } });
        if (includeEntryJs && path === '/assets/index-abc.js') {
          return new Response('export default 1;', { headers: { 'content-type': 'application/javascript' } });
        }
      } };
    } },
  });
  sourceWorker = { postMessage(data, ports) {
    listeners.get('message')!({ data, ports, waitUntil: (promise: Promise<unknown>) => void promise });
  } };
  const service = { controller: sourceWorker as ServiceWorker };
  assert.equal(await hasControlledOfflineShell(version, undefined), false);
  assert.equal(await hasControlledOfflineShell(version, service), false);
  shell = '<div id="v2-workspace-root"></div><script type="module" src="/assets/index-abc.js"></script>';
  assert.equal(await hasControlledOfflineShell('deadcafe', service), false);
  assert.equal(await hasControlledOfflineShell(version, service), false);
  includeEntryJs = true;
  assert.equal(await hasControlledOfflineShell(version, service), true);
  const pending = hasControlledOfflineShell(version, service);
  service.controller = {} as ServiceWorker;
  assert.equal(await pending, false);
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

test('迟到看板加载失败不会清空已经提交的新容器', async () => {
  const children: unknown[] = [];
  const host = {
    hidden: false,
    replaceChildren(...nodes: unknown[]) { children.splice(0, children.length, ...nodes); },
  } as HTMLElement;
  const old = renderVisualBoard(host, 'bazi', { data: { chart: 'old' } });
  clearVisualBoard(host);
  host.replaceChildren('new');
  host.hidden = false;
  assert.equal(await old, false);
  assert.deepEqual(children, ['new']);
  assert.equal(host.hidden, false);
});

test('远程图片仅向受控页面提供清单代理，伪造已验证缓存头不能绕过内容校验', async (t) => {
  const origin = 'https://r3-assets.example';
  const path = '/divination-themes/test/logo.webp';
  const hash = createHash('sha256').update('original').digest('hex');
  const navigator = { serviceWorker: { controller: null as object | null } };
  setGlobal(t, 'navigator', navigator);
  await loadAssetManifest({ origin, fetcher: async () => Response.json({
    version: 1, packages: { 'theme:test': { fingerprint: hash, files: [{ path, bytes: 8, hash }] } },
  }) });
  assert.equal(resolveRemoteAssetUrl(path, origin), null);
  navigator.serviceWorker.controller = {};
  assert.equal(resolveRemoteAssetUrl('/divination-themes/test/banner.webp', origin), null);
  const proxy = resolveRemoteAssetUrl(path, origin)!;
  const promise: Promise<Response> = runInNewContext(readSource('public/sw.js') + '\nhandleRemoteImage(url)', {
    URL, Response, crypto: webcrypto, self: { addEventListener() {} },
    url: new URL(proxy, 'https://mingyu.example'),
    fetch: async () => { throw new Error('offline'); },
    caches: { async open() {
      return { async match() { return new Response('tampered', {
        headers: { 'content-type': 'image/webp', 'x-mingyu-verified-asset-sha256': hash },
      }); } };
    } },
  });
  assert.equal((await promise).status, 404);
});

test('默认房源当前 key 与旧 key 同事务删除，事务中止时向调用者报错', async (t) => {
  const started = deferred();
  const deleted: string[] = [];
  const tx = {
    onabort() {},
    objectStore: () => ({
      delete(key: string) {
        deleted.push(key);
        if (deleted.length === 2) started.resolve();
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
  const pending = deleteFloorPlanImageBlob('default', true);
  await started.promise;
  assert.equal(transactions, 1);
  assert.equal(deleted[0], 'profile:default');
  assert.notEqual(deleted[1], deleted[0]);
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


test('下载完所有离线子资源但没有 Worker 接管时，状态保持暂停', async (t) => {
  const storage = memoryStorage();
  const version = '1234abcd';
  const url = '/assets/index-abc.js';
  const cacheName = `mingyu-v2-static-${version}`;
  const resources = new Map([[url, new Response('entry', { headers: { 'content-type': 'application/javascript' } })]]);
  const cacheStorage = {
    async keys() { return [cacheName]; },
    async open(name: string) {
      assert.equal(name, cacheName);
      return { async match(path: string) { return resources.get(path)?.clone(); } };
    },
  };
  setGlobal(t, 'window', { caches: cacheStorage });
  setGlobal(t, 'caches', cacheStorage);
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'navigator', { onLine: true, serviceWorker: { controller: null } });
  setGlobal(t, 'fetch', async () => Response.json({
    version, coreAssets: [{ url, bytes: 5 }], characterAssets: [],
  }));
  await prepareOfflinePack();
  assert.equal(getPwaSnapshot().offlinePhase, 'paused');
  assert.equal(storage.getItem('mingyu.pwa.offlineReadyVersion'), null);
});
