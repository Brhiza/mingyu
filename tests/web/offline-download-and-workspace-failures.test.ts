import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';

import { restoreResultFromLocationAction } from '../../src/app/workspace-result-restore';
import { loadResultSnapshot, parseWorkspaceLocation, saveResultSnapshot } from '../../src/app/workspace-router';
import { browserAsteroidData } from '../../src/data/loaders/asteroid-data';
import { browserCharacterIndex, browserCharacterShard } from '../../src/data/loaders/character-data';
import { createAsyncGeneration } from '../../src/lib/async-generation';

import { renderMarkdownContent } from '../../src/web/markdown-renderer';
import { browserQizhengPeriodDataset } from '../../src/data/loaders/qizheng-period-data';
import {
  ASSET_CACHE_NAME, clearAllCachedPackages, deleteCachedPackage, ensureAssetPackage,
  loadAssetManifest, validateRemoteAssetManifest, warmAssetPackageInBackground,
} from '../../src/web/remote-assets';
import { getPersonalCaseById, loadTemporaryCase, savePersonalCase, saveTemporaryCase, setActiveCaseId } from '../../src/web/workspace/cases-store';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { computeTimeReverseCandidates, createEmptyTimeReverseDraft } from '../../src/web/workspace/time-reverse';

function setGlobal(t: TestContext, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else Reflect.deleteProperty(globalThis, key);
  });
}

function storage() {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

test('逆推绑定命主与版本，切档后的旧回调和排队期间改版均无法写盘', async (t) => {
  const localStorage = storage();
  const lockEntered = Promise.withResolvers<void>();
  const releaseLock = Promise.withResolvers<void>();
  let pause = false;
  const window = Object.assign(new EventTarget(), {
    navigator: { locks: { async request<T>(_key: string, write: () => T) {
      if (pause) {
        lockEntered.resolve();
        await releaseLock.promise;
      }
      return write();
    } } },
  });
  setGlobal(t, 'window', window);
  setGlobal(t, 'localStorage', localStorage);

  // Preserve refs and memo identities across renders of the actual execution hook.
  let cursor = 0;
  const slots: Array<{ deps: readonly unknown[]; value: unknown; cleanup?: () => void }> = [];
  function useMemo<T>(make: () => T, deps: readonly unknown[]) {
    const i = cursor++;
    const old = slots[i];
    if (old && deps.length === old.deps.length && deps.every((dep, n) => Object.is(dep, old.deps[n]))) return old.value as T;
    old?.cleanup?.();
    const value = make();
    slots[i] = { deps, value };
    return value;
  }
  const hooks = {
    useMemo,
    useRef: <T>(value: T) => useMemo(() => ({ current: value }), []),
    useState: <T>(value: T | (() => T)) => [typeof value === 'function' ? (value as () => T)() : value, () => {}],
    useEffect() {},
    useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
    useLayoutEffect(make: () => void | (() => void), deps: readonly unknown[]) {
      const i = cursor;
      const cleanup = useMemo(make, deps);
      if (typeof cleanup === 'function') slots[i].cleanup = cleanup;
    },
  };
  const globalKey = '__batch2ReverseHooks';
  setGlobal(t, globalKey, hooks);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier !== 'react' || !context.parentURL?.includes('useWorkspaceExecution.ts')) return next(specifier, context);
      const source = Object.keys(hooks).map((key) => `export const ${key} = globalThis.${globalKey}.${key};`).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
  });
  t.after(() => hook.deregister());

  const { useWorkspaceExecution } = await import('../../src/app/hooks/useWorkspaceExecution');
  const a = savePersonalCase({ name: '命主 A', year: '1990', month: '5', day: '15' });
  const b = savePersonalCase({ name: '命主 B', year: '2000', month: '6', day: '21' });
  const routes: string[] = [];
  const generation = createAsyncGeneration();
  let context = { person: { ...a, day: '16' }, role: 'self' as const } as { person: typeof a; role: 'self' } | null;
  const form = (seededPerson: typeof a) => {
    cursor = 0;
    return useWorkspaceExecution(
      { resultOpenGeneration: generation }, { personalCases: [], setStoreRevision() {} },
      { routeStateRef: { current: { activeRoute: 'time-reverse' } }, navigateToRoute: (route: string) => routes.push(route) } as never,
      { isCompatibilityMode: false, preferredPersonalChartTab: 'bazi' } as never, {} as never,
      { timeReverseContext: context, setTimeReverseContext: (next: typeof context) => { context = next; } } as never,
      { seededPerson, setEphemeralSelfSeed() {} },
    );
  };
  const notices: string[] = [];
  window.addEventListener('mingyu:toast', (event) => notices.push((event as CustomEvent).detail.message));

  setActiveCaseId(a.id);
  const old = form(a);
  assert.equal(old.timeReverseTarget.person.day, '16');
  const known = createEmptyTimeReverseDraft(old.timeReverseTarget.person).known;
  const result = await computeTimeReverseCandidates(known);
  assert.equal(result?.targetCaseId, a.id);
  assert.ok(result!.candidates.length);
  assert.ok(result!.candidates.every((candidate) => candidate.targetCaseId === a.id && candidate.targetCaseUpdatedAt === a.updatedAt));
  const controller = new AbortController();
  const cancelled = computeTimeReverseCandidates(known, controller.signal);
  controller.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
  const temporary = createEmptyTimeReverseDraft().known;
  assert.equal(temporary.targetCaseId, null);
  assert.equal(temporary.targetCaseUpdatedAt, null);

  setActiveCaseId(b.id);
  const current = form(b);
  assert.equal(context, null);
  assert.equal(current.timeReverseTarget.person.day, '21');
  await current.handleApplyShichenFromReverse(3, known, false);
  await old.handleApplyShichenFromReverse(3, known, false);
  assert.equal(getPersonalCaseById(b.id)?.day, '21');
  assert.equal(getPersonalCaseById(a.id)?.day, '15');

  pause = true;
  const bDraft = createEmptyTimeReverseDraft(b).known;
  const pending = current.handleApplyShichenFromReverse(3, bDraft, false);
  await lockEntered.promise;
  const edited = savePersonalCase({ year: '2001' }, b.id);
  releaseLock.resolve();
  await pending;
  assert.equal(getPersonalCaseById(b.id)?.updatedAt, edited.updatedAt);
  assert.equal(getPersonalCaseById(b.id)?.year, '2001');
  assert.deepEqual(routes, []);
  assert.equal(notices.filter((notice) => /版本已变更/.test(notice)).length, 3);

  pause = false;
  await form(edited).handleApplyShichenFromReverse(3, createEmptyTimeReverseDraft(edited).known, false);
  assert.equal(getPersonalCaseById(b.id)?.timeIndex, 3);
  assert.deepEqual(routes, ['chart-input']);

  setActiveCaseId(null);
  const temp = saveTemporaryCase({ year: '1988' });
  const tempForm = form(temp);
  const newerTemp = saveTemporaryCase({ year: '1989' });
  await tempForm.handleApplyShichenFromReverse(4, createEmptyTimeReverseDraft(temp).known, false);
  assert.equal(loadTemporaryCase().updatedAt, newerTemp.updatedAt);
  assert.equal(loadTemporaryCase().year, '1989');
  assert.equal(notices.filter((notice) => /版本已变更/.test(notice)).length, 4);
});

