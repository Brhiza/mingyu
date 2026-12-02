import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { calculate, reprompt } from '../src/core';
import { getFlowMonthDays } from '../src/systems/bazi/flow-calendar';
import { buildFortuneOverview } from '../src/systems/fortune/scoring';
import { buildDailyHoursTimeline } from '../src/systems/fortune/timeline';

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function memoryCacheStorage() {
  const buckets = new Map<string, Map<string, Response>>();
  const keyFor = (req: RequestInfo | URL) => (typeof req === 'string' ? req : req instanceof URL ? req.href : req.url);
  const bucketFor = (name: string) => {
    let bucket = buckets.get(name);
    if (!bucket) {
      bucket = new Map();
      buckets.set(name, bucket);
    }
    return bucket;
  };
  return {
    buckets,
    async open(name: string) {
      const bucket = bucketFor(name);
      return {
        async match(req: RequestInfo | URL) {
          const hit = bucket.get(keyFor(req));
          return hit ? hit.clone() : undefined;
        },
        async put(req: RequestInfo | URL, res: Response) {
          const key = keyFor(req);
          bucket.delete(key);
          bucket.set(key, res.clone());
        },
        async delete(req: RequestInfo | URL) {
          return bucket.delete(keyFor(req));
        },
        async keys() {
          return [...bucket.keys()].map((url) => new Request(url));
        },
      };
    },
    async keys() {
      return [...buckets.keys()];
    },
    async delete(name: string) {
      return buckets.delete(name);
    },
  };
}

test('R18-1: 归档日运（旧时辰五不遇/纳音规则）可通过复问校验，新排盘仍用最新时辰规则且篡改仍被拦截', async () => {
  const target = { year: 2024, month: 2, day: 5 };
  const input = { scope: 'daily' as const, target, question: '今日行事宜忌' };
  const current = await calculate('fortune', input);
  const currentData = current.data as {
    timeline: { hours?: Array<{ name: string; ganzhi: string; rating: string; score: number }> };
    overview: Parameters<typeof buildFortuneOverview>[0] extends infer P
      ? P extends { hours?: unknown }
        ? ReturnType<typeof buildFortuneOverview>
        : never
      : never;
    qimenSummary: Parameters<typeof buildFortuneOverview>[0]['qimen'];
    calendar: Parameters<typeof buildFortuneOverview>[0]['calendar'];
  };

  // 2024-02-05 为己亥日：当前规则下 乙亥（21:00-23:00）属五不遇时、评为慎，不再出现在前 3 吉时；旧版单柱表仅判 乙丑
  const currentHours = currentData.timeline.hours ?? [];
  const yihaiCurrent = currentHours.find((h) => h.ganzhi === '乙亥');
  assert.equal(yihaiCurrent?.rating, '慎');
  assert.deepEqual(currentData.overview.actionGuide.luckyElements.hours, ['07:00–09:00', '13:00–15:00', '19:00–21:00']);

  const legacyHours = buildDailyHoursTimeline(2024, 2, 5, null, undefined, true, true);
  assert.notEqual(legacyHours.find((h) => h.ganzhi === '乙亥')?.rating, '慎');
  const legacyOverview = buildFortuneOverview({
    scope: 'daily',
    calendar: currentData.calendar,
    qimen: currentData.qimenSummary,
    bazi: null,
    ziwei: null,
    astrolabe: null,
    hours: legacyHours,
    legacySanhe: true,
  });
  assert.deepEqual(legacyOverview.actionGuide.luckyElements.hours, ['13:00–15:00', '07:00–09:00', '21:00–23:00']);

  const legacyResult = {
    ...current,
    data: {
      ...currentData,
      overview: legacyOverview,
      timeline: { hours: legacyHours },
    },
  };
  const prompted = await reprompt({ method: 'fortune', result: legacyResult, question: '请结合今日时辰细说' });
  assert.match(prompted.prompt.text, /请结合今日时辰细说/);
  assert.match(prompted.prompt.text, /乙亥/);

  const tamperedResult = {
    ...legacyResult,
    data: {
      ...legacyResult.data,
      overview: {
        ...legacyOverview,
        overallScore: legacyOverview.overallScore + 1,
      },
    },
  };
  await assert.rejects(
    () => reprompt({ method: 'fortune', result: tamperedResult, question: '再问' }),
    (err: unknown) => err instanceof Error && (('code' in err && err.code === 'REPROMPT_SNAPSHOT_TAMPERED') || /不一致/.test(err.message)),
  );
});

