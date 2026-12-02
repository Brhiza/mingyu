import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import * as fs from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import vm from 'node:vm';
import type { ConfigEnv, Plugin, UserConfig } from 'vite';
import { OFFLINE_CARD_BACKS } from '../src/shared/offline-manifest-rules';
import {
  ACTIVE_CASE_ID_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY,
  MAX_PERSONAL_CASES, PERSONAL_CASES_STORAGE_KEY, createDefaultPersonalCase, encodeBackupPayload,
} from '../src/v2-ui/history-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../src/v2-ui/history-db';
import { WEB_AI_STORAGE_KEYS } from '../src/web-ai';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function mockImports(t: TestContext, modules: Record<string, Record<string, object>>) {
  const registry = `r7-test:${t.name}`;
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

const origin = 'https://mingyu.example';
const version = '1234abcd';
const entry = '/assets/index-r7.js';
const styles = '/assets/index-r7.css';
const dependency = '/assets/vendor-r7.js';
const theme = '/theme-init.js';
const script = 'export const ready = true;';
const corruptScript = script.replace('true', '????');
const css = ':root { color: black; }';
const themeScript = 'document.title = "App";';
const shell = `<div id="v2-workspace-root"></div><script type="module" src="${entry}"></script>`;
const staticBucket = (buildVersion = version) => `mingyu-v2-static-${buildVersion}`;
const integrityUrl = '/_mingyu/cache-shell-integrity';
const digest = (body: string) => createHash('sha256').update(body).digest('hex');

function asset(body: string, contentType: string) {
  return new Response(body, { headers: {
    'content-type': contentType, 'content-length': String(Buffer.byteLength(body)),
  } });
}

function shellAsset(path: string) {
  if (path === entry) return asset(script, 'text/javascript');
  if (path === styles) return asset(css, 'text/css');
  if (path === dependency) return asset('export {}', 'text/javascript');
  if (path === theme) return asset(themeScript, 'text/javascript');
  if (path.endsWith('.png')) return asset('icon', 'image/png');
  if (path.endsWith('.webmanifest')) return asset('{}', 'application/manifest+json');
  return asset(shell, 'text/html');
}

function memoryCaches() {
  type Key = string | { url: string };
  const key = (request: Key) => new URL(typeof request === 'string' ? request : request.url, origin).pathname;
  const buckets = new Map<string, Map<string, Response>>();
  return {
    async keys() { return [...buckets.keys()]; },
    async open(name: string) {
      const bucket = buckets.get(name) ?? new Map<string, Response>();
      buckets.set(name, bucket);
      return {
        async match(request: Key) { return bucket.get(key(request))?.clone(); },
        async put(request: Key, response: Response) { bucket.set(key(request), response.clone()); },
        async delete(request: Key) { return bucket.delete(key(request)); },
      };
    },
  };
}

function startWorker(source: string, caches: ReturnType<typeof memoryCaches>, fetchAsset: (path: string) => Response) {
  type RequestLike = { url: string; method: string; mode: string; destination: string };
  type WorkerEvent = {
    data?: { type: string; repair: boolean };
    request?: RequestLike;
    ports?: { postMessage(data: { shell: boolean }): void }[];
    waitUntil(work: Promise<unknown>): void;
    respondWith?(work: Promise<Response>): void;
  };
  const listeners = new Map<string, (event: WorkerEvent) => void>();
  vm.runInNewContext(source, {
    URL, Response, caches, crypto: webcrypto, setTimeout, clearTimeout,
    fetch: async (input: string | RequestLike) => fetchAsset(typeof input === 'string' ? input : new URL(input.url).pathname),
    self: {
      location: { origin },
      addEventListener: (name: string, listener: (event: WorkerEvent) => void) => listeners.set(name, listener),
    },
  });
  return {
    install() {
      let work!: Promise<unknown>;
      listeners.get('install')!({ waitUntil: (pending) => { work = pending; } });
      return work;
    },
    async probe(repair = false) {
      let work!: Promise<unknown>;
      let shell = false;
      listeners.get('message')!({
        data: { type: 'CHECK_OFFLINE_SHELL', repair },
        ports: [{ postMessage: (reply) => { shell = reply.shell; } }],
        waitUntil: (pending) => { work = pending; },
      });
      await work;
      return shell;
    },
    fetch(path: string) {
      let work!: Promise<Response>;
      listeners.get('fetch')!({
        request: { url: origin + path, method: 'GET', mode: 'cors', destination: 'script' },
        waitUntil() {},
        respondWith: (pending) => { work = pending; },
      });
      return work;
    },
  };
}

const workerSource = () => fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

test('the Vite stamp pins emitted scripts, CSS and theme bytes and the worker rejects a corrupt origin response', async (t) => {
  const dir = '/r7-test-out';
  const files = new Map(Object.entries({
    [join(dir, 'index.html')]: shell,
    [join(dir, 'manifest.webmanifest')]: '{}',
    [join(dir, entry)]: script,
    [join(dir, styles)]: css,
    [join(dir, dependency)]: 'export {}',
    [join(dir, theme)]: themeScript,
    [join(dir, '.vite/manifest.json')]: JSON.stringify({
      'index.html': { file: entry.slice(1), css: [styles.slice(1)], imports: ['vendor'] },
      vendor: { file: dependency.slice(1) },
    }),
    ...Object.fromEntries(OFFLINE_CARD_BACKS.map((path) => [join(dir, path), 'card'])),
  }));
  mockImports(t, {
    'vite.config.ts': {
      'node:fs': {
        existsSync: (path: string) => path.startsWith(dir) ? path === join(dir, 'assets') : fs.existsSync(path),
        readdirSync: (path: string) => path === join(dir, 'assets')
          ? [entry, styles, dependency].map((url) => url.split('/').at(-1)) : fs.readdirSync(path),
        readFileSync(path: string, encoding?: BufferEncoding) {
          if (!path.startsWith(dir)) return fs.readFileSync(path, encoding);
          assert.ok(files.has(path), path);
          const content = files.get(path)!;
          return encoding ? content : Buffer.from(content);
        },
        statSync: (path: string) => ({ size: Buffer.byteLength(files.get(path)!) }),
        writeFileSync: (path: string, content: string) => files.set(path, content),
      },
    },
  });
  const { default: config } = await import('../vite.config');
  assert.equal(typeof config, 'function');
  const resolved = (config as (env: ConfigEnv) => UserConfig)({ command: 'build', mode: 'production' });
  const plugin = resolved.plugins?.find((item) =>
    item && typeof item === 'object' && 'name' in item && item.name === 'mingyu-sw-version-stamp') as Plugin;
  assert.equal(typeof plugin?.writeBundle, 'function');
  const stamp = plugin.writeBundle as (out: { dir: string }, bundle: object) => void;
  stamp({ dir }, {});
  const source = files.get(join(dir, 'sw.js'))!;
  const manifest = JSON.parse(files.get(join(dir, 'pwa-offline-manifest.json'))!);
  assert.doesNotMatch(source, /__MINGYU_SHELL_INTEGRITY__/);

  const caches = memoryCaches();
  let badPath = entry;
  const worker = startWorker(source, caches, (path) => path === badPath
    ? asset(corruptScript, 'text/javascript') : shellAsset(path));
  await assert.rejects(worker.install(), /Invalid application shell asset: \/assets\/index-r7\.js/);
  assert.deepEqual(await caches.keys(), []);
  badPath = theme;
  await assert.rejects(worker.install(), /Invalid application shell asset: \/theme-init\.js/);
  badPath = '';
  await worker.install();
  const cache = await caches.open(staticBucket(manifest.version));
  assert.deepEqual(await (await cache.match(integrityUrl))?.json(), {
    [entry]: digest(script), [styles]: digest(css), [dependency]: digest('export {}'), [theme]: digest(themeScript),
  });

  await cache.delete(entry);
  // Embedded pins still apply after cache metadata is lost or replaced.
  await cache.put(integrityUrl, asset(JSON.stringify({ [entry]: digest(corruptScript) }), 'application/json'));
  const restarted = startWorker(source, caches, (path) => path === badPath
    ? asset(corruptScript, 'text/javascript') : shellAsset(path));
  badPath = entry;
  assert.equal(await restarted.probe(true), false);
  assert.equal((await restarted.fetch(entry)).type, 'error');
  assert.equal(await cache.match(entry), undefined);
  badPath = '';
  assert.equal(await restarted.probe(true), true);
  assert.equal(await (await restarted.fetch(entry)).text(), script);

  files.set(join(dir, entry), script + '\n');
  stamp({ dir }, {});
  assert.notEqual(JSON.parse(files.get(join(dir, 'pwa-offline-manifest.json'))!).version, manifest.version);
});

test('an unstamped worker replaces a transient runtime hash when fetching an evicted shell script', async () => {
  const source = workerSource().replace('__MINGYU_SW_VERSION__', version)
    .replace("'__MINGYU_PRECACHE_ASSETS__'", JSON.stringify([entry, styles]));
  const caches = memoryCaches();
  const badOrigin = () => asset(corruptScript, 'text/javascript');
  const corruptCss = css.replace('black', '!!!!!');
  const initial = new Map([[entry, badOrigin()], [styles, asset(corruptCss, 'text/css')]]);
  await startWorker(source, caches, (path) => initial.get(path) ?? shellAsset(path)).install();
  const cache = await caches.open(staticBucket());
  const before = await (await cache.match(integrityUrl))?.json();
  assert.equal(before[entry], digest(corruptScript));
  assert.equal(before[styles], digest(corruptCss));
  await cache.delete(entry);
  await cache.delete(styles);

  const worker = startWorker(source, caches, shellAsset);
  assert.equal(await worker.probe(), false);
  assert.equal(await (await worker.fetch(entry)).text(), script);
  assert.equal(await worker.probe(true), true);
  assert.equal((await cache.match(entry))?.headers.get('x-mingyu-shell-sha256'), digest(script));
  const after = await (await cache.match(integrityUrl))?.json();
  assert.equal(after[entry], digest(script));
  assert.equal(after[styles], digest(css));
  const offline = startWorker(source, caches, () => assert.fail('offline cache should be readable'));
  assert.equal(await offline.probe(), true);
  await cache.put(entry, badOrigin());
  assert.equal(await offline.probe(), false);
});

function memoryStorage(t: TestContext, beforeWrite = (_key: string) => {}) {
  const values = new Map<string, string>();
  const storage: Storage = {
    get length() { return values.size; },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) { beforeWrite(key); values.set(key, value); },
    removeItem: (key: string) => values.delete(key),
    clear: () => values.clear(),
  };
  setGlobal(t, 'localStorage', storage);
  return storage;
}

