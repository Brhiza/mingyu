import { OFFLINE_CARD_BACKS } from '../src/shared/offline-manifest-rules';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import vm from 'node:vm';
import type { AgentApiMessage } from '../src/ai';
import { buildInitialRangeSeed, resolveScanEndpoints } from '../src/app/components/BirthRangeScanPanel';
import { saveFloorPlanImageBlob } from '../src/app/components/fengshui/fengshui-store';
import { buildCompatibilityRestoreContext, matchesResultSnapshot, restoreResultFromLocationAction } from '../src/app/workspace-result-restore';
import { buildWorkspaceUrl, parseWorkspaceLocation, saveResultSnapshot, type StoredResultSnapshot } from '../src/app/workspace-router';
import { calculate } from '../src/calculate';
import { launchExternalAiClient } from '../src/external-ai-share';
import { clearOfflinePackCache, getPwaSnapshot, prepareOfflinePack } from '../src/lib/pwa';
import { randomDivinationMethods } from '../src/random-methods';
import {
  ensureAssetPackage,
  getSkinBannerUrl,
  getSkinRuneCardBackUrl,
  getSkinRuneCardUrl,
  getSkinZiweiCardBackUrl,
  getSkinZiweiCardUrl,
  getSkinZiweiCombinationUrl,
  getSkinZiweiSihuaUrl,
  loadAssetManifest,
  waitForBackgroundWarmup,
  warmAssetPackageInBackground,
} from '../src/remote-assets';
import {
  createDefaultPersonalCase, loadDivinationRecords, saveDivinationRecord, upsertCompatibilityRecord,
} from '../src/v2-ui/cases-store';
import { buildCompatibilityChartPayload, buildPersonalChartPayload } from '../src/v2-ui/chart-payloads';
import { runMultiCompat, type CompatComputedEntry } from '../src/v2-ui/multi-compat';
import { resultInputKey, ResultCache } from '../src/v2-ui/result-cache';
import { createEmptyAgentSession, commitAgentSessions, loadAgentSessions, mergeCompletedAgentTurn } from '../src/web-agent-storage';
import { clearVisualBoard, resolveBoardPayload } from '../src/web-boards';
import { extractAstrolabePayload } from '../src/web-boards/astrolabe-board';
import { formatCardDrawMethodLabel } from '../src/web-boards/card-spread-shared';
import { activateBoardModal } from '../src/web-boards/dom';
import {
  getZiweiCardBackUrl,
  getZiweiCardImageUrl,
  getZiweiCombinationImageUrl,
  getZiweiSihuaImageUrl,
} from '../src/web-boards/tarot-card-art';
import { hasReportContent } from '../src/web-report';

function setGlobal(t: TestContext, key: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  });
}

function memoryStorage() {
  const entries = new Map<string, string>();
  return { getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  } as Storage;
}

