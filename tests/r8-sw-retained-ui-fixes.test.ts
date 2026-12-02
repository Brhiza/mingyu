import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../src/v2-ui/history-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../src/v2-ui/history-db';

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

function memoryStorage(t: TestContext, beforeWrite: (key: string, value: string) => void = () => {}) {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) { beforeWrite(key, value); values.set(key, value); },
    removeItem: (key: string) => values.delete(key),
  } as Storage;
  setGlobal(t, 'localStorage', storage);
  return storage;
}

function memoryHistoryDb(t: TestContext) {
  type Row = { id: string; result?: unknown; independentDraw?: true };
  const metadata = new Map<string, Row>();
  const originals = new Map<string, Row>();
  const stores = new Map([[HISTORY_META_STORE, metadata], [HISTORY_RESULT_STORE, originals]]);
  let abortWrite = false;
  function request<T>(result: T) {
    const pending = { result, onsuccess() {} };
    queueMicrotask(() => pending.onsuccess());
    return pending;
  }
  const db = {
    transaction(_names: string | string[], mode: IDBTransactionMode) {
      const shouldAbort = mode === 'readwrite' && abortWrite;
      if (shouldAbort) abortWrite = false;
      const writes: (() => void)[] = [];
      const tx = {
        oncomplete() {},
        onabort() {},
        objectStore(name: string) {
          const rows = stores.get(name)!;
          return {
            getAll: () => request([...rows.values()]),
            get: (id: string) => request(rows.get(id)),
            put: (row: Row) => { writes.push(() => rows.set(row.id, structuredClone(row))); },
            delete: (id: string) => { writes.push(() => rows.delete(id)); },
          };
        },
      };
      setImmediate(() => {
        if (shouldAbort) {
          tx.onabort();
          return;
        }
        for (const write of writes) write();
        tx.oncomplete();
      });
      return tx;
    },
  };
  setGlobal(t, 'indexedDB', { open: () => request(db) });
  return { metadata, originals, abortNextWrite() { abortWrite = true; } };
}

const origin = 'https://mingyu.example';
const nonShell = '<html><h1>Maintenance</h1></html>';
const digest = (body: string) => createHash('sha256').update(body).digest('hex');
const asset = (body: string, type: string, headers: Record<string, string> = {}) =>
  new Response(body, { headers: { 'content-type': type, ...headers } });
const workspaceShell = (entry: string) =>
  `<div id="v2-workspace-root"></div><script type="module" src="${entry}"></script>`;

type RequestLike = { url: string; method: string; mode: string; destination: string };

function memoryCaches() {
  const caches = new Map<string, Map<string, Response>>();
  const pathname = (key: string | RequestLike) => typeof key === 'string' ? key : new URL(key.url).pathname;
  const bucket = (name: string) => {
    if (!caches.has(name)) caches.set(name, new Map());
    return caches.get(name)!;
  };
  return {
    bucket,
    keys: async () => [...caches.keys()],
    delete: async (name: string) => caches.delete(name),
    open: async (name: string) => {
      const cache = bucket(name);
      return {
        match: async (key: string | RequestLike) => cache.get(pathname(key))?.clone(),
        put: async (key: string | RequestLike, response: Response) => { cache.set(pathname(key), response.clone()); },
      };
    },
  };
}

