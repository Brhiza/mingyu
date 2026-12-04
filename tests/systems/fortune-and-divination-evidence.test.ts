import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import {
  clearAllCachedPackages,
  deleteCachedPackage,
  getCachedPackageStats,
  REMOTE_IMAGE_CACHE_NAME,
} from '../../src/web/remote-assets';

import { buildModernActionGuide } from '../../src/systems/fortune/almanac-modern';

test('月运和年运建议可重复计算，追问拒绝篡改盘面分值', async () => {
  const sampleMonthlyInput = {
    question: '问题',
    scope: 'monthly' as const,
    target: { year: 2024, month: 1 },
    birth: {
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
      timezone: 8,
    },
    gender: 'female' as const,
    caseName: '示例',
    location: { latitude: 39.9, longitude: 116.4 },
    currentTime: '2024-01-06T00:26:10Z',
  };

  const monthlyBefore = await calculate('fortune', sampleMonthlyInput);
  // 连续调用不同分数、不同十神与奇门值神，确认不会跨请求修改模块内权重常量
  const { calendar } = monthlyBefore.data as { calendar: Parameters<typeof buildModernActionGuide>[0]['calendar'] };
  for (const overallScore of [48, 92, 55, 88]) {
    buildModernActionGuide({
      scope: 'daily',
      overallScore,
      calendar,
      qimen: { zhiShi: '开', zhiShiGod: '太阴', zhiShiVoid: false },
      activeTenGod: '正财',
      tenGodTone: 'unfav',
      seedKey: `probe:${overallScore}`,
    });
  }
  const monthlyAfter = await calculate('fortune', sampleMonthlyInput);
  assert.deepEqual(
    (monthlyAfter.data as { overview: { actionGuide: { suitable: string[] } } }).overview.actionGuide.suitable,
    (monthlyBefore.data as { overview: { actionGuide: { suitable: string[] } } }).overview.actionGuide.suitable,
  );

  // 模拟 HEAD 顺序漂移后的月运 & 年运历史快照：其余全盘事实完全一致，仅 actionGuide.suitable 顺序不同
  const yearlyInput = {
    ...sampleMonthlyInput,
    scope: 'yearly' as const,
    target: { year: 2025 },
  };
  const yearly = await calculate('fortune', yearlyInput);

  for (const [label, res] of [
    ['monthly', monthlyBefore],
    ['yearly', yearly],
  ] as const) {
    const cloned = structuredClone(res) as typeof res & {
      data: {
        overview: { overallScore: number; actionGuide: { suitable: string[]; caution: string[] } };
      };
    };
    cloned.data.overview.actionGuide.suitable = [...cloned.data.overview.actionGuide.suitable].reverse();
    const followed = await reprompt({ method: 'fortune', result: res, question: `${label} 追问` });
    assert.match(followed.prompt.text, new RegExp(`${label} 追问`));

    const invalidCaution = structuredClone(res);
    invalidCaution.data.overview.actionGuide.caution = [];
    await assert.rejects(
      () => reprompt({ method: 'fortune', result: invalidCaution, question: '再问' }),
      /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
    );

    const tamperedScore = structuredClone(res);
    tamperedScore.data.overview.overallScore += 1;
    await assert.rejects(
      () => reprompt({ method: 'fortune', result: tamperedScore, question: '再问' }),
      /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
    );
  }
});

test('太乙时计提示词明确标明 240 周对照直使与《金镜式经》卷一时节直使各自口径，不混淆主客三门判据', async () => {
  const res = await calculate('taiyi', {
    question: '夏至后时计直使辨析',
    taiyi: { scope: 'hour', date: '2026-06-22T01:00:00Z' },
  });
  assert.match(res.prompt.text, /门将阴阳和（240周积数对照，主客宫位与三门判据依此口径）/);
  assert.match(res.prompt.text, /【时计直门（卷一时节法）】/);
  assert.match(res.prompt.text, /时节法按杜门直使/);
  assert.match(res.prompt.text, /上文盘面与下文三门具否判据均依积数240周对照直使（休门），两法并列对照/);
});

test('设置中心皮肤缓存统计、单项清理与清空全部均覆盖按需图片桶 mingyu-remote-images-v1', async () => {
  const origin = 'https://assets.example';
  const buckets = new Map<string, Map<string, Response>>();
  const keyFor = (req: RequestInfo | URL) => (typeof req === 'string' ? req : req instanceof URL ? req.href : req.url);
  const cacheStorage = {
    async has(name: string) {
      return buckets.has(name);
    },
    async open(name: string) {
      let bucket = buckets.get(name);
      if (!bucket) buckets.set(name, bucket = new Map());
      return {
        async match(req: RequestInfo | URL) {
          return bucket!.get(keyFor(req))?.clone();
        },
        async put(req: RequestInfo | URL, res: Response) {
          bucket!.set(keyFor(req), res.clone());
        },
        async delete(req: RequestInfo | URL) {
          return bucket!.delete(keyFor(req));
        },
        async keys() {
          return [...bucket!.keys()].map((u) => new Request(u));
        },
      };
    },
    async delete(name: string) {
      return buckets.delete(name);
    },
  } as unknown as CacheStorage;

  const yueBody = 'yue-img';
  const shiBody = 'shi-img';
  const yueHash = createHash('sha256').update(yueBody).digest('hex');
  const shiHash = createHash('sha256').update(shiBody).digest('hex');
  const yueUrl = `${origin}/divination-themes/yue/banner.webp?asset=${yueHash}`;
  const shiUrl = `${origin}/divination-themes/shi/logo.webp?asset=${shiHash}`;

  const manifest = {
    version: 1,
    skins: [
      { id: 'yue', label: '月影', swatches: ['#111111', '#222222', '#333333'] },
      { id: 'shi', label: '时序', swatches: ['#444444', '#555555', '#666666'] },
    ],
    packages: {
      'theme:yue': { fingerprint: yueHash, bytes: yueBody.length, files: [{ path: '/divination-themes/yue/banner.webp', bytes: yueBody.length, hash: yueHash }] },
      'theme:shi': { fingerprint: shiHash, bytes: shiBody.length, files: [{ path: '/divination-themes/shi/logo.webp', bytes: shiBody.length, hash: shiHash }] },
    },
  };
  const fetcher = (async () => Response.json(manifest)) as typeof fetch;

  const imageCache = await cacheStorage.open(REMOTE_IMAGE_CACHE_NAME);
  await imageCache.put(yueUrl, new Response(yueBody, { headers: { 'content-type': 'image/webp', 'x-mingyu-verified-asset-sha256': yueHash } }));
  await imageCache.put(shiUrl, new Response(shiBody, { headers: { 'content-type': 'image/webp', 'x-mingyu-verified-asset-sha256': shiHash } }));

  const statsBefore = await getCachedPackageStats({ origin, fetcher, cacheStorage });
  assert.deepEqual(statsBefore.map((s) => s.packageId).sort(), ['theme:shi', 'theme:yue']);

  const removedYue = await deleteCachedPackage('theme:yue', { origin, fetcher, cacheStorage });
  assert.equal(removedYue, 1);
  assert.equal(await imageCache.match(yueUrl), undefined);
  assert.ok(await imageCache.match(shiUrl));

  assert.equal(await clearAllCachedPackages({ cacheStorage }), true);
  assert.equal(buckets.has(REMOTE_IMAGE_CACHE_NAME), false);
  assert.equal((await getCachedPackageStats({ origin, fetcher, cacheStorage })).length, 0);
});