function memoryCacheStorage() {
  const buckets = new Map<string, Map<string, Response>>();
  const key = (request: RequestInfo | URL) => request instanceof Request ? request.url : String(request);
  return {
    async keys() { return [...buckets.keys()]; },
    async delete(name: string) { return buckets.delete(name); },
    async open(name: string) {
      const bucket = buckets.get(name) ?? new Map<string, Response>();
      buckets.set(name, bucket);
      return {
        async keys() { return [...bucket.keys()].map((url) => new Request(url)); },
        async put(request: RequestInfo | URL, response: Response) { bucket.set(key(request), response.clone()); },
        async match(request: RequestInfo | URL) { return bucket.get(key(request))?.clone(); },
        async delete(request: RequestInfo | URL) { return bucket.delete(key(request)); },
      };
    },
  } as CacheStorage;
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

test('出生时分、时辰与未知使用不同钟表类型，只有精确时分开启岁运', () => {
  const make = (timeIndex: '' | 'unknown' | 7) => createDefaultPersonalCase({ timeIndex });
  for (const person of [make(''), make('unknown')]) {
    const birth = buildPersonalChartPayload(person, 'bazi', '', { flowYear: 2028 });
    assert.deepEqual((birth.birth as { clock: unknown }).clock, { kind: 'unknown' });
    assert.equal(birth.referenceTime, undefined);
  }
  const approximate = { ...make(7), birthTimeKind: 'range' as const, birthHour: '14', birthMinute: '30' };
  const ziwei = buildPersonalChartPayload(approximate, 'ziwei', '', { flowYear: 2028 });
  assert.deepEqual((ziwei.birth as { clock: unknown }).clock, { kind: 'shichen', index: 7 });
  assert.equal(ziwei.referenceTime, undefined);
  const exact = { ...approximate, birthTimeKind: 'exact' as const, birthSecond: '27' };
  const input = buildPersonalChartPayload(exact, 'bazi', '', { flowYear: 2028 });
  assert.deepEqual((input.birth as { clock: unknown }).clock, { kind: 'exact', hour: 14, minute: 30, second: 27 });
  assert.equal(input.timelineYear, 2028);
  const syncYears = { startYear: 2028, endYear: 2030 };
  assert.equal(buildCompatibilityChartPayload(exact, approximate, 'ziwei-synastry', '', { syncYears }).syncYears, undefined);
  assert.equal(buildCompatibilityChartPayload(exact, approximate, 'astrolabe-synastry', '', { syncYears }).syncYears, undefined);
});

test('综合合盘用规范化输入缓存多年同步和命例字段，结果缓存按最近使用淘汰', async () => {
  const first = createDefaultPersonalCase({ name: '甲', birthHour: '14', birthMinute: '30', gender: 'male' });
  const second = createDefaultPersonalCase({ name: '乙', birthHour: '09', birthMinute: '12', gender: 'female' });
  const cache = new ResultCache<CompatComputedEntry>(3);
  const params = {
    person1: first, person2: second, relationship: 'career' as const, question: '合作',
    selectedSystems: ['bazi-synastry'] as ['bazi-synastry'],
  };
  const options = { cache, flowYear: 2028, syncYears: { startYear: 2028, endYear: 2030 } };
  const initial = await runMultiCompat({ ...params, options });
  const same = await runMultiCompat({ ...params, options });
  assert.equal(initial.computedMap['bazi-synastry'], same.computedMap['bazi-synastry']);
  const different = await runMultiCompat({
    ...params, options: { ...options, syncYears: { startYear: 2028, endYear: 2032 } },
  });
  assert.notEqual(initial.computedMap['bazi-synastry'], different.computedMap['bazi-synastry']);
  assert.deepEqual(different.computedMap['bazi-synastry']?.payload.syncYears, { startYear: 2028, endYear: 2032 });

  const overseas = { ...second, birthPlace: '纽约', latitude: 40.71, longitude: -74, timeZoneId: 'America/New_York' };
  const astroKey = (person = overseas, primary = first) =>
    resultInputKey('astrolabe-synastry', buildCompatibilityChartPayload(primary, person, 'astrolabe-synastry', '', options));
  for (const change of [
    { birthSecond: '19' }, { timeZoneId: 'America/Chicago' }, { latitude: 39.5 },
    { longitude: -73 }, { birthPlace: '布鲁克林' }, { useTrueSolarTime: true },
  ]) assert.notEqual(astroKey(overseas), astroKey({ ...overseas, ...change }));
  const lunar = { ...first, calendar: 'lunar' as const, year: '2023', month: '2', day: '1' };
  assert.notEqual(astroKey(overseas, lunar), astroKey(overseas, { ...lunar, isLeapMonth: true }));
  assert.equal(resultInputKey('maya', { x: { b: 2, a: 1 } }), resultInputKey('maya', { x: { a: 1, b: 2 } }));
  const lru = new ResultCache<number>(2).set('a', 1).set('b', 2);
  lru.get('a');
  lru.set('c', 3);
  assert.deepEqual([...lru.keys()], ['a', 'c']);
});

test('农历扫描复用公历换算，海外区间按端点各自的历史时区换算', () => {
  const seed = buildInitialRangeSeed(createDefaultPersonalCase({
    calendar: 'lunar', year: '2023', month: '2', day: '1', isLeapMonth: true,
    birthHour: '14', birthMinute: '30', birthSecond: '18',
    birthPlace: '纽约', timeZoneId: 'America/New_York', longitude: -74, latitude: 40.71,
  }));
  assert.equal(seed.birthDate, '2023-03-22');
  assert.equal(seed.startTime, '14:30:18');
  assert.deepEqual(seed.location!.zone, { timeZoneId: 'America/New_York' });
  const spring = resolveScanEndpoints('2024-03-10', '01:59:55', '03:00:03', seed.location!.zone);
  assert.equal(spring.start.timezone, -5);
  assert.equal(spring.end.timezone, -4);
  assert.equal(spring.end.utcTimestamp - spring.start.utcTimestamp, 8000);
  assert.throws(() => resolveScanEndpoints('2024-03-10', '01:59:55', '02:30:00', seed.location!.zone), /夏令时跳时/);
  assert.throws(() => resolveScanEndpoints('2024-11-03', '01:30:00', '02:30:00', seed.location!.zone), /夏令时回拨歧义/);
});

test('共享合盘历史恢复保留关系，快照同时匹配双人模式与记录身份', (t) => {
  setGlobal(t, 'localStorage', memoryStorage());
  const person = createDefaultPersonalCase({ name: '甲' });
  const partner = createDefaultPersonalCase({ name: '乙' });
  const record = upsertCompatibilityRecord(person, partner, { method: 'maya', relationship: 'career' });
  assert.equal(buildCompatibilityRestoreContext(record).compatibilityRelationship, 'career');
  const legacy = { ...record, relationship: undefined, inputJson: '{"relationship":"friendship"}' };
  assert.equal(buildCompatibilityRestoreContext(legacy).compatibilityRelationship, 'friendship');
  assert.equal(buildCompatibilityRestoreContext({ ...legacy, inputJson: '{"relationship":"invalid"}' }).compatibilityRelationship, undefined);
  const defaults = { defaultChartFeature: 'bazi' as const, defaultDivinationFeature: 'liuyao' as const };
  for (const method of ['suyao', 'maya', 'human-design'] as const) {
    for (const mode of ['personal', 'compatibility'] as const) {
      const url = buildWorkspaceUrl({ route: 'result', method, resultRef: { mode, recordId: 'rec' } });
      assert.ok(url.includes(`mode=${mode}`));
      assert.equal(parseWorkspaceLocation(url.split('?')[0]!, `?${url.split('?')[1]}`, defaults).resultRef?.mode, mode);
    }
  }
  const snapshot: StoredResultSnapshot = {
    mode: 'compatibility', activeMethod: 'maya', recordId: 'rec',
    url: '/result/maya?mode=compatibility&record=rec', featureId: 'compatibility', domainHint: 'personal-chart',
  };
  const parse = (query: string) => parseWorkspaceLocation('/result/maya', query, defaults);
  assert.ok(matchesResultSnapshot(snapshot, parse('?mode=compatibility&record=rec')));
  assert.equal(matchesResultSnapshot(snapshot, parse('?mode=personal&record=rec')), false);
  assert.equal(matchesResultSnapshot(snapshot, parse('?mode=compatibility&record=rec&case=c')), false);
  assert.equal(matchesResultSnapshot(snapshot, parse('?mode=compatibility')), false);
  const temporary = { ...snapshot, recordId: undefined, entryId: 'only-this-entry' };
  assert.equal(matchesResultSnapshot(temporary, parse('?mode=compatibility')), false);
  assert.ok(matchesResultSnapshot(temporary, parse('?mode=compatibility'), 'only-this-entry'));
});

test('恢复单项合盘快照同时传回流年、同步预设、关系和分项选择', async (t) => {
  const sessionStorage = memoryStorage();
  const localStorage = memoryStorage();
  setGlobal(t, 'localStorage', localStorage);
  setGlobal(t, 'window', { sessionStorage, history: { state: null } });
  const person1 = createDefaultPersonalCase({ id: 'p1', year: '1990' });
  const person2 = createDefaultPersonalCase({ id: 'p2', year: '1992' });
  const record = upsertCompatibilityRecord(person1, person2, {
    method: 'maya', question: '合盘', inputJson: '{}', relationship: 'friendship',
  });
  const url = `/result/maya?mode=compatibility&record=${record.id}`;
  const viewState = {
    compatibilityView: 'single' as const, flowYear: 2028, syncYearsPreset: 'next5' as const,
    relationship: 'friendship' as const, selectedCompatSystems: ['maya' as const],
  };
  const saved: StoredResultSnapshot = {
    url, mode: 'compatibility', activeMethod: 'maya', recordId: record.id, recordUpdatedAt: record.updatedAt,
    featureId: 'compatibility', domainHint: 'personal-chart', viewState,
    initialPayload: { person1: { year: 1990 }, person2: { year: 1992 } },
    initialResult: { data: { saved: true } },
  };
  saveResultSnapshot(saved);
  const parsed = parseWorkspaceLocation('/result/maya', `?mode=compatibility&record=${record.id}`, {
    defaultChartFeature: 'bazi', defaultDivinationFeature: 'liuyao',
  });
  let opened = false;
  await restoreResultFromLocationAction({
    activeResultMetaRef: { current: { mode: 'personal', domainHint: 'personal-chart', featureId: 'bazi' } },
    setCompatibilityMethod: () => {},
    setPreferredPersonalChartTab: () => {},
    isCurrent: () => true,
    openResult: async (ctx, commit) => {
      commit();
      opened = true;
      assert.deepEqual(ctx.viewState, viewState);
      assert.deepEqual(ctx.initialResult, saved.initialResult);
    },
    navigateToRoute: () => assert.fail('已有匹配快照'),
  }, parsed);
  assert.equal(opened, true);
});

test('11 种随机起卦都传递真实分盘数据和子结果元信息', async () => {
  for (const method of randomDivinationMethods) {
    const result = await calculate('random-divination', {
      methods: [method], question: '行动建议', currentTime: '2026-06-15T12:00:00+08:00',
    });
    const selected = result.data.result;
    const payload = resolveBoardPayload('random-divination', result);
    assert.equal(payload.effectiveMethod, method);
    assert.equal(payload.data, selected.data);
    assert.equal(payload.result, selected);
  }
});

test('损坏星盘过滤非有限坐标，缺失核心宫位时保留可读文字报告', () => {
  const point = { id: 'sun', name: '太阳', longitude: 27, degreeInSign: 27, sign: '白羊', house: 1 };
  const houses = Array.from({ length: 12 }, (_, i) => ({
    house: i + 1, longitude: i * 30, degreeInSign: 0, sign: '白羊',
  }));
  const data = { points: [null, { ...point, longitude: Infinity }, point], houses: [null, ...houses],
    derived: [null], aspects: [null, { name: '刑相', deviation: '坏字段' }], angles: [null, { name: 7 }] };
  assert.deepEqual(extractAstrolabePayload({ data })?.points, [point]);
  const result = { data: { ...data, houses: houses.slice(1) }, summary: { title: '历史星盘' } };
  assert.equal(extractAstrolabePayload(result), undefined);
  assert.equal(hasReportContent(result, { method: 'astrolabe' }), true);
});

test('盘面弹窗接管焦点、约束 Tab，清盘或 Escape 恢复背景与焦点', (t) => {
  let focus: FakeElement;
  class FakeElement {
    parentElement: FakeElement | null = null;
    children: FakeElement[] = [];
    inert = false;
    hidden = false;
    isConnected = true;
    tabIndex = 0;
    attrs = new Map<string, string>();
    append(element: FakeElement) { this.children.push(element); element.parentElement = this; }
    replaceChildren() { this.children = []; }
    contains(element: FakeElement): boolean { return this === element || this.children.some((child) => child.contains(element)); }
    querySelectorAll() { return this.children; }
    matches() { return false; }
    getClientRects() { return [1]; }
    focus() { focus = this; }
    setAttribute(key: string, value: string) { this.attrs.set(key, value); }
    removeAttribute(key: string) { this.attrs.delete(key); }
  }
  const body = new FakeElement();
  const board = new FakeElement();
  const overlay = new FakeElement();
  const trigger = new FakeElement();
  const dialog = new FakeElement();
  const close = new FakeElement();
  const last = new FakeElement();
  body.append(board);
  board.append(trigger);
  body.append(overlay);
  overlay.append(dialog);
  dialog.append(close);
  dialog.append(last);
  const document = Object.assign(new EventTarget(), { body });
  Object.defineProperty(document, 'activeElement', { get: () => focus });
  setGlobal(t, 'HTMLElement', FakeElement);
  setGlobal(t, 'document', document);
  const asElement = (element: FakeElement) => element as unknown as HTMLElement;
  let closed = 0;
  trigger.focus();
  activateBoardModal(asElement(trigger), asElement(overlay), asElement(dialog), asElement(close), () => { closed++; });
  assert.equal(focus!, close);
  assert.equal(board.inert, true);
  last.focus();
  document.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'Tab' }));
  assert.equal(focus!, close);
  clearVisualBoard(asElement(board));
  assert.equal(focus!, trigger);
  assert.equal(board.inert, false);
  document.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.equal(closed, 1);
});

