import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import {
  clearAllCachedPackages,
  deleteCachedPackage,
  getCachedPackageStats,
  REMOTE_IMAGE_CACHE_NAME,
} from '../src/remote-assets';
import { embeddedEphemeris } from '../src/systems/astrology/ephemeris';
import { trueSolarTime } from '../src/systems/astronomy/true-solar';
import { buildModernActionGuide } from '../src/systems/fortune/almanac-modern';
import { castLiuyao } from '../src/systems/liuyao/cast';
import { generateLiuyaoChart } from '../src/systems/liuyao/chart';
import { generateTaiyi } from '../src/systems/taiyi/chart';
import { vimshottariActive as legacyVimshottariActive, vimshottariDashas as legacyVimshottariDashas } from 'caelus';
import { ASHTAKAVARGA_PLANETS } from '../src/systems/vedic/ashtakavarga';
import { evaluateKalaSarpa, relativeHouse } from '../src/systems/vedic/dosha';

const DAY_PER_DASHA_YEAR = 365.25;
const MS_PER_DAY = 86_400_000;
const UNIX_EPOCH_JD = 2_440_587.5;

test('R20-1: buildModernActionGuide 不原地污染模块常量，且月运/年运旧快照 ActionGuide.suitable 乱序可通过复问校验而篡改仍被拦截', async () => {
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
    const followed = await reprompt({ method: 'fortune', result: cloned, question: `${label} 追问` });
    assert.match(followed.prompt.text, new RegExp(`${label} 追问`));

    const invalidCaution = structuredClone(cloned);
    invalidCaution.data.overview.actionGuide.caution = [];
    await assert.rejects(
      () => reprompt({ method: 'fortune', result: invalidCaution, question: '再问' }),
      /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
    );

    const tamperedScore = structuredClone(cloned);
    tamperedScore.data.overview.overallScore += 1;
    await assert.rejects(
      () => reprompt({ method: 'fortune', result: tamperedScore, question: '再问' }),
      /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
    );
  }
});

test('R20-2: 六爻真太阳时旧盘按原 timezoneOffsetMinutes 口径复核，与新版投影不同且篡改仍被拒绝', async () => {
  const divinationTime = '2026-06-22T01:00:00Z';
  const input = {
    question: '旧真太阳时复核',
    divinationTime,
    liuyao: {
      timeStandard: 'true-solar' as const,
      longitude: 77,
      timezoneOffsetMinutes: 330,
      method: 'manual' as const,
      yaos: [6, 7, 8, 9, 7, 8],
    },
  };
  const current = await calculate('liuyao', input);
  const date = new Date(divinationTime);
  const cast = castLiuyao(date.getTime(), input.liuyao);
  const legacyChart = generateLiuyaoChart(
    date,
    cast,
    330,
    undefined,
    { timeStandard: 'true-solar', longitude: 77 },
    false,
    true,
  );
  assert.notEqual(
    JSON.stringify(legacyChart.ganzhi),
    JSON.stringify((current.data as { ganzhi: unknown }).ganzhi),
  );

  const followed = await reprompt({
    method: 'liuyao',
    result: { ...current, data: legacyChart },
    question: '继续断此旧真太阳时卦',
  });
  assert.match(followed.prompt.text, /继续断此旧真太阳时卦/);
  assert.match(followed.prompt.text, new RegExp(legacyChart.ganzhi.hour));

  const tampered = structuredClone(legacyChart);
  tampered.ganzhi.hour = tampered.ganzhi.hour === '甲子' ? '乙丑' : '甲子';
  await assert.rejects(
    () => reprompt({ method: 'liuyao', result: { ...current, data: tampered }, question: '篡改时柱' }),
    /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
  );
});