test('selecting case A preserves a birth edit to case B committed by another tab', async (t) => {
  let saveFromOtherTab: (() => void) | undefined;
  let deniedKey: string | undefined;
  const storage = memoryStorage(t, (key) => {
    if (key === deniedKey) throw new DOMException('Storage full', 'QuotaExceededError');
    if (key !== ACTIVE_CASE_ID_STORAGE_KEY) return;
    const save = saveFromOtherTab;
    saveFromOtherTab = undefined;
    save?.();
  });
  const { deletePersonalCase, loadPersonalCases, personalCaseRecencyKey, savePersonalCase, setActiveCaseId } =
    await import('../src/v2-ui/cases-store');
  const { buildLocalDataBackupAsync, importLocalDataBackupAsync } = await import('../src/v2-ui/data-backup');
  const old = '2020-01-01T00:00:00.000Z';
  const first = createDefaultPersonalCase({ id: 'A', year: '1990', updatedAt: old, lastUsedAt: old });
  const second = createDefaultPersonalCase({ id: 'B', year: '1991', updatedAt: old, lastUsedAt: old });
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([first, second]));
  let afterEdit: string | null = null;
  saveFromOtherTab = () => {
    savePersonalCase({ year: '1994', month: '3', day: '17' }, 'B');
    afterEdit = storage.getItem(PERSONAL_CASES_STORAGE_KEY);
  };

  const selected = setActiveCaseId('A');
  assert.ok(afterEdit);
  assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), afterEdit);
  assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), 'A');
  assert.equal(selected.updatedAt, old);
  assert.ok(selected.lastUsedAt && selected.lastUsedAt > old);
  assert.equal(storage.getItem(personalCaseRecencyKey('A')), selected.lastUsedAt);
  storage.setItem(personalCaseRecencyKey('B'), old);
  const cases = new Map(loadPersonalCases().map((person) => [person.id, person]));
  assert.equal(cases.get('A')?.lastUsedAt, selected.lastUsedAt);
  assert.deepEqual([cases.get('B')?.year, cases.get('B')?.month, cases.get('B')?.day], ['1994', '3', '17']);
  assert.equal(cases.get('B')?.lastUsedAt, cases.get('B')?.updatedAt);

  const backup = await buildLocalDataBackupAsync(storage);
  assert.equal(Object.hasOwn(backup.items, personalCaseRecencyKey('A')), false);
  const exported = JSON.parse(backup.items[PERSONAL_CASES_STORAGE_KEY]!) as typeof first[];
  assert.equal(exported.find(({ id }) => id === 'A')?.lastUsedAt, selected.lastUsedAt);
  deletePersonalCase('A');
  assert.equal(storage.getItem(personalCaseRecencyKey('A')), null);
  storage.clear();
  assert.equal(storage.getItem(personalCaseRecencyKey('B')), null);
  assert.equal((await importLocalDataBackupAsync(JSON.stringify(backup), storage)).personalCasesAdded, 2);
  assert.equal(loadPersonalCases().find(({ id }) => id === 'A')?.lastUsedAt, selected.lastUsedAt);

  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([first]));
  deniedKey = personalCaseRecencyKey('A');
  assert.equal(setActiveCaseId('A').lastUsedAt, old);
  assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), 'A');
});

test('cross-tab case saves preserve both edits and a later deletion through stale array writes', async (t) => {
  let fromOtherTab: (() => void) | undefined;
  const storage = memoryStorage(t, (key) => {
    if (key !== PERSONAL_CASES_STORAGE_KEY) return;
    const write = fromOtherTab;
    fromOtherTab = undefined;
    write?.();
  });
  const { deletePersonalCase, loadPersonalCases, savePersonalCase, togglePersonalCasePin } = await import('../src/v2-ui/cases-store');
  const { buildLocalDataBackup, importLocalDataBackup } = await import('../src/v2-ui/data-backup');
  const old = '2020-01-01T00:00:00.000Z';
  const first = createDefaultPersonalCase({ id: 'A', year: '1990', updatedAt: old });
  const second = createDefaultPersonalCase({ id: 'B', year: '1991', updatedAt: old });
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([first, second]));

  fromOtherTab = () => savePersonalCase({ year: '1995' }, 'B');
  savePersonalCase({ year: '1996' }, 'A');
  const birthYears = (rows: Array<{ id: string; year: string }>) =>
    Object.fromEntries(rows.map(({ id, year }) => [id, year]));
  assert.deepEqual(birthYears(loadPersonalCases()), { A: '1996', B: '1995' });
  const backup = buildLocalDataBackup(storage);
  assert.deepEqual(Object.keys(backup.items), [PERSONAL_CASES_STORAGE_KEY]);
  assert.deepEqual(birthYears(JSON.parse(backup.items[PERSONAL_CASES_STORAGE_KEY]!)), { A: '1996', B: '1995' });

  fromOtherTab = () => togglePersonalCasePin('B');
  savePersonalCase({ year: '1997' }, 'A');
  assert.equal(loadPersonalCases().find(({ id }) => id === 'B')?.pinned, true);

  fromOtherTab = () => deletePersonalCase('B');
  savePersonalCase({ year: '1998' }, 'A');
  assert.deepEqual(birthYears(loadPersonalCases()), { A: '1998' });
  const afterDeletion = buildLocalDataBackup(storage);
  assert.deepEqual(birthYears(JSON.parse(afterDeletion.items[PERSONAL_CASES_STORAGE_KEY]!)), { A: '1998' });

  assert.equal(importLocalDataBackup(JSON.stringify(backup), storage).personalCasesAdded, 1);
  assert.deepEqual(birthYears(loadPersonalCases()), { A: '1998', B: '1995' });
  storage.clear();
  assert.deepEqual(loadPersonalCases(), []);

  fromOtherTab = () => savePersonalCase({ name: 'Second tab', year: '1991' });
  savePersonalCase({ name: 'First tab', year: '1990' });
  const names = (rows: Array<{ name: string }>) => rows.map(({ name }) => name).sort();
  assert.deepEqual(names(loadPersonalCases()), ['First tab', 'Second tab']);
  assert.deepEqual(names(JSON.parse(buildLocalDataBackup(storage).items[PERSONAL_CASES_STORAGE_KEY]!)),
    ['First tab', 'Second tab']);
});

test('an evicted per-case record stays removed when capacity becomes available again', async (t) => {
  const storage = memoryStorage(t);
  const { deletePersonalCase, loadPersonalCases, savePersonalCase } = await import('../src/v2-ui/cases-store');
  const oldest = savePersonalCase({ name: 'Oldest' });
  const newer = new Date(Date.parse(oldest.updatedAt) + 1000).toISOString();
  const otherCases = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
    createDefaultPersonalCase({ id: `case-${index}`, updatedAt: newer, lastUsedAt: newer }));
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([oldest, ...otherCases]));

  const added = savePersonalCase({ name: 'Newest' });
  assert.equal(loadPersonalCases().length, MAX_PERSONAL_CASES);
  const remaining = deletePersonalCase(added.id);
  assert.equal(remaining.length, MAX_PERSONAL_CASES - 1);
  assert.equal(remaining.some(({ id }) => id === oldest.id), false);
});

test('concurrent saves into the last personal-case slot survive backup and restore', async (t) => {
  let saveFromTabB: (() => void) | undefined;
  const storage = memoryStorage(t, (key) => {
    if (key !== PERSONAL_CASES_STORAGE_KEY) return;
    const save = saveFromTabB;
    saveFromTabB = undefined;
    save?.();
  });
  const { deletePersonalCase, loadPersonalCases, mergeStoredPersonalCaseRows, personalCaseRecencyKey, savePersonalCase } =
    await import('../src/v2-ui/cases-store');
  const { buildLocalDataBackup, importLocalDataBackup } = await import('../src/v2-ui/data-backup');
  const baseTime = Date.parse('2020-01-01T00:00:00.000Z');
  const originals = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) => {
    const time = new Date(baseTime + index).toISOString();
    return createDefaultPersonalCase({ id: `original-${index}`, pinned: index === 0, createdAt: time, updatedAt: time });
  });
  const [pinned, recentlyUsed, oldestUnpinned] = originals;
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(originals));
  storage.setItem(personalCaseRecencyKey(recentlyUsed.id), '2021-01-01T00:00:00.000Z');

  let tabB: ReturnType<typeof savePersonalCase> | undefined;
  saveFromTabB = () => { tabB = savePersonalCase({ name: 'Tab B' }); };
  const tabA = savePersonalCase({ name: 'Tab A' });
  assert.ok(tabB);
  const ids = (rows: unknown[]) => rows.map((row) => (row as { id: string }).id);
  const expected = ids(loadPersonalCases());
  assert.equal(expected.length, MAX_PERSONAL_CASES);
  assert.equal(expected[0], pinned.id);
  assert.ok(expected.includes(recentlyUsed.id));
  assert.deepEqual(new Set(expected.slice(1, 3)), new Set([tabA.id, tabB.id]));
  assert.ok(!expected.includes(oldestUnpinned.id));
  const backup = buildLocalDataBackup(storage);
  assert.deepEqual(ids(JSON.parse(backup.items[PERSONAL_CASES_STORAGE_KEY]!)), expected);
  assert.equal(deletePersonalCase(tabA.id).length, MAX_PERSONAL_CASES - 1);

  storage.clear();
  const restored = importLocalDataBackup(JSON.stringify(backup), storage);
  assert.equal(restored.personalCasesAdded, MAX_PERSONAL_CASES);
  assert.deepEqual(restored.failedItems, []);
  assert.deepEqual(ids(loadPersonalCases()), expected);

  // Old backups could append the second tab's case after 200 other rows.
  const oversized = JSON.stringify([tabA, ...originals, tabB]);
  storage.clear();
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([tabA, ...originals]));
  storage.setItem(`mingyu.v2.personalCase:${tabB.id}`, JSON.stringify(tabB));
  storage.setItem(personalCaseRecencyKey(recentlyUsed.id), '2021-01-01T00:00:00.000Z');
  assert.deepEqual(ids(mergeStoredPersonalCaseRows([tabA, ...originals], storage)), expected);
  assert.deepEqual(ids(loadPersonalCases()), expected);
  assert.deepEqual(ids(JSON.parse(buildLocalDataBackup(storage).items[PERSONAL_CASES_STORAGE_KEY]!)), expected);

  storage.clear();
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(originals));
  storage.setItem(personalCaseRecencyKey(recentlyUsed.id), '2021-01-01T00:00:00.000Z');
  const legacy = importLocalDataBackup(JSON.stringify(encodeBackupPayload({ [PERSONAL_CASES_STORAGE_KEY]: oversized })), storage);
  assert.equal(legacy.personalCasesAdded, 2);
  assert.deepEqual(ids(loadPersonalCases()), expected);
});

