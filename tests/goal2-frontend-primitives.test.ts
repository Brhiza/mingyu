import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import { checkResultPageClosure, resolveDynamicManifestEntry } from '../scripts/check-worker-profile.mjs';
import { restoreResultFromLocationAction } from '../src/app/workspace-result-restore';
import { bindEdgeSwipeBack } from '../src/app/hooks/useEdgeSwipeBack';
import { createAsyncGeneration } from '../src/lib/async-generation';
import { fetchOfflineManifest } from '../src/lib/pwa';
import { getSkinCardBackUrl, getSkinOracleCardUrl, loadAssetManifest, setCustomAssetOriginOverride } from '../src/remote-assets';
import { normalizeCivilClock, normalizeCoordinate, normalizeTimeZone, normalizeYear } from '../src/shared/date-coord-normalize';
import { OFFLINE_CARD_BACKS, isOfflineShellAssetList } from '../src/shared/offline-manifest-rules';
import { createDefaultPersonalCase, importDivinationRecords, loadCompatibilityRecords, upsertCompatibilityRecord } from '../src/v2-ui/cases-store';
import { createBoardDisposer } from '../src/web-boards/disposer';
import { activateBoardModal, el, svgEl } from '../src/web-boards/dom';
import { clearVisualBoard, renderVisualBoard } from '../src/web-boards/index';
import { el as sharedEl, svgEl as sharedSvgEl } from '../src/web-boards/shared';
import { hasReportContent, loadReportDigest } from '../src/web-report';

function setGlobal(t: TestContext, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { value, configurable: true });
  t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : Reflect.deleteProperty(globalThis, key));
}

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
  };
}

function ignoreComponentCss(t: TestContext) {
  const hook = registerHooks({
    load(url, context, nextLoad) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
    },
  });
  t.after(() => hook.deregister());
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('异步代次遇到连续提交、旧清理和外部取消时只接纳当前结果', async () => {
  const generation = createAsyncGeneration();
  const slow = deferred();
  const controller = new AbortController();
  const a = generation.begin(controller);
  const commits: string[] = [];
  const stale = slow.promise.then(() => { if (generation.isCurrent(a)) commits.push('旧结果'); });
  const b = generation.begin();
  assert.equal(controller.signal.aborted, true);
  generation.invalidate(a);
  assert.equal(generation.isCurrent(b), true);
  commits.push('新结果');
  slow.resolve();
  await stale;
  assert.deepEqual(commits, ['新结果']);

  const external = new AbortController();
  const c = generation.begin(external);
  external.abort();
  assert.equal(generation.isCurrent(c), false);
  generation.invalidate();
  assert.equal(generation.isCurrent(b), false);
});

test('盘面 Disposer 在清理前标记取消，重入与重复清理安全', () => {
  const disposer = createBoardDisposer();
  const calls: string[] = [];
  const observer = () => calls.push('断开观察器');
  disposer.add(observer);
  disposer.add(observer);
  disposer.add(() => {
    assert.equal(disposer.signal.aborted, true);
    calls.push('关闭浮层');
    disposer.dispose();
  });
  disposer.dispose();
  disposer.dispose();
  disposer.add(() => calls.push('释放迟到资源'));
  assert.deepEqual(calls, ['关闭浮层', '断开观察器', '释放迟到资源']);
  assert.equal(el, sharedEl);
  assert.equal(svgEl, sharedSvgEl);
});

class ElementStub extends EventTarget {
  childNodes: ElementStub[] = [];
  parentElement: ElementStub | null = null;
  hidden = false;
  inert = false;
  isConnected = true;
  href = '';
  textContent = '';
  append(...children: ElementStub[]) {
    this.childNodes.push(...children);
    for (const child of children) child.parentElement = this;
  }
  get children() { return this.childNodes; }
  replaceChildren(...children: ElementStub[]) {
    this.childNodes = [];
    this.append(...children);
  }
  contains(node: ElementStub): boolean {
    return this === node || this.childNodes.some((child) => child.contains(node));
  }
  remove() {
    if (this.parentElement) this.parentElement.childNodes = this.parentElement.childNodes.filter((child) => child !== this);
  }
  setAttribute() {}
  removeAttribute() {}
  focus() {}
}