test('R20-3: 太乙时计提示词明确标明 240 周对照直使与《金镜式经》卷一时节直使各自口径，不混淆主客三门判据', async () => {
  const res = await calculate('taiyi', {
    question: '夏至后时计直使辨析',
    taiyi: { scope: 'hour', date: '2026-06-22T01:00:00Z' },
  });
  assert.match(res.prompt.text, /门将阴阳和（240周积数对照，主客宫位与三门判据依此口径）/);
  assert.match(res.prompt.text, /【时计直门（卷一时节法）】/);
  assert.match(res.prompt.text, /时节法按杜门直使/);
  assert.match(res.prompt.text, /上文盘面与下文三门具否判据均依积数240周对照直使（休门），两法并列对照/);
});

test('R20-4: 太乙历史真太阳时旧盘（如 1400 年）可通过复问校验，篡改局数仍被拦截', async () => {
  const dateIso = '1400-02-13T13:00:00.000Z';
  const input = {
    question: '明初真太阳时太乙旧盘复核',
    taiyi: {
      scope: 'hour' as const,
      date: dateIso,
      timeStandard: 'true-solar' as const,
      longitude: 77,
    },
  };
  const current = await calculate('taiyi', input);
  const date = new Date(dateIso);
  const correction = trueSolarTime(date, 77);
  const { prompt: _prompt, ...legacyChart } = generateTaiyi({
    scope: 'hour',
    date: new Date(correction.effectiveTimestamp),
    termReferenceDate: date,
  });
  const legacyResult = {
    ...current,
    data: {
      input: (current.data as { input: unknown }).input,
      chart: legacyChart,
    },
  };
  const followed = await reprompt({ method: 'taiyi', result: legacyResult, question: '追问此明初真太阳时盘' });
  assert.match(followed.prompt.text, /追问此明初真太阳时盘/);

  const tampered = structuredClone(legacyResult);
  tampered.data.chart.bureau = (tampered.data.chart.bureau % 72) + 1;
  await assert.rejects(
    () => reprompt({ method: 'taiyi', result: tampered, question: '篡改局数' }),
    /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
  );
});

