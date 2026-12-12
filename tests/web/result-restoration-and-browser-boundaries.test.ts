import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test, type TestContext, describe } from 'node:test';
import { type AgentApiMessage } from '../../src/ai';
import { createCdpConnection } from '../../scripts/browser-cdp.mjs';
import { buildInitialRangeSeed, resolveRangeScanLocation, resolveScanEndpoints, BirthRangeScanPanel } from '../../src/app/components/BirthRangeScanPanel';
import { deleteFloorPlanImageBlob } from '../../src/app/components/fengshui/fengshui-store';
import { restoreResultFromLocationAction, type ActiveResultMeta } from '../../src/app/workspace-result-restore';
import { loadResultSnapshot, parseWorkspaceLocation, saveResultSnapshot } from '../../src/app/workspace-router';
import { launchExternalAiClient } from '../../src/web/external-ai-share';
import { qizhengRangeInput } from '../../src/schemas/birth';
import { wholeSecondIso } from '../../src/schemas/shared';
import { calculateLifetime } from '../../src/systems/qimen/lifetime/chart';
import { qizhengRange } from '../../src/systems/qizheng-range';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import {
  createDefaultPersonalCase,
  loadDivinationRecords,
  loadDivinationRecordResult,
  saveDivinationRecord,
  getPersonalCaseById,
  PersonalCaseConflictError,
  savePersonalCase,
  withCaseRecordsWriteLock,
} from '../../src/web/workspace/cases-store';
import { resolveChartEditTarget, PERSONAL_CHART_TABS } from '../../src/web/workspace/chart-tabs';
import { commitAgentSessions, createEmptyAgentSession, loadAgentSessions, mergeCompletedAgentTurn } from '../../src/web/web-agent-storage';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';
import { assembleMultiCompatResult, DEFAULT_COMPAT_SYSTEMS, readSavedCompatSystems, type CompatComputedEntry } from '../../src/web/workspace/multi-compat';
import worker from '../../src/worker';
import { registerHooks } from 'node:module';
import {
  buildResultPageRepromptRequest,
  buildPromptFollowUps,
  buildRepromptOptions,
  estimatePromptTokens,
  formatPromptForTier,
  resolveResultQuestion,
  transformResultPrompt,
} from '../../src/app/components/result/result-prompt';
import { calculate } from '../../src/calculate';
import { loadGlobalRules, applyGlobalRulesToPayload, DEFAULT_GLOBAL_RULES, saveGlobalRules } from '../../src/web/web-settings';
import { buildResultPageInputKey, calculateResult } from '../../src/app/components/result/calculate-result';
import { chartPromptMessages } from '../../src/app/components/shared/useStreamingChartReading';
import { createResultState } from '../../src/app/components/result/result-state';
import { resolveInitialPromptTier } from '../../src/prompt/prompt-tiers';
import { DEFAULT_SUPPLEMENTARY_VALUES } from '../../src/web/workspace/supplementary-info';
import { reprompt } from '../../src/core';
import { persistOptionalPersonCase, normalizeInitialPerson } from '../../src/app/components/person/person-form-helpers';
import { BOARD_DENSITY_STORAGE_KEY, readBoardDensity, writeBoardDensity } from '../../src/app/components/boards/shared/board-density';
import { buildBaziRelationGraph } from '../../src/app/components/boards/natal-east/bazi-relations-graph';
import { buildCompatibilityChartPayload, buildPersonalChartPayload } from '../../src/web/workspace/case-payload-adapters';
import { hydrateResultState } from '../../src/app/components/result/restore-result-state';
import { loadBrowserStyles, renderBoard } from './render-board';
import { formatPersonalBoardTitle } from '../../src/app/components/boards/shared/types';
import { createBirthPlaceModal } from '../../src/app/contexts/WorkspaceModalContext';
import { protectDialogLayer } from '../../src/components/ui/select-utils';
import { buildSelectionFromDistrict, getBirthPlaceCascadeIndex } from '../../src/web/workspace/birth-place-index';
import { toV2BirthPayload, listCaseBirthRepeatedOffsets, validatePersonalCase } from '../../src/web/workspace/case-birth';
import { PERSONAL_CASES_STORAGE_KEY, decodePersonalCase, COMPATIBILITY_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { ensureCaseLocationResolverLoaded } from '../../src/web/workspace/case-location-loader';
import { preparePersonalCase } from '../../src/web/workspace/cases-conflict-merge';
import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FortunePage } from '../../src/app/components/FortunePage';
import { buildFortuneReportKey, FORTUNE_REPORT_STORAGE_KEY, readSavedFortuneReports, writeSavedFortuneReport } from '../../src/web/workspace/fortune-storage';
import { ChartInputView, type ChartInputViewProps } from '../../src/app/views/ChartInputView';
import { importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { encodeBackupPayload } from '../../src/web/workspace/workspace-migrations';
import {
  runMultiHecan,
  ALL_HECAN_SYSTEMS,
  assembleMultiHecanResult,
  getAvailableHecanSystems,
  toggleHecanSystem,
  type HecanComputedEntry,
  type HecanSystemId,
} from '../../src/web/workspace/multi-hecan';
import { distillPromptForAgent, distillPromptForUser, splitPromptIntoSystemAndUser } from '../../src/prompt/prompt-profile';
import { generateChartFollowUps } from '../../src/router-model/local-agent';
import { resolveFocusPresetsForContext } from '../../src/systems/focus-presets';

describe("result restoration and browser boundaries", () => {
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

  test('冷启动巴黎档案等待地点库，未知地点不能获得默认北京坐标', () => {
    const script = `
      import assert from 'node:assert/strict';
      import { buildInitialRangeSeed, resolveRangeScanLocation, resolveScanEndpoints } from './src/app/components/person/range-scan-input';
      const paris = { birthPlace: '巴黎', year: '1990', month: '7', day: '1' };
      assert.equal(buildInitialRangeSeed(paris).location, null);
      const resolved = await resolveRangeScanLocation(paris);
      assert.ok(resolved);
      assert.ok(resolved.longitude > 2 && resolved.longitude < 3);
      assert.ok(resolved.latitude > 48 && resolved.latitude < 49);
      assert.deepEqual(resolved.zone, { timeZoneId: 'Europe/Paris' });
      assert.equal(resolveScanEndpoints('1990-07-01', '10:00:00', '10:00:01', resolved.zone).start.timezone, 2);
      assert.equal(await resolveRangeScanLocation({ birthPlace: '这不是地点 000000' }), null);
    `;
    const child = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', script], {
      cwd: new URL('../..', import.meta.url), encoding: 'utf8', timeout: 30_000,
    });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
  });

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
    const pending = launchExternalAiClient({ webUrl }, '提示词');
    popup.closed = true;
    copy.resolve();
    const fallback = { copied: true, mode: 'none', webUrl };
    assert.deepEqual(await pending, fallback);
    popup.closed = false;
    assert.deepEqual(await launchExternalAiClient({ webUrl }, '提示词'), fallback);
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

  describe('history restore and settings', () => {
    function setGlobal(t: TestContext, key: string, value: unknown) {
      const previous = Object.getOwnPropertyDescriptor(globalThis, key);
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
      t.after(() => {
        if (previous) Object.defineProperty(globalThis, key, previous);
        else Reflect.deleteProperty(globalThis, key);
      });
    }

    function mockImports(t: TestContext, modules: Record<string, Record<string, object>>) {
      const registry = `r8-test:${t.name}`;
      setGlobal(t, registry, modules);
      const hook = registerHooks({
        resolve(specifier, context, next) {
          const parent = context.parentURL?.split('/').at(-1) ?? '';
          const replacement = modules[parent]?.[specifier];
          if (!replacement) return next(specifier, context);
          const path = [registry, parent, specifier].map((part) => `[${JSON.stringify(part)}]`).join('');
          const source = Object.keys(replacement).map((key) => `export const ${key} = globalThis${path}.${key};`).join('\n');
          return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
        },
      });
      t.after(() => hook.deregister());
    }

    function memoryStorage(t: TestContext) {
      const values = new Map<string, string>();
      const storage = {
        getItem: (key: string) => values.get(key) ?? null,
        setItem(key: string, value: string) { values.set(key, value); },
        removeItem: (key: string) => values.delete(key),
      } as Storage;
      setGlobal(t, 'localStorage', storage);
      return storage;
    }

    class TestElement extends EventTarget {
      classList = { toggle() {}, remove() {} };
      attributes = new Map<string, string>();
      hidden = false;
      textContent = '';
      value = '';

      setAttribute(key: string, value: string) { this.attributes.set(key, value); }
      getAttribute(key: string) { return this.attributes.get(key) ?? null; }
      removeAttribute(key: string) { this.attributes.delete(key); }
      append() {}
      appendChild() {}
      replaceChildren() {}
      querySelectorAll() { return []; }
    }

    function reactHarness(t: TestContext) {
      const slots: unknown[] = [];
      const effects = new Map<number, { deps: readonly unknown[]; cleanup?: () => void }>();
      const queue: (() => void)[] = [];
      let cursor = 0;
      const useState = <T>(initial: T | (() => T)) => {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
        return [slots[slot] as T, (value: T | ((previous: T) => T)) => {
          slots[slot] = typeof value === 'function' ? (value as (previous: T) => T)(slots[slot] as T) : value;
        }] as const;
      };
      const useEffect = (run: () => void | (() => void), deps: readonly unknown[]) => {
        const slot = cursor++;
        const previous = effects.get(slot);
        if (previous?.deps.length === deps.length && deps.every((value, i) => Object.is(value, previous.deps[i]))) return;
        queue.push(() => {
          previous?.cleanup?.();
          effects.set(slot, { deps, cleanup: run() || undefined });
        });
      };
      t.after(() => [...effects.values()].reverse().forEach(({ cleanup }) => cleanup?.()));
      return {
        hooks: {
          useState, useEffect, useLayoutEffect: useEffect,
          useRef: <T>(current: T) => useState({ current })[0],
          useMemo: <T>(factory: () => T) => useState(factory)[0],
          useCallback: <T>(callback: T) => callback,
          useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
        },
        render<T>(component: () => T) {
          cursor = 0;
          const rendered = component();
          queue.splice(0).forEach((run) => run());
          return rendered;
        },
      };
    }

    function findProps(tree: unknown, matches: (props: Record<string, unknown>) => boolean): Record<string, unknown> | undefined {
      if (Array.isArray(tree)) {
        for (const child of tree) {
          const found = findProps(child, matches);
          if (found) return found;
        }
      } else if (tree && typeof tree === 'object' && 'props' in tree) {
        const props = tree.props as Record<string, unknown>;
        return matches(props) ? props : findProps(props.children, matches);
      }
    }

    test('backup resets an equal saved Settings draft, updates tab destinations and syncs the mounted Me switch', async (t) => {
      const workspace = reactHarness(t);
      const modal = reactHarness(t);
      const route = reactHarness(t);
      const navigation = reactHarness(t);
      const me = reactHarness(t);
      const storage = memoryStorage(t);
      const root = new TestElement();
      const themeObservers = new Set<() => void>();
      setGlobal(t, 'document', { documentElement: root });
      setGlobal(t, 'window', Object.assign(new EventTarget(), {
        localStorage: storage, location: { pathname: '/me', search: '' }, requestAnimationFrame: () => 1,
      }));
      setGlobal(t, 'navigator', { onLine: false });
      setGlobal(t, 'MutationObserver', class {
        constructor(private readonly callback: () => void) {}
        observe(target: unknown, options: MutationObserverInit) {
          assert.equal(target, root);
          assert.deepEqual(options.attributeFilter, ['data-theme']);
          themeObservers.add(this.callback);
        }
        disconnect() { themeObservers.delete(this.callback); }
      });
      mockImports(t, {
        'useWorkspacePreferences.ts': { react: workspace.hooks },
        'SettingsModal.tsx': { react: modal.hooks, './settings/SettingsAiTab': { SettingsAiTab() {} } },
        'useWorkspaceRouteState.ts': { react: route.hooks },
        'useWorkspaceBrowserNavigation.ts': {
          react: navigation.hooks,
          './useEdgeSwipeBack': { useEdgeSwipeBack() {} },
          './useModalBackDismiss': { closeWorkspacePortalModals() {} },
        },
        'MePage.tsx': { react: me.hooks },
      });
      const { useWorkspacePreferences } = await import('../../src/app/hooks/useWorkspacePreferences');
      const { useWorkspaceRouteState } = await import('../../src/app/hooks/useWorkspaceRouteState');
      const { useWorkspaceBrowserNavigation } = await import('../../src/app/hooks/useWorkspaceBrowserNavigation');
      const { SettingsModal } = await import('../../src/app/components/SettingsModal');
      const { MePage } = await import('../../src/app/components/MePage');
      const catalog = await import('../../src/app/workspace-catalog');
      const { BACKUP_FORMAT_TAG, importLocalDataBackupAsync } = await import('../../src/web/workspace/data-backup');
      const initial = { ...catalog.DEFAULT_WORKSPACE_PREFERENCES, theme: 'jade' as const };
      catalog.saveWorkspacePreferences(initial);
      catalog.setDisplayThemeMode('light');
      const prefs = () => workspace.render(useWorkspacePreferences).preferences;
      const renderRoute = () => route.render(() => useWorkspaceRouteState(prefs()));
      const initialRoute = renderRoute();
      initialRoute.setPreferredPersonalChartTab('astrolabe');
      initialRoute.setCurrentDivinationMethod('tarot');
      let saved: typeof initial | undefined;
      const workspacePrefs = prefs();
      const settings = () => modal.render(() => SettingsModal({
        open: true, preferences: workspacePrefs, birthPlaceModal: {} as never,
        onOpenAiConnect() {}, onOpenChange() {}, onSaveAll(next) { saved = next as typeof initial; },
      }));
      const general = () => findProps(settings(), (props) => 'draft' in props && 'colorScheme' in props)!;
      const noop = () => {};
      const meSwitch = () => findProps(me.render(() => MePage({
        activeCase: null, caseCount: 0, historyCount: 0, aiActive: false,
        onOpenCases: noop, onNewCase: noop, onOpenCaseChart: noop, onOpenHistory: noop, onOpenTools: noop,
        onOpenFortune: noop, onOpenConnect: noop, onOpenSettings: noop,
      })), (props) => props['aria-label'] === '切换深色模式')!;
      assert.equal(meSwitch().checked, false);
      function restore(preferences: typeof workspacePrefs, mode: 'dark' | 'light') {
        return importLocalDataBackupAsync(JSON.stringify({
          format: BACKUP_FORMAT_TAG, schemaVersion: 1,
          items: { mingyu_workspace_preferences_v5: JSON.stringify(preferences), 'mingyu-theme-mode': mode },
        }), storage);
      }
      assert.equal((await restore(initial, 'dark')).settingsRestored, 2);
      assert.deepEqual(general().draft, initial);
      assert.equal(general().colorScheme, 'dark');
      const edited = { ...initial, theme: 'indigo', defaultChartFeature: 'ziwei', defaultDivinationFeature: 'tarot' };
      (general().setDraft as (value: unknown) => void)(edited);
      assert.deepEqual(saved, edited);
      assert.equal(meSwitch().checked, true);
      assert.equal(renderRoute().preferredPersonalChartTab, initial.defaultChartFeature);
      assert.equal(renderRoute().currentDivinationMethod, initial.defaultDivinationFeature);

      const next = { ...initial, defaultChartFeature: 'ziwei', defaultDivinationFeature: 'tarot' } as const;
      assert.equal((await restore(next, 'light')).settingsRestored, 2);
      assert.equal(meSwitch().checked, false);
      catalog.setDisplayThemeMode('dark');
      for (const observer of themeObservers) observer();
      assert.equal(meSwitch().checked, true);

      const routeAfterRestore = renderRoute();
      assert.equal(routeAfterRestore.activeRoute, initialRoute.activeRoute);
      const destinations: string[] = [];
      const { domainTabs } = navigation.render(() => useWorkspaceBrowserNavigation(
        routeAfterRestore, {} as never, {} as never, prefs(), {} as never,
        { navigateToRoute: (_route, options) => { destinations.push(String(options?.method)); } } as Parameters<typeof useWorkspaceBrowserNavigation>[5],
        {} as never,
      ));
      domainTabs.find(({ id }) => id === 'personal-chart')!.onClick();
      domainTabs.find(({ id }) => id === 'divination')!.onClick();
      assert.deepEqual(destinations, ['ziwei', 'tarot']);
    });
  });

  test('result cache keys partition fortune charts by the selected timing mode', () => {
    const guidance = loadGlobalRules().prompt;
    const state = createResultState(() => '');
    const payload = { question: '未来如何', birth: { year: 1990 } };
    state.selectedTimingMode = 'auto';
    const automatic = buildResultPageInputKey('bazi', payload, guidance, state);
    const otherMethod = buildResultPageInputKey('liuyao', payload, guidance, state);

    state.selectedTimingMode = 'natal';
    const natal = buildResultPageInputKey('bazi', payload, guidance, state);
    assert.notEqual(natal, automatic);
    assert.equal(buildResultPageInputKey('liuyao', payload, guidance, state), otherMethod);

    state.selectedTimingMode = 'auto';
    assert.equal(buildResultPageInputKey('bazi', payload, guidance, state), automatic);
  });

  test('prompt transformations estimate tokens, filter tiers, and preserve explicit questions', () => {
    assert.equal(estimatePromptTokens(''), 0);
    assert.equal(estimatePromptTokens('字'.repeat(100)), 70);
    assert.equal(estimatePromptTokens('a'.repeat(100)), 30);

    const raw = '【盘面】\n盘面事实\n\n【岁运神煞】\n次要推导\n\n【典籍参考】\n典籍正文\n\n【问题】\n我的问题';
    const brief = formatPromptForTier(raw, 'brief', '');
    assert.match(brief, /盘面事实/);
    assert.doesNotMatch(brief, /次要推导|典籍正文|我的问题/);
    const standard = formatPromptForTier(raw, 'standard', '我的问题');
    assert.match(standard, /次要推导/);
    assert.match(standard, /我的问题/);
    assert.doesNotMatch(standard, /典籍正文/);
    assert.match(formatPromptForTier(raw, 'deep', '我的问题'), /典籍正文/);

    assert.equal(resolveResultQuestion('liuyao', { question: '原问题' }, ' 新问题 ', null), '新问题');
    assert.equal(resolveResultQuestion('liuyao', { question: '未指定具体问题' }, '',
      { mode: 'divination', activeMethod: 'liuyao', question: '上下文问题' }), '上下文问题');
  });

  test('prompt transformations inject a framework once and construct reprompt options and follow-ups', () => {
    const state = { currentCtx: null, questionDraft: '我适合什么职业方向？', promptDensityTier: 'standard' as const };
    const raw = '【盘面】\n盘面事实';
    const framed = transformResultPrompt(raw, 'bazi', state);
    assert.match(framed, /【指定解读框架：/);
    assert.equal(transformResultPrompt(framed, 'bazi', state).match(/【指定解读框架：/g)?.length, 1);
    assert.doesNotMatch(transformResultPrompt(raw, 'bazi', { ...state, promptDensityTier: 'brief' }), /【指定解读框架：/);
    assert.doesNotMatch(transformResultPrompt(raw, 'bazi', { ...state, promptDensityTier: 'deep' }), /【指定解读框架：/);

    const promptOptions = buildRepromptOptions('liuyao', '工作跳槽是否顺利？', DEFAULT_SUPPLEMENTARY_VALUES, true, { custom: 1 });
    assert.deepEqual(promptOptions, { custom: 1, includeClassics: true, liuyaoTemplate: 'shiye' });
    const timeBasis = { source: 'original' };
    const currentTime = '2026-06-01T00:00:00.000Z';
    const latestResult = { data: {}, timeBasis, promptOptions: { includeClassics: false } };
    const latestPayload = { outputLanguage: 'en' };
    assert.deepEqual(buildResultPageRepromptRequest('liuyao', '新问题', currentTime, { latestPayload, latestResult }, promptOptions), {
      method: 'liuyao', question: '新问题', result: {
        method: 'liuyao', currentTime, ...latestResult, outputLanguage: undefined,
      },
      outputLanguage: 'en', prompt: promptOptions,
    });
    const suggestions = buildPromptFollowUps('liuyao', latestResult, 'general', 2026);
    assert.equal(suggestions.length, 3);
    assert.deepEqual(Object.keys(suggestions[0]!), ['label', 'question', 'reason']);
    assert.deepEqual(buildPromptFollowUps('liuyao', null, 'general', 2026), []);
  });

  test('personal suyao prompt transformation routes directly without astrolabe-synastry remapping', () => {
    const suyaoPrompt = transformResultPrompt('【宿曜】\n本命宿资料', 'suyao', {
      currentCtx: { mode: 'personal', activeMethod: 'suyao', question: '' },
      questionDraft: '看看近况如何',
      promptDensityTier: 'standard',
    });
    assert.doesNotMatch(suyaoPrompt, /双人合盘关系/);
  });

  test('builtin AI mode defaults standard preset to brief without overriding explicit user presets', () => {
    assert.equal(resolveInitialPromptTier({ preset: 'standard', defaultTier: 'standard' }, true, true), 'brief');
    assert.equal(resolveInitialPromptTier({ preset: 'standard', defaultTier: 'standard' }, true, false), 'standard');
    assert.equal(resolveInitialPromptTier({ preset: 'classics', defaultTier: 'deep' }, true, true), 'deep');
    assert.equal(resolveInitialPromptTier({ preset: 'classics', defaultTier: 'deep' }, false, true), 'standard');
    assert.equal(resolveInitialPromptTier({ preset: 'custom', defaultTier: 'standard' }, true, true), 'standard');
  });

  test('chartPromptMessages aligns contract and framework headings onto unified H2 format without conflicts', () => {
    const withFramework = chartPromptMessages('【盘面】\n事实\n\n【解读与交付契约】\n1. 输出格式：严格按下方【指定解读框架】分步输出。\n\n【指定解读框架：测试】\n## 结论\n- 要点');
    assert.equal((withFramework[0]!.content.match(/###/g) ?? []).length, 0);
    assert.match(withFramework[0]!.content, /## 标题/);
    assert.equal((withFramework[0]!.content.match(/【在线报告排版】/g) ?? []).length, 1);

    const withContract = chartPromptMessages('【盘面】\n事实\n\n【解读与交付契约】\n1. 核心结论\n2. 输出格式：① 核心结论 → ② 关键依据\n\n【问题】\n如何？');
    assert.equal((withContract[0]!.content.match(/【在线报告排版】/g) ?? []).length, 0);
    assert.match(withContract[0]!.content, /> 一句话核心结论.*## 标题/);
  });

  describe('temporary case and astrology results', () => {
    const birth = { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const reference = { kind: 'year' as const, year: 2031 };

    test('保存已有命例档案失败时降级为临时资料，避免 URL 继续绑定原 caseId', () => {
      const editedDraft = createDefaultPersonalCase({
        id: 'case-existing-1',
        name: '已修改草稿',
        year: '1992',
        isTemporary: false,
      });

      const downgraded = persistOptionalPersonCase({
        shouldSaveToCase: () => true,
        saveToCasesStore: () => {
          throw new Error('QuotaExceededError');
        },
        getPerson: () => ({ ...editedDraft }),
      });
      assert.equal(downgraded.id, 'temporary');
      assert.equal(downgraded.isTemporary, true);
      assert.equal(downgraded.name, '已修改草稿');
      assert.equal(downgraded.year, '1992');

      const savedResult = createDefaultPersonalCase({
        id: 'case-existing-1',
        name: '已保存档案',
        isTemporary: false,
      });
      const persisted = persistOptionalPersonCase({
        shouldSaveToCase: () => true,
        saveToCasesStore: () => savedResult,
        getPerson: () => editedDraft,
      });
      assert.equal(persisted.id, 'case-existing-1');
      assert.equal(persisted.isTemporary, false);

      let saveCalled = false;
      const skippedSave = persistOptionalPersonCase({
        shouldSaveToCase: () => false,
        saveToCasesStore: () => {
          saveCalled = true;
          return savedResult;
        },
        getPerson: () => ({ ...editedDraft }),
      });
      assert.equal(saveCalled, false);
      assert.equal(skippedSave.id, 'case-existing-1');
    });

    test("当前快照追问要求已计算的法达星限与古典证据", async () => {
      const onlyFirdaria = await calculate('astrolabe', {
        question: '仅看古典法达',
        birth,
        flow: { reference, techniques: ['firdaria'] },
      });
      const strippedCurrent = JSON.parse(JSON.stringify(onlyFirdaria.data)) as Record<string, unknown>;
      delete (strippedCurrent.flow as Record<string, unknown>).firdaria;
      await assert.rejects(
        () => reprompt({ method: 'astrolabe', question: '追问', result: { ...onlyFirdaria, data: strippedCurrent } }),
        /不一致/,
      );

      // Even when classicalDignities is also stripped, explicit techniques: ['firdaria'] still requires flow.firdaria.
      const strippedBoth = JSON.parse(JSON.stringify(strippedCurrent)) as Record<string, unknown>;
      delete strippedBoth.classicalDignities;
      await assert.rejects(
        () => reprompt({ method: 'astrolabe', question: '追问', result: { ...onlyFirdaria, data: strippedBoth } }),
        /不一致/,
      );

      const defaultFlowRes = await calculate('astrolabe', {
        question: '默认推运核对',
        birth,
        flow: { reference },
      });
      const strippedDefault = JSON.parse(JSON.stringify(defaultFlowRes.data)) as Record<string, unknown>;
      delete (strippedDefault.flow as Record<string, unknown>).firdaria;
      await assert.rejects(
        () => reprompt({ method: 'astrolabe', question: '追问', result: { ...defaultFlowRes, data: strippedDefault } }),
        /不一致/,
      );
    });

    test('省略 flow.techniques 时 flow.selected 包含 firdaria，按 selected 重算结果一致', async () => {
      const first = await calculate('astrolabe', {
        question: '默认推运列表核对',
        birth,
        flow: { reference },
      });
      assert.deepEqual(first.data.flow?.selected, ['transit', 'solar-return', 'secondary', 'solar-arc', 'firdaria']);
      assert.ok(first.data.flow?.firdaria);

      const second = await calculate('astrolabe', {
        question: '默认推运列表核对',
        birth,
        flow: { reference, techniques: first.data.flow!.selected },
      });
      assert.deepEqual(second.data.flow, first.data.flow);
    });
  });
});

describe("bazi relations and density", () => {
  function installMemoryStorage(t: TestContext) {
    const map = new Map<string, string>();
    const storage: Storage = {
      get length() { return map.size; },
      clear() { map.clear(); },
      key: (index) => Array.from(map.keys())[index] ?? null,
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => { map.set(key, value); },
      removeItem: (key) => { map.delete(key); },
    };
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
    t.after(() => {
      writeBoardDensity('simple', storage);
      if (original) Object.defineProperty(globalThis, 'localStorage', original);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    });
    return storage;
  }

  test('buildBaziRelationGraph 识别干支合冲刑害破、去重半合并保证轨道不重叠', () => {
    const graph = buildBaziRelationGraph([
      { key: 'year', label: '年柱', gan: '甲', zhi: '申' },
      { key: 'month', label: '月柱', gan: '己', zhi: '子' },
      { key: 'day', label: '日柱', gan: '庚', zhi: '辰' },
      { key: 'hour', label: '时柱', gan: '乙', zhi: '酉' },
      { key: 'dayun', label: '大运', gan: '辛', zhi: '午' },
      { key: 'liunian', label: '流年', gan: '甲', zhi: '午' },
      { key: 'liuyue', label: '流月', gan: '癸', zhi: '未' },
    ]);

    const stemLabels = graph.stemEdges.map((edge) => edge.label);
    assert.ok(stemLabels.includes('合化土'));
    assert.ok(stemLabels.includes('合化金'));
    assert.ok(stemLabels.includes('相冲'));

    const branchLabels = graph.branchEdges.map((edge) => edge.label);
    assert.ok(branchLabels.includes('三合水'));
    assert.ok(!branchLabels.includes('半合水'), '三合已覆盖同五行半合时不再重复');
    assert.ok(branchLabels.includes('六合土'));
    assert.ok(branchLabels.includes('相冲'));
    assert.ok(branchLabels.includes('相破'));
    assert.ok(branchLabels.includes('自刑'));
    assert.ok(branchLabels.includes('相害'));

    assert.ok(graph.stemNotes.some((note) => note.includes('甲己可合化为土')));
    assert.ok(graph.branchNotes.some((note) => note.includes('申子辰三合水局')));

    for (const edges of [graph.stemEdges, graph.branchEdges]) {
      const byTrack = new Map<number, typeof edges>();
      for (const edge of edges) {
        const list = byTrack.get(edge.track) ?? [];
        list.push(edge);
        byTrack.set(edge.track, list);
      }
      for (const list of byTrack.values()) {
        const ordered = [...list].sort((a, b) => a.minCol - b.minCol);
        for (let i = 1; i < ordered.length; i++) {
          assert.ok(
            ordered[i]!.minCol > ordered[i - 1]!.maxCol,
            `轨道 ${ordered[i]!.track} 发生重叠: ${ordered[i - 1]!.id} vs ${ordered[i]!.id}`,
          );
        }
      }
    }
  });

  test('盘面详略偏好默认 simple 且可通过 localStorage 持久化并联动五大重型盘面', async (t) => {
    const storage = installMemoryStorage(t);
    loadBrowserStyles(t);

    assert.equal(readBoardDensity(storage), 'simple');
    assert.equal(writeBoardDensity('detailed', storage), true);
    assert.equal(storage.getItem(BOARD_DENSITY_STORAGE_KEY), 'detailed');
    assert.equal(readBoardDensity(storage), 'detailed');
    writeBoardDensity('simple', storage);

    const [
      { BaziBoard },
      { ZiweiBoard },
      { QimenBoard },
      { HexagramBoard },
      { AstrolabeBoard },
    ] = await Promise.all([
      import('../../src/app/components/boards/natal-east/BaziBoard'),
      import('../../src/app/components/boards/natal-east/ZiweiBoard'),
      import('../../src/app/components/boards/traditional/QimenBoard'),
      import('../../src/app/components/boards/traditional/HexagramBoard'),
      import('../../src/app/components/boards/astro/AstrolabeBoard'),
    ]);

    const sample = createDefaultPersonalCase({
      name: '白术',
      gender: 'male',
      calendar: 'solar',
      year: '1990',
      month: '1',
      day: '1',
      birthHour: '12',
      birthMinute: '0',
      birthSecond: '0',
      birthPlace: '北京市',
      longitude: 116.4,
      latitude: 39.9,
      timezone: 8,
    });

    const [baziRes, ziweiRes, astroRes, qimenRes, liuyaoRes] = await Promise.all([
      calculate('bazi', buildPersonalChartPayload(sample, 'bazi', '八字详略测试')),
      calculate('ziwei', buildPersonalChartPayload(sample, 'ziwei', '紫微详略测试')),
      calculate('astrolabe', buildPersonalChartPayload(sample, 'astrolabe', '星盘详略测试')),
      calculate('qimen', {
        question: '奇门详略测试',
        divinationTime: '2026-06-15T12:00:00+08:00',
        qimen: { method: 'zhuanpan', scope: 'hour', juMethod: 'chaibu' },
      }),
      calculate('liuyao', {
        question: '六爻详略测试',
        divinationTime: '2026-06-15T12:00:00+08:00',
        liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 8, 6] },
      }),
    ]);

    writeBoardDensity('simple', storage);
    const baziSimple = await renderBoard(BaziBoard, { method: 'bazi', data: baziRes.data, result: baziRes, personName: '白术' });
    assert.match(baziSimple, /排盘详略切换/);
    assert.match(baziSimple, /合化冲关系图/);
    assert.match(baziSimple, /日主强弱/);
    assert.doesNotMatch(baziSimple, /含藏干五行力量分布/);
    assert.doesNotMatch(baziSimple, /胎元/);
    assert.doesNotMatch(baziSimple, />纳音</);

    const ziweiSimple = await renderBoard(ZiweiBoard, { method: 'ziwei', data: ziweiRes.data, result: ziweiRes, personName: '白术' });
    assert.match(ziweiSimple, /排盘详略切换/);
    assert.doesNotMatch(ziweiSimple, /aria-label="生年四化总览"/);

    const qimenSimple = await renderBoard(QimenBoard, { method: 'qimen', data: qimenRes.data });
    assert.match(qimenSimple, /排盘详略切换/);
    assert.match(qimenSimple, /忌避方位/);
    assert.doesNotMatch(qimenSimple, /应期参考/);
    assert.doesNotMatch(qimenSimple, /吉门：开\/休\/生/);
    assert.doesNotMatch(qimenSimple, /暗癸/);

    const liuyaoSimple = await renderBoard(HexagramBoard, { method: 'liuyao', data: liuyaoRes.data });
    assert.match(liuyaoSimple, /排盘详略切换/);
    assert.match(liuyaoSimple, /hx-ly-overview-grid/);
    assert.match(liuyaoSimple, /本卦 · 主/);
    assert.match(liuyaoSimple, /变卦 · 变/);
    assert.doesNotMatch(liuyaoSimple, /旺衰 \/ 神态/);
    assert.doesNotMatch(liuyaoSimple, /互卦 · 中/);
    assert.doesNotMatch(liuyaoSimple, /常用神煞/);

    const astroSimple = await renderBoard(AstrolabeBoard, { method: 'astrolabe', data: astroRes.data, result: astroRes, personName: '白术' });
    assert.match(astroSimple, /排盘详略切换/);
    assert.match(astroSimple, /太阳/);
    assert.doesNotMatch(astroSimple, /十二宫宫头星座与宫主飞宫/);
    assert.doesNotMatch(astroSimple, /南交点/);

    writeBoardDensity('detailed', storage);
    const baziDetailed = await renderBoard(BaziBoard, { method: 'bazi', data: baziRes.data, result: baziRes, personName: '白术' });
    assert.match(baziDetailed, /合化冲关系图/);
    assert.match(baziDetailed, /含藏干五行力量分布/);
    assert.match(baziDetailed, /胎元/);
    assert.match(baziDetailed, />纳音</);
    assert.match(baziDetailed, /bazi-hidden-item grid grid-cols-/);
    assert.match(baziDetailed, /bazi-stem-revealed/);

    const ziweiDetailed = await renderBoard(ZiweiBoard, { method: 'ziwei', data: ziweiRes.data, result: ziweiRes, personName: '白术' });
    assert.match(ziweiDetailed, /aria-label="生年四化总览"/);

    const qimenDetailed = await renderBoard(QimenBoard, { method: 'qimen', data: qimenRes.data });
    assert.match(qimenDetailed, /吉门：开\/休\/生/);
    assert.match(qimenDetailed, /应期参考/);
    assert.match(qimenDetailed, /暗癸/);

    const liuyaoDetailed = await renderBoard(HexagramBoard, { method: 'liuyao', data: liuyaoRes.data });
    assert.match(liuyaoDetailed, /旺衰 \/ 神态/);
    assert.match(liuyaoDetailed, /常用神煞/);
    assert.match(liuyaoDetailed, /天乙贵人/);
    assert.match(liuyaoDetailed, /本卦 · 主[\s\S]*互卦 · 中[\s\S]*变卦 · 变/);

    const astroDetailed = await renderBoard(AstrolabeBoard, { method: 'astrolabe', data: astroRes.data, result: astroRes, personName: '白术' });
    assert.match(astroDetailed, /十二宫宫头星座与宫主飞宫/);
    assert.match(astroDetailed, /南交点/);
  });

  test('扩展盘面与合盘详略开关联动：其余重型盘面与双人合盘只留单一详略切换且合图分壳', async (t) => {
    const storage = installMemoryStorage(t);
    loadBrowserStyles(t);

    const [
      { QizhengBoard },
      { VedicBoard },
      { HumanDesignBoard },
      { MayaBoard },
      { LiurenBoard },
      { TaiyiBoard },
      { MingluWikiBoard },
      { BaziSynastryBoard },
    ] = await Promise.all([
      import('../../src/app/components/boards/astro/QizhengBoard'),
      import('../../src/app/components/boards/astro/VedicBoard'),
      import('../../src/app/components/boards/astro/HumanDesignBoard'),
      import('../../src/app/components/boards/astro/MayaBoard'),
      import('../../src/app/components/boards/traditional/LiurenBoard'),
      import('../../src/app/components/boards/traditional/TaiyiBoard'),
      import('../../src/app/components/boards/natal-east/MingluWikiBoard'),
      import('../../src/app/components/boards/natal-east/SynastryBoards'),
    ]);

    const p1 = createDefaultPersonalCase({
      name: '甲方', gender: 'male', calendar: 'solar',
      year: '1990', month: '5', day: '15', birthHour: '12', birthMinute: '0', birthSecond: '0',
      birthPlace: '北京市', longitude: 116.4, latitude: 39.9, timezone: 8,
    });
    const p2 = createDefaultPersonalCase({
      name: '乙方', gender: 'female', calendar: 'solar',
      year: '1992', month: '8', day: '12', birthHour: '10', birthMinute: '30', birthSecond: '0',
      birthPlace: '上海市', longitude: 121.4737, latitude: 31.2304, timezone: 8,
    });

    const [qzRes, vedicRes, hdRes, mayaRes, lrRes, taiyiRes, mingluRes, baziSynRes] = await Promise.all([
      calculate('qizheng', buildPersonalChartPayload(p1, 'qizheng', '七政测试')),
      calculate('vedic', buildPersonalChartPayload(p1, 'vedic', '印占测试')),
      calculate('human-design', buildCompatibilityChartPayload(p1, p2, 'human-design', '人类图合图测试')),
      calculate('maya', buildCompatibilityChartPayload(p1, p2, 'maya', '玛雅合盘测试')),
      calculate('liuren', { question: '六壬测试', divinationTime: '2026-06-15T12:00:00+08:00' }),
      calculate('taiyi', { question: '太乙测试', currentTime: '2026-06-15T04:00:00Z', taiyi: { scope: 'hour' } }),
      calculate('minglu', { question: '命录测试', ...buildPersonalChartPayload(p1, 'bazi', '命录测试') }),
      calculate('bazi-synastry', buildCompatibilityChartPayload(p1, p2, 'bazi-synastry', '八字合盘测试')),
    ]);

    writeBoardDensity('simple', storage);
    const qzSimple = await renderBoard(QizhengBoard, { method: 'qizheng', data: qzRes.data, result: qzRes, personName: '甲方' });
    assert.match(qzSimple, /排盘详略切换/);
    assert.doesNotMatch(qzSimple, /十干化曜/);
    assert.doesNotMatch(qzSimple, /小限年份对照/);

    const vedicSimple = await renderBoard(VedicBoard, { method: 'vedic', data: vedicRes.data, result: vedicRes, personName: '甲方' });
    assert.match(vedicSimple, /排盘详略切换/);
    assert.doesNotMatch(vedicSimple, /八分格力量/);

    const hdSimple = await renderBoard(HumanDesignBoard, { method: 'human-design', data: hdRes.data, result: hdRes, personName: '甲方' });
    assert.match(hdSimple, /human-design-composite-shell/);
    assert.match(hdSimple, /human-design-board-shell/);
    assert.equal((hdSimple.match(/排盘详略切换/g) ?? []).length, 1);

    const mayaSimple = await renderBoard(MayaBoard, { method: 'maya', data: mayaRes.data, result: mayaRes, personName: '甲方' });
    assert.ok(mayaSimple.indexOf('双人合盘') > 0 && mayaSimple.indexOf('双人合盘') < mayaSimple.indexOf('太阳图腾'));
    assert.doesNotMatch(mayaSimple, /排盘详略切换/);
    assert.match(mayaSimple, /地球家族/);

    const lrSimple = await renderBoard(LiurenBoard, { method: 'liuren', data: lrRes.data });
    assert.doesNotMatch(lrSimple, /排盘详略切换/);
    assert.match(lrSimple, /神煞摘要/);

    const taiyiSimple = await renderBoard(TaiyiBoard, { method: 'taiyi', data: taiyiRes.data });
    assert.doesNotMatch(taiyiSimple, /排盘详略切换/);
    assert.match(taiyiSimple, /十六神方位/);

    const mingluSimple = await renderBoard(MingluWikiBoard, { method: 'minglu', data: mingluRes.data });
    assert.match(mingluSimple, /排盘详略切换/);
    assert.match(mingluSimple, /<details[^>]*class="group"/);

    const baziSynSimple = await renderBoard(BaziSynastryBoard, { method: 'bazi-synastry', data: baziSynRes.data, result: baziSynRes });
    assert.equal((baziSynSimple.match(/排盘详略切换/g) ?? []).length, 1);
    assert.doesNotMatch(baziSynSimple, /跨盘合会成局/);

    writeBoardDensity('detailed', storage);
    const qzDetailed = await renderBoard(QizhengBoard, { method: 'qizheng', data: qzRes.data, result: qzRes, personName: '甲方' });
    assert.match(qzDetailed, /十干化曜/);
  });

  test('合盘默认进入单盘、精选 2 项总览体系并精简提示词', async (t) => {
    installMemoryStorage(t);
    assert.deepEqual(DEFAULT_COMPAT_SYSTEMS, ['bazi-synastry', 'ziwei-synastry']);
    assert.deepEqual(readSavedCompatSystems(), DEFAULT_COMPAT_SYSTEMS);

    const p1 = createDefaultPersonalCase({
      name: '甲方', gender: 'male', calendar: 'solar',
      year: '1990', month: '5', day: '15', birthHour: '12', birthMinute: '0', birthSecond: '0',
      birthPlace: '北京市', longitude: 116.4, latitude: 39.9, timezone: 8,
    });
    const p2 = createDefaultPersonalCase({
      name: '乙方', gender: 'female', calendar: 'solar',
      year: '1992', month: '8', day: '12', birthHour: '10', birthMinute: '30', birthSecond: '0',
      birthPlace: '上海市', longitude: 121.4737, latitude: 31.2304, timezone: 8,
    });

    const state = createResultState();
    assert.equal(state.compatViewMode, 'single');
    hydrateResultState(state, {
      mode: 'compatibility',
      activeMethod: 'bazi-synastry',
      person: p1,
      partner: p2,
      question: '相处重点？',
    });
    assert.equal(state.compatViewMode, 'single');

    hydrateResultState(state, {
      mode: 'compatibility',
      activeMethod: 'bazi-synastry',
      person: p1,
      partner: p2,
      question: '相处重点？',
      viewState: { compatibilityView: 'overview' },
    });
    assert.equal(state.compatViewMode, 'overview');

    const entries: Partial<Record<(typeof DEFAULT_COMPAT_SYSTEMS)[number], CompatComputedEntry>> = {};
    for (const id of DEFAULT_COMPAT_SYSTEMS) {
      const payload = buildCompatibilityChartPayload(p1, p2, id, '适合长期相处吗？', { relationship: 'general' });
      const res = await calculate(id, payload);
      entries[id] = { systemId: id, payload, result: res as CompatComputedEntry['result'] };
    }
    const assembled = assembleMultiCompatResult({
      person1: p1,
      person2: p2,
      selectedSystems: [...DEFAULT_COMPAT_SYSTEMS],
      computedMap: entries,
      relationship: 'general',
      question: '适合长期相处吗？',
    });
    assert.equal(assembled.data.cards.length, 2);
    assert.doesNotMatch(assembled.prompt.text, /【输出要求】|【解读与交付契约】/);

    const overviewPrompt = transformResultPrompt(assembled.prompt.text, 'bazi-synastry', {
      ...state,
      promptDensityTier: 'standard',
      questionDraft: '适合长期相处吗？',
      isCompatOverviewMode: () => true,
    });
    assert.doesNotMatch(overviewPrompt, /【指定解读框架：/);
  });

  test('BaziFortuneFlow 交节流日流时精简显示并保留完整提示', async () => {
    const { formatFlowDayChoice, formatFlowHourChoice } = await import(
      '../../src/app/components/boards/natal-east/BaziFortuneFlow'
    );

    const daySolar = formatFlowDayChoice('12/7（10:52:32起）', '廿九');
    assert.equal(daySolar.title, '12/7');
    assert.equal(daySolar.subtitle, '10:52起');
    assert.equal(daySolar.tooltip, '12/7（10:52:32起） · 廿九');
    assert.equal(daySolar.solarNote, '流日交节 12/7（10:52:32起）');

    const dayNormal = formatFlowDayChoice('12/8', '三十');
    assert.equal(dayNormal.title, '12/8');
    assert.equal(dayNormal.subtitle, '三十');
    assert.equal(dayNormal.tooltip, undefined);

    const hourStart = formatFlowHourChoice('巳时', '10:52:32–11:00:00');
    assert.equal(hourStart.subtitle, '10:52起');
    assert.equal(hourStart.tooltip, '巳时 10:52:32–11:00:00（交节）');

    const hourEnd = formatFlowHourChoice('巳时', '09:00:00–10:52:32');
    assert.equal(hourEnd.subtitle, '10:52前');
    assert.equal(hourEnd.tooltip, '巳时 09:00:00–10:52:32（交节）');

    const hourNormal = formatFlowHourChoice('午时', '11-13');
    assert.equal(hourNormal.subtitle, '11-13');
    assert.equal(hourNormal.tooltip, undefined);
  });

  test('BoardDetailCollectorStore 与 BoardModalTrigger 统一收集口径与无 Provider 回退行为', async (t) => {
    loadBrowserStyles(t);
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { WorkspaceModalProvider } = await import('../../src/app/contexts/WorkspaceModalContext');
    const {
      BoardDetailCollectorProvider,
      BoardDetailCollectorStore,
      BoardModalTrigger,
    } = await import('../../src/app/components/boards/shared/BoardPrimitives');

    const store = new BoardDetailCollectorStore();
    let notifications = 0;
    const unsub = store.subscribe(() => { notifications += 1; });
    store.upsert({ id: 'a', label: '时间依据', title: '时间依据', render: () => 'v1' });
    assert.equal(notifications, 1);
    assert.equal(store.getSnapshot().length, 1);
    store.upsert({ id: 'a', label: '时间依据', title: '时间依据', render: () => 'v2' });
    assert.equal(notifications, 1, '仅更新 render 时不重复触发通知');
    store.upsert({ id: 'b', label: '根气与取用依据', title: '根气依据', render: () => 'r1' });
    assert.equal(notifications, 2);
    assert.equal(store.getSnapshot().map((item) => item.label).join(','), '时间依据,根气与取用依据');
    store.remove('a');
    assert.equal(notifications, 3);
    assert.equal(store.getSnapshot().length, 1);
    unsub();

    const standaloneMarkup = renderToStaticMarkup(
      React.createElement(
        WorkspaceModalProvider,
        null,
        React.createElement(BoardModalTrigger, {
          label: '时间依据',
          facts: [['真太阳时', '12:00']],
        }),
      ),
    );
    assert.match(standaloneMarkup, /wb-detail-trigger-btn/);
    assert.match(standaloneMarkup, /时间依据/);

    const collectedMarkup = renderToStaticMarkup(
      React.createElement(
        WorkspaceModalProvider,
        null,
        React.createElement(
          BoardDetailCollectorProvider,
          null,
          React.createElement(BoardModalTrigger, {
            label: '时间依据',
            facts: [['真太阳时', '12:00']],
          }),
          React.createElement(BoardModalTrigger, {
            label: '经典古籍参断',
            facts: [['来源', '渊海子平']],
          }),
        ),
      ),
    );
    assert.doesNotMatch(collectedMarkup, /wb-detail-trigger-btn/);
  });

  test('getMethodSchoolRuleSections / countCustomizedMethodSchoolRules / resetMethodSchoolRules 按页筛选与局部重置流派规则', async () => {
    const { DEFAULT_GLOBAL_RULES } = await import('../../src/web/web-settings');
    const {
      countCustomizedMethodSchoolRules,
      getMethodSchoolRuleSections,
      resetMethodSchoolRules,
    } = await import('../../src/web/method-school-rules');

    const liurenSections = getMethodSchoolRuleSections('liuren');
    assert.equal(liurenSections.length, 1);
    assert.deepEqual(
      liurenSections[0]!.fields.map((field) => `${field.group}.${field.key}`),
      ['liuren.guiRenTable', 'liuren.dayNightMode', 'liuren.shehaiMode'],
    );

    const qimenZhuanpan = getMethodSchoolRuleSections('qimen', { rules: DEFAULT_GLOBAL_RULES });
    assert.deepEqual(
      qimenZhuanpan[0]!.fields.map((field) => `${field.group}.${field.key}`),
      ['casting.qimenDefaultMethod', 'qimen.juMethod', 'qimen.centerPalace'],
    );
    const qimenFeipan = getMethodSchoolRuleSections('qimen', {
      rules: { ...DEFAULT_GLOBAL_RULES, casting: { ...DEFAULT_GLOBAL_RULES.casting, qimenDefaultMethod: 'feipan' } },
    });
    assert.deepEqual(
      qimenFeipan[0]!.fields.map((field) => `${field.group}.${field.key}`),
      ['casting.qimenDefaultMethod', 'qimen.juMethod', 'qimen.centerPalace', 'qimen.feipanMode'],
    );

    const baziSections = getMethodSchoolRuleSections('bazi');
    assert.equal(baziSections.length, 2);
    assert.equal(baziSections.reduce((sum, sec) => sum + sec.fields.length, 0), 22);

    assert.deepEqual(getMethodSchoolRuleSections('taiyi'), []);
    assert.deepEqual(getMethodSchoolRuleSections('meihua'), []);

    const customRules = {
      ...DEFAULT_GLOBAL_RULES,
      liuren: { ...DEFAULT_GLOBAL_RULES.liuren, guiRenTable: 'jia-yang-wu-geng-niu' as const },
      ziwei: { ...DEFAULT_GLOBAL_RULES.ziwei, algorithm: 'zhongzhou' as const },
    };
    assert.equal(countCustomizedMethodSchoolRules(liurenSections, customRules), 1);

    const resetLiuren = resetMethodSchoolRules(customRules, liurenSections);
    assert.equal(resetLiuren.liuren.guiRenTable, DEFAULT_GLOBAL_RULES.liuren.guiRenTable);
    assert.equal(resetLiuren.ziwei.algorithm, 'zhongzhou', '重置六壬本页流派不得误伤紫微流派');
    assert.equal(countCustomizedMethodSchoolRules(liurenSections, resetLiuren), 0);
  });

  test('盘面显示偏好：神煞排序与备份校验核心边界', async () => {
    const { sortShenshaNames } = await import('../../src/app/components/boards/shared/shensha-sort');
    const { WORKSPACE_PREFERENCES_STORAGE_KEY } = await import('../../src/web/workspace/workspace-preferences');
    const { validateStructuredSetting } = await import('../../src/web/workspace/backup-validation');

    const input = ['血刃', '童子煞', '天乙贵人', '暗禄', '德秀贵人'];
    assert.deepEqual(sortShenshaNames(input, 'tone-length'), ['天乙贵人', '德秀贵人', '暗禄', '童子煞', '血刃']);
    assert.deepEqual(sortShenshaNames(input, 'length-first'), ['天乙贵人', '德秀贵人', '童子煞', '暗禄', '血刃']);

    assert.equal(validateStructuredSetting(WORKSPACE_PREFERENCES_STORAGE_KEY, {
      shenshaSortMode: 'length-first',
      shenshaLabelMode: 'short',
      wuxingColorMode: 'mono',
      tenGodDisplayMode: 'abbr',
      baziDefaultColumns: 'natal',
    }), true);
    assert.equal(validateStructuredSetting(WORKSPACE_PREFERENCES_STORAGE_KEY, { shenshaSortMode: 'bad' }), false);
    assert.equal(validateStructuredSetting(WORKSPACE_PREFERENCES_STORAGE_KEY, { wuxingColorMode: 'bad' }), false);
  });
});

describe("birth place save and board title", () => {
  function replaceGlobal(t: TestContext, key: string, value: unknown) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : Reflect.deleteProperty(globalThis, key));
  }

  function setupBrowserStorage(t: TestContext) {
    const rows = new Map<string, string>();
    const storage: Storage = {
      get length() { return rows.size; },
      getItem: (key) => rows.get(key) ?? null,
      key: (index) => [...rows.keys()][index] ?? null,
      setItem: (key, value) => { rows.set(key, String(value)); },
      removeItem: (key) => { rows.delete(key); },
      clear: () => { rows.clear(); },
    };
    const win = { localStorage: storage, dispatchEvent: () => true } as unknown as Window;
    replaceGlobal(t, 'localStorage', storage);
    replaceGlobal(t, 'window', win);
    return storage;
  }

  test('地点解析异步就绪后选择精准地区保存不误报跨标签页冲突，且真实冲突仍拦截', async (t) => {
    const storage = setupBrowserStorage(t);
    const rawRow = {
      id: 'case_loc_1',
      name: '测试命主',
      gender: 'male',
      calendar: 'solar',
      year: '1995',
      month: '6',
      day: '15',
      timeIndex: 6,
      birthPlace: '北京市',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([rawRow]));

    // 基线在地点解析器未就绪时构建（provinceId 为空、经纬度为空）
    const baseCase = decodePersonalCase(rawRow)!;
    await ensureCaseLocationResolverLoaded();
    const existingAfterLoad = getPersonalCaseById('case_loc_1')!;
    assert.equal(existingAfterLoad.provinceName, '北京市');

    const westLake = getBirthPlaceCascadeIndex().allDistricts.find((d) => d.displayName === '浙江省 杭州市 西湖区');
    assert.ok(westLake);
    const selection = buildSelectionFromDistrict(westLake);

    const saved = await withCaseRecordsWriteLock(() =>
      savePersonalCase({
        ...baseCase,
        birthPlace: selection.displayName,
        provinceId: selection.provinceId,
        provinceName: selection.provinceName,
        cityId: selection.cityId,
        cityName: selection.cityName,
        districtId: selection.districtId,
        districtName: selection.districtName,
        longitude: selection.longitude,
        latitude: selection.latitude,
        timezone: selection.timezone,
        timeZoneId: selection.timeZoneId,
      }, baseCase.id, baseCase),
    );
    assert.equal(saved.birthPlace, '浙江省 杭州市 西湖区');
    assert.equal(saved.districtId, selection.districtId);

    // 海外城市切换同样正常保存
    const tokyo = getBirthPlaceCascadeIndex().allDistricts.find((d) => d.displayName === '日本 东京');
    assert.ok(tokyo);
    const overseas = buildSelectionFromDistrict(tokyo);
    const savedOverseas = await withCaseRecordsWriteLock(() =>
      savePersonalCase({
        ...saved,
        birthPlace: overseas.displayName,
        provinceId: overseas.provinceId,
        provinceName: overseas.provinceName,
        cityId: overseas.cityId,
        cityName: overseas.cityName,
        districtId: overseas.districtId,
        districtName: overseas.districtName,
        longitude: overseas.longitude,
        latitude: overseas.latitude,
        timezone: undefined,
        timeZoneId: overseas.timeZoneId,
      }, saved.id, saved),
    );
    assert.equal(savedOverseas.timeZoneId, 'Asia/Tokyo');

    // 真实跨标签页编辑同字段仍应抛出冲突错误
    assert.throws(
      () => preparePersonalCase(
        [{ input: { ...saved, districtId: selection.districtId, longitude: 120.1 }, baseCase: saved }],
        [savedOverseas],
        savedOverseas,
      ),
      PersonalCaseConflictError,
    );

    // 清空出生地时不得从 existing 回流省市、经纬度或时区字段；海外切回国内不保留旧 timeZoneId
    const clearedSaved = await withCaseRecordsWriteLock(() =>
      savePersonalCase({
        ...savedOverseas,
        birthPlace: '',
        provinceId: '',
        provinceName: '',
        cityId: '',
        cityName: '',
        districtId: '',
        districtName: '',
        longitude: undefined,
        latitude: undefined,
        timezone: undefined,
        timeZoneId: undefined,
      }, savedOverseas.id, savedOverseas),
    );
    assert.equal(clearedSaved.birthPlace, '');
    assert.equal(clearedSaved.provinceId, '');
    assert.equal(clearedSaved.longitude, undefined);
    assert.equal(clearedSaved.timezone, undefined);
    assert.equal(clearedSaved.timeZoneId, undefined);
  });

  test('protectDialogLayer 在嵌套弹窗打开或点击嵌套弹窗时阻止基础弹窗关闭', (t) => {
    const nestedEl = {
      closest: (selector: string) => (selector === '[data-dialog-layer="nested"]' ? {} : null),
    } as unknown as Element;
    const outsideEl = { closest: () => null } as unknown as Element;
    replaceGlobal(t, 'Element', class MockElement {});
    Object.setPrototypeOf(nestedEl, (globalThis as { Element: { prototype: object } }).Element.prototype);
    Object.setPrototypeOf(outsideEl, (globalThis as { Element: { prototype: object } }).Element.prototype);

    let hasNested = true;
    replaceGlobal(t, 'document', {
      querySelector: (selector: string) => (hasNested && selector === '[data-dialog-layer="nested"]' ? {} : null),
    });

    let closed = 0;
    let prevented = 0;
    const baseOutside = protectDialogLayer(() => { closed++; }, 'base');
    baseOutside({ target: nestedEl, preventDefault: () => { prevented++; } } as unknown as Event);
    assert.equal(closed, 0);
    assert.equal(prevented, 1);

    const baseEscape = protectDialogLayer(() => { closed++; }, 'base', true);
    baseEscape({ target: outsideEl, preventDefault: () => { prevented++; } } as unknown as Event);
    assert.equal(closed, 0);
    assert.equal(prevented, 2);

    // 关闭嵌套弹窗后，基础弹窗恢复正常响应外部关闭
    hasNested = false;
    baseOutside({ target: outsideEl, preventDefault: () => { prevented++; } } as unknown as Event);
    assert.equal(closed, 1);

    // drawer 层级同样在 base/nested 弹窗开启时阻止关闭
    let hasBaseOrNested = true;
    replaceGlobal(t, 'document', {
      querySelector: (selector: string) => (hasBaseOrNested && selector.includes('[data-dialog-layer="base"]') ? {} : null),
    });
    let drawerClosed = 0;
    const drawerEscape = protectDialogLayer(() => { drawerClosed++; }, 'drawer', true);
    drawerEscape({ target: outsideEl, preventDefault: () => { prevented++; } } as unknown as Event);
    assert.equal(drawerClosed, 0);
    hasBaseOrNested = false;
    drawerEscape({ target: outsideEl, preventDefault: () => { prevented++; } } as unknown as Event);
    assert.equal(drawerClosed, 1);
  });

  test('createBirthPlaceModal 跨次调用不互相污染选项，强制真太阳时默认同步 timeIndex，generatedName 不写入星盘 payload', () => {
    const openedOptions: Array<Record<string, unknown>> = [];
    const modal = createBirthPlaceModal({}, () => ({
      openPlace: (opts) => {
        openedOptions.push(opts as unknown as Record<string, unknown>);
        return openedOptions.length;
      },
      close: () => {},
      getSnapshot: () => ({}),
      openTerm: () => {},
      registerDetail: () => () => {},
      closeAll: () => {},
    } as never));
    modal.open({ initialPlace: '北京市' });
    modal.open({});
    assert.equal(openedOptions[0]?.initialPlace, '北京市');
    assert.equal(openedOptions[1]?.initialPlace, undefined);

    const forced = normalizeInitialPerson({ id: 'temp', birthHour: '', birthMinute: '', timeIndex: 'unknown' }, true);
    assert.equal(forced.birthHour, '12');
    assert.equal(forced.birthMinute, '00');
    assert.equal(forced.timeIndex, 6);

    const generatedPayload = toV2BirthPayload(
      createDefaultPersonalCase({ name: '命主一', generatedName: true, year: '1995', month: '6', day: '15' }),
      { method: 'astrolabe' },
    ) as { name?: string };
    assert.equal(generatedPayload.name, undefined);

    const realPayload = toV2BirthPayload(
      createDefaultPersonalCase({ name: '杜甫', generatedName: false, year: '1995', month: '6', day: '15' }),
      { method: 'astrolabe' },
    ) as { name?: string };
    assert.equal(realPayload.name, '杜甫');
  });

  test('本命盘标题在填写实名时显示「XX 的…」，未填或自动命名时保留默认盘名', async (t) => {
    loadBrowserStyles(t);
    const [{ AstrolabeBoard }, { BaziBoard }, { ZiweiBoard }] = await Promise.all([
      import('../../src/app/components/boards/astro/AstrolabeBoard'),
      import('../../src/app/components/boards/natal-east/BaziBoard'),
      import('../../src/app/components/boards/natal-east/ZiweiBoard'),
    ]);

    assert.equal(formatPersonalBoardTitle('八字四柱盘', '李白', '八字'), '李白 的八字');
    assert.equal(formatPersonalBoardTitle('八字四柱盘', '   ', '八字'), '八字四柱盘');

    const { buildCompatibilityChartPayload, buildPersonalChartPayload } = await import('../../src/web/workspace/case-payload-adapters');
    const { createDefaultPersonalCase } = await import('../../src/web/workspace/case-codec');
    const sampleCase = createDefaultPersonalCase({
      name: '李白',
      gender: 'male',
      calendar: 'solar',
      year: '1995',
      month: '6',
      day: '15',
      birthHour: '12',
      birthMinute: '00',
      birthSecond: '0',
      birthPlace: '北京市',
      longitude: 116.4,
      latitude: 39.9,
      timezone: 8,
    });
    const [baziRes, ziweiRes, astroRes] = await Promise.all([
      calculate('bazi', buildPersonalChartPayload(sampleCase, 'bazi', '测试标题')),
      calculate('ziwei', buildPersonalChartPayload(sampleCase, 'ziwei', '测试标题')),
      calculate('astrolabe', buildPersonalChartPayload(sampleCase, 'astrolabe', '测试标题')),
    ]);

    const baziNamed = await renderBoard(BaziBoard, { method: 'bazi', data: baziRes.data, result: baziRes, personName: '李白' });
    const baziDefault = await renderBoard(BaziBoard, { method: 'bazi', data: baziRes.data, result: baziRes });
    assert.match(baziNamed, /李白 的八字/);
    assert.match(baziDefault, /八字四柱盘/);

    const ziweiNamed = await renderBoard(ZiweiBoard, { method: 'ziwei', data: ziweiRes.data, result: ziweiRes, personName: '李白' });
    const ziweiDefault = await renderBoard(ZiweiBoard, { method: 'ziwei', data: ziweiRes.data, result: ziweiRes });
    assert.match(ziweiNamed, /李白 的紫微斗数/);
    assert.match(ziweiDefault, /紫微十二宫方盘/);

    const astroNamed = await renderBoard(AstrolabeBoard, { method: 'astrolabe', data: astroRes.data, result: astroRes, personName: '李白' });
    const astroDefault = await renderBoard(AstrolabeBoard, { method: 'astrolabe', data: astroRes.data, result: astroRes });
    assert.match(astroNamed, /李白 的西洋星盘/);
    assert.match(astroDefault, /西洋占星星盘/);

    const [{ VedicBoard }, { SuyaoBoard }, { MayaBoard }, { AstrolabeSynastryBoard }] = await Promise.all([
      import('../../src/app/components/boards/astro/VedicBoard'),
      import('../../src/app/components/boards/astro/SuyaoBoard'),
      import('../../src/app/components/boards/astro/MayaBoard'),
      import('../../src/app/components/boards/astro/AstrolabeSynastryBoard'),
    ]);
    const partnerCase = createDefaultPersonalCase({
      name: '李清照',
      gender: 'female',
      calendar: 'solar',
      year: '1997',
      month: '9',
      day: '20',
      birthHour: '15',
      birthMinute: '30',
      birthSecond: '0',
      birthPlace: '上海市',
      longitude: 121.47,
      latitude: 31.23,
      timezone: 8,
    });
    const [vedicPair, suyaoPair, mayaPair, astroPair] = await Promise.all([
      calculate('vedic', buildCompatibilityChartPayload(sampleCase, partnerCase, 'vedic', '印占合盘')),
      calculate('suyao', buildCompatibilityChartPayload(sampleCase, partnerCase, 'suyao', '宿曜合盘')),
      calculate('maya', buildCompatibilityChartPayload(sampleCase, partnerCase, 'maya', '玛雅合盘')),
      calculate('astrolabe-synastry', buildCompatibilityChartPayload(sampleCase, partnerCase, 'astrolabe-synastry', '星盘合盘')),
    ]);

    const vedicHtml = await renderBoard(VedicBoard, { method: 'vedic', data: vedicPair.data, result: vedicPair, personName: '李白' });
    assert.match(vedicHtml, /李白 × 李清照 的印度占星双盘/);
    assert.match(vedicHtml, /李清照上升/);

    const suyaoHtml = await renderBoard(SuyaoBoard, { method: 'suyao', data: suyaoPair.data, result: suyaoPair, personName: '李白' });
    assert.match(suyaoHtml, /李白 × 李清照 的宿曜合盘/);

    const mayaHtml = await renderBoard(MayaBoard, { method: 'maya', data: mayaPair.data, result: mayaPair, personName: '李白' });
    assert.match(mayaHtml, /李白 × 李清照 的玛雅合盘/);

    const astroSynastryHtml = await renderBoard(AstrolabeSynastryBoard, {
      method: 'astrolabe-synastry',
      data: astroPair.data,
      result: astroPair,
    });
    assert.match(astroSynastryHtml, /李白 × 李清照 的西洋星盘合盘/);
  });

  function installStorage(t: TestContext): Storage {
    const values = new Map<string, string>();
    const storage: Storage = {
      get length() { return values.size; },
      key: (index) => [...values.keys()][index] ?? null,
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => { values.set(key, value); },
      removeItem: (key) => { values.delete(key); },
      clear: () => values.clear(),
    };
    for (const [name, value] of Object.entries({
      localStorage: storage,
      sessionStorage: storage,
      window: Object.assign(new EventTarget(), { localStorage: storage, sessionStorage: storage }),
    })) {
      const previous = Object.getOwnPropertyDescriptor(globalThis, name);
      Object.defineProperty(globalThis, name, { configurable: true, value });
      t.after(() => {
        if (previous) Object.defineProperty(globalThis, name, previous);
        else Reflect.deleteProperty(globalThis, name);
      });
    }
    return storage;
  }

  const newYork = 'America/New_York';
  const newYorkPerson = createDefaultPersonalCase({
    id: 'new-york', year: '2024', month: '11', day: '3', birthHour: '1', birthMinute: '30', birthSecond: '0',
    timeZoneId: newYork, timezone: -5, latitude: 40.7128, longitude: -74.006,
  });

  test('旧运势报告可在未配置 AI 时查看，新版写入仅淘汰旧的带指纹报告', async (t) => {
    const storage = installStorage(t);
    t.mock.timers.enable({ apis: ['Date'], now: new Date(2025, 0, 15, 12) });
    const legacyKey = 'monthly:2025-01:general';
    const legacy = {
      messages: [{ role: 'user', content: '旧版运势原问题' }, { role: 'assistant', content: '导入的旧版运势正文' }],
      status: '已完成',
      updatedAt: 1,
    };
    assert.equal((await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({
      [FORTUNE_REPORT_STORAGE_KEY]: JSON.stringify({ [legacyKey]: legacy }),
    })), storage)).settingsRestored, 1);

    const props = { cases: [], scope: 'monthly' as const, onBackHome() {} };
    const html = renderToStaticMarkup(createElement(FortunePage, props));
    assert.match(html, /旧版 AI 运势报告（只读快照）/);
    assert.match(html, /旧版运势原问题/);
    assert.match(html, /复制回复/);
    assert.doesNotMatch(html, /向 AI 提问本期运势/);
    assert.doesNotMatch(renderToStaticMarkup(createElement(FortunePage, { ...props, scope: 'yearly' })), /旧版运势原问题/);

    for (let index = 0; index < 16; index++) {
      t.mock.timers.tick(1);
      const key = buildFortuneReportKey('monthly', 2025, 1, 15, null, String(index));
      writeSavedFortuneReport(key, [{ role: 'assistant', content: '新版报告' }], '已完成');
    }
    const saved = readSavedFortuneReports(storage);
    assert.deepEqual(saved[legacyKey], legacy);
    assert.equal(Object.keys(saved).length, 16);
    assert.equal(saved[`${legacyKey}:v2:0`], undefined);
    assert.equal(saved[`${legacyKey}:v2:15`]?.messages[0]?.content, '新版报告');
  });

  const validRange = {
    startTimestamp: Date.parse('2024-11-03T06:30:00Z'), endTimestamp: Date.parse('2024-11-03T06:40:00Z'),
    endExclusive: true, timeStandard: 'civil', timeZoneId: newYork,
  } as const;

  test('严格备份逐项拒绝非法命主与区间时区，合法 IANA、回拨偏移和固定时区可导入', async (t) => {
    const storage = installStorage(t);
    const badRange = { ...newYorkPerson, id: 'bad-range', timeReverseBirthRange: { ...validRange, timeZoneId: 'America/Invalid' } };
    const badZone = { ...newYorkPerson, id: 'bad-zone', timeZoneId: 'America/Invalid' };
    const badWrappedZone = { id: 'bad-wrapped', input: { year: '2024', month: '11', day: '3', timeZoneId: '+05:30' } };
    const goodRange = { ...newYorkPerson, id: 'good-range', timeReverseBirthRange: validRange };
    const fixed = { ...newYorkPerson, id: 'fixed-zone', timeZoneId: undefined, timezone: 8 };
    const rows = [badRange, badZone, badWrappedZone, goodRange, fixed];
    for (const invalid of rows.slice(0, 3)) assert.equal(decodePersonalCase(invalid, true), null);
    assert.equal(decodePersonalCase(goodRange, true)?.timeReverseBirthRange?.timeZoneId, newYork);
    assert.equal(decodePersonalCase(fixed, true)?.timezone, 8);

    const compat = [{ id: 'bad-compat', person1: badZone, person2: goodRange }];
    const summary = await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({
      [PERSONAL_CASES_STORAGE_KEY]: JSON.stringify(rows),
      [COMPATIBILITY_RECORDS_STORAGE_KEY]: JSON.stringify(compat),
    })), storage);
    assert.equal(summary.personalCasesAdded, 2);
    assert.equal(summary.compatibilityAdded, 0);
    assert.deepEqual(new Set(summary.failedItems), new Set([PERSONAL_CASES_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY]));
    assert.deepEqual(summary.invalidCaseRecords?.map(({ id }) => id), ['bad-range', 'bad-zone', 'bad-wrapped', 'bad-compat']);
    assert.ok(summary.invalidCaseRecords?.every(({ message }) => /无效的 IANA 时区/.test(message)));
  });

  test('排盘页和范围扫描可打开已落盘的坏时区档案并提示修正', () => {
    for (const bad of [
      { ...newYorkPerson, timeZoneId: 'America/Invalid' },
      { ...newYorkPerson, timeReverseBirthRange: { ...validRange, timeZoneId: 'America/Invalid' } },
    ]) {
      const person = decodePersonalCase(JSON.parse(JSON.stringify(bad)))!;
      const noop = () => {};
      const props: ChartInputViewProps = {
        isCompatibilityMode: false, isRangeMode: false, activeMethod: 'bazi', preferredPersonalChartTab: 'bazi',
        seededPerson: person, rangeScanContext: null, sharedPlaceModal: {} as ChartInputViewProps['sharedPlaceModal'],
        personWorkspaceRef: createRef(), personFormReady: true, chartError: null,
        onSelectSingleMode: noop, onSelectCompatMode: noop, onOpenSettings: noop, onBackFromRange: noop,
        onRangeScanComplete: noop, onRequestCasePicker: noop, onOpenTimeReverse: noop, onOpenRangeScan: noop,
        onPartnerSeedChange: noop, onPersonFormReady: noop, onSubmit: noop,
      };
      assert.match(renderToStaticMarkup(createElement(ChartInputView, props)), /无效时区，请重新选择出生地/);
      assert.equal(validatePersonalCase(person).ok, false);
      assert.match(buildInitialRangeSeed(person).dateError ?? '', /无效时区/);
      assert.doesNotThrow(() => renderToStaticMarkup(createElement(BirthRangeScanPanel, {
        birthPlaceModal: props.sharedPlaceModal, initialPerson: person, onScanComplete: noop,
      })));
    }
  });

  test('纽约普通精确档案的两个回拨偏移在单盘、合参和扫描中各自对应同一瞬时', async () => {
    for (const [timezone, instant] of [[-4, '2024-11-03T05:30:00.000Z'], [-5, '2024-11-03T06:30:00.000Z']] as const) {
      const person = decodePersonalCase({ ...newYorkPerson, timezone }, true)!;
      assert.deepEqual(listCaseBirthRepeatedOffsets(person), [-4, -5]);
      const single = buildPersonalChartPayload(person, 'astrolabe', '核对回拨瞬时');
      assert.equal(single.birth.timezone, timezone);
      assert.equal((await calculate('astrolabe', single)).data.basis.utcDateTime, instant);
      const hecan = await runMultiHecan({ person, selectedSystems: ['astrolabe'], question: '核对回拨瞬时' });
      assert.deepEqual(hecan.omitted, []);
      assert.equal(hecan.computedMap.astrolabe?.result.data.basis.utcDateTime, instant);
      const seed = buildInitialRangeSeed(person);
      assert.equal(seed.preferredOffset, timezone);
      const endpoints = resolveScanEndpoints(seed.birthDate, seed.startTime, seed.endTime, seed.location!.zone);
      assert.equal(endpoints.start.utcDateTime, instant);
    }
  });

  test('无效回拨偏移无法消除歧义，非歧义海外和国内固定时区仍按原规则处理', async () => {
    for (const timezone of [undefined, -6]) {
      const person = { ...newYorkPerson, timezone };
      const birth = toV2BirthPayload(person, { method: 'astrolabe' });
      assert.equal(birth.timezone, undefined);
      await assert.rejects(calculate('astrolabe', { question: '回拨未确认', birth }), /回拨歧义/);
      const seed = buildInitialRangeSeed(person);
      assert.equal(seed.preferredOffset, undefined);
      assert.throws(() => resolveScanEndpoints(seed.birthDate, seed.startTime, seed.endTime, seed.location!.zone), /回拨歧义/);
    }
    const summer = toV2BirthPayload({ ...newYorkPerson, month: '7' }, { method: 'astrolabe' });
    assert.equal(summer.timezone, undefined);
    assert.equal((await calculate('astrolabe', { question: '夏季纽约', birth: summer })).data.basis.timezone, -4);
    const china = toV2BirthPayload({ ...newYorkPerson, timeZoneId: undefined, timezone: 8 }, { method: 'astrolabe' });
    assert.equal(china.timezone, 8);
    const shanghai = toV2BirthPayload({ ...newYorkPerson, timeZoneId: 'Asia/Shanghai', timezone: 8 }, { method: 'astrolabe' });
    assert.equal(shanghai.timezone, undefined);
    assert.equal((await calculate('astrolabe', { question: '上海时间', birth: shanghai })).data.basis.timezone, 8);
  });
});

