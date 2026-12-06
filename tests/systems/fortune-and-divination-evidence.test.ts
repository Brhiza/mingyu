import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { createElement } from 'react';
import { loadBrowserStyles, renderBoard } from '../web/render-board';
import { digestInstant } from '../../src/systems/situation-digest/calendar';
import { buildLiurenLifeYearSection } from '../../src/systems/situation-digest/liuren';
import { resolveQimenMatterFocus } from '../../src/systems/situation-digest/qimen';
import {
  clearAllCachedPackages,
  deleteCachedPackage,
  getCachedPackageStats,
  REMOTE_IMAGE_CACHE_NAME,
} from '../../src/web/remote-assets';

import { buildModernActionGuide } from '../../src/systems/fortune/almanac-modern';

const birth = {
  year: 1990, month: 5, day: 15, timezone: 8,
  clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
} as const;

test('奇门摘要分别按日时柱取遁干，允许飞盘天干落中五', async () => {
  const question = '我想求职，机会如何？';
  const { prompt } = await calculate('qimen', {
    question, divinationTime: '2026-01-09T20:00:00Z',
    qimen: { method: 'zhuanpan', juMethod: 'chaibu', scope: 'hour' },
  });
  assert.match(prompt.text, /求测人\/日干（甲）落兑/);
  const { text } = resolveQimenMatterFocus(question, [
    { gong: 5, tianPan: { stem: '庚' } },
    { gong: 6, tianPan: { stem: '壬', star: '天任' } },
  ], [], '天任', { day: '甲申', hour: '甲辰' });
  assert.match(text, /日干（甲）落5宫/);
  assert.match(text, /时干（甲）落6宫/);
});

test('六壬行年在农历正月初一换岁，并分别标出天地盘落位', async () => {
  const question = '我是男士，出生于1990年，问工作';
  const { prompt } = await calculate('liuren', { question, divinationTime: '2026-01-20T12:00:00+08:00' });
  assert.match(prompt.text, /庚午（虚岁36岁）/);
  assert.match(prompt.text, /男命行年[^\n]*辛丑/);
  assert.match(prompt.text, /地盘午上见天盘子乘螣蛇；天盘午乘白虎临子/);
  for (const [time, age, expected] of [
    ['2026-02-16T23:59:59+08:00', 36, '辛丑'],
    ['2026-02-17T00:00:00+08:00', 37, '壬寅'],
  ] as const) {
    const section = buildLiurenLifeYearSection(question, Date.parse(time), []);
    assert.ok(section.includes(`虚岁${age}岁`));
    assert.ok(section.includes(expected));
  }
});

test('即时七政摘要从星座索引取宫支，包含索引零', () => {
  for (const [mingGong, branch, ruler] of [[10, '子', '土'], [0, '戌', '火']] as const) {
    const lines = digestInstant({ qizheng: {
      mingGong, mingZhu: ruler,
      twelvePalaces: [{ signIndex: 10, signBranch: '子' }, { signIndex: 0, signBranch: '戌' }],
    } });
    assert.ok(lines.some((line) => line.includes(`即时七政命宫${branch}宫（命主${ruler}）`)));
  }
});

test('八字看板在交运前后都保留同一流年', async (t) => {
  loadBrowserStyles(t);
  const { extractBaziPayload } = await import('../../src/app/components/boards/natal-east/bazi-data');
  const { BaziFortuneFlow, useBaziFortune } = await import('../../src/app/components/boards/natal-east/BaziFortuneFlow');
  for (const [referenceTime, cycleIndex] of [
    ['2007-08-05T15:05:59Z', 0], ['2007-08-05T15:06:00Z', 1],
  ] as const) {
    const { data } = await calculate('bazi', { question: '交运如何？', birth, gender: 'male', referenceTime });
    const payload = extractBaziPayload(data);
    assert.ok(payload);
    function Probe({ chart }: { chart: NonNullable<typeof payload> }) {
      const flow = useBaziFortune(chart);
      assert.equal(flow.activeCycle?.index, cycleIndex);
      assert.equal(flow.year, 2007);
      assert.equal(flow.yearRange[cycleIndex === 0 ? 1 : 0], 2007);
      return createElement(BaziFortuneFlow, { flow });
    }
    await renderBoard(Probe, { chart: payload });
  }
});