const element = (value: ElementStub) => value as unknown as HTMLElement;

test('盘面 CSS 失败后重新发起请求，旧异步盘面无法覆盖当前 DOM', async (t) => {
  const modules: Record<string, string> = {
    './boards-common.css?url': 'export default "/assets/test-boards.css"',
    './fortune-board': 'export function renderFortuneBoard(host, data) { host.textContent = data.label; return true; }',
    './classics-card': 'export async function buildBoardClassicsTrigger(_method, data) { await globalThis.b4WaitForClassics(data.label); }',
  };
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      const mock = modules[specifier];
      return mock ? { url: 'data:text/javascript,' + encodeURIComponent(mock), shortCircuit: true } : nextResolve(specifier, context);
    },
  });
  t.after(() => hook.deregister());
  const head = new ElementStub();
  const requests: string[] = [];
  const makeElement = (tag: string) => {
    const node = new ElementStub();
    if (tag === 'link') {
      Object.defineProperty(node, 'href', { set(href: string) {
        requests.push(href);
        const type = requests.length === 1 ? 'error' : 'load';
        queueMicrotask(() => node.dispatchEvent(new Event(type)));
      } });
    }
    return node;
  };
  setGlobal(t, 'document', { head, querySelector: () => null, createElement: makeElement });
  const oldReachedClassics = deferred();
  const oldClassics = deferred();
  setGlobal(t, 'b4WaitForClassics', (label: string) => {
    if (label !== '旧盘') return;
    oldReachedClassics.resolve();
    return oldClassics.promise;
  });

  const host = element(new ElementStub());
  assert.equal(await renderVisualBoard(host, 'fortune', { label: '失败' }), false);
  assert.equal(head.children.length, 0);
  const owner = createAsyncGeneration();
  const old = owner.begin(new AbortController());
  const pending = renderVisualBoard(host, 'fortune', { label: '旧盘' }, () => owner.isCurrent(old), old.signal);
  await oldReachedClassics.promise;
  owner.invalidate();
  assert.equal(await renderVisualBoard(host, 'fortune', { label: '新盘' }), true);
  oldClassics.resolve();
  assert.equal(await pending, false);
  assert.equal(host.childNodes[0]?.textContent, '新盘');
  assert.deepEqual(requests, ['/assets/test-boards.css', '/assets/test-boards.css']);
  clearVisualBoard(host);
  assert.equal(host.hidden, true);
  assert.equal(host.childNodes.length, 0);
});

test('公历范围分域校验，零度坐标和 UTC 零偏移有效', () => {
  for (const [domain, min, max] of [['residential', 1864, 2100], ['birth', 1900, 2100], ['solar-term', 1900, 2199]] as const) {
    assert.equal(normalizeYear(String(min), domain), min);
    assert.equal(normalizeYear(max, domain), max);
    assert.equal(normalizeYear(min - 1, domain), undefined);
    assert.equal(normalizeYear(max + 1, domain), undefined);
    assert.equal(normalizeYear(`${min}年`, domain), undefined);
  }
  assert.equal(normalizeCoordinate('0', 'latitude'), 0);
  assert.equal(normalizeCoordinate(0, 'longitude'), 0);
  assert.equal(normalizeCoordinate(' ', 'latitude'), undefined);
  assert.equal(normalizeCoordinate(91, 'latitude'), undefined);
  assert.equal(normalizeCoordinate(Infinity, 'longitude'), undefined);
  assert.deepEqual(normalizeTimeZone({ timezone: 0 }), { timezone: 0 });
  assert.deepEqual(normalizeTimeZone({ timeZoneId: 'America/New_York', timezone: 8 }), { timeZoneId: 'America/New_York' });
  assert.equal(normalizeCivilClock('2023-02-29', '09:20'), undefined);
  assert.equal(normalizeCivilClock('2024-02-29', '24:00'), undefined);
  assert.deepEqual(normalizeCivilClock('2024-02-29', '09:20'), { year: 2024, month: 2, day: 29, hour: 9, minute: 20, second: 0 });
});

