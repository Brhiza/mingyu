import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';

import { calculate, reprompt } from '../../src/core';
import { computeWorkbenchSnapshot } from '../../src/app/components/fengshui/fengshui-engine';
import {
  commitHouseProfilesStore, createDefaultFloorPlan, createDefaultHouseProfile,
  loadHouseProfilesStore, saveHouseProfilesStore, updateHouseProfile, type HouseProfile,
} from '../../src/app/components/fengshui/fengshui-store';
import { persistCompatibilityPersons, type PersonFormCardHandle } from '../../src/app/components/person/person-form-helpers';
import { isQizhengPeriodShard } from '../../src/data/loaders/data-shard-validation';

import { browserQizhengPeriodDataset, parseQizhengPeriodShard, qizhengPeriodDataVersion } from '../../src/data/loaders/qizheng-period-data';
import { getSolarTermBoundary } from '../../src/systems/calendar';
import { validatePersonalCaseCivilClock } from '../../src/web/workspace/case-birth-validation';
import { deletePersonalCase, getPersonalCaseById, PersonalCaseConflictError, savePersonalCase, withCaseRecordsWriteLock, type PersonalCase } from '../../src/web/workspace/cases-store';

import { saveWebAiProfile, WEB_AI_STORAGE_KEYS } from '../../src/web/web-ai';
import worker from '../../src/worker';
import { setGlobal } from '../fixtures/board-dom';

function browser(t: TestContext) {
  const data = new Map<string, string>();
  const storage: Storage = {
    get length() { return data.size; },
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
    key: (index) => [...data.keys()][index] ?? null,
    clear: () => data.clear(),
  };
  const queues = new Map<string, Promise<unknown>>();
  const locks = {
    request<T>(key: string, work: (() => T) | object, callback?: () => T) {
      const next = (queues.get(key) ?? Promise.resolve()).then(callback ?? work as () => T);
      queues.set(key, next.catch(() => {}));
      return next;
    },
  };
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'sessionStorage', storage);
  setGlobal(t, 'navigator', { locks });
  setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage: storage, sessionStorage: storage, navigator: { locks } }));
  setGlobal(t, 'indexedDB', undefined);
  return { storage, locks };
}

function mockImport(t: TestContext, parent: string, specifier: string, exports: Record<string, unknown>) {
  const key = `batch9:${t.name}`;
  setGlobal(t, key, exports);
  const source = Object.keys(exports).map((name) => `export const ${name} = globalThis[${JSON.stringify(key)}].${name};`).join('\n');
  const hooks = registerHooks({
    resolve(value, context, next) {
      return value === specifier && context.parentURL?.endsWith(parent)
        ? { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true }
        : next(value, context);
    },
  });
  t.after(() => hooks.deregister());
}

function mockComponentHooks(t: TestContext, component: string, initial: unknown[] = []) {
  let cursor = 0;
  const slots = [...initial];
  function useState<T>(value: T | (() => T)) {
    const slot = cursor++;
    if (!(slot in slots)) slots[slot] = typeof value === 'function' ? (value as () => T)() : value;
    return [slots[slot], (next: T) => { slots[slot] = typeof next === 'function' ? next(slots[slot]) : next; }];
  }
  mockImport(t, component, 'react', {
    useState,
    useRef: <T>(current: T) => useState({ current })[0],
    useMemo: <T>(factory: () => T) => factory(),
    useCallback: <T>(fn: T) => fn,
    useEffect() {},
    useLayoutEffect() {},
    useId: () => 'batch9-component',
    useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
  });
  return <T>(render: () => T) => {
    cursor = 0;
    return render();
  };
}

interface ComponentNode { type: unknown; props: Record<string, any> }
function componentNodes(element: unknown): ComponentNode[] {
  if (Array.isArray(element)) return element.flatMap(componentNodes);
  if (!element || typeof element !== 'object' || !('props' in element)) return [];
  const node = element as ComponentNode;
  return [node, ...componentNodes(node.props.children)];
}