test('a concurrent save that loses the last slot rolls back only its own case', async (t) => {
  let saveFromTabB: (() => void) | undefined;
  const storage = memoryStorage(t, (key) => {
    if (key !== PERSONAL_CASES_STORAGE_KEY) return;
    const save = saveFromTabB;
    saveFromTabB = undefined;
    save?.();
  });
  const { loadPersonalCases, savePersonalCase } = await import('../src/v2-ui/cases-store');
  const originals = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
    createDefaultPersonalCase({ id: `pinned-${index}`, pinned: true, createdAt: '2020-01-01T00:00:00.000Z' }));
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(originals));
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2021-01-01T00:00:00.000Z') });

  let tabB: ReturnType<typeof savePersonalCase> | undefined;
  saveFromTabB = () => {
    t.mock.timers.tick(1);
    tabB = savePersonalCase({ name: 'Tab B' });
  };
  assert.throws(() => savePersonalCase({ name: 'Tab A' }), {
    message: '档案已达上限，请取消置顶或删除一条档案后重试。',
  });

  assert.ok(tabB);
  const cases = loadPersonalCases();
  assert.deepEqual(cases.slice(0, -1).map(({ id }) => id).sort(), originals.map(({ id }) => id).sort());
  assert.equal(cases.at(-1)?.id, tabB.id);
  const caseKeys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
    .filter((key) => key?.startsWith('mingyu.v2.personalCase:'));
  assert.deepEqual(caseKeys, [`mingyu.v2.personalCase:${tabB.id}`]);
  assert.ok(!storage.getItem(PERSONAL_CASES_STORAGE_KEY)?.includes('Tab A'));
});

test('personal case mutations leave legacy cases intact after storage read failures', async (t) => {
  const storage = memoryStorage(t);
  const { deletePersonalCase, loadPersonalCases, savePersonalCase, togglePersonalCasePin } =
    await import('../src/v2-ui/cases-store');
  const originals = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
    createDefaultPersonalCase({ id: `legacy-${index}` }));
  const legacy = JSON.stringify(originals);
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, legacy);

  const getItem = storage.getItem;
  const cause = new DOMException('Storage read failed', 'InvalidStateError');
  let faultKey: string | undefined;
  t.mock.method(storage, 'getItem', (key: string) => {
    if (key === faultKey) {
      faultKey = undefined;
      throw cause;
    }
    return getItem(key);
  });
  const readError = /读取本地档案失败/;
  for (const mutate of [
    () => savePersonalCase({ name: 'New case' }),
    () => savePersonalCase({ year: '2000' }, originals[0].id),
    () => deletePersonalCase(originals[0].id),
    () => togglePersonalCasePin(originals[0].id),
  ]) {
    faultKey = PERSONAL_CASES_STORAGE_KEY;
    assert.throws(mutate, readError);
    assert.equal(faultKey, undefined);
    assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), legacy);
    assert.equal(storage.length, 1);
  }

  faultKey = `mingyu.v2.personalCase:${originals[0].id}`;
  assert.throws(() => savePersonalCase({}), readError);
  const enumerate = t.mock.method(storage, 'key', () => { throw cause; });
  assert.throws(() => savePersonalCase({}), readError);
  enumerate.mock.restore();
  assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), legacy);
  assert.equal(storage.length, 1);

  faultKey = PERSONAL_CASES_STORAGE_KEY;
  assert.deepEqual(loadPersonalCases(), []);
  assert.equal(loadPersonalCases().length, originals.length);
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, '{}');
  assert.throws(() => savePersonalCase({}), readError);
  assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), '{}');
});

test('a capacity eviction aborts when another tab pins or edits its chosen case', async (t) => {
  let concurrentEdit: (() => void) | undefined;
  const storage = memoryStorage(t, (key) => {
    if (key !== PERSONAL_CASES_STORAGE_KEY) return;
    const edit = concurrentEdit;
    concurrentEdit = undefined;
    edit?.();
  });
  const { loadPersonalCases, savePersonalCase, togglePersonalCasePin } = await import('../src/v2-ui/cases-store');
  const old = '2020-01-01T00:00:00.000Z';
  const pinned = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
    createDefaultPersonalCase({ id: `pinned-${index}`, pinned: true, createdAt: old, updatedAt: old }));
  const candidate = createDefaultPersonalCase({ id: 'X', createdAt: old, updatedAt: old });
  const capacityError = { message: '档案已达上限，请取消置顶或删除一条档案后重试。' };
  for (const pin of [true, false]) {
    storage.clear();
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([...pinned, candidate]));
    const edit = () => {
      if (pin) togglePersonalCasePin(candidate.id);
      else savePersonalCase({ year: '1998' }, candidate.id);
    };
    if (pin) {
      // The first tab read X to choose its eviction. Pin it before staging the deletion.
      const key = 'mingyu.v2.personalCase:X';
      let reads = 0;
      const getItem = storage.getItem;
      const pause = t.mock.method(storage, 'getItem', (currentKey: string) => {
        if (currentKey === key && ++reads === 2) {
          pause.mock.restore();
          edit();
        }
        return getItem(currentKey);
      });
    } else {
      concurrentEdit = edit;
    }
    assert.throws(() => savePersonalCase({ name: 'Tab A' }), capacityError);
    const cases = loadPersonalCases();
    assert.equal(cases.length, MAX_PERSONAL_CASES);
    assert.equal(cases.find(({ id }) => id === candidate.id)?.pinned, pin);
    assert.equal(cases.find(({ id }) => id === candidate.id)?.year, pin ? candidate.year : '1998');
    assert.equal(cases.some(({ name }) => name === 'Tab A'), false);
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    assert.deepEqual(keys.filter((key) => key?.startsWith('mingyu.v2.personalCase:')), ['mingyu.v2.personalCase:X']);
  }
});

test('backup import rolls back its capacity eviction if another tab edits the candidate', async (t) => {
  const storage = memoryStorage(t);
  const { loadPersonalCases, savePersonalCase } = await import('../src/v2-ui/cases-store');
  const { importLocalDataBackup } = await import('../src/v2-ui/data-backup');
  const old = '2020-01-01T00:00:00.000Z';
  const pinned = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
    createDefaultPersonalCase({ id: `pinned-${index}`, pinned: true }));
  const candidate = createDefaultPersonalCase({ id: 'eviction-candidate', year: '1990', createdAt: old, updatedAt: old });
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([...pinned, candidate]));
  const incoming = createDefaultPersonalCase({ id: 'from-backup', pinned: true });
  const backup = encodeBackupPayload({ [PERSONAL_CASES_STORAGE_KEY]: JSON.stringify([incoming]) });
  const getItem = storage.getItem;
  let reads = 0;
  const pause = t.mock.method(storage, 'getItem', (key: string) => {
    if (key === PERSONAL_CASES_STORAGE_KEY && ++reads === 2) {
      pause.mock.restore();
      savePersonalCase({ year: '1998' }, candidate.id);
    }
    return getItem(key);
  });

  const summary = importLocalDataBackup(JSON.stringify(backup), storage);

  assert.equal(summary.personalCasesAdded, 0);
  assert.deepEqual(summary.failedItems, [PERSONAL_CASES_STORAGE_KEY]);
  const cases = loadPersonalCases();
  assert.equal(cases.length, MAX_PERSONAL_CASES);
  assert.equal(cases.find(({ id }) => id === candidate.id)?.year, '1998');
  assert.equal(cases.some(({ id }) => id === incoming.id), false);
});

test('legacy case migration counts per-case records for capacity and duplicate IDs', async (t) => {
  const storage = memoryStorage(t);
  const { deletePersonalCase, loadPersonalCases } = await import('../src/v2-ui/cases-store');
  const { LEGACY_SYNC_MIGRATED_KEY, migrateLegacySyncStorage } = await import('../src/v2-ui/legacy-migration');
  const pinned = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
    createDefaultPersonalCase({ id: `pinned-${index}`, pinned: true }));
  const stored = createDefaultPersonalCase({ id: 'per-case', year: '2001' });
  const individualKey = `mingyu.v2.personalCase:${stored.id}`;
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(pinned));
  storage.setItem(individualKey, JSON.stringify(stored));
  storage.setItem('shiyue-cases', JSON.stringify([stored.id, 'legacy-pinned'].map((id) => ({
    id, date: '1995-03-12', isDefault: true,
  }))));

  const result = migrateLegacySyncStorage(storage);
  assert.equal(result.casesAdded, 0);
  assert.equal(result.casesSkippedCapacity, 1);
  assert.deepEqual(JSON.parse(storage.getItem(LEGACY_SYNC_MIGRATED_KEY)!), ['legacy-pinned']);
  assert.equal(loadPersonalCases().find(({ id }) => id === stored.id)?.year, '2001');

  deletePersonalCase(pinned[0].id);
  assert.equal(migrateLegacySyncStorage(storage).casesAdded, 1);
  const cases = loadPersonalCases();
  assert.equal(cases.length, MAX_PERSONAL_CASES);
  assert.equal(cases.find(({ id }) => id === 'legacy-pinned')?.pinned, true);
  assert.equal(cases.find(({ id }) => id === stored.id)?.year, '2001');
  assert.equal(storage.getItem(LEGACY_SYNC_MIGRATED_KEY), '1');
});