function startWorker(
  caches: ReturnType<typeof memoryCaches>,
  version: string,
  integrity: Record<string, string>,
  fetcher: (path: string) => Response | Promise<Response>,
  timers: { setTimeout(callback: () => void, delay: number): ReturnType<typeof setTimeout> } = { setTimeout },
) {
  type WorkerEvent = {
    request?: RequestLike;
    data?: { type: string };
    ports?: { postMessage(result: { shell: boolean }): void }[];
    waitUntil(pending: Promise<unknown>): void;
    respondWith?(pending: Promise<Response>): void;
  };
  const listeners = new Map<string, (event: WorkerEvent) => void>();
  const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
    .replace("'__MINGYU_SW_VERSION__'", JSON.stringify(version))
    .replace("'__MINGYU_PRECACHE_ASSETS__'", JSON.stringify(Object.keys(integrity)))
    .replace("'__MINGYU_SHELL_INTEGRITY__'", JSON.stringify(integrity));
  runInNewContext(source, {
    Response, URL, crypto: webcrypto, setTimeout: timers.setTimeout, clearTimeout,
    self: {
      location: { origin },
      clients: { async claim() {} },
      addEventListener: listeners.set.bind(listeners),
    },
    caches,
    fetch: async (input: string | RequestLike) => fetcher(typeof input === 'string' ? input : new URL(input.url).pathname),
  });

  function lifecycle(type: 'install' | 'activate') {
    let work!: Promise<unknown>;
    listeners.get(type)!({ waitUntil(pending) { work = pending; } });
    return work;
  }
  function fetchFromWorker(path: string, destination: string) {
    let response!: Promise<Response>;
    listeners.get('fetch')!({
      request: { url: origin + path, method: 'GET', mode: destination === 'document' ? 'navigate' : 'cors', destination },
      waitUntil() {},
      respondWith(pending) { response = pending; },
    });
    return response;
  }
  async function probe() {
    let work!: Promise<unknown>;
    let readable = false;
    listeners.get('message')!({
      data: { type: 'CHECK_OFFLINE_SHELL' },
      ports: [{ postMessage(reply) { readable = reply.shell; } }],
      waitUntil(pending) { work = pending; },
    });
    await work;
    return readable;
  }
  return { install: () => lifecycle('install'), activate: () => lifecycle('activate'), fetchFromWorker, probe };
}

function shellAsset(path: string, shell: string) {
  if (path.endsWith('.js')) return asset('/* theme */', 'text/javascript');
  if (path.endsWith('.png')) return asset('icon', 'image/png');
  if (path.endsWith('.webmanifest')) return asset('{}', 'application/manifest+json');
  return asset(shell, 'text/html');
}

test('navigation and the offline probe accept only matching pinned code from retained builds', async () => {
  const entry = '/assets/current.js';
  const script = 'export const id = 1;';
  const hash = digest(script);
  const shell = workspaceShell(entry);
  const corrupt = () => asset(script.replace('1', '2'), 'text/javascript', { 'x-mingyu-shell-sha256': hash });
  const caches = memoryCaches();
  let network: 'install' | 'offline' | 'maintenance' = 'install';
  const { install, fetchFromWorker, probe } = startWorker(caches, 'current', { [entry]: hash }, (path) => {
    if (network === 'offline') throw new Error('Offline');
    if (network === 'maintenance') return asset(nonShell, 'text/html');
    if (path === entry) return asset(script, 'text/javascript');
    return shellAsset(path, shell);
  });
  await install();
  const current = caches.bucket('mingyu-v2-static-current');
  current.delete(entry);
  const previous = caches.bucket('mingyu-v2-static-retained');
  previous.set('/index.html', asset('<html>Previous build</html>', 'text/html'));
  previous.set(entry, corrupt());
  const retainedRuntime = caches.bucket('mingyu-v2-runtime-retained');
  retainedRuntime.set(entry, asset(script, 'text/javascript'));

  network = 'offline';
  assert.equal(await (await fetchFromWorker(entry, 'script')).text(), script);
  assert.equal(await (await fetchFromWorker('/chart', 'document')).text(), shell);
  assert.equal(await probe(), true);
  network = 'maintenance';
  assert.equal(await (await fetchFromWorker('/chart', 'document')).text(), shell);

  current.delete(entry);
  retainedRuntime.set(entry, corrupt());
  assert.equal(await probe(), false);
  assert.equal(await (await fetchFromWorker('/chart', 'document')).text(), nonShell);
  network = 'offline';
  assert.equal((await fetchFromWorker('/chart', 'document')).status, 503);
});