test('无 IndexedDB 时更新与新增历史保留本次盘面和其他记录盘面', async (t) => {
  setGlobal(t, 'indexedDB', undefined);
  setGlobal(t, 'localStorage', memoryStorage());
  const save = (id: string, value: number) => saveDivinationRecord({
    id, method: 'tarot', inputJson: JSON.stringify({ id }), question: id, result: { data: { value } },
  });
  await save('old', 1);
  await save('other', 2);
  await save('old', 3);
  await saveDivinationRecord({ id: 'old', method: 'tarot', inputJson: '{"id":"old"}', question: '更新元数据' });
  assert.deepEqual(loadDivinationRecords().map((r) => r.result), [{ data: { value: 3 } }, { data: { value: 2 } }]);
});

test('两个并发轮次按 ID 提交各自完整工具消息组，保留当前历史', () => {
  const storage = memoryStorage();
  const session = createEmptyAgentSession();
  const pending = (id: string) => ({ id, role: 'assistant' as const, content: '', createdAt: session.createdAt });
  session.messages = [
    { ...pending('user-a'), role: 'user', content: '甲' }, pending('a'),
    { ...pending('user-b'), role: 'user', content: '乙' }, pending('b'),
  ];
  commitAgentSessions(() => [session], storage);
  const group = (turn: string): AgentApiMessage[] => [
    { role: 'user', content: turn },
    { role: 'assistant', content: null, tool_calls: [{ id: turn, type: 'function', function: { name: 'calculate', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: turn, content: turn },
    { role: 'assistant', content: `回复 ${turn}` },
  ];
  for (const id of ['b', 'a', 'b']) {
    commitAgentSessions(([current]) => [mergeCompletedAgentTurn(current!, {
      ...pending(id), content: `回复 ${id}`, status: 'done',
    }, group(id), (history) => history)], storage);
  }
  const merged = loadAgentSessions(storage)[0]!;
  assert.deepEqual(merged.apiHistoryTurnIds, ['a', 'b']);
  assert.deepEqual(merged.apiHistory.map(({ role, content }) => [role, content]), [...group('a'), ...group('b')].map(({ role, content }) => [role, content]));
  assert.deepEqual(merged.messages.map(({ content }) => content), ['甲', '回复 a', '乙', '回复 b']);
});

test('户型图 Blob 写入等待房源事务提交，作废时中止事务', async (t) => {
  const opened = deferred();
  const request = { result: 'profile:house-a' };
  const transaction = {
    oncomplete: () => {},
    onabort: () => {},
    abort() { this.onabort(); },
    objectStore() {
      return { put(_blob: Blob, key: string) { assert.equal(key, 'profile:house-a'); opened.resolve(); return request; } };
    },
  };
  setGlobal(t, 'indexedDB', {
    open() {
      const opening = { onsuccess() {}, result: { transaction: () => transaction, close() {} } };
      queueMicrotask(() => opening.onsuccess());
      return opening;
    },
  });
  const controller = new AbortController();
  let finished = false;
  const write = saveFloorPlanImageBlob('house-a', new Blob(['plan']), controller.signal)
    .then(() => { finished = true; });
  await opened.promise;
  assert.equal(finished, false);
  controller.abort();
  await assert.rejects(write, { name: 'AbortError' });
  const retry = saveFloorPlanImageBlob('house-a', new Blob(['plan']));
  await new Promise<void>((resolve) => setImmediate(resolve));
  transaction.oncomplete();
  await retry;
});

const image = (body: string, headers?: Record<string, string>) =>
  new Response(body, { headers: { 'content-type': 'image/webp', ...headers } });
const digest = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 20);
const assetFile = (path: string, body: string) => ({ path, hash: digest(body), bytes: body.length });

test('切换皮肤会抢占前序预热，失败批次中止并等待其余下载退出', async () => {
  const origin = 'https://assets-r2.example';
  const cacheStorage = memoryCacheStorage();
  const theme = assetFile('/divination-themes/yue/logo.webp', 'theme');
  const nextTheme = assetFile('/divination-themes/shi/logo.webp', 'shi');
  const failure = assetFile('/divination-themes/bad/logo.webp', 'expected');
  const late = assetFile('/divination-themes/bad/banner.webp', 'late');
  const packageFor = (...files: ReturnType<typeof assetFile>[]) => ({
    fingerprint: digest(files[0]!.hash), bytes: files.reduce((sum, file) => sum + file.bytes, 0), files,
  });
  const startedTheme = deferred();
  const finishTheme = deferred();
  const startedLate = deferred();
  const fail = deferred();
  const releaseLate = deferred();
  let lateSignal: AbortSignal | null | undefined;
  const fetcher: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path === '/theme-assets-manifest.json') return Response.json({ version: 1, packages: {
      'theme:yue': packageFor(theme), 'theme:shi': packageFor(nextTheme), 'theme:bad': packageFor(failure, late),
    } });
    if (path === theme.path) {
      startedTheme.resolve();
      await finishTheme.promise;
      return image('theme');
    }
    if (path === nextTheme.path) {
      assert.equal(init?.signal?.aborted, false);
      return image('shi');
    }
    if (path === failure.path) { await fail.promise; return image('bad bytes'); }
    lateSignal = init?.signal;
    startedLate.resolve();
    await releaseLate.promise;
    return image('late');
  };
  const config = { origin, cacheStorage, fetcher };
  const skinWarm = warmAssetPackageInBackground('theme:yue', config);
  await startedTheme.promise;
  const nextWarm = warmAssetPackageInBackground('theme:shi', config);
  finishTheme.resolve();
  await skinWarm;
  await nextWarm;
  await waitForBackgroundWarmup();
  assert.equal((await ensureAssetPackage('theme:shi', config)).downloaded, 0);
  assert.equal((await ensureAssetPackage('theme:yue', config)).downloaded, 1);

  let rejected = false;
  const batch = ensureAssetPackage('theme:bad', config).catch((err) => { rejected = true; return err; });
  await startedLate.promise;
  const aborted = new Promise<void>((resolve) => lateSignal!.addEventListener('abort', () => resolve(), { once: true }));
  fail.resolve();
  await aborted;
  assert.equal(rejected, false);
  releaseLate.resolve();
  assert.match(String(await batch), /资源校验失败/);
  const cache = await cacheStorage.open('mingyu-remote-assets-v1');
  assert.equal(await cache.match(`${origin}${late.path}?asset=${late.hash}`), undefined);
});

