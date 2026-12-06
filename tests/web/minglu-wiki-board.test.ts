import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';

import { calculate } from '../../src/core';
import { buildPersonalChartPayload } from '../../src/web/workspace/chart-payloads';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';
import { applyGlobalRulesToPayload, DEFAULT_GLOBAL_RULES, saveGlobalRules } from '../../src/web/web-settings';
import { calculateResult } from '../../src/app/components/result/calculate-result';
import { createResultState } from '../../src/app/components/result/result-state';
import { loadBrowserStyles, renderBoard } from './render-board';

const birth = { year: 1990, month: 5, day: 15, timezone: 8 };
const currentTime = '2026-06-15T04:00:00Z';

async function wiki(t: TestContext, input: Record<string, unknown>) {
  loadBrowserStyles(t);
  const { MingluWikiBoard } = await import('../../src/app/components/boards/natal-east/MingluWikiBoard');
  const { readMingluData, buildMingluChapters, buildMingluMarkdown } = await import('../../src/app/components/boards/natal-east/MingluChapters');
  const result = await calculate('minglu', { question: '命录', gender: 'male', currentTime, ...input });
  const data = readMingluData(result.data);
  assert.ok(data);
  return {
    result,
    html: await renderBoard(MingluWikiBoard, { data: result.data }),
    markdown: buildMingluMarkdown(buildMingluChapters(data)),
  };
}

function chapter(html: string, id: string) {
  return [...html.matchAll(/<section id="([^"]+)" data-chapter="([^"]+)"[^>]*>([\s\S]*?)<\/section>/g)]
    .find((entry) => entry[2] === id);
}

test('React 命录的十体系、目录和 Markdown 共享同一份档案', async (t) => {
  const { html, markdown, result } = await wiki(t, {
    birth: { ...birth, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } },
    referenceTime: currentTime, location: { latitude: 39.9, longitude: 116.4 },
    include: { all: true }, ziweiRules: { algorithm: 'zhongzhou' },
  });
  assert.equal(result.data.sections.length, 10);
  assert.match(html, /aria-label="命录目录"/);
  for (const [id, terms] of Object.entries({
    'minglu-sec-pillars': ['三垣与胎息', '胎元', '命宫', '身宫', '胎息'],
    'minglu-sec-wuxing': ['五行格局与大运', '特殊格局'],
    'minglu-sec-ziwei': ['紫微十二宫', '中州派', '来因宫'],
    'minglu-east-deep': ['东方深层体系', '七政四余', '奇门终身局', '洞微大限'],
    'minglu-astro-sidereal': ['星历与宿曜', '西洋星盘', '印度占星', '宿曜二十七宿'],
    'minglu-modern': ['现代能量体系', '人类图', '玛雅历', '卓尔金 Kin'],
    'minglu-corroboration': ['跨体系互证与方位', '八字×紫微互证', '回归太阳黄经同源核验', '四吉方', '生气', '天医', '延年', '伏位'],
  })) {
    const section = chapter(html, id);
    assert.ok(section, id);
    assert.ok(html.includes(`href="#${section[1]}"`), id);
    for (const term of terms) {
      assert.ok(section[3].includes(term), term);
      assert.ok(markdown.includes(term), term);
    }
  }
  assert.equal(chapter(html, 'minglu-sec-ziwei')?.[3].match(/<article[^>]+minglu-ziwei-card/g)?.length, 12);
  assert.equal(html.match(/class="minglu-wx-row(?: |")/g)?.length, 5);
  assert.equal(html.match(/class="minglu-dayun-chip is-current"/g)?.length, 1);
  assert.match(html, /minglu-shensha-pill/);
  assert.match(html, /<details[^>]+minglu-glossary-group/);
  assert.match(markdown, /^# 命录/);
});

test('React 命录未知时辰保留三柱、估算大运和紫微候选', async (t) => {
  const { html, markdown } = await wiki(t, { birth: { ...birth, clock: { kind: 'unknown' } }, include: { all: true } });
  assert.equal(chapter(html, 'minglu-sec-pillars')?.[3].match(/<article[^>]+minglu-pillar-card/g)?.length, 3);
  assert.doesNotMatch(markdown, /^### 时柱$/m);
  for (const term of ['时柱未知（已按三柱降级，不虚构时柱）', '区间估算大运', '起运范围', '候选盘', '命宫候选', '未计算项目与原因']) {
    assert.ok(html.includes(term), term);
    assert.ok(markdown.includes(term), term);
  }
  assert.equal(chapter(html, 'minglu-east-deep'), undefined);
  assert.doesNotMatch(html, /href="[^"]+minglu-east-deep"/);
  assert.match(chapter(html, 'minglu-astro-sidereal')?.[3] ?? '', /宿曜二十七宿/);
  assert.match(chapter(html, 'minglu-modern')?.[3] ?? '', /玛雅历/);
});

test('React 命录为单一紫微候选显示十二宫并标记候选', async (t) => {
  const { html } = await wiki(t, { birth: { ...birth, clock: { kind: 'shichen', index: 7 } } });
  const ziwei = chapter(html, 'minglu-sec-ziwei')?.[3] ?? '';
  assert.match(ziwei, /单一时段候选/);
  assert.equal(ziwei.match(/<article[^>]+minglu-ziwei-card/g)?.length, 12);
});

function useGlobal(t: TestContext, key: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { value, configurable: true });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, key, before);
    else Reflect.deleteProperty(globalThis, key);
  });
}

