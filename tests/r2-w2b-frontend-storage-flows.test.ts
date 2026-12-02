import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildInitialRangeSeed, prepareRangeScanPayload } from '../src/app/components/BirthRangeScanPanel';
import { buildMarkdownExport } from '../src/app/components/SingleChartAiPanel';
import { ensureFortunePrompt, loadFortuneDataOnly } from '../src/app/hooks/fortune-cache';
import { restoreResultFromLocationAction } from '../src/app/workspace-result-restore';
import { loadResultSnapshot, parseWorkspaceLocation, saveResultSnapshot } from '../src/app/workspace-router';
import { BROWSER_CHARACTER_SHARD_LIMIT, browserCharacterShard } from '../src/character-data';
import { calculate } from '../src/calculate';
import { validatePersonalCase } from '../src/v2-ui/case-birth';
import { loadDivinationRecords, loadPersonalCases, upsertPersonalCase } from '../src/v2-ui/cases-store';
import { importLocalDataBackup } from '../src/v2-ui/data-backup';
import {
  COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY, PERSONAL_CASES_STORAGE_KEY,
  createDefaultPersonalCase, decodeBaziReverseSource, decodePersonalCase, encodeBackupPayload, ensureCaseLocationResolverLoaded,
} from '../src/v2-ui/history-codec';
import { HISTORY_META_STORE } from '../src/v2-ui/history-db';
import { LEGACY_HISTORY_MIGRATED_KEY, migrateLegacyHistoryToDb } from '../src/v2-ui/legacy-migration';
import { buildPersonalResultPayload } from '../src/v2-ui/result-page/calculation';
import { restoreHecanSnapshot } from '../src/v2-ui/result-page/controller';
import { buildTimeReverseCandidatePatch, computeTimeReverseCandidates } from '../src/v2-ui/time-reverse';
import { DEFAULT_GLOBAL_RULES } from '../src/web-settings';
import { runRangeScanInBackground } from '../src/workers/range-runner';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
    clear: () => values.clear(),
  };
}

function setGlobal(t: TestContext, key: string, value: unknown) {
  const prev = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(() => {
    if (prev) Object.defineProperty(globalThis, key, prev);
    else Reflect.deleteProperty(globalThis, key);
  });
}

const pillars = { year: '庚午', month: '辛巳', day: '庚辰', hour: '己卯' };
const source = { pillars, intervalStart: '1990-05-15 05:00:00', intervalEnd: '1990-05-15 07:00:00' };
const historyKey = DIVINATION_RECORDS_STORAGE_KEY;

test('四柱逆推校验适用于旧版字符串和当前对象，坏备份拒绝导入，本机仍可编辑', async () => {
  for (const broken of [{}, { ...source, pillars: { ...pillars, hour: '甲丑' } },
    { ...source, intervalStart: '1990-02-30 05:00:00' },
    { ...source, intervalEnd: source.intervalStart }]) {
    assert.equal(decodeBaziReverseSource(broken), null);
  }
  const storage = memoryStorage();
  const legacy = { id: 'legacy', input: { birthReverseSource: JSON.stringify(source) } };
  const legacyWithZone = { id: 'legacy-zone', input: { birthReverseSource: JSON.stringify({
    ...source, timezone: 'Asia/Shanghai', offsetHours: 8, endExclusive: true,
    startTimestamp: Date.parse('1990-05-15T05:00:00+08:00'), endTimestamp: Date.parse('1990-05-15T07:00:00+08:00'),
  }) } };
  const corrupt = { id: 'corrupt', reverseSource: { intervalStart: source.intervalStart } };
  const corruptLegacy = { id: 'bad-legacy', input: { birthReverseSource: '{broken' } };
  const compatibility = { id: 'bad-pair', person1: legacy, person2: corrupt };
  const summary = importLocalDataBackup(JSON.stringify(encodeBackupPayload({
    [PERSONAL_CASES_STORAGE_KEY]: JSON.stringify([legacy, legacyWithZone, corrupt, corruptLegacy]),
    [COMPATIBILITY_RECORDS_STORAGE_KEY]: JSON.stringify([compatibility]),
  })), storage);
  assert.equal(summary.personalCasesAdded, 2);
  assert.equal(summary.compatibilityAdded, 0);
  assert.deepEqual(summary.invalidCaseRecords?.map(({ id }) => id), ['corrupt', 'bad-legacy', 'bad-pair']);
  assert.deepEqual(decodePersonalCase(legacy)?.reverseSource, source);
  assert.equal(decodePersonalCase(legacyWithZone)?.reverseSource?.timezone, 8);
  assert.equal(decodePersonalCase(corrupt)?.reverseSource, null);
  const loader = registerHooks({
    load(url, context, next) {
      return url.endsWith('.css')
        ? { format: 'module', source: '', shortCircuit: true }
        : next(url, context);
    },
  });
  try {
    const { BaziReversePanel } = await import('../src/app/components/person/BaziReversePanel');
    assert.match(renderToStaticMarkup(createElement(BaziReversePanel, {
      source: corrupt.reverseSource as typeof source, onSelect() {},
    })), /年柱/);
  } finally {
    loader.deregister();
  }
});

