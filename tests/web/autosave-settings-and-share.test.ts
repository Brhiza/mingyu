import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { setGlobal } from '../fixtures/board-dom';

function mockImports(t: TestContext, modules: Record<string, Record<string, object>>) {
  const key = 'batch12-imports';
  setGlobal(t, key, modules);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      const file = context.parentURL?.split('?')[0].split('/').at(-1) ?? '';
      const replacement = modules[file]?.[specifier];
      if (!replacement) return next(specifier, context);
      const path = [key, file, specifier].map((part) => '[' + JSON.stringify(part) + ']').join('');
      const source = Object.keys(replacement).map((name) => 'export const ' + name + ' = globalThis' + path + '.' + name).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
    load(url, context, next) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context);
    },
  });
  t.after(() => hook.deregister());
}

function hookRenderer(t: TestContext) {
  let cursor = 0;
  const slots: unknown[] = [];
  const effects: Array<() => void> = [];
  const cleanups = new Map<number, () => void>();
  const remember = <T>(slot: number, make: () => T): T => {
    if (!(slot in slots)) slots[slot] = make();
    return slots[slot] as T;
  };
  const useMemo = <T>(make: () => T, deps?: readonly unknown[]): T => {
    const slot = cursor++;
    const old = slots[slot] as { deps?: readonly unknown[]; value: T } | undefined;
    if (deps && old?.deps?.length === deps.length && deps.every((dep, i) => Object.is(dep, old.deps?.[i]))) return old.value;
    const value = make();
    slots[slot] = { deps, value };
    return value;
  };
  const useEffect = (effect: () => void | (() => void), deps?: readonly unknown[]) => {
    const slot = cursor++;
    useMemo(() => effects.push(() => {
      cleanups.get(slot)?.();
      const cleanup = effect();
      if (cleanup) cleanups.set(slot, cleanup);
      else cleanups.delete(slot);
    }), deps);
  };
  const hooks = {
    useMemo, useEffect, useLayoutEffect: useEffect,
    useCallback: <T>(fn: T, deps: readonly unknown[]) => useMemo(() => fn, deps),
    useRef: <T>(current: T) => remember(cursor++, () => ({ current })),
    useId: () => 'id-' + cursor++,
    useState<T>(init: T | (() => T)) {
      const slot = cursor++;
      return [remember(slot, () => typeof init === 'function' ? (init as () => T)() : init),
        (next: T | ((prev: T) => T)) => {
          slots[slot] = typeof next === 'function' ? (next as (prev: T) => T)(slots[slot] as T) : next;
        }];
    },
  };
  t.after(() => { for (const cleanup of cleanups.values()) cleanup(); });
  return {
    hooks,
    render<T>(render: () => T) {
      cursor = 0;
      const tree = render();
      for (const effect of effects.splice(0)) effect();
      return tree;
    },
  };
}

function findProps(tree: unknown, match: (props: Record<string, unknown>) => boolean): Record<string, unknown> | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const hit = findProps(child, match);
      if (hit) return hit;
    }
  } else if (tree && typeof tree === 'object' && 'props' in tree) {
    const props = tree.props as Record<string, unknown>;
    return match(props) ? props : findProps(props.children, match);
  }
}

function hasText(tree: unknown, text: string): boolean {
  if (typeof tree === 'string') return tree.includes(text);
  if (Array.isArray(tree)) return tree.some((child) => hasText(child, text));
  return Boolean(tree && typeof tree === 'object' && 'props' in tree &&
    hasText((tree.props as Record<string, unknown>).children, text));
}

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
    clear: () => data.clear(),
  };
}

function memoryCaches(): CacheStorage {
  const buckets = new Map<string, Map<string, Response>>();
  const key = (value: RequestInfo | URL) => value instanceof Request ? value.url : String(value);
  return {
    async open(name: string) {
      const bucket = buckets.get(name) ?? new Map<string, Response>();
      buckets.set(name, bucket);
      return {
        async match(request: RequestInfo | URL) { return bucket.get(key(request))?.clone(); },
        async put(request: RequestInfo | URL, response: Response) { bucket.set(key(request), response.clone()); },
        async keys() { return [...bucket.keys()].map((url) => new Request(new URL(url, 'https://app.example'))); },
        async delete(request: RequestInfo | URL) { return bucket.delete(key(request)); },
      };
    },
    async keys() { return [...buckets.keys()]; },
    async delete(name: string) { return buckets.delete(name); },
  } as unknown as CacheStorage;
}