test('navigation recovers a verified retained shell when the active shell is missing', async () => {
  const caches = memoryCaches();
  const retainedEntry = '/assets/entry-a.js';
  const retainedCss = '/assets/style-a.css';
  const retainedScript = 'export const build = "A";';
  const css = 'body { color: red; }';
  const retainedShell = workspaceShell(retainedEntry);
  const previous = startWorker(caches, 'a', { [retainedEntry]: digest(retainedScript), [retainedCss]: digest(css) }, (path) => {
    if (path === retainedEntry) return asset(retainedScript, 'text/javascript');
    if (path === retainedCss) return asset(css, 'text/css');
    return shellAsset(path, retainedShell);
  });
  await previous.install();
  await previous.activate();
  const retainedStatic = caches.bucket('mingyu-v2-static-a');
  const retainedRuntime = caches.bucket('mingyu-v2-runtime-a');
  retainedRuntime.set(retainedEntry, retainedStatic.get(retainedEntry)!);

  const entry = '/assets/entry-b.js';
  const script = 'export const build = "B";';
  const shell = workspaceShell(entry);
  let network: 'install' | 'offline' | 'maintenance' = 'install';
  const { install, activate, fetchFromWorker, probe } = startWorker(caches, 'b', { [entry]: digest(script) }, (path) => {
    if (network === 'offline') throw new Error('Offline');
    if (network === 'maintenance') return asset(nonShell, 'text/html');
    if (path === entry) return asset(script, 'text/javascript');
    return shellAsset(path, shell);
  });
  await install();
  await activate();
  assert.equal(await probe(), true);
  network = 'offline';
  assert.equal(await (await fetchFromWorker('/', 'document')).text(), shell);

  const current = caches.bucket('mingyu-v2-static-b');
  const currentScript = current.get(entry)!;
  current.delete(entry);
  assert.equal(await (await fetchFromWorker('/', 'document')).text(), retainedShell);
  current.set(entry, currentScript);

  assert.equal(current.delete('/'), true);
  assert.equal(current.delete('/index.html'), true);
  assert.equal(await probe(), false);

  const offline = await fetchFromWorker('/', 'document');
  assert.equal(offline.status, 200);
  assert.equal(await offline.text(), retainedShell);
  assert.equal(await (await fetchFromWorker(retainedEntry, 'script')).text(), retainedScript);

  // An unsigned, same-length static response must not override the verified retained runtime entry.
  retainedStatic.set(retainedEntry, asset(retainedScript.replace('A', 'B'), 'text/javascript'));
  network = 'maintenance';
  const maintenance = await fetchFromWorker('/chart', 'document');
  assert.equal(maintenance.status, 200);
  assert.equal(await maintenance.text(), retainedShell);
  assert.equal(await (await fetchFromWorker(retainedEntry, 'script')).text(), retainedScript);
  assert.equal(await probe(), false);

  // An active bucket hit cannot make up for a missing asset in the retained build.
  caches.bucket('mingyu-v2-runtime-b').set(retainedCss, retainedStatic.get(retainedCss)!);
  retainedStatic.delete(retainedCss);
  assert.equal(await (await fetchFromWorker('/chart', 'document')).text(), nonShell);
  network = 'offline';
  assert.equal((await fetchFromWorker('/', 'document')).status, 503);
});

test('active runtime cache and wrong origin bytes cannot override a retained entry script', async () => {
  const caches = memoryCaches();
  const entry = '/assets/retained.js';
  const script = 'export const build = "A";';
  const wrong = script.replace('A', 'B');
  const shell = workspaceShell(entry);
  await startWorker(caches, 'a', { [entry]: digest(script) }, (path) =>
    path === entry ? asset(script, 'text/javascript') : shellAsset(path, shell)).install();
  const activeEntry = '/assets/active.js';
  let offline = false;
  let originScript = wrong;
  const active = startWorker(caches, 'b', { [activeEntry]: digest(wrong) }, (path) => {
    if (offline) throw new Error('Offline');
    if (path === entry) return asset(originScript, 'text/javascript');
    if (path === activeEntry) return asset(wrong, 'text/javascript');
    return shellAsset(path, workspaceShell(activeEntry));
  });
  await active.install();
  await active.activate();

  const retained = caches.bucket('mingyu-v2-static-a');
  const verified = retained.get(entry)!;
  const runtime = caches.bucket('mingyu-v2-runtime-b');
  retained.delete(entry);
  assert.equal((await active.fetchFromWorker(entry, 'script')).type, 'error');
  assert.equal(runtime.has(entry), false);
  originScript = script;
  assert.equal(await (await active.fetchFromWorker(entry, 'script')).text(), script);
  assert.equal(await runtime.get(entry)?.clone().text(), script);

  runtime.set(entry, asset(wrong, 'text/javascript', { 'x-mingyu-shell-sha256': digest(wrong) }));
  const current = caches.bucket('mingyu-v2-static-b');
  // A legacy active shell without its own pin still checks the retained digest.
  current.set('/index.html', asset(shell, 'text/html'));
  const legacy = startWorker(caches, 'b', {}, () => { throw new Error('Offline'); });
  assert.equal((await legacy.fetchFromWorker('/', 'document')).status, 503);

  retained.set(entry, verified);
  current.delete('/');
  current.delete('/index.html');
  offline = true;
  assert.equal(await (await active.fetchFromWorker('/', 'document')).text(), shell);
  assert.equal(await (await active.fetchFromWorker(entry, 'script')).text(), script);

  retained.delete('/_mingyu/cache-shell-integrity');
  assert.equal(await (await active.fetchFromWorker(entry, 'script')).text(), script);
});