test('Markdown 对宽表、长表、累计节点和嵌套深度降级为有限纯文本', (t) => {
  class Element {
    children: Element[] = [];
    textContent = '';
    className = '';
    constructor(readonly tag: string) {}
    append(...children: Element[]) { this.children.push(...children); }
  }
  let created = 0;
  const element = (tag: string) => { created++; return new Element(tag); };
  setGlobal(t, 'document', {
    createElement: element,
    createTextNode: (value: string) => Object.assign(element('#text'), { textContent: value }),
  });
  const table = (columns: number, rows: number) =>
    [`|${'头|'.repeat(columns)}`, `|${'--|'.repeat(columns)}`, ...Array(rows).fill('|甲|')].join('\n');
  const oversized = [
    table(1000, 1000),
    table(2, 401),
    table(40, 110),
    '**粗体**\n\n'.repeat(2000),
    `${'> '.repeat(13)}深层引用`,
  ];
  assert.ok(oversized[0].length < 10_000);
  for (const markdown of oversized) {
    const host = new Element('div');
    created = 0;
    renderMarkdownContent(host as never, markdown);
    assert.deepEqual(host.children.map((node) => node.tag), ['pre']);
    assert.match(host.children[0].textContent, /渲染上限.*纯文本/);
    assert.ok(host.children[0].textContent.length <= 4040);
    assert.ok(created <= 4001);
  }
  const host = new Element('div');
  renderMarkdownContent(host as never, table(2, 2));
  assert.equal(host.children[0].className, 'markdown-table-wrap');
});

const origin = 'https://mingyu.example';

function memoryCaches(beforePut?: (url: string) => Promise<void>) {
  const stores = new Map<string, Map<string, Response>>();
  const key = (input: string | { url: string }) => new URL(typeof input === 'string' ? input : input.url, origin).href;
  const storage = {
    keys: async () => [...stores.keys()],
    has: async (name: string) => stores.has(name),
    delete: async (name: string) => stores.delete(name),
    async open(name: string) {
      const bucket = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, bucket);
      return {
        keys: async () => [...bucket.keys()].map((url) => new Request(url)),
        match: async (input: string | Request) => bucket.get(key(input))?.clone(),
        delete: async (input: string | Request) => bucket.delete(key(input)),
        async put(input: string | Request, response: Response) {
          const url = key(input);
          await beforePut?.(url);
          bucket.set(url, response.clone());
        },
      };
    },
  };
  return storage as unknown as CacheStorage;
}