test('autosave queues every completed draw and coalesces only edits to the same draw', async (t) => {
  const renderer = hookRenderer(t);
  const releaseFirst = Promise.withResolvers<void>();
  const allWrites = Promise.withResolvers<void>();
  const writes: Array<{ question: string; inputJson: string; id?: string }> = [];
  mockImports(t, {
    'useAutoDivinationHistory.ts': {
      react: renderer.hooks,
      '../../../web/workspace/cases-store': {
        async saveDivinationRecord(entry: typeof writes[number]) {
          const id = writes.push(entry);
          if (id === 1) await releaseFirst.promise;
          if (id === 4) allWrites.resolve();
          return { id: String(id) };
        },
      },
    },
  });
  const { useAutoDivinationHistory } = await import('../../src/app/components/divination/useAutoDivinationHistory');
  const browserTimers: Array<() => void> = [];
  setGlobal(t, 'window', { setTimeout: (callback: () => void) => browserTimers.push(callback), clearTimeout() {} });
  const render = (boardSignature: string, question: string, enabled = true) => renderer.render(() =>
    useAutoDivinationHistory({
      enabled, method: 'tarot', mode: 'immediate', boardSignature, question,
      payload: enabled ? { cards: boardSignature } : null,
      result: enabled ? { summary: { title: boardSignature } } : null,
    }));
  render('A', '第一抽');
  render('B', '第二抽');
  render('B', '第二抽的问题已修改');
  render('C', '第三抽');
  render('', '', false);
  render('A', '第四抽与第一抽同牌');
  assert.deepEqual(writes.map(({ question }) => question), ['第一抽']);
  releaseFirst.resolve();
  await allWrites.promise;
  assert.deepEqual(writes.map(({ question, id, inputJson }) => [question, id, JSON.parse(inputJson).cards]), [
    ['第一抽', undefined, 'A'],
    ['第二抽的问题已修改', undefined, 'B'],
    ['第三抽', undefined, 'C'],
    ['第四抽与第一抽同牌', undefined, 'A'],
  ]);
});

test('backup import forks an older, shorter conversation and deduplicates its content', async () => {
  const { commitAgentSessions, createEmptyAgentSession, loadAgentSessions, mergeAgentSessions } = await import('../../src/web/web-agent-storage');
  const storage = memoryStorage();
  const newerTime = '2026-09-01T00:00:00Z';
  const olderTime = '2026-08-01T00:00:00Z';
  const newer = {
    ...createEmptyAgentSession(), updatedAt: newerTime,
    messages: Array.from({ length: 4 }, (_, i) => ({ id: 'new-' + i, role: 'user' as const, content: '当前分支 ' + i, createdAt: newerTime })),
  };
  const older = {
    ...newer, updatedAt: olderTime,
    messages: Array.from({ length: 2 }, (_, i) => ({ id: 'old-' + i, role: 'user' as const, content: '备份分支 ' + i, createdAt: olderTime })),
  };
  commitAgentSessions(() => [newer], storage);
  assert.deepEqual(mergeAgentSessions([older], storage), { added: 1, failed: false });
  assert.deepEqual(mergeAgentSessions([{ ...older, updatedAt: newerTime }], storage), { added: 0, failed: false });
  const [original, branch] = loadAgentSessions(storage);
  assert.equal(original.id, newer.id);
  assert.deepEqual(original.messages.map(({ content }) => content), newer.messages.map(({ content }) => content));
  assert.match(branch.id, /^agent-import_/);
  assert.deepEqual(branch.messages.map(({ content }) => content), older.messages.map(({ content }) => content));
});

