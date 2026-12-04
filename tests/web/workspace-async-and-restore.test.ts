import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';

import { checkResultPageClosure, resolveDynamicManifestEntry } from '../../scripts/check-worker-profile.mjs';
import { restoreResultFromLocationAction } from '../../src/app/workspace-result-restore';

import { createAsyncGeneration } from '../../src/lib/async-generation';
import { fetchOfflineManifest } from '../../src/lib/pwa';
import { getSkinCardBackUrl, getSkinOracleCardUrl, loadAssetManifest, setCustomAssetOriginOverride } from '../../src/web/remote-assets';
import { normalizeCivilClock, normalizeCoordinate, normalizeTimeZone, normalizeYear } from '../../src/core/date-coord-normalize';
import { OFFLINE_CARD_BACKS, isOfflineShellAssetList } from '../../src/web/offline-manifest-rules';
import { createDefaultPersonalCase, importDivinationRecords, loadCompatibilityRecords, upsertCompatibilityRecord } from '../../src/web/workspace/cases-store';
import { hasReportContent, loadReportDigest } from '../../src/web/web-report';

function setGlobal(t: TestContext, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { value, configurable: true });
  t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : Reflect.deleteProperty(globalThis, key));
}

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
  };
}

function ignoreComponentCss(t: TestContext) {
  const hook = registerHooks({
    load(url, context, nextLoad) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
    },
  });
  t.after(() => hook.deregister());
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

test('异步代次遇到连续提交、旧清理和外部取消时只接纳当前结果', async () => {
  const generation = createAsyncGeneration();
  const slow = deferred();
  const controller = new AbortController();
  const a = generation.begin(controller);
  const commits: string[] = [];
  const stale = slow.promise.then(() => { if (generation.isCurrent(a)) commits.push('旧结果'); });
  const b = generation.begin();
  assert.equal(controller.signal.aborted, true);
  generation.invalidate(a);
  assert.equal(generation.isCurrent(b), true);
  commits.push('新结果');
  slow.resolve();
  await stale;
  assert.deepEqual(commits, ['新结果']);

  const external = new AbortController();
  const c = generation.begin(external);
  external.abort();
  assert.equal(generation.isCurrent(c), false);
  generation.invalidate();
  assert.equal(generation.isCurrent(b), false);
});

test('公历范围分域校验，零度坐标和 UTC 零偏移有效', () => {
  for (const [domain, min, max] of [['residential', 1864, 2100], ['birth', 1900, 2100], ['solar-term', 1900, 2199]] as const) {
    assert.equal(normalizeYear(String(min), domain), min);
    assert.equal(normalizeYear(max, domain), max);
    assert.equal(normalizeYear(min - 1, domain), undefined);
    assert.equal(normalizeYear(max + 1, domain), undefined);
    assert.equal(normalizeYear(`${min}年`, domain), undefined);
  }
  assert.equal(normalizeCoordinate('0', 'latitude'), 0);
  assert.equal(normalizeCoordinate(0, 'longitude'), 0);
  assert.equal(normalizeCoordinate(' ', 'latitude'), undefined);
  assert.equal(normalizeCoordinate(91, 'latitude'), undefined);
  assert.equal(normalizeCoordinate(Infinity, 'longitude'), undefined);
  assert.deepEqual(normalizeTimeZone({ timezone: 0 }), { timezone: 0 });
  assert.deepEqual(normalizeTimeZone({ timeZoneId: 'America/New_York', timezone: 8 }), { timeZoneId: 'America/New_York' });
  assert.equal(normalizeCivilClock('2023-02-29', '09:20'), undefined);
  assert.equal(normalizeCivilClock('2024-02-29', '24:00'), undefined);
  assert.deepEqual(normalizeCivilClock('2024-02-29', '09:20'), { year: 2024, month: 2, day: 29, hour: 9, minute: 20, second: 0 });
});

test('历法面板拒绝 1899，并将观测地的时间制交给实际历法引擎', async (t) => {
  ignoreComponentCss(t);
  const { buildAstroCalendarPayload } = await import('../../src/app/components/culture/AstroCalendarPanel');
  const { calendarTool } = await import('../../src/systems/calendar-tool');
  const ny = { displayName: '纽约', latitude: 40.71, longitude: -74.01, timeZoneId: 'America/New_York' };
  assert.equal(buildAstroCalendarPayload('solar-term', '2026-07-01', '1899', '12:00', ny), undefined);
  for (const kind of ['true-solar', 'solar-illumination'] as const) {
    for (const [date, offset] of [['2026-01-01', -5], ['2026-07-01', -4]] as const) {
      const payload = buildAstroCalendarPayload(kind, date, '', '12:00', ny);
      assert.ok(payload);
      const { data } = await calendarTool(payload as Parameters<typeof calendarTool>[0]);
      assert.ok('timezone' in data.result);
      assert.equal(data.result.timezone, offset);
    }
  }
  const zero = { displayName: '本初子午线', latitude: 0, longitude: 0, timezone: 0 };
  const payload = buildAstroCalendarPayload('solar-illumination', '2026-01-01', '', '12:00', zero);
  assert.deepEqual(payload?.calendar, {
    kind: 'solar-illumination', longitude: 0, latitude: 0,
    time: { year: 2026, month: 1, day: 1, hour: 12, minute: 0, second: 0, timezone: 0 },
  });
});

