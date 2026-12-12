import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { test, type TestContext, describe } from 'node:test';
import { setGlobal } from '../fixtures/board-dom';
import {
  DEFAULT_EXTERNAL_AI_CLIENTS,
  EXTERNAL_AI_JUMP_STORAGE_KEY,
  createDefaultExternalAiQuickJumpSettings,
  getVisibleExternalAiClients,
  isSafeExternalAppUrl,
  isSafeExternalClientUrl,
  isSafeExternalWebUrl,
  loadExternalAiQuickJumpSettings,
  resolveExternalAiLaunchPlan,
  saveExternalAiQuickJumpSettings,
  EXTERNAL_AI_JUMP_CHANGED_EVENT,
} from '../../src/web/external-ai-share';
import { resolveBrandConfig } from '../../src/brand-config';
import {
  buildRemoteAssetUrl,
  buildRemoteSkinCssText,
  clearAllCachedPackages,
  deleteCachedPackage,
  ensureAssetPackage,
  formatAssetPackageLabel,
  getCachedPackageStats,
  getRemoteSkins,
  getSkinCardBackUrl,
  getSkinLogoUrl,
  getSkinZiweiCardBackUrl,
  loadAssetManifest,
  resolveRemoteAssetUrl,
  setCustomAssetOriginOverride,
  validateRemoteAssetManifest,
  waitForBackgroundWarmup,
  warmAssetPackageInBackground,
} from '../../src/web/remote-assets';
import { DEFAULT_WORKSPACE_PREFERENCES, readWorkspacePreferences, saveWorkspacePreferences } from '../../src/app/workspace-catalog';
import { BACKUP_FORMAT_TAG, importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { COMPATIBILITY_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { type ActiveResultMeta } from '../../src/app/workspace-result-restore';
import {
  DEFAULT_GLOBAL_RULES,
  GLOBAL_RULES_CHANGED_EVENT,
  GLOBAL_RULES_STORAGE_KEY,
  loadGlobalRules,
  saveGlobalRules,
  withSettingsWriteLock,
  type GlobalRulesSettings,
} from '../../src/web/web-settings';

describe("autosave settings and share", () => {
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
      appUrl: 'chatgpt://', webUrl: 'https://chatgpt.com/',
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

  function createMemoryStorage(): Storage {
    const data = new Map<string, string>();
    return {
      get length() {
        return data.size;
      },
      clear() {
        data.clear();
      },
      getItem(key: string) {
        return data.has(key) ? data.get(key)! : null;
      },
      key(index: number) {
        return Array.from(data.keys())[index] ?? null;
      },
      removeItem(key: string) {
        data.delete(key);
      },
      setItem(key: string, value: string) {
        data.set(key, String(value));
      },
    };
  }

  test('内置外部 AI 跳转以国内客户端优先且全部具备 APP 原生链接与网页链接', () => {
    assert.deepEqual(
      DEFAULT_EXTERNAL_AI_CLIENTS.map((c) => c.id),
      ['doubao', 'deepseek', 'yuanbao', 'kimi', 'qwen', 'chatgpt', 'claude', 'gemini'],
    );
    for (const client of DEFAULT_EXTERNAL_AI_CLIENTS) {
      assert.ok(client.appUrl && isSafeExternalAppUrl(client.appUrl), `${client.id} missing appUrl`);
      assert.ok(client.webUrl && isSafeExternalWebUrl(client.webUrl), `${client.id} missing webUrl`);
      const plan = resolveExternalAiLaunchPlan(client);
      assert.equal(plan?.primaryKind, 'app');
      assert.equal(plan?.primaryUrl, client.appUrl);
      assert.equal(plan?.fallbackWebUrl, client.webUrl);
    }
  });

  test('resolveExternalAiLaunchPlan 优先 APP 原生链接并支持纯网页或纯 APP 配置', () => {
    assert.deepEqual(
      resolveExternalAiLaunchPlan({
        appUrl: 'kimi://',
        webUrl: 'https://kimi.moonshot.cn/',
      }),
      {
        primaryKind: 'app',
        primaryUrl: 'kimi://',
        fallbackWebUrl: 'https://kimi.moonshot.cn/',
      },
    );
    assert.deepEqual(
      resolveExternalAiLaunchPlan({
        webUrl: 'https://chatglm.cn/',
      }),
      {
        primaryKind: 'web',
        primaryUrl: 'https://chatglm.cn/',
      },
    );
    assert.deepEqual(
      resolveExternalAiLaunchPlan({
        appUrl: 'chatglm://',
      }),
      {
        primaryKind: 'app',
        primaryUrl: 'chatglm://',
      },
    );
  });

  test('外部 AI 快速跳转默认预设、全局开关、旧缓存双链接迁移与自定义持久化可用', () => {
    const storage = createMemoryStorage();
    const initial = loadExternalAiQuickJumpSettings(storage);
    assert.equal(initial.enabled, true);
    assert.deepEqual(
      getVisibleExternalAiClients(initial).map((c) => c.id),
      ['doubao', 'deepseek', 'chatgpt', 'gemini'],
    );

    // 模拟旧版仅保存单 url 的记录：内置客户端应自动补全原生 appUrl
    storage.setItem(
      EXTERNAL_AI_JUMP_STORAGE_KEY,
      JSON.stringify({
        enabled: true,
        clients: [{ id: 'kimi', label: 'Kimi', url: 'https://kimi.moonshot.cn/', enabled: true }],
      }),
    );
    const migrated = loadExternalAiQuickJumpSettings(storage);
    const migratedKimi = migrated.clients.find((c) => c.id === 'kimi');
    assert.equal(migratedKimi?.appUrl, 'kimi://');
    assert.equal(migratedKimi?.webUrl, 'https://kimi.moonshot.cn/');

    const next = {
      enabled: true,
      clients: [
        ...initial.clients.map((c) =>
          c.id === 'doubao'
            ? { ...c, enabled: false }
            : c.id === 'chatgpt'
              ? { ...c, enabled: true, appUrl: '', webUrl: 'https://chatgpt.com/' }
              : c,
        ),
        {
          id: 'custom-zhipu',
          label: '智谱清言',
          appUrl: 'chatglm://',
          webUrl: 'https://chatglm.cn/',
          enabled: true,
        },
        {
          id: 'unsafe-entry',
          label: 'Bad',
          appUrl: 'javascript:alert(1)',
          enabled: true,
        },
      ],
    };

    saveExternalAiQuickJumpSettings(next, storage);
    const encoded = JSON.parse(storage.getItem(EXTERNAL_AI_JUMP_STORAGE_KEY)!);
    assert.equal(encoded.version, 2);
    assert.ok(encoded.clients.every((client: object) => !Object.hasOwn(client, 'url')));

    const reloaded = loadExternalAiQuickJumpSettings(storage);
    assert.deepEqual(
      getVisibleExternalAiClients(reloaded).map((c) => c.id),
      ['deepseek', 'chatgpt', 'gemini', 'custom-zhipu'],
    );
    // 显式清空 appUrl 后仅走网页链接
    const chatgpt = reloaded.clients.find((c) => c.id === 'chatgpt');
    assert.equal(chatgpt?.appUrl, undefined);
    assert.equal(chatgpt?.webUrl, 'https://chatgpt.com/');
    assert.equal(resolveExternalAiLaunchPlan(chatgpt!)?.primaryKind, 'web');

    saveExternalAiQuickJumpSettings({ ...reloaded, enabled: false }, storage);
    const disabledState = loadExternalAiQuickJumpSettings(storage);
    assert.equal(disabledState.enabled, false);
    assert.deepEqual(getVisibleExternalAiClients(disabledState), []);

    const reset = createDefaultExternalAiQuickJumpSettings();
    assert.equal(reset.enabled, true);
    assert.equal(getVisibleExternalAiClients(reset).length, 4);
  });

  test('URL 安全校验准确区分 APP 协议、网页链接与危险协议', () => {
    assert.equal(isSafeExternalClientUrl('https://chatgpt.com/'), true);
    assert.equal(isSafeExternalWebUrl('https://chatgpt.com/'), true);
    assert.equal(isSafeExternalAppUrl('https://chatgpt.com/'), false);

    assert.equal(isSafeExternalClientUrl('doubao://'), true);
    assert.equal(isSafeExternalAppUrl('doubao://'), true);
    assert.equal(isSafeExternalWebUrl('doubao://'), false);

    assert.equal(isSafeExternalClientUrl('dpsk://chat/new'), true);
    assert.equal(isSafeExternalClientUrl('javascript:alert(1)'), false);
    assert.equal(isSafeExternalClientUrl('data:text/html,<script>'), false);
    assert.equal(isSafeExternalClientUrl('not a url'), false);
  });
});

describe("brand and remote assets", () => {
  const hash = (body: string) => createHash('sha256').update(body).digest('hex').slice(0, 20);
  const image = (body: string) => new Response(body, { headers: { 'content-type': 'image/webp' } });

  function createMemoryCacheStorage() {
    const stores = new Map<string, Map<string, Response>>();
    const storage: CacheStorage = {
      async open(name: string) {
        let bucket = stores.get(name);
        if (!bucket) {
          bucket = new Map();
          stores.set(name, bucket);
        }
        const cache: Cache = {
          async match(request: RequestInfo | URL) {
            const url = typeof request === 'string' ? request : request instanceof URL ? request.href : request.url;
            return bucket!.get(url)?.clone();
          },
          async put(request: RequestInfo | URL, response: Response) {
            const url = typeof request === 'string' ? request : request instanceof URL ? request.href : request.url;
            bucket!.set(url, response.clone());
          },
          async delete(request: RequestInfo | URL) {
            const url = typeof request === 'string' ? request : request instanceof URL ? request.href : request.url;
            return bucket!.delete(url);
          },
          async keys() {
            return Array.from(bucket!.keys()).map((url) => new Request(url));
          },
          async add() {},
          async addAll() {},
          async matchAll() {
            return [];
          },
        };
        return cache;
      },
      async delete(name: string) {
        return stores.delete(name);
      },
      async has(name: string) {
        return stores.has(name);
      },
      async keys() {
        return Array.from(stores.keys());
      },
      async match() {
        return undefined;
      },
    };
    return storage;
  }

  test('品牌部署配置支持默认命语与环境变量一键切换时月东方', () => {
    const defaultCfg = resolveBrandConfig({
      VITE_APP_NAME: '',
      VITE_APP_FULL_NAME: '',
      VITE_APP_SEAL_CHAR: '',
      VITE_APP_ORIGIN: '',
      VITE_ASSET_ORIGIN: '',
      VITE_DEFAULT_THEME: '',
      VITE_MERIT_BOX_URL: '',
      VITE_BUILTIN_AI_ENABLED: '',
    });
    assert.equal(defaultCfg.appName, '命语');
    assert.equal(defaultCfg.appFullName, '命语');
    assert.equal(defaultCfg.appSlogan, '观四时之命，译数术之语');
    assert.equal(defaultCfg.sealChar, '命');
    assert.equal(defaultCfg.appOrigin, '');
    assert.equal(defaultCfg.assetOrigin, '');
    assert.equal(defaultCfg.defaultTheme, 'blossom');
    assert.equal(defaultCfg.meritBoxUrl, '');
    assert.equal(defaultCfg.builtinAiHint, false);
    assert.equal(defaultCfg.enableCustomEdition, false);

    const customCfg = resolveBrandConfig({
      VITE_APP_NAME: '时月东方',
      VITE_APP_SLOGAN: '明时月之序，见东方之理',
      VITE_APP_ORIGIN: 'https://app.example.com/',
      VITE_ASSET_ORIGIN: 'https://assets.example.com/',
      VITE_DEFAULT_THEME: 'yue',
      VITE_MERIT_BOX_URL: 'https://support.example.com/',
      VITE_BUILTIN_AI_ENABLED: 'true',
    });
    assert.equal(customCfg.appName, '时月东方');
    assert.equal(customCfg.appFullName, '时月东方');
    assert.equal(customCfg.appSlogan, '明时月之序，见东方之理');
    assert.equal(customCfg.sealChar, '时');
    assert.equal(customCfg.appOrigin, 'https://app.example.com');
    assert.equal(customCfg.assetOrigin, 'https://assets.example.com');
    assert.equal(customCfg.defaultTheme, 'yue');
    assert.equal(customCfg.meritBoxUrl, 'https://support.example.com/');
    assert.equal(customCfg.builtinAiHint, true);
    assert.equal(customCfg.enableCustomEdition, true);

    const customFlagCfg = resolveBrandConfig({
      VITE_ASSET_ORIGIN: '',
      VITE_CUSTOM_EDITION: 'true',
    });
    assert.equal(customFlagCfg.enableCustomEdition, true);
  });

  test('远程皮肤与牌组按需下载、增量清理与本地缓存管理可用', async () => {
    setCustomAssetOriginOverride('https://assets.example.com');
    try {
      const cacheStorage = createMemoryCacheStorage();
      let manifestVersion = 'hash-v1';
      let fetchCount = 0;

      const fetcher = (async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        fetchCount += 1;
        if (url.endsWith('/theme-assets-manifest.json')) {
          return new Response(
            JSON.stringify({
              version: 1,
              packages: {
                'theme:yue': {
                  fingerprint: hash(manifestVersion),
                  bytes: 17,
                  files: [
                    { path: '/divination-themes/yue/banner.webp', bytes: manifestVersion.length, hash: hash(manifestVersion) },
                    { path: '/divination-themes/yue/logo.webp', bytes: 10, hash: hash('fixed-logo') },
                  ],
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return image(url.includes('/logo.webp') ? 'fixed-logo' : manifestVersion);
      }) as typeof fetch;

      const manifest = await loadAssetManifest({ forceRefresh: true, fetcher });
      assert.ok(manifest?.packages['theme:yue']);
      assert.equal(resolveRemoteAssetUrl('/divination-themes/yue/banner.webp'), null);
      assert.equal(
        buildRemoteAssetUrl('/divination-themes/yue/banner.webp', hash('hash-v1')),
        `https://assets.example.com/divination-themes/yue/banner.webp?asset=${hash('hash-v1')}`,
      );

      const progressEvents: number[] = [];
      const first = await ensureAssetPackage('theme:yue', {
        fetcher,
        cacheStorage,
        onProgress: (p) => progressEvents.push(p.completedFiles),
      });
      assert.equal(first.ok, true);
      assert.equal(first.downloaded, 2);
      assert.ok(progressEvents.includes(2));

      // 第二次全部命中本地缓存
      fetchCount = 0;
      const second = await ensureAssetPackage('theme:yue', { fetcher, cacheStorage });
      assert.equal(second.downloaded, 0);
      assert.equal(fetchCount, 0);

      // 模拟清单一文件哈希变化 -> 只补下载变化文件，旧哈希自动清理
      manifestVersion = 'hash-v2';
      await loadAssetManifest({ forceRefresh: true, fetcher });
      const third = await ensureAssetPackage('theme:yue', { fetcher, cacheStorage });
      assert.equal(third.downloaded, 1);

      const stats = await getCachedPackageStats({ fetcher, cacheStorage });
      assert.equal(stats.length, 1);
      assert.equal(stats[0]?.cachedFiles, 2);

      const removed = await deleteCachedPackage('theme:yue', { fetcher, cacheStorage });
      assert.equal(removed, 2);
      assert.equal((await getCachedPackageStats({ fetcher, cacheStorage })).length, 0);

      await ensureAssetPackage('theme:yue', { fetcher, cacheStorage });
      assert.equal(await clearAllCachedPackages({ cacheStorage }), true);
      assert.equal((await getCachedPackageStats({ fetcher, cacheStorage })).length, 0);
    } finally {
      setCustomAssetOriginOverride(null);
    }
  });

  test('远程资源包下载支持 AbortSignal 中断且整体进度严格单调不倒退', async () => {
    setCustomAssetOriginOverride('https://assets.example.com');
    try {
      const cacheStorage = createMemoryCacheStorage();
      const files = Array.from({ length: 12 }, (_, idx) => ({
        path: `/divination-themes/fang/cards/${idx}.webp`,
        bytes: 1000,
        hash: hash('x'.repeat(1000)),
      }));
      const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/theme-assets-manifest.json')) {
          return new Response(
            JSON.stringify({
              version: 1,
              packages: {
                'theme:fang': {
                  fingerprint: hash('fp-fang'),
                  bytes: 12000,
                  files,
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init?.signal?.aborted) {
          const err = new Error('aborted');
          err.name = 'AbortError';
          throw err;
        }
        await new Promise((r) => setTimeout(r, 8));
        return image('x'.repeat(1000));
      }) as typeof fetch;

      await loadAssetManifest({ forceRefresh: true, fetcher });

      // 验证全量完成时进度单调递增
      const recordedBytes: number[] = [];
      const recordedFiles: number[] = [];
      await ensureAssetPackage('theme:fang', {
        fetcher,
        cacheStorage,
        onProgress: (p) => {
          recordedBytes.push(p.loadedBytes);
          recordedFiles.push(p.completedFiles);
        },
      });
      assert.equal(recordedFiles[recordedFiles.length - 1], 12);
      assert.equal(recordedBytes[recordedBytes.length - 1], 12000);
      for (let i = 1; i < recordedBytes.length; i += 1) {
        assert.ok(recordedBytes[i]! >= recordedBytes[i - 1]!);
        assert.ok(recordedFiles[i]! >= recordedFiles[i - 1]!);
      }

      // 清空缓存后验证 AbortSignal 可中断且中止后不再回调 onProgress
      await clearAllCachedPackages({ cacheStorage });
      const controller = new AbortController();
      let callbacksAfterAbort = 0;
      await assert.rejects(
        ensureAssetPackage('theme:fang', {
          fetcher,
          cacheStorage,
          signal: controller.signal,
          onProgress: (p) => {
            if (controller.signal.aborted) callbacksAfterAbort += 1;
            if (p.completedFiles >= 1) controller.abort();
          },
        }),
        (err: unknown) => err instanceof Error && err.name === 'AbortError',
      );
      assert.equal(callbacksAfterAbort, 0);
    } finally {
      setCustomAssetOriginOverride(null);
    }
  });

  test('皮肤 Logo 与牌背 URL 拼接及两阶段静默后台预热顺序正确，且清单驱动皮肤定义', async () => {
    // 默认开源环境（无 ASSET_ORIGIN）不暴露任何远程皮肤
    setCustomAssetOriginOverride('');
    assert.deepEqual(getRemoteSkins(), []);
    assert.equal(getSkinLogoUrl('yue'), null);

    setCustomAssetOriginOverride('https://assets.example.com');
    try {
      assert.equal(getSkinLogoUrl('yue'), null);
      assert.equal(getSkinCardBackUrl('fang'), null);
      assert.equal(getSkinLogoUrl('blossom'), null);

      const cacheStorage = createMemoryCacheStorage();
      const fetchedPaths: string[] = [];
      const fetcher = (async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/theme-assets-manifest.json')) {
          return new Response(
            JSON.stringify({
              version: 1,
              skins: [
                { id: 'shi', label: '时', swatches: ['#d97ca4', '#b6815e', '#fff4f8'], tokens: { light: { '--accent': '#d97ca4' }, dark: { '--accent': '#ed9bbb' } } },
                { id: 'yue', label: '月', swatches: ['#8368ab', '#a98252', '#f3f2f5'] },
                { id: 'dong', label: '东', swatches: ['#a46f52', '#a47948', '#f2eee7'] },
                { id: 'fang', label: '方', swatches: ['#477c7b', '#a17c49', '#f5f1e8'] },
              ],
              packageLabels: {
                'theme:dong': '东 · 皮肤',
                'theme:fang': '方 · 皮肤',
              },
              packages: {
                'theme:yue': {
                  fingerprint: hash('fp-yue'),
                  bytes: 12,
                  files: [
                    { path: '/divination-themes/yue/cards/tarot/000.webp', bytes: 3, hash: hash('img') },
                    { path: '/divination-themes/yue/cards/tarot/001.webp', bytes: 3, hash: hash('img') },
                    { path: '/divination-themes/yue/logo.webp', bytes: 3, hash: hash('img') },
                    { path: '/divination-themes/yue/banner.webp', bytes: 3, hash: hash('img') },
                  ],
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        fetchedPaths.push(new URL(url).pathname);
        await new Promise((r) => setTimeout(r, 4));
        return image('img');
      }) as typeof fetch;

      await loadAssetManifest({ forceRefresh: true, fetcher });
      assert.deepEqual(
        getRemoteSkins().map((s) => s.label),
        ['时', '月', '东', '方'],
      );
      assert.equal(formatAssetPackageLabel('theme:dong'), '东 · 皮肤');
      assert.equal(formatAssetPackageLabel('theme:shi'), '时 · 皮肤');
      const css = buildRemoteSkinCssText(getRemoteSkins());
      assert.ok(css.includes(':root[data-accent-theme="shi"]{--accent:#d97ca4}'));
      assert.ok(css.includes(':root[data-theme="dark"][data-accent-theme="shi"]{--accent:#ed9bbb}'));

      await warmAssetPackageInBackground('theme:yue', { fetcher, cacheStorage });
      // 首屏调用返回时，logo.webp 与 banner.webp 已优先落盘
      assert.ok(fetchedPaths.includes('/divination-themes/yue/logo.webp'));
      assert.ok(fetchedPaths.includes('/divination-themes/yue/banner.webp'));

      await waitForBackgroundWarmup();
      assert.equal(fetchedPaths.length, 4);
    } finally {
      setCustomAssetOriginOverride(null);
    }
  });

  test('紫微牌远程皮肤牌背支持专属图，缺省时回退到同皮肤 tarot/back.webp', async (t) => {
    const origin = 'https://assets.example.com';
    const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { serviceWorker: { controller: { state: 'activated' } } },
    });
    t.after(() => {
      if (prevNavigator) Object.defineProperty(globalThis, 'navigator', prevNavigator);
      else delete (globalThis as { navigator?: unknown }).navigator;
    });

    const pkg = (...paths: string[]) => ({
      fingerprint: hash(paths.join('|')),
      bytes: paths.length * 10,
      files: paths.map((path) => ({ path, bytes: 10, hash: hash(path) })),
    });

    await loadAssetManifest({
      origin,
      forceRefresh: true,
      fetcher: (async () =>
        Response.json({
          version: 1,
          packages: {
            'theme:yue': pkg('/divination-themes/yue/cards/tarot/back.webp'),
            'theme:claude': pkg(
              '/divination-themes/claude/cards/tarot/back.webp',
              '/divination-themes/claude/cards/ziwei-cards/back.webp',
            ),
          },
        })) as typeof fetch,
    });

    assert.match(getSkinZiweiCardBackUrl('yue', origin) ?? '', /cards%2Ftarot%2Fback\.webp/);
    assert.match(getSkinZiweiCardBackUrl('claude', origin) ?? '', /cards%2Fziwei-cards%2Fback\.webp/);
  });

  test('远程皮肤文档中的 JSON 清单保留所有资源包和文件', () => {
    const guide = readFileSync(new URL('../../docs/CUSTOMIZATION.md', import.meta.url), 'utf8');
    const sample = /```json\n([\s\S]+?)\n```/.exec(guide)?.[1];
    assert.ok(sample);
    const parsed = JSON.parse(sample);
    const manifest = validateRemoteAssetManifest(parsed);
    assert.ok(manifest);
    assert.deepEqual(manifest.skins, parsed.skins);
    assert.deepEqual({ ...manifest.packages }, parsed.packages, '解析器不得静默丢弃示例中的包或文件');
    for (const pack of Object.values(manifest.packages)) {
      assert.match(pack.fingerprint, /^[a-f0-9]{20}$/);
      for (const file of pack.files) assert.match(file.hash, /^[a-f0-9]{64}$/);
    }
  });
});

describe("settings and result synchronization", () => {
  function setGlobal(t: TestContext, name: string, value: unknown) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  function mockImports(t: TestContext, replacements: Record<string, Record<string, object>>) {
    const name = `r11-settings-result-sync:${t.name}`;
    setGlobal(t, name, replacements);
    const hook = registerHooks({
      resolve(specifier, context, next) {
        const parent = context.parentURL?.split('/').at(-1) ?? '';
        const replacement = replacements[parent]?.[specifier];
        if (!replacement) return next(specifier, context);
        const source = Object.keys(replacement).map((key) =>
          `export const ${key} = globalThis[${JSON.stringify(name)}][${JSON.stringify(parent)}][${JSON.stringify(specifier)}].${key};`,
        ).join('\n');
        return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
      },
    });
    t.after(() => hook.deregister());
  }

  function hookHarness(t: TestContext) {
    let cursor = 0;
    const slots: unknown[] = [];
    const effects = new Map<number, { deps: readonly unknown[]; cleanup?: () => void }>();
    const queue: Array<() => void> = [];
    const useState = <T>(initial: T | (() => T)) => {
      const slot = cursor++;
      if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
      return [slots[slot] as T, (update: T | ((value: T) => T)) => {
        slots[slot] = typeof update === 'function' ? (update as (value: T) => T)(slots[slot] as T) : update;
      }] as const;
    };
    const useEffect = (run: () => void | (() => void), deps: readonly unknown[] = []) => {
      const slot = cursor++;
      const previous = effects.get(slot);
      if (previous?.deps.length === deps.length && deps.every((value, i) => Object.is(previous.deps[i], value))) return;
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
        useCallback: <T>(callback: T) => callback,
        useMemo: <T>(factory: () => T) => factory(),
        useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
      },
      render<T>(render: () => T): T {
        cursor = 0;
        const result = render();
        queue.splice(0).forEach((run) => run());
        return result;
      },
    };
  }

  const prefsKey = 'mingyu_workspace_preferences_v5';
  const initialPrefs = { ...DEFAULT_WORKSPACE_PREFERENCES, theme: 'jade' as const };
  const initialRules = structuredClone(DEFAULT_GLOBAL_RULES);
  initialRules.casting.preferManualMode = 'auto';
  const restoredTime = {
    ...DEFAULT_GLOBAL_RULES.time,
    defaultTimeStandard: 'true-solar',
    defaultPlaceDisplayName: '新疆 乌鲁木齐市',
    defaultPlaceLongitude: 87.6168,
    defaultPlaceLatitude: 43.8256,
  } as const;

  class TabElement extends EventTarget {
    textContent = '';
    children: TabElement[] = [];
    attributes = new Map<string, string>();
    classList = { add() {}, remove() {}, toggle() {} };
    append(...children: TabElement[]) { this.children.push(...children); }
    appendChild(child: TabElement) { this.append(child); }
    replaceChildren(...children: TabElement[]) { this.children = children; }
    setAttribute(name: string, value: string) { this.attributes.set(name, value); }
    removeAttribute(name: string) { this.attributes.delete(name); }
  }

  function browserFixture(t: TestContext) {
    const entries = new Map<string, string>();
    let failedKey: string | undefined;
    const storage = {
      get length() { return entries.size; },
      key: (index: number) => [...entries.keys()][index] ?? null,
      getItem: (key: string) => entries.get(key) ?? null,
      setItem(key: string, value: string) {
        if (key === failedKey) throw new DOMException('storage is full', 'QuotaExceededError');
        entries.set(key, value);
      },
      removeItem: (key: string) => { entries.delete(key); },
      clear: () => entries.clear(),
    } satisfies Storage;
    const attributes = new Map<string, string>();
    const location = { pathname: '/home', search: '' };
    const window = Object.assign(new EventTarget(), {
      localStorage: storage,
      sessionStorage: storage,
      location,
      history: {
        state: { mingyuResultEntryId: 'r11' } as { mingyuResultEntryId: string } | null,
        replaceState(state: { mingyuResultEntryId: string } | null, _title: string, href?: string) {
          this.state = state;
          if (href === undefined) return;
          const url = new URL(href, 'https://mingyu.test');
          Object.assign(location, { pathname: url.pathname, search: url.search });
        },
      },
      requestAnimationFrame: () => 1,
    });
    setGlobal(t, 'window', window);
    setGlobal(t, 'localStorage', storage);
    setGlobal(t, 'document', {
      createElement: () => new TabElement(),
      createElementNS: () => new TabElement(),
      documentElement: {
        getAttribute: (key: string) => attributes.get(key) ?? null,
        setAttribute: (key: string, value: string) => attributes.set(key, value),
        removeAttribute: (key: string) => attributes.delete(key),
      },
    });
    storage.setItem(GLOBAL_RULES_STORAGE_KEY, JSON.stringify(initialRules));
    saveWorkspacePreferences(initialPrefs);
    return {
      storage, window, attributes,
      failWritesTo: (key?: string) => { failedKey = key; },
    };
  }

  function rulesBackup(time: GlobalRulesSettings['time'], bazi = initialRules.bazi) {
    return JSON.stringify({
      format: BACKUP_FORMAT_TAG, schemaVersion: 1,
      items: { [GLOBAL_RULES_STORAGE_KEY]: JSON.stringify({ ...initialRules, time, bazi }) },
    });
  }

  function restoreRules(time: GlobalRulesSettings['time'], bazi = initialRules.bazi) {
    return importLocalDataBackupAsync(rulesBackup(time, bazi));
  }

  type Props = Record<string, unknown>;
  function findProps(node: unknown, match: (props: Props) => boolean): Props | undefined {
    if (Array.isArray(node)) {
      for (const child of node) {
        const found = findProps(child, match);
        if (found) return found;
      }
    } else if (node && typeof node === 'object' && 'props' in node) {
      const props = node.props as Props;
      return match(props) ? props : findProps(props.children, match);
    }
  }

  test('compatibility result publication checks same-timestamp record edits', async (t) => {
    const { storage } = browserFixture(t);
    const { compatibilityRecordRevision, getCompatibilityRecordById, upsertCompatibilityRecord } =
      await import('../../src/web/workspace/cases-store');
    const { buildCompatibilityRestoreContext } = await import('../../src/app/workspace-result-restore');
    const { isCompatibilityResultStale } = await import('../../src/app/hooks/useWorkspaceResultActions');
    const { id } = upsertCompatibilityRecord({ name: '甲', year: '1997' }, { name: '乙' }, { question: '原问题' });
    const opened = getCompatibilityRecordById(id)!;
    const context = {
      ...buildCompatibilityRestoreContext(opened),
      compatibilityRecordRevision: compatibilityRecordRevision(opened),
    };
    const meta: ActiveResultMeta = { mode: 'compatibility', recordId: id, featureId: 'compatibility', domainHint: 'personal-chart' };
    assert.equal(isCompatibilityResultStale(meta, context), false);

    const person1 = { ...opened.person1, year: '1998' };
    for (const changes of [{ person1 }, { relationship: 'marriage' }, { question: '新问题' }]) {
      storage.setItem(COMPATIBILITY_RECORDS_STORAGE_KEY, JSON.stringify([{ ...opened, ...changes }]));
      assert.equal(getCompatibilityRecordById(id)?.updatedAt, opened.updatedAt);
      assert.equal(isCompatibilityResultStale(meta, context), true);
    }
  });

  test('Settings saves only edited fields and waits for the entire storage batch', async (t) => {
    const harness = hookHarness(t);
    const secondTabHarness = hookHarness(t);
    const browser = browserFixture(t);
    // Separate module instances model the separate in-process queues of browser tabs.
    const secondTabRules = await import(new URL('../../src/web/web-settings.ts?r11-tab-b', import.meta.url).href);
    mockImports(t, {
      'SettingsModal.tsx?settings-transaction': { react: harness.hooks, './settings/SettingsAiTab': { SettingsAiTab() {} } },
      'SettingsModal.tsx?r11-tab-b': {
        react: secondTabHarness.hooks, '../../web/web-settings': secondTabRules,
      },
    });
    const { SettingsModal } = await import(new URL('../../src/app/components/SettingsModal.tsx?settings-transaction', import.meta.url).href);
    const notifications: string[] = [];
    for (const event of [GLOBAL_RULES_CHANGED_EVENT, 'mingyu:theme-changed', EXTERNAL_AI_JUMP_CHANGED_EVENT]) {
      browser.window.addEventListener(event, () => notifications.push(event));
    }
    let open = true;
    let saves = 0;
    let tab: Parameters<typeof SettingsModal>[0]['initialTab'] = 'time-casting';
    const render = () => harness.render(() => SettingsModal({
      open, initialTab: tab, preferences: initialPrefs, birthPlaceModal: {} as never, onOpenAiConnect() {},
      onOpenChange(next) { open = next; },
      onSaveAll(prefs, rules) {
        saves++;
        assert.deepEqual(readWorkspacePreferences(), prefs);
        assert.deepEqual(loadGlobalRules(), rules);
        // This is the same save/publish order as the WorkspaceApp callback.
        saveWorkspacePreferences(prefs);
        saveGlobalRules(rules);
      },
    }));
    const done = () => (findProps(render(), ({ children }) => children === '完成')!.onClick as () => void)();
    const timeCasting = () => findProps(render(), (props) => 'onUpdateCastingRule' in props)!;
    const openAt = (page: typeof tab) => {
      open = false;
      render();
      tab = page;
      open = true;
      render();
    };
    const goTo = (label: string) => {
      const page = findProps(render(), (props) => props.type === 'button' &&
        Boolean(findProps(props.children, (child) => child.children === label)));
      (page!.onClick as () => void)();
    };
    const errorText = () => findProps(render(), ({ role }) => role === 'alert')?.children;

    await t.test('quota failure rolls back prior writes, leaves modal open and publishes nothing until retry', () => {
      render();
      const originalPrefs = browser.storage.getItem(prefsKey);
      const originalRules = browser.storage.getItem(GLOBAL_RULES_STORAGE_KEY);

      browser.failWritesTo(GLOBAL_RULES_STORAGE_KEY);
      (timeCasting().onUpdateTimeRule as (key: string, value: string) => void)('defaultTimeStandard', 'true-solar');
      assert.equal(open, true);
      assert.match(String(errorText()), /保存设置失败.*存储空间不足.*重试/);
      assert.equal(saves, 0);
      assert.deepEqual(notifications, []);
      assert.equal(browser.storage.getItem(GLOBAL_RULES_STORAGE_KEY), originalRules);
      assert.equal(loadGlobalRules().time.defaultTimeStandard, 'beijing');
      assert.equal((timeCasting().rulesDraft as GlobalRulesSettings).time.defaultTimeStandard, 'true-solar');

      browser.failWritesTo();
      goTo('外观与常用');
      const general = findProps(render(), (props) => 'colorScheme' in props)!;
      (general.setDraft as (prefs: ReturnType<typeof readWorkspacePreferences>) => void)({ ...initialPrefs, theme: 'indigo' });
      assert.equal(saves, 1);
      assert.equal(readWorkspacePreferences().theme, 'indigo');
      assert.equal(loadGlobalRules().time.defaultTimeStandard, 'true-solar');
      assert.deepEqual(notifications, ['mingyu:theme-changed', GLOBAL_RULES_CHANGED_EVENT]);

      browser.failWritesTo(EXTERNAL_AI_JUMP_STORAGE_KEY);
      goTo('AI 模型');
      const ai = findProps(render(), (props) => 'quickJumpDraft' in props)!;
      (ai.setQuickJumpDraft as (next: unknown) => void)({ ...loadExternalAiQuickJumpSettings(), enabled: false });
      assert.equal(open, true);
      assert.match(String(errorText()), /保存设置失败.*存储空间不足.*重试/);
      assert.equal(browser.storage.getItem(EXTERNAL_AI_JUMP_STORAGE_KEY), null);
      assert.equal(browser.storage.getItem(prefsKey) !== originalPrefs, true);

      browser.failWritesTo();
      (findProps(render(), (props) => 'quickJumpDraft' in props)!.setQuickJumpDraft as (next: unknown) => void)({
        ...loadExternalAiQuickJumpSettings(), enabled: false,
      });
      assert.equal(errorText(), undefined);
      assert.equal(loadExternalAiQuickJumpSettings().enabled, false);
      assert.deepEqual(notifications, ['mingyu:theme-changed', GLOBAL_RULES_CHANGED_EVENT, EXTERNAL_AI_JUMP_CHANGED_EVENT]);
      done();
      assert.equal(open, false);
    });

    await t.test('a pending casting edit preserves a backup restored in another tab on retry', async () => {
      saveGlobalRules(initialRules);
      openAt('time-casting');
      browser.failWritesTo(GLOBAL_RULES_STORAGE_KEY);
      (timeCasting().onUpdateCastingRule as (key: string, value: string) => void)('preferManualMode', 'manual');
      assert.match(String(errorText()), /保存设置失败/);
      browser.failWritesTo();

      // Tab B shares storage with Tab A, and its custom backup events stay in Tab B.
      const tabB = Object.assign(new EventTarget(), { localStorage: browser.storage });
      (globalThis as { window: unknown }).window = tabB;
      try {
        assert.equal((await restoreRules(restoredTime)).settingsRestored, 1);
      } finally {
        (globalThis as { window: unknown }).window = browser.window;
      }
      assert.equal((timeCasting().rulesDraft as GlobalRulesSettings).time.defaultTimeStandard, 'beijing');
      (timeCasting().onUpdateCastingRule as (key: string, value: string) => void)('preferManualMode', 'manual');
      assert.equal(errorText(), undefined);
      assert.equal(saves, 2);
      assert.deepEqual(loadGlobalRules().time, restoredTime);
      assert.equal(loadGlobalRules().casting.preferManualMode, 'manual');
    });

    await t.test('a conflicting edit keeps the restored value and shows a Chinese conflict message', async () => {
      saveGlobalRules(initialRules);
      openAt('time-casting');
      browser.failWritesTo(GLOBAL_RULES_STORAGE_KEY);
      (timeCasting().onUpdateDefaultPlace as (place: object) => void)({
        displayName: '上海市', longitude: 121.4737, latitude: 31.2304,
      });
      browser.failWritesTo();
      assert.equal((await restoreRules(restoredTime)).settingsRestored, 1);
      (timeCasting().onUpdateDefaultPlace as (place: object) => void)({
        displayName: '上海市', longitude: 121.4737, latitude: 31.2304,
      });
      assert.equal(open, true);
      assert.equal(saves, 2);
      assert.match(String(errorText()), /其他页面修改.*冲突/);
      assert.deepEqual(loadGlobalRules().time, restoredTime);
      assert.equal((timeCasting().rulesDraft as GlobalRulesSettings).time.defaultPlaceDisplayName, '上海市');
    });

    await t.test('simultaneous auto-saves in two tabs preserve casting and time edits under the same Web Lock', async () => {
      const { SettingsModal: SecondTabModal } = await import(
        new URL('../../src/app/components/SettingsModal.tsx?r11-tab-b', import.meta.url).href
      ) as typeof import('../../src/app/components/SettingsModal');
      saveGlobalRules(initialRules);
      openAt('time-casting');
      let secondOpen = true;
      const secondPublications: GlobalRulesSettings[] = [];
      const renderSecond = () => secondTabHarness.render(() => SecondTabModal({
        open: secondOpen, initialTab: 'time-casting', preferences: initialPrefs, birthPlaceModal: {} as never,
        onOpenChange(next) { secondOpen = next; },
        onOpenAiConnect() {},
        onSaveAll(_prefs, rules) {
          assert.deepEqual(loadGlobalRules(), rules);
          secondPublications.push(rules);
        },
      }));
      renderSecond();
      const secondTime = findProps(renderSecond(), ({ onUpdateTimeRule }) => Boolean(onUpdateTimeRule))!;

      const requests: string[] = [];
      const pendingLocks: Promise<unknown>[] = [];
      const gate = Promise.withResolvers<void>();
      let tail = gate.promise;
      let held = false;
      Object.assign(browser.window, { navigator: { locks: {
        request<T>(name: string, write: () => T | Promise<T>) {
          requests.push(name);
          const pending = tail.then(async () => {
            assert.equal(held, false);
            held = true;
            try { return await write(); } finally { held = false; }
          });
          pendingLocks.push(pending);
          tail = pending.then(() => {}, () => {});
          return pending;
        },
      } } });
      const checkedWrites: Array<[boolean, string]> = [];
      const rawSetItem = browser.storage.setItem;
      browser.storage.setItem = (key, value) => {
        if (key === GLOBAL_RULES_STORAGE_KEY) checkedWrites.push([held, value]);
        rawSetItem(key, value);
      };

      try {
        (timeCasting().onUpdateCastingRule as (key: string, value: string) => void)('preferManualMode', 'manual');
        (secondTime.onUpdateTimeRule as (key: string, value: string) => void)('defaultTimeStandard', 'true-solar');
        assert.deepEqual(requests, ['mingyu_settings_write', 'mingyu_settings_write']);
        assert.deepEqual(checkedWrites, []);
        assert.equal(saves, 2);
        gate.resolve();
        await Promise.all(pendingLocks);
        assert.equal(open, true);
        assert.equal(secondOpen, true);
        assert.equal(saves, 3);
        assert.equal(secondPublications.length, 1);
        assert.equal(loadGlobalRules().casting.preferManualMode, 'manual');
        assert.equal(loadGlobalRules().time.defaultTimeStandard, 'true-solar');
        assert.deepEqual(checkedWrites.map(([underLock, raw]) => {
          const rules: GlobalRulesSettings = JSON.parse(raw);
          return [underLock, rules.casting.preferManualMode, rules.time.defaultTimeStandard];
        }), [[true, 'manual', 'beijing'], [true, 'manual', 'true-solar']]);

        const restore = importLocalDataBackupAsync(rulesBackup(restoredTime));
        assert.equal(requests.at(-1), 'mingyu_settings_write');
        assert.equal(checkedWrites.length, 2);
        assert.equal((await restore).settingsRestored, 1);
        assert.equal(checkedWrites.at(-1)?.[0], true);
        assert.deepEqual(loadGlobalRules().time, restoredTime);
      } finally {
        gate.resolve();
        await Promise.allSettled(pendingLocks);
        browser.storage.setItem = rawSetItem;
        Reflect.deleteProperty(browser.window, 'navigator');
      }
    });
  });

  test('settings writes queue locally without Web Locks and a rejected write releases the queue', async (t) => {
    browserFixture(t);
    const gate = Promise.withResolvers<void>();
    const order: string[] = [];
    const first = withSettingsWriteLock(async () => {
      order.push('first start');
      await gate.promise;
      order.push('first end');
      throw new Error('write failed');
    });
    const firstFailed = assert.rejects(first, /write failed/);
    const second = withSettingsWriteLock(() => order.push('second'));
    assert.deepEqual(order, ['first start']);
    gate.resolve();
    await firstFailed;
    await second;
    assert.deepEqual(order, ['first start', 'first end', 'second']);
    assert.equal(withSettingsWriteLock(() => 'immediate'), 'immediate');
  });
});