test('紫微看板保留童限，并把小限年龄标成小限虚岁', async (t) => {
  loadBrowserStyles(t);
  const { extractZiweiBundle, formatZiweiAgeRange } = await import('../../src/app/components/boards/natal-east/ziwei-data');
  const { ZiweiPalaceDetail } = await import('../../src/app/components/boards/natal-east/ZiweiPalace');
  const { data } = await calculate('ziwei', {
    question: '核对童限', birth, gender: 'male', referenceTime: '1990-06-15T04:00:00Z',
  });
  const bundle = extractZiweiBundle(data);
  assert.ok(bundle);
  const palace = bundle.natal.palaces.find(({ name }) => name === '命宫');
  assert.ok(palace);
  assert.equal(formatZiweiAgeRange(palace), '大限 5–14岁');
  const ageRangeLabel = formatZiweiAgeRange(palace, bundle.decadalPeriod);
  assert.equal(ageRangeLabel, '童限 1–4岁');
  const html = await renderBoard(ZiweiPalaceDetail, {
    palace, ageRangeLabel, prefix: '限', layerTitle: '大限盘', trines: '', scope: new Map(), onSelect: () => {},
  });
  assert.match(html, /童限 1–4岁/);
  assert.match(html, /小限虚岁/);
});

test('奇门看板按盘式显示中五寄宫或飞布', async (t) => {
  loadBrowserStyles(t);
  const { QimenBoard } = await import('../../src/app/components/boards/traditional/QimenBoard');
  for (const [method, feipanMode, label] of [
    ['zhuanpan', undefined, '寄艮八'], ['feipan', 'star-only', '九星飞布'], ['feipan', 'all-fly', '九宫全飞'],
  ] as const) {
    const { data } = await calculate('qimen', {
      question: '核对中宫', divinationTime: '2026-01-05T00:00:00Z',
      qimen: { method, scope: 'hour', juMethod: 'chaibu', centerPalace: 'yang-gen8-yin-kun2', feipanMode },
    });
    const html = await renderBoard(QimenBoard, { method: 'qimen', data });
    assert.ok(html.includes(label), label);
    assert.doesNotMatch(html, /寄坤二/);
  }
});

test('宿曜看板沿用参考年值宿与牛宿归并规则，关系距离取最短弧', async (t) => {
  loadBrowserStyles(t);
  const { SuyaoBoard, describeSanjiuStep } = await import('../../src/app/components/boards/astro/SuyaoBoard');
  assert.deepEqual(describeSanjiuStep(0, 5), { shortChar: '成', fullLabel: '中距离 · 危成（成宿）' });
  for (const [oxMergeRule, expected] of [['nv', '女宿'], ['dou', '斗宿']] as const) {
    for (const year of [2010, 2011]) {
      const { data } = await calculate('suyao', {
        question: '核对牛宿归并', person1: { year: 1990, month: 5, day: 15, timezone: 8 },
        targetDate: { year, month: 6, day: 1 }, options: { oxMergeRule },
      });
      const html = await renderBoard(SuyaoBoard, { method: 'suyao', data });
      if (year === 2010) {
        assert.equal(data.timing.year.mansion.fullName, expected);
        const value = html.match(/2010 流年值宿<\/dt><dd[^>]*><strong>([^<]+)/)?.[1];
        assert.ok(value?.startsWith(expected), value);
      }
      assert.equal(html.match(/2010年<\/small><strong>([^<]+)/)?.[1], expected);
    }
  }
});

test('印占看板裁剪出生前中运，并用有效区间计算时长', async (t) => {
  loadBrowserStyles(t);
  const { VedicBoard } = await import('../../src/app/components/boards/astro/VedicBoard');
  const { data } = await calculate('vedic', {
    question: '核对出生时中运', referenceTime: '1990-05-16T00:00:00Z',
    birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4 },
  });
  const html = await renderBoard(VedicBoard, { method: 'vedic', data });
  assert.match(html, /1990-05-15 至 1990-08-23/);
  assert.match(html, /0\.27 年/);
  assert.doesNotMatch(html, /1989-09/);
});

test('玛雅看板用所选流年的年龄显示第二次银河回归', async (t) => {
  loadBrowserStyles(t);
  const { MayaBoard } = await import('../../src/app/components/boards/astro/MayaBoard');
  const { data } = await calculate('maya', {
    question: '核对回归年龄', person1: { year: 1920, month: 6, day: 15 },
    targetDate: { year: 2024, month: 6, day: 15 },
  });
  const html = await renderBoard(MayaBoard, { method: 'maya', data });
  assert.match(html, / · 104岁银河回归/);
  assert.match(html, /满 104 岁银河回归本命能量点/);
});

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