test('历法面板拒绝 1899，并将观测地的时间制交给实际历法引擎', async (t) => {
  ignoreComponentCss(t);
  const { buildAstroCalendarPayload } = await import('../src/app/components/culture/AstroCalendarPanel');
  const { calendarTool } = await import('../src/systems/calendar-tool');
  const ny = { displayName: '纽约', latitude: 40.71, longitude: -74.01, timeZoneId: 'America/New_York' };
  assert.equal(buildAstroCalendarPayload('solar-term', '2026-07-01', '1899', '12:00', ny), undefined);
  for (const kind of ['true-solar', 'solar-illumination'] as const) {
    for (const [date, offset] of [['2026-01-01', -5], ['2026-07-01', -4]] as const) {
      const payload = buildAstroCalendarPayload(kind, date, '', '12:00', ny);
      assert.ok(payload);
      const { data } = await calendarTool(payload as Parameters<typeof calendarTool>[0]);
      assert.ok('timezone' in data.result);
      assert.equal(data.result.timezone, offset);
    }
  }
  const zero = { displayName: '本初子午线', latitude: 0, longitude: 0, timezone: 0 };
  const payload = buildAstroCalendarPayload('solar-illumination', '2026-01-01', '', '12:00', zero);
  assert.deepEqual(payload?.calendar, {
    kind: 'solar-illumination', longitude: 0, latitude: 0,
    time: { year: 2026, month: 1, day: 1, hour: 12, minute: 0, second: 0, timezone: 0 },
  });
});

test('备份补盘比较结构化核心输入和身份字段，保留本地记录', async () => {
  const storage = memoryStorage();
  const key = 'mingyu.v2.history.records';
  const original = { data: { cards: [1, 2, 3] } };
  const row = { id: 'one', method: 'tarot', question: '问题', caseId: 'A', inputJson: '{"options":{"count":3,"cards":[1,2,3]},"spread":"three"}' };
  storage.setItem(key, JSON.stringify([row]));
  for (const different of [
    { question: '另一个问题' }, { method: 'liuyao' }, { caseId: 'B' },
    { inputJson: '{"options":{"count":3,"cards":[3,2,1]},"spread":"three"}' }, { inputJson: '{}' },
  ]) {
    assert.deepEqual(await importDivinationRecords([{ ...row, ...different, result: original }], storage), {
      added: 0, conflicts: 1, failed: false,
    });
    assert.deepEqual(JSON.parse(storage.getItem(key)!), [row]);
  }
  assert.deepEqual(await importDivinationRecords([{
    ...row, question: ' 问题 ', inputJson: '{"spread":"three","options":{"cards":[1,2,3],"count":3}}', result: original,
  }], storage), { added: 1, conflicts: 0, failed: false });
  assert.deepEqual(JSON.parse(storage.getItem(key)!)[0].result, original);
});

test('合盘按双方地点及时制查重，匹配旧记录时继续使用它的 ID', (t) => {
  const storage = memoryStorage();
  setGlobal(t, 'localStorage', storage);
  const first = createDefaultPersonalCase({ name: '甲', longitude: 0, latitude: 0, timezone: 0 });
  const second = createDefaultPersonalCase({ name: '乙', longitude: 116.4, latitude: 39.9, timezone: 8 });
  const baseline = upsertCompatibilityRecord(first, second);
  storage.setItem('mingyu.v2.compatibility.records', JSON.stringify([{ ...baseline, id: '旧合盘' }]));
  assert.equal(upsertCompatibilityRecord(first, second).id, '旧合盘');
  const variants = [
    upsertCompatibilityRecord({ ...first, longitude: 1 }, second),
    upsertCompatibilityRecord({ ...first, timezone: 1 }, second),
    upsertCompatibilityRecord(first, { ...second, latitude: 40 }),
    upsertCompatibilityRecord(first, { ...second, timeZoneId: 'Asia/Shanghai' }),
    upsertCompatibilityRecord(first, { ...second, useTrueSolarTime: true }),
  ];
  assert.equal(new Set(variants.map(({ id }) => id)).size, variants.length);
  assert.equal(loadCompatibilityRecords().length, variants.length + 1);
});