test('R20-5: 印占旧大运时间轴超界（无活跃大运）时同步按旧无主星状态复核 gochara，拒绝伪造 gochara.dasha', async () => {
  const birth = {
    year: 1900,
    month: 5,
    day: 15,
    hour: 12,
    minute: 0,
    second: 0,
    timezone: 8,
    latitude: 39.9042,
    longitude: 116.4074,
  };
  const referenceTime = '2050-01-01T00:00:00Z';
  const current = await calculate('vedic', { birth, referenceTime, question: '晚运过境核查' });
  const data = structuredClone(current.data) as Record<string, any>;
  assert.ok(data.dashas.active?.vimshottari?.mahaKey);

  const { calculateVedicData } = await import('../src/systems/vedic');
  const { legacyGocharaProjection } = await import('../src/systems/vedic/dosha');
  const v2 = await calculateVedicData({ birth, referenceTime }, undefined, false, false, true);
  data.shadbala = v2.shadbala;
  data.gochara = legacyGocharaProjection(v2.gochara);
  delete data.charakarakas;
  delete data.karakamshaLagna;

  // 构造超出旧 120 年时间轴终点、dasha.active 为 null 的旧版 pre-dashamsha 快照
  delete data.dashamsha;
  const { yoginiTimeline: _yt, ...baseDashas } = data.dashas;
  const julianDay = data.basis.julianDay as number;
  const zodiacId = data.basis.zodiacId;
  const moonLon = embeddedEphemeris.longitude('moon', julianDay, { zodiac: zodiacId });
  const targetMs = Date.parse(referenceTime);
  const targetJdUt = targetMs / MS_PER_DAY + UNIX_EPOCH_JD;
  assert.equal(legacyVimshottariActive(moonLon, julianDay, targetJdUt, DAY_PER_DASHA_YEAR), null);
  const { dashas: legacyDashasList } = legacyVimshottariDashas(moonLon, julianDay, 1, DAY_PER_DASHA_YEAR, 9);
  const jdToIsoUtc = (jd: number) => new Date(Math.round((jd - UNIX_EPOCH_JD) * MS_PER_DAY)).toISOString();
  const vimshottariTimeline = legacyDashasList.map((item: { start: number; end: number }, idx: number) => {
    const clipped = idx === 0 ? julianDay : item.start;
    const startIso = jdToIsoUtc(clipped);
    const endIso = jdToIsoUtc(item.end);
    return {
      ...baseDashas.vimshottariTimeline[idx],
      startIso,
      endIso,
      startYearMonth: startIso.slice(0, 7),
      endYearMonth: endIso.slice(0, 7),
      startJd: Number(clipped.toFixed(6)),
      endJd: Number(item.end.toFixed(6)),
      years: Number(((item.end - clipped) / DAY_PER_DASHA_YEAR).toFixed(2)),
      isActive: false,
    };
  });
  data.dashas = {
    ...baseDashas,
    firstMahaStartJd: legacyDashasList[0]!.start,
    active: null,
    vimshottariTimeline,
  };

  // 旧 doshas
  const exemptions = (data.doshas.manglik.exemptions as Array<{ id: string; label: string }>).map(({ id, label }) => ({ id, label }));
  const beneficsId = 'strong_benefics_in_kendra_or_moon';
  const oldSaturnRule = data.doshas.manglik.rawManglik && [1, 4, 7, 8, 12].includes(relativeHouse(data.grahas.saturn.signIndex, data.lagna.signIndex));
  if (oldSaturnRule && !exemptions.some((e) => e.id === beneficsId)) {
    const idx = exemptions.findIndex((e) => e.id === 'saturn_aspect_on_mars');
    exemptions.splice(idx < 0 ? exemptions.length : idx, 0, { id: beneficsId, label: '' });
  }
  const benefics = exemptions.find((e) => e.id === beneficsId);
  if (benefics) benefics.label = '月木成四正关系，或土星落入制衡宫位';
  const longitude = (body: (typeof ASHTAKAVARGA_PLANETS)[number] | 'true_node' | 'mean_node') =>
    embeddedEphemeris.longitude(body, julianDay, { zodiac: zodiacId });
  data.doshas = {
    manglik: {
      ...data.doshas.manglik,
      exemptions,
      effectiveSeverity: exemptions.length ? 'cancelled' : data.doshas.manglik.rawSeverity,
    },
    kalaSarpa: evaluateKalaSarpa({
      sun: longitude('sun'), moon: longitude('moon'), mars: longitude('mars'), mercury: longitude('mercury'),
      jupiter: longitude('jupiter'), venus: longitude('venus'), saturn: longitude('saturn'),
      rahu: longitude(data.basis.nodeModel === 'mean' ? 'mean_node' : 'true_node'),
    }, data.lagna.signIndex, 1, 0),
  };

  // 旧 gochara：active 为 null 时 dasha.lord 也必须为 null
  const { effectiveOutlook: _eo, ...jupiter } = data.gochara.jupiter;
  data.gochara = {
    ...data.gochara,
    jupiter,
    dasha: {
      lord: null,
      aspectFromJupiter: null,
      natalActivation: false,
      doubleTransit: false,
      dashaTransitSynergy: 'none',
    },
  };

  const followed = await reprompt({
    method: 'vedic',
    result: { ...current, data },
    question: '追问超界旧达莎',
  });
  assert.match(followed.prompt.text, /追问超界旧达莎/);

  const tampered = structuredClone(data);
  tampered.gochara.dasha.lord = 'jupiter';
  await assert.rejects(
    () => reprompt({ method: 'vedic', result: { ...current, data: tampered }, question: '篡改大运主星' }),
    /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
  );
});

test('R20-6: 设置中心皮肤缓存统计、单项清理与清空全部均覆盖按需图片桶 mingyu-remote-images-v1', async () => {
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