test('SW 不信任网络自报哈希，校验后才能复用缓存，暗色 CSS 在浅色之后', async () => {
  const cacheStorage = memoryCacheStorage();
  const hash = digest('valid');
  const source = `https://assets-r2.example/divination-themes/yue/logo.webp?asset=${hash}`;
  const url = new URL(`https://app.example/_mingyu/remote-image?src=${encodeURIComponent(source)}`);
  let body = 'tampered';
  let fetches = 0;
  const context = vm.createContext({
    URL, Response, crypto: webcrypto, caches: cacheStorage, self: { addEventListener() {} },
    fetch: async () => {
      fetches++;
      return image(body, { 'x-mingyu-asset-hash': hash, 'x-mingyu-verified-asset-sha256': hash });
    },
    url,
  });
  vm.runInContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), context);
  const serve = (): Promise<Response> => vm.runInContext('handleRemoteImage(url)', context);
  assert.equal((await serve()).status, 404);
  body = 'valid';
  assert.equal(await (await serve()).text(), 'valid');
  body = 'tampered';
  assert.equal(await (await serve()).text(), 'valid');
  assert.equal(fetches, 2);
  const fallback: Response = vm.runInContext('buildOfflineFallbackResponse()', context);
  const html = await fallback.text();
  assert.ok(html.indexOf('background: #fdfbf7') < html.indexOf('prefers-color-scheme: dark'));
  assert.match(html, /box-sizing: border-box/);
});