test('floor plan callbacks apply delete, rename, drag and add to the live marker list', async (t) => {
  const { locks } = browser(t);
  const renderHooks = mockComponentHooks(t, 'FloorPlanOverlayTab.tsx?batch9-markers', ['blob:test-floor']);
  const { FloorPlanOverlayTab } = await import('../../src/app/components/fengshui/FloorPlanOverlayTab.tsx?batch9-markers');
  const profile = createDefaultHouseProfile({
    id: 'house',
    floorPlan: {
      ...createDefaultFloorPlan(), imageWidth: 100, imageHeight: 100, showMarkers: true, topDirection: 'north',
      markers: [
        { id: 'door', kind: 'door', label: '大门', x: 10, y: 15 },
        { id: 'bedroom', kind: 'masterBed', label: '卧室', x: 60, y: 60 },
      ],
    },
  });
  assert.ok(saveHouseProfilesStore({ version: 1, activeId: profile.id, profiles: [profile] }));
  const writes: Promise<boolean>[] = [];
  const onUpdateProfile = (update: (live: HouseProfile) => HouseProfile) => {
    const pending = commitHouseProfilesStore((live) => updateHouseProfile(live, profile.id, update)).then(Boolean);
    writes.push(pending);
    return pending;
  };
  const render = () => componentNodes(renderHooks(() => FloorPlanOverlayTab({
    profile, snapshot: computeWorkbenchSnapshot(profile), isDefaultProfile: false, onUpdateProfile,
  })));
  const hold = Promise.withResolvers<void>();
  const lock = locks.request('mingyu_settings_write', () => hold.promise);
  t.after(() => hold.resolve());

  const nodes = render();
  nodes.find(({ props }) => props['aria-label'] === '删除标点 大门')!.props.onClick();
  const rename = { value: '主卧' };
  nodes.find(({ props }) => props.value === '卧室')!.props.onChange({ target: rename });
  rename.value = '输入框之后的值';
  nodes.find(({ props }) => componentNodes(props.children).some(({ props }) => props.children === '+ 厨房灶位') &&
    typeof props.className === 'string' && props.className.includes('fs-profile-chip'))!.props.onClick();

  const active = render();
  const stage = active.find(({ props }) => String(props.className).includes('fs-floor-stage'))!;
  stage.props.ref.current = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) };
  stage.props.onClick({ clientX: 30, clientY: 40 });
  const drag = (label: string, clientX: number, clientY: number) => {
    const pin = active.find(({ props }) => String(props.className).includes('fs-marker-pin') &&
      componentNodes(props.children).some(({ props }) => props.children === label))!;
    const pointer = { pointerId: 1, currentTarget: { setPointerCapture() {} }, preventDefault() {}, stopPropagation() {}, clientX, clientY };
    pin.props.onPointerDown(pointer);
    pin.props.onPointerUp(pointer);
  };
  drag('卧室', 77, 25);
  drag('大门', 55, 55);
  hold.resolve();
  await lock;
  assert.deepEqual(await Promise.all(writes), [true, true, true, true, true]);
  assert.deepEqual(loadHouseProfilesStore().profiles[0]!.floorPlan.markers.map(({ label, x, y }) => ({ label, x, y })), [
    { label: '主卧', x: 77, y: 25 }, { label: '厨房灶位', x: 30, y: 40 },
  ]);
});

test('case save validates a merged exact clock against the civil timezone', async (t) => {
  browser(t);
  const base = savePersonalCase({
    year: '2024', month: '3', day: '9', birthTimeKind: 'exact',
    birthHour: '03', birthMinute: '30', timeZoneId: 'America/New_York', timezone: -5,
  });
  assert.deepEqual(validatePersonalCaseCivilClock({ ...base, birthHour: '02' }), { ok: true });
  const dateEdit = await withCaseRecordsWriteLock(() => savePersonalCase({ day: '10' }, base.id, base));
  assert.equal(dateEdit.day, '10');
  assert.throws(() => savePersonalCase({ birthHour: '02' }, base.id, base), (error) =>
    error instanceof PersonalCaseConflictError && /当地钟表时间.*不存在.*夏令时/.test(error.message));
  assert.deepEqual(getPersonalCaseById(base.id), dateEdit);
  const lunar = { ...base, calendar: 'lunar', month: '2', day: '1', birthHour: '02' } as const;
  assert.match(JSON.stringify(validatePersonalCaseCivilClock(lunar)), /2024-03-10T02:30:00 不存在/);

  const fall = { ...base, month: '11', day: '3', birthHour: '01' };
  assert.deepEqual(validatePersonalCaseCivilClock({ ...fall, timezone: -4 }), { ok: true });
  assert.deepEqual(validatePersonalCaseCivilClock({ ...fall, timezone: -5 }), { ok: true });
  assert.match(JSON.stringify(validatePersonalCaseCivilClock({ ...fall, timezone: undefined })), /夏令时回拨歧义/);
});