test('workspace shell reads real HTML attributes during install and offline fallback', async (t) => {
  const entry = '/assets/app.js';
  const script = 'export const workspace = true;';
  const stylesheet = '/assets/entry.css';
  const css = 'body { color: red; }';
  const root = '<div id="v2-workspace-root"></div>';
  const module = `<script type="module" src="${entry}"></script>`;
  const fixtures = [
    ['Vite module script and void code links', true,
      `<script type="module" crossorigin src="${entry}"></script>` +
      `<link rel="modulepreload" crossorigin href="${entry}">` +
      `<link rel="stylesheet" crossorigin href="${stylesheet}">` + root],
    ['unquoted root and module attributes', true,
      `<div id=v2-workspace-root></div><script type=module src=${entry}></script><link rel=stylesheet href=${stylesheet}>`],
    ['single-quoted root following a quoted greater-than sign', true,
      `<DIV data-label="a > b" ID = 'v2-workspace-root'></DIV>` + module],
    ['double-quoted attributes and quoted link spoofs', true, root + module +
      `<link data-label=' rel="stylesheet"' href="/assets/missing.css">` +
      `<link rel="stylesheet" data-label=' href="/assets/missing.css"'>`],
    ['prefixed root id', false, `<div data-id="v2-workspace-root"></div>` + module],
    ['root id inside a quoted attribute', false, `<div data-label=' id="v2-workspace-root"'></div>` + module],
    ['duplicate root id with the wrong value first', false, `<div id=other id="v2-workspace-root"></div>` + module],
    ['root inside a comment', false, `<!-- ${root} -->` + module],
    ['root inside script text', false, `<script>const fake = '${root}';</script>` + module],
    ['root inside double-escaped script text', false, `<script><!--<script></script>${root}--></script>` + module],
    ['HTML following a double-escape exit and a real script end tag', true,
      `<script><!--<SCRIPT></ScRiPt></script>` + root + module],
    ['HTML following a comment end marker in double-escaped script text', true,
      `<script><!--<script>--></script>` + root + module],
    ...['style', 'textarea', 'title', 'xmp', 'noembed', 'noframes'].map((tag) =>
      [`root inside ${tag} text`, false, `<${tag}>${root}</${tag}>` + module] as const),
    ['root after a plaintext end tag', false, module + `<plaintext></plaintext>${root}`],
    ['root inside SVG CDATA', false, `<svg><![CDATA[</svg>${root}]]></svg>` + module],
    ['root inside MathML CDATA', false, `<math><![CDATA[</math>${root}]]></math>` + module],
    ['root inside nested foreign content', false,
      `<svg><svg/><foreignObject><math><mtext>${root}</mtext></math>${root}</foreignObject></svg>` + module],
    ['root inside script text in an SVG foreignObject', false,
      `<svg><foreignObject><script>const fake = '</foreignObject></svg>${root}';</script></foreignObject></svg>` + module],
    ['root inside textarea text in a MathML mtext', false,
      `<math><mtext><textarea></mtext></math>${root}</textarea></mtext></math>` + module],
    ['module script inside foreign content', false, root + `<svg>${module}</svg>`],
    ['HTML following nested foreign content and self-closing foreign tags', true,
      '<svg><svg></svg><![CDATA[</svg><link rel=stylesheet href=/assets/missing.css>]]></svg><math/>' + root + module],
    ['root inside a template', false, `<template>${root}</template>` + module],
    ['module type inside a quoted attribute', false,
      root + `<script data-label=' type="module"' src="${entry}"></script>`],
    ['module src inside a quoted attribute', false,
      root + `<script type="module" data-label=' src="${entry}"'></script>`],
    ['whole module tag inside a quoted attribute', false, root + `<div data-label='${module}'>`],
    ['module script with self-closing syntax at EOF', false, root + `<script type="module" src="${entry}" />`],
    ['module script with self-closing syntax and a real end tag', true,
      root + `<script type="module" src="${entry}" /></script>`],
    ['module script with an incomplete closing tag', false, root + `<script type="module" src="${entry}"></script `],
    ['module script with only a double-escaped closing tag', false,
      root + `<script type="module" src="${entry}"><!--<script></script>`],
    ['real stylesheet missing from the manifest', false, root + module + '<link rel=stylesheet href=/assets/missing.css>'],
    ['real module preload missing from the manifest', false, root + module + '<link rel=modulepreload href=/assets/missing.js>'],
  ] as const;

  for (const [name, valid, html] of fixtures) {
    await t.test(name, async () => {
      const caches = memoryCaches();
      let offline = false;
      let servedHtml: string = html;
      const worker = startWorker(caches, 'current', { [entry]: digest(script), [stylesheet]: digest(css) }, (path) => {
        if (offline) throw new Error('Offline');
        if (path === entry) return asset(script, 'text/javascript');
        if (path === stylesheet) return asset(css, 'text/css');
        return shellAsset(path, servedHtml);
      });
      if (valid) {
        await worker.install();
      } else {
        await assert.rejects(worker.install(), /Invalid application shell asset: \/$/);
        servedHtml = root + module;
        await worker.install();
        const current = caches.bucket('mingyu-v2-static-current');
        current.set('/', asset(html, 'text/html'));
        current.set('/index.html', asset(html, 'text/html'));
        caches.bucket('mingyu-v2-nav-current').set('/index.html', asset(html, 'text/html'));
      }
      offline = true;
      assert.equal(await worker.probe(), valid);
      const response = await worker.fetchFromWorker('/chart', 'document');
      assert.equal(response.status, valid ? 200 : 503);
      if (valid) assert.equal(await response.text(), html);
    });
  }
});