describe("minglu wiki board", () => {
  const birth = { year: 1990, month: 5, day: 15, timezone: 8 };
  const currentTime = '2026-06-15T04:00:00Z';

  async function wiki(t: TestContext, input: Record<string, unknown>) {
    loadBrowserStyles(t);
    const { MingluWikiBoard } = await import('../../src/app/components/boards/natal-east/MingluWikiBoard');
    const { readMingluData, buildMingluChapters, buildMingluMarkdown } = await import('../../src/app/components/boards/natal-east/MingluChapters');
    const result = await calculate('minglu', { question: '命录', gender: 'male', currentTime, ...input });
    const data = readMingluData(result.data);
    assert.ok(data);
    return {
      result,
      html: await renderBoard(MingluWikiBoard, { data: result.data }),
      markdown: buildMingluMarkdown(buildMingluChapters(data)),
    };
  }

  function chapter(html: string, id: string) {
    return [...html.matchAll(/<section id="([^"]+)" data-chapter="([^"]+)"[^>]*>([\s\S]*?)<\/section>/g)]
      .find((entry) => entry[2] === id);
  }

  test('React 命录的十体系、目录和 Markdown 共享同一份档案', async (t) => {
    const { html, markdown, result } = await wiki(t, {
      birth: { ...birth, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } },
      referenceTime: currentTime, location: { latitude: 39.9, longitude: 116.4 },
      include: { all: true }, ziweiRules: { algorithm: 'zhongzhou' },
    });
    assert.equal(result.data.sections.length, 10);
    assert.match(html, /aria-label="命录目录"/);
    for (const [id, terms] of Object.entries({
      'minglu-sec-pillars': ['三垣与胎息', '胎元', '命宫', '身宫', '胎息'],
      'minglu-sec-wuxing': ['五行格局与大运', '特殊格局'],
      'minglu-sec-ziwei': ['紫微十二宫', '中州派', '来因宫'],
      'minglu-east-deep': ['东方深层体系', '七政四余', '奇门终身局', '洞微大限'],
      'minglu-astro-sidereal': ['星历与宿曜', '西洋星盘', '印度占星', '宿曜二十七宿'],
      'minglu-modern': ['现代能量体系', '人类图', '玛雅历', '卓尔金 Kin'],
      'minglu-corroboration': ['跨体系互证与方位', '八字×紫微互证', '回归太阳黄经同源核验', '四吉方', '生气', '天医', '延年', '伏位'],
    })) {
      const section = chapter(html, id);
      assert.ok(section, id);
      assert.ok(html.includes(`href="#${section[1]}"`), id);
      for (const term of terms) {
        assert.ok(section[3].includes(term), term);
        assert.ok(markdown.includes(term), term);
      }
    }
    assert.equal(chapter(html, 'minglu-sec-ziwei')?.[3].match(/<article[^>]+minglu-ziwei-card/g)?.length, 12);
    assert.equal(html.match(/class="minglu-wx-row(?: |")/g)?.length, 5);
    assert.equal(html.match(/class="minglu-dayun-chip is-current"/g)?.length, 1);
    assert.match(html, /minglu-shensha-pill/);
    assert.match(html, /<details[^>]+minglu-glossary-group/);
    assert.match(markdown, /^# 命录/);
  });

  test('React 命录未知时辰保留三柱、估算大运和紫微候选', async (t) => {
    const { html, markdown } = await wiki(t, { birth: { ...birth, clock: { kind: 'unknown' } }, include: { all: true } });
    assert.equal(chapter(html, 'minglu-sec-pillars')?.[3].match(/<article[^>]+minglu-pillar-card/g)?.length, 3);
    assert.doesNotMatch(markdown, /^### 时柱$/m);
    for (const term of ['时柱未知（已按三柱降级，不虚构时柱）', '区间估算大运', '起运范围', '候选盘', '命宫候选', '未计算项目与原因']) {
      assert.ok(html.includes(term), term);
      assert.ok(markdown.includes(term), term);
    }
    assert.equal(chapter(html, 'minglu-east-deep'), undefined);
    assert.doesNotMatch(html, /href="[^"]+minglu-east-deep"/);
    assert.match(chapter(html, 'minglu-astro-sidereal')?.[3] ?? '', /宿曜二十七宿/);
    assert.match(chapter(html, 'minglu-modern')?.[3] ?? '', /玛雅历/);
  });

  test('React 命录为单一紫微候选显示十二宫并标记候选', async (t) => {
    const { html } = await wiki(t, { birth: { ...birth, clock: { kind: 'shichen', index: 7 } } });
    const ziwei = chapter(html, 'minglu-sec-ziwei')?.[3] ?? '';
    assert.match(ziwei, /单一时段候选/);
    assert.equal(ziwei.match(/<article[^>]+minglu-ziwei-card/g)?.length, 12);
  });

  function useGlobal(t: TestContext, key: string, value: unknown) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else Reflect.deleteProperty(globalThis, key);
    });
  }

  test('命录网页默认全算，按缺少地点策略构造载荷并合并全局规则', (t) => {
    const storage = new Map<string, string>();
    useGlobal(t, 'localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    const person = createDefaultPersonalCase({ birthHour: '14', birthMinute: '30', birthTimeKind: 'exact' });
    const base = buildPersonalChartPayload(person, 'minglu');
    assert.deepEqual(base.include, { all: true });
    assert.equal(Object.hasOwn(base, 'location'), false);
    assert.deepEqual(buildPersonalChartPayload({ ...person, latitude: 0, longitude: 0 }, 'minglu').location, { latitude: 0, longitude: 0 });
    assert.throws(() => buildPersonalChartPayload({ ...person, useTrueSolarTime: true }, 'minglu'), /真太阳时需要出生地经度/);

    const settings = structuredClone(DEFAULT_GLOBAL_RULES);
    settings.hecan.missingLocationPolicy = 'default-beijing';
    settings.bazi.includeExtraPalaces = false;
    settings.bazi.yearBoundary = 'lunar-new-year';
    settings.ziwei.algorithm = 'zhongzhou';
    settings.ziwei.includeTimeline = true;
    settings.astro.houseSystem = 'whole_sign';
    settings.qizheng.nodeModel = 'mean';
    settings.qimen.juMethod = 'zhirun';
    saveGlobalRules(settings);
    const payload = buildPersonalChartPayload(person, 'minglu');
    assert.deepEqual(payload.location, { latitude: 39.9042, longitude: 116.4074, locationName: '默认参考地（北京估算）' });

    assert.deepEqual(applyGlobalRulesToPayload('minglu', payload, false), {
      ...payload,
      baziRules: { includeExtraPalaces: false, yearBoundary: 'lunar-new-year' },
      ziweiRules: { algorithm: 'zhongzhou' },
      astroOptions: { houseSystem: 'whole_sign' },
      qizhengOptions: { nodeModel: 'mean' },
      qimenJuMethod: 'zhirun',
    });
    const overrides = { ...payload, baziRules: { yearBoundary: 'lichun' }, qimenJuMethod: 'chaibu' };
    assert.deepEqual(applyGlobalRulesToPayload('minglu', overrides, false), {
      ...overrides,
      baziRules: { includeExtraPalaces: false, yearBoundary: 'lichun' },
      ziweiRules: { algorithm: 'zhongzhou' },
      astroOptions: { houseSystem: 'whole_sign' },
      qizhengOptions: { nodeModel: 'mean' },
    });
  });

  test('applyGlobalRulesToPayload 与 calculateResult 对六壬日出日落及星盘/七政范围重算生效', async (t) => {
    const settings = structuredClone(DEFAULT_GLOBAL_RULES);
    const store = new Map<string, string>();
    const storage = {
      get length() { return store.size; },
      getItem: (k: string) => store.get(k) ?? null,
      key: (i: number) => [...store.keys()][i] ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
    } as unknown as Storage;
    const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    t.after(() => {
      if (prevStorage) Object.defineProperty(globalThis, 'localStorage', prevStorage);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    });

    // 默认全局规则下，表单直选 sunrise-sunset 也应补全默认经纬度
    saveGlobalRules(settings);
    const lrPayload = applyGlobalRulesToPayload('liuren', { liuren: { dayNightMode: 'sunrise-sunset' } }, false) as {
      liuren?: Record<string, unknown>;
    };
    assert.equal(lrPayload.liuren?.latitude, settings.time.defaultPlaceLatitude);
    assert.equal(lrPayload.liuren?.longitude, settings.time.defaultPlaceLongitude);

    // calculateResult 对 astrolabe-range / qizheng-range 重算时透传全局规则与 includeClassics
    settings.astro.houseSystem = 'whole_sign';
    settings.qizheng.nodeModel = 'mean';
    saveGlobalRules(settings);
    const state = createResultState();
    state.includeClassics = true;
    const controller = new AbortController();

    const astroInitial = {
      question: '比较范围盘',
      birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 30, second: 0, latitude: 39.928, longitude: 116.416, timezone: 8 },
      range: { start: '1990-05-15T02:30:00Z', end: '1990-05-15T02:30:01Z' },
    };
    const astroCalc = await calculateResult(state, {
      mode: 'divination', activeMethod: 'astrolabe-range', domainHint: 'personal-chart', featureId: 'range',
      entryId: 'r1', url: '/result/astrolabe-range', initialPayload: astroInitial,
    }, '比较范围盘', controller.signal);
    assert.deepEqual(astroCalc.payload.options, { houseSystem: 'whole_sign' });
    assert.deepEqual(astroCalc.payload.prompt, { includeClassics: true });
    const astroBranches = (astroCalc.result.data as { branches: Array<{ first: { basis: { houseSystem: string } } }> }).branches;
    assert.equal(astroBranches[0]?.first.basis.houseSystem, 'whole_sign');

    const qzCalc = await calculateResult(state, {
      mode: 'divination', activeMethod: 'qizheng-range', domainHint: 'personal-chart', featureId: 'range',
      entryId: 'r2', url: '/result/qizheng-range', initialPayload: astroInitial,
    }, '比较范围盘', controller.signal);
    assert.deepEqual(qzCalc.payload.options, { nodeModel: 'mean' });
    assert.deepEqual(qzCalc.payload.prompt, { includeClassics: true });
  });
});