for (const pauseAt of ['active case read', 'case write'] as const) {
  test(`legacy migration preserves a peer save at capacity during the ${pauseAt}`, async (t) => {
    const storage = memoryStorage(t);
    const { loadPersonalCases, savePersonalCase } = await import('../src/v2-ui/cases-store');
    const { LEGACY_SYNC_MIGRATED_KEY, migrateLegacySyncStorage } = await import('../src/v2-ui/legacy-migration');
    const pinned = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
      createDefaultPersonalCase({ id: `pinned-${index}`, pinned: true }));
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(pinned));
    storage.setItem('shiyue-cases', JSON.stringify([{ id: 'v1-case', date: '1995-03-12', isDefault: true }]));

    const getItem = storage.getItem;
    let listReads = 0;
    let peer: ReturnType<typeof savePersonalCase> | undefined;
    const pause = t.mock.method(storage, 'getItem', (key: string) => {
      const shouldPause = pauseAt === 'active case read'
        ? key === 'shiyue-active-case-v1'
        : key === PERSONAL_CASES_STORAGE_KEY && ++listReads === 2;
      if (shouldPause) {
        pause.mock.restore();
        peer = savePersonalCase({ name: 'Peer V2' });
      }
      return getItem(key);
    });

    const result = migrateLegacySyncStorage(storage);
    assert.ok(peer);
    assert.equal(result.failed, undefined);
    assert.equal(result.casesAdded, 0);
    assert.equal(result.casesSkippedCapacity, 1);
    assert.equal(storage.getItem(LEGACY_SYNC_MIGRATED_KEY), '["v1-case"]');
    assert.equal(storage.getItem('mingyu.v2.personalCase:v1-case'), null);
    assert.equal(storage.getItem(`mingyu.v2.personalCase:${peer.id}`), JSON.stringify(peer));
    assert.equal(loadPersonalCases().length, MAX_PERSONAL_CASES);
    assert.equal(loadPersonalCases().find(({ id }) => id === peer!.id)?.name, 'Peer V2');
  });

  test(`overlapping legacy migration preserves a peer edit at capacity during the ${pauseAt}`, async (t) => {
    const storage = memoryStorage(t);
    const { loadPersonalCases, savePersonalCase, setActiveCaseId } = await import('../src/v2-ui/cases-store');
    const { LEGACY_SYNC_MIGRATED_KEY, migrateLegacySyncStorage } = await import('../src/v2-ui/legacy-migration');
    const existing = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
      createDefaultPersonalCase({ id: `existing-${index}` }));
    const caseKey = 'mingyu.v2.personalCase:v1-case';
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(existing));
    storage.setItem('shiyue-cases', JSON.stringify([{
      id: 'v1-case', name: 'Original V1', date: '1995-03-12', isDefault: true,
    }]));
    storage.setItem('shiyue-active-case-v1', 'v1-case');

    const getItem = storage.getItem;
    let listReads = 0;
    let peerRecord: string | null = null;
    let peerList: string | null = null;
    const peerActiveId = existing[0]!.id;
    const pause = t.mock.method(storage, 'getItem', (key: string) => {
      const shouldPause = pauseAt === 'active case read'
        ? key === 'shiyue-active-case-v1'
        : key === PERSONAL_CASES_STORAGE_KEY && ++listReads === 2;
      if (shouldPause) {
        pause.mock.restore();
        assert.equal(getItem(caseKey), null);
        assert.equal(migrateLegacySyncStorage(storage).casesAdded, 1);
        assert.equal(JSON.parse(getItem(caseKey)!).name, 'Original V1');
        assert.equal(loadPersonalCases().length, MAX_PERSONAL_CASES);
        assert.equal(getItem(LEGACY_SYNC_MIGRATED_KEY), '1');
        savePersonalCase({ name: 'Peer V2' }, 'v1-case');
        setActiveCaseId(peerActiveId);
        peerRecord = getItem(caseKey);
        peerList = getItem(PERSONAL_CASES_STORAGE_KEY);
      }
      return getItem(key);
    });

    const result = migrateLegacySyncStorage(storage);
    assert.ok(peerRecord);
    assert.equal(result.failed, undefined);
    assert.equal(result.casesAdded, 0);
    assert.equal(result.casesSkippedCapacity, 0);
    assert.equal(storage.getItem(caseKey), peerRecord);
    assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), peerList);
    assert.equal(JSON.parse(peerRecord).name, 'Peer V2');
    const cases = loadPersonalCases();
    assert.equal(cases.length, MAX_PERSONAL_CASES);
    assert.equal(cases.find(({ id }) => id === 'v1-case')?.name, 'Peer V2');
    assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), peerActiveId);
    assert.equal(storage.getItem(LEGACY_SYNC_MIGRATED_KEY), '1');
  });

  test(`overlapping legacy migration respects a peer deletion during the ${pauseAt}`, async (t) => {
    const storage = memoryStorage(t);
    const { deletePersonalCase, loadPersonalCases } = await import('../src/v2-ui/cases-store');
    const { LEGACY_SYNC_MIGRATED_KEY, migrateLegacySyncStorage } = await import('../src/v2-ui/legacy-migration');
    storage.setItem('shiyue-cases', JSON.stringify([{ id: 'v1-case', date: '1995-03-12' }]));

    const getItem = storage.getItem;
    let listReads = 0;
    let peerCasesAdded: number | undefined;
    const pause = t.mock.method(storage, 'getItem', (key: string) => {
      const shouldPause = pauseAt === 'active case read'
        ? key === 'shiyue-active-case-v1'
        : key === PERSONAL_CASES_STORAGE_KEY && ++listReads === 2;
      if (shouldPause) {
        pause.mock.restore();
        peerCasesAdded = migrateLegacySyncStorage(storage).casesAdded;
        deletePersonalCase('v1-case');
      }
      return getItem(key);
    });

    const result = migrateLegacySyncStorage(storage);
    assert.equal(peerCasesAdded, 1);
    assert.equal(result.casesAdded, 0);
    assert.equal(result.casesSkippedCapacity, 0);
    assert.equal(result.failed, pauseAt === 'case write' ? true : undefined);
    assert.equal(storage.getItem('mingyu.v2.personalCase:v1-case'), 'null');
    assert.deepEqual(loadPersonalCases(), []);
    assert.equal(storage.getItem(LEGACY_SYNC_MIGRATED_KEY), '1');
  });
}

test('a save retains pending legacy cases migrated after its initial read', async (t) => {
  const storage = memoryStorage(t);
  const { deletePersonalCase, loadPersonalCases, savePersonalCase } = await import('../src/v2-ui/cases-store');
  const { LEGACY_SYNC_MIGRATED_KEY, migrateLegacySyncStorage } = await import('../src/v2-ui/legacy-migration');
  const originals = Array.from({ length: MAX_PERSONAL_CASES }, (_, index) =>
    createDefaultPersonalCase({ id: `original-${index}`, pinned: true }));
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(originals));
  storage.setItem('shiyue-cases', JSON.stringify([{ id: 'v1-case', date: '1995-03-12' }]));
  assert.equal(migrateLegacySyncStorage(storage).casesSkippedCapacity, 1);
  assert.deepEqual(JSON.parse(storage.getItem(LEGACY_SYNC_MIGRATED_KEY)!), ['v1-case']);
  deletePersonalCase(originals[0].id);
  deletePersonalCase(originals[1].id);

  const getItem = storage.getItem;
  let reads = 0;
  const pause = t.mock.method(storage, 'getItem', (key: string) => {
    if (key === PERSONAL_CASES_STORAGE_KEY && ++reads === 2) {
      pause.mock.restore();
      assert.equal(migrateLegacySyncStorage(storage).casesAdded, 1);
    }
    return getItem(key);
  });

  const tabA = savePersonalCase({ name: 'Tab A' });
  assert.equal(storage.getItem(LEGACY_SYNC_MIGRATED_KEY), '1');
  assert.equal(JSON.parse(storage.getItem('mingyu.v2.personalCase:v1-case')!).id, 'v1-case');
  const cases = loadPersonalCases();
  assert.equal(cases.length, MAX_PERSONAL_CASES);
  assert.deepEqual(new Set(cases.map(({ id }) => id)), new Set([
    ...originals.slice(2).map(({ id }) => id), 'v1-case', tabA.id,
  ]));
  assert.deepEqual(JSON.parse(storage.getItem(PERSONAL_CASES_STORAGE_KEY)!).map(({ id }: { id: string }) => id),
    cases.map(({ id }) => id));
});

test('legacy case migration retries when its per-case write fails', async (t) => {
  const caseKey = 'mingyu.v2.personalCase:v1-case';
  let rejectCaseWrite = true;
  const storage = memoryStorage(t, (key) => {
    if (rejectCaseWrite && key === caseKey) throw new DOMException('Storage full', 'QuotaExceededError');
  });
  const { LEGACY_SYNC_MIGRATED_KEY, migrateLegacySyncStorage } = await import('../src/v2-ui/legacy-migration');
  storage.setItem('shiyue-cases', JSON.stringify([{ id: 'v1-case', date: '1995-03-12' }]));

  const failed = migrateLegacySyncStorage(storage);
  assert.equal(failed.failed, true);
  assert.equal(failed.casesAdded, 0);
  assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), null);
  assert.equal(storage.getItem(LEGACY_SYNC_MIGRATED_KEY), null);

  rejectCaseWrite = false;
  assert.equal(migrateLegacySyncStorage(storage).casesAdded, 1);
  assert.equal(JSON.parse(storage.getItem(caseKey)!).id, 'v1-case');
  assert.equal(storage.getItem(LEGACY_SYNC_MIGRATED_KEY), '1');
});

for (const action of ['edit', 'pin', 'array-only edit'] as const) {
  test(`an in-flight case ${action} respects a peer delete`, async (t) => {
    const storage = memoryStorage(t);
    const { deletePersonalCase, loadPersonalCases, savePersonalCase, togglePersonalCasePin } =
      await import('../src/v2-ui/cases-store');
    const person = savePersonalCase({ year: '1990' });
    if (action === 'pin') togglePersonalCasePin(person.id);
    const caseKey = `mingyu.v2.personalCase:${person.id}`;
    if (action === 'array-only edit') storage.removeItem(caseKey);
    const getItem = storage.getItem;
    let reads = 0;
    const pause = t.mock.method(storage, 'getItem', (key: string) => {
      if (key === PERSONAL_CASES_STORAGE_KEY && ++reads === 2) {
        pause.mock.restore();
        deletePersonalCase(person.id);
      }
      return getItem(key);
    });

    assert.throws(() => action === 'pin'
      ? togglePersonalCasePin(person.id)
      : savePersonalCase({ year: '1991' }, person.id), {
      message: '此档案已删除，无法保存原记录。可将当前资料另存为新档案。',
    });
    const stored = JSON.parse(storage.getItem(caseKey)!);
    const listed = JSON.parse(storage.getItem(PERSONAL_CASES_STORAGE_KEY)!);
    assert.equal(stored, null);
    assert.deepEqual(listed, []);
    assert.deepEqual(loadPersonalCases(), []);
  });
}