test('a verified retained shell supplies the navigation deadline when active HTML is missing', async (t) => {
  const caches = memoryCaches();
  const entry = '/assets/retained.js';
  const script = 'export const build = "A";';
  const shell = workspaceShell(entry);
  await startWorker(caches, 'a', { [entry]: digest(script) }, (path) =>
    path === entry ? asset(script, 'text/javascript') : shellAsset(path, shell)).install();

  const stalled = Promise.withResolvers<Response>();
  let networkFinished = false;
  const finishNetwork = () => {
    networkFinished = true;
    stalled.resolve(asset(nonShell, 'text/html'));
  };
  const watchdog = setTimeout(finishNetwork, 1000);
  t.after(() => { clearTimeout(watchdog); finishNetwork(); });
  const delays: number[] = [];
  const active = startWorker(caches, 'b', {}, () => stalled.promise, {
    setTimeout(callback, delay) {
      delays.push(delay);
      return setTimeout(callback, 0);
    },
  });
  await active.activate();
  assert.equal(await (await active.fetchFromWorker('/chart', 'document')).text(), shell);
  assert.deepEqual(delays, [3000]);
  assert.equal(networkFinished, false);
});

test('IndexedDB import preserves an independent draw marked by a local restore after mirror quota trimming', async (t) => {
  let quota = false;
  const storage = memoryStorage(t, (key, value) => {
    if (quota && key === DIVINATION_RECORDS_STORAGE_KEY && value !== '[]') {
      throw new DOMException('Storage full', 'QuotaExceededError');
    }
  });
  const { metadata, originals } = memoryHistoryDb(t);
  const { importDivinationRecords, saveDivinationRecord } = await import('../src/v2-ui/cases-store');
  const { BACKUP_FORMAT_TAG, buildLocalDataBackupAsync, importLocalDataBackup } = await import('../src/v2-ui/data-backup');
  const record = {
    id: 'local-marker', method: 'tarot' as const, methodLabel: '塔罗', type: 'divination' as const,
    question: '工作如何', inputJson: '{"question":"工作如何"}', result: { data: { cards: ['世界'] } },
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  assert.equal((await importDivinationRecords([record], storage)).added, 1);
  const backup = importLocalDataBackup(JSON.stringify({
    format: BACKUP_FORMAT_TAG, schemaVersion: 1,
    items: { [DIVINATION_RECORDS_STORAGE_KEY]: JSON.stringify([{ ...record, result: undefined, independentDraw: true }]) },
  }), storage);
  assert.equal(backup.historyAdded, 1);
  assert.equal(metadata.get(record.id)?.independentDraw, undefined);
  const original = originals.get(record.id);
  assert.ok(original);
  assert.deepEqual(await importDivinationRecords([record], storage), { added: 0, conflicts: 0, failed: false });
  assert.equal(metadata.get(record.id)?.independentDraw, true);
  assert.equal(originals.get(record.id), original);

  quota = true;
  await saveDivinationRecord({ ...record, id: 'ordinary' });
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), '[]');
  await saveDivinationRecord({ ...record, id: 'ordinary-replacement' });
  const exported = JSON.parse((await buildLocalDataBackupAsync(storage)).items[DIVINATION_RECORDS_STORAGE_KEY]!);
  assert.deepEqual(exported.map(({ id }: { id: string }) => id).sort(), [record.id, 'ordinary-replacement']);
  const draw = exported.find(({ id }: { id: string }) => id === record.id);
  assert.equal(draw.independentDraw, true);
  assert.deepEqual(draw.result, record.result);
});