test('清缓存后可手动重试离线准备，基础就绪包含默认牌背', async (t) => {
  const cacheStorage = memoryCacheStorage();
  const cardBack = '/cards/lenormand/back.webp';
  const storage = memoryStorage();
  setGlobal(t, 'window', { caches: cacheStorage });
  setGlobal(t, 'caches', cacheStorage);
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'navigator', { onLine: true, connection: { saveData: true }, serviceWorker: {
    controller: { postMessage: (_message: unknown, [port]: MessagePort[]) => port!.postMessage({ version: 'abcdef12', shell: true }) },
  } });
  const shellAssets = ['/assets/index-test.js', '/assets/index-test.css'];
  const coreAssets = [...shellAssets, ...OFFLINE_CARD_BACKS].map((url) => ({ url, bytes: 4 }));
  setGlobal(t, 'fetch', async (url: string) => {
    if (url === '/pwa-offline-manifest.json') {
      return Response.json({ version: 'abcdef12', shellAssets, coreAssets, characterAssets: [] });
    }
    if (url.endsWith('.js')) return new Response('init', { headers: { 'content-type': 'text/javascript' } });
    if (url.endsWith('.css')) return new Response('body {}', { headers: { 'content-type': 'text/css' } });
    return image('back');
  });
  await clearOfflinePackCache();
  assert.equal(getPwaSnapshot().offlinePhase, 'idle');
  await prepareOfflinePack();
  assert.equal(getPwaSnapshot().offlinePhase, 'ready');
  assert.equal(await (await (await cacheStorage.open('mingyu-v2-data-v1')).match(cardBack))?.text(), 'back');
});