test('legacy sync migration retries transient V1 source read failures before writing progress', async (t) => {
  const storage = memoryStorage(t);
  const { LEGACY_SYNC_MIGRATED_KEY, migrateLegacySyncStorage } = await import('../src/v2-ui/legacy-migration');
  const getItem = storage.getItem;
  let faultKey: string | undefined;
  t.mock.method(storage, 'getItem', (key: string) => {
    if (key === faultKey) {
      faultKey = undefined;
      throw new DOMException('Storage read failed', 'InvalidStateError');
    }
    return getItem(key);
  });

  for (const key of ['shiyue-cases', 'guangxing-birth', 'shiyue-active-case-v1', 'shiyue-preferences', 'shiyue-ai-keys-v1']) {
    storage.clear();
    const usesFallbackBirth = key === 'guangxing-birth';
    const caseId = usesFallbackBirth ? 'legacy-guangxing-birth' : 'v1-case';
    if (usesFallbackBirth) storage.setItem(key, JSON.stringify({ date: '1995-03-12' }));
    else storage.setItem('shiyue-cases', JSON.stringify([{ id: caseId, date: '1995-03-12', isDefault: true }]));
    storage.setItem('shiyue-active-case-v1', caseId);
    storage.setItem('shiyue-preferences', JSON.stringify({
      aiConfig: { enabled: true, baseUrl: 'https://legacy.example.com/v1', model: 'test-model' },
    }));
    storage.setItem('shiyue-ai-keys-v1', '{}');
    faultKey = key;
    assert.equal(migrateLegacySyncStorage(storage).failed, true, key);
    assert.equal(storage.getItem(LEGACY_SYNC_MIGRATED_KEY), null);
    assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), null);
    assert.equal(storage.getItem(WEB_AI_STORAGE_KEYS.profiles), null);

    const retry = migrateLegacySyncStorage(storage);
    assert.equal(retry.casesAdded, 1);
    assert.equal(retry.activeCaseRestored, true);
    assert.equal(retry.aiProfilesAdded, 1);
    assert.equal(storage.getItem(LEGACY_SYNC_MIGRATED_KEY), '1');
  }
});

test('legacy history migration reads every V1 source before writing any progress marker', async (t) => {
  const storage = memoryStorage(t);
  setGlobal(t, 'indexedDB', undefined);
  const { LEGACY_HISTORY_MIGRATED_KEY, migrateLegacyHistoryToDb } = await import('../src/v2-ui/legacy-migration');
  const first = 'shiyue-history';
  const second = 'sydf-history';
  const getItem = storage.getItem;
  let faultKey: string | undefined;
  t.mock.method(storage, 'getItem', (key: string) => {
    if (key === faultKey) {
      faultKey = undefined;
      throw new DOMException('Storage read failed', 'InvalidStateError');
    }
    return getItem(key);
  });
  for (const [key, existingMarker] of [[second, null], [first, '1']] as const) {
    storage.clear();
    for (const source of [first, second]) {
      storage.setItem(source, JSON.stringify([{ id: source, kind: 'meihua', result: { title: '旧记录' } }]));
    }
    if (existingMarker) storage.setItem(LEGACY_HISTORY_MIGRATED_KEY, existingMarker);
    faultKey = key;

    const failed = await migrateLegacyHistoryToDb(storage);
    assert.equal(failed.failed, true);
    assert.equal(failed.historyAdded, 0);
    assert.equal(storage.getItem(LEGACY_HISTORY_MIGRATED_KEY), existingMarker);
    for (const source of [first, second]) assert.equal(storage.getItem(`${LEGACY_HISTORY_MIGRATED_KEY}:${source}`), null);
    assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);

    const retry = await migrateLegacyHistoryToDb(storage);
    assert.equal(retry.failed, undefined);
    assert.equal(retry.historyAdded, existingMarker ? 1 : 2);
    const restored = JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!) as Array<{ id: string }>;
    assert.ok(restored.some(({ id }) => id === second));
  }
});

test('legacy migration preserves unreadable or corrupt V2 cases, AI profiles and divination history', async (t) => {
  const storage = memoryStorage(t);
  setGlobal(t, 'indexedDB', undefined);
  const {
    LEGACY_HISTORY_MIGRATED_KEY, LEGACY_SYNC_MIGRATED_KEY, migrateLegacyHistoryToDb, migrateLegacySyncStorage,
  } = await import('../src/v2-ui/legacy-migration');
  const existingCases = JSON.stringify([createDefaultPersonalCase({ id: 'v2-case' })]);
  const existingHistory = JSON.stringify([{
    id: 'v2-history', type: 'divination', method: 'meihua', question: '已有记录',
    createdAt: '2025-01-01T00:00:00.000Z', result: { data: { value: 1 } },
  }]);
  const existingProfiles = JSON.stringify([{ id: 'v2-profile', baseUrl: 'https://example.com/v1' }]);
  const getItem = storage.getItem;
  let unreadableKey: string | undefined;
  t.mock.method(storage, 'getItem', (key: string) => {
    if (key === unreadableKey) {
      unreadableKey = undefined;
      throw new DOMException('Storage read failed', 'InvalidStateError');
    }
    return getItem(key);
  });
  for (const [key, original] of [
    [PERSONAL_CASES_STORAGE_KEY, existingCases],
    [WEB_AI_STORAGE_KEYS.profiles, existingProfiles],
    [DIVINATION_RECORDS_STORAGE_KEY, existingHistory],
  ] as const) {
    storage.clear();
    storage.setItem('shiyue-cases', JSON.stringify([{ id: 'v1-case', date: '1995-03-12', isDefault: true }]));
    storage.setItem('shiyue-preferences', JSON.stringify({
      aiConfig: { enabled: true, baseUrl: 'https://legacy.example.com/v1', model: 'test-model' },
    }));
    storage.setItem('shiyue-history', JSON.stringify([{ id: 'v1-history', kind: 'meihua', result: { title: '旧记录' } }]));
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, existingCases);
    storage.setItem(WEB_AI_STORAGE_KEYS.profiles, existingProfiles);
    storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, existingHistory);
    const migrate = key === DIVINATION_RECORDS_STORAGE_KEY ? migrateLegacyHistoryToDb : migrateLegacySyncStorage;
    const marker = key === DIVINATION_RECORDS_STORAGE_KEY ? LEGACY_HISTORY_MIGRATED_KEY : LEGACY_SYNC_MIGRATED_KEY;
    for (const raw of [original, '{}', '{']) {
      storage.setItem(key, raw);
      if (raw === original) unreadableKey = key;
      assert.equal((await migrate(storage)).failed, true);
      assert.equal(unreadableKey, undefined);
      assert.equal(storage.getItem(key), raw);
      assert.equal(storage.getItem(marker), null);
      assert.equal(storage.getItem(`${LEGACY_HISTORY_MIGRATED_KEY}:shiyue-history`), null);
      if (key !== PERSONAL_CASES_STORAGE_KEY) assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), existingCases);
      if (key !== WEB_AI_STORAGE_KEYS.profiles) assert.equal(storage.getItem(WEB_AI_STORAGE_KEYS.profiles), existingProfiles);
    }
    storage.setItem(key, original);
    const retry = await migrate(storage);
    assert.equal(retry.failed, undefined);
    assert.equal(storage.getItem(marker), '1');
    assert.equal(JSON.parse(storage.getItem(key)!).length, 2);
  }
});

test('compatibility mutations preserve the stored records after failed or corrupt reads', async (t) => {
  const storage = memoryStorage(t);
  const { deleteCompatibilityRecord, loadCompatibilityRecords, upsertCompatibilityRecord } =
    await import('../src/v2-ui/cases-store');
  const first = upsertCompatibilityRecord({ name: '甲' }, { name: '乙' });
  const second = upsertCompatibilityRecord({ name: '丙' }, { name: '丁' });
  const original = storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY)!;
  const getItem = storage.getItem;
  let failNextRead = false;
  t.mock.method(storage, 'getItem', (key: string) => {
    if (failNextRead && key === COMPATIBILITY_RECORDS_STORAGE_KEY) {
      failNextRead = false;
      throw new DOMException('Storage read failed', 'InvalidStateError');
    }
    return getItem(key);
  });
  for (const mutate of [
    () => upsertCompatibilityRecord({ name: '甲' }, { name: '乙' }, { question: '更改' }),
    () => deleteCompatibilityRecord(first.id),
  ]) {
    storage.setItem(COMPATIBILITY_RECORDS_STORAGE_KEY, original);
    failNextRead = true;
    assert.throws(mutate, /读取本地合盘记录失败/);
    assert.equal(storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY), original);
    for (const raw of ['{}', '[']) {
      storage.setItem(COMPATIBILITY_RECORDS_STORAGE_KEY, raw);
      assert.throws(mutate, /本地合盘记录数据损坏/);
      assert.equal(storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY), raw);
      assert.deepEqual(loadCompatibilityRecords(), []);
    }
  }
  storage.setItem(COMPATIBILITY_RECORDS_STORAGE_KEY, JSON.stringify([null, first, second]));
  failNextRead = true;
  assert.deepEqual(loadCompatibilityRecords(), []);
  assert.deepEqual(deleteCompatibilityRecord(first.id).map(({ id }) => id), [second.id]);
  assert.deepEqual(JSON.parse(storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY)!), JSON.parse(JSON.stringify([second])));
});