test('过期恢复任务与术式不一致的历史链接均不会打开原盘', async (t) => {
  const storage = memoryStorage();
  setGlobal(t, 'localStorage', storage);
  const result = { data: { cards: [1, 2, 3] } };
  storage.setItem('mingyu.v2.history.records', JSON.stringify([{
    id: 'record', method: 'tarot', question: '问题', inputJson: '{"spread":"three"}', result,
  }]));
  const visited: string[] = [];
  const generation = createAsyncGeneration();
  const makeDeps = (token: ReturnType<typeof generation.begin>) => ({
    activeResultMetaRef: { current: { mode: 'divination' as const, featureId: 'tarot', domainHint: 'divination' as const } },
    setCompatibilityMethod() {},
    setPreferredPersonalChartTab() {},
    isCurrent: () => generation.isCurrent(token),
    openResult: async (ctx: { activeMethod: string }, commit: () => void) => { commit(); visited.push(ctx.activeMethod); },
    navigateToRoute: () => { visited.push('fallback'); },
  });
  const parsed = {
    route: 'result', domainHint: 'divination', featureId: 'tarot', method: 'tarot',
    canonicalPath: '/result', resultRef: { mode: 'divination', recordId: 'record' },
  } as const;
  const stale = restoreResultFromLocationAction(makeDeps(generation.begin()), parsed);
  generation.invalidate();
  await stale;
  assert.deepEqual(visited, []);
  await restoreResultFromLocationAction(makeDeps(generation.begin()), { ...parsed, method: 'liuyao' });
  await restoreResultFromLocationAction(makeDeps(generation.begin()), parsed);
  assert.deepEqual(visited, ['fallback', 'tarot']);
});

test('结果页门禁定位匿名打包的动态入口，并拒绝缺失入口和传递重依赖', async () => {
  const root = '_result-page-abc.js';
  const digest = '_situation-digest-xyz.js';
  const intermediate = '_web-report-abc.js';
  const manifest = {
    [root]: { isDynamicEntry: true, name: 'result-page', file: 'assets/result-page-abc.js', imports: [intermediate] },
    [intermediate]: { file: 'assets/web-report-abc.js', dynamicImports: [digest] },
    [digest]: { isDynamicEntry: true, name: 'situation-digest', file: 'assets/situation-digest-xyz.js' },
  };
  assert.equal(resolveDynamicManifestEntry(manifest, 'src/v2-ui/result-page.ts'), root);
  assert.doesNotThrow(() => checkResultPageClosure(manifest));
  assert.throws(() => checkResultPageClosure({ ...manifest, [intermediate]: { ...manifest[intermediate], imports: [digest] } }), /situation-digest/);
  assert.throws(() => checkResultPageClosure({ [root]: manifest[root] }), /缺少静态依赖/);
  assert.throws(() => checkResultPageClosure({ [digest]: manifest[digest] }), /唯一动态入口/);
  const report = { data: { chart: { strength: { status: '身旺' } } } };
  assert.equal(hasReportContent(report), false);
  const digestLines = await loadReportDigest(report, 'bazi', '');
  assert.ok(digestLines.some((line) => line.includes('身旺')));
  assert.equal(hasReportContent(report, { digestLines }), true);
});

test('首轮空闲预热保留表单壳，牌桌和结果页靠显式导航触发', () => {
  const scheduler = source('src/app/preload-scheduler.ts');
  const idle = scheduler.slice(scheduler.indexOf('export function schedulePostMountIdlePrefetch'));
  assert.match(idle, /DivinationInputView/);
  assert.doesNotMatch(idle, /DivinationFormPanel|CardDrawStudio|preloadResultController|v2-ui\/result-page/);
  assert.match(scheduler, /export function preloadChartExecution[\s\S]*?preloadResultController\(method\)/);
  assert.match(source('src/app/components/divination/DivinationMethodRenderer.tsx'), /<CardDrawStudio/);
});