test('compatibility leaves both drafts and the surviving record intact when either target is deleted', async (t) => {
  browser(t);
  for (const deletedFirst of [false, true]) {
    const self = savePersonalCase({ name: '命主一' });
    const partner = savePersonalCase({ name: '命主二' });
    const applied: PersonalCase[] = [];
    const card = (baseCase: PersonalCase, label: string) => {
      const input = { ...baseCase, name: label };
      return {
        getPerson: () => input, shouldSaveToCase: () => true,
        getSaveDraft: () => ({ input, baseCase, validation: { label } }),
        applySavedCase: (saved: PersonalCase) => { applied.push(saved); },
        saveToCasesStore: () => assert.fail('dual saves use one case-store commit'),
      } as PersonFormCardHandle;
    };
    const first = card(self, '甲方草稿'), second = card(partner, '乙方草稿');
    const [deleted, survivor] = deletedFirst ? [self, partner] : [partner, self];
    await withCaseRecordsWriteLock(() => deletePersonalCase(deleted.id));
    await assert.rejects(async () => withCaseRecordsWriteLock(() => persistCompatibilityPersons(first, second)), {
      name: 'Error', message: /档案已删除/,
    });
    assert.deepEqual(applied, []);
    assert.deepEqual(getPersonalCaseById(survivor.id), survivor);
    assert.equal(getPersonalCaseById(deleted.id), null);
    assert.deepEqual([first.getPerson().name, second.getPerson().name], ['甲方草稿', '乙方草稿']);

    const replacement = savePersonalCase({ name: '重选档案' });
    const saved = await withCaseRecordsWriteLock(() =>
      persistCompatibilityPersons(deletedFirst ? card(replacement, '甲方草稿') : first, deletedFirst ? second : card(replacement, '乙方草稿')));
    assert.deepEqual(applied, [saved.self, saved.partner]);
    assert.equal(getPersonalCaseById(saved.self.id)?.name, '甲方草稿');
    assert.equal(getPersonalCaseById(saved.partner.id)?.name, '乙方草稿');
  }
});

const filename = 'shard-2025-2049.json';
const shardName = filename.slice(0, -5);
const shardPath = `/qizheng-period-data/${qizhengPeriodDataVersion}/${filename}`;
const shardRaw = readFileSync(`src/systems/qizheng/period-data/${filename}`, 'utf8');
const officialShard = () => new Response(shardRaw, { headers: { 'content-type': 'application/json' } });