test('compatibility upsert, deletion and backup import preserve peer mutations', async (t) => {
  const storage = memoryStorage(t);
  const { deleteCompatibilityRecord, loadCompatibilityRecords, upsertCompatibilityRecord } =
    await import('../src/v2-ui/cases-store');
  const { buildLocalDataBackup, importLocalDataBackup } = await import('../src/v2-ui/data-backup');
  const savePair = (name: string, question?: string) =>
    upsertCompatibilityRecord({ name }, { name: 'Partner' }, { question });
  const deleted = savePair('Deleted');
  const edited = savePair('Edited', 'Original');
  const getItem = storage.getItem;
  let peerMutation: (() => void) | undefined;
  t.mock.method(storage, 'getItem', (key: string) => {
    const value = getItem(key);
    if (key === COMPATIBILITY_RECORDS_STORAGE_KEY) {
      const run = peerMutation;
      peerMutation = undefined;
      run?.();
    }
    return value;
  });

  peerMutation = () => {
    deleteCompatibilityRecord(deleted.id);
    savePair('Edited', 'Peer edit');
  };
  const added = savePair('New');
  const records = loadCompatibilityRecords();
  assert.deepEqual(new Set(records.map(({ id }) => id)), new Set([added.id, edited.id]));
  assert.equal(records.find(({ id }) => id === edited.id)?.question, 'Peer edit');

  peerMutation = () => { deleteCompatibilityRecord(added.id); };
  assert.throws(() => savePair('New', 'Stale edit'), /该合盘记录已删除/);
  assert.deepEqual(loadCompatibilityRecords().map(({ id }) => id), [edited.id]);

  const toDelete = savePair('Delete while saving');
  peerMutation = () => { savePair('Edited', 'Survives local delete'); };
  assert.equal(deleteCompatibilityRecord(toDelete.id)[0]?.question, 'Survives local delete');

  const backup = encodeBackupPayload({
    [COMPATIBILITY_RECORDS_STORAGE_KEY]: JSON.stringify([edited, added]),
  });
  peerMutation = () => { deleteCompatibilityRecord(edited.id); };
  const restored = importLocalDataBackup(JSON.stringify(backup), storage);
  assert.equal(restored.compatibilityAdded, 1);
  assert.deepEqual(restored.failedItems, []);
  const exported = JSON.parse(buildLocalDataBackup(storage).items[COMPATIBILITY_RECORDS_STORAGE_KEY]!) as Array<{ id: string }>;
  assert.deepEqual(exported.map(({ id }) => id), [added.id]);
});

function memoryHistoryDb(t: TestContext) {
  const metadata = new Map<string, { id: string; independentDraw?: true }>();
  const originals = new Map<string, { id: string; result: unknown }>();
  const request = <T>(result: T) => {
    const pending = { result, onsuccess() {} };
    queueMicrotask(() => pending.onsuccess());
    return pending;
  };
  const db = {
    transaction() {
      let aborted = false;
      const tx = {
        oncomplete() {},
        onabort() {},
        abort() {
          aborted = true;
          this.onabort();
        },
        objectStore(name: string) {
          assert.ok(name === HISTORY_META_STORE || name === HISTORY_RESULT_STORE);
          const rows = name === HISTORY_META_STORE ? metadata : originals;
          return {
            getAll: () => request([...rows.values()]),
            get: (id: string) => request(rows.get(id)),
            put: (row: { id: string; result: unknown }) => rows.set(row.id, structuredClone(row)),
            delete: (id: string) => rows.delete(id),
          };
        },
      };
      setImmediate(() => { if (!aborted) tx.oncomplete(); });
      return tx;
    },
  };
  setGlobal(t, 'indexedDB', { open: () => request(db) });
  return metadata;
}

test('committed history saves and deletes preserve unrelated local originals when the mirror read fails', async (t) => {
  const storage = memoryStorage(t);
  const database = memoryHistoryDb(t);
  const { deleteDivinationRecord, saveDivinationRecord } = await import('../src/v2-ui/cases-store');
  const raw = JSON.stringify([{
    id: 'local-only', type: 'divination', method: 'tarot', question: '本地原盘',
    result: { data: { cards: ['世界'] } },
  }]);
  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, raw);
  const getItem = storage.getItem.bind(storage);
  const entry = {
    id: 'db-only', method: 'tarot' as const, question: '数据库原盘',
    result: { data: { cards: ['星星'] } },
  };
  let saving = true;
  let readFaults = 0;
  let corrupt = false;
  storage.getItem = (key) => {
    if (key === DIVINATION_RECORDS_STORAGE_KEY && database.has(entry.id) === saving) {
      readFaults++;
      if (corrupt) return '[';
      throw new DOMException('Storage read failed', 'InvalidStateError');
    }
    return getItem(key);
  };

  for (const invalidJson of [false, true]) {
    corrupt = invalidJson;
    saving = true;
    readFaults = 0;
    assert.equal((await saveDivinationRecord(entry))?.id, entry.id);
    assert.equal(database.has(entry.id), true);
    assert.ok(readFaults > 0);
    assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), raw);

    saving = false;
    readFaults = 0;
    assert.deepEqual((await deleteDivinationRecord(entry.id)).map(({ id }) => id), ['local-only']);
    assert.equal(database.has(entry.id), false);
    assert.ok(readFaults > 0);
    assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), raw);
  }
});

test('async history import rejects failed reads without overwriting local-only originals', async (t) => {
  const storage = memoryStorage(t);
  const database = memoryHistoryDb(t);
  const { importLocalDataBackupAsync } = await import('../src/v2-ui/data-backup');
  const record = {
    id: 'local-only', type: 'divination', method: 'tarot', question: '本地原盘',
    result: { data: { cards: ['世界'] } },
  };
  const raw = JSON.stringify([record]);
  const incoming = { ...record, id: 'imported', question: '导入原盘' };
  const backup = JSON.stringify(encodeBackupPayload({ [DIVINATION_RECORDS_STORAGE_KEY]: JSON.stringify([incoming]) }));
  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, raw);
  const getItem = storage.getItem.bind(storage);
  const cause = new DOMException('Storage read failed', 'InvalidStateError');
  let reads = 0;
  let failAt = 1;
  storage.getItem = (key) => {
    if (key === DIVINATION_RECORDS_STORAGE_KEY && ++reads === failAt) throw cause;
    return getItem(key);
  };

  await assert.rejects(importLocalDataBackupAsync(backup, storage), { message: /读取本地占卜历史失败/, cause });
  assert.equal(database.has(incoming.id), false);
  assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), raw);

  reads = 0;
  const localOnlyStorage = { ...storage };
  await assert.rejects(importLocalDataBackupAsync(backup, localOnlyStorage), { message: /读取本地占卜历史失败/, cause });
  assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), raw);

  reads = 0;
  failAt = 2;
  await assert.rejects(importLocalDataBackupAsync(backup, storage), { message: /读取本地占卜历史失败/, cause });
  assert.equal(database.has(incoming.id), true);
  assert.equal(database.has(record.id), false);
  assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), raw);

  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, '[');
  await assert.rejects(importLocalDataBackupAsync(backup, storage), /本地占卜历史数据损坏/);
  assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), '[');

  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, raw);
  storage.getItem = (key) => {
    if (key === DIVINATION_RECORDS_STORAGE_KEY) throw new DOMException('Storage access denied', 'SecurityError');
    return getItem(key);
  };
  const policyBackup = JSON.stringify(encodeBackupPayload({
    [DIVINATION_RECORDS_STORAGE_KEY]: JSON.stringify([{ ...incoming, id: 'policy-import' }]),
  }));
  const restored = await importLocalDataBackupAsync(policyBackup, storage);
  assert.equal(restored.historyAdded, 1);
  assert.deepEqual(restored.failedItems, []);
  assert.equal(database.has('policy-import'), true);
  assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), raw);
});

test('history preserves an IndexedDB independent draw after a quota failure leaves newer local metadata behind', async (t) => {
  let full = false;
  const storage = memoryStorage(t, (key) => {
    if (full && key === DIVINATION_RECORDS_STORAGE_KEY) throw new DOMException('full', 'QuotaExceededError');
  });
  const database = memoryHistoryDb(t);
  const { ensureDivinationHistoryReady, importDivinationRecords, saveDivinationRecord } = await import('../src/v2-ui/cases-store');
  const { buildLocalDataBackupAsync } = await import('../src/v2-ui/data-backup');
  const original = { data: { cards: ['世界'] } };
  const record = {
    id: 'independent', type: 'divination' as const, method: 'tarot' as const, methodLabel: '塔罗',
    question: '工作如何', inputJson: '{"question":"工作如何"}', result: original,
    updatedAt: '2025-01-01T00:00:00.000Z', summaryTitle: '较旧的元数据',
  };
  assert.equal((await importDivinationRecords([{ ...record, result: undefined }], storage)).added, 1);
  const local = { ...record, updatedAt: '2025-01-02T00:00:00.000Z', summaryTitle: '较新的本地元数据' };
  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify([local]));
  full = true;
  const imported = await importDivinationRecords([{ ...record, independentDraw: true }], storage);
  assert.equal(imported.added, 1);
  assert.equal(imported.failed, true);
  assert.equal(database.get(record.id)?.independentDraw, true);
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), JSON.stringify([local]));

  const newer = { ...local, updatedAt: '2025-01-03T00:00:00.000Z' };
  full = false;
  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify([newer]));
  const [hydrated] = await ensureDivinationHistoryReady(true);
  assert.equal(hydrated?.updatedAt, newer.updatedAt);
  assert.equal(hydrated?.independentDraw, true);
  const reimport = await importDivinationRecords([{ ...record, result: { data: { cards: ['星星'] } } }], storage);
  assert.equal(reimport.added, 0);
  const [exported] = JSON.parse((await buildLocalDataBackupAsync(storage)).items[DIVINATION_RECORDS_STORAGE_KEY]!);
  assert.equal(exported.updatedAt, newer.updatedAt);
  assert.equal(exported.summaryTitle, local.summaryTitle);
  assert.equal(exported.independentDraw, true);
  assert.deepEqual(exported.result, original);

  await saveDivinationRecord({ ...record, id: 'ordinary' });
  const saved = JSON.parse((await buildLocalDataBackupAsync(storage)).items[DIVINATION_RECORDS_STORAGE_KEY]!);
  assert.equal(saved.length, 2);
  assert.equal(saved.find((row: { id: string }) => row.id === record.id)?.independentDraw, true);
});