const shellAssets = ['/assets/index-unit.js', '/assets/index-unit.css', '/assets/vendor-unit.js'];
const coreAssets = [...shellAssets, ...OFFLINE_CARD_BACKS].map((url) => ({ url, bytes: 1 }));

test('离线清单拒绝空核心、重复 URL、缺少入口样式或缺少任一核心资源', async () => {
  const manifest = { version: 'abcd1234', coreAssets, shellAssets, characterAssets: [] };
  const fetchManifest = (data: unknown) => fetchOfflineManifest(async () => Response.json(data));
  assert.ok(await fetchManifest(manifest));
  assert.equal(isOfflineShellAssetList([]), false);
  assert.equal(isOfflineShellAssetList(shellAssets.slice(1)), false);
  assert.equal(isOfflineShellAssetList(shellAssets.filter((url) => !url.endsWith('.css'))), false);
  for (const bad of [
    { coreAssets: [] }, { coreAssets: [...coreAssets, coreAssets[0]] },
    { shellAssets: [] }, { shellAssets: [...shellAssets, shellAssets[0]] },
    ...coreAssets.map(({ url }) => ({ coreAssets: coreAssets.filter((item) => item.url !== url) })),
  ]) {
    assert.equal(await fetchManifest({ ...manifest, ...bad }), null);
  }
});

test('SW 离线握手验证当前壳文件 MIME，支持从当前运行缓存补齐分片', async () => {
  const listeners = new Map<string, (event: unknown) => void>();
  const buckets = new Map<string, Map<string, Response>>();
  const cache = (kind: string) => {
    const name = `mingyu-v2-${kind}-abcd1234`;
    if (!buckets.has(name)) buckets.set(name, new Map());
    return buckets.get(name)!;
  };
  runInNewContext(source('public/sw.js')
    .replace('__MINGYU_SW_VERSION__', 'abcd1234')
    .replace("'__MINGYU_PRECACHE_ASSETS__'", JSON.stringify(shellAssets)), {
    self: { addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener) },
    caches: { open: async (name: string) => ({ match: async (url: string) => buckets.get(name)?.get(url) }) },
  });
  const check = async () => {
    let work: Promise<void> | undefined;
    let result: { version: string; shell: boolean } | undefined;
    listeners.get('message')!({
      data: { type: 'CHECK_OFFLINE_SHELL' },
      ports: [{ postMessage: (value: typeof result) => { result = value; } }],
      waitUntil: (promise: Promise<void>) => { work = promise; },
    });
    await work;
    assert.equal(result?.version, 'abcd1234');
    return result?.shell;
  };
  const response = (mime: string, value = 'valid') => new Response(value, { headers: { 'content-type': mime } });
  const staticCache = cache('static');
  staticCache.set('/index.html', response('text/html', '<div id="v2-workspace-root"></div><script type="module" src="/assets/index-unit.js"></script>'));
  assert.equal(await check(), false);
  for (const url of ['favicon', 'apple-touch-icon', 'pwa-192x192', 'pwa-512x512', 'pwa-maskable-192x192', 'pwa-maskable-512x512']) {
    staticCache.set(`/${url}.png`, response('image/png'));
  }
  staticCache.set('/theme-init.js', response('text/javascript'));
  staticCache.set('/manifest.webmanifest', response('application/manifest+json'));
  staticCache.set(shellAssets[0], response('text/javascript'));
  cache('runtime').set(shellAssets[2], response('text/javascript'));
  staticCache.set(shellAssets[1], response('text/html'));
  assert.equal(await check(), false);
  cache('runtime').set(shellAssets[1], response('text/css'));
  assert.equal(await check(), true);
});