test('新建同名同日、闰月和双胞胎保存独立档案，编辑只替换指定 ID', (t) => {
  setGlobal(t, 'localStorage', memoryStorage());
  const input = { name: '同名', calendar: 'lunar' as const, year: '2020', month: '4', day: '3', birthHour: '12' };
  const first = upsertPersonalCase(input);
  const second = upsertPersonalCase({ ...input, id: first.id, isLeapMonth: true });
  const third = upsertPersonalCase({ ...input, birthHour: '13' });
  assert.equal(new Set([first.id, second.id, third.id]).size, 3);
  assert.equal(upsertPersonalCase({ ...input, birthHour: '13' }, first.id).id, first.id);
  assert.equal(loadPersonalCases().length, 3);
  assert.equal(loadPersonalCases().find(({ id }) => id === second.id)?.isLeapMonth, true);
});

test('完整档案、固定偏移及表单互换入口清除上一人地点字段', async () => {
  await ensureCaseLocationResolverLoaded();
  const fixed = createDefaultPersonalCase({ id: 'fixed', birthPlace: '北京市 东城区', timezone: 8 });
  assert.equal(fixed.timeZoneId, undefined);
  assert.equal(fixed.timezone, 8);
  const empty = createDefaultPersonalCase({ id: 'empty', birthPlace: '' });
  assert.equal(empty.latitude, undefined);
  assert.equal(empty.longitude, undefined);
  assert.equal(empty.timeZoneId, undefined);
  const card = readFileSync('src/app/components/person/PersonFormCard.tsx', 'utf8');
  const swap = readFileSync('src/app/components/person/PersonFormWorkspace.tsx', 'utf8');
  assert.match(card, /setPerson: \(next\) => \{[^}]*replacePerson\(next\)/);
  assert.match(card, /normalizeInitialPerson\(next, forcePrecise\)/);
  assert.match(swap, /selfCardRef\.current\.setPerson\(p2\);\s*partnerCardRef\.current\.setPerson\(p1\)/);
});

test('运势报告按键与更新时间合并，空对象和较旧备份不写入', () => {
  const storage = memoryStorage();
  const key = 'mingyu.v2.fortune.reports';
  const report = (updatedAt: number) => ({ updatedAt, status: '完成', messages: [{ role: 'assistant', content: String(updatedAt) }] });
  storage.setItem(key, JSON.stringify({ local: report(1), shared: report(3), unchanged: report(5) }));
  const restore = (reports: Record<string, unknown>) => importLocalDataBackup(JSON.stringify(encodeBackupPayload({
    [key]: JSON.stringify(reports),
  })), storage);
  const original = storage.getItem(key);
  assert.equal(restore({}).settingsRestored, 0);
  assert.equal(storage.getItem(key), original);
  assert.equal(restore({ shared: report(2) }).settingsRestored, 0);
  assert.equal(storage.getItem(key), original);
  assert.equal(restore({ incoming: report(2), shared: report(4), unchanged: report(1) }).settingsRestored, 1);
  assert.deepEqual(JSON.parse(storage.getItem(key)!), {
    local: report(1), shared: report(4), unchanged: report(5), incoming: report(2),
  });
});