test('an ordinary IndexedDB save persists an offline marker-only restore before trimming the local mirror', async (t) => {
  let quota = false;
  const storage = memoryStorage(t, (key, value) => {
    if (quota && key === DIVINATION_RECORDS_STORAGE_KEY && value !== '[]') {
      throw new DOMException('Storage full', 'QuotaExceededError');
    }
  });
  const { metadata, originals } = memoryHistoryDb(t);
  const { exportAllDivinationRecordsForBackup, importDivinationRecords, saveDivinationRecord } = await import('../src/v2-ui/cases-store');
  const record = {
    id: 'offline-marker', method: 'tarot' as const, question: '工作如何', inputJson: '{"question":"工作如何"}',
    result: { data: { cards: ['世界'] } },
  };
  const saved = await saveDivinationRecord(record);
  assert.ok(saved);
  const original = originals.get(record.id);
  assert.ok(original);
  await t.test('restore a marker while IndexedDB is unavailable', async (offline) => {
    setGlobal(offline, 'indexedDB', undefined);
    assert.equal((await importDivinationRecords([{ ...saved, independentDraw: true }], storage)).added, 1);
    assert.equal(JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!)[0].independentDraw, true);
  });
  assert.equal(metadata.get(record.id)?.independentDraw, undefined);

  quota = true;
  assert.equal((await saveDivinationRecord({ ...record, id: 'ordinary' }))?.id, 'ordinary');
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), '[]');
  assert.equal(metadata.get(record.id)?.independentDraw, true);
  assert.equal(originals.get(record.id), original);

  assert.equal((await saveDivinationRecord({ ...record, id: 'ordinary-replacement' }))?.id, 'ordinary-replacement');
  const exported = await exportAllDivinationRecordsForBackup(storage);
  assert.deepEqual(exported.map(({ id }) => id).sort(), [record.id, 'ordinary-replacement']);
  assert.equal(exported.find(({ id }) => id === record.id)?.independentDraw, true);
});

