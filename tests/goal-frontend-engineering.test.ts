import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { registerHooks } from 'node:module';
import {
  createDefaultHouseProfile, loadHouseProfilesStore, parseHouseYear, saveHouseProfilesStore,
} from '../src/app/components/fengshui/fengshui-store';
import { canIdlePreloadCalculator } from '../src/app/preload-scheduler';
import { applyLocalAgentRecommendationAction, openVisualResultFromAgentAction } from '../src/app/workspace-agent-actions';
import { fetchOfflineManifest } from '../src/lib/pwa';
import { OFFLINE_CARD_BACKS, isOfflineManifestItem } from '../src/shared/offline-manifest-rules';
import { solarIllumination } from '../src/systems/astronomy/solar-illumination';
import { solarNoons } from '../src/systems/astronomy/solar-noon';
import {
  createDefaultPersonalCase, decodeHistoryInput, loadCompatibilityRecords,
  loadDivinationRecordResult, upsertCompatibilityRecord,
} from '../src/v2-ui/cases-store';
import { BACKUP_FORMAT_TAG, importLocalDataBackup, importLocalDataBackupAsync } from '../src/v2-ui/data-backup';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../src/v2-ui/history-db';
import { renderCompatOverviewBoard } from '../src/web-boards/compat-overview-board';
import type { MultiCompatData } from '../src/v2-ui/multi-compat';
import type { AgentToolTrace } from '../src/web-agent-storage';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function memoryStorage(): Storage {
  const entries = new Map<string, string>();
  return {
    get length() { return entries.size; },
    clear: () => entries.clear(),
    getItem: (key) => entries.get(key) ?? null,
    key: (index) => [...entries.keys()][index] ?? null,
    removeItem: (key) => { entries.delete(key); },
    setItem: (key, value) => { entries.set(key, value); },
  };
}

const historyKey = 'mingyu.v2.history.records';
const compatibilityKey = 'mingyu.v2.compatibility.records';
const backup = (items: Record<string, unknown[]>) => JSON.stringify({
  format: BACKUP_FORMAT_TAG,
  items: Object.fromEntries(Object.entries(items).map(([key, rows]) => [key, JSON.stringify(rows)])),
});

test('离线清单接受四张默认卡背及版本化分片，拒绝额外的卡面 URL', async () => {
  const backs = ['lenormand', 'runes', 'ziwei-cards', 'yapai'].map((deck) => `/cards/${deck}/back.webp`);
  assert.deepEqual(OFFLINE_CARD_BACKS, backs);
  const version = 'a'.repeat(64);
  const shellAssets = ['/assets/index-do7w.js', '/assets/index-do7w.css'];
  const coreAssets = [...backs, ...shellAssets, `/static-data/${version}/test.json`]
    .map((url) => ({ url, bytes: 10 }));
  const characterAssets = [{ url: `/character-data/${version}/index.json`, bytes: 20 }];
  assert.ok(coreAssets.every((item) => isOfflineManifestItem(item, 'core')));
  const manifest = { version: 'ab12cd34', coreAssets, characterAssets, shellAssets };
  assert.deepEqual(await fetchOfflineManifest(async () => Response.json(manifest)), {
    ...manifest, coreCount: 7, coreBytes: 70, characterCount: 1, characterBytes: 20,
  });
  const extra = { url: '/cards/tarot/back.webp', bytes: 10 };
  assert.equal(await fetchOfflineManifest(async () => Response.json({
    ...manifest, coreAssets: [...coreAssets, extra],
  })), null);
});