test('backup export falls back to IndexedDB only for policy-denied local history reads', async (t) => {
  const storage = memoryStorage(t);
  const database = memoryHistoryDb(t);
  const dbFactory = globalThis.indexedDB;
  const { exportAllDivinationRecordsForBackup, loadDivinationRecords, saveDivinationRecord } = await import('../src/v2-ui/cases-store');
  const { buildLocalDataBackupAsync, downloadLocalDataBackupAsync } = await import('../src/v2-ui/data-backup');
  const getItem = storage.getItem.bind(storage);
  let readError: Error | DOMException | undefined;
  storage.getItem = (key) => {
    if (readError && key === DIVINATION_RECORDS_STORAGE_KEY) throw readError;
    return getItem(key);
  };

  const localResult = { data: { cards: ['世界'] } };
  const dbResult = { data: { cards: ['星星'] } };
  Object.defineProperty(globalThis, 'indexedDB', { value: undefined });
  assert.ok(await saveDivinationRecord({ id: 'local-cast', method: 'tarot', question: '第一问', result: localResult }));
  globalThis.indexedDB = dbFactory;
  assert.ok(await saveDivinationRecord({ id: 'db-cast', method: 'tarot', question: '第二问', result: dbResult }));
  assert.equal(database.has('local-cast'), false);
  assert.equal(database.has('db-cast'), true);

  const rawHistory = getItem(DIVINATION_RECORDS_STORAGE_KEY)!;
  const failure = { message: '读取本地备份记录失败，请检查浏览器存储状态后重试。' };
  for (const cause of [
    new Error('Storage read failed'),
    new TypeError('Invalid storage read'),
    new DOMException('Storage quota exceeded', 'QuotaExceededError'),
    new DOMException('Invalid storage data', 'DataError'),
  ]) {
    readError = cause;
    await assert.rejects(exportAllDivinationRecordsForBackup(), { ...failure, cause });
    await assert.rejects(buildLocalDataBackupAsync(), failure);
  }
  await assert.rejects(downloadLocalDataBackupAsync(), failure);

  for (const cause of [
    new DOMException('Storage access denied', 'SecurityError'),
    Object.assign(new Error('Storage access denied'), { name: 'SecurityError' }),
  ]) {
    readError = cause;
    const backup = await buildLocalDataBackupAsync();
    const records = JSON.parse(backup.items[DIVINATION_RECORDS_STORAGE_KEY]!);
    assert.equal(records.length, 1);
    assert.equal(records[0].id, 'db-cast');
    assert.deepEqual(records[0].result, dbResult);
  }
  await assert.rejects(downloadLocalDataBackupAsync(undefined, { localOnly: true }), failure);
  Object.defineProperty(globalThis, 'indexedDB', { value: undefined });
  await assert.rejects(buildLocalDataBackupAsync(), failure);
  assert.deepEqual(loadDivinationRecords(), []);
  globalThis.indexedDB = dbFactory;

  readError = undefined;
  for (const corrupt of ['[', '{}', '[null]']) {
    storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, corrupt);
    await assert.rejects(buildLocalDataBackupAsync(), failure);
    await assert.rejects(buildLocalDataBackupAsync(storage, { localOnly: true }), failure);
  }
  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, rawHistory);
  const backup = await buildLocalDataBackupAsync();
  const records = JSON.parse(backup.items[DIVINATION_RECORDS_STORAGE_KEY]!);
  assert.deepEqual(Object.fromEntries(records.map(({ id, result }: { id: string; result: unknown }) => [id, result])), {
    'local-cast': localResult, 'db-cast': dbResult,
  });
});

test('backup export fails on unreadable or corrupt local cases, sessions and settings', async (t) => {
  const storage = memoryStorage(t);
  memoryHistoryDb(t);
  const dbFactory = globalThis.indexedDB;
  const {
    BACKUP_ARRAY_KEYS, BACKUP_SCALAR_KEYS, buildLocalDataBackup, buildLocalDataBackupAsync,
  } = await import('../src/v2-ui/data-backup');
  const getItem = storage.getItem.bind(storage);
  let unreadableKey = '';
  let cause = new DOMException('Storage read failed', 'InvalidStateError');
  storage.getItem = (key) => {
    if (key === unreadableKey) throw cause;
    return getItem(key);
  };
  const failure = { message: '读取本地备份记录失败，请检查浏览器存储状态后重试。', cause };
  for (const key of [...BACKUP_ARRAY_KEYS, ...BACKUP_SCALAR_KEYS]) {
    unreadableKey = key;
    assert.throws(() => buildLocalDataBackup(storage), failure);
    await assert.rejects(buildLocalDataBackupAsync(storage), failure);
    await assert.rejects(buildLocalDataBackupAsync(storage, { localOnly: true }), failure);
  }
  unreadableKey = '';

  for (const key of [
    ...BACKUP_ARRAY_KEYS.filter((key) => key !== DIVINATION_RECORDS_STORAGE_KEY),
    'mingyu.v2.externalAiJump.v1',
    'mingyu_workspace_preferences_v5',
    'mingyu:global-rules:v1',
  ]) {
    for (const corrupt of ['', '{', 'null']) {
      storage.setItem(key, corrupt);
      assert.throws(() => buildLocalDataBackup(storage), /本地备份数据损坏/);
      await assert.rejects(buildLocalDataBackupAsync(storage), /本地备份数据损坏/);
      await assert.rejects(buildLocalDataBackupAsync(storage, { localOnly: true }), /本地备份数据损坏/);
    }
    storage.removeItem(key);
  }

  unreadableKey = PERSONAL_CASES_STORAGE_KEY;
  cause = new DOMException('Storage access blocked', 'SecurityError');
  const denied = { ...failure, cause };
  storage.setItem(COMPATIBILITY_RECORDS_STORAGE_KEY, '[]');
  assert.deepEqual((await buildLocalDataBackupAsync()).items, { [COMPATIBILITY_RECORDS_STORAGE_KEY]: '[]' });
  assert.throws(() => buildLocalDataBackup(storage), denied);
  await assert.rejects(buildLocalDataBackupAsync(storage, { localOnly: true }), denied);
  Object.defineProperty(globalThis, 'indexedDB', { value: undefined });
  await assert.rejects(buildLocalDataBackupAsync(), denied);
  Object.defineProperty(globalThis, 'indexedDB', { value: dbFactory });

  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw cause; } });
  assert.deepEqual((await buildLocalDataBackupAsync()).items, {});
  await assert.rejects(buildLocalDataBackupAsync(undefined, { localOnly: true }), denied);
  cause = new DOMException('Storage getter failed', 'InvalidStateError');
  await assert.rejects(buildLocalDataBackupAsync(), { ...failure, cause });
});

