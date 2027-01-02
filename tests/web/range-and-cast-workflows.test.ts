import { findProps, mockReact } from './react-harness';
import { setGlobal } from '../fixtures/browser';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { test, type TestContext, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { DomainError } from '../../src/core/domain-error';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { splitPromptQuestion } from '../../src/prompt/prompt-question';
import { formatPromptForTier, transformResultPrompt } from '../../src/app/components/result/result-prompt';
import { buildDivinationPayload, validateDivinationFormInput, type DivinationFormStateSnapshot, createZiweiCardsDraw } from '../../src/app/components/divination/divination-form-helpers';
import { type DayangLineResult, buildDayangManualLine, computeDayangSingleChange, computeDayangThreeChanges, rollShengbeiResult, rollThreeCoins, rollYarrowSingleLine } from '../../src/app/components/divination/ritual-rng';
import { numberEnergyInput } from '../../src/schemas/index';
import { createShuffledLenormandDeck, createShuffledTarotDeck } from '../../src/interactive';
import { getDivinationTime, getProlepticGregorianSolarDay } from '../../src/systems/calendar';
import { getLunarDayAt } from '../../src/systems/lunar-calendar';
import { DEFAULT_WORKSPACE_PREFERENCES } from '../../src/app/workspace-catalog';
import { setWebAiMode, writeWebAiConfig, fetchBuiltinAiStatus, formatWebAiModelLabel, getCachedBuiltinAiModel } from '../../src/web/web-ai';
import { loadStoredSingleReadings } from '../../src/web/workspace/single-reading-storage';
import { runRangeScanInBackground } from '../../src/workers/range-runner';
import { type RangeWorkerRequest, type RangeWorkerResponse } from '../../src/workers/range.worker';
import { browserQizhengPeriodDataset } from '../../src/data/loaders/qizheng-period-data';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DivinationSettingsButton } from '../../src/app/components/divination/DivinationSettingsButton';
import { CardStudioToolbar } from '../../src/app/components/divination/CardStudioChrome';
import { buildLenormandSettings, buildRuneSettings, buildTarotSettings, buildZiweiSettings } from '../../src/app/components/divination/card-deck-settings';
import { DEFAULT_GLOBAL_RULES, GLOBAL_RULES_STORAGE_KEY, loadGlobalRules, saveGlobalRules } from '../../src/web/web-settings';
import { createAsyncGeneration } from '../../src/lib/async-generation';
import { loadDivinationRecords, deleteDivinationRecord, ensureDivinationHistoryReady, loadDivinationRecordResult } from '../../src/web/workspace/cases-store';
import { BACKUP_FORMAT_TAG, importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { generateQimen } from '../../src/systems/qimen/chart';
import { ELDER_FUTHARK_RUNES, runes } from '../../src/systems/runes';
import { runesInput, ziweiCardsInput } from '../../src/schemas/divination';
import { ziweiCards } from '../../src/systems/ziwei-cards';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';
import { setTimeout } from 'node:timers/promises';
import { BUILTIN_AI_BASE_URL } from '../../src/ai';
import { supportsPromptClassicsTier } from '../../src/prompt/prompt-tiers';
import {
  createDivinationCalcCache,
  liveDivinationCacheKey,
  prepareLiveDivinationPayload,
  scheduleLiveDivinationCalculation,
} from '../../src/app/components/divination/useLiveDivinationCalc';
import { appendPromptContext } from '../../src/app/components/shared/PromptContextDrawer';
import {
  chartPromptMessages,
  createStreamingChartReading,
  formatChartReadingError,
  mergeChartUserMessages,
  type ChartReadingFrame,
} from '../../src/app/components/shared/useStreamingChartReading';

describe("range and cast workflows", () => {
  const currentTime = '2026-06-15T00:00:00Z';
  const question = '怎样平衡工作和家庭？';
  const manualLiuyao = { method: 'manual', yaos: [7, 8, 7, 8, 7, 8] };

  test('range Worker aborts stalled asteroid fetches and the shard loader also times out a stalled body', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const messages: RangeWorkerResponse[] = [];
    const worker = {
      postMessage(message: RangeWorkerResponse) { messages.push(message); },
      onmessage: undefined as undefined | ((event: { data: RangeWorkerRequest }) => Promise<void>),
    };
    setGlobal(t, 'self', worker);
    setGlobal(t, '__MINGYU_BROWSER_ASSETS__', true);
    const requests: { url: string; signal?: AbortSignal | null }[] = [];
    const fourRequests = Promise.withResolvers<void>();
    const fifthRequest = Promise.withResolvers<void>();
    setGlobal(t, 'fetch', (url: string, init?: RequestInit) => {
      requests.push({ url, signal: init?.signal });
      if (requests.length === 4) fourRequests.resolve();
      if (requests.length === 5) fifthRequest.resolve();
      if (url.startsWith('/qizheng-period-data/')) {
        // A response with headers and a body stream that never yields.
        return Promise.resolve(new Response(new ReadableStream(), { headers: { 'content-type': 'application/json' } }));
      }
      return new Promise<Response>(() => {});
    });
    await import('../../src/workers/range.worker');
    const pending = worker.onmessage!({ data: {
      id: 20, kind: 'astrolabe-range',
      payload: { question, currentTime, birth: { year: 1990, month: 6, day: 15, hour: 12, minute: 0, timezone: 8, latitude: 31.23, longitude: 121.47 },
        range: { start: '1990-06-15T04:00:00Z', end: '1990-06-15T04:00:02Z' }, options: { includeAsteroids: true } },
    } });
    await Promise.race([fourRequests.promise, pending]);
    assert.deepEqual(messages.map(({ type }) => type), ['ready']);
    assert.equal(requests.length, 4);
    assert.ok(requests.every(({ url, signal }) => url.startsWith('/asteroid-data/') && signal && !signal.aborted));
    t.mock.timers.tick(15_000);
    await pending;
    assert.equal(messages.at(-1)?.type, 'error');
    assert.match((messages.at(-1) as Extract<RangeWorkerResponse, { type: 'error' }>).error, /资源加载超时/);
    assert.ok(requests.every(({ signal }) => signal?.aborted));

    const shard = browserQizhengPeriodDataset('shard-2025-2049');
    await Promise.race([fifthRequest.promise, shard.catch(() => {})]);
    t.mock.timers.tick(15_000);
    await assert.rejects(shard, /资源加载超时/);
    assert.equal(requests.length, 5);
    assert.equal(requests.at(-1)?.signal?.aborted, true);
  });

  test('dual-person loose births merge timezone and coordinates before defaults, and report conflicts', async () => {
    const person2 = { birth: '1992-05-12 10:30+08:00', timezone: '8', gender: '女' };
    const loose = { question, currentTime, person1: { birth: '2024-02-04 08:00', timeZoneId: 'America/Los_Angeles', gender: '男' }, person2 };
    const input = normalizeAgentToolInput('bazi-synastry', loose);
    const result = await calculate('bazi-synastry', input);
    const chart = result.data.charts.person1;
    assert.equal(chart.basis.utcTimestamp, Date.parse('2024-02-04T16:00:00Z'));
    assert.equal(chart.pillars.year.ganZhi, '甲辰');
    assert.equal(chart.pillars.month.ganZhi, '丙寅');
    assert.equal(result.data.input.person1.timezone, undefined);
    assert.equal(result.data.input.person2.timezone, 8);
    assert.equal(result.data.input.person2.gender, 'female');

    const astro = normalizeAgentToolInput('astrolabe-synastry', {
      ...loose, person1: { ...loose.person1, latitude: '34.05', longitude: '-118.24' },
    });
    assert.deepEqual(astro.person1, {
      year: 2024, month: 2, day: 4, hour: 8, minute: 0, second: 0, timeZoneId: 'America/Los_Angeles',
      latitude: 34.05, longitude: -118.24, gender: 'male',
    });
    await calculate('astrolabe-synastry', astro);
    const ziwei = normalizeAgentToolInput('ziwei-synastry', loose);
    assert.deepEqual(ziwei.person1, { gender: 'male', birth: {
      year: 2024, month: 2, day: 4, timeZoneId: 'America/Los_Angeles', clock: { kind: 'exact', hour: 8, minute: 0, second: 0 },
    } });
    const maya = normalizeAgentToolInput('maya', loose);
    assert.equal((maya.person1 as Record<string, unknown>).timeZoneId, 'America/Los_Angeles');
    for (const [method, person, field] of [
      ['bazi-synastry', { birth: '1992-05-12 10:30+08:00', timezone: 9 }, 'timezone'],
      ['bazi-synastry', { birth: '2024-02-04 08:00+08:00', timeZoneId: 'America/Los_Angeles' }, 'timezone'],
      ['bazi-synastry', { birth: { timeZoneId: 'Asia/Shanghai' }, timeZoneId: 'America/Los_Angeles' }, 'timeZoneId'],
      ['astrolabe-synastry', { birth: { longitude: 30 }, longitude: 50 }, 'longitude'],
      ['ziwei-synastry', { birth: { clock: { hour: 8 } }, clock: { hour: 9 } }, 'clock.hour'],
    ] as const) {
      assert.throws(() => normalizeAgentToolInput(method, { ...loose, person2: person }),
        (error: unknown) => error instanceof DomainError && error.code === 'INPUT_VALIDATION_ERROR'
          && error.path === `person2.birth.${field}` && /冲突/.test(error.message));
    }
    const fallBack = normalizeAgentToolInput('bazi-synastry', { ...loose,
      person1: { birth: '2024-11-03 01:30-07:00', timeZoneId: 'America/Los_Angeles' },
    });
    assert.equal((await calculate('bazi-synastry', fallBack)).data.charts.person1.basis.utcTimestamp,
      Date.parse('2024-11-03T08:30:00Z'));
  });

  test('range calculations and reprompts preserve every branch and comparison rule at every prompt tier', async () => {
    const custom = '我想问下一步怎么做。\n\n【任务】\n保留用户的标题。\n\n【问题】\n这是原话。';
    const cases = [
      { method: 'liuyao', rule: '范围解读要求', count: 3, range: { start: '2026-06-15T22:40:00+08:00', end: '2026-06-16T00:40:00+08:00' },
        settings: { liuyao: { ...manualLiuyao, ziHourMode: '00:00' } } },
      { method: 'jinkoujue', rule: '范围任务', count: 2, range: { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' },
        settings: { jinkoujue: { method: 'branch', branch: '午' } } },
    ] as const;
    for (const { method, rule, count, range, settings } of cases) {
      const result = await calculate(method, { question, currentTime, range, ...settings });
      const follow = await reprompt({ method, result, question: custom, currentTime });
      assert.equal(result.data.branches.length, count);
      assert.equal([...result.prompt.text.matchAll(/^【问题】$/gm)].length, 1);
      assert.equal(splitPromptQuestion(follow.prompt.text).questionSection, `【问题】\n${custom}`);
      for (const tier of ['brief', 'standard', 'deep'] as const) {
        const empty = formatPromptForTier(follow.prompt.text, tier, '');
        assert.equal([...empty.matchAll(/^【分支 \d+】$/gm)].length, count);
        assert.ok(empty.includes(`【${rule}】`));
        assert.doesNotMatch(empty, /【问题】|我想问下一步|保留用户的标题/);
        const formatted = transformResultPrompt(follow.prompt.text, method, {
          questionDraft: custom, promptDensityTier: tier, currentCtx: { mode: 'divination', question: custom },
        } as Parameters<typeof transformResultPrompt>[2]);
        assert.ok(formatted.includes(`【${rule}】`));
        assert.ok(formatted.endsWith(`【问题】\n${custom}`));
      }
    }
    assert.equal(formatPromptForTier('【事实】\n盘面\n\n【问题】', 'standard', ''), '【事实】\n盘面');
  });

  test('Tarot and Lenormand retain shown cards, shuffle mode and supplied draw provenance', async () => {
    for (const [reversalMode, selectionMode, drawMethod] of [
      ['upright-only', 'interactive', '用户逐张抽取牌面'],
      ['balanced', 'random', '界面随机抽取牌面'],
      ['realistic', 'manual', '用户按牌位手工录入'],
    ] as const) {
      const cards = (await createShuffledTarotDeck({ reversalMode })).slice(0, 3);
      const input = buildDivinationPayload({
        method: 'tarot', question, liveNowDate: new Date(currentTime), tarotSpreadId: 'three', tarotDeckScope: 'all',
        tarotDrawMode: selectionMode, tarotReversalMode: reversalMode, tarotDrawnCards: cards,
      } as DivinationFormStateSnapshot);
      const result = await calculate('tarot', { ...input, currentTime });
      assert.equal(result.data.draw.reversalMode, selectionMode === 'manual' ? undefined : reversalMode);
      assert.equal(result.data.draw.method, drawMethod);
      assert.deepEqual(result.data.cards.map(({ id, reversed }) => ({ id, reversed })), cards.map(({ id, reversed }) => ({ id, reversed })));
      const follow = await reprompt({ method: result.method, result, question, currentTime });
      if (reversalMode === 'upright-only') {
        assert.match(follow.prompt.text, /仅正位/);
        assert.doesNotMatch(follow.prompt.text, /约 30% 逆位/);
      }
    }
    await assert.rejects(() => calculate('tarot', { question, currentTime, tarot: {
      reversalMode: 'upright-only', selectionMode: 'random', manualCards: [{ id: 1, reversed: true }],
    } }), /与仅正位设置不一致/);
    const cards = (await createShuffledLenormandDeck()).slice(0, 3);
    for (const [mode, label] of [['random', '界面随机抽取牌面'], ['manual', '用户按牌位手工录入'], ['interactive', '用户逐张抽取牌面']] as const) {
      const payload = buildDivinationPayload({
        method: 'lenormand', question, liveNowDate: new Date(currentTime), lenormandSpreadId: 'three', lenormandDrawMode: mode, lenormandDrawnCards: cards,
      } as DivinationFormStateSnapshot);
      const result = await calculate('lenormand', { ...payload, currentTime });
      assert.equal(result.data.draw.method, label);
      assert.deepEqual(result.data.cards.map(({ id }) => id), cards.map(({ id }) => id));
      await reprompt({ method: result.method, result, question, currentTime });
    }
  });

  test('interactive and one-click yarrow casts submit the exact eighteen splits and replay six lines', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    setGlobal(t, 'window', { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout });
    const { render } = mockReact(t, 'ManualCastStudio.tsx?yarrow-fixture');
    const { useInteractiveLiuyaoParts } = await import(new URL('../../src/app/components/divination/ManualCastStudio.tsx?yarrow-fixture', import.meta.url).href);
    let yarrowLines: DayangLineResult[] = [];
    const view = () => render(() => useInteractiveLiuyaoParts({
      mode: 'yarrow', yarrowLines, coinThrows: [], manualYaos: [], isShaking: false,
      onRequestShakeCoin() {}, onUpdateCoins() {}, onUpdateManual() {},
      onUpdateYarrow(next) { yarrowLines = next; },
    }));
    const select = findProps(view().leftExtra, (props) => typeof props.onSplitCast === 'function')!;
    select.onSplitCast(24);
    t.mock.timers.tick(210);
    const second = findProps(view().leftExtra, (props) => props.activeSplitInfo?.step === 2);
    assert.ok(second);
    assert.equal(second.activeSplitInfo.left + second.activeSplitInfo.right, second.activeSplitInfo.before);
    t.mock.timers.tick(430);
    assert.equal(yarrowLines[0].changes[0].left, 24);
    assert.equal(yarrowLines[0].changes.length, 3);
    const snapshot = () => ({
      method: 'liuyao', question, timeMode: 'now', liveNowDate: new Date(currentTime), liuyaoCastMode: 'yarrow', liuyaoYarrowLines: yarrowLines,
      liuyaoTimeStandard: 'beijing', liuyaoTimezoneOffsetMinutes: 480,
    } as DivinationFormStateSnapshot);
    assert.match(validateDivinationFormInput(snapshot())!, /演满六爻/);
    findProps(view().actions, (props) => props.children === '连演六爻')!.onClick();
    assert.ok(view().isComplete);
    assert.equal(validateDivinationFormInput(snapshot()), null);
    const payload = buildDivinationPayload(snapshot());
    const splits = yarrowLines.flatMap((line) => line.changes.map(({ left }) => left));
    assert.equal(splits.length, 18);
    assert.deepEqual(payload.liuyao, { ...payload.liuyao as object, method: 'yarrow', yarrowSplits: splits });
    assert.equal(Object.hasOwn(payload.liuyao as object, 'yaos'), false);
    const result = await calculate('liuyao', { ...payload, currentTime });
    assert.equal(result.data.generation.method, 'yarrow');
    assert.deepEqual(result.data.yaoArray, yarrowLines.map(({ value }) => value));
    assert.deepEqual(result.data.generation.yarrow.lines.flatMap(({ changes }) => changes.map(({ left }) => left)), splits);
    const replay = await reprompt({ method: result.method, result, currentTime, question });
    assert.ok(replay.prompt.text.includes(result.data.originalName));
    assert.ok(replay.prompt.text.includes(question));
  });

  function fakeHistory() {
    const entries = [{ state: null as any, url: 'https://workspace.example/' }];
    let index = 0;
    const target = new EventTarget();
    const urlAt = (url?: string) => new URL(url ?? entries[index].url, entries[index].url).href;
    const history = {
      get state() { return entries[index].state; },
      pushState(state: unknown, _unused: string, url?: string) {
        entries.splice(index + 1, entries.length, { state: structuredClone(state), url: urlAt(url) });
        index++;
      },
      replaceState(state: unknown, _unused: string, url?: string) {
        entries[index] = { state: structuredClone(state), url: urlAt(url) };
      },
      go(delta: number) {
        assert.ok(entries[index + delta]);
        index += delta;
        target.dispatchEvent(new Event('popstate'));
      },
    };
    return Object.assign(target, {
      history, innerWidth: 390,
      location: {
        get pathname() { return new URL(entries[index].url).pathname; },
        get search() { return new URL(entries[index].url).search; },
        get href() { return entries[index].url; },
      },
    });
  }

  test('browser Back and Forward restore the mobile back stack for the exact navigation entry', async (t) => {
    const browser = fakeHistory();
    const { render } = mockReact(t, 'useWorkspaceNavigation.ts', 'useWorkspaceBrowserNavigation.ts', 'useEdgeSwipeBack.ts');
    setGlobal(t, 'window', browser);
    const { useWorkspaceNavigation } = await import('../../src/app/hooks/useWorkspaceNavigation');
    const { useWorkspaceBrowserNavigation } = await import('../../src/app/hooks/useWorkspaceBrowserNavigation');
    const noop = () => {};
    const route: Record<string, any> = {
      activeRoute: 'home', activeMethod: 'bazi', activeFeatureId: '', activeDomainHint: 'home', activeDomain: 'home',
      fortuneScope: 'daily', currentUtilityMainTab: 'name-char', currentAlmanacSubTab: 'calendar',
      currentNameCharSubTab: 'character-query', compatibilityMethod: 'bazi-synastry',
      preferredPersonalChartTab: 'bazi', currentDivinationMethod: 'liuyao',
      setCompatibilityEditSelf: noop, setCurrentDivinationMethod: noop, setPreferredPersonalChartTab: noop, setCompatibilityMethod: noop,
    };
    for (const key of ['activeRoute', 'activeMethod', 'activeFeatureId', 'activeDomainHint', 'fortuneScope',
      'currentUtilityMainTab', 'currentAlmanacSubTab', 'currentNameCharSubTab']) {
      route['set' + key[0].toUpperCase() + key.slice(1)] = (value: unknown) => {
        route[key] = value;
        if (key === 'activeDomainHint') route.activeDomain = value;
      };
    }
    const chat = { agentRunningRef: { current: true }, activeAgentSessionId: '', agentSessionsRef: { current: [] },
      setActiveAgentSessionId: noop, addAgentSession: noop };
    const resultState = { mobileResultAssistantOpen: false, resultControllerRef: { current: null },
      activeResultMetaRef: { current: {} }, lastResultContextRef: { current: {} },
      resultOpenGeneration: { invalidate: noop }, setMobileResultAssistantOpen: noop };
    const dialogs = { consumeModalBackPopState: () => false, hasOpenWorkspaceModal: false,
      setDrawerTab: noop, setDrawerFillTarget: noop, setChartError: noop, setTimeReverseContext: noop };
    const results = { restoreResultFromLocation: async () => {}, callbacksRef: { current: {} } };
    const view = () => render(() => {
      const nav = useWorkspaceNavigation(route as Parameters<typeof useWorkspaceNavigation>[0], chat,
        resultState as Parameters<typeof useWorkspaceNavigation>[2], dialogs, { setStoreRevision: noop });
      const ui = useWorkspaceBrowserNavigation(route as Parameters<typeof useWorkspaceBrowserNavigation>[0],
        resultState as Parameters<typeof useWorkspaceBrowserNavigation>[1], dialogs, DEFAULT_WORKSPACE_PREFERENCES, chat, nav,
        results as Parameters<typeof useWorkspaceBrowserNavigation>[6]);
      return { nav, ui };
    });
    view().ui.domainTabs.find(({ id }) => id === 'tools')!.onClick();
    view().nav.navigateToUtilities('character-query');
    const dictionaryEntryId = browser.history.state.mingyuNavigation.id;
    view().nav.navigateToUtilities('zhouyi');
    view().nav.navigateToUtilities('terms');
    const termsEntryId = browser.history.state.mingyuNavigation.id;
    assert.notEqual(termsEntryId, dictionaryEntryId);

    browser.history.go(-2);
    assert.equal(route.currentNameCharSubTab, 'character-query');
    assert.deepEqual(view().nav.navBackStackRef.current.map(({ route }) => route), ['tools']);
    browser.history.go(2);
    assert.equal(browser.history.state.mingyuNavigation.id, termsEntryId);
    assert.equal(view().nav.navBackStackRef.current.at(-1)?.nameCharSubTab, 'zhouyi');

    browser.history.go(-2);
    view().ui.handleMobileBack();
    assert.equal(route.activeRoute, 'tools');
    assert.equal(browser.location.pathname, '/tools');
    assert.equal(browser.history.state.mingyuNavigation.id, dictionaryEntryId);
  });

  test('stopping a real single-chart follow-up exports the submitted question, partial answer and stop status', async (t) => {
    const rows = new Map<string, string>();
    const storage = {
      getItem: (key: string) => rows.get(key) ?? null,
      setItem: (key: string, value: string) => { rows.set(key, value); },
      removeItem: (key: string) => { rows.delete(key); },
    };
    const browser = Object.assign(new EventTarget(), { localStorage: storage, setTimeout() {} });
    setGlobal(t, 'window', browser);
    setGlobal(t, 'localStorage', storage);
    setGlobal(t, 'indexedDB', undefined);
    let downloaded: Blob | undefined;
    let clicks = 0;
    setGlobal(t, 'document', { createElement: () => ({ click: () => { clicks++; } }) });
    t.mock.method(URL, 'createObjectURL', (blob: Blob) => { downloaded = blob; return 'blob:test'; });

    let requests = 0;
    let pendingSignal: AbortSignal | undefined;
    setGlobal(t, 'fetch', async (_input: string, init: RequestInit) => {
      requests++;
      const complete = requests === 1;
      pendingSignal = init.signal ?? undefined;
      const response = new ReadableStream<Uint8Array>({
        start(controller) {
          const chunk = { choices: [{ delta: { content: complete ? '整体解读正文' : '已收到的追问残答' }, finish_reason: complete ? 'stop' : null }] };
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
          if (complete) controller.close();
          else init.signal?.addEventListener('abort', () => controller.close(), { once: true });
        },
      });
      return new Response(response, { headers: { 'content-type': 'text/event-stream' } });
    });
    assert.equal(setWebAiMode('custom', true), true);
    assert.equal(writeWebAiConfig({ baseUrl: 'https://model.example/v1', model: 'mock-model' }), true);
    const { mountSingleReading } = await import('./reading-panel-harness');
    const reading = mountSingleReading(t, '【盘面】\n本命盘资料');
    reading.start();
    await new Promise(setImmediate);
    assert.equal(loadStoredSingleReadings()[0]?.messages[0]?.content, '整体解读正文');

    reading.ask('下一步职业选择？');
    await new Promise(setImmediate);
    reading.stop();
    assert.equal(pendingSignal?.aborted, true);
    reading.export();
    assert.equal(clicks, 1);
    const md = await downloaded!.text();
    assert.equal([...md.matchAll(/^## 核心盘面解读$/gm)].length, 1);
    assert.match(md, /## 追问 1\n\n下一步职业选择？/);
    assert.match(md, /## 追问回复 1\n\n- 状态：已停止[\s\S]*已收到的追问残答/);
    const savedAfterStop = loadStoredSingleReadings()[0]?.messages ?? [];
    assert.equal(savedAfterStop.length, 3);
    assert.equal(savedAfterStop[2]?.content, '已收到的追问残答');
    assert.equal(savedAfterStop[2]?.status, 'stopped');

    reading.start();
    reading.stop();
    reading.export();
    const restarted = await downloaded!.text();
    assert.equal(loadStoredSingleReadings()[0]?.messages.length, 3);
    assert.equal(loadStoredSingleReadings()[0]?.messages[0]?.content, '整体解读正文');
    assert.match(restarted, /## 重新解读\n\n- 状态：已停止/);
  });

  test('range runner times out startup and stalled scans, renewing only on valid progress', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let worker!: FakeWorker;
    class FakeWorker {
      onmessage?: (event: { data: unknown }) => void;
      request!: RangeWorkerRequest;
      terminations = 0;
      constructor() { worker = this; }
      postMessage(request: RangeWorkerRequest) { this.request = request; }
      terminate() { this.terminations++; }
      send(message: Record<string, unknown>) { this.onmessage?.({ data: { id: this.request.id, ...message } }); }
    }
    setGlobal(t, 'window', {});
    setGlobal(t, 'Worker', FakeWorker);
    const startup = runRangeScanInBackground('astrolabe-range', {});
    worker.send({ id: -1, type: 'ready' });
    worker.send({ type: 'progress', completed: 2, total: 1 });
    t.mock.timers.tick(30_000);
    await assert.rejects(startup, { code: 'WORKER_START_TIMEOUT', message: /启动超时/ });
    assert.equal(worker.terminations, 1);

    const seen: number[] = [];
    const stalled = runRangeScanInBackground('qizheng-range', {}, { onProgress: (completed) => seen.push(completed) });
    worker.send({ type: 'ready' });
    t.mock.timers.tick(45_000);
    worker.send({ type: 'progress', completed: 5, total: 10 });
    t.mock.timers.tick(59_999);
    worker.send({ type: 'ready' });
    worker.send({ type: 'progress', completed: 5, total: 10 });
    worker.send({ type: 'progress', completed: 6, total: 11 });
    assert.equal(worker.terminations, 0);
    t.mock.timers.tick(1);
    await assert.rejects(stalled, { code: 'WORKER_IDLE_TIMEOUT', message: /没有进展/ });
    assert.deepEqual(seen, [5]);
    assert.equal(worker.terminations, 1);

    const completed = runRangeScanInBackground('qizheng-range', {});
    worker.send({ type: 'progress', completed: 1, total: 1 });
    worker.send({ type: 'result', result: '完成' });
    assert.equal(await completed, '完成');
    t.mock.timers.tick(60_000);
    assert.equal(worker.terminations, 1);
    const abort = new AbortController();
    const canceled = runRangeScanInBackground('qizheng-range', {}, { signal: abort.signal });
    abort.abort();
    await assert.rejects(canceled, { name: 'AbortError' });
    t.mock.timers.tick(60_000);
    assert.equal(worker.terminations, 1);
  });

  test("historical ISO instants use continuous day math", async () => {
    const at = '1582-10-10T04:00:00Z';
    const options = { question, currentTime, ssgw: { method: 'manual', number: 1 } };
    const sign = await calculate('ssgw', { ...options, divinationTime: at });
    const expected = getDivinationTime(new Date(at)).ganzhi;
    assert.deepEqual(sign.data.ganzhi, expected);
    assert.equal(getProlepticGregorianSolarDay({ year: 1582, month: 10, day: 10 }).toString(), '1582年9月30日');
    await reprompt({ method: 'ssgw', result: sign, question, currentTime });
    const range = { start: at, end: '1582-10-10T04:02:00Z' };
    const scan = await calculate('liuyao', { question, currentTime, range, liuyao: manualLiuyao });
    const branch = scan.data.branches[0];
    assert.deepEqual(branch.data.ganzhi, expected);
    assert.deepEqual(branch.background.solar, { year: 1582, month: 10, day: 10 });
    assert.equal(branch.background.lunar.day, getLunarDayAt(Date.parse(at)).getDay());
    await reprompt({ method: 'liuyao', result: scan, question, currentTime });
  });

  test('number-energy form and strict schema accept 64 formatted digits and reject 65', async (t) => {
    const { render } = mockReact(t, 'UtilitiesView.tsx');
    const { UtilitiesView } = await import('../../src/app/views/UtilitiesView');
    const calls: { method: string; payload: Record<string, unknown> }[] = [];
    const noop = () => {};
    const view = () => render(() => UtilitiesView({
      currentUtilityMainTab: 'number-energy', currentAlmanacSubTab: 'calendar', currentNameCharSubTab: 'zhouyi',
      personalCases: [], divinationLatestPayloadRef: { current: {} }, onNavigateHome: noop, onNavigateToUtilities: noop,
      onOpenAlmanacPreset: noop, onOpenZhouyiResult: noop,
      onExecuteDivination: (method, payload) => { calls.push({ method, payload }); },
    }));
    const enter = (value: string) => findProps(view(), (props) => props.type === 'text' && typeof props.onChange === 'function')!.onChange({ target: { value } });
    const submit = () => findProps(view(), (props) => props.children === '解析数字')!.onClick();
    const formatted = Array(64).fill('１').join('-');
    assert.equal(formatted.length, 127);
    enter(formatted);
    submit();
    assert.equal(calls[0].method, 'number-energy');
    const result = await calculate('number-energy', calls[0].payload);
    assert.equal(result.data.input.value, formatted);
    assert.equal(result.data.normalized, '1'.repeat(64));
    await reprompt({ method: result.method, result, question, currentTime });
    enter(formatted + '-1');
    submit();
    assert.equal(calls.length, 1);
    assert.ok(findProps(view(), ({ children }) => children === '请输入 1 至 64 位号码。'));
    assert.equal(numberEnergyInput.safeParse({ question, value: formatted + '-1' }).success, false);
    assert.equal(numberEnergyInput.safeParse({ question, value: '- -' }).success, false);
  });

  test('Zhouyi search and Ten Wings give an accurate range for populated pages and a notice for empty pages', async () => {
    for (const query of [{ kind: 'search', text: '乾' }, { kind: 'wings' }]) {
      const first = await calculate('zhouyi', { question, currentTime, query: { ...query, offset: 0, limit: 1 } });
      const total = first.data.result.total;
      assert.ok(total > 0);
      assert.match(first.prompt.text, /当前展示第 1–1/);
      for (const offset of [total, 64]) {
        const empty = await calculate('zhouyi', { question, currentTime, query: { ...query, offset, limit: 1 } });
        assert.equal(empty.data.result.total, total);
        assert.deepEqual(empty.data.result.items, []);
        assert.match(empty.prompt.text, /当前页无结果/);
        assert.doesNotMatch(empty.prompt.text, /当前展示第/);
        assert.match((await reprompt({ method: 'zhouyi', result: empty, question, currentTime })).prompt.text, /当前页无结果/);
      }
    }
    const noHits = await calculate('zhouyi', { question, currentTime, query: { kind: 'search', text: 'Unmatched by any hexagram' } });
    assert.match(noHits.prompt.text, /共匹配 0 卦（当前页无结果/);
  });

  test('六爻自选/摇钱/蓍草、小六壬报数与三山灵签均支持自选起卦时间与真太阳时', async () => {
    const customBase = {
      question,
      timeMode: 'custom',
      customDate: '2026-03-10',
      customTime: '14:30',
      liveNowDate: new Date(currentTime),
      useTrueSolar: true,
      placeLongitude: 105,
    } as const;

    const manualPayload = buildDivinationPayload({
      ...customBase,
      method: 'liuyao',
      liuyaoCastMode: 'manual',
      liuyaoManualYaos: [7, 8, 7, 8, 7, 8],
    } as DivinationFormStateSnapshot);
    assert.equal(manualPayload.divinationTime, '2026-03-10T14:30:00+08:00');
    const manualRes = await calculate('liuyao', { ...manualPayload, currentTime });
    assert.ok(manualRes.prompt.text.includes('2026-03-10'));

    const xlrPayload = buildDivinationPayload({
      ...customBase,
      method: 'xiaoliuren',
      xiaoliurenMode: 'numbers',
      xiaoliurenRule: 'common',
      xiaoliurenNumbers: ['3', '5', '7'],
    } as DivinationFormStateSnapshot);
    assert.equal(xlrPayload.divinationTime, '2026-03-10T14:30:00+08:00');

    const ssgwPayload = buildDivinationPayload({
      ...customBase,
      method: 'ssgw',
      ssgwMode: 'manual',
      ssgwNumber: '18',
      ssgwConfirmed: true,
    } as DivinationFormStateSnapshot);
    assert.equal(ssgwPayload.divinationTime, '2026-03-10T14:30:00+08:00');

    const mhRandomPayload = buildDivinationPayload({
      ...customBase,
      method: 'meihua',
      meihuaCastMode: 'random',
    } as DivinationFormStateSnapshot);
    assert.deepEqual(mhRandomPayload.meihua, { timeStandard: 'true-solar', longitude: 105, method: 'random' });
    assert.equal(validateDivinationFormInput({
      ...customBase,
      method: 'meihua',
      meihuaCastMode: 'random',
    } as DivinationFormStateSnapshot), null);

    const hjRefPayload = buildDivinationPayload({
      ...customBase,
      method: 'huangji-jingshi',
      huangjiMode: 'reference',
      huangjiYear: '2026',
    } as DivinationFormStateSnapshot);
    assert.deepEqual(hjRefPayload.huangji, { mode: 'reference', table: 'sound-rhythm' });

    const zwCardsPayload = buildDivinationPayload({
      ...customBase,
      method: 'ziwei-cards',
      ziweiCardsSpread: 'single',
      ziweiCardsDeckScope: 'full',
      ziweiCardsEnableSihua: true,
      ziweiCardsSiHuaStem: '丙',
      ziweiCardsThreeMode: 'time',
      ziweiCardsDrawMode: 'random',
      ziweiCardsDrawnCards: [],
    } as DivinationFormStateSnapshot);
    assert.equal(zwCardsPayload.divinationTime, '2026-03-10T14:30:00+08:00');
    assert.equal((zwCardsPayload.ziweiCards as Record<string, unknown>).siHuaStem, '丙');

    const { DEFAULT_GLOBAL_RULES, applyGlobalRulesToPayload } = await import('../../src/web/web-settings');
    const { getMethodSchoolRuleSections } = await import('../../src/web/method-school-rules');
    assert.ok(getMethodSchoolRuleSections('bazi').some((s) => s.fields.some((f) => f.key === 'earthRule')));
    assert.ok(getMethodSchoolRuleSections('vedic').some((s) => s.fields.some((f) => f.key === 'ayanamsa')));
    assert.ok(getMethodSchoolRuleSections('suyao').some((s) => s.fields.some((f) => f.key === 'oxMergeRule')));
    assert.ok(getMethodSchoolRuleSections('human-design').some((s) => s.fields.some((f) => f.key === 'nodeModel')));
    const vedicPatched = applyGlobalRulesToPayload('vedic', { question }, false, {
      ...DEFAULT_GLOBAL_RULES,
      vedic: { ...DEFAULT_GLOBAL_RULES.vedic, ayanamsa: 'raman', nodeModel: 'mean' },
    }) as { options?: unknown };
    assert.deepEqual(vedicPatched.options, { ayanamsa: 'raman', nodeModel: 'mean' });

    const wuyunGzPayload = buildDivinationPayload({
      ...customBase,
      method: 'wuyun-liuqi',
      wuyunYear: '2026',
      wuyunMode: 'ganzhi',
      wuyunGanZhi: '甲辰',
    } as DivinationFormStateSnapshot);
    assert.deepEqual(wuyunGzPayload.wuyun, { yearGanZhi: '甲辰' });
    const wuyunRes = await calculate('wuyun-liuqi', { ...wuyunGzPayload, currentTime });
    assert.ok(wuyunRes.prompt.text.includes('甲辰'));

    const hjEraPayload = buildDivinationPayload({
      ...customBase,
      method: 'huangji-jingshi',
      huangjiMode: 'reference',
      huangjiRefTable: 'historical-era',
      huangjiShiIndex: '2185',
      huangjiYear: '2026',
    } as DivinationFormStateSnapshot);
    assert.deepEqual(hjEraPayload.huangji, { mode: 'reference', table: 'historical-era', shiIndex: 2185 });

    const almanacPayload = buildDivinationPayload({
      ...customBase,
      method: 'almanac',
      almanacTopic: 'marriage',
      almanacCustomKeyword: '',
      almanacStartDate: '2026-05-01',
      almanacEndDate: '2026-05-07',
      almanacWeekendPref: 'any',
      almanacTimePrefs: [],
      almanacParticipants: [
        { id: '1', name: '甲', gender: '男', calendar: 'solar', year: '1992', month: '4', day: '10', shichenIndex: '' },
      ],
    } as DivinationFormStateSnapshot);
    assert.equal((almanacPayload.participants as Array<{ gender?: string }>)[0]?.gender, 'male');

    const vedicSynPatched = applyGlobalRulesToPayload('vedic', { question, birth: {}, birth2: {} }, false, {
      ...DEFAULT_GLOBAL_RULES,
      vedic: { ...DEFAULT_GLOBAL_RULES.vedic, perspective: 'p1_as_groom' },
    }) as { options?: unknown };
    assert.deepEqual(vedicSynPatched.options, { perspective: 'p1_as_groom' });

    const vedicSinglePatched = applyGlobalRulesToPayload('vedic', { question, birth: {} }, false, {
      ...DEFAULT_GLOBAL_RULES,
      vedic: { ...DEFAULT_GLOBAL_RULES.vedic, perspective: 'p1_as_groom' },
    }) as { options?: unknown };
    assert.equal(vedicSinglePatched.options, undefined);

    const qimenLifePatched = applyGlobalRulesToPayload('qimen-lifetime', { question, stagePolicy: { model: 'decadalGanzhi' } }, false, {
      ...DEFAULT_GLOBAL_RULES,
      qimenLifetime: { method: 'feipan', stageModel: 'pillarFourLimits' },
    }) as { method?: unknown; stagePolicy?: unknown };
    assert.equal(qimenLifePatched.method, 'feipan');
    assert.deepEqual(qimenLifePatched.stagePolicy, { model: 'decadalGanzhi' });
    const inherited = applyGlobalRulesToPayload('qimen-lifetime', { question }, false, {
      ...DEFAULT_GLOBAL_RULES, qimenLifetime: { method: 'feipan', stageModel: 'pillarFourLimits' },
    });
    assert.deepEqual(inherited.stagePolicy, { model: 'pillarFourLimits' });

    const almanacExtrasPayload = buildDivinationPayload({
      method: 'almanac',
      question,
      liveNowDate: new Date('2026-07-01T12:00:00+08:00'),
      almanacTopic: '签合同',
      almanacStartDate: '2026-07-01',
      almanacEndDate: '2026-07-07',
      almanacWeekendPref: 'any',
      almanacTimePrefs: [],
      almanacParticipants: [],
      almanacIncludeBaziMatch: true,
      almanacIncludeMoonPhase: true,
    });
    assert.equal(almanacExtrasPayload.includeBaziMatch, true);
    assert.equal(almanacExtrasPayload.includeMoonPhase, true);

    const { applyGlobalRulesToPayload: applyAstroFirdariaRules, DEFAULT_GLOBAL_RULES: defaultRulesSnapshot } = await import('../../src/web/web-settings');
    const astroPayload = applyAstroFirdariaRules(
      'astrolabe',
      {
        question,
        birth: {},
        flow: { reference: { kind: 'year', year: 2026 }, techniques: ['firdaria'] },
      },
      false,
      {
        ...defaultRulesSnapshot,
        astro: {
          ...defaultRulesSnapshot.astro,
          firdariaSchool: 'bonatti',
        },
      },
    );
    assert.equal((astroPayload.flow as Record<string, unknown> | undefined)?.firdariaSchool, 'bonatti');
    assert.equal((astroPayload.options as Record<string, unknown> | undefined)?.firdariaSchool, undefined);
  });

  test('P0-P2 深层修复回归：日期与 targetDate 对象、奇门枚举、AI/历史回放、梅花测字与看板渲染闭环', async (t) => {
    const { loadBrowserStyles, renderBoard } = await import('./render-board');
    loadBrowserStyles(t);
    const { calculate } = await import('../../src/calculate');
    const { inputSchemas } = await import('../../src/schemas/index');
    const { createDefaultPersonalCase } = await import('../../src/web/workspace/case-codec');
    const {
      buildCompatibilityChartPayload,
      buildPersonalChartPayload,
      chartReferenceTime,
    } = await import('../../src/web/workspace/case-payload-adapters');
    const { applyGlobalRulesToPayload, DEFAULT_GLOBAL_RULES } = await import('../../src/web/web-settings');
    const { buildDivinationPayload, validateDivinationFormInput } = await import(
      '../../src/app/components/divination/divination-form-helpers'
    );
    const { createResultState, hydrateResultState } = await import('../../src/app/components/result/result-state');
    const { supportsResultTimingMode } = await import('../../src/app/components/result/calculate-result');
    const { HexagramBoard } = await import('../../src/app/components/boards/traditional/HexagramBoard');
    const { TraditionBoard } = await import('../../src/app/components/boards/traditional/TraditionBoards');
    const { AstrolabeBoard } = await import('../../src/app/components/boards/astro/AstrolabeBoard');

    // 1. chartReferenceTime 与日期/targetDate 修复
    assert.equal(chartReferenceTime(2026, '2026-07-20T12:00:00+08:00'), '2026-07-20T12:00:00+08:00');
    assert.equal(chartReferenceTime(2026, ''), '2026-06-15T12:00:00+08:00');
    assert.ok(Number.isFinite(Date.parse(chartReferenceTime(null, ''))));

    const p1 = createDefaultPersonalCase({
      id: 'dst_case',
      name: '甲测试',
      gender: 'male',
      calendar: 'solar',
      year: '1990',
      month: '7',
      day: '15',
      birthHour: '10',
      birthMinute: '30',
      birthSecond: '0',
      longitude: 116.4,
      latitude: 39.9,
      timezone: 8,
      applyChinaDst: true,
    });
    const p2 = createDefaultPersonalCase({
      id: 'p2_case',
      name: '乙测试',
      gender: 'female',
      calendar: 'solar',
      year: '1992',
      month: '3',
      day: '20',
      birthHour: '8',
      birthMinute: '15',
      birthSecond: '0',
      longitude: 121.47,
      latitude: 31.23,
      timezone: 8,
    });
    const q = '测试流运与校验闭环？';
    const refTime = '2026-07-20T12:00:00+08:00';

    const mayaSingle = buildPersonalChartPayload(p1, 'maya', q, { flowYear: 2026, referenceTime: refTime });
    assert.deepEqual(mayaSingle.targetDate, { year: 2026, month: 7, day: 20 });
    inputSchemas.maya.parse(mayaSingle);

    const suyaoOptions = { flowYear: 2026, referenceTime: refTime };
    for (const payload of [
      buildPersonalChartPayload(p1, 'suyao', q, suyaoOptions),
      buildCompatibilityChartPayload(p1, p2, 'suyao', q, suyaoOptions),
    ]) {
      assert.deepEqual(payload.targetDate, { year: 2026, month: 7, day: 20 });
      inputSchemas.suyao.parse(payload);
    }

    const hdSingle = buildPersonalChartPayload(p1, 'human-design', q, { flowYear: 2026, referenceTime: refTime });
    assert.equal(hdSingle.referenceTime, new Date(refTime).toISOString());
    const hdCompat = buildCompatibilityChartPayload(p1, p2, 'human-design', q, { referenceTime: refTime });
    assert.equal(hdCompat.referenceTime, new Date(refTime).toISOString());

    const astroDay = buildPersonalChartPayload(p1, 'astrolabe', q, { flowYear: 2026, referenceTime: refTime });
    assert.deepEqual((astroDay.flow as { reference: unknown }).reference, { kind: 'day', year: 2026, month: 7, day: 20 });
    const qizhengDay = buildPersonalChartPayload(p1, 'qizheng', q, { flowYear: 2026, referenceTime: refTime });
    assert.deepEqual(qizhengDay.flow, { kind: 'day', year: 2026, month: 7, day: 20 });
    const mingluFlow = buildPersonalChartPayload(p1, 'minglu', q, { flowYear: 2027 });
    assert.equal(mingluFlow.referenceTime, '2027-06-15T12:00:00+08:00');
    const baziDst = buildPersonalChartPayload(p1, 'bazi', q, { flowYear: 2026 });
    assert.equal((baziDst.birth as { applyChinaDst?: unknown }).applyChinaDst, true);

    // 2. qimen-lifetime 非法枚举修复
    const qimenStagePatched = applyGlobalRulesToPayload(
      'qimen-lifetime',
      buildPersonalChartPayload(p1, 'qimen-lifetime', q),
      false,
      {
        ...DEFAULT_GLOBAL_RULES,
        qimenLifetime: { method: 'feipan', stageModel: 'palaceWalk' },
      },
    );
    inputSchemas['qimen-lifetime'].parse(qimenStagePatched);

    // 3. 梅花测字 1 / 2 / 4 字表单构建与校验
    assert.ok(validateDivinationFormInput({
      method: 'meihua',
      meihuaCastMode: 'character',
      meihuaNumber: '',
      meihuaCharText: '春',
      meihuaCharLeft: '',
      meihuaCharRight: '',
      meihuaSoundCount: '',
      meihuaDirection: 'south',
      meihuaObjectType: 'fire',
    }));
    const meihuaOneChar = buildDivinationPayload({
      method: 'meihua',
      question: q,
      liveNowDate: new Date('2026-07-20T12:00:00+08:00'),
      meihuaCastMode: 'character',
      meihuaNumber: '',
      meihuaCharText: '春',
      meihuaCharLeft: '5',
      meihuaCharRight: '4',
      meihuaSoundCount: '',
      meihuaDirection: 'south',
      meihuaObjectType: 'fire',
    });
    inputSchemas.meihua.parse(meihuaOneChar);
    const meihuaTwoChars = buildDivinationPayload({
      method: 'meihua',
      question: q,
      liveNowDate: new Date('2026-07-20T12:00:00+08:00'),
      meihuaCastMode: 'character',
      meihuaNumber: '',
      meihuaCharText: '明月',
      meihuaCharStrokes: ['8', '4'],
      meihuaSoundCount: '',
      meihuaDirection: 'south',
      meihuaObjectType: 'fire',
    });
    inputSchemas.meihua.parse(meihuaTwoChars);
    const meihuaFourChars = buildDivinationPayload({
      method: 'meihua',
      question: q,
      liveNowDate: new Date('2026-07-20T12:00:00+08:00'),
      meihuaCastMode: 'character',
      meihuaNumber: '',
      meihuaCharText: '风调雨顺',
      meihuaCharTones: [1, 1, 2, 3],
      meihuaSoundCount: '',
      meihuaDirection: 'south',
      meihuaObjectType: 'fire',
    });
    inputSchemas.meihua.parse(meihuaFourChars);

    // 4. 结果状态恢复、minglu 时窗开关与历史保护
    assert.equal(supportsResultTimingMode('minglu'), true);
    const resState = createResultState();
    hydrateResultState(resState, {
      mode: 'divination',
      activeMethod: 'meihua',
      question: q,
      restoredFromHistory: true,
      supplementaryInfo: JSON.stringify({ gender: '女', birthDate: '1988-09-09', birthYear: '1988' }),
      viewState: {
        compatibilityView: 'single',
        flowYear: null,
        syncYearsPreset: 'none',
        timingMode: 'months',
        promptDensityTier: 'brief',
      },
    });
    assert.equal(resState.referenceTime, '');
    assert.equal(resState.selectedTimingMode, 'months');
    assert.equal(resState.supplementary.gender, '女');
    assert.equal(resState.supplementary.birthYear, '1988');

    // 5. range 看板与星盘/黄历新增数据渲染
    const meihuaRange = await calculate('meihua', {
      question: q,
      range: { start: '2026-07-20T09:00:00+08:00', end: '2026-07-20T11:00:00+08:00' },
    });
    const meihuaRangeHtml = await renderBoard(HexagramBoard, { method: 'meihua', data: meihuaRange.data });
    assert.match(meihuaRangeHtml, /起盘时段分支/);

    const almanacRes = await calculate('almanac', {
      question: '签合同',
      topic: 'contract',
      startDate: '2026-07-20',
      endDate: '2026-07-21',
      includeBaziMatch: true,
      includeMoonPhase: true,
      participants: [{
        name: '甲测试',
        gender: 'male',
        birth: { year: 1990, month: 7, day: 15, calendar: 'solar', clock: { kind: 'exact', hour: 10, minute: 30, second: 0 }, timezone: 8 },
      }],
    });
    const almanacHtml = await renderBoard(TraditionBoard, { method: 'almanac', data: almanacRes.data });
    assert.match(almanacHtml, /正午月相/);
    assert.match(almanacHtml, /八字喜忌/);

    const astroWithFlow = await calculate('astrolabe', {
      ...astroDay,
      flow: {
        ...(astroDay.flow as Record<string, unknown>),
        firdariaSchool: 'bonatti',
      },
    });
    const astroHtml = await renderBoard(AstrolabeBoard, { method: 'astrolabe', data: astroWithFlow.data });
    assert.match(astroHtml, /推运与星限摘要/);
    assert.match(astroHtml, /古典法达星限/);
    assert.match(astroHtml, /行运过境/);
    assert.match(astroHtml, /太阳返照/);
  });

  test('深入功能闭环回归：看板深度字段、8占法范围起盘、outputLanguage 与单盘导出及高级推运', async (t) => {
    const { loadBrowserStyles, renderBoard } = await import('./render-board');
    loadBrowserStyles(t);
    const { calculate } = await import('../../src/calculate');
    const { inputSchemas } = await import('../../src/schemas/index');
    const { createDefaultPersonalCase } = await import('../../src/web/workspace/case-codec');
    const { buildPersonalChartPayload } = await import('../../src/web/workspace/case-payload-adapters');
    const { applyGlobalRulesToPayload, DEFAULT_GLOBAL_RULES, detectPromptPreset } = await import('../../src/web/web-settings');
    const {
      buildDivinationPayload, supportsDivinationRange, validateDivinationFormInput,
    } = await import('../../src/app/components/divination/divination-form-helpers');
    const { buildRepromptRequest } = await import('../../src/app/components/result/result-prompt');
    const { buildChartReportJson, buildChartReportMarkdown } = await import('../../src/app/components/result/export-chart-report');
    const { buildPersonalAdvancedPayloadOptions, createDefaultResultAdvancedOptions } = await import('../../src/app/components/result/ResultAdvancedControls');
    const { TraditionBoard } = await import('../../src/app/components/boards/traditional/TraditionBoards');
    const { QimenBoard } = await import('../../src/app/components/boards/traditional/QimenBoard');
    const { TaiyiBoard } = await import('../../src/app/components/boards/traditional/TaiyiBoard');
    const { VedicBoard } = await import('../../src/app/components/boards/astro/VedicBoard');
    const { SuyaoBoard } = await import('../../src/app/components/boards/astro/SuyaoBoard');
    const { QizhengBoard } = await import('../../src/app/components/boards/astro/QizhengBoard');
    const { AstrolabeBoard } = await import('../../src/app/components/boards/astro/AstrolabeBoard');

    const { writeBoardDensity } = await import('../../src/app/components/boards/shared/board-density');
    writeBoardDensity('detailed');
    t.after(() => writeBoardDensity('simple'));

    // Step 1: WuyunBoard / VedicBoard / QimenLifetime / Suyao / Huangji 看板深度字段渲染
    const wuyunCalc = await calculate('wuyun-liuqi', { question, wuyun: { year: 2026 } });
    const wuyunHtml = await renderBoard(TraditionBoard, { method: 'wuyun-liuqi', data: wuyunCalc.data });
    assert.match(wuyunHtml, /五运五步主客运/);

    const vedicCalc = await calculate('vedic', {
      question,
      birth: { year: 1995, month: 5, day: 15, hour: 10, minute: 30, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
    });
    const vedicHtml = await renderBoard(VedicBoard, { method: 'vedic', data: vedicCalc.data });
    assert.match(vedicHtml, /生辰五历要素（Panchanga）/);
    assert.match(vedicHtml, /七曜六力强弱（Shadbala）/);

    const qimenLifeCalc = await calculate('qimen-lifetime', {
      question,
      gender: 'male',
      birth: { year: 1990, month: 7, day: 15, hour: 10, minute: 30, second: 0, timezone: 8 },
      periodRange: { startDate: '2026-01-01', endDate: '2026-12-31' },
    });
    const qimenLifeHtml = await renderBoard(QimenBoard, { method: 'qimen-lifetime', data: qimenLifeCalc.data });
    assert.match(qimenLifeHtml, /分运口径/);
    assert.match(qimenLifeHtml, /动态周期感应/);

    const suyaoCalc = await calculate('suyao', buildPersonalChartPayload(
      createDefaultPersonalCase({
        id: 'suyao_test',
        name: '宿曜测试',
        gender: 'female',
        calendar: 'solar',
        year: '1995',
        month: '5',
        day: '15',
        birthHour: '10',
        birthMinute: '30',
        birthSecond: '0',
        longitude: 116.4,
        latitude: 39.9,
        timezone: 8,
      }),
      'suyao',
      question,
      { referenceTime: '2026-07-20T12:00:00+08:00' },
    ));
    const suyaoHtml = await renderBoard(SuyaoBoard, { method: 'suyao', data: suyaoCalc.data });
    assert.match(suyaoHtml, /对农历本命宿/);

    const hjSixDayCalc = await calculate('huangji-jingshi', {
      question,
      huangji: { mode: 'six-day', dateTime: '2026-06-15T12:00:00+08:00', calendarModel: 'six-day-seven-part', timezone: 8 },
    });
    const hjSixDayHtml = await renderBoard(TaiyiBoard, { method: 'huangji-jingshi', data: hjSixDayCalc.data });
    assert.match(hjSixDayHtml, /六日历元信息/);

    // Step 2: 8种支持范围起盘的术数表单序列化、边界拦截与 Zod Schema 通过
    const rangeBase = {
      question,
      nowYear: 2026,
      timeMode: 'range' as const,
      customDate: '2026-06-15',
      customTime: '10:00',
      rangeEndDate: '2026-06-15',
      rangeEndTime: '11:30',
      liveNowDate: new Date('2026-06-15T10:00:00+08:00'),
      useTrueSolar: false,
      placeLatitude: 39.9,
      placeLongitude: 116.4,
    };
    assert.equal(supportsDivinationRange({ method: 'liuyao' }), true);
    assert.equal(supportsDivinationRange({ method: 'taiyi', taiyiScope: 'year' }), false);
    assert.equal(supportsDivinationRange({ method: 'taiyi', taiyiScope: 'hour' }), true);
    assert.equal(supportsDivinationRange({ method: 'huangji-jingshi', huangjiMode: 'year' }), false);
    assert.equal(supportsDivinationRange({ method: 'huangji-jingshi', huangjiMode: 'datetime' }), true);

    const rangeSnapshots: Array<[keyof typeof inputSchemas, DivinationFormStateSnapshot]> = [
      ['liuyao', { ...rangeBase, method: 'liuyao', liuyaoCastMode: 'time', liuyaoCoinThrows: [], liuyaoManualYaos: [7, 8, 7, 8, 7, 8], liuyaoYarrowLines: [] } as DivinationFormStateSnapshot],
      ['meihua', { ...rangeBase, method: 'meihua', meihuaCastMode: 'time', meihuaNumber: '', meihuaCharText: '', meihuaSoundCount: '', meihuaDirection: 'south', meihuaObjectType: 'fire' } as DivinationFormStateSnapshot],
      ['xiaoliuren', { ...rangeBase, method: 'xiaoliuren', xiaoliurenMode: 'time', xiaoliurenNumbers: ['', '', ''], xiaoliurenRule: 'common' } as DivinationFormStateSnapshot],
      ['qimen', { ...rangeBase, method: 'qimen', qimenMethod: 'zhuanpan', qimenScope: 'hour' } as DivinationFormStateSnapshot],
      ['liuren', { ...rangeBase, method: 'liuren', liurenGuiRenTable: 'jia-wu-geng-chou-wei' } as DivinationFormStateSnapshot],
      ['jinkoujue', { ...rangeBase, method: 'jinkoujue', jinkoujueMode: 'time', jinkoujueBranch: '午', jinkoujueNumber: '' } as DivinationFormStateSnapshot],
      ['taiyi', { ...rangeBase, method: 'taiyi', taiyiScope: 'hour', taiyiYear: '2026' } as DivinationFormStateSnapshot],
      ['huangji-jingshi', { ...rangeBase, method: 'huangji-jingshi', huangjiMode: 'datetime', huangjiYear: '2026' } as DivinationFormStateSnapshot],
    ];
    for (const [method, snap] of rangeSnapshots) {
      assert.equal(validateDivinationFormInput(snap), null);
      const built = buildDivinationPayload(snap);
      assert.ok(built.range && typeof built.range === 'object');
      assert.equal('divinationTime' in built, false);
      inputSchemas[method].parse(built);
    }
    const tooLongRangeErr = validateDivinationFormInput({
      ...rangeBase,
      method: 'qimen',
      qimenMethod: 'zhuanpan',
      qimenScope: 'hour',
      rangeEndTime: '13:00',
    } as DivinationFormStateSnapshot);
    assert.ok(tooLongRangeErr?.includes('2 小时'));

    // Step 3: outputLanguage 设置联动 + reprompt 覆盖 + Markdown/JSON 报告导出
    const customLangRules = {
      ...DEFAULT_GLOBAL_RULES,
      prompt: { ...DEFAULT_GLOBAL_RULES.prompt, outputLanguage: 'en' as const },
    };
    assert.equal(detectPromptPreset(customLangRules.prompt), 'standard');
    const injectedLang = applyGlobalRulesToPayload('bazi', { question }, false, customLangRules) as { outputLanguage?: string };
    assert.equal(injectedLang.outputLanguage, 'en');
    const repromptOverride = buildRepromptRequest(
      'liuyao',
      question,
      { currentTime, data: {}, outputLanguage: 'en' },
      'zh-CN',
      {},
    );
    assert.equal(repromptOverride.outputLanguage, 'zh-CN');
    const mdReport = buildChartReportMarkdown({ method: 'bazi', title: '八字', personName: '张三', promptText: '四柱事实', outputLanguage: 'zh-TW' });
    assert.match(mdReport, /八字 排盘报告/);
    assert.match(mdReport, /zh-TW/);
    const jsonReport = JSON.parse(buildChartReportJson({ method: 'bazi', title: '八字', personName: '张三', data: { ok: true } })) as { method: string; data: { ok: boolean } };
    assert.equal(jsonReport.method, 'bazi');
    assert.equal(jsonReport.data.ok, true);

    // Step 4: 高级推运选项 + Almanac 超过 7 天分页 + Character Query 筛选入参校验
    const person = createDefaultPersonalCase({
      id: 'adv_case',
      name: '测试命主',
      gender: 'male',
      calendar: 'solar',
      year: '1992',
      month: '6',
      day: '15',
      birthHour: '10',
      birthMinute: '30',
      birthSecond: '0',
      longitude: 116.4,
      latitude: 39.9,
      timezone: 8,
    });

    const baziOpts = buildPersonalAdvancedPayloadOptions('bazi', {
      ...createDefaultResultAdvancedOptions(),
      dailyRangeMode: 'week',
      dailyStartDate: '2026-07-01',
    });
    const baziDailyPayload = buildPersonalChartPayload(person, 'bazi', question, baziOpts);
    inputSchemas.bazi.parse(baziDailyPayload);

    const astroAdvOpts = buildPersonalAdvancedPayloadOptions('astrolabe', {
      ...createDefaultResultAdvancedOptions(),
      astroIncludeAcg: true,
      astroUseSolarReturnLocation: true,
      astroSrLat: 31.23,
      astroSrLon: 121.47,
      astroUsePeriodScan: true,
      astroPeriodStartDate: '2026-07-01',
      astroPeriodEndDate: '2026-07-07',
    });
    const astroAdvPayload = buildPersonalChartPayload(person, 'astrolabe', question, { flowYear: 2026, ...astroAdvOpts });
    inputSchemas.astrolabe.parse(astroAdvPayload);
    const astroPeriodCalc = await calculate('astrolabe', astroAdvPayload);
    const astroPeriodHtml = await renderBoard(AstrolabeBoard, { method: 'astrolabe', data: astroPeriodCalc.data });
    assert.match(astroPeriodHtml, /天象周期扫描/);

    const qzAdvOpts = buildPersonalAdvancedPayloadOptions('qizheng', {
      ...createDefaultResultAdvancedOptions(),
      qizhengPeriodEvents: true,
    });
    const qzAdvPayload = buildPersonalChartPayload(person, 'qizheng', question, { flowYear: 2026, ...qzAdvOpts });
    inputSchemas.qizheng.parse(qzAdvPayload);
    const qzAdvCalc = await calculate('qizheng', qzAdvPayload);
    const qzAdvHtml = await renderBoard(QizhengBoard, { method: 'qizheng', data: qzAdvCalc.data });
    assert.match(qzAdvHtml, /七政四余星盘/);

    const qlAdvOpts = buildPersonalAdvancedPayloadOptions('qimen-lifetime', {
      ...createDefaultResultAdvancedOptions(),
      qimenStageModel: 'palaceWalk',
      qimenAnchorRule: 'solarTermBoundary',
      qimenAgeSystem: 'nominalAge',
      qimenTopics: ['career', 'wealth'],
      qimenUsePeriodRange: true,
      qimenPeriodStartDate: '2026-01-01',
      qimenPeriodEndDate: '2027-12-31',
    });
    const qlAdvPayload = buildPersonalChartPayload(person, 'qimen-lifetime', question, qlAdvOpts);
    inputSchemas['qimen-lifetime'].parse(qlAdvPayload);

    const almanacPagedPayload = buildDivinationPayload({
      method: 'almanac',
      question,
      liveNowDate: new Date('2026-07-01T12:00:00+08:00'),
      almanacTopic: 'move',
      almanacCustomKeyword: '',
      almanacStartDate: '2026-07-01',
      almanacEndDate: '2026-07-21',
      almanacWeekendPref: 'any',
      almanacTimePrefs: [],
      almanacParticipants: [],
      almanacPaged: true,
      almanacPageOffset: 7,
    } as DivinationFormStateSnapshot);
    assert.deepEqual(almanacPagedPayload.page, { offset: 7, limit: 7 });
    const almanacPagedRes = await calculate('almanac', almanacPagedPayload);
    const almanacPagedHtml = await renderBoard(TraditionBoard, { method: 'almanac', data: almanacPagedRes.data });
    assert.match(almanacPagedHtml, /本页 8–14 \/ 共 21 日/);

    inputSchemas['character-query'].parse({
      question,
      query: { kind: 'search', strokesMin: 4, strokesMax: 10, radical: '木', commonOnly: false, offset: 40, limit: 40 },
    });
  });

  test('统一升级时间选择：共享日期解析、上下界夹紧、时段快捷时长与全站 DateField 替换', async (t) => {
    const { loadBrowserStyles } = await import('./render-board');
    loadBrowserStyles(t);
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const {
      clampDateYmd, isDateOutOfBounds, parseQuickDateYmd, shiftDateTimeByMinutes,
    } = await import('../../src/components/ui/date-picker-utils');
    const { DateField } = await import('../../src/components/ui/date-picker');
    const { UnifiedTimeBlock } = await import('../../src/app/components/divination/divination-shared');
    const { AlmanacForm } = await import('../../src/app/components/divination/AlmanacForm');

    assert.deepEqual(parseQuickDateYmd('19950812', { isLunar: false, padded: false }), ['1995', '8', '12']);
    assert.deepEqual(parseQuickDateYmd('1995年2月30日', { isLunar: true, padded: false }), ['1995', '2', '30']);
    assert.equal(parseQuickDateYmd('1995-02-30', { isLunar: false }), null);
    assert.equal(clampDateYmd('2026-07-01', '2026-07-05', '2026-07-20'), '2026-07-05');
    assert.equal(clampDateYmd('2026-07-25', '2026-07-05', '2026-07-20'), '2026-07-20');
    assert.equal(isDateOutOfBounds('2026-07-25', '2026-07-05', '2026-07-20'), true);
    assert.deepEqual(shiftDateTimeByMinutes('2026-06-15', '23:30', 60), { date: '2026-06-16', time: '00:30' });

    const dateHtml = renderToStaticMarkup(createElement(DateField, {
      value: '2026-06-15',
      minDate: '2026-06-01',
      maxDate: '2026-06-30',
      compact: true,
      clearable: true,
      showTodayAction: true,
      onChange: () => {},
    }));
    assert.match(dateHtml, /2026年06月15日/);
    assert.match(dateHtml, /ui-date-clear-btn/);

    const rangeToolbarHtml = renderToStaticMarkup(createElement(UnifiedTimeBlock, {
      supportRange: true,
      timeMode: 'range',
      customDate: '2026-06-15',
      customTime: '10:00',
      rangeEndDate: '2026-06-15',
      rangeEndTime: '11:00',
      nowDateStr: '2026-12-11',
      nowTimeStr: '20:00',
      useTrueSolar: false,
      placeDisplayName: '北京市',
      placeLongitude: 116.4,
      onChangeTimeMode: () => {},
      onChangeCustomDate: () => {},
      onChangeCustomTime: () => {},
      onChangeUseTrueSolar: () => {},
      onChangePlace: () => {},
    }));
    assert.match(rangeToolbarHtml, /unified-range-start-trigger/);
    assert.match(rangeToolbarHtml, /unified-range-end-trigger/);
    assert.match(rangeToolbarHtml, /60分/);

    const almanacHtml = renderToStaticMarkup(createElement(AlmanacForm, {
      topic: 'move',
      customKeyword: '',
      startDate: '2026-07-01',
      endDate: '2026-07-07',
      nowDateStr: '2026-07-01',
      weekendPref: 'any',
      timePrefs: [],
      participants: [{
        id: 'p1', name: '张三', gender: '男', year: '1990', month: '5', day: '15', calendar: 'lunar', shichenIndex: '',
      }],
      onChangeTopic: () => {},
      onChangeCustomKeyword: () => {},
      onChangeStartDate: () => {},
      onChangeEndDate: () => {},
      onChangeWeekendPref: () => {},
      onChangeTimePrefs: () => {},
      onChangeParticipants: () => {},
    }));
    assert.match(almanacHtml, /农历 1990-05-15/);
    assert.equal(almanacHtml.includes('type="date"'), false);
  });
});

describe("divination settings and spread", () => {
  function installMockStorage(t: TestContext, initial: Record<string, string> = {}) {
    const items = new Map<string, string>(Object.entries(initial));
    const storage: Storage = {
      get length() { return items.size; },
      getItem: (key) => items.get(key) ?? null,
      key: (index) => [...items.keys()][index] ?? null,
      setItem: (key, value) => { items.set(key, value); },
      removeItem: (key) => { items.delete(key); },
      clear: () => { items.clear(); },
    };
    const browser = Object.assign(new EventTarget(), { localStorage: storage });
    setGlobal(t, 'window', browser);
    setGlobal(t, 'localStorage', storage);
    return storage;
  }

  test('DivinationSettingsButton 统一展示「占卜设置」且消除参数/流派文案分叉', (t) => {
    installMockStorage(t);

    for (const method of ['qimen', 'liuyao', 'jinkoujue', 'xiaoliuren', 'wuyun-liuqi', 'yapai'] as const) {
      const html = renderToStaticMarkup(createElement(DivinationSettingsButton, { method }));
      assert.ok(html.includes('占卜设置'), `${method} 应渲染「占卜设置」按钮`);
      assert.doesNotMatch(html, /参数设置|流派设置|page-school-settings-btn/);
    }

    const meihuaWithControls = renderToStaticMarkup(
      createElement(
        DivinationSettingsButton,
        { method: 'meihua' },
        createElement('div', null, '起卦时间'),
      ),
    );
    assert.ok(meihuaWithControls.includes('占卜设置'));

    const tarotFields = buildTarotSettings(
      {
        tarotDeckScope: 'major',
        tarotDrawMode: 'random',
        tarotReversalMode: 'realistic',
        onChangeTarotDeckScope: () => {},
        onChangeTarotReversalMode: () => {},
      },
      () => {},
    );
    const tarotHtml = renderToStaticMarkup(
      createElement(DivinationSettingsButton, { method: 'tarot', extraFields: tarotFields }),
    );
    assert.ok(tarotHtml.includes('占卜设置'));
    assert.ok(tarotHtml.includes('>1<'), '非默认占卜选项应显示自定义数量角标');

    for (const emptyMethod of ['random-divination', 'character-query'] as const) {
      const emptyHtml = renderToStaticMarkup(createElement(DivinationSettingsButton, { method: emptyMethod }));
      assert.equal(emptyHtml, '', `${emptyMethod} 无配置项时不渲染按钮`);
    }
  });

  test('DivinationSettingsButton 在自定义全局规则时统计角标数量', (t) => {
    installMockStorage(t, {
      [GLOBAL_RULES_STORAGE_KEY]: JSON.stringify({
        ...DEFAULT_GLOBAL_RULES,
        qimen: { ...DEFAULT_GLOBAL_RULES.qimen, juMethod: 'zhirun' },
      }),
    });

    const html = renderToStaticMarkup(createElement(DivinationSettingsButton, { method: 'qimen' }));
    assert.ok(html.includes('占卜设置'));
    assert.ok(html.includes('>1<'));
  });

  test('CardStudioToolbar 移动端直接渲染一步牌阵选择并收敛次级选项到占卜设置', (t) => {
    installMockStorage(t);

    const tarotFields = buildTarotSettings(
      {
        tarotDeckScope: 'all',
        tarotDrawMode: 'random',
        tarotReversalMode: 'realistic',
        onChangeTarotDeckScope: () => {},
        onChangeTarotReversalMode: () => {},
      },
      () => {},
    );

    const tarotToolbarHtml = renderToStaticMarkup(
      createElement(
        CardStudioToolbar,
        {
          method: 'tarot',
          mode: 'random',
          spreadId: 'three',
          spreadLabel: '选择塔罗牌阵',
          onChangeMode: () => {},
          onChangeSpread: () => {},
          extraFields: tarotFields,
        },
        createElement('option', { value: 'three' }, '三张牌阵（3 张）'),
      ),
    );
    assert.match(tarotToolbarHtml, /role="combobox"/);
    assert.ok(tarotToolbarHtml.includes('占卜设置'));
    assert.ok(tarotToolbarHtml.includes('max-[679px]:basis-full'));
    assert.doesNotMatch(tarotToolbarHtml, /card-studio-mobile-toggle|is-mobile-collapsed|78张|30%逆/);

    const yapaiToolbarHtml = renderToStaticMarkup(
      createElement(
        CardStudioToolbar,
        {
          method: 'yapai',
          mode: 'random',
          spreadId: 'classic-three',
          spreadLabel: '选择牙牌牌阵',
          onChangeMode: () => {},
          onChangeSpread: () => {},
        },
        createElement('option', { value: 'classic-three' }, '经典三张（3 张）'),
      ),
    );
    assert.match(yapaiToolbarHtml, /role="combobox"/);
    assert.ok(yapaiToolbarHtml.includes('占卜设置'), '牙牌可选副数与象意解读');
    assert.ok(yapaiToolbarHtml.includes('max-[679px]:basis-full'));
    assert.doesNotMatch(yapaiToolbarHtml, /card-studio-mobile-toggle|is-mobile-collapsed/);

    const oracleToolbarHtml = renderToStaticMarkup(
      createElement(
        CardStudioToolbar,
        {
          mode: 'random',
          spreadId: 'three',
          spreadLabel: '选择时月神谕牌阵',
          onChangeMode: () => {},
          onChangeSpread: () => {},
        },
        createElement('option', { value: 'three' }, '三张神谕（3 张）'),
      ),
    );
    assert.match(oracleToolbarHtml, /role="combobox"/);
    assert.equal(oracleToolbarHtml.includes('占卜设置'), false);
    assert.ok(oracleToolbarHtml.includes('max-[679px]:flex-1'));
  });

  test('牌卡占卜配置构建器按当前模式和牌阵条件返回对应设置项', () => {
    const manualTarot = buildTarotSettings(
      {
        tarotDeckScope: 'all',
        tarotDrawMode: 'manual',
        tarotReversalMode: 'realistic',
        onChangeTarotDeckScope: () => {},
        onChangeTarotReversalMode: () => {},
      },
      () => {},
    );
    assert.deepEqual(manualTarot.map((field) => field.id), ['tarot-deck-scope']);

    assert.equal(
      buildLenormandSettings({
        lenormandSpreadId: 'three',
        lenormandGrandTableauLayout: '9x4',
        onChangeLenormandGrandTableauLayout: () => {},
      }).length,
      0,
    );
    assert.deepEqual(
      buildLenormandSettings({
        lenormandSpreadId: 'grandTableau',
        lenormandGrandTableauLayout: '8x4+4',
        onChangeLenormandGrandTableauLayout: () => {},
      }).map((field) => field.id),
      ['lenormand-grand-tableau-layout'],
    );

    assert.deepEqual(
      buildRuneSettings(
        {
          runesSpread: 'three',
          runesThreeMode: 'situation',
          runesAllowReversed: true,
          runesDrawMode: 'interactive',
          onChangeRunesThreeMode: () => {},
          onChangeRunesAllowReversed: () => {},
        },
        () => {},
      ).map((field) => field.id),
      ['runes-three-mode', 'runes-orientation'],
    );

    assert.deepEqual(
      buildZiweiSettings(
        {
          ziweiCardsSpread: 'three',
          ziweiCardsThreeMode: 'time',
          ziweiCardsDeckScope: 'full',
          ziweiCardsEnableSihua: true,
          onChangeZiweiCardsDeckScope: () => {},
          onChangeZiweiCardsEnableSihua: () => {},
          onChangeZiweiCardsThreeMode: () => {},
        },
        () => {},
      ).map((field) => field.id),
      ['ziwei-cards-deck-scope', 'ziwei-cards-sihua', 'ziwei-cards-three-mode'],
    );
  });

  describe('quick cast restored settings', () => {
    test('a mounted quick cast uses and saves the time standard and place from an imported backup', async (t) => {
      const values = new Map<string, string>();
      const storage = {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      };
      const window = Object.assign(new EventTarget(), { localStorage: storage });
      setGlobal(t, 'window', window);
      setGlobal(t, 'localStorage', storage);
      setGlobal(t, 'indexedDB', undefined);
      const initialRules = loadGlobalRules();
      saveGlobalRules(initialRules);

      // Retain hook state between renders while exercising the real execution and history code.
      let cursor = 0;
      const slots: unknown[] = [];
      let dispose: (() => void) | undefined;
      const useMemo = <T>(initialize: () => T): T => {
        const index = cursor++;
        if (!Object.hasOwn(slots, index)) slots[index] = initialize();
        return slots[index] as T;
      };
      const calculated: unknown[] = [];
      const mocks = {
        useMemo,
        useRef: <T>(current: T) => useMemo(() => ({ current })),
        useState<T>(initial: T | (() => T)) {
          const index = cursor;
          const value = useMemo(() => typeof initial === 'function' ? (initial as () => T)() : initial);
          return [value, (next: T) => { slots[index] = next; }];
        },
        useEffect: (setup: () => (() => void) | undefined) => useMemo(() => { dispose = setup(); }),
        useLayoutEffect: (setup: () => void) => useMemo(setup),
        async runCalculateInBackground(method: string, payload: unknown) {
          assert.equal(method, 'instant');
          calculated.push(payload);
          return { data: { calculated: true } };
        },
      };
      setGlobal(t, '__r10Mocks', mocks);
      const mockImports = registerHooks({
        resolve(specifier, context, next) {
          const parent = context.parentURL?.split('/').at(-1);
          const keys = parent === 'useWorkspaceExecution.ts' && specifier === 'react'
            ? ['useMemo', 'useRef', 'useState', 'useEffect', 'useLayoutEffect']
            : parent === 'workspace-home-actions.ts' && specifier === '../workers/calc-runner'
              ? ['runCalculateInBackground'] : [];
          if (!keys.length) return next(specifier, context);
          const source = keys.map((key) => `export const ${key} = globalThis.__r10Mocks.${key};`).join('\n');
          return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
        },
      });
      t.after(() => {
        dispose?.();
        mockImports.deregister();
      });

      const { useWorkspaceExecution } = await import('../../src/app/hooks/useWorkspaceExecution');
      const resultOpenGeneration = createAsyncGeneration();
      const render = () => {
        cursor = 0;
        return useWorkspaceExecution(
          { resultOpenGeneration },
          { personalCases: [], setStoreRevision() {} },
          { navigateToRoute() {}, routeStateRef: { current: {} } } as never,
          {} as never,
          { async openResult() {} } as never,
          {} as never,
          {} as never,
        );
      };
      const mounted = render();
      assert.equal(mounted.homeInstantTimeStandard, 'beijing');
      await mounted.quickExecuteHomeTile('instant-bazi', 'Before restore');
      assert.equal(loadDivinationRecords()[0]?.timeStandard, 'beijing');

      const place = { displayName: '乌鲁木齐市', longitude: 87.6168, latitude: 43.8256 };
      const restored = await importLocalDataBackupAsync(JSON.stringify({
        format: BACKUP_FORMAT_TAG, schemaVersion: 1,
        items: {
          [GLOBAL_RULES_STORAGE_KEY]: JSON.stringify({
            ...initialRules,
            time: {
              ...initialRules.time, defaultTimeStandard: 'true-solar',
              defaultPlaceDisplayName: place.displayName,
              defaultPlaceLongitude: place.longitude,
              defaultPlaceLatitude: place.latitude,
            },
          }),
        },
      }));
      assert.equal(restored.settingsRestored, 1);
      // Invoke the existing callback before any render can close over the restored state.
      await mounted.quickExecuteHomeTile('instant-bazi', 'After restore');
      const record = loadDivinationRecords().find(({ question }) => question === 'After restore');
      assert.equal(record?.timeStandard, 'true-solar');
      assert.ok(record?.inputJson);
      const input = JSON.parse(record.inputJson);
      assert.deepEqual(input, calculated[1]);
      assert.equal(input.type, 'bazi');
      assert.equal(input.birth, undefined);
      assert.equal(input.observer.timezone, initialRules.time.defaultPlaceTimezone);
      const { timeStandard, observer: { locationName, longitude, latitude } } = input;
      assert.deepEqual({ timeStandard, locationName, longitude, latitude }, {
        timeStandard: 'true-solar', locationName: place.displayName, longitude: place.longitude, latitude: place.latitude,
      });
      const updated = render();
      assert.equal(updated.homeInstantTimeStandard, 'true-solar');
      assert.deepEqual(updated.homeInstantPlace, place);

      storage.setItem(GLOBAL_RULES_STORAGE_KEY, JSON.stringify(initialRules));
      const storageEvent = Object.assign(new Event('storage'), { key: GLOBAL_RULES_STORAGE_KEY });
      window.dispatchEvent(storageEvent);
      assert.equal(render().homeInstantTimeStandard, 'beijing');
      assert.deepEqual(render().homeInstantPlace, mounted.homeInstantPlace);
    });
  });

  test('卢恩手工选牌对调位置时同时保留双方正逆位，不可逆卢恩保持正向', async (t) => {
    const hook = registerHooks({
      load(url, context, nextLoad) {
        return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
      },
    });
    t.after(() => hook.deregister());

    const { applyManualRuneSelection } = await import('../../src/app/components/divination/CardDrawStudio');
    const fehu = ELDER_FUTHARK_RUNES.find((r) => r.id === 'fehu')!;
    const ansuz = ELDER_FUTHARK_RUNES.find((r) => r.id === 'ansuz')!;
    const uruz = ELDER_FUTHARK_RUNES.find((r) => r.id === 'uruz')!;
    const gebo = ELDER_FUTHARK_RUNES.find((r) => r.id === 'gebo')!;

    const initial = [
      { id: ansuz.number, name: ansuz.nameOldNorse, runeId: ansuz.id, symbol: ansuz.symbol, reversible: ansuz.reversible, reversed: false },
      { id: fehu.number, name: fehu.nameOldNorse, runeId: fehu.id, symbol: fehu.symbol, reversible: fehu.reversible, reversed: true },
      { id: uruz.number, name: uruz.nameOldNorse, runeId: uruz.id, symbol: uruz.symbol, reversible: uruz.reversible, reversed: false },
    ];

    // 把 1 号槽位从 Ansuz（正位）换成已在 2 号槽位的 Fehu（逆位）：两者对调且均保留原有正逆位
    const swapped = applyManualRuneSelection(initial, 0, {
      id: fehu.number,
      name: fehu.nameOldNorse,
      runeId: fehu.id,
      symbol: fehu.symbol,
      reversible: fehu.reversible,
    });
    assert.equal(swapped[0]!.runeId, 'fehu');
    assert.equal(swapped[0]!.reversed, true);
    assert.equal(swapped[1]!.runeId, 'ansuz');
    assert.equal(swapped[1]!.reversed, false);

    // 把 3 号槽位换成无逆位卢恩 Gebo，再与其他逆位槽对调，各自遵守可逆约束
    const withGebo = applyManualRuneSelection(swapped, 2, {
      id: gebo.number,
      name: gebo.nameOldNorse,
      runeId: gebo.id,
      symbol: gebo.symbol,
      reversible: gebo.reversible,
    });
    assert.equal(withGebo[2]!.runeId, 'gebo');
    assert.equal(withGebo[2]!.reversed, false);

    const swappedWithGebo = applyManualRuneSelection(withGebo, 2, {
      id: fehu.number,
      name: fehu.nameOldNorse,
      runeId: fehu.id,
      symbol: fehu.symbol,
      reversible: fehu.reversible,
    });
    assert.equal(swappedWithGebo[2]!.runeId, 'fehu');
    assert.equal(swappedWithGebo[2]!.reversed, true);
    assert.equal(swappedWithGebo[0]!.runeId, 'gebo');
    assert.equal(swappedWithGebo[0]!.reversed, false);
  });

  test('奇门置闰与拆补在历法改革前非东八区时区按混合历史历日期计算节气定局', () => {
    const zhirun = generateQimen(
      new Date('1500-05-05T03:00:00Z'),
      'zhuanpan',
      'hour',
      'zhirun',
      undefined,
      540,
      undefined,
      { evidence: false, seasonality: false },
    );
    assert.equal(zhirun.juShu, 4);

    const chaibu = generateQimen(
      new Date('1500-05-05T03:00:00Z'),
      'zhuanpan',
      'hour',
      'chaibu',
      undefined,
      540,
      undefined,
      { evidence: false, seasonality: false },
    );
    assert.equal(chaibu.juShu, 5);

    const modernUtcPlus9 = generateQimen(
      new Date('2024-06-21T16:00:00Z'),
      'zhuanpan',
      'hour',
      'zhirun',
      undefined,
      540,
      undefined,
      { evidence: false, seasonality: false },
    );
    assert.equal(modernUtcPlus9.isYangDun, false);
    assert.equal(modernUtcPlus9.juShu, 3);
  });

  describe('timed card draws', () => {
    const beforeMidnight = '2026-08-24T15:59:59Z';
    const afterMidnight = '2026-08-24T16:00:01Z';

    test('紫微牌在抽满时锁定北京时间对应的日干，修改问题保留占时，重抽更新占时', async (t) => {
      t.mock.timers.enable({ apis: ['Date'], now: new Date(beforeMidnight) });
      const form = {
        method: 'ziwei-cards', question: '原问题', timeMode: 'current', liveNowDate: new Date(),
        ziweiCardsSpread: 'three', ziweiCardsThreeMode: 'time', ziweiCardsDeckScope: 'major',
        ziweiCardsEnableSihua: true, ziweiCardsDrawMode: 'interactive', ziweiCardsDrawnCards: [],
      } as DivinationFormStateSnapshot;
      const cards = [
        { id: 1, cardId: 'ziwei', name: '紫微', position: '起因' },
        { id: 2, cardId: 'tianji', name: '天机', position: '现状' },
        { id: 3, cardId: 'taiyang', name: '太阳', position: '趋势' },
      ];
      const partial = createZiweiCardsDraw('three', cards.slice(0, 2));
      assert.equal(partial.ziweiCardsDrawnAt, undefined);
      const payload = (state: DivinationFormStateSnapshot) => ziweiCardsInput.parse(buildDivinationPayload(state));
      const mounted = await ziweiCards(payload({ ...form, ...partial }));

      t.mock.timers.setTime(Date.parse(afterMidnight));
      const completed = { ...form, ...createZiweiCardsDraw('three', cards) };
      const locked = payload(completed);
      const result = await ziweiCards(locked);
      assert.equal(locked.divinationTime, afterMidnight);
      assert.equal(result.data.timestamp, Date.parse(afterMidnight));
      assert.notEqual(result.data.siHuaStem, mounted.data.siHuaStem);

      const nextDay = '2026-08-25T16:00:01Z';
      t.mock.timers.setTime(Date.parse(nextDay));
      const edited = payload({ ...completed, question: '新问题' });
      assert.deepEqual(edited, { ...locked, question: '新问题' });

      const reset = createZiweiCardsDraw('three', []);
      assert.equal(reset.ziweiCardsDrawnAt, undefined);
      assert.equal(payload({ ...completed, ...reset }).ziweiCards?.manualCardIds, undefined);
      for (const mode of ['random', 'manual'] as const) {
        const redrawn = payload({ ...completed, ...createZiweiCardsDraw('three', cards), ziweiCardsDrawMode: mode });
        assert.equal(redrawn.divinationTime, nextDay);
        assert.equal(redrawn.ziweiCards?.selectionMode, mode);
      }
    });

    test('卢恩按抽取模式序列化，计算沿用符文顺序与正逆位', async () => {
      const form = {
        method: 'runes', question: '后续如何？', timeMode: 'current', liveNowDate: new Date(),
        runesSpread: 'three', runesThreeMode: 'time', runesAllowReversed: true,
        runesDrawMode: 'random',
        runesDrawnCards: [
          { id: 1, runeId: 'fehu', name: 'Fehu', position: '过去', reversed: true },
          { id: 2, runeId: 'uruz', name: 'Uruz', position: '现在', reversed: false },
          { id: 3, runeId: 'thurisaz', name: 'Thurisaz', position: '未来', reversed: true },
        ],
      } as DivinationFormStateSnapshot;
      const manualRunes = [
        { id: 'fehu', reversed: true }, { id: 'uruz', reversed: false }, { id: 'thurisaz', reversed: true },
      ];
      const expectedMethods = {
        random: '随机抽取', interactive: '逐张亲手抽符', manual: '手工录入',
      } as const;
      for (const selectionMode of ['random', 'interactive', 'manual'] as const) {
        const payload = runesInput.parse(buildDivinationPayload({ ...form, runesDrawMode: selectionMode }));
        assert.deepEqual(payload.runes, {
          spread: 'three', threeMode: 'time', allowReversed: true, selectionMode,
          manualRunes,
        });
        const result = await runes(payload, afterMidnight, () => { throw new Error('已有符文不应重抽'); });
        assert.deepEqual(result.data.drawn.map(({ rune, reversed }) => ({ id: rune.id, reversed })), manualRunes);
        assert.ok(result.data.drawMethod.includes(expectedMethods[selectionMode]));
        assert.match(result.prompt.text, /启用正逆位/);
        assert.match(result.prompt.text, /\[1\][\s\S]*费胡[\s\S]*\[2\][\s\S]*乌鲁兹[\s\S]*\[3\][\s\S]*苏里萨兹/);
      }
      assert.deepEqual(buildDivinationPayload({ ...form, runesDrawnCards: [] }).runes, {
        spread: 'three', threeMode: 'time', allowReversed: true,
      });
    });

    test('IndexedDB 单源删除不受 localStorage 配额写入失败影响，旧本地镜像迁移后即清除', async (t) => {
      const row = (id: string) => ({
        id, method: 'tarot', question: id, createdAt: beforeMidnight, updatedAt: beforeMidnight,
      });
      const dbRow = row('database');
      const localRow = row('local');
      const original = { data: { cards: [1] } };
      const metadata = new Map<string, { id: string; tombstoned?: true }>([[dbRow.id, dbRow]]);
      const originals = new Map([[dbRow.id, { id: dbRow.id, result: original }]]);
      const db = {
        transaction() {
          const tx = {
            oncomplete() {},
            objectStore(name: string) {
              assert.ok(name === HISTORY_META_STORE || name === HISTORY_RESULT_STORE);
              const store: Map<string, { id: string }> = name === HISTORY_META_STORE ? metadata : originals;
              const request = (result: unknown) => {
                const req = { result, onsuccess() {} };
                queueMicrotask(() => req.onsuccess());
                return req;
              };
              return {
                getAll: () => request([...store.values()]),
                get: (id: string) => request(store.get(id)),
                put: (value: { id: string }) => store.set(value.id, value),
                delete: (id: string) => store.delete(id),
              };
            },
          };
          setImmediate(() => tx.oncomplete());
          return tx;
        },
      };
      setGlobal(t, 'indexedDB', {
        open() {
          const request = { result: db, onsuccess() {} };
          queueMicrotask(() => request.onsuccess());
          return request;
        },
      });
      const removedKeys: string[] = [];
      const mirror = JSON.stringify([{ ...dbRow, mirrored: true }, { ...localRow, fullResult: original }]);
      const storage = {
        getItem: (key: string) => key === DIVINATION_RECORDS_STORAGE_KEY && !removedKeys.includes(key) ? mirror : null,
        setItem: () => { throw new DOMException('quota', 'QuotaExceededError'); },
        removeItem: (key: string) => { removedKeys.push(key); },
      };
      setGlobal(t, 'localStorage', storage);
      const window = new EventTarget();
      const toasts: Array<{ tone: string; message: string }> = [];
      window.addEventListener('mingyu:toast', (event) => toasts.push((event as CustomEvent).detail));
      setGlobal(t, 'window', window);

      const ids = (rows: Array<{ id: string }>) => rows.map(({ id }) => id).sort();
      assert.deepEqual(ids(await ensureDivinationHistoryReady()), [dbRow.id, localRow.id]);
      assert.deepEqual(removedKeys, [DIVINATION_RECORDS_STORAGE_KEY, 'mingyu.v2.history.deleted']);
      assert.deepEqual(await loadDivinationRecordResult(dbRow.id), original);
      assert.deepEqual(await loadDivinationRecordResult(localRow.id), original);
      const published: string[][] = [];
      window.addEventListener('mingyu:history-records', () => published.push(ids(loadDivinationRecords())));
      assert.deepEqual(ids(await deleteDivinationRecord(dbRow.id)), [localRow.id]);
      assert.deepEqual(ids(loadDivinationRecords()), [localRow.id]);
      assert.deepEqual(published, [[localRow.id]]);
      assert.equal(Object.hasOwn(metadata.get(dbRow.id)!, 'tombstoned'), true);
      assert.equal(originals.has(dbRow.id), false);
      assert.equal(await loadDivinationRecordResult(dbRow.id), undefined);
      assert.equal(toasts.length, 0);

      assert.deepEqual(ids(await deleteDivinationRecord(localRow.id)), []);
      assert.equal(await loadDivinationRecordResult(localRow.id), undefined);
      assert.deepEqual(published, [[localRow.id], []]);
    });
  });
});

describe("divination and ai state primitives", () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
    return { promise, resolve, reject };
  }

  function samples(...values: number[]) {
    return () => {
      const sample = values.shift();
      assert.notEqual(sample, undefined, '随机源的采样次数超出预期');
      return sample!;
    };
  }

  test('仪式 RNG 保留三钱组合、蓍草概率分界与三杯判定', () => {
    assert.deepEqual(rollThreeCoins(samples(0, 0.5, 0.99)), { coins: [2, 3, 3], total: 8 });
    assert.deepEqual(rollThreeCoins(samples(0, 0.49, 0)), { coins: [2, 2, 2], total: 6 });
    assert.deepEqual([0, 1 / 16, 6 / 16, 13 / 16].map((value) => rollYarrowSingleLine(() => value)), [6, 7, 8, 9]);
    const sacred = rollShengbeiResult(samples(0.25, 0.75));
    assert.equal(sacred.kind, 'sacred');
    assert.equal(sacred.ok, true);
    assert.deepEqual(sacred.pair, ['yang', 'yin']);
    assert.equal(rollShengbeiResult(samples(0, 0.49)).kind, 'laugh');
    assert.equal(rollShengbeiResult(samples(0.5, 0.99)).kind, 'yin');
  });

  test('大衍三变守恒、归奇，手动初分会限制在可用范围', () => {
    for (const split of [1, 23.7, 90, Number.NaN, undefined]) {
      const { changes, value } = computeDayangThreeChanges(split, () => 0.75);
      assert.equal(changes.length, 3);
      assert.equal(changes[0]?.before, 49);
      if (split === 1) assert.equal(changes[0]?.left, 6);
      if (split === 90) assert.equal(changes[0]?.left, 43);
      for (const [index, change] of changes.entries()) {
        assert.equal(change.step, index + 1);
        assert.equal(change.left + change.right, change.before);
        assert.equal(change.after + change.removed, change.before);
        assert.equal(change.removed, 1 + (change.left % 4 || 4) + ((change.right - 1) % 4 || 4));
        if (index > 0) assert.equal(change.before, changes[index - 1]?.after);
      }
      assert.equal(value, changes[2]!.after / 4);
      assert.ok(value >= 6 && value <= 9);
    }
  });

  test('大衍全手动十八变单变与成爻零随机数，与 castYarrowLine 完全一致且来源标为 user-record', () => {
    const originalRandom = Math.random;
    Math.random = () => { throw new Error('全手动十八变不得调用随机数'); };
    try {
      const c1 = computeDayangSingleChange(49, 1, 1);
      const c2 = computeDayangSingleChange(c1.after, c1.after - 2, 2);
      const c3 = computeDayangSingleChange(c2.after, Math.floor(c2.after / 2), 3);
      const line = buildDayangManualLine([c1.left, c2.left, c3.left]);
      assert.equal(line.splitSource, 'user-record');
      assert.deepEqual(line.changes, [c1, c2, c3]);
      assert.equal(line.value, c3.after / 4);
      assert.throws(() => computeDayangSingleChange(49, 0, 1), RangeError);
      assert.throws(() => computeDayangSingleChange(49, 48, 1), RangeError);

      const baseSnapshot = {
        method: 'liuyao', question: '测试全手动', timeMode: 'now',
        liveNowDate: new Date('2026-06-15T04:00:00Z'), liuyaoCastMode: 'yarrow',
        liuyaoTimeStandard: 'beijing', liuyaoTimezoneOffsetMinutes: 480,
      } as DivinationFormStateSnapshot;
      const allManual = Array.from({ length: 6 }, () => line);
      const allSim = Array.from({ length: 6 }, () => ({ ...line, splitSource: 'simulated' as const }));
      const mixed = [line, ...allSim.slice(1)];
      assert.equal((buildDivinationPayload({ ...baseSnapshot, liuyaoYarrowLines: allManual }).liuyao as { yarrowSplitSource: string }).yarrowSplitSource, 'user-record');
      assert.equal((buildDivinationPayload({ ...baseSnapshot, liuyaoYarrowLines: allSim }).liuyao as { yarrowSplitSource: string }).yarrowSplitSource, 'simulated');
      assert.equal((buildDivinationPayload({ ...baseSnapshot, liuyaoYarrowLines: mixed }).liuyao as { yarrowSplitSource: string }).yarrowSplitSource, 'mixed');
    } finally {
      Math.random = originalRandom;
    }
  });

  test('实时计算 LRU 命中刷新顺序，规则、问题、档位和预览模式隔离缓存', () => {
    const cache = createDivinationCalcCache(2);
    const value = { result: { data: '盘面' }, payload: { question: '所问' } };
    cache.write('old', value);
    cache.write('second', value);
    assert.equal(cache.read('old'), value);
    cache.write('third', value);
    assert.equal(cache.read('second'), undefined);
    assert.equal(cache.read('old'), value);
    const guidance = DEFAULT_GLOBAL_RULES.prompt;
    const key = liveDivinationCacheKey('board', guidance, 'standard', '问甲');
    for (const changed of [
      liveDivinationCacheKey('changed-board', guidance, 'standard', '问甲'),
      liveDivinationCacheKey('board', { ...guidance, enableContract: !guidance.enableContract }, 'standard', '问甲'),
      liveDivinationCacheKey('board', guidance, 'standard', '问乙'),
      liveDivinationCacheKey('board', guidance, 'brief', '问甲'),
      liveDivinationCacheKey('board', guidance),
    ]) assert.notEqual(changed, key);
  });

  test('实时计算保留用户选项，按档位合并经典开关并保留参考盘与预览语义', () => {
    const rules = structuredClone(DEFAULT_GLOBAL_RULES);
    rules.prompt.includeClassics = true;
    const payload = { question: '所问', prompt: { custom: '保留', includeClassics: false } };
    assert.deepEqual(prepareLiveDivinationPayload('liuyao', payload, rules, 'deep').prompt, {
      custom: '保留', includeClassics: true,
    });
    assert.deepEqual(prepareLiveDivinationPayload('liuyao', payload, rules, 'brief').prompt, payload.prompt);
    assert.deepEqual(prepareLiveDivinationPayload('liuyao', {}, rules), {});
    assert.equal(prepareLiveDivinationPayload('runes', {}, rules, 'deep').prompt, undefined);
    assert.equal(supportsPromptClassicsTier('tarot'), false);
    assert.equal(prepareLiveDivinationPayload('tarot', {}, rules, 'deep').prompt, undefined);
    assert.equal(prepareLiveDivinationPayload('huangji-jingshi', { huangji: { mode: 'reference' } }, rules, 'deep').prompt, undefined);
    assert.equal(payload.prompt.includeClassics, false);
  });

  test('实时计算取消定时任务，规则切换和请求替换使旧计算失效', async () => {
    const generation = createAsyncGeneration();
    let scheduled = false;
    const cancel = scheduleLiveDivinationCalculation(generation, 0, async () => { scheduled = true; });
    cancel();
    const slow = deferred<void>();
    const settled = deferred<void>();
    const commits: string[] = [];
    let slowSignal: AbortSignal | undefined;
    const cancelSlow = scheduleLiveDivinationCalculation(generation, undefined, async (isCurrent, signal) => {
      slowSignal = signal;
      await slow.promise;
      if (isCurrent()) commits.push('旧结果');
      settled.resolve();
    });
    generation.invalidate();
    assert.equal(slowSignal?.aborted, true);
    scheduleLiveDivinationCalculation(generation, undefined, async (isCurrent) => {
      if (isCurrent()) commits.push('当前结果');
    });
    cancelSlow();
    slow.resolve();
    await settled.promise;
    await setTimeout(5);
    assert.equal(scheduled, false);
    assert.deepEqual(commits, ['当前结果']);
  });

  test('冷启动牌桌选择塔罗时只加载塔罗牌库', () => {
    // Other casting tests can warm the deck loader. Exercise the cold import in a fresh process.
    const script = String.raw`
      import assert from 'node:assert/strict';
      import { registerHooks } from 'node:module';
      const decks = /\/systems\/(tarot-data\.json|lenormand-data\.json|runes\.ts|ziwei-cards\.ts|yapai\.ts)(?:\?|$)/;
      const loaded = [];
      registerHooks({
        load(url, context, next) {
          const match = decks.exec(url);
          if (match) loaded.push(match[1]);
          return next(url, context);
        },
      });
      const { loadCardStudioDeck } = await import('./src/app/components/divination/CardDrawStudio');
      assert.deepEqual(loaded, []);
      await loadCardStudioDeck('tarot');
      assert.deepEqual(loaded, ['tarot-data.json']);
    `;
    const child = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', script], {
      cwd: new URL('../..', import.meta.url), encoding: 'utf8', timeout: 30_000,
    });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
  });

  test('牌组只调用选中加载器，各牌组并发独立，失败可以重试', async () => {
    const { createCardDeckLoader } = await import('../../src/app/components/divination/CardDrawStudio');
    const tarot = deferred<string>();
    const runes = deferred<string>();
    const invoked: string[] = [];
    const load = createCardDeckLoader((method) => {
      invoked.push(method);
      return method === 'tarot' ? tarot.promise : method === 'runes' ? runes.promise : Promise.reject(new Error('加载失败'));
    });
    const first = load('tarot');
    assert.equal(first, load('tarot'));
    assert.deepEqual(invoked, ['tarot']);
    const second = load('runes');
    runes.resolve('current');
    tarot.resolve('previous');
    assert.deepEqual(await Promise.all([second, first]), ['current', 'previous']);
    assert.deepEqual(invoked, ['tarot', 'runes']);
    await assert.rejects(load('yapai'), /加载失败/);
    await assert.rejects(load('yapai'), /加载失败/);
    assert.deepEqual(invoked, ['tarot', 'runes', 'yapai', 'yapai']);
  });

  test('切换五套牌组时读取各自牌阵与选项，卢恩换位保留不可逆限制', async () => {
    const { applyManualRuneSelection, loadCardStudioDeck } = await import('../../src/app/components/divination/CardDrawStudio');
    for (const [method, cardCount, spreadId, slots] of [
      ['tarot', 78, 'celtic', 10],
      ['lenormand', 36, 'grandTableau', 36],
      ['runes', 24, 'three', 3],
      ['ziwei-cards', 28, 'three', 3],
      ['yapai', 32, 'classical-full', 96],
    ] as const) {
      const deck = await loadCardStudioDeck(method);
      assert.equal(deck.cards.length, cardCount);
      assert.equal(new Set(deck.cards.map(({ id }) => id)).size, cardCount);
      assert.equal(deck.spreads().find(({ id }) => id === spreadId)?.positions.length, slots);
      if (method === 'runes' || method === 'ziwei-cards') {
        assert.notDeepEqual(
          deck.spreads('time').find(({ id }) => id === 'three')?.positions,
          deck.spreads('situation').find(({ id }) => id === 'three')?.positions,
        );
      }
    }
    const next = applyManualRuneSelection([
      { id: 1, name: 'Fehu', position: '甲', reversed: true },
      { id: 7, name: 'Gebo', position: '乙', reversible: false },
    ], 0, { id: 7, name: 'Gebo', reversible: false });
    assert.deepEqual(next.map(({ id, position, reversed }) => [id, position, reversed]), [[7, '甲', false], [1, '乙', true]]);
  });

  const config = { baseUrl: 'https://example.test', model: 'test-model' };
  const messages = chartPromptMessages('盘面');

  test('共享 AI 流累积思考和内容，停止时保留帧，丢弃迟到的旧流', async () => {
    const previous = deferred<{ content: string; finishReason: string }>();
    const next = deferred<{ content: string; finishReason: string }>();
    const observed: Array<{
      text: (chunk: string) => void;
      reasoning?: (chunk: string) => void;
      signal?: AbortSignal;
    }> = [];
    const changes: boolean[] = [];
    const reading = createStreamingChartReading(async (_cfg, _messages, text, signal, _fetch, reasoning) => {
      observed.push({ text, reasoning, signal });
      return observed.length === 1 ? previous.promise : next.promise;
    }, (streaming) => changes.push(streaming));
    const frames: ChartReadingFrame[] = [];
    const stale = reading.run(config, messages, (frame) => frames.push(frame));
    await reading.run(config, messages, () => assert.fail('请求进行中应拒绝重复发送'));
    observed[0]!.reasoning?.('思考');
    observed[0]!.text('前');
    observed[0]!.text('半');
    await Promise.resolve();
    assert.equal(frames.length, 2);
    assert.deepEqual(frames[1], { phase: 'streaming', channel: 'content', first: true, content: '前半', reasoning: '思考' });
    reading.stop();
    assert.equal(observed[0]!.signal?.aborted, true);
    assert.deepEqual(frames.at(-1), { phase: 'stopped', content: '前半', reasoning: '思考' });
    const current = reading.run(config, messages, (frame) => frames.push(frame));
    observed[0]!.text('迟到');
    previous.reject(new Error('旧请求中止'));
    await stale;
    assert.equal(reading.isActive(), true);
    observed[1]!.reasoning?.('新思考');
    next.resolve({ content: '完整回复', finishReason: 'stop' });
    await current;
    assert.deepEqual(frames.at(-1), { phase: 'completed', content: '完整回复', reasoning: '新思考', finishReason: 'stop' });
    assert.deepEqual(changes, [true, false, true, false]);
  });

  test('共享 AI 区分截断、失败和静默重置', async () => {
    const frames: ChartReadingFrame[] = [];
    const fail = new TypeError('connection');
    const incomplete = createStreamingChartReading(async (_cfg, _messages, send) => {
      send('截断内容');
      return { content: '截断内容', finishReason: 'length' };
    });
    const failed = createStreamingChartReading(async (_cfg, _messages, send) => {
      send('失败前内容');
      throw fail;
    });
    const pending = deferred<{ content: string; finishReason: string }>();
    const cleared = createStreamingChartReading(() => pending.promise);
    const emit = (frame: ChartReadingFrame) => frames.push(frame);
    await incomplete.run(config, messages, emit);
    assert.deepEqual(frames.at(-1), { phase: 'incomplete', content: '截断内容', reasoning: '', finishReason: 'length' });
    await failed.run(config, messages, emit);
    assert.deepEqual(frames.at(-1), { phase: 'failed', content: '失败前内容', reasoning: '', error: fail });
    const task = cleared.run(config, messages, emit);
    cleared.reset();
    pending.resolve({ content: '已清空', finishReason: 'stop' });
    await task;
    assert.deepEqual(frames.at(-1), { phase: 'started' });
    assert.equal(formatChartReadingError(fail), '无法连接模型服务，请检查地址和网络。');
    assert.equal(formatChartReadingError(new Error('服务错误'), 'live'), '服务错误');
  });

  test('补充背景置于盘面事实中，保留原问题尾部和追问发送时间', () => {
    const question = '【问题】\n原提问\n【解读与交付契约】\n提问内的小标题';
    const prompt = `【盘面】\n盘面资料\n\n【解读与交付契约】\n交付要求\n\n${question}`;
    const enriched = appendPromptContext(prompt, '【当前情况】背景说明');
    assert.ok(enriched.endsWith(question));
    const [system, user] = chartPromptMessages(enriched);
    assert.equal(system?.role, 'system');
    assert.match(system!.content, /交付要求/);
    assert.equal(user?.role, 'user');
    assert.match(user!.content, /背景说明/);
    const sent = mergeChartUserMessages(user!, { role: 'user', content: '追问', submittedAt: '2026-12-02T00:00:00.000Z' });
    assert.ok(sent.content.endsWith('【用户提问】\n追问'));
    assert.equal(sent.submittedAt, '2026-12-02T00:00:00.000Z');
  });

  test('站内 AI 模型展示名称隐藏内部 builtin 占位并在拉取状态后显示真实别名', async () => {
    assert.equal(
      formatWebAiModelLabel({ baseUrl: BUILTIN_AI_BASE_URL, model: 'builtin' }),
      getCachedBuiltinAiModel() ?? '站内模型',
    );
    assert.equal(
      formatWebAiModelLabel({ baseUrl: 'https://api.example.com/v1', model: 'deepseek-chat' }, 'sydf-v2'),
      'deepseek-chat',
    );
    const status = await fetchBuiltinAiStatus(async () => new Response(JSON.stringify({
      builtinEnabled: true,
      available: true,
      model: 'sydf-v2',
      fallbackModel: 'sydf-v2-flash',
    }), { status: 200 }));
    assert.equal(status.model, 'sydf-v2');
    assert.equal(getCachedBuiltinAiModel(), 'sydf-v2');
    assert.equal(
      formatWebAiModelLabel({ baseUrl: BUILTIN_AI_BASE_URL, model: 'builtin' }),
      'sydf-v2',
    );
  });

  test('ScrollableCardDeckPanel 原生 passive:false 横向滚轮监听及洗牌节点重建正确重绑', async (t) => {
    const { createHookRunner } = await import('./react-harness');
    const { ScrollableCardDeckPanel } = await import('../../src/app/components/divination/CardDeckFan');
    const makeStage = () => {
      const listeners: Array<{ fn: (event: WheelEvent) => void; opts?: AddEventListenerOptions }> = [];
      let removed = 0;
      return {
        addEventListener(type: string, fn: (event: WheelEvent) => void, opts?: AddEventListenerOptions) {
          if (type === 'wheel') listeners.push({ fn, opts });
        },
        removeEventListener(type: string, fn: (event: WheelEvent) => void) {
          if (type !== 'wheel') return;
          const idx = listeners.findIndex((entry) => entry.fn === fn);
          if (idx >= 0) {
            listeners.splice(idx, 1);
            removed += 1;
          }
        },
        listeners,
        get removed() { return removed; },
      };
    };

    const runner = createHookRunner();
    t.after(runner.dispose);
    const activeTrail: Array<number | null> = [];
    const renderPanel = (isShuffling: boolean) => runner.render(() =>
      ScrollableCardDeckPanel({
        fanCount: 5,
        pickedIndices: [],
        isShuffling,
        isBusy: false,
        shuffleSeed: 1,
        nextPositionName: '现状',
        onPickCard() {},
        onShuffle() {},
        onActiveIndexChange: (idx) => activeTrail.push(idx),
      }));

    // 初始非洗牌态：无合成 onWheel，挂载后绑定 passive:false 原生 listener
    let tree = renderPanel(false);
    const stage1Props = findProps(tree, (p) => p.role === 'slider');
    assert.ok(stage1Props);
    assert.equal(stage1Props.onWheel, undefined);
    const stage1 = makeStage();
    stage1Props.ref(stage1);
    tree = renderPanel(false);
    assert.equal(stage1.listeners.length, 1);
    assert.equal(stage1.listeners[0]?.opts?.passive, false);

    // 纵向滚轮不阻止默认行为；横向滚轮阻止默认行为并切换弹起牌
    let verticalPrevented = false;
    stage1.listeners[0]!.fn({ deltaX: 0, deltaY: 30, shiftKey: false, preventDefault() { verticalPrevented = true; } } as unknown as WheelEvent);
    assert.equal(verticalPrevented, false);
    const initialActive = activeTrail.at(-1);
    let horizontalPrevented = false;
    stage1.listeners[0]!.fn({ deltaX: 25, deltaY: 0, shiftKey: false, preventDefault() { horizontalPrevented = true; } } as unknown as WheelEvent);
    assert.equal(horizontalPrevented, true);
    renderPanel(false);
    assert.equal(activeTrail.at(-1), (initialActive ?? 2) + 1);

    // 进入洗牌态：旧节点卸载并解绑 listener
    stage1Props.ref(null);
    tree = renderPanel(true);
    assert.equal(findProps(tree, (p) => p.role === 'slider'), undefined);
    assert.equal(stage1.listeners.length, 0);
    assert.equal(stage1.removed, 1);

    // 洗牌结束重建 stage2：重新绑定 passive:false listener 且保持卸载清理
    tree = renderPanel(false);
    const stage2Props = findProps(tree, (p) => p.role === 'slider');
    assert.ok(stage2Props);
    assert.equal(stage2Props.onWheel, undefined);
    const stage2 = makeStage();
    stage2Props.ref(stage2);
    renderPanel(false);
    assert.equal(stage2.listeners.length, 1);
    assert.equal(stage2.listeners[0]?.opts?.passive, false);
    runner.dispose();
    assert.equal(stage2.listeners.length, 0);
    assert.equal(stage2.removed, 1);
  });
});