test('备份补盘比较结构化核心输入和身份字段，保留本地记录', async () => {
  const storage = memoryStorage();
  const key = 'mingyu.v2.history.records';
  const original = { data: { cards: [1, 2, 3] } };
  const row = { id: 'one', method: 'tarot', question: '问题', caseId: 'A', inputJson: '{"options":{"count":3,"cards":[1,2,3]},"spread":"three"}' };
  storage.setItem(key, JSON.stringify([row]));
  for (const different of [
    { question: '另一个问题' }, { method: 'liuyao' }, { caseId: 'B' },
    { inputJson: '{"options":{"count":3,"cards":[3,2,1]},"spread":"three"}' }, { inputJson: '{}' },
  ]) {
    assert.deepEqual(await importDivinationRecords([{ ...row, ...different, result: original }], storage), {
      added: 0, conflicts: 1, failed: false,
    });
    assert.deepEqual(JSON.parse(storage.getItem(key)!), [row]);
  }
  assert.deepEqual(await importDivinationRecords([{
    ...row, question: ' 问题 ', inputJson: '{"spread":"three","options":{"cards":[1,2,3],"count":3}}', result: original,
  }], storage), { added: 1, conflicts: 0, failed: false });
  assert.deepEqual(JSON.parse(storage.getItem(key)!)[0].result, original);
});

test('合盘按双方地点及时制查重，匹配旧记录时继续使用它的 ID', (t) => {
  const storage = memoryStorage();
  setGlobal(t, 'localStorage', storage);
  const first = createDefaultPersonalCase({ name: '甲', longitude: 0, latitude: 0, timezone: 0 });
  const second = createDefaultPersonalCase({ name: '乙', longitude: 116.4, latitude: 39.9, timezone: 8 });
  const baseline = upsertCompatibilityRecord(first, second);
  storage.setItem('mingyu.v2.compatibility.records', JSON.stringify([{ ...baseline, id: '旧合盘' }]));
  assert.equal(upsertCompatibilityRecord(first, second).id, '旧合盘');
  const variants = [
    upsertCompatibilityRecord({ ...first, longitude: 1 }, second),
    upsertCompatibilityRecord({ ...first, timezone: 1 }, second),
    upsertCompatibilityRecord(first, { ...second, latitude: 40 }),
    upsertCompatibilityRecord(first, { ...second, timeZoneId: 'Asia/Shanghai' }),
    upsertCompatibilityRecord(first, { ...second, useTrueSolarTime: true }),
  ];
  assert.equal(new Set(variants.map(({ id }) => id)).size, variants.length);
  assert.equal(loadCompatibilityRecords().length, variants.length + 1);
});

test('过期恢复任务与术式不一致的历史链接均不会打开原盘', async (t) => {
  const storage = memoryStorage();
  setGlobal(t, 'localStorage', storage);
  const result = { data: { cards: [1, 2, 3] } };
  storage.setItem('mingyu.v2.history.records', JSON.stringify([{
    id: 'record', method: 'tarot', question: '问题', inputJson: '{"spread":"three"}', result,
  }]));
  const visited: string[] = [];
  const generation = createAsyncGeneration();
  const makeDeps = (token: ReturnType<typeof generation.begin>) => ({
    activeResultMetaRef: { current: { mode: 'divination' as const, featureId: 'tarot', domainHint: 'divination' as const } },
    setCompatibilityMethod() {},
    setPreferredPersonalChartTab() {},
    isCurrent: () => generation.isCurrent(token),
    openResult: async (ctx: { activeMethod: string }, commit: () => void) => { commit(); visited.push(ctx.activeMethod); },
    navigateToRoute: () => { visited.push('fallback'); },
  });
  const parsed = {
    route: 'result', domainHint: 'divination', featureId: 'tarot', method: 'tarot',
    canonicalPath: '/result', resultRef: { mode: 'divination', recordId: 'record' },
  } as const;
  const stale = restoreResultFromLocationAction(makeDeps(generation.begin()), parsed);
  generation.invalidate();
  await stale;
  assert.deepEqual(visited, []);
  await restoreResultFromLocationAction(makeDeps(generation.begin()), { ...parsed, method: 'liuyao' });
  await restoreResultFromLocationAction(makeDeps(generation.begin()), parsed);
  assert.deepEqual(visited, ['fallback', 'tarot']);
});