test('an aborted IndexedDB save keeps a local-only independent-draw marker through mirror trimming', async (t) => {
  const { exportAllDivinationRecordsForBackup, importDivinationRecords, saveDivinationRecord } = await import('../src/v2-ui/cases-store');
  const { BACKUP_FORMAT_TAG, importLocalDataBackup } = await import('../src/v2-ui/data-backup');
  const record = {
    id: 'original-draw', method: 'tarot' as const, question: '工作如何', inputJson: '{"question":"工作如何"}',
    result: { data: { cards: ['世界'] } }, updatedAt: '2020-01-01T00:00:00.000Z',
  };

  for (const limit of ['mirror cap', 'localStorage quota']) {
    await t.test(limit, async (subtest) => {
      let quota = false;
      let quotaRejections = 0;
      const storage = memoryStorage(subtest, (key, value) => {
        if (quota && key === DIVINATION_RECORDS_STORAGE_KEY && JSON.parse(value).length > 2) {
          quotaRejections++;
          throw new DOMException('Storage full', 'QuotaExceededError');
        }
      });
      const { metadata, originals, abortNextWrite } = memoryHistoryDb(subtest);
      const fillers = Array.from({ length: limit === 'mirror cap' ? 30 : 2 }, (_, i) => ({
        ...record, id: `filler-${i}`, question: `其他问题 ${i}`, updatedAt: '2020-01-02T00:00:00.000Z',
        ...(i === 0 ? { independentDraw: true } : {}),
      }));
      assert.equal((await importDivinationRecords([record, ...fillers], storage)).added, fillers.length + 1);
      const original = originals.get(record.id);
      assert.ok(original);
      const restore = importLocalDataBackup(JSON.stringify({
        format: BACKUP_FORMAT_TAG, schemaVersion: 1,
        items: { [DIVINATION_RECORDS_STORAGE_KEY]: JSON.stringify([{ ...record, result: undefined, independentDraw: true }]) },
      }), storage);
      assert.equal(restore.historyAdded, 1);
      const mirror = () => JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!) as
        { id: string; independentDraw?: true; result?: unknown; fullResult?: unknown }[];
      assert.equal(mirror().find(({ id }) => id === record.id)?.independentDraw, true);
      assert.equal(metadata.get(record.id)?.independentDraw, undefined);

      abortNextWrite();
      quota = limit === 'localStorage quota';
      assert.equal((await saveDivinationRecord({ ...record, id: 'ordinary' }))?.id, 'ordinary');
      assert.equal(metadata.has('ordinary'), false);
      assert.equal(metadata.get(record.id)?.independentDraw, undefined);
      assert.equal(quotaRejections, quota ? 1 : 0);
      const rows = mirror();
      assert.equal(rows.length, quota ? 2 : 30);
      assert.ok(rows.some(({ id }) => id === 'ordinary'));
      const marker = rows.find(({ id }) => id === record.id);
      assert.equal(marker?.independentDraw, true);
      assert.equal(marker?.result, undefined);
      assert.equal(marker?.fullResult, undefined);

      assert.equal((await saveDivinationRecord({ ...record, id: 'ordinary-replacement' }))?.id, 'ordinary-replacement');
      assert.equal(metadata.get(record.id)?.independentDraw, true);
      assert.equal(originals.get(record.id), original);
      const exported = await exportAllDivinationRecordsForBackup(storage);
      assert.equal(exported.some(({ id }) => id === 'ordinary'), false);
      assert.ok(exported.some(({ id }) => id === 'ordinary-replacement'));
      const draw = exported.find(({ id }) => id === record.id);
      assert.equal(draw?.independentDraw, true);
      assert.deepEqual(draw?.result, record.result);
    });
  }
});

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