test('R18-2: 预取主题包缓存与 SW 按需远端图片 256 上限裁剪彻底隔离', async () => {
  const cacheStorage = memoryCacheStorage();
  const packCache = await cacheStorage.open('mingyu-remote-assets-v1');
  const packUrls: string[] = [];
  for (let i = 0; i < 265; i++) {
    const body = `pack-webp-${i}`;
    const hash = sha256Hex(body);
    const src = `https://assets.sydf.cc/divination-themes/yue/cards/card-${i}.webp?asset=${hash}`;
    packUrls.push(src);
    await packCache.put(src, new Response(body, { headers: { 'content-type': 'image/webp' } }));
  }

  let fetchCount = 0;
  let activateWait: Promise<unknown> | undefined;
  const listeners = new Map<string, (event: unknown) => void>();
  const context = vm.createContext({
    URL,
    Response,
    Request,
    crypto: webcrypto,
    caches: cacheStorage,
    self: {
      location: { origin: 'https://app.example' },
      addEventListener(type: string, handler: (event: unknown) => void) {
        listeners.set(type, handler);
      },
      clients: { async claim() {} },
    },
    fetch: async (input: string) => {
      fetchCount++;
      const url = new URL(input);
      const hash = url.searchParams.get('asset') ?? '';
      return new Response(`net-webp-${hash}`, { headers: { 'content-type': 'image/webp' } });
    },
  });
  vm.runInContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), context);

  // 1. SW 激活后不得裁剪预取主题包缓存
  const activateHandler = listeners.get('activate');
  assert.ok(activateHandler);
  activateHandler({
    waitUntil(p: Promise<unknown>) {
      activateWait = p;
    },
  });
  await activateWait;
  assert.equal((await packCache.keys()).length, 265);

  // 2. 读取已预取的主题包资源命中 REMOTE_ASSET_CACHE（0 次网络请求），不写入按需缓存
  const hitProxy = new URL(`https://app.example/_mingyu/remote-image?src=${encodeURIComponent(packUrls[0]!)}`);
  const hitRes = await (vm.runInContext('handleRemoteImage', context) as (u: URL) => Promise<Response>)(hitProxy);
  assert.equal(hitRes.status, 200);
  assert.equal(await hitRes.text(), 'pack-webp-0');
  assert.equal(fetchCount, 0);
  const imageCache = await cacheStorage.open('mingyu-remote-images-v1');
  assert.equal((await imageCache.keys()).length, 0);

  // 3. 按需拉取超过 256 张图片时，仅将 mingyu-remote-images-v1 控制在 256 条，预取包仍完整保留 265 条
  for (let i = 0; i < 258; i++) {
    // 为保证 SHA-256 与 URL 的 asset 参数严格匹配，构造带特定哈希的请求，并让 mock fetch 返回固定前缀匹配内容
    const payload = `on-demand-webp-${i}`;
    const digest = sha256Hex(payload);
    context.__nextPayload = payload;
    const src = `https://assets.sydf.cc/divination-themes/shi/cards/d-${i}.webp?asset=${digest}`;
    const proxy = new URL(`https://app.example/_mingyu/remote-image?src=${encodeURIComponent(src)}`);
    vm.runInContext(
      `self.__lastFetchPayload = __nextPayload`,
      context,
    );
    const handler = vm.runInContext(
      `(() => { fetch = async () => new Response(self.__lastFetchPayload, { headers: { 'content-type': 'image/webp' } }); return handleRemoteImage; })()`,
      context,
    ) as (u: URL) => Promise<Response>;
    const res = await handler(proxy);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), payload);
  }
  assert.equal((await imageCache.keys()).length, 256);
  assert.equal((await packCache.keys()).length, 265);
});

test('R18-3: check-worker-profile 脚本不依赖 .ts 剥离即可在原生 Node 22+ 装载离线规则', () => {
  const scriptText = readFileSync(new URL('../scripts/check-worker-profile.mjs', import.meta.url), 'utf8');
  assert.equal(/^\s*import\b[^;\n]*\.ts['"]/m.test(scriptText), false);
  execFileSync(
    process.execPath,
    [
      '--no-experimental-strip-types',
      '-e',
      "import('./src/shared/offline-manifest-rules.mjs').then((m) => { if (typeof m.isCompleteOfflineCore !== 'function') process.exit(1); })",
    ],
    { cwd: process.cwd(), stdio: 'pipe' },
  );
});

test('R18-4: 八字流日表保留儒略历 1500-02-29 闰日且日期/起始时间戳严格连续无重叠', () => {
  const days = getFlowMonthDays(1500, 1);
  const feb28 = days.find((d) => d.key === '1500-02-28');
  const feb29 = days.find((d) => d.key === '1500-02-29');
  const mar01 = days.find((d) => d.key === '1500-03-01');
  assert.ok(feb28 && feb29 && mar01, '1500 年惊蛰月应包含 2/28、2/29、3/01 三天');
  assert.equal(feb29.segments[0]!.startTimestamp - feb28.segments[0]!.startTimestamp, 86_400_000);
  assert.equal(mar01.segments[0]!.startTimestamp - feb29.segments[0]!.startTimestamp, 86_400_000);
  assert.notEqual(feb29.ganZhi, mar01.ganZhi);
  assert.notEqual(feb28.ganZhi, feb29.ganZhi);
});