test('乌鲁木齐真太阳时候选用原半开范围重排，时柱与卡片一致', async () => {
  const result = await computeTimeReverseCandidates({
    name: '', gender: 'male', calendar: 'solar', isLeapMonth: false,
    year: '1990', month: '5', day: '15', birthPlace: '乌鲁木齐', longitude: 87.6177, latitude: 43.7928,
    timezone: 8, fuzzyTimeSlot: '', fuzzyHourFrom: '', fuzzyHourTo: '', birthMemory: '',
  });
  const candidate = result?.candidates.find((item) => item.timeWindow.startsWith('07:') && item.hourPillar === '己卯');
  assert.ok(candidate, JSON.stringify(result?.candidates.map(({ timeWindow, hourPillar }) => ({ timeWindow, hourPillar }))));
  assert.equal(candidate.shichenLabel, '卯时');
  assert.equal(candidate.birthRange.timeStandard, 'true-solar');
  assert.equal(candidate.birthRange.endExclusive, true);
  const person = createDefaultPersonalCase({ id: 'candidate', birthPlace: '乌鲁木齐', longitude: 87.6177,
    ...buildTimeReverseCandidatePatch(candidate) });
  const restored = decodePersonalCase(JSON.parse(JSON.stringify(person)))!;
  const payload = buildPersonalResultPayload(restored, 'bazi', '核对候选时柱');
  assert.equal(payload.birth, undefined);
  const chart = await calculate('bazi', payload);
  assert.ok(chart.data.unknown?.segments.length);
  assert.deepEqual(new Set(chart.data.unknown.segments.map((seg) => seg.pillars.hour.ganZhi)), new Set([candidate.hourPillar]));
  const representative = await calculate('bazi', buildPersonalResultPayload({
    ...restored, timeReverseBirthRange: undefined,
  }, 'bazi', '核对估算时刻'));
  assert.equal(representative.data.chart?.pillars.hour.ganZhi, candidate.hourPillar);
});

test('旧历史在已写全局标记时补迁剩余来源，重复 ID 只保留一份', async (t) => {
  const storage = memoryStorage();
  setGlobal(t, 'localStorage', storage);
  const entry = (id: string) => ({ id, kind: 'ssgw', createdAt: '2024-01-01T00:00:00Z', question: id, result: { number: 28 } });
  storage.setItem('shiyue-history', JSON.stringify([entry('already')]));
  assert.equal((await migrateLegacyHistoryToDb(storage)).historyAdded, 1);
  // Simulate a v1 installation that only wrote the blanket marker.
  storage.removeItem(`${LEGACY_HISTORY_MIGRATED_KEY}:shiyue-history`);
  storage.setItem('sydf-history', JSON.stringify([entry('second'), entry('already')]));
  storage.setItem('guangxing-history', JSON.stringify([entry('second'), entry('third')]));
  assert.equal((await migrateLegacyHistoryToDb(storage)).historyAdded, 2);
  assert.equal((await migrateLegacyHistoryToDb(storage)).skipped, true);
  assert.deepEqual(new Set(loadDivinationRecords().map(({ id }) => id)), new Set(['already', 'second', 'third']));
  for (const key of ['shiyue-history', 'sydf-history', 'guangxing-history']) {
    assert.equal(storage.getItem(`${LEGACY_HISTORY_MIGRATED_KEY}:${key}`), '1');
  }
});