describe("multi hecan", () => {
  const exactPerson = createDefaultPersonalCase({
    id: 'test-exact',
    name: '测试命造',
    gender: 'female',
    calendar: 'solar',
    year: '1990',
    month: '5',
    day: '15',
    timeIndex: 7,
    birthHour: '14',
    birthMinute: '30',
    birthSecond: '0',
    useTrueSolarTime: true,
    birthPlace: '北京市东城区',
    longitude: 116.4,
    latitude: 39.9,
    timezone: 8,
  });

  test('Web 合参重组会保留农历档案的公历生日，按历史参考日切换未成年守卫', () => {
    const person = { ...exactPerson, calendar: 'lunar', year: '1990', month: '1', day: '1' } as const;
    const assemble = (referenceTime: string) => assembleMultiHecanResult({
      person,
      selectedSystems: ['ziwei'],
      computedMap: { ziwei: { systemId: 'ziwei', payload: {}, result: { currentTime: '2026-12-05T00:00:00Z' } } },
      omitted: [],
      question: '感情婚姻怎么样？',
      options: { referenceTime, promptPrefs: { enableContract: true } },
    });
    // 农历庚午年正月初一对应公历 1990-01-27。
    const before = assemble('2006-01-26T12:00:00+08:00');
    assert.match(before.prompt.text, /农历1990年1月1日/u);
    assert.match(before.prompt.text, /同伴人际焦点（未成年人/u);
    const birthday = assemble('2006-01-27T12:00:00+08:00');
    assert.doesNotMatch(birthday.prompt.text, /同伴人际焦点（未成年人/u);
    assert.match(birthday.prompt.text, /感情焦点/u);
  });

  const unknownPerson = createDefaultPersonalCase({
    id: 'test-unknown',
    name: '未知时辰命造',
    gender: 'male',
    calendar: 'solar',
    year: '1992',
    month: '8',
    day: '20',
    timeIndex: 'unknown',
    birthHour: '',
    birthMinute: '',
    birthSecond: '',
    useTrueSolarTime: false,
  });

  const lunarPerson = createDefaultPersonalCase({
    id: 'test-lunar',
    name: '农历命造',
    gender: 'male',
    calendar: 'lunar',
    isLeapMonth: false,
    year: '1990',
    month: '1',
    day: '1',
    timeIndex: 6,
    birthHour: '12',
    birthMinute: '0',
    birthSecond: '0',
    useTrueSolarTime: true,
    birthPlace: '北京市',
    longitude: 116.4,
    latitude: 39.9,
    timezone: 8,
  });

  test('合参标签与命录依次位于个人排盘标签栏末尾且预设侧重点不串味', () => {
    assert.equal(PERSONAL_CHART_TABS.at(-2)?.id, 'bazi-ziwei');
    assert.equal(PERSONAL_CHART_TABS.at(-2)?.shortLabel, '合参');
    assert.equal(PERSONAL_CHART_TABS.at(-1)?.id, 'minglu');
    assert.equal(PERSONAL_CHART_TABS.at(-1)?.shortLabel, '命录');

    const presets = resolveFocusPresetsForContext('personal', 'bazi-ziwei');
    assert.ok(presets.length >= 4);
    const combined = presets.map((p) => `${p.label}:${p.prompt}`).join('\n');
    assert.doesNotMatch(combined, /调候|正偏财库/);
    assert.match(combined, /已选体系|多体系证据对照/);
  });

  test('多术数快捷预设不得暗示必有强共振共识或无条件跨盘对照，且保留分体系列举证据与不可比较降级指令', () => {
    const presets = resolveFocusPresetsForContext('personal', 'bazi-ziwei');
    const combined = presets.map((p) => `${p.label}:${p.prompt}`).join('\n');
    assert.doesNotMatch(combined, /强共振共识|强共振|必有共识|跨体系共振主线|请跨盘对照/);
    assert.equal(presets.some((p) => p.label === '共振与分歧'), false);

    const comparePreset = presets.find((p) => p.label === '多体系证据对照');
    assert.ok(comparePreset, '应提供中性的“多体系证据对照”快捷预设');
    assert.match(comparePreset.prompt, /分别列出.*本地盘面事实.*来源\/规则命中.*适用范围.*输入缺失/);
    assert.match(comparePreset.prompt, /严禁自创跨体系标签映射、投票或打分/);
    assert.match(comparePreset.prompt, /仅当上方已随盘面提供同确切出生时刻的结构化互证依据时/);
    assert.match(comparePreset.prompt, /依据不足\/无法比较/);
    assert.match(comparePreset.prompt, /不得.*硬找共识/);
    assert.match(comparePreset.prompt, /现实中.*核验/);
  });

  test('toggleHecanSystem 保持规范排序且至少保留 1 项术数', () => {
    const added = toggleHecanSystem(['bazi', 'ziwei'], 'astrolabe');
    assert.deepEqual(added, ['bazi', 'ziwei', 'astrolabe']);

    const reordered = toggleHecanSystem(['ziwei', 'qizheng'], 'bazi');
    assert.deepEqual(reordered, ['bazi', 'ziwei', 'qizheng']);

    const removed = toggleHecanSystem(['bazi', 'ziwei'], 'bazi');
    assert.deepEqual(removed, ['ziwei']);

    const minGuard = toggleHecanSystem(['ziwei'], 'ziwei');
    assert.deepEqual(minGuard, ['ziwei']);
  });

  test('默认八字+紫微合参生成五层合成结构与互证', async () => {
    const { result } = await runMultiHecan({
      person: exactPerson,
      selectedSystems: ['bazi', 'ziwei'],
      question: '请看事业发展方向',
      options: { applyGlobalRules: false },
    });

    assert.equal(result.data.kind, 'multi-hecan');
    assert.deepEqual(result.data.computedSystems, ['bazi', 'ziwei']);
    assert.ok(result.data.corroboration);
    assert.match(result.prompt.text, /【命主基准与合参范围】/);
    assert.match(result.prompt.text, /【跨体系主题矩阵】/);
    assert.match(result.prompt.text, /【跨体系共振与分歧预筛】/);
    assert.match(result.prompt.text, /【一、八字精要】/);
    assert.match(result.prompt.text, /【二、紫微斗数精要】/);
    assert.match(result.prompt.text, /【解读与交付契约】/);
    assert.equal(result.prompt.text.match(/【问题】/g)?.length ?? 0, 1);
    assert.equal(result.prompt.text.match(/【任务】/g)?.length ?? 0, 0);
  });

  test('非八字组合不泄露八字/十神/八字紫微术语，且主题维度自动置顶', async () => {
    const subsetA = await runMultiHecan({
      person: exactPerson,
      selectedSystems: ['ziwei', 'astrolabe'],
      question: '感情相处建议',
      options: { applyGlobalRules: false },
    });
    assert.deepEqual(subsetA.result.data.computedSystems, ['ziwei', 'astrolabe']);
    assert.match(subsetA.result.prompt.text, /【一、紫微斗数精要】/);
    assert.match(subsetA.result.prompt.text, /【二、西洋星盘精要】/);
    assert.doesNotMatch(subsetA.result.prompt.text, /八字|十神|八字紫微|星平合参/);
    // 感情主题应置顶于【跨体系主题矩阵】首行
    assert.match(subsetA.result.prompt.text, /【跨体系主题矩阵】\n- 感情人际：/);

    const subsetB = await runMultiHecan({
      person: exactPerson,
      selectedSystems: ['qizheng', 'qimen-lifetime'],
      question: '事业与阶段运势',
      options: { applyGlobalRules: false },
    });
    assert.deepEqual(subsetB.result.data.computedSystems, ['qizheng', 'qimen-lifetime']);
    assert.match(subsetB.result.prompt.text, /【一、七政四余精要】/);
    assert.match(subsetB.result.prompt.text, /【二、奇门终身局精要】/);
    assert.doesNotMatch(subsetB.result.prompt.text, /八字|十神|八字紫微/);
  });

  test('全选 8 大术数精炼高密、去重基准信息并保留全部八节与同源互证', async () => {
    const { result } = await runMultiHecan({
      person: exactPerson,
      selectedSystems: ALL_HECAN_SYSTEMS,
      question: '综合看性格与事业',
      options: { flowYear: 2028, applyGlobalRules: false },
    });

    assert.equal(result.data.computedSystems.length, 8);
    assert.deepEqual(result.data.omitted, []);
    assert.equal(result.data.alignment?.kind, 'exact');
    assert.ok(result.data.corroboration);
    assert.ok((result.data.pairedCorroborations?.length ?? 0) >= 4);
    const bal = result.data.corroboration!.crossSystemBalance;
    const totalBal = bal.resonances.length + bal.tensions.length;
    if (totalBal > 0) {
      assert.ok(result.data.crossResonance);
      assert.equal(result.data.crossResonance!.resonances.length, bal.resonances.length);
      assert.equal(result.data.crossResonance!.divergences.length, bal.tensions.length);
      for (const item of [...bal.resonances, ...bal.tensions]) {
        const marker = `成立条件：${item.condition}`;
        const occurrences = result.prompt.text.split(marker).length - 1;
        assert.equal(occurrences, 1, `跨盘互证项「${item.topic}」不应重复输出`);
      }
    } else {
      assert.equal(result.data.crossResonance, undefined);
    }
    assert.doesNotMatch(result.prompt.text, /\[条件同向·|\[跨体系张力·|\[强共振·/);

    const headings = [
      '【一、八字精要】',
      '【二、紫微斗数精要】',
      '【三、西洋星盘精要】',
      '【四、七政四余精要】',
      '【五、奇门终身局精要】',
      '【六、印度占星精要】',
      '【七、宿曜占星精要】',
      '【八、人类图精要】',
    ];
    for (const heading of headings) {
      assert.ok(result.prompt.text.includes(heading), `原始提示词缺少 ${heading}`);
    }

    const userDistilled = distillPromptForUser(result.prompt.text);
    const agentDistilled = distillPromptForAgent(result.prompt.text);
    assert.ok(userDistilled.length < 15000, `全选 8 体系精简提示词应保持可控体积，当前 ${userDistilled.length}`);
    assert.equal(userDistilled.match(/【命主基准与合参范围】/g)?.length ?? 0, 1);

    for (const heading of headings) {
      assert.ok(userDistilled.includes(heading), `user 提纯丢失 ${heading}`);
      assert.ok(agentDistilled.includes(heading), `agent 提纯丢失 ${heading}`);
    }

    const split = splitPromptIntoSystemAndUser(userDistilled);
    assert.ok(split.system?.includes('【解读与交付契约】'));
    assert.ok(split.user.includes('【跨体系主题矩阵】'));
    assert.ok(split.user.includes('【五、奇门终身局精要】'));
    assert.ok(split.user.includes('【八、人类图精要】'));
  });

  test('Web 合参切换同年参考日时更新盘面与年龄判断，再切回复用原盘', async () => {
    const cache = new Map<string, HecanComputedEntry>();
    const run = (day: number) => runMultiHecan({
      person: exactPerson, selectedSystems: ['suyao'], question: '感情婚姻怎么样？',
      options: { flowYear: 2006, referenceTime: '2006-05-' + day + 'T12:00:00+08:00', cache, applyGlobalRules: false },
    });
    const before = await run(14);
    const birthday = await run(15);
    const restored = await run(14);
    assert.deepEqual(before.computedMap.suyao?.payload.targetDate, { year: 2006, month: 5, day: 14 });
    assert.deepEqual(birthday.computedMap.suyao?.payload.targetDate, { year: 2006, month: 5, day: 15 });
    assert.strictEqual(restored.computedMap.suyao, before.computedMap.suyao);
    assert.match(before.result.prompt.text, /同伴人际焦点（未成年人/u);
    assert.match(birthday.result.prompt.text, /感情焦点/u);
  });

  test('宿曜、人类图与印占切年重新计算，切回复用该年结果', async () => {
    const cache = new Map<string, HecanComputedEntry>();
    const compute = (flowYear: number) => runMultiHecan({
      person: exactPerson, selectedSystems: ['suyao', 'human-design', 'vedic'], question: '看流年',
      options: { flowYear, cache, applyGlobalRules: false },
    });
    const first = await compute(2028);
    const next = await compute(2029);
    const restored = await compute(2028);
    assert.deepEqual(next.omitted, []);
    assert.deepEqual(next.computedMap.suyao?.payload.targetDate, { year: 2029, month: 6, day: 15 });
    assert.match(String(next.computedMap['human-design']?.payload.referenceTime), /^2029-/);
    assert.match(String(next.computedMap.vedic?.payload.referenceTime), /^2029-/);
    for (const system of ['suyao', 'human-design', 'vedic'] as const) {
      assert.notEqual(next.computedMap[system], first.computedMap[system]);
      assert.equal(restored.computedMap[system], first.computedMap[system]);
    }
  });

  test('未知时辰时如实省略需要精确时辰的术数并记录 omitted（含宿曜可用）', async () => {
    const available = getAvailableHecanSystems(unknownPerson);
    assert.deepEqual(available, ['bazi', 'ziwei', 'suyao']);

    const { result } = await runMultiHecan({
      person: unknownPerson,
      selectedSystems: ALL_HECAN_SYSTEMS,
      question: '综合分析',
      options: { applyGlobalRules: false },
    });

    assert.deepEqual(result.data.computedSystems, ['bazi', 'ziwei', 'suyao']);
    assert.deepEqual(
      result.data.omitted.map((item) => item.id),
      ['astrolabe', 'qizheng', 'qimen-lifetime', 'vedic', 'human-design'],
    );
    assert.match(result.prompt.text, /未纳入：.*西洋星盘（未知时辰）/);
  });

  test('农历生日可准确换算并完成星盘与七政合参', async () => {
    const bazhaiPayload = buildPersonalChartPayload(lunarPerson, 'bazhai', '测试', {
      bazhaiSitMountain: '子',
    }) as { person: { year: number; month: number; day: number } };
    assert.equal(bazhaiPayload.person.year, 1990);
    assert.equal(bazhaiPayload.person.month, 1);
    assert.equal(bazhaiPayload.person.day, 27);

    const { result } = await runMultiHecan({
      person: lunarPerson,
      selectedSystems: ['bazi', 'astrolabe', 'qizheng'],
      question: '农历出生合参测试',
      options: { applyGlobalRules: false },
    });
    assert.deepEqual(result.data.computedSystems, ['bazi', 'astrolabe', 'qizheng']);
    assert.deepEqual(result.data.omitted, []);
  });

  test('per-system 缓存命中复用：增选新术数时不重复计算已缓存体系', async () => {
    const cache = new Map<string, HecanComputedEntry>();
    const first = await runMultiHecan({
      person: exactPerson,
      selectedSystems: ['bazi', 'ziwei'],
      question: '第一问',
      options: { cache, rulesSig: 'default', applyGlobalRules: false },
    });
    const cachedBazi = cache.get([...cache.keys()].find((k) => k.includes('::bazi::'))!);
    const cachedZiwei = cache.get([...cache.keys()].find((k) => k.includes('::ziwei::'))!);
    assert.ok(cachedBazi && cachedZiwei);
    assert.equal(first.computedMap.bazi, cachedBazi);

    const second = await runMultiHecan({
      person: exactPerson,
      selectedSystems: ['bazi', 'ziwei', 'astrolabe'],
      question: '第一问',
      options: { cache, rulesSig: 'default', applyGlobalRules: false },
    });
    assert.equal(second.computedMap.bazi, cachedBazi);
    assert.equal(second.computedMap.ziwei, cachedZiwei);
    assert.ok(second.computedMap.astrolabe);
  });

  test('generateChartFollowUps 为多术数合参生成动态追问建议且不强制多体系一致结论', async () => {
    const { result } = await runMultiHecan({
      person: exactPerson,
      selectedSystems: ['bazi', 'ziwei', 'astrolabe'],
      question: '综合分析',
      options: { applyGlobalRules: false },
    });
    const followUps = generateChartFollowUps('bazi-ziwei', result);
    assert.ok(followUps.length >= 2 && followUps.length <= 4);
    const resonanceItem = followUps.find((item) => item.id === 'hecan-resonance');
    assert.ok(resonanceItem);
    assert.doesNotMatch(resonanceItem.question, /先提炼跨体系一致指向/);
    assert.match(resonanceItem.question, /成立条件|不强凑一致结论/);
  });

  test('2024-02-04 UTC+8 女 未知时辰复现：multi-hecan 复用 bazi-ziwei 14 段真实时间交集且不强凑共识', async () => {
    const feb4Unknown = createDefaultPersonalCase({
      id: 'test-2024-02-04-unknown',
      name: '立春未知时辰测试',
      gender: 'female',
      calendar: 'solar',
      year: '2024',
      month: '2',
      day: '4',
      timeIndex: 'unknown',
      useTrueSolarTime: false,
      birthPlace: '',
      timezone: 8,
    });

    const dedicated: any = await calculate('bazi-ziwei', {
      question: '事业发展方向',
      birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 },
      gender: 'female',
    });
    assert.equal(dedicated.data.alignment.kind, 'candidates');
    assert.equal(dedicated.data.alignment.candidates.length, 14);

    const { result } = await runMultiHecan({
      person: feb4Unknown,
      selectedSystems: ['bazi', 'ziwei', 'astrolabe'],
      question: '事业发展方向',
      options: { applyGlobalRules: false },
    });

    assert.deepEqual(result.data.computedSystems, ['bazi', 'ziwei']);
    assert.deepEqual(
      result.data.omitted.map((item) => item.id),
      ['astrolabe'],
    );
    assert.equal(result.data.alignment?.kind, 'candidates');
    assert.equal(result.data.alignment.candidates.length, 14);
    assert.deepEqual(result.data.alignment.candidates, dedicated.data.alignment.candidates);
    assert.equal(result.data.corroboration, undefined, '未锁定单一候选时不应运行单盘八字×紫微互证');
    assert.equal(result.data.crossResonance, undefined);

    assert.match(result.prompt.text, /【出生时间交集】/);
    assert.match(result.prompt.text, /共得 14 个有效交集段/);
    assert.match(result.prompt.text, /严禁把多个候选合并为单一结论/);
    assert.doesNotMatch(result.prompt.text, /先直给多体系一致指向|\[强共振·/);

    const followUps = generateChartFollowUps('bazi-ziwei', result);
    const resFollow = followUps.find((item) => item.id === 'hecan-resonance');
    assert.ok(resFollow);
    assert.match(resFollow.question, /不要把多个候选合并为单一结论/);
    assert.doesNotMatch(resFollow.question, /先提炼跨体系一致指向/);
  });

  test('精确时刻八字+紫微与 bazi-ziwei 对齐一致、保留互证成立条件且切换非八字体系无残留', async () => {
    const dedicated: any = await calculate('bazi-ziwei', {
      question: '事业发展',
      birth: {
        year: 1990,
        month: 5,
        day: 15,
        clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
        timezone: 8,
        timeStandard: 'true-solar',
        longitude: 116.4,
      },
      gender: 'female',
    });
    const cache = new Map<string, HecanComputedEntry>();
    const exactRun = await runMultiHecan({
      person: exactPerson,
      selectedSystems: ['bazi', 'ziwei'],
      question: '事业发展',
      options: { cache, rulesSig: 'default', applyGlobalRules: false },
    });

    assert.equal(exactRun.result.data.alignment?.kind, 'exact');
    assert.equal(exactRun.result.data.alignment.timestamp, dedicated.data.alignment.timestamp);
    assert.doesNotMatch(exactRun.result.prompt.text, /先直给多体系一致指向|\[强共振·/);

    const bal = exactRun.result.data.corroboration?.crossSystemBalance;
    const allBalItems = [...(bal?.resonances ?? []), ...(bal?.tensions ?? [])];
    if (allBalItems.length > 0) {
      assert.ok(exactRun.result.data.crossResonance);
      assert.equal(exactRun.result.data.crossResonance!.resonances.length, bal!.resonances.length);
      assert.equal(exactRun.result.data.crossResonance!.divergences.length, bal!.tensions.length);
      for (const item of allBalItems) {
        const marker = `成立条件：${item.condition}`;
        assert.equal(
          exactRun.result.prompt.text.split(marker).length - 1,
          1,
          `跨盘互证项「${item.topic}」必须透传成立条件且不重复输出`,
        );
      }
    } else {
      assert.equal(exactRun.result.data.crossResonance, undefined);
    }

    // 切换到非八字组合：仅使用当前已选有效盘面，清除八字×紫微对齐与互证，不泄露八字术语
    const switched = await runMultiHecan({
      person: exactPerson,
      selectedSystems: ['ziwei', 'astrolabe'],
      question: '感情相处',
      options: { cache, rulesSig: 'default', applyGlobalRules: false },
    });
    assert.deepEqual(switched.result.data.computedSystems, ['ziwei', 'astrolabe']);
    assert.equal(switched.result.data.alignment, undefined);
    assert.equal(switched.result.data.corroboration, undefined);
    assert.equal(switched.result.data.crossResonance, undefined);
    assert.doesNotMatch(switched.result.prompt.text, /八字|十神|八字紫微/);
  });

  test('弱信号裁剪：单星、单门与太阳/上升元素粗规则不再升级为强共振，无强证据时仅保留独立盘面事实', () => {
    const weakComputedMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {
      ziwei: {
        systemId: 'ziwei',
        payload: {},
        result: {
          data: {
            basis: { utcDateTime: '1990-05-15T02:30:00.000Z' },
            natal: {
              soulBranch: '午',
              bodyBranch: '申',
              fiveElementsClass: '水二局',
              patterns: [],
              palaces: [
                { name: '命宫', index: 6, majorStars: [{ name: '太阳' }], minorStars: [] },
                { name: '财帛', index: 2, majorStars: [{ name: '太阴' }], minorStars: [] },
                { name: '官禄', index: 10, majorStars: [{ name: '天梁' }], minorStars: [] },
                { name: '夫妻', index: 4, majorStars: [{ name: '天同' }], minorStars: [] },
              ],
            },
          },
          prompt: { text: '' },
        },
      },
      astrolabe: {
        systemId: 'astrolabe',
        payload: {},
        result: {
          data: {
            points: [
              { id: 'sun', name: '太阳', sign: '白羊座', house: 5 },
              { id: 'moon', name: '月亮', sign: '双子座', house: 7 },
              { id: 'venus', name: '金星', sign: '狮子座', house: 9 },
            ],
            angles: [{ id: 'asc', name: '上升', sign: '射手座' }],
            aspects: [],
            patterns: [],
          },
          prompt: { text: '' },
        },
      },
      'qimen-lifetime': {
        systemId: 'qimen-lifetime',
        payload: {},
        result: {
          data: {
            baseChart: {
              isYangDun: true,
              juShu: 1,
              zhiFu: '天蓬',
              zhiShi: '开门',
              jiuGongGe: [],
            },
            topicCandidates: [],
          },
          prompt: { text: '' },
        },
      },
    };

    const res = assembleMultiHecanResult({
      person: exactPerson,
      selectedSystems: ['ziwei', 'astrolabe', 'qimen-lifetime'],
      computedMap: weakComputedMap,
      omitted: [],
      question: '看看整体特质',
    });

    assert.equal(res.data.crossResonance, undefined);
    assert.doesNotMatch(res.prompt.text, /强共振|太阳\/上升落/);
    assert.match(res.prompt.text, /【跨体系对照说明】/);
    assert.match(res.prompt.text, /【一、紫微斗数精要】/);
    assert.match(res.prompt.text, /【二、西洋星盘精要】/);
    assert.match(res.prompt.text, /【三、奇门终身局精要】/);
  });

  test('不兼容时间基准与不可比精度：输出时间对齐提醒、跳过跨盘互证且不强凑一致结论', () => {
    const mismatchMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {
      bazi: {
        systemId: 'bazi',
        payload: {},
        result: {
          data: {
            chart: {
              basis: { utcTimestamp: Date.parse('1990-05-15T02:30:00.000Z') },
              pillars: {
                year: { ganZhi: '庚午', tenGod: '比肩' },
                month: { ganZhi: '辛巳', tenGod: '劫财' },
                day: { gan: '庚', zhi: '辰', ganZhi: '庚辰', stemElement: '金', tenGod: '日主', hiddenStems: [] },
                hour: { ganZhi: '辛巳', tenGod: '劫财' },
              },
              strength: { status: '偏强' },
              patternOverview: { pattern: '七杀格', status: '成格' },
              usefulGod: { favorableWuxing: ['水', '木'] },
            },
          },
          prompt: { text: '' },
        },
      },
      ziwei: {
        systemId: 'ziwei',
        payload: {},
        result: {
          data: {
            basis: { utcDateTime: '1990-05-15T06:30:00.000Z' },
            natal: {
              soulBranch: '子',
              bodyBranch: '午',
              fiveElementsClass: '水二局',
              palaces: [{ name: '命宫', index: 0, majorStars: [{ name: '紫微', brightness: '庙', mutagen: '权' }], minorStars: [] }],
            },
          },
          prompt: { text: '' },
        },
      },
    };

    const res = assembleMultiHecanResult({
      person: exactPerson,
      selectedSystems: ['bazi', 'ziwei'],
      computedMap: mismatchMap,
      omitted: [],
      question: '综合分析',
    });

    assert.equal(res.data.alignment?.kind, 'incompatible');
    assert.equal(res.data.alignment.code, 'exact-timestamp-mismatch');
    assert.equal(res.data.corroboration, undefined);
    assert.equal(res.data.crossResonance, undefined);
    assert.match(res.prompt.text, /【时间对齐提醒】/);
    assert.match(res.prompt.text, /八字与紫微出生瞬时不一致/);
    assert.doesNotMatch(res.prompt.text, /【跨体系共振与分歧预筛】|先直给多体系一致指向/);

    const followUps = generateChartFollowUps('bazi-ziwei', res);
    const resFollow = followUps.find((item) => item.id === 'hecan-resonance');
    assert.ok(resFollow);
    assert.match(resFollow.question, /时间基准或精度差异/);
  });

  test('复杂星盘复合条件（2/10宫聚星+紧相位+T字刑+庙旺）与非八字紫微多体系组合不自动视为跨体系等价', () => {
    const compoundMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {
      bazi: {
        systemId: 'bazi',
        payload: {},
        result: {
          data: {
            chart: {
              basis: { utcTimestamp: Date.parse('1990-05-15T06:30:00.000Z') },
              pillars: {
                year: { ganZhi: '庚午', tenGod: '比肩' },
                month: { ganZhi: '辛巳', tenGod: '劫财' },
                day: { gan: '庚', zhi: '辰', ganZhi: '庚辰', stemElement: '金', tenGod: '日主', hiddenStems: [] },
                hour: { ganZhi: '癸未', tenGod: '伤官' },
              },
              strength: { status: '偏强' },
              patternOverview: { pattern: '正财格', status: '成格' },
              usefulGod: { favorableWuxing: ['水', '木'] },
            },
          },
          prompt: { text: '' },
        },
      },
      ziwei: {
        systemId: 'ziwei',
        payload: {},
        result: {
          data: {
            basis: { utcDateTime: '1990-05-15T06:30:00.000Z' },
            natal: {
              soulBranch: '午',
              bodyBranch: '申',
              fiveElementsClass: '土五局',
              patterns: [{ name: '君臣庆会格', category: 'auspicious', description: '官禄三方吉化' }],
              palaces: [
                { name: '命宫', index: 6, majorStars: [{ name: '紫微', brightness: '庙', mutagen: '权' }], minorStars: [] },
                { name: '财帛', index: 2, majorStars: [{ name: '武曲', brightness: '庙', mutagen: '禄' }], minorStars: [] },
                { name: '官禄', index: 10, majorStars: [{ name: '廉贞', brightness: '旺' }], minorStars: [] },
                { name: '夫妻', index: 4, majorStars: [{ name: '天府', brightness: '庙' }], minorStars: [] },
              ],
            },
          },
          prompt: { text: '' },
        },
      },
      astrolabe: {
        systemId: 'astrolabe',
        payload: {},
        result: {
          data: {
            basis: { utcDateTime: '1990-05-15T06:30:00.000Z' },
            points: [
              { id: 'sun', name: '太阳', sign: '金牛座', house: 10, dignity: '旺' },
              { id: 'mercury', name: '水星', sign: '金牛座', house: 10, dignity: '庙' },
              { id: 'jupiter', name: '木星', sign: '巨蟹座', house: 10, dignity: '旺' },
              { id: 'venus', name: '金星', sign: '白羊座', house: 2, dignity: '庙' },
              { id: 'mars', name: '火星', sign: '摩羯座', house: 2, dignity: '旺' },
              { id: 'saturn', name: '土星', sign: '摩羯座', house: 2, dignity: '庙' },
              { id: 'moon', name: '月亮', sign: '水瓶座', house: 7 },
            ],
            angles: [
              { id: 'asc', name: '上升', sign: '狮子座' },
              { id: 'mc', name: '天顶', sign: '金牛座' },
              { id: 'desc', name: '下降', sign: '水瓶座' },
            ],
            aspects: [
              { pointA: '太阳', pointB: '火星', type: 'square', aspect: '刑', deviation: 0.6 },
              { pointA: '太阳', pointB: '土星', type: 'trine', aspect: '拱', deviation: 0.8 },
              { pointA: '金星', pointB: '木星', type: 'sextile', aspect: '六合', deviation: 0.9 },
            ],
            patterns: [{ name: 'T字刑', summary: '太阳-火星-月亮形成紧相位 T 字刑' }],
          },
          prompt: { text: '' },
        },
      },
      qizheng: {
        systemId: 'qizheng',
        payload: {},
        result: {
          data: {
            basis: { utcTimestamp: Date.parse('1990-05-15T06:30:00.000Z') },
            mingZhu: '日',
            mingDu: { duZhu: '木' },
            twelvePalaces: [{ palace: '命宫', signBranch: '午' }],
            starPlacements: [
              { name: '木', palace: '官禄', dignity: '庙' },
              { name: '金', palace: '财帛', dignity: '旺' },
            ],
          },
          prompt: { text: '' },
        },
      },
      'qimen-lifetime': {
        systemId: 'qimen-lifetime',
        payload: {},
        result: {
          data: {
            baseChart: {
              isYangDun: true,
              juShu: 4,
              zhiFu: '天任',
              zhiShi: '生门',
              jiuGongGe: [{ palace: 8, palaceName: '艮八宫', door: '生门', star: '天任', deity: '值符' }],
            },
            topicCandidates: [
              { topic: 'career', primaryPalaces: [8] },
              { topic: 'wealth', primaryPalaces: [8] },
            ],
          },
          prompt: { text: '' },
        },
      },
    };

    // 4 体系组合（含紫微+复杂星盘+七政+奇门，不含八字）：星盘×七政触发同源星历聚焦对照，而紫微/奇门保留无共同量纲边界且不构造跨范式投票
    const fourSys = assembleMultiHecanResult({
      person: exactPerson,
      selectedSystems: ['ziwei', 'astrolabe', 'qizheng', 'qimen-lifetime'],
      computedMap: compoundMap,
      omitted: [],
      question: '综合看事业财运与关系张力',
    });
    assert.deepEqual(fourSys.data.computedSystems, ['ziwei', 'astrolabe', 'qizheng', 'qimen-lifetime']);
    assert.equal(fourSys.data.alignment, undefined);
    assert.equal(fourSys.data.corroboration, undefined);
    assert.equal(fourSys.data.crossResonance, undefined);
    assert.ok(fourSys.data.pairedCorroborations?.some((p) => p.id === 'astro-trinity'));
    assert.match(fourSys.prompt.text, /【跨体系主题矩阵】/);
    assert.match(fourSys.prompt.text, /【跨体系共振与分歧预筛】/);
    assert.match(fourSys.prompt.text, /其余已选体系边界（紫微斗数、奇门终身局）.*无法比较\/依据不足/);
    assert.match(fourSys.prompt.text, /【一、紫微斗数精要】/);
    assert.match(fourSys.prompt.text, /【二、西洋星盘精要】/);
    assert.match(fourSys.prompt.text, /【三、七政四余精要】/);
    assert.match(fourSys.prompt.text, /【四、奇门终身局精要】/);
    assert.doesNotMatch(fourSys.prompt.text, /\[条件同向·|\[跨体系张力·|\[强共振·/);

    // 3 体系组合（八字+复杂星盘+七政，不含紫微）：星盘×七政走同源星历对照，八字单独保持独立边界
    const threeSys = assembleMultiHecanResult({
      person: exactPerson,
      selectedSystems: ['bazi', 'astrolabe', 'qizheng'],
      computedMap: compoundMap,
      omitted: [],
      question: '事业财运方向',
    });
    assert.deepEqual(threeSys.data.computedSystems, ['bazi', 'astrolabe', 'qizheng']);
    assert.equal(threeSys.data.alignment, undefined);
    assert.equal(threeSys.data.corroboration, undefined);
    assert.equal(threeSys.data.crossResonance, undefined);
    assert.ok(threeSys.data.pairedCorroborations?.some((p) => p.id === 'astro-trinity'));
    assert.match(threeSys.prompt.text, /【跨体系主题矩阵】/);
    assert.match(threeSys.prompt.text, /【跨体系共振与分歧预筛】/);
    assert.match(threeSys.prompt.text, /其余已选体系边界（八字）.*无法比较\/依据不足/);
    assert.match(threeSys.prompt.text, /【一、八字精要】/);
    assert.match(threeSys.prompt.text, /【二、西洋星盘精要】/);
    assert.match(threeSys.prompt.text, /【三、七政四余精要】/);
    assert.doesNotMatch(threeSys.prompt.text, /\[条件同向·|\[跨体系张力·|\[强共振·/);
  });

  test('multi-hecan 主题焦点与契约统一收紧：无 crossSystemBalance 时禁止跨盘印证/自创映射，且 includeClassics=false 绝不从缓存重注古籍', async () => {
    const nonPaired = await runMultiHecan({
      person: exactPerson,
      selectedSystems: ['bazi', 'astrolabe'],
      question: '请重点分析事业发展和财运方向',
      options: { includeClassics: false, applyGlobalRules: false },
    });

    const nonPairedText = nonPaired.result.prompt.text;
    assert.equal(nonPaired.result.data.corroboration, undefined);
    assert.equal(nonPaired.result.data.crossResonance, undefined);
    assert.doesNotMatch(nonPairedText, /跨盘印证|跨盘对照|跨盘研判|再做跨盘对照|提炼跨体系共振主线/);
    assert.match(nonPairedText, /无法比较\/依据不足/);
    assert.match(nonPairedText, /不得以同对象、同时间或同口径为由/);
    assert.match(nonPairedText, /禁止将不同体系的术语、宫位、星曜、五行标签自创映射、投票或合成一个分数/);
    assert.equal(nonPairedText.includes('【典籍参考】'), false);
    assert.equal(nonPairedText.includes('【典籍片段】'), false);
    assert.equal(nonPairedText.includes('【经典依据】'), false);

    // 即使上游缓存条目自带【典籍片段】/【经典依据】，includeClassics=false 重新组装也不得泄露任何古籍段落
    const pollutedComputedMap: typeof nonPaired.computedMap = {
      bazi: {
        ...nonPaired.computedMap.bazi!,
        result: {
          ...nonPaired.computedMap.bazi!.result,
          prompt: {
            text: `${nonPaired.computedMap.bazi!.result.prompt?.text ?? ''}\n\n【典籍片段】\n- 《滴天髓》伪注入测试句\n\n【经典依据】\n- 资料提要测试句`,
          },
        },
      },
      astrolabe: nonPaired.computedMap.astrolabe!,
    };
    const reassembledOff = assembleMultiHecanResult({
      person: exactPerson,
      selectedSystems: ['bazi', 'astrolabe'],
      computedMap: pollutedComputedMap,
      omitted: [],
      question: '事业发展方向',
      options: { includeClassics: false },
    });
    assert.equal(reassembledOff.prompt.text.includes('【典籍参考】'), false);
    assert.equal(reassembledOff.prompt.text.includes('【典籍片段】'), false);
    assert.equal(reassembledOff.prompt.text.includes('【经典依据】'), false);
    assert.equal(reassembledOff.prompt.text.includes('伪注入测试句'), false);
    assert.equal(reassembledOff.prompt.text.includes('资料提要测试句'), false);

    // 精确八字+紫微+西洋星盘：保留精确八字×紫微 crossSystemBalance，同时严禁对其余体系自创映射
    const mixedWithPair = await runMultiHecan({
      person: exactPerson,
      selectedSystems: ['bazi', 'ziwei', 'astrolabe'],
      question: '事业发展方向',
      options: { includeClassics: false, applyGlobalRules: false },
    });
    assert.ok(mixedWithPair.result.data.corroboration);
    assert.match(mixedWithPair.result.prompt.text, /【跨体系共振与分歧预筛】/);
    assert.match(mixedWithPair.result.prompt.text, /同确切出生时刻八字×紫微专用结构化互证/);
    assert.doesNotMatch(mixedWithPair.result.prompt.text, /crossSystemBalance/);
    assert.match(mixedWithPair.result.prompt.text, /其余已选体系边界（西洋星盘）.*无法比较\/依据不足/);
    assert.doesNotMatch(mixedWithPair.result.prompt.text, /跨盘印证|再做跨盘对照/);
  });
});