const periodModel = { coarse: 0, node: Buffer.alloc(15).toString('base64'), stations: '', ingresses: '' };
const qizheng = { years: { 2026: { start: 0, end: 1, planets: Buffer.alloc(72).toString('base64'), true: periodModel, mean: periodModel } } };
const asteroid = { jd0: 2451545, seg_days: 4, segments: [[[1], [2], [3]]] };
const characterIndex = { glyphs: { 一: 0 }, records: [['一', '一', '一', 1, null, null, null, null, null, null, null, null, true]] };
const fixtures = [
  ['/qizheng-period-data/v/shard.json', { years: { 2026: { start: 0, end: 1, planets: 'AA==' } } }, qizheng],
  ['/asteroid-data/v/ceres.json', { ...asteroid, segments: [[['bad'], [2], [3]]] }, asteroid],
  ['/character-data/v/definitions-01.json', { 1: 5 }, { 1: '字义' }],
  ['/character-data/v/index.json', { ...characterIndex, glyphs: { 一: 10 } }, characterIndex],
  ['/character-data/v/search-order.json', [-1], [0]],
] as const;

test('消费端只在分片格式无效时绕缓存重取一次，合法分片进入内存缓存', async (t) => {
  const calls = new Map<string, Array<RequestCache | undefined>>();
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const name = url.split('/').at(-1)!;
    const requests = calls.get(name) ?? [];
    calls.set(name, requests);
    requests.push(init?.cache);
    if (name === 'invalid.json') return Response.json({ years: {} });
    const data = fixtures.find(([path]) => path.endsWith('/' + name))!;
    const [, invalid, valid] = data;
    return Response.json(init?.cache === 'reload' ? valid : name === 'search-order.json' ? [99] : invalid);
  });
  assert.deepEqual(await browserQizhengPeriodDataset('shard'), qizheng);
  assert.deepEqual(await browserQizhengPeriodDataset('shard'), qizheng);
  assert.deepEqual(await browserAsteroidData('ceres'), asteroid);
  assert.deepEqual(await browserCharacterShard('definitions', 1), { 1: '字义' });
  assert.deepEqual(await browserCharacterIndex(), { index: characterIndex, searchOrder: [0] });
  await assert.rejects(browserQizhengPeriodDataset('invalid'), /格式无效/);
  assert.equal(calls.size, 6);
  for (const requests of calls.values()) assert.deepEqual(requests, [undefined, 'reload']);
});

const imagePath = '/divination-themes/batch/logo.webp';
const imageHash = createHash('sha256').update('asset').digest('hex');
const packageId = 'theme:batch';
const manifest = { version: 1, packages: { [packageId]: {
  fingerprint: imageHash, files: [{ path: imagePath, hash: imageHash, bytes: 5 }],
} } };
const assetResponse = () => new Response('asset', { headers: { 'content-type': 'image/webp' } });

test('远程资源超限即时取消流，清单限制文件数和资源包总字节', async () => {
  const excess = (chunks: number[], type: string) => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) { const size = chunks.shift(); if (size) controller.enqueue(new Uint8Array(size)); },
      cancel() { cancelled = true; },
    });
    return { response: new Response(stream, { headers: { 'content-type': type } }), cancelled: () => cancelled };
  };
  const largeManifest = excess([1024 * 1024, 1], 'application/json');
  await assert.rejects(loadAssetManifest({ origin: 'https://large-manifest.example', fetcher: async () => largeManifest.response }), /字节上限/);
  assert.ok(largeManifest.cancelled());

  const largeAsset = excess([3, 3], 'image/webp');
  const cacheStorage = memoryCaches();
  await assert.rejects(ensureAssetPackage(packageId, {
    origin: 'https://large-asset.example', cacheStorage,
    fetcher: async (input) => String(input).endsWith('manifest.json') ? Response.json(manifest) : largeAsset.response,
  }), /字节上限/);
  assert.ok(largeAsset.cancelled());
  assert.equal((await (await cacheStorage.open(ASSET_CACHE_NAME)).keys()).length, 0);

  const oversized = (count: number, bytes: number) => ({ version: 1, packages: { [packageId]: {
    fingerprint: imageHash, files: Array.from({ length: count }, (_, n) => ({
      path: `/divination-themes/batch/cards/tarot/${n}.webp`, hash: imageHash, bytes,
    })),
  } } });
  assert.equal(validateRemoteAssetManifest(oversized(1, 8 * 1024 * 1024 + 1)), null);
  assert.equal(validateRemoteAssetManifest(oversized(17, 8 * 1024 * 1024)), null);
  assert.equal(validateRemoteAssetManifest(oversized(1025, 1)), null);
});