test("Qizheng validates coverage and shard bytes in the Worker and browser loaders", async (t) => {
  const parsed = JSON.parse(shardRaw);
  const missingYear = structuredClone(parsed);
  delete missingYear.years[2025];
  const truncated = structuredClone(parsed);
  const ingresses = Buffer.from(truncated.years[2025].true.ingresses, 'base64');
  assert.ok(ingresses.length > 10);
  truncated.years[2025].true.ingresses = ingresses.subarray(0, -10).toString('base64');

  assert.equal(isQizhengPeriodShard(missingYear), true);
  assert.equal(isQizhengPeriodShard(missingYear, filename), false);
  assert.equal(isQizhengPeriodShard(truncated, filename), true);
  assert.deepEqual(await parseQizhengPeriodShard(officialShard(), filename), parsed);
  for (const data of [missingYear, truncated]) {
    await assert.rejects(parseQizhengPeriodShard(Response.json(data), filename), /分片格式无效/);
  }
  assert.deepEqual(await parseQizhengPeriodShard(Response.json(missingYear)), missingYear);

  let attempts = 0;
  const input = {
    question: '查看 2025 年流曜',
    birth: { year: 1990, month: 6, day: 15, hour: 12, minute: 0, timezone: 8, longitude: 121.47, latitude: 31.23 },
    flow: { kind: 'year', year: 2025 }, periodEvents: true,
  };
  const calculateOnWorker = () => worker.fetch(new Request('https://batch9.test/api/calculate', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'qizheng', input }),
  }), {
    MINGYU_ASSET_CACHE_SCOPE: 'batch9-official-shard',
    ASSETS: { async fetch(request) {
      assert.equal(new URL(request.url).pathname, shardPath);
      attempts++;
      return attempts === 1 ? Response.json(missingYear) : attempts === 2 ? Response.json(truncated) : officialShard();
    } },
  });
  assert.equal((await calculateOnWorker()).status, 503);
  assert.equal((await calculateOnWorker()).status, 503);
  const restored = await calculateOnWorker();
  assert.equal(restored.status, 200);
  assert.ok((await restored.json()).data.flowing.period.events.length);
  assert.equal((await calculateOnWorker()).status, 200);
  assert.equal(attempts, 3);

  const browserRequests: Array<RequestCache | undefined> = [];
  setGlobal(t, 'fetch', async (url: string, init?: RequestInit) => {
    assert.equal(url, shardPath);
    browserRequests.push(init?.cache);
    return init?.cache === 'reload' ? officialShard() : Response.json(truncated);
  });
  assert.deepEqual(await browserQizhengPeriodDataset(shardName), parsed);
  assert.deepEqual(browserRequests, [undefined, 'reload']);
});

test('Qimen month windows show both sides of Lichun at the same instant used by an explicit range', async () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, timezone: 8 };
  const currentTime = '2025-05-01T04:00:00Z';
  const question = '2025年2月运势';
  const monthly = await calculate('qimen-lifetime', { birth, currentTime, question });
  const annual = (prompt: string) => prompt.split('\n').find((line) => line.startsWith('流年：'))!;
  const boundary = new Date(getSolarTermBoundary(2025, 3).utcTimestamp).toISOString();
  const [before, after] = annual(monthly.prompt.text).split('｜');
  assert.match(before!, /2025年立春前（甲辰）/);
  assert.ok(before!.includes(`至 ${boundary}，起点含、终点不含`));
  assert.match(after!, /2025年立春后（乙巳）/);
  assert.ok(after!.includes(`［${boundary} 至`));
  const explicit = await calculate('qimen-lifetime', { birth, currentTime, question, periodRange: { startDate: '2025-02-01', endDate: '2025-02-28' } });
  const [explicitBefore, explicitAfter] = annual(explicit.prompt.text).split('｜');
  assert.ok(explicitBefore!.includes(`至 ${boundary}，起点含、终点不含`));
  assert.ok(explicitAfter!.includes(`［${boundary} 至`));
  const replay = await reprompt({ method: 'qimen-lifetime', result: monthly, question });
  assert.equal(annual(replay.prompt.text), annual(monthly.prompt.text));
});

test('test-connection catches a cross-tab AI mode change and displays the warning', async (t) => {
  const { storage } = browser(t);
  saveWebAiProfile({ baseUrl: 'https://models.example/v1', apiKey: 'test-key', model: 'test-model' });
  const renderHooks = mockComponentHooks(t, 'WebAiConfigForm.tsx?batch9-connection');
  const { WebAiConfigForm } = await import('../../src/app/components/WebAiConfigForm.tsx?batch9-connection');
  const render = () => componentNodes(renderHooks(() => WebAiConfigForm({})));
  const connectionButton = (nodes: ComponentNode[]) => nodes.find(({ props }) => typeof props.onClick === 'function' &&
    componentNodes(props.children).some(({ props }) => props.children === '测试连通'))!;
  const button = connectionButton(render());
  assert.ok(button);
  let networkCalls = 0;
  setGlobal(t, 'fetch', async () => { networkCalls++; return Response.json({}); });
  storage.setItem(WEB_AI_STORAGE_KEYS.mode, 'builtin');
  button.props.onClick();
  await new Promise(setImmediate);
  const nodes = render();
  const status = nodes.find(({ props }) => props.role === 'status' && /模式.*切换/.test(props.children))!;
  assert.ok(status);
  assert.match(status.props.className, /danger-text/);
  assert.equal(connectionButton(nodes).props.disabled, false);
  assert.equal(networkCalls, 0);
});