test('the thirteenth AI profile is rejected without removing credentials and an existing profile can be updated', async (t) => {
  const { getActiveWebAiProfileId, loadWebAiProfiles, readWebAiConfig, saveWebAiProfile } = await import('../../src/web/web-ai');
  setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage: memoryStorage() }));
  const baseUrl = 'https://models.example/v1';
  for (let i = 1; i <= 12; i++) saveWebAiProfile({ baseUrl, model: 'model-' + i, apiKey: 'key-' + i });
  const profiles = loadWebAiProfiles();
  assert.equal(profiles.length, 12);
  const first = profiles.find(({ model }) => model === 'model-1')!;
  const active = getActiveWebAiProfileId();
  assert.throws(() => saveWebAiProfile({ baseUrl, model: 'model-13', apiKey: 'key-13' }), /最多可保存 12 个 AI 方案/);
  assert.deepEqual(loadWebAiProfiles(), profiles);
  assert.equal(getActiveWebAiProfileId(), active);
  const updated = saveWebAiProfile({ ...first, model: 'updated' });
  assert.equal(updated.id, first.id);
  assert.equal(loadWebAiProfiles().length, 12);
  assert.equal(readWebAiConfig().apiKey, 'key-1');
});

test('the 1990 summer solstice view and prompt use the same fixed Beijing time', async (t) => {
  const renderer = hookRenderer(t);
  const renderedResult = Promise.withResolvers<unknown>();
  const { calculate } = await import('../../src/core');
  mockImports(t, {
    'AstroCalendarPanel.tsx': {
      react: renderer.hooks,
      '../../../workers/calc-runner': { runCalculateInBackground: calculate },
    },
  });
  const { AstroCalendarPanel } = await import('../../src/app/components/culture/AstroCalendarPanel');
  const view = () => renderer.render(() => AstroCalendarPanel({
    initialDate: '1990-06-21', onResult: (_method, _payload, result) => renderedResult.resolve(result),
  }));
  view();
  const result = await renderedResult.promise as { prompt: { text: string } };
  const term = '北京时间 1990-06-21 23:32:46';
  assert.ok(result.prompt.text.includes('北京时间'));
  assert.ok(result.prompt.text.split('\n').some((line) => line.includes('夏至') && line.includes('1990-06-21 23:32:46')));
  assert.ok(hasText(view(), term));
});

test('marker-only floor-plan export draws the marker and downloads without an SVG', async (t) => {
  const renderer = hookRenderer(t);
  const imageReady = Promise.withResolvers<void>();
  const exported = Promise.withResolvers<string>();
  const store = await import('../../src/app/components/fengshui/fengshui-store');
  const { computeWorkbenchSnapshot } = await import('../../src/app/components/fengshui/fengshui-engine');
  const markers: string[] = [];
  let rasterDraws = 0;
  setGlobal(t, 'Image', class {
    naturalWidth = 640;
    naturalHeight = 480;
    onload?: () => void;
    set src(url: string) {
      assert.match(url, /^blob:/);
      this.onload?.();
    }
  });
  setGlobal(t, 'window', { setTimeout: (callback: () => void) => callback() });
  setGlobal(t, 'document', {
    body: { appendChild() {} },
    createElement(tag: string) {
      if (tag === 'a') return { download: '', click() { exported.resolve(this.download); }, remove() {} };
      assert.equal(tag, 'canvas');
      return {
        getContext: () => ({
          drawImage() { rasterDraws++; },
          beginPath() {}, roundRect() {}, fill() {}, stroke() {},
          measureText: () => ({ width: 40 }),
          fillText: (text: string) => markers.push(text),
        }),
        toBlob: (callback: (blob: Blob) => void) => callback(new Blob(['png'])),
      };
    },
  });
  mockImports(t, {
    'FloorPlanOverlayTab.tsx': {
      react: renderer.hooks,
      './fengshui-store': { ...store, loadFloorPlanImageBlob: async () => new Blob(['plan'], { type: 'image/png' }) },
    },
  });
  const { FloorPlanOverlayTab } = await import('../../src/app/components/fengshui/FloorPlanOverlayTab');
  const profile = store.createDefaultHouseProfile();
  Object.assign(profile.floorPlan, {
    imageWidth: 640, imageHeight: 480, topDirection: 'north',
    showCompass: false, showNineGrid: false, showMarkers: true, showBazhaiLayer: false, showXuankongLayer: false,
    markers: [{ id: 'entrance', kind: 'door', label: '大门', x: 40, y: 20 }],
  });
  const snapshot = computeWorkbenchSnapshot(profile);
  const view = () => renderer.render(() => FloorPlanOverlayTab({
    profile, snapshot, isDefaultProfile: false,
    async onUpdateProfile() { imageReady.resolve(); return true; },
  }));
  view();
  await imageReady.promise;
  const button = findProps(view(), (props) => typeof props.onClick === 'function' && hasText(props.children, '导出标注图'));
  assert.equal(button?.disabled, false);
  (button?.onClick as () => void)();
  assert.match(await exported.promise, /-户型吉凶图\.png$/);
  assert.equal(rasterDraws, 1);
  assert.equal(markers.length, 1);
  assert.match(markers[0], /^大门/);
});