test('历史刷新核验 IndexedDB 更新版本，删除后清除关联会话快照并回退', async (t) => {
  const storage = memoryStorage();
  const sessionStorage = memoryStorage();
  setGlobal(t, 'localStorage', storage);
  const historyState = { state: { mingyuResultEntryId: 'entry' } };
  const window = Object.assign(new EventTarget(), { sessionStorage, history: historyState });
  setGlobal(t, 'window', window);
  const id = 'record';
  const base = { id, type: 'divination', method: 'tarot', methodLabel: '塔罗', question: '归档',
    inputJson: '{}', createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-02-01T00:00:00Z' };
  let records = [base];
  let currentResult = { data: { card: 'current' } };
  function request<T>(result: T) {
    const req = { result, onsuccess() {} };
    queueMicrotask(() => req.onsuccess());
    return req;
  }
  setGlobal(t, 'indexedDB', {
    open: () => request({
      transaction: (store: string) => ({
        objectStore: () => store === HISTORY_META_STORE
          ? { getAll: () => request(records.slice()) }
          : { get: () => request({ result: currentResult }) },
      }),
    }),
  });
  const parsed = parseWorkspaceLocation('/result/tarot', '?mode=divination&record=record', {
    defaultChartFeature: 'bazi', defaultDivinationFeature: 'liuyao',
  });
  storage.setItem(historyKey, JSON.stringify([{ ...base, mirrored: true }]));
  const save = (entryId: string, recordUpdatedAt: string) => saveResultSnapshot({
    url: parsed.canonicalPath, mode: 'divination', activeMethod: 'tarot', featureId: 'tarot', domainHint: 'divination',
    recordId: id, recordUpdatedAt, entryId, initialResult: { data: { card: 'stale' } },
  });
  save('entry', '2025-01-01T00:00:00Z');
  save('other-entry', base.updatedAt);
  const opened: unknown[] = [];
  const deps: Parameters<typeof restoreResultFromLocationAction>[0] = {
    activeResultMetaRef: { current: { mode: 'divination', domainHint: 'divination', featureId: 'tarot' } },
    setCompatibilityMethod() {}, setPreferredPersonalChartTab() {},
    isCurrent: () => true,
    async openResult(ctx, commit) { commit(); opened.push(ctx.initialResult); },
    navigateToRoute() { opened.push('fallback'); },
  };
  await restoreResultFromLocationAction(deps, parsed);
  assert.deepEqual(opened, [currentResult]);
  assert.equal(loadResultSnapshot('entry'), null);

  save('entry', base.updatedAt);
  await restoreResultFromLocationAction(deps, parsed);
  assert.deepEqual(opened.at(-1), { data: { card: 'stale' } });

  currentResult = { data: { card: 'edited' } };
  records = [{ ...base, updatedAt: '2025-03-01T00:00:00Z' }];
  await restoreResultFromLocationAction(deps, parsed);
  assert.deepEqual(opened.at(-1), currentResult);

  save('entry', records[0].updatedAt);
  save('other-entry', records[0].updatedAt);
  // Install the store's real storage-event listener after setting the browser globals.
  setGlobal(t, 'BroadcastChannel', undefined);
  const listenerStore = await import('../src/v2-ui/cases-store.ts?w2b-history-sync');
  records = [];
  window.dispatchEvent(Object.assign(new Event('storage'), { key: 'mingyu:history-sync', newValue: '1:deleted' }));
  await listenerStore.ensureDivinationHistoryReady();
  assert.equal(loadResultSnapshot('entry'), null);
  assert.equal(loadResultSnapshot('other-entry'), null);
  await restoreResultFromLocationAction(deps, parsed);
  assert.deepEqual(opened.at(-1), 'fallback');
});

test('合参快照保留仅西占的配置，缺少子盘的旧数据回专用计算', () => {
  const data = { kind: 'multi-hecan', selectedSystems: ['astrolabe'], computedSystems: ['astrolabe'],
    anchors: {}, omitted: [], charts: { astrolabe: { chart: 'snapshot' } }, flowYear: 2026 };
  assert.deepEqual(restoreHecanSnapshot(data)?.selectedSystems, ['astrolabe']);
  assert.equal(restoreHecanSnapshot({ ...data, charts: {} }), undefined);
  const controller = readFileSync('src/v2-ui/result-page/controller.ts', 'utf8');
  const calculation = readFileSync('src/v2-ui/result-page/calculation.ts', 'utf8');
  assert.match(controller, /if \(isHecan\) \{\s+if \(hecan[\s\S]*?calculation\.restoreHecanResult[\s\S]*?loadAndRenderActiveTab\(\)/);
  assert.match(calculation, /state\.latestHecanComputedMap = Object\.fromEntries[\s\S]*renderHecanResult\(/);
});

test('范围扫描拒绝非法农历种子并冻结扫描规则', async (t) => {
  const invalid = { calendar: 'lunar' as const, year: '2020', month: '1', day: '1', isLeapMonth: true };
  assert.equal(validatePersonalCase(invalid).ok, false);
  assert.equal(buildInitialRangeSeed(invalid).birthDate, '');
  assert.match(buildInitialRangeSeed(invalid).dateError ?? '', /农历/);
  const rules = structuredClone(DEFAULT_GLOBAL_RULES);
  rules.astro.houseSystem = 'equal';
  rules.qizheng.mingGongMethod = 'ascendant';
  const request = {
    question: '核对范围规则',
    birth: { year: 2024, month: 3, day: 20, hour: 11, minute: 6, second: 20, timezone: 8, longitude: 116.4, latitude: 39.9 },
    range: { start: '2024-03-20T11:06:20+08:00', end: '2024-03-20T11:06:22+08:00' },
  };
  const astrolabe = prepareRangeScanPayload('astrolabe-range', request, rules);
  const qizheng = prepareRangeScanPayload('qizheng-range', {}, rules);
  rules.astro.houseSystem = 'whole_sign';
  rules.qizheng.mingGongMethod = 'mao-palace';
  assert.deepEqual(astrolabe.options, { houseSystem: 'equal' });
  assert.deepEqual(qizheng.options, { mingGongMethod: 'ascendant' });
  const result = await runRangeScanInBackground('astrolabe-range', astrolabe) as {
    data: { branches: Array<{ first: { basis: { houseSystem: string } } }> };
  };
  assert.equal(result.data.branches[0]?.first.basis.houseSystem, 'equal');

  setGlobal(t, 'window', {
    sessionStorage: memoryStorage(), history: { state: { mingyuResultEntryId: 'range' } },
  });
  const parsed = parseWorkspaceLocation('/result/astrolabe-range', '?mode=divination', {
    defaultChartFeature: 'bazi', defaultDivinationFeature: 'liuyao',
  });
  saveResultSnapshot({
    url: parsed.canonicalPath, mode: 'divination', activeMethod: 'astrolabe-range',
    domainHint: 'personal-chart', featureId: 'range', entryId: 'range', initialPayload: astrolabe,
  });
  let restoredPayload: unknown;
  await restoreResultFromLocationAction({
    activeResultMetaRef: { current: { mode: 'divination', featureId: 'range', domainHint: 'personal-chart' } },
    setCompatibilityMethod() {}, setPreferredPersonalChartTab() {}, isCurrent: () => true,
    async openResult(ctx, commit) { commit(); restoredPayload = ctx.initialPayload; },
    navigateToRoute() { assert.fail('有冻结参数的范围结果可重算'); },
  }, parsed);
  assert.deepEqual(restoredPayload, astrolabe);
});

test('冷加载切档接入共用加载 Promise，开盘成功事件才提交档案和返回上下文', () => {
  const selection = readFileSync('src/app/hooks/useWorkspaceCaseSelection.ts', 'utf8');
  const results = readFileSync('src/app/hooks/useWorkspaceResults.ts', 'utf8');
  assert.match(selection, /(?:void|await) reopen\(person, applySelection\)/);
  assert.match(results, /if \(!resultControllerPromiseRef\.current\) \{[\s\S]*return resultControllerPromiseRef\.current/);
  assert.match(results, /await ensureResultController\(\);\s*if \(!isCurrent\(\)\) return/);
  assert.match(results, /onActiveResultChange: \(\.\.\.change\) => \{[\s\S]*?pending\.finish(?:\?\.)?\(\);[\s\S]*?commitWorkspaceResult/);
});

test('范围 Worker 区分 API 缺失、加载失败、计算异常和 messageerror，失败后可重试', async (t) => {
  setGlobal(t, 'window', {});
  setGlobal(t, '__MINGYU_BROWSER_ASSETS__', true);
  setGlobal(t, 'Worker', undefined);
  await assert.rejects(runRangeScanInBackground('astrolabe-range', {}), { code: 'WORKER_UNAVAILABLE' });
  let worker: FakeWorker;
  class FakeWorker {
    request?: { id: number };
    onerror?: (event: { message: string; error?: Error }) => void;
    onmessageerror?: (event: Event) => void;
    onmessage?: (event: { data: unknown }) => void;
    terminated = false;
    constructor() { worker = this; }
    postMessage(req: { id: number }) { this.request = req; }
    terminate() { this.terminated = true; }
    send(type: string, fields: object) { this.onmessage?.({ data: { id: this.request?.id, type, ...fields } }); }
  }
  setGlobal(t, 'Worker', FakeWorker);
  const start = () => runRangeScanInBackground('astrolabe-range', {});
  const load = start();
  const loadError = new Error('Failed to load module script');
  worker!.onerror?.({ message: loadError.message, error: loadError });
  await assert.rejects(load, { code: 'WORKER_LOAD_FAILED', cause: loadError });
  assert.equal(worker!.terminated, true);
  const message = start();
  const event = new Event('messageerror');
  worker!.onmessageerror?.(event);
  await assert.rejects(message, { code: 'MESSAGE_ERROR', cause: event });
  assert.equal(worker!.terminated, true);
  const failure = start();
  worker!.send('error', { error: '出生时区偏移无效' });
  await assert.rejects(failure, { code: 'CALCULATION_FAILED', cause: '出生时区偏移无效' });
  const retry = start();
  worker!.send('result', { result: 'ok' });
  assert.equal(await retry, 'ok');
});

test('Markdown 每条回复注明请求模型，来源不明的旧回复省略标注', () => {
  const result = buildMarkdownExport([
    { role: 'assistant', content: '旧解读' },
    { role: 'user', content: '继续' },
    { role: 'assistant', content: '第一条追问回复', model: 'model-A' },
    { role: 'user', content: '再继续' },
    { role: 'assistant', content: '第二条追问回复', model: 'model-B' },
  ]);
  assert.match(result, /核心盘面解读\n\n旧解读/);
  assert.match(result, /追问回复 1\n\n- 解读模型：model-A\n\n第一条追问回复/);
  assert.match(result, /追问回复 2\n\n- 解读模型：model-B\n\n第二条追问回复/);
});

test('运势预览和提示词同键共用运行中的计算，后续调用复用结果', async () => {
  const query = { scope: 'daily' as const, year: 2026, month: 12, day: 2, selectedCase: null };
  const data = loadFortuneDataOnly(query);
  const prompt = ensureFortunePrompt(query);
  assert.equal(data, prompt);
  const result = await prompt;
  assert.ok(result.promptText.length > 20);
  assert.equal(await ensureFortunePrompt(query), result);
  const source = readFileSync('src/app/hooks/fortune-cache.ts', 'utf8');
  assert.doesNotMatch(source, /import\(['"][^'"]*(?:web-settings|calc-runner)['"]\)/);
});

test('浏览器汉字分片按 LRU 淘汰，复用并发分片且可重试失败请求', async (t) => {
  const seen: string[] = [];
  let fail = true;
  setGlobal(t, 'fetch', async (url: string) => {
    seen.push(url);
    if (url.endsWith('references-80.json') && fail) {
      fail = false;
      return new Response('failed', { status: 503 });
    }
    return new Response('{"1":"字"}', { headers: { 'content-type': 'application/json' } });
  });
  const get = (n: number) => browserCharacterShard('definitions', n);
  await Promise.all([get(0), get(0)]);
  assert.equal(seen.length, 1);
  for (let i = 1; i < BROWSER_CHARACTER_SHARD_LIMIT; i++) await get(i);
  await get(0);
  await get(BROWSER_CHARACTER_SHARD_LIMIT);
  await get(0);
  assert.equal(seen.filter((url) => url.endsWith('definitions-00.json')).length, 1);
  await get(1);
  assert.equal(seen.filter((url) => url.endsWith('definitions-01.json')).length, 2);
  await assert.rejects(browserCharacterShard('references', 80));
  assert.deepEqual(await browserCharacterShard('references', 80), { 1: '字' });
});