test('命录网页默认全算，按缺少地点策略构造载荷并合并全局规则', (t) => {
  const storage = new Map<string, string>();
  useGlobal(t, 'localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  const person = createDefaultPersonalCase({ birthHour: '14', birthMinute: '30', birthTimeKind: 'exact' });
  const base = buildPersonalChartPayload(person, 'minglu');
  assert.deepEqual(base.include, { all: true });
  assert.equal(Object.hasOwn(base, 'location'), false);
  assert.deepEqual(buildPersonalChartPayload({ ...person, latitude: 0, longitude: 0 }, 'minglu').location, { latitude: 0, longitude: 0 });
  assert.throws(() => buildPersonalChartPayload({ ...person, useTrueSolarTime: true }, 'minglu'), /真太阳时需要出生地经度/);

  const settings = structuredClone(DEFAULT_GLOBAL_RULES);
  settings.hecan.missingLocationPolicy = 'default-beijing';
  settings.bazi.includeExtraPalaces = false;
  settings.bazi.yearBoundary = 'lunar-new-year';
  settings.ziwei.algorithm = 'zhongzhou';
  settings.ziwei.includeTimeline = true;
  settings.astro.houseSystem = 'whole_sign';
  settings.qizheng.nodeModel = 'mean';
  settings.qimen.juMethod = 'zhirun';
  saveGlobalRules(settings);
  const payload = buildPersonalChartPayload(person, 'minglu');
  assert.deepEqual(payload.location, { latitude: 39.9042, longitude: 116.4074, locationName: '默认参考地（北京估算）' });

  assert.deepEqual(applyGlobalRulesToPayload('minglu', payload, false), {
    ...payload,
    baziRules: { includeExtraPalaces: false, yearBoundary: 'lunar-new-year' },
    ziweiRules: { algorithm: 'zhongzhou' },
    astroOptions: { houseSystem: 'whole_sign' },
    qizhengOptions: { nodeModel: 'mean' },
    qimenJuMethod: 'zhirun',
  });
  const overrides = { ...payload, baziRules: { yearBoundary: 'lichun' }, qimenJuMethod: 'chaibu' };
  assert.deepEqual(applyGlobalRulesToPayload('minglu', overrides, false), {
    ...overrides,
    baziRules: { includeExtraPalaces: false, yearBoundary: 'lichun' },
    ziweiRules: { algorithm: 'zhongzhou' },
    astroOptions: { houseSystem: 'whole_sign' },
    qizhengOptions: { nodeModel: 'mean' },
  });
});

test('applyGlobalRulesToPayload 与 calculateResult 对六壬日出日落及星盘/七政范围重算生效', async (t) => {
  const settings = structuredClone(DEFAULT_GLOBAL_RULES);
  const store = new Map<string, string>();
  const storage = {
    get length() { return store.size; },
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => [...store.keys()][i] ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  } as unknown as Storage;
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    if (prevStorage) Object.defineProperty(globalThis, 'localStorage', prevStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });

  // 默认全局规则下，表单直选 sunrise-sunset 也应补全默认经纬度
  saveGlobalRules(settings);
  const lrPayload = applyGlobalRulesToPayload('liuren', { liuren: { dayNightMode: 'sunrise-sunset' } }, false) as {
    liuren?: Record<string, unknown>;
  };
  assert.equal(lrPayload.liuren?.latitude, settings.time.defaultPlaceLatitude);
  assert.equal(lrPayload.liuren?.longitude, settings.time.defaultPlaceLongitude);

  // calculateResult 对 astrolabe-range / qizheng-range 重算时透传全局规则与 includeClassics
  settings.astro.houseSystem = 'whole_sign';
  settings.qizheng.nodeModel = 'mean';
  saveGlobalRules(settings);
  const state = createResultState();
  state.includeClassics = true;
  const controller = new AbortController();

  const astroInitial = {
    question: '比较范围盘',
    birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 30, second: 0, latitude: 39.928, longitude: 116.416, timezone: 8 },
    range: { start: '1990-05-15T02:30:00Z', end: '1990-05-15T02:30:01Z' },
  };
  const astroCalc = await calculateResult(state, {
    mode: 'divination', activeMethod: 'astrolabe-range', domainHint: 'personal-chart', featureId: 'range',
    entryId: 'r1', url: '/result/astrolabe-range', initialPayload: astroInitial,
  }, '比较范围盘', controller.signal);
  assert.deepEqual(astroCalc.payload.options, { houseSystem: 'whole_sign' });
  assert.deepEqual(astroCalc.payload.prompt, { includeClassics: true });
  const astroBranches = (astroCalc.result.data as { branches: Array<{ first: { basis: { houseSystem: string } } }> }).branches;
  assert.equal(astroBranches[0]?.first.basis.houseSystem, 'whole_sign');

  const qzCalc = await calculateResult(state, {
    mode: 'divination', activeMethod: 'qizheng-range', domainHint: 'personal-chart', featureId: 'range',
    entryId: 'r2', url: '/result/qizheng-range', initialPayload: astroInitial,
  }, '比较范围盘', controller.signal);
  assert.deepEqual(qzCalc.payload.options, { nodeModel: 'mean' });
  assert.deepEqual(qzCalc.payload.prompt, { includeClassics: true });
});