test('外部 AI 弹窗被拦截仍复制并返回可直接打开的网页', async (t) => {
  let copied = '';
  setGlobal(t, 'navigator', { userAgent: '', clipboard: { async writeText(text: string) { copied = text; } } });
  setGlobal(t, 'window', { open: () => null });
  const webUrl = 'https://chat.example/';
  assert.deepEqual(await launchExternalAiClient({ url: webUrl }, '盘面提示词'), { copied: true, mode: 'none', webUrl });
  assert.equal(copied, '盘面提示词');
});

test('远程皮肤支持解析 banner.webp 与卢恩符文牌图/牌背回退', async (t) => {
  const origin = 'https://assets-runes.example';
  const bannerFile = assetFile('/divination-themes/gpt/banner.webp', 'banner');
  const tarotBack = assetFile('/divination-themes/gpt/cards/tarot/back.webp', 'tarot-back');
  const runeCard01 = assetFile('/divination-themes/gpt/cards/runes/01.webp', 'fehu');
  const runeCardSlug = assetFile('/divination-themes/gpt/cards/runes/uruz.webp', 'uruz');
  const runeBack = assetFile('/divination-themes/claude/cards/runes/back.webp', 'runes-back');
  const pkg = (...files: ReturnType<typeof assetFile>[]) => ({
    fingerprint: digest(files[0]!.hash),
    bytes: files.reduce((s, f) => s + f.bytes, 0),
    files,
  });

  setGlobal(t, 'localStorage', memoryStorage());
  setGlobal(t, 'navigator', {
    serviceWorker: { controller: { state: 'activated' } },
  });

  await loadAssetManifest({
    origin,
    forceRefresh: true,
    fetcher: async () =>
      Response.json({
        version: 1,
        packages: {
          'theme:gpt': pkg(bannerFile, tarotBack, runeCard01, runeCardSlug),
          'theme:claude': pkg(runeBack),
        },
      }),
  });

  assert.match(getSkinBannerUrl('gpt', origin) ?? '', /\/_mingyu\/remote-image\?src=/);
  assert.equal(getSkinBannerUrl('claude', origin), null);
  assert.match(getSkinRuneCardUrl('gpt', 1, 'fehu', origin) ?? '', /cards%2Frunes%2F01\.webp/);
  assert.match(getSkinRuneCardUrl('gpt', 2, 'uruz', origin) ?? '', /cards%2Frunes%2Furuz\.webp/);
  assert.equal(getSkinRuneCardUrl('gpt', 3, 'thurisaz', origin), null);
  assert.match(getSkinRuneCardBackUrl('claude', origin) ?? '', /cards%2Frunes%2Fback\.webp/);
  // 未单独提供 runes/back.webp 时回退到同皮肤 tarot/back.webp
  assert.match(getSkinRuneCardBackUrl('gpt', origin) ?? '', /cards%2Ftarot%2Fback\.webp/);
});