test('删除使尚在拉取的预热过期，清理等待已经提交的 put 并拒绝期间新任务', async () => {
  const cdn = 'https://eviction.example';
  const fetchStarted = Promise.withResolvers<void>();
  const lateFetch = Promise.withResolvers<Response>();
  const putStarted = Promise.withResolvers<void>();
  const releasePut = Promise.withResolvers<void>();
  let puts = 0;
  const cacheStorage = memoryCaches(async (url) => {
    if (!url.includes(imagePath)) return;
    puts++;
    if (puts === 1) {
      putStarted.resolve();
      await releasePut.promise;
    }
  });
  const fetcher: typeof fetch = async (input) => {
    if (String(input).endsWith('manifest.json')) return Response.json(manifest);
    fetchStarted.resolve();
    return lateFetch.promise; // Deliberately ignore AbortSignal.
  };
  const options = { origin: cdn, cacheStorage, fetcher };
  const warming = warmAssetPackageInBackground(packageId, options);
  await fetchStarted.promise;
  assert.equal(await deleteCachedPackage(packageId, options), 0);
  lateFetch.resolve(assetResponse());
  await warming;
  assert.equal(puts, 0);

  const downloading = ensureAssetPackage(packageId, { ...options, fetcher: async () => assetResponse() });
  const rejectedDownload = assert.rejects(downloading, { name: 'AbortError' });
  await putStarted.promise;
  const clearing = clearAllCachedPackages({ cacheStorage });
  await assert.rejects(ensureAssetPackage(packageId, options), { name: 'AbortError' });
  await warmAssetPackageInBackground(packageId, options);
  releasePut.resolve();
  await rejectedDownload;
  assert.equal(await clearing, true);
  assert.equal((await (await cacheStorage.open(ASSET_CACHE_NAME)).keys()).length, 0);
  assert.equal((await ensureAssetPackage(packageId, { ...options, fetcher: async () => assetResponse() })).downloaded, 1);
});

test('错误术数链接保留同 ID 的原盘快照，历史确实消失后才清理', async (t) => {
  const localStorage = storage();
  const sessionStorage = storage();
  setGlobal(t, 'localStorage', localStorage);
  setGlobal(t, 'sessionStorage', sessionStorage);
  setGlobal(t, 'indexedDB', undefined);
  setGlobal(t, 'window', { sessionStorage, history: { state: { mingyuResultEntryId: 'entry' } } });
  const ref = '?mode=divination&record=batch-record';
  const prefs = { defaultChartFeature: 'bazi', defaultDivinationFeature: 'liuyao' } as const;
  const correct = parseWorkspaceLocation('/result/meihua', ref, prefs);
  const wrong = parseWorkspaceLocation('/result/liuyao', ref, prefs);
  const version = '2026-01-01T00:00:00.000Z';
  localStorage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify([{
    id: 'batch-record', method: 'meihua', question: '原问题', createdAt: version, updatedAt: version, inputJson: '{}',
  }]));
  saveResultSnapshot({
    entryId: 'entry', url: correct.canonicalPath, mode: 'divination', activeMethod: 'meihua',
    featureId: 'meihua', domainHint: 'divination', recordId: 'batch-record', recordUpdatedAt: version,
    initialResult: { data: { source: '原盘' } }, viewState: { promptMode: 'same' } as never,
  });
  const original = loadResultSnapshot('entry');
  assert.ok(original);
  const opened: unknown[] = [];
  const deps: Parameters<typeof restoreResultFromLocationAction>[0] = {
    activeResultMetaRef: { current: { mode: 'divination', featureId: 'meihua', domainHint: 'divination' } },
    isCurrent: () => true, setCompatibilityMethod() {}, setPreferredPersonalChartTab() {},
    navigateToRoute() { opened.push('fallback'); },
    async openResult(ctx) { opened.push(ctx.initialResult); },
  };
  await restoreResultFromLocationAction(deps, wrong);
  assert.deepEqual(opened, ['fallback']);
  assert.deepEqual(loadResultSnapshot('entry'), original);
  await restoreResultFromLocationAction(deps, correct);
  assert.deepEqual(opened[1], original.initialResult);
  localStorage.setItem(DIVINATION_RECORDS_STORAGE_KEY, '{unreadable');
  await restoreResultFromLocationAction(deps, wrong);
  assert.deepEqual(loadResultSnapshot('entry'), original);
  localStorage.removeItem(DIVINATION_RECORDS_STORAGE_KEY);
  await restoreResultFromLocationAction(deps, wrong);
  assert.equal(loadResultSnapshot('entry'), null);
});
