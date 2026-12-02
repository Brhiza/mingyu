import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

function loadSwSandbox(options?: {
  initialCaches?: Array<[string, Map<string, Response>]>;
  fetchImpl?: (input: unknown) => Promise<Response>;
}) {
  const store = new Map<string, Map<string, Response>>(options?.initialCaches ?? []);
  const listeners = new Map<string, (event: unknown) => void>();
  let skipWaitingCalls = 0;

  const sandbox = {
    self: {
      location: { origin: 'https://mingyu.example' },
      addEventListener(type: string, handler: (event: unknown) => void) {
        listeners.set(type, handler);
      },
      skipWaiting() {
        skipWaitingCalls++;
        return Promise.resolve();
      },
      clients: { claim: () => Promise.resolve() },
    },
    caches: {
      async keys() {
        return [...store.keys()];
      },
      async delete(name: string) {
        return store.delete(name);
      },
      async open(name: string) {
        let bucket = store.get(name);
        if (!bucket) {
          bucket = new Map();
          store.set(name, bucket);
        }
        return {
          add: async (url: string) => {
            bucket!.set(url, new Response(`cached:${url}`, { status: 200 }));
          },
          addAll: async () => undefined,
          keys: async () => [...bucket!.keys()].map((key) => ({
            url: new URL(key, 'https://mingyu.example').href,
          })),
          delete: async (request: { url: string }) => {
            const url = new URL(request.url);
            return bucket!.delete(request.url) || bucket!.delete(url.pathname + url.search);
          },
          match: async (req: string | { url?: string }) => {
            const key = typeof req === 'string' ? req : req?.url ?? '';
            const pathname = key.startsWith('http') ? new URL(key).pathname : key;
            return bucket!.get(key) ?? bucket!.get(pathname);
          },
          put: async (req: string | { url?: string }, res: Response) => {
            const key = typeof req === 'string' ? req : req?.url ?? '';
            const pathname = key.startsWith('http') ? new URL(key).pathname : key;
            bucket!.set(pathname, res);
          },
        };
      },
    },
    URL,
    Promise,
    Response,
    setTimeout,
    clearTimeout,
    fetch: options?.fetchImpl ?? (async (input: string) => new Response(input === '/' ? workspaceShell : 'ok', {
      headers: { 'content-type': input.endsWith('.png') ? 'image/png'
        : input.endsWith('.webmanifest') ? 'application/manifest+json'
        : input.endsWith('.js') ? 'application/javascript' : 'text/html' },
    })),
  };

  const swPath = join(process.cwd(), 'public', 'sw.js');
  const source = readFileSync(swPath, 'utf8');
  assert.match(source, /__MINGYU_SW_VERSION__/);
  assert.match(source, /__MINGYU_PRECACHE_ASSETS__/);
  assert.doesNotThrow(() => new vm.Script(source, { filename: 'sw.js' }));
  vm.runInNewContext(source, sandbox, { filename: 'sw.js' });

  return {
    store,
    listeners,
    getSkipWaitingCalls: () => skipWaitingCalls,
  };
}

test('Service Worker 激活时清理旧版分桶并保留持久化数据缓存桶', async () => {
  const { store, listeners } = loadSwSandbox({
    initialCaches: [
      ['mingyu-v2-static-oldhash1', new Map()],
      ['mingyu-v2-runtime-oldhash1', new Map()],
      ['mingyu-v2-nav-oldhash1', new Map()],
      ['mingyu-v2-static-v1', new Map()],
      ['mingyu-v2-runtime-v1', new Map()],
      ['mingyu-v2-nav-v1', new Map()],
      ['mingyu-v2-data-v1', new Map([['/static-data/abc/yilin.json', new Response('{}')]])],
      ['external-other-cache', new Map()],
    ],
  });

  const activate = listeners.get('activate');
  assert.ok(activate, '缺少 activate 事件监听');

  const waitPromises: Array<Promise<unknown>> = [];
  activate({
    waitUntil(promise: Promise<unknown>) {
      waitPromises.push(promise);
    },
  });
  await Promise.all(waitPromises);

  assert.deepEqual(
    [...store.keys()].sort(),
    ['external-other-cache', 'mingyu-v2-data-v1'],
  );
});

const workspaceShell = '<div id="v2-workspace-root"></div><script type="module" src="/assets/index.js"></script>';

test('Service Worker 安装不强行接管，仅在收到 SKIP_WAITING 消息后触发 skipWaiting', async () => {
  const { listeners, getSkipWaitingCalls } = loadSwSandbox();
  const install = listeners.get('install');
  const message = listeners.get('message');
  assert.ok(install, '缺少 install 事件监听');
  assert.ok(message, '缺少 message 事件监听');

  const waitPromises: Array<Promise<unknown>> = [];
  install({
    waitUntil(promise: Promise<unknown>) {
      waitPromises.push(promise);
    },
  });
  await Promise.all(waitPromises);
  assert.equal(getSkipWaitingCalls(), 0, 'install 不得无条件 skipWaiting');

  message({ data: { type: 'OTHER' } });
  assert.equal(getSkipWaitingCalls(), 0);

  message({ data: { type: 'SKIP_WAITING' } });
  assert.equal(getSkipWaitingCalls(), 1);
});

test('Service Worker 导航离线时优先回退缓存壳，无缓存时返回中文兜底页，且放行 API 与离线清单', async () => {
  const cachedNav = new Response(workspaceShell, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });

  // 1) 有缓存且断网时回退缓存
  {
    const { listeners } = loadSwSandbox({
      initialCaches: [['mingyu-v2-nav-dev', new Map([['/index.html', cachedNav]])]],
      fetchImpl: async () => {
        throw new Error('network offline');
      },
    });
    const fetchHandler = listeners.get('fetch')!;
    let responded: Promise<Response> | undefined;
    fetchHandler({
      request: {
        method: 'GET',
        url: 'https://mingyu.example/chart',
        mode: 'navigate',
        destination: 'document',
      },
      respondWith(p: Promise<Response>) {
        responded = p;
      },
      waitUntil() {},
    });
    assert.ok(responded);
    const res = await responded;
    assert.equal(await res.text(), workspaceShell);
  }

  // 2) 无缓存且断网时返回 503 中文兜底页，并验证 /api 与 /pwa-offline-manifest.json 不拦截
  {
    const { listeners } = loadSwSandbox({
      fetchImpl: async () => {
        throw new Error('network offline');
      },
    });
    const fetchHandler = listeners.get('fetch')!;

    let apiIntercepted = false;
    fetchHandler({
      request: { method: 'GET', url: 'https://mingyu.example/api/health', mode: 'cors', destination: '' },
      respondWith() {
        apiIntercepted = true;
      },
    });
    assert.equal(apiIntercepted, false);

    let manifestIntercepted = false;
    fetchHandler({
      request: { method: 'GET', url: 'https://mingyu.example/pwa-offline-manifest.json', mode: 'cors', destination: '' },
      respondWith() {
        manifestIntercepted = true;
      },
    });
    assert.equal(manifestIntercepted, false);

    let fallbackPromise: Promise<Response> | undefined;
    fetchHandler({
      request: {
        method: 'GET',
        url: 'https://mingyu.example/',
        mode: 'navigate',
        destination: 'document',
      },
      respondWith(p: Promise<Response>) {
        fallbackPromise = p;
      },
      waitUntil() {},
    });
    assert.ok(fallbackPromise);
    const fallback = await fallbackPromise;
    assert.equal(fallback.status, 503);
    assert.match(await fallback.text(), /当前处于离线状态/);
  }
});