test('太阳光照使用真实夜间高度、交点和全部正午，并显示极昼极夜', async () => {
  const css = registerHooks({
    load(url, context, nextLoad) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
    },
  });
  const { solarIlluminationFacts } = await import('../src/app/components/culture/AstroCalendarPanel')
    .finally(() => css.deregister());
  const place = { latitude: 39.928, longitude: 116.416, timezone: 8 };
  const summer = { year: 2026, month: 6, day: 21, timestamp: Date.parse('2026-06-21T01:00:00+08:00') };
  const real = solarIllumination({ ...summer, ...place });
  const noons = solarNoons(real.window.startUtcMs, real.window.endUtcMs, place.latitude, place.longitude, place.timezone);
  const facts = new Map(solarIlluminationFacts({
    kind: 'solar-illumination', ...real, apparentSolarNoons: [...noons, { ...noons[0]!, timezone: 7 }],
  }).map(({ label, values }) => [label, values]));
  assert.deepEqual(facts.get('昼夜'), ['夜间']);
  assert.deepEqual(facts.get('太阳高度角 / 方位角'), [
    `${real.sun.geometricAltitudeDegrees.toFixed(2)}° / ${real.sun.azimuthDegrees.toFixed(2)}°`,
  ]);
  assert.match(facts.get('太阳高度角 / 方位角')![0], /^-/);
  assert.match(facts.get('日出日落')![0], /^日出 /);
  assert.match(facts.get('日出日落')![1], /^日落 /);
  for (const label of ['民用曙暮光', '航海曙暮光', '天文曙暮光']) assert.equal(facts.get(label)?.length, 2);
  assert.equal(facts.get('视太阳正午')?.length, 2);
  const polar = { latitude: 85, longitude: 18, timezone: 1 };
  const polarSummer = { ...summer, timestamp: Date.parse('2026-06-21T01:00:00+01:00') };
  const winter = { ...summer, month: 12, timestamp: Date.parse('2026-12-21T01:00:00+01:00') };
  for (const [day, phase, status] of [[polarSummer, '极昼', '全天高于阈值'], [winter, '极夜', '全天低于阈值']] as const) {
    const rows = solarIlluminationFacts({ kind: 'solar-illumination', ...solarIllumination({ ...day, ...polar }), apparentSolarNoons: [] });
    assert.deepEqual(rows.find(({ label }) => label === '昼夜')?.values, [phase]);
    assert.deepEqual(rows.find(({ label }) => label === '日出日落')?.values, [status]);
    assert.deepEqual(rows.find(({ label }) => label === '视太阳正午')?.values, ['无']);
  }
});

test('合盘历史逐条隔离，并按双方完整时间和场景去重', (t) => {
  const storage = memoryStorage();
  setGlobal(t, 'localStorage', storage);
  const first = createDefaultPersonalCase({ name: '甲', birthHour: '7', birthMinute: '15' });
  const second = createDefaultPersonalCase({ name: '乙', birthHour: '16', birthMinute: '23' });
  storage.setItem(compatibilityKey, JSON.stringify([null, { id: 'bad', person1: first }]));
  assert.deepEqual(loadCompatibilityRecords(), []);
  const firstChart = upsertCompatibilityRecord(first, second, { relationship: 'general' });
  const career = upsertCompatibilityRecord(first, second, { relationship: 'career' });
  const minute = upsertCompatibilityRecord(first, { ...second, birthMinute: '24' }, { relationship: 'career' });
  const hour = upsertCompatibilityRecord(first, { ...second, birthHour: '17' }, { relationship: 'career' });
  assert.equal(upsertCompatibilityRecord(first, second, { relationship: 'career' }).id, career.id);
  assert.equal(new Set([firstChart.id, career.id, minute.id, hour.id]).size, 4);
  const imported = importLocalDataBackup(backup({
    [compatibilityKey]: [{ id: 'no-partner', person1: first }, { ...career, id: 'saved', inputJson: null }],
  }), storage);
  assert.equal(imported.compatibilityAdded, 1);
  assert.deepEqual(imported.failedItems, [compatibilityKey]);
  assert.deepEqual(loadCompatibilityRecords().find(({ id }) => id === 'saved')?.person2.birthMinute, '23');
  for (const raw of [null, 'null', '[]', '12', 'bad json']) assert.deepEqual(decodeHistoryInput(raw), {});
  assert.deepEqual(decodeHistoryInput('{"cardIds":[1,2,3]}'), { cardIds: [1, 2, 3] });
});