test('紫微牌图片加载通道支持远程皮肤、本地默认图与无图零 404 回退', async (t) => {
  const origin = 'https://assets-ziwei.example';
  const tarotBack = assetFile('/divination-themes/gpt/cards/tarot/back.webp', 'tarot-back');
  const zw01 = assetFile('/divination-themes/gpt/cards/ziwei-cards/01.webp', 'ziwei');
  const zw002 = assetFile('/divination-themes/gpt/cards/ziwei-cards/002.webp', 'tianji');
  const zwSlug = assetFile('/divination-themes/gpt/cards/ziwei-cards/tanlang.webp', 'tanlang');
  const zwBack = assetFile('/divination-themes/claude/cards/ziwei-cards/back.webp', 'ziwei-back');
  const zwSihuaLu = assetFile('/divination-themes/gpt/cards/ziwei-cards/sihua/lu.webp', 'sihua-lu');
  const zwComboShaPoLang = assetFile('/divination-themes/gpt/cards/ziwei-cards/combinations/sha-po-lang.webp', 'combo-spl');
  const pkg = (...files: ReturnType<typeof assetFile>[]) => ({
    fingerprint: digest(files[0]!.hash),
    bytes: files.reduce((s, f) => s + f.bytes, 0),
    files,
  });

  setGlobal(t, 'localStorage', memoryStorage());
  setGlobal(t, 'navigator', {
    serviceWorker: { controller: { state: 'activated' } },
  });

  await loadAssetManifest({
    origin,
    forceRefresh: true,
    fetcher: async () =>
      Response.json({
        version: 1,
        packages: {
          'theme:gpt': pkg(tarotBack, zw01, zw002, zwSlug, zwSihuaLu, zwComboShaPoLang),
          'theme:claude': pkg(zwBack),
        },
      }),
  });

  assert.match(getSkinZiweiCardUrl('gpt', 1, 'ziwei', origin) ?? '', /cards%2Fziwei-cards%2F01\.webp/);
  assert.match(getSkinZiweiCardUrl('gpt', 2, 'tianji', origin) ?? '', /cards%2Fziwei-cards%2F002\.webp/);
  assert.match(getSkinZiweiCardUrl('gpt', 9, 'tanlang', origin) ?? '', /cards%2Fziwei-cards%2Ftanlang\.webp/);
  assert.equal(getSkinZiweiCardUrl('gpt', 3, 'taiyang', origin), null);
  assert.equal(getSkinZiweiCardUrl('gpt', 0, 'ziwei', origin), null);
  assert.equal(getSkinZiweiCardUrl('gpt', 29, 'dijie', origin), null);
  assert.equal(getSkinZiweiCardUrl('gpt', 1.5, 'ziwei', origin), null);

  assert.match(getSkinZiweiSihuaUrl('gpt', 'lu', origin) ?? '', /cards%2Fziwei-cards%2Fsihua%2Flu\.webp/);
  assert.equal(getSkinZiweiSihuaUrl('gpt', 'ji', origin), null);
  assert.match(
    getSkinZiweiCombinationUrl('gpt', 'sha-po-lang', origin) ?? '',
    /cards%2Fziwei-cards%2Fcombinations%2Fsha-po-lang\.webp/,
  );
  assert.equal(getSkinZiweiCombinationUrl('gpt', 'double-malefic', origin), null);
  assert.equal(getSkinZiweiCombinationUrl('gpt', '../bad', origin), null);

  assert.match(getSkinZiweiCardBackUrl('claude', origin) ?? '', /cards%2Fziwei-cards%2Fback\.webp/);
  // 未单独提供 ziwei-cards/back.webp 时不误套西式塔罗牌背
  assert.equal(getSkinZiweiCardBackUrl('gpt', origin), null);

  // 无激活皮肤且本地目录为空时返回 null，避免产生 404 请求
  assert.equal(getZiweiCardImageUrl({ id: 'ziwei', number: 1 }), null);
  assert.equal(getZiweiCardBackUrl(), null);
  assert.equal(getZiweiSihuaImageUrl('化禄', new Set()), null);
  assert.equal(getZiweiCombinationImageUrl('sha-po-lang', new Set()), null);

  const localFiles = new Set([
    '001.webp',
    '14.webp',
    'tanlang.webp',
    'back.webp',
    'sihua/lu.webp',
    'combinations/sha-po-lang.webp',
  ]);
  assert.equal(getZiweiCardImageUrl({ id: 'ziwei', number: 1 }, localFiles), '/cards/ziwei-cards/001.webp');
  assert.equal(getZiweiCardImageUrl({ id: 'pojun', number: 14 }, localFiles), '/cards/ziwei-cards/14.webp');
  assert.equal(getZiweiCardImageUrl({ nameZh: '贪狼' }, localFiles), '/cards/ziwei-cards/tanlang.webp');
  assert.equal(getZiweiCardImageUrl({ id: 'taiyang', number: 3 }, localFiles), null);
  assert.equal(getZiweiCardBackUrl(localFiles), '/cards/ziwei-cards/back.webp');
  assert.equal(getZiweiSihuaImageUrl('化禄', localFiles), '/cards/ziwei-cards/sihua/lu.webp');
  assert.equal(getZiweiSihuaImageUrl('化忌', localFiles), null);
  assert.equal(getZiweiCombinationImageUrl('sha-po-lang', localFiles), '/cards/ziwei-cards/combinations/sha-po-lang.webp');
  assert.equal(getZiweiCombinationImageUrl('zi-fu', localFiles), null);
});