test('a failed A → B → A compatibility revert restores B and retries A on the next blur', { timeout: 5000 }, async (t) => {
  type Result = { data: { kind: string }; prompt: { text: string } };
  const overview = (question: string): Result => ({
    data: { kind: 'multi-compat' }, prompt: { text: `已完成的合盘 ${question}` },
  });
  const pendingB = Promise.withResolvers<{ result: Result }>();
  const calls: string[] = [];
  mockImports(t, {
    'calculation.ts': {
      '../multi-compat': {
        normalizeCompatibilityPayload() {}, saveCompatSystems() {},
        runMultiCompat({ question }: { question: string }) {
          calls.push(question[0]);
          if (calls.length === 1) return pendingB.promise;
          if (calls.length === 2) return Promise.reject(new Error('计算失败'));
          return Promise.resolve({ result: overview('A') });
        },
      },
      '../../web-boards/compat-overview-board': { renderCompatOverviewBoard() {} },
    },
  });
  setGlobal(t, 'window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  setGlobal(t, 'document', { createElement: () => new TestElement(), createElementNS: () => new TestElement() });
  const { createResultState } = await import('../src/v2-ui/result-page/state');
  const { createResultPrompt } = await import('../src/v2-ui/result-page/prompt');
  const { createResultCalculation } = await import('../src/v2-ui/result-page/calculation');
  const state = createResultState(() => '默认问题');
  const method = 'bazi-synastry';
  state.currentCtx = { mode: 'compatibility', activeMethod: method, question: 'A', person: {} as never, partner: {} as never };
  state.questionDraft = state.lastAppliedQuestion = 'A';
  const publications: string[] = [];
  let published = Promise.withResolvers<void>();
  const options: Parameters<typeof createResultCalculation>[0] = {
    container: {} as HTMLElement, sharedAiPane: null, onBackToForm() {},
    onActiveResultChange(_method, payload) {
      publications.push(state.stripAppendixFromQuestion(String(payload.question)));
      published.resolve();
    },
  };
  const board = {
    boardContainer: new TestElement(), loadingBanner: new TestElement(),
    showLoadingError() {}, resetReport() {}, syncInteractiveControlsBar() {}, applyChartViewMode() {},
  } as unknown as Parameters<typeof createResultCalculation>[2];
  const prompt = createResultPrompt(options, state, board, () => calculation.loadAndRenderActiveTab());
  const calculation = createResultCalculation(options, state, board, prompt, {} as never, {} as never);
  t.after(() => { prompt.cancelPendingWork(); calculation.cancelCalculation(); state.lifetime.abort(); });
  prompt.syncResultPromptDisplay(method, { question: 'A' }, overview('A'));
  const input = (value: string) => {
    prompt.questionTextarea.value = value;
    prompt.questionTextarea.dispatchEvent(new Event('input'));
  };
  const blur = () => prompt.questionTextarea.dispatchEvent(new Event('blur'));
  input('B');
  blur();
  input('A');
  pendingB.resolve({ result: overview('B') });
  await published.promise;
  assert.deepEqual(publications, ['B']);
  assert.equal(prompt.displayedQuestion, 'B');
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(state.lastAppliedQuestion, 'B');
  published = Promise.withResolvers<void>();
  blur();
  await published.promise;
  assert.deepEqual(publications, ['B', 'B']);
  assert.equal(state.lastAppliedQuestion, 'B');
  assert.equal(prompt.questionTextarea.value, 'A');
  published = Promise.withResolvers<void>();
  blur();
  assert.deepEqual(calls, ['B', 'A', 'A']);
  await published.promise;
  assert.deepEqual(publications, ['B', 'B', 'A']);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(state.lastAppliedQuestion, 'A');
});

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
  const { useWorkspacePreferences } = await import('../src/app/hooks/useWorkspacePreferences');
  const { useWorkspaceRouteState } = await import('../src/app/hooks/useWorkspaceRouteState');
  const { useWorkspaceBrowserNavigation } = await import('../src/app/hooks/useWorkspaceBrowserNavigation');
  const { SettingsModal } = await import('../src/app/components/SettingsModal');
  const { MePage } = await import('../src/app/components/MePage');
  const catalog = await import('../src/app/workspace-catalog');
  const { BACKUP_FORMAT_TAG, importLocalDataBackup } = await import('../src/v2-ui/data-backup');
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
  const staged = { ...initial, theme: 'indigo', defaultChartFeature: 'ziwei', defaultDivinationFeature: 'tarot' };
  (general().setDraft as (value: unknown) => void)(staged);
  catalog.applyWorkspaceTheme('indigo');
  assert.deepEqual(general().draft, staged);

  function restore(preferences: typeof workspacePrefs, mode: 'dark' | 'light') {
    return importLocalDataBackup(JSON.stringify({
      format: BACKUP_FORMAT_TAG, schemaVersion: 1,
      items: { mingyu_workspace_preferences_v5: JSON.stringify(preferences), 'mingyu-theme-mode': mode },
    }), storage);
  }
  assert.equal(restore(initial, 'dark').settingsRestored, 2);
  assert.deepEqual(general().draft, initial);
  assert.equal(general().colorScheme, 'dark');
  const save = findProps(settings(), (props) => props.children === '保存设置')!;
  (save.onClick as () => void)();
  assert.deepEqual(saved, initial);
  assert.equal(meSwitch().checked, true);
  assert.equal(renderRoute().preferredPersonalChartTab, initial.defaultChartFeature);
  assert.equal(renderRoute().currentDivinationMethod, initial.defaultDivinationFeature);

  const next = { ...initial, defaultChartFeature: 'ziwei', defaultDivinationFeature: 'tarot' } as const;
  assert.equal(restore(next, 'light').settingsRestored, 2);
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