test('IndexedDB 备份在同一事务补齐已存在的历史原盘，已有原盘继续保留', async (t) => {
  const storage = memoryStorage();
  setGlobal(t, 'localStorage', storage);
  const meta = new Map<string, { id: string; method: string; question: string; inputJson: string; updatedAt: string }>([['existing', {
    id: 'existing', method: 'tarot', question: '本地问题', inputJson: '{"spread":"three"}', updatedAt: '2025-06-01',
  }]]);
  const originals = new Map<string, { id: string; result: unknown }>();
  const writes: string[][] = [];
  const rows = (name: string) => name === HISTORY_META_STORE ? meta : originals;
  const database = {
    close() {},
    transaction(names: string | string[], mode: string) {
      const operations: string[] = [];
      if (mode === 'readwrite') {
        assert.deepEqual(names, [HISTORY_META_STORE, HISTORY_RESULT_STORE]);
        writes.push(operations);
      }
      const tx = {
        oncomplete() {},
        onabort() {},
        abort() { tx.onabort(); },
        objectStore(name: string) {
          const request = (result: unknown) => {
            const req = { result, onsuccess() {} };
            queueMicrotask(() => req.onsuccess());
            return req;
          };
          return {
            get(id: string) {
              operations.push(`read:${name}`);
              const req = request(rows(name).get(id));
              if (mode === 'readwrite') queueMicrotask(() => tx.oncomplete());
              return req;
            },
            getAll() {
              operations.push(`read:${name}`);
              return request([...rows(name).values()]);
            },
            put(value: { id: string }) {
              operations.push(`write:${name}`);
              (rows(name) as Map<string, unknown>).set(value.id, value);
            },
          };
        },
      };
      return tx;
    },
  };
  setGlobal(t, 'indexedDB', {
    open() {
      const request = { result: database, onsuccess() {} };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  });

  const original = { data: { cards: ['first'] } };
  const entry = { id: 'existing', method: 'tarot', question: '本地问题', inputJson: '{"spread":"three"}', result: original };
  const conflict = await importLocalDataBackupAsync(backup({ [historyKey]: [{ ...entry, inputJson: '{"spread":"one"}' }] }));
  assert.equal(conflict.historyConflicts, 1);
  assert.equal(conflict.historyAdded, 0);
  assert.deepEqual(conflict.failedItems, [historyKey]);
  assert.equal(originals.has('existing'), false);
  assert.deepEqual(writes.shift(), [`read:${HISTORY_META_STORE}`, `read:${HISTORY_RESULT_STORE}`]);
  const imported = await importLocalDataBackupAsync(backup({ [historyKey]: [entry] }));
  assert.equal(imported.historyAdded, 1);
  assert.equal(imported.historyConflicts, 0);
  assert.deepEqual(imported.failedItems, []);
  assert.equal(meta.get('existing')?.question, '本地问题');
  assert.equal(meta.get('existing')?.inputJson, entry.inputJson);
  assert.deepEqual(originals.get('existing')?.result, original);
  assert.deepEqual(await loadDivinationRecordResult('existing'), original);
  assert.deepEqual(writes[0], [
    `read:${HISTORY_META_STORE}`, `read:${HISTORY_RESULT_STORE}`,
    `write:${HISTORY_META_STORE}`, `write:${HISTORY_RESULT_STORE}`,
  ]);
  const duplicate = await importLocalDataBackupAsync(backup({ [historyKey]: [{
    ...entry, result: { data: { cards: ['second'] } },
  }] }));
  assert.equal(duplicate.historyAdded, 0);
  assert.deepEqual(originals.get('existing')?.result, original);
});

test('Agent 原盘被新导航取代后不跳转，当前请求仍能打开', async () => {
  let generation = 1;
  const trace: AgentToolTrace = {
    id: 'result', name: 'tarot', label: '塔罗', status: 'success', argsText: '{}',
    method: 'tarot', question: '抽牌', fullResult: { data: { cards: [] } },
  };
  const actions: string[] = [];
  const deps = {
    isCurrent: () => generation === 1,
    navigateToRoute: () => { actions.push('navigate'); },
    openResult: async () => { actions.push('open'); },
  };
  const stale = openVisualResultFromAgentAction(deps, trace);
  generation++;
  await stale;
  assert.deepEqual(actions, []);
  await openVisualResultFromAgentAction({ ...deps, isCurrent: () => true }, trace);
  assert.deepEqual(actions, ['navigate', 'open']);
});

test('Agent 合盘在动态加载后丢弃已过期的历史写入', async (t) => {
  const storage = memoryStorage();
  setGlobal(t, 'localStorage', storage);
  const profile = {
    year: 1995, month: 3, day: 15, gender: 'male', calendarType: 'solar',
    timeIndex: 4, timeKind: 'exact', hour: 7, minute: 26,
  } as const;
  let current = true;
  const submitted = applyLocalAgentRecommendationAction({
    isCurrent: () => current,
    seededPerson: createDefaultPersonalCase(),
    compatRelationship: 'general',
    pendingChartQuestionRef: { current: '' },
    setPartnerSeed() {},
    setCompatRelationship() {},
    setCompatibilityMethod() {},
    setPreferredPersonalChartTab() {},
    openHomeTileWorkbench() { assert.fail('过期请求打开了工作台'); },
    async executeDivination() { assert.fail('过期请求开始占卜'); },
    async quickExecuteHomeTile() { assert.fail('过期请求开始占卜'); },
    navigateToRoute() { assert.fail('过期请求修改了路由'); },
    async openResult() { assert.fail('过期请求打开了结果'); },
  }, {
    method: 'bazi-synastry', query: '双人合盘', isTwoPerson: true, structured: {},
    profiles: [{ ...profile, name: '甲' }, { ...profile, name: '乙' }],
  });
  current = false;
  await submitted;
  assert.equal(storage.getItem(compatibilityKey), null);
});

test('1864 年起的建成及入住年份可校验、保存和重新载入', (t) => {
  const localStorage = memoryStorage();
  setGlobal(t, 'window', { localStorage });
  for (const value of ['', '1', '188', '1863', '2101', 1884.5]) assert.equal(parseHouseYear(value), undefined);
  for (const value of ['1864', '1884', '2100']) assert.equal(parseHouseYear(value), Number(value));
  const house = createDefaultHouseProfile({ constructionYear: parseHouseYear('1884'), moveInYear: parseHouseYear('1886') });
  saveHouseProfilesStore({ version: 1, activeId: house.id, profiles: [house] });
  const restored = loadHouseProfilesStore().profiles[0]!;
  assert.equal(restored.constructionYear, 1884);
  assert.equal(restored.moveInYear, 1886);
  localStorage.clear();
  localStorage.setItem('shiyue-feng-shui-image-workspace-v1', '{"builtYear":"1884年"}');
  assert.equal(loadHouseProfilesStore().profiles[0]?.constructionYear, 1884);
});

test('空闲预热允许轻量默认项，避开需要天文星历的计算器', () => {
  for (const method of ['bazi', 'ziwei', 'liuyao', 'runes'] as const) assert.ok(canIdlePreloadCalculator(method));
  for (const method of ['calendar', 'horary', 'astrolabe', 'human-design', 'liuren', 'xiaoliuren'] as const) {
    assert.equal(canIdlePreloadCalculator(method), false);
  }
});

test('合盘体系连点即时更新 aria-pressed，且不会修改已提交的选择快照', (t) => {
  class ElementStub extends EventTarget {
    children: ElementStub[] = [];
    attrs = new Map<string, string>();
    className = '';
    scrollLeft = 0;
    get childElementCount() { return this.children.length; }
    append(...children: ElementStub[]) { this.children.push(...children); }
    replaceChildren(...children: ElementStub[]) { this.children = children; }
    setAttribute(key: string, value: string) { this.attrs.set(key, value); }
    click() { this.dispatchEvent(new Event('click')); }
  }
  setGlobal(t, 'document', { createElement: () => new ElementStub() });
  setGlobal(t, 'HTMLButtonElement', ElementStub);
  const root = new ElementStub();
  const initial: MultiCompatData = {
    kind: 'multi-compat', person1Name: '甲', person2Name: '乙', relationship: 'general', relationshipLabel: '综合',
    selectedSystems: ['bazi-synastry', 'ziwei-synastry'], cards: [], errors: [], computedResults: {},
  };
  const selections: MultiCompatData['selectedSystems'][] = [];
  renderCompatOverviewBoard(root as unknown as HTMLElement, initial, {
    onToggleSystems: (systems) => selections.push(systems),
    onOpenSystemTab() {},
    onRetrySystem() {},
  });
  const [bazi, ziwei] = root.children[0]!.children[1]!.children;
  bazi!.click();
  assert.equal(bazi!.attrs.get('aria-pressed'), 'false');
  assert.equal(ziwei!.attrs.get('aria-disabled'), 'true');
  ziwei!.click();
  assert.equal(selections.length, 1);
  bazi!.click();
  assert.equal(bazi!.attrs.get('aria-pressed'), 'true');
  assert.equal(ziwei!.attrs.get('aria-disabled'), 'false');
  assert.deepEqual(selections, [['ziwei-synastry'], ['ziwei-synastry', 'bazi-synastry']]);
  assert.deepEqual(initial.selectedSystems, ['bazi-synastry', 'ziwei-synastry']);
});