test('a downloaded skin restores its validated manifest and file index from Cache Storage on offline startup', async (t) => {
  const renderer = hookRenderer(t);
  const {
    ASSET_CACHE_NAME, ensureAssetPackage, getRemoteSkins, getSkinLogoUrl, setCustomAssetOriginOverride,
  } = await import('../../src/web/remote-assets');
  const origin = 'https://skins.example';
  const manifestUrl = origin + '/theme-assets-manifest.json';
  const cacheStorage = memoryCaches();
  const storage = memoryStorage();
  storage.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  const navigator = { onLine: true, serviceWorker: Object.assign(new EventTarget(), { controller: {} }) };
  setGlobal(t, 'navigator', navigator);
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'caches', cacheStorage);
  const root = { getAttribute: () => 'cloud' };
  const styles = new Map<string, { id: string; textContent: string }>();
  setGlobal(t, 'document', {
    documentElement: root, getElementById: (id: string) => styles.get(id),
    createElement: () => ({ id: '', textContent: '', remove() { styles.delete(this.id); } }),
    head: { appendChild: (style: { id: string; textContent: string }) => styles.set(style.id, style) },
  });
  const browser = new EventTarget();
  setGlobal(t, 'window', browser);
  t.after(() => setCustomAssetOriginOverride(null));
  setCustomAssetOriginOverride(origin);

  const path = '/divination-themes/cloud/logo.webp';
  const bytes = 'skin file';
  const hash = createHash('sha256').update(bytes).digest('hex');
  const manifest = {
    version: 1,
    skins: [{ id: 'cloud', label: '云', swatches: ['#fff', '#888', '#000'], tokens: { light: { '--accent': '#888' } } }],
    packages: { 'theme:cloud': { fingerprint: hash, bytes: bytes.length, files: [{ path, bytes: bytes.length, hash }] } },
  };
  const fetcher = (async (url: string) => {
    if (url === manifestUrl) return Response.json(manifest);
    assert.equal(url, origin + path + '?asset=' + hash);
    return new Response(bytes, { headers: { 'content-type': 'image/webp' } });
  }) as typeof fetch;
  assert.deepEqual(await ensureAssetPackage('theme:cloud', { fetcher, cacheStorage }), { ok: true, downloaded: 1, totalFiles: 1 });
  const cache = await cacheStorage.open(ASSET_CACHE_NAME);
  assert.ok(await cache.match(manifestUrl));
  assert.equal(await (await cache.match(origin + path + '?asset=' + hash))?.text(), bytes);
  assert.equal(storage.length, 0);

  navigator.onLine = false;
  setGlobal(t, 'localStorage', undefined);
  setGlobal(t, 'fetch', async () => { assert.fail('offline startup must use the cached manifest'); });
  setCustomAssetOriginOverride(origin);
  assert.deepEqual(getRemoteSkins(), []);
  mockImports(t, { 'useWorkspacePreferences.ts': { react: renderer.hooks } });
  const hydrated = Promise.withResolvers<void>();
  browser.addEventListener('mingyu:remote-skins-loaded', () => hydrated.resolve(), { once: true });
  const { useWorkspacePreferences } = await import(new URL('../../src/app/hooks/useWorkspacePreferences.ts?offline-skin', import.meta.url).href);
  Object.assign(root, { removeAttribute() {}, setAttribute() {} });
  Object.assign(browser, { requestAnimationFrame: () => 1, cancelAnimationFrame() {} });
  renderer.render(useWorkspacePreferences);
  await hydrated.promise;
  assert.equal(getRemoteSkins()[0]?.id, 'cloud');
  const logo = new URL(getSkinLogoUrl('cloud')!, 'https://app.example');
  assert.equal(logo.searchParams.get('src'), origin + path + '?asset=' + hash);
  assert.ok([...styles.values()].some((style) => style.textContent.includes('data-accent-theme="cloud"')));
});