test('offline pack preparation persists a manifest in Safari without the static Response.json method', async (t) => {
  class SafariResponse extends Response {}
  Object.defineProperty(SafariResponse, 'json', { value: undefined });
  setGlobal(t, 'Response', SafariResponse);
  const storage = memoryStorage(t);
  const caches = memoryCaches();
  const manifest = {
    version, shellAssets: [entry, styles], characterAssets: [],
    coreAssets: [
      { url: entry, bytes: script.length }, { url: styles, bytes: css.length },
      ...OFFLINE_CARD_BACKS.map((url) => ({ url, bytes: 4 })),
    ],
  };
  const offlineManifest = '/pwa-offline-manifest.json';
  setGlobal(t, 'caches', caches);
  setGlobal(t, 'window', { caches });
  setGlobal(t, 'navigator', {
    onLine: true,
    serviceWorker: { controller: {
      postMessage(message: { repair?: boolean }, [port]: MessagePort[]) {
        assert.equal(message.repair, true);
        port!.postMessage({ version, shell: true });
      },
    } },
  });
  setGlobal(t, 'fetch', async (url: string) => {
    if (url === offlineManifest) return asset(JSON.stringify(manifest), 'application/json');
    if (url.endsWith('.webp')) return asset('card', 'image/webp');
    return shellAsset(url);
  });
  const { prepareOfflinePack, getPwaSnapshot } = await import('../src/lib/pwa');
  await prepareOfflinePack();
  assert.equal(getPwaSnapshot().offlinePhase, 'ready');
  assert.equal(storage.getItem('mingyu.pwa.offlineReadyVersion'), version);
  const cached = await (await caches.open('mingyu-v2-data-v1')).match(offlineManifest);
  assert.equal(cached?.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.deepEqual((await cached?.json()).coreAssets, manifest.coreAssets);
});

class TestElement extends EventTarget {
  children: TestElement[] = [];
  classList = { toggle() {}, remove() {} };
  attributes = new Map<string, string>();
  hidden = false;
  textContent = '';
  value = '';

  constructor(readonly tag: string) { super(); }
  setAttribute(key: string, value: string) { this.attributes.set(key, value); }
  getAttribute(key: string) { return this.attributes.get(key) ?? null; }
  removeAttribute(key: string) { this.attributes.delete(key); }
  append(...children: TestElement[]) { this.children.push(...children); }
  appendChild(child: TestElement) { this.append(child); }
  replaceChildren(...children: TestElement[]) { this.children = children; }
  querySelectorAll(tag: string): TestElement[] {
    return this.children.flatMap((child) => [
      ...(child.tag === tag ? [child] : []), ...child.querySelectorAll(tag),
    ]);
  }
  querySelector(tag: string) { return this.querySelectorAll(tag)[0] ?? null; }
}

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

test('result question changes restore the AI panel on failure and supersede a stale calculation or reprompt', { timeout: 5000 }, async (t) => {
  type Result = { data: object; prompt: { text: string } };
  const overview = (text: string): Result => ({ data: { kind: 'multi-compat' }, prompt: { text } });
  let calculateOverview: (question: string) => Promise<{ result: Result }>;
  let reprompt: (question: string) => Promise<{ prompt: { text: string } }>;
  mockImports(t, {
    'calculation.ts': {
      '../multi-compat': {
        normalizeCompatibilityPayload() {},
        saveCompatSystems() {},
        runMultiCompat: ({ question }: { question: string }) => calculateOverview(question),
      },
      '../../web-boards/compat-overview-board': { renderCompatOverviewBoard() {} },
    },
    'prompt.ts': {
      '../../workers/calc-runner': {
        runRepromptInBackground: ({ question }: { question: string }) => reprompt(question),
      },
    },
  });
  setGlobal(t, 'document', {
    createElement: (tag: string) => new TestElement(tag),
    createElementNS: (_namespace: string, tag: string) => new TestElement(tag),
  });
  setGlobal(t, 'window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  const { createResultState } = await import('../src/v2-ui/result-page/state');
  const { createResultCalculation } = await import('../src/v2-ui/result-page/calculation');
  const { createResultPrompt } = await import('../src/v2-ui/result-page/prompt');
  type Options = Parameters<typeof createResultCalculation>[0];

  function setup(context: TestContext, mode: 'compatibility' | 'divination') {
    const method = mode === 'compatibility' ? 'bazi-synastry' : 'tarot';
    const state = createResultState(() => '默认问题');
    state.currentCtx = {
      mode, activeMethod: method, question: 'A',
      person: { id: 'first' } as never, partner: { id: 'second' } as never,
    };
    state.questionDraft = 'A';
    state.lastAppliedQuestion = 'A';
    const loadingBanner = new TestElement('div');
    const board = {
      boardContainer: new TestElement('div'), loadingBanner,
      showLoadingError(message: string) {
        loadingBanner.textContent = message;
        loadingBanner.hidden = false;
      },
      resetReport() {}, syncInteractiveControlsBar() {}, applyChartViewMode() {}, refreshReport() {},
    } as unknown as Parameters<typeof createResultCalculation>[2];
    let aiResult: Parameters<NonNullable<Options['onActiveResultChange']>> | undefined;
    let publication = Promise.withResolvers<void>();
    const options: Options = {
      container: {} as HTMLElement, sharedAiPane: null, onBackToForm() {},
      onResultInvalidated() { aiResult = undefined; },
      onActiveResultChange(...args) { aiResult = args; publication.resolve(); },
    };
    const prompt = createResultPrompt(options, state, board, () => calculation.loadAndRenderActiveTab());
    const calculation = createResultCalculation(options, state, board, prompt, {} as never, {} as never);
    context.after(() => {
      state.disposed = true;
      state.lifetime.abort();
      calculation.cancelCalculation();
      prompt.cancelPendingWork();
    });
    const payload = { question: 'A' };
    const result = mode === 'compatibility' ? overview('已完成的合盘') : {
      data: { cards: ['世界'] }, prompt: { text: '已完成的盘' },
    };
    prompt.syncResultPromptDisplay(method, payload, result);
    const input = (value: string) => {
      prompt.questionTextarea.value = value;
      prompt.questionTextarea.dispatchEvent(new Event('input'));
    };
    const blur = () => prompt.questionTextarea.dispatchEvent(new Event('blur'));
    return {
      state, payload, loadingBanner, input, blur,
      get aiResult() { return aiResult; },
      waitForPublication() { return publication.promise; },
      resetPublication() { publication = Promise.withResolvers<void>(); },
    };
  }

  await t.test('failed overview republishes its previous payload, preview, follow-ups and view with the banner visible', async (context) => {
    const pending = Promise.withResolvers<{ result: Result }>();
    calculateOverview = () => pending.promise;
    const page = setup(context, 'compatibility');
    const previous = page.state.latestResult;
    const followUps = [{ label: '关系', question: '还有哪些关系重点？' }];
    page.state.latestFollowUps = followUps;
    page.input('B');
    page.blur();
    assert.equal(page.state.latestResult, null);
    assert.equal(page.aiResult, undefined);
    pending.reject(new Error('计算超时'));
    await nextTurn();
    const [method, payload, restored, view] = page.aiResult ?? assert.fail('AI result was not restored');
    assert.equal(method, 'bazi-synastry');
    assert.equal(payload, page.payload);
    assert.deepEqual(restored, { ...previous, followUps });
    assert.deepEqual(view, page.state.getResultViewState());
    assert.equal(page.loadingBanner.hidden, false);
    assert.equal(page.loadingBanner.textContent, '计算超时');
  });

  for (const completesBeforeBlur of [false, true]) {
    await t.test(`A supersedes B when B finishes ${completesBeforeBlur ? 'before' : 'after'} blur`, async (context) => {
      const pending = Promise.withResolvers<{ result: Result }>();
      const calls: string[] = [];
      const page = setup(context, 'compatibility');
      calculateOverview = (question) => {
        const baseQuestion = page.state.stripAppendixFromQuestion(question);
        calls.push(baseQuestion);
        return baseQuestion === 'B' ? pending.promise : Promise.resolve({ result: overview('重算的合盘 A') });
      };
      page.input('B');
      page.blur();
      page.input('A');
      if (completesBeforeBlur) {
        pending.resolve({ result: overview('过时的合盘 B') });
        await page.waitForPublication();
        assert.equal(page.state.stripAppendixFromQuestion(String(page.state.latestPayload.question)), 'B');
        assert.equal(page.state.lastAppliedQuestion, 'A');
        page.resetPublication();
      }
      page.blur();
      assert.deepEqual(calls, ['B', 'A']);
      await page.waitForPublication();
      pending.resolve({ result: overview('过时的合盘 B') });
      await nextTurn();
      assert.equal(page.state.stripAppendixFromQuestion(String(page.state.latestPayload.question)), 'A');
      assert.equal(page.state.lastAppliedQuestion, 'A');
      assert.match(page.aiResult?.[2].prompt?.text ?? '', /重算的合盘 A/);
      assert.equal(page.loadingBanner.hidden, true);
    });
  }

  await t.test('reverting the reprompt keeps the original draw and applies A', async (context) => {
    const pending = Promise.withResolvers<{ prompt: { text: string } }>();
    const calls: string[] = [];
    reprompt = (question) => {
      calls.push(question);
      return question === 'B' ? pending.promise : Promise.resolve({ prompt: { text: '新提示词 A' } });
    };
    const page = setup(context, 'divination');
    const draw = page.state.latestResult?.data;
    page.input('B');
    page.blur();
    page.input('A');
    page.blur();
    assert.deepEqual(calls, ['B', 'A']);
    await page.waitForPublication();
    pending.resolve({ prompt: { text: '过时提示词 B' } });
    await nextTurn();
    assert.equal(page.state.latestPayload.question, 'A');
    assert.equal(page.state.latestResult?.data, draw);
    assert.match(page.aiResult?.[2].prompt?.text ?? '', /新提示词 A/);
  });
});

function reactHarness(t: TestContext) {
  const slots: unknown[] = [];
  const effects = new Map<number, { deps?: readonly unknown[]; cleanup?: () => void }>();
  const queue: (() => void)[] = [];
  let cursor = 0;
  const useState = <T>(initial: T | (() => T)) => {
    const slot = cursor++;
    if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [slots[slot] as T, (value: T | ((current: T) => T)) => {
      slots[slot] = typeof value === 'function' ? (value as (current: T) => T)(slots[slot] as T) : value;
    }] as const;
  };
  const useEffect = (run: () => void | (() => void), deps?: readonly unknown[]) => {
    const slot = cursor++;
    const previous = effects.get(slot);
    if (deps && previous?.deps?.length === deps.length &&
        deps.every((value, i) => Object.is(previous.deps?.[i], value))) return;
    queue.push(() => {
      previous?.cleanup?.();
      const cleanup = run();
      effects.set(slot, { deps, cleanup: cleanup || undefined });
    });
  };
  t.after(() => [...effects.values()].reverse().forEach(({ cleanup }) => cleanup?.()));
  return {
    hooks: {
      useState, useEffect, useLayoutEffect: useEffect,
      useRef: <T>(current: T) => useState({ current })[0],
      useCallback: <T>(callback: T) => useState(() => callback)[0],
    },
    render<T>(component: () => T) {
      cursor = 0;
      const view = component();
      queue.splice(0).forEach((run) => run());
      return view;
    },
  };
}

function findReactProps(tree: unknown, predicate: (props: Record<string, unknown>) => boolean): Record<string, unknown> | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findReactProps(child, predicate);
      if (found) return found;
    }
  } else if (tree && typeof tree === 'object' && 'props' in tree) {
    const props = tree.props as Record<string, unknown>;
    return predicate(props) ? props : findReactProps(props.children, predicate);
  }
}

test('backup import refreshes default chart, default divination method and settings saved after reopening', async (t) => {
  const workspace = reactHarness(t);
  const modal = reactHarness(t);
  const storage = memoryStorage(t);
  const root = new TestElement('html');
  setGlobal(t, 'document', { documentElement: root });
  setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage: storage, requestAnimationFrame: () => 1 }));
  setGlobal(t, 'navigator', { onLine: false });
  mockImports(t, {
    'useWorkspacePreferences.ts': { react: workspace.hooks },
    'SettingsModal.tsx': { react: modal.hooks, './settings/SettingsAiTab': { SettingsAiTab() {} } },
  });
  const catalog = await import('../src/app/workspace-catalog');
  const { useWorkspacePreferences } = await import('../src/app/hooks/useWorkspacePreferences');
  const { SettingsModal } = await import('../src/app/components/SettingsModal');
  const { BACKUP_FORMAT_TAG, importLocalDataBackup } = await import('../src/v2-ui/data-backup');
  const rules = await import('../src/web-settings');
  const initial = { ...catalog.DEFAULT_WORKSPACE_PREFERENCES, theme: 'jade' as const };
  catalog.saveWorkspacePreferences(initial);
  const current = () => workspace.render(useWorkspacePreferences).preferences;
  assert.deepEqual(current(), initial);
  let savedRules: ReturnType<typeof rules.loadGlobalRules> | undefined;
  let open = true;
  const show = (preferences = current()) => modal.render(() => SettingsModal({
    open, preferences, birthPlaceModal: {} as never, onOpenAiConnect() {},
    onOpenChange(next) { open = next; },
    onSaveAll(nextPrefs, nextRules) {
      catalog.saveWorkspacePreferences(nextPrefs);
      savedRules = nextRules;
    },
  }));
  show();
  catalog.applyWorkspaceTheme('blossom');
  assert.deepEqual(current(), initial);

  const next = { ...initial, defaultChartFeature: 'ziwei', defaultDivinationFeature: 'tarot' };
  const importedRules = { prompt: { includeClassics: !rules.DEFAULT_GLOBAL_RULES.prompt.includeClassics } };
  const backup = importLocalDataBackup(JSON.stringify({
    format: BACKUP_FORMAT_TAG, schemaVersion: 1,
    items: {
      mingyu_workspace_preferences_v5: JSON.stringify(next),
      'mingyu-theme-mode': 'dark',
      [rules.GLOBAL_RULES_STORAGE_KEY]: JSON.stringify(importedRules),
    },
  }));
  assert.equal(backup.settingsRestored, 3);
  // The open form sees restored values even before its parent re-renders with updated preferences.
  const updated = findReactProps(show(initial), (props) => 'draft' in props && 'colorScheme' in props);
  assert.deepEqual(updated?.draft, next);
  assert.equal(updated?.colorScheme, 'dark');
  assert.deepEqual(current(), next);
  open = false;
  show();
  open = true;
  show();
  const save = findReactProps(show(), (props) => props.children === '保存设置');
  assert.equal(typeof save?.onClick, 'function');
  (save!.onClick as () => void)();
  assert.deepEqual(catalog.readWorkspacePreferences(), next);
  assert.equal(savedRules?.prompt.includeClassics, importedRules.prompt.includeClassics);
});