test('5 类抽牌术数统一抽牌方式文案归一', () => {
  assert.equal(formatCardDrawMethodLabel('random'), '随机抽牌');
  assert.equal(formatCardDrawMethodLabel('随机不放回抽牌'), '随机抽牌');
  assert.equal(formatCardDrawMethodLabel('系统随机抽取（含正逆位）'), '随机抽牌');
  assert.equal(formatCardDrawMethodLabel('Fisher-Yates 洗牌'), '随机抽牌');
  assert.equal(formatCardDrawMethodLabel('interactive'), '逐张亲手抽牌');
  assert.equal(formatCardDrawMethodLabel('界面逐张亲手抽符'), '逐张亲手抽牌');
  assert.equal(formatCardDrawMethodLabel('界面逐张抽牌'), '逐张亲手抽牌');
  assert.equal(formatCardDrawMethodLabel('manual'), '手工录牌');
  assert.equal(formatCardDrawMethodLabel('按牌位手工录入'), '手工录牌');
  assert.equal(formatCardDrawMethodLabel('用户按牌位手工录入'), '手工录牌');
  assert.equal(formatCardDrawMethodLabel('random', 'ssgw'), '随机摇签');
  assert.equal(formatCardDrawMethodLabel('interactive', 'ssgw'), '摇筒亲抽');
  assert.equal(formatCardDrawMethodLabel('manual', 'ssgw'), '直录签号');
});