test('an external AI app attempt keeps a clickable web link when delayed popups are blocked', async (t) => {
  const renderer = hookRenderer(t);
  mockImports(t, { 'ExternalAiShareButtons.tsx': { react: renderer.hooks } });
  const { ExternalAiShareButtons } = await import(new URL('../../src/app/components/shared/ExternalAiShareButtons.tsx?external-share', import.meta.url).href);
  const { saveExternalAiQuickJumpSettings } = await import('../../src/web/external-ai-share');
  const flashed = Promise.withResolvers<void>();
  const clipboard: string[] = [];
  const opens: string[] = [];
  let fallback: (() => void) | undefined;
  const browser = Object.assign(new EventTarget(), {
    location: { href: 'https://app.example/' },
    localStorage: memoryStorage(),
    open(url: string) { opens.push(url); return null; },
    setTimeout(callback: () => void, delay: number) {
      if (delay === 2400) flashed.resolve();
      else fallback = callback;
      return delay;
    },
    clearTimeout() {},
  });
  setGlobal(t, 'window', browser);
  setGlobal(t, 'document', Object.assign(new EventTarget(), { hidden: false }));
  setGlobal(t, 'navigator', { userAgent: 'Desktop', clipboard: { async writeText(text: string) { clipboard.push(text); } } });
  saveExternalAiQuickJumpSettings({ enabled: true, clients: [{
    id: 'chatgpt', label: 'ChatGPT', enabled: true, builtIn: true,
    appUrl: 'chatgpt://', url: 'chatgpt://', webUrl: 'https://chatgpt.com/',
  }] });
  const view = () => renderer.render(() => ExternalAiShareButtons({ promptText: '提示词' }));
  const button = findProps(view(), (props) => hasText(props.children, 'ChatGPT') && typeof props.onClick === 'function');
  assert.ok(button);
  (button.onClick as () => void)();
  await flashed.promise;
  assert.equal(browser.location.href, 'chatgpt://');
  assert.deepEqual(clipboard, ['提示词']);
  assert.ok(fallback);
  fallback();
  assert.deepEqual(opens, ['https://chatgpt.com/']);
  const link = findProps(view(), (props) => props.children === '打开网页版');
  assert.equal(link?.href, 'https://chatgpt.com/');
  assert.equal(link?.target, '_blank');
});

test('the fortune router handles the full age and reports ages outside its supported range', async () => {
  const { inferFortuneScope } = await import('../../src/router-model/fortune-scope');
  const infer = (question: string) => inferFortuneScope(question, 2026, { year: 2026, month: 6, day: 15 }, 1925);
  assert.deepEqual(infer('100岁那年的运势').explicitYears, [2025]);
  assert.deepEqual(infer('98到100岁时的运势').explicitYears, [2023, 2024, 2025]);
  for (const question of ['101岁那年的运势', '1101岁那年的运势']) {
    const scope = infer(question);
    assert.deepEqual(scope.explicitYears, []);
    assert.ok(!scope.years.includes(1926));
    assert.match(scope.reason, /超出 1–100 岁范围/);
  }
});