test('结果页门禁定位匿名打包的动态入口，并拒绝缺失入口和传递重依赖', async () => {
  const root = '_ResultWorkbench-abc.js';
  const digest = '_situation-digest-xyz.js';
  const intermediate = '_web-report-abc.js';
  const manifest = {
    [root]: { isDynamicEntry: true, name: 'ResultWorkbench', file: 'assets/ResultWorkbench-abc.js', imports: [intermediate] },
    [intermediate]: { file: 'assets/web-report-abc.js', dynamicImports: [digest] },
    [digest]: { isDynamicEntry: true, name: 'situation-digest', file: 'assets/situation-digest-xyz.js' },
  };
  assert.equal(resolveDynamicManifestEntry(manifest, 'src/app/components/result/ResultWorkbench.tsx'), root);
  assert.doesNotThrow(() => checkResultPageClosure(manifest));
  assert.throws(() => checkResultPageClosure({ ...manifest, [intermediate]: { ...manifest[intermediate], imports: [digest] } }), /situation-digest/);
  assert.throws(() => checkResultPageClosure({ [root]: manifest[root] }), /缺少静态依赖/);
  assert.throws(() => checkResultPageClosure({ [digest]: manifest[digest] }), /唯一动态入口/);
  const report = { data: { chart: { strength: { status: '身旺' } } } };
  assert.equal(hasReportContent(report), false);
  const digestLines = await loadReportDigest(report, 'bazi', '');
  assert.ok(digestLines.some((line) => line.includes('身旺')));
  assert.equal(hasReportContent(report, { digestLines }), true);
});

const shellAssets = ['/assets/index-unit.js', '/assets/index-unit.css', '/assets/vendor-unit.js'];
const coreAssets = [...shellAssets, ...OFFLINE_CARD_BACKS].map((url) => ({ url, bytes: 1 }));

test('离线清单拒绝空核心、重复 URL、缺少入口样式或缺少任一核心资源', async () => {
  const manifest = { version: 'abcd1234', coreAssets, shellAssets, characterAssets: [] };
  const fetchManifest = (data: unknown) => fetchOfflineManifest(async () => Response.json(data));
  assert.ok(await fetchManifest(manifest));
  assert.equal(isOfflineShellAssetList([]), false);
  assert.equal(isOfflineShellAssetList(shellAssets.slice(1)), false);
  assert.equal(isOfflineShellAssetList(shellAssets.filter((url) => !url.endsWith('.css'))), false);
  for (const bad of [
    { coreAssets: [] }, { coreAssets: [...coreAssets, coreAssets[0]] },
    { shellAssets: [] }, { shellAssets: [...shellAssets, shellAssets[0]] },
    ...coreAssets.map(({ url }) => ({ coreAssets: coreAssets.filter((item) => item.url !== url) })),
  ]) {
    assert.equal(await fetchManifest({ ...manifest, ...bad }), null);
  }
});

test('同一神谕皮肤的远程清单刷新也会重新读取资源', async (t) => {
  ignoreComponentCss(t);
  const { subscribeOracleSkinAssets } = await import('../../src/app/components/divination/CustomOraclePanel');
  const worker = Object.assign(new EventTarget(), { controller: {} });
  const host = Object.assign(new EventTarget(), { navigator: { serviceWorker: worker } });
  setGlobal(t, 'navigator', host.navigator);
  setGlobal(t, 'window', host);
  setCustomAssetOriginOverride('https://assets.example.test');
  t.after(() => setCustomAssetOriginOverride(null));
  const ids = ['a'.repeat(20), 'b'.repeat(20)];
  const skinId = 'unit-skin';
  const paths = [
    `/divination-themes/${skinId}/cards/oracle/01.webp`,
    `/divination-themes/${skinId}/cards/tarot/back.webp`,
  ];
  const resolved: Array<Array<string | null>> = [];
  const unsubscribe = subscribeOracleSkinAssets(host as unknown as Window, () => {
    resolved.push([getSkinOracleCardUrl(skinId, 1), getSkinCardBackUrl(skinId)]);
  });
  for (const hash of ids) {
    await loadAssetManifest({
      forceRefresh: true,
      fetcher: async () => Response.json({
        version: 1,
        packages: { [`theme:${skinId}`]: { fingerprint: hash, files: paths.map((path) => ({ path, hash, bytes: 1 })) } },
      }),
    });
  }
  worker.dispatchEvent(new Event('controllerchange'));
  unsubscribe();
  host.dispatchEvent(new Event('mingyu:remote-skins-loaded'));
  assert.deepEqual(resolved.map((urls) => urls.map((url) => decodeURIComponent(url ?? '').split('asset=').at(-1))), [
    [ids[0], ids[0]], [ids[1], ids[1]], [ids[1], ids[1]],
  ]);
});