test('净构建复制源码迁移模块，住宅工作台继续使用有效年份校验', () => {
  const cleanBuild = source('scripts/check-clean-build.mjs');
  assert.match(cleanBuild, /await cp\(join\(root, file\), join\(temporary, file\), \{ recursive: true \}\)/);
  assert.match(source('src/web.ts'), /v2-ui\/legacy-migration/);
  assert.throws(() => source('src/app/components/divination/ResidentialForm.tsx'), { code: 'ENOENT' });
  assert.doesNotMatch(source('src/styles/divination-studio.css'), /manual-orientation-switch|fengshui-compass-workbench|fengshui-xuan-row/);
  assert.match(source('src/app/components/fengshui/FengShuiWorkbench.tsx'), /parseHouseYear\(draft\)/);
});

test('侧滑先关闭盘面浮层，再次侧滑才导航，卸载后移除监听', (t) => {
  const body = new ElementStub();
  const owner = new ElementStub();
  const overlay = new ElementStub();
  body.append(owner, overlay);
  const doc = Object.assign(new EventTarget(), { body, querySelector: () => null });
  Object.assign(body, { classList: { contains: () => false } });
  const host = Object.assign(new EventTarget(), { innerWidth: 400, document: doc });
  setGlobal(t, 'document', doc);
  setGlobal(t, 'HTMLElement', ElementStub);
  let closed = 0;
  activateBoardModal(element(owner), element(overlay), element(overlay), element(overlay), () => { closed++; });
  let navigated = 0;
  const unbind = bindEdgeSwipeBack(host as unknown as Window, () => {}, () => { navigated++; });
  const swipe = () => {
    host.dispatchEvent(Object.assign(new Event('touchstart'), { touches: [{ clientX: 3, clientY: 40 }] }));
    host.dispatchEvent(Object.assign(new Event('touchmove'), { touches: [{ clientX: 92, clientY: 40 }] }));
    host.dispatchEvent(new Event('touchend'));
  };
  swipe();
  assert.equal(closed, 1);
  assert.equal(navigated, 0);
  swipe();
  assert.equal(navigated, 1);
  unbind();
  swipe();
  assert.equal(navigated, 1);
});

test('同一神谕皮肤的远程清单刷新也会重新读取资源', async (t) => {
  ignoreComponentCss(t);
  const { subscribeOracleSkinAssets } = await import('../src/app/components/divination/ShiyueOraclePanel');
  const worker = Object.assign(new EventTarget(), { controller: {} });
  const host = Object.assign(new EventTarget(), { navigator: { serviceWorker: worker } });
  setGlobal(t, 'navigator', host.navigator);
  setGlobal(t, 'window', host);
  setCustomAssetOriginOverride('https://assets.example.test');
  t.after(() => setCustomAssetOriginOverride(null));
  const ids = ['a'.repeat(20), 'b'.repeat(20)];
  const skinId = 'unit-skin';
  const paths = [
    `/divination-themes/${skinId}/cards/oracle/01.webp`,
    `/divination-themes/${skinId}/cards/tarot/back.webp`,
  ];
  const resolved: Array<Array<string | null>> = [];
  const unsubscribe = subscribeOracleSkinAssets(host as unknown as Window, () => {
    resolved.push([getSkinOracleCardUrl(skinId, 1), getSkinCardBackUrl(skinId)]);
  });
  for (const hash of ids) {
    await loadAssetManifest({
      forceRefresh: true,
      fetcher: async () => Response.json({
        version: 1,
        packages: { [`theme:${skinId}`]: { fingerprint: hash, files: paths.map((path) => ({ path, hash, bytes: 1 })) } },
      }),
    });
  }
  worker.dispatchEvent(new Event('controllerchange'));
  unsubscribe();
  host.dispatchEvent(new Event('mingyu:remote-skins-loaded'));
  assert.deepEqual(resolved.map((urls) => urls.map((url) => decodeURIComponent(url ?? '').split('asset=').at(-1))), [
    [ids[0], ids[0]], [ids[1], ids[1]], [ids[1], ids[1]],
  ]);
});