test('a cross-tab commit updates the workspace while an open settings dialog preserves its draft', async (t) => {
  const workspace = hookRenderer(t);
  const dialog = hookRenderer(t);
  const storage = memoryStorage();
  const attributes = new Map<string, string>();
  const browser = Object.assign(new EventTarget(), { requestAnimationFrame: () => 1, cancelAnimationFrame() {}, localStorage: storage });
  setGlobal(t, 'window', browser);
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'document', { documentElement: {
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    removeAttribute: (name: string) => attributes.delete(name),
  } });
  setGlobal(t, 'navigator', { onLine: true });
  mockImports(t, {
    'useWorkspacePreferences.ts': { react: workspace.hooks },
    'SettingsModal.tsx': { react: dialog.hooks },
  });
  const { DEFAULT_WORKSPACE_PREFERENCES, saveWorkspacePreferences, WORKSPACE_PREFERENCES_STORAGE_KEY } = await import('../../src/app/workspace-catalog');
  const { useWorkspacePreferences } = await import('../../src/app/hooks/useWorkspacePreferences');
  const { SettingsModal } = await import('../../src/app/components/SettingsModal');
  const initial = { ...DEFAULT_WORKSPACE_PREFERENCES, theme: 'jade' as const };
  saveWorkspacePreferences(initial);
  let open = true;
  const view = () => {
    const { preferences } = workspace.render(useWorkspacePreferences);
    const tree = dialog.render(() => SettingsModal({
      open, preferences, birthPlaceModal: {} as never, onOpenAiConnect() {}, onSaveAll() {}, onOpenChange() {},
    }));
    return { preferences, fields: findProps(tree, (props) => 'draft' in props && 'setDraft' in props) };
  };
  const draft = { ...initial, defaultChartFeature: 'astrolabe' };
  const { fields } = view();
  (fields?.setDraft as (value: unknown) => void)(draft);
  assert.deepEqual(view().preferences, draft);
  const committed = { ...initial, theme: 'amber', defaultChartFeature: 'ziwei', defaultDivinationFeature: 'tarot' };
  storage.setItem(WORKSPACE_PREFERENCES_STORAGE_KEY, JSON.stringify(committed));
  browser.dispatchEvent(Object.assign(new Event('storage'), { key: WORKSPACE_PREFERENCES_STORAGE_KEY, storageArea: storage }));
  assert.deepEqual(view().preferences, committed);
  assert.equal(attributes.get('data-accent-theme'), 'amber');
  assert.deepEqual(view().fields?.draft, committed);
  open = false;
  view();
  open = true;
  view();
  assert.deepEqual(view().fields?.draft, committed);
});

test('random divination applies the same prompt guidance as full-result and compact reprompt', async () => {
  const { calculate, reprompt } = await import('../../src/core');
  const { toCompactResult } = await import('../../src/core/compact');
  const { DEFAULT_GLOBAL_RULES } = await import('../../src/web/web-settings');
  const currentTime = '2026-06-15T00:00:00Z';
  const question = '今年剩下的时间与明年的工作该怎么规划？';
  const context = { promptGuidance: DEFAULT_GLOBAL_RULES.prompt };
  const method = 'random-divination';
  const result = await calculate(method, { question, currentTime, methods: ['meihua'] }, context);
  const full = await reprompt({ method, result: JSON.parse(JSON.stringify(result)), question, currentTime }, context);
  const { repromptToken } = await toCompactResult(result);
  const compact = await reprompt({ repromptToken, question, currentTime }, context);
  const selected = await calculate('meihua', { question, currentTime }, context);
  assert.equal(result.prompt.text.includes('【顶部任务锚点】'), selected.prompt.text.includes('【顶部任务锚点】'));
  assert.deepEqual(result.prompt, full.prompt);
  assert.deepEqual(result.prompt, compact.prompt);
});

test('custom CLI builds reject random divination without an eligible method before writing a bundle', () => {
  const out = mkdtempSync(join(process.cwd(), '.batch12-cli-'));
  try {
    for (const methods of ['random-divination', 'random-divination,bazi']) {
      const child = spawnSync(process.execPath, ['scripts/build-cli-variant.mjs', '--methods', methods, '--out-dir', out], { encoding: 'utf8' });
      assert.equal(child.status, 1, child.stderr);
      assert.match(child.stderr, /random-divination 需要同时包含候选术数/);
      assert.deepEqual(readdirSync(out), []);
    }
    const child = spawnSync(process.execPath, ['scripts/build-cli-variant.mjs', '--methods', 'random-divination,meihua', '--out-dir', out], { encoding: 'utf8' });
    assert.equal(child.status, 0, child.stderr);
    const result = spawnSync(process.execPath, [join(out, 'mingyu-random-divination.mjs'), 'methods'], {
      encoding: 'utf8', env: { ...process.env, ENABLED_METHODS: '' },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).methods, ['random-divination', 'meihua']);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
