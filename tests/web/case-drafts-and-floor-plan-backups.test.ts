import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';

import type { PersonFormCardProps } from '../../src/app/components/person/PersonFormCard';
import type { PersonFormCardHandle, PersonFormWorkspaceHandle } from '../../src/app/components/person/person-form-helpers';
import {
  createDefaultFloorPlan, createDefaultHouseProfile, loadFloorPlanImageBlob, PROFILES_STORAGE_KEY, saveFloorPlanImageBlob,
} from '../../src/app/components/fengshui/fengshui-store';
import { loadStoredSingleReadings, MAX_STORED_SINGLE_READINGS, saveStoredSingleReading, SINGLE_READINGS_STORAGE_KEY } from '../../src/web/workspace/single-reading-storage';
import { calculate } from '../../src/calculate';

import { isQizhengPeriodShard } from '../../src/data/loaders/data-shard-validation';

import { deleteDivinationRecord, getPersonalCaseById, saveDivinationRecord, savePersonalCase, togglePersonalCasePin } from '../../src/web/workspace/cases-store';
import { buildLocalDataBackupAsync, importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { encodeBackupPayload } from '../../src/web/workspace/workspace-migrations';
import { fetchBuiltinAiStatus, setBuiltinAiToken, setWebAiMode } from '../../src/web/web-ai';

import worker from '../../src/worker';

function setGlobal(t: TestContext, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else Reflect.deleteProperty(globalThis, key);
  });
}

function browserStorage(t: TestContext, beforeWrite?: (key: string, value: string) => void) {
  const rows = new Map<string, string>();
  const storage: Storage = {
    get length() { return rows.size; },
    key: (index) => [...rows.keys()][index] ?? null,
    getItem: (key) => rows.get(key) ?? null,
    setItem(key, value) { beforeWrite?.(key, value); rows.set(key, value); },
    removeItem: (key) => { rows.delete(key); },
    clear: () => rows.clear(),
  };
  setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage: storage }));
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'indexedDB', undefined);
  return storage;
}

// Render the actual components and drive their handlers without adding a DOM renderer.
function componentHarness(t: TestContext, parent: string) {
  let cursor = 0;
  const slots: unknown[] = [];
  const remember = <T>(slot: number, make: () => T): T => {
    if (!(slot in slots)) slots[slot] = make();
    return slots[slot] as T;
  };
  const hooks = {
    forwardRef: (render: unknown) => ({ render }),
    useState<T>(initial: T | (() => T)) {
      const slot = cursor++;
      return [remember(slot, () => typeof initial === 'function' ? (initial as () => T)() : initial),
        (next: T | ((previous: T) => T)) => {
          slots[slot] = typeof next === 'function' ? (next as (previous: T) => T)(slots[slot] as T) : next;
        }];
    },
    useRef: <T>(current: T) => remember(cursor++, () => ({ current })),
    useMemo: <T>(make: () => T) => make(),
    useCallback: <T>(callback: T) => callback,
    useEffect() {},
    useLayoutEffect() {},
    useImperativeHandle<T>(ref: { current: T }, make: () => T) { ref.current = make(); },
  };
  const key = `batch6:${parent}`;
  setGlobal(t, key, hooks);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier !== 'react' || !context.parentURL || !(context.parentURL.endsWith(parent) || (parent.endsWith('PersonFormCard.tsx') && context.parentURL.endsWith('/usePersonFormCard.ts')))) return next(specifier, context);
      const source = Object.keys(hooks).map((name) => `export const ${name} = globalThis[${JSON.stringify(key)}].${name};`).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
    load(url, context, next) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context);
    },
  });
  t.after(() => hook.deregister());
  return {
    reset: () => { slots.length = 0; },
    render<T>(render: () => T): T { cursor = 0; return render(); },
  };
}

function findProps(tree: unknown, matches: (props: Record<string, any>) => boolean): Record<string, any> | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findProps(child, matches);
      if (found) return found;
    }
  }
  if (tree && typeof tree === 'object' && 'props' in tree && tree.props) {
    const props = tree.props as Record<string, any>;
    return matches(props) ? props : findProps(props.children, matches);
  }
}

test('single and compatibility chart forms save only draft edits and reject conflicting partner changes before saving either case', async (t) => {
  browserStorage(t);
  const cards = componentHarness(t, '/PersonFormCard.tsx');
  const workspace = componentHarness(t, '/PersonFormWorkspace.tsx');
  const { PersonFormCard } = await import('../../src/app/components/person/PersonFormCard');
  const { default: PersonFormWorkspace } = await import('../../src/app/components/person/PersonFormWorkspace');
  const card = PersonFormCard as unknown as { render: (props: PersonFormCardProps, ref: object) => unknown };
  const form = PersonFormWorkspace as unknown as { render: (props: object, ref: object) => unknown };
  const mounted = { current: null as PersonFormWorkspaceHandle | null };
  const first = savePersonalCase({ name: '甲方' });
  const second = savePersonalCase({ name: '乙方' });
  const mount = (mode: 'single' | 'compatibility') => {
    workspace.reset();
    const tree = workspace.render(() => form.render({
      mode, initialSelf: first, defaultSaveToCase: true,
      initialSaveChoices: { self: true, partner: true },
    }, mounted));
    for (const role of mode === 'single' ? ['self'] : ['self', 'partner']) {
      const props = findProps(tree, (props) => props.role === role && typeof props.onChange === 'function')!;
      cards.reset();
      cards.render(() => card.render(props, props.ref));
    }
    return mounted.current!;
  };
  const single = mount('single');
  togglePersonalCasePin(first.id);
  savePersonalCase({ month: '7' }, first.id);
  single.selfCard!.updatePerson({ name: '甲方更新' });
  assert.equal(single.persistIfRequested().self.pinned, true);
  assert.equal(getPersonalCaseById(first.id)?.month, '7');
  assert.equal(getPersonalCaseById(first.id)?.name, '甲方更新');

  const pair = mount('compatibility');
  const partner: PersonFormCardHandle = pair.partnerCard!;
  partner.setPerson(second);
  togglePersonalCasePin(second.id);
  savePersonalCase({ year: '1995' }, second.id);
  partner.updatePerson({ year: '1996' });
  pair.selfCard!.setPerson(getPersonalCaseById(first.id)!);
  pair.selfCard!.updatePerson({ day: '18' });
  assert.throws(() => pair.persistIfRequested(), /其他标签页修改.*重新打开档案/);
  assert.notEqual(getPersonalCaseById(first.id)?.day, '18');
  assert.equal(getPersonalCaseById(second.id)?.year, '1995');
  partner.setPerson(getPersonalCaseById(second.id)!);
  partner.updatePerson({ day: '12' });
  const saved = pair.persistIfRequested();
  assert.equal(saved.partner?.pinned, true);
  assert.equal(saved.partner?.day, '12');
  assert.equal(saved.self.day, '18');

  const shared = mount('compatibility');
  const sameCase = getPersonalCaseById(first.id)!;
  shared.selfCard!.setPerson(sameCase);
  shared.partnerCard!.setPerson(sameCase);
  shared.selfCard!.updatePerson({ month: '2' });
  shared.partnerCard!.updatePerson({ day: '15' });
  assert.throws(() => shared.persistIfRequested(), /出生日期.*冲突/);
  assert.deepEqual(getPersonalCaseById(first.id), sameCase);
  shared.partnerCard!.setPerson(sameCase);
  shared.partnerCard!.updatePerson({ name: '合并命例' });
  const combined = shared.persistIfRequested();
  assert.equal(combined.self.month, '2');
  assert.equal(combined.self.name, '合并命例');
  assert.deepEqual(combined.self, combined.partner);
});

function floorPlanDatabase(t: TestContext, initial: Map<string, unknown>) {
  const request = (result: unknown) => {
    const value = { result, onsuccess: () => {} };
    queueMicrotask(() => value.onsuccess());
    return value;
  };
  let rows = initial;
  let rejectWrites = false;
  setGlobal(t, 'indexedDB', { open(name: string) {
    if (name !== 'mingyu-fengshui-assets') {
      // A fresh history database has two empty stores.
      return request({
        close() {},
        transaction() {
          const tx = { oncomplete() {}, objectStore: () => ({ getAll: () => request([]) }) };
          setImmediate(() => tx.oncomplete());
          return tx;
        },
      });
    }
    return request({
      close() {},
      transaction(_name: string, mode: string) {
        if (rejectWrites && mode === 'readwrite') throw new DOMException('Quota', 'QuotaExceededError');
        const staged = new Map(rows);
        const tx = {
          oncomplete() {},
          objectStore: () => ({
            get: (key: string) => request(staged.get(key)),
            put: (value: unknown, key: string) => { staged.set(key, value); return request(key); },
            delete: (key: string) => { staged.delete(key); return request(undefined); },
          }),
        };
        setImmediate(() => {
          if (mode === 'readwrite') {
            rows.clear();
            for (const [key, value] of staged) rows.set(key, value);
          }
          tx.oncomplete();
        });
        return tx;
      },
    });
  } });
  return {
    useDatabase: (next: Map<string, unknown>) => { rows = next; },
    rejectWrites: (reject: boolean) => { rejectWrites = reject; },
  };
}

test('floor-plan backups round-trip original blobs before publishing references and report invalid, missing and legacy images', async (t) => {
  const target = new Map<string, unknown>();
  let restoring = false;
  const storage = browserStorage(t, (key, raw) => {
    if (!restoring || key !== PROFILES_STORAGE_KEY) return;
    for (const { floorPlan } of JSON.parse(raw).profiles) {
      if (floorPlan.imageId) assert.ok(target.get('profile:' + floorPlan.imageId) instanceof Blob);
    }
  });
  const db = floorPlanDatabase(t, new Map());
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWfoAAAAASUVORK5CYII=', 'base64');
  setGlobal(t, 'createImageBitmap', async (blob: Blob) => {
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()), png);
    return { width: 1, height: 1, close() {} };
  });
  const profiles = ['original', 'missing', 'unsafe', 'too-large'].map((id) => createDefaultHouseProfile({
    id, floorPlan: { ...createDefaultFloorPlan(), imageId: id + '-img', imageName: id + '.png' },
  }));
  storage.setItem(PROFILES_STORAGE_KEY, JSON.stringify({ version: 1, activeId: 'original', profiles }));
  await saveFloorPlanImageBlob('original-img', new Blob([png], { type: 'image/png' }));
  await saveFloorPlanImageBlob('unsafe-img', new Blob(['<svg/>'], { type: 'image/svg+xml' }));
  await saveFloorPlanImageBlob('too-large-img', new Blob([new Uint8Array(50 * 1024 * 1024 + 1)], { type: 'image/png' }));
  const backup = await buildLocalDataBackupAsync();
  assert.equal(backup.floorPlanImagesMissing, 3);
  assert.deepEqual(backup.floorPlanImages?.map(({ imageId, mime }) => [imageId, mime]), [['original-img', 'image/png']]);
  storage.clear();
  db.useDatabase(target);
  restoring = true;
  const restored = await importLocalDataBackupAsync(JSON.stringify(backup));
  assert.equal(restored.floorPlanImagesMissing, 3);
  const imported = JSON.parse(storage.getItem(PROFILES_STORAGE_KEY)!);
  const importedId = imported.profiles[0].floorPlan.imageId;
  assert.deepEqual(Buffer.from(await (await loadFloorPlanImageBlob(importedId))!.arrayBuffer()), png);
  assert.ok(imported.profiles.slice(1).every(({ floorPlan }: any) => floorPlan.imageId === ''));

  storage.clear();
  const legacy = encodeBackupPayload(backup.items);
  assert.equal((await importLocalDataBackupAsync(JSON.stringify(legacy))).floorPlanImagesMissing, 4);
  storage.clear();
  db.rejectWrites(true);
  const unavailable = await importLocalDataBackupAsync(JSON.stringify(backup));
  assert.equal(unavailable.floorPlanImagesMissing, 4);
  db.rejectWrites(false);
  assert.equal((await importLocalDataBackupAsync(JSON.stringify(backup))).floorPlanImagesMissing, 3);
  assert.ok(JSON.parse(storage.getItem(PROFILES_STORAGE_KEY)!).profiles[0].floorPlan.imageId);
  storage.clear();
  const tampered = { ...backup, floorPlanImages: [{ ...backup.floorPlanImages![0], mime: 'image/webp' }] };
  assert.equal((await importLocalDataBackupAsync(JSON.stringify(tampered))).floorPlanImagesMissing, 4);
});

async function waitUntil(predicate: () => boolean, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test('the real single-chart start and follow-up use the current site token through the Worker gate', async (t) => {
  browserStorage(t);
  const env = {
    AI_REQUIRE_TOKEN: 'true', AI_ACCESS_TOKEN: 'site-token', AI_BUILTIN_ENABLED: 'true',
    AI_API_KEY: 'provider-key', AI_BASE_URL: 'https://model.example/v1', AI_MODEL: 'mock-model',
    ASSETS: { async fetch() { return new Response(null, { status: 404 }); } },
  };
  const statuses: number[] = [];
  const messages: string[][] = [];
  setGlobal(t, 'fetch', async (input: string | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.url, 'https://site.example');
    if (url.origin === 'https://model.example') {
      const request = typeof input === 'string' ? new Request(input, init) : input;
      assert.equal(request.headers.get('authorization'), 'Bearer provider-key');
      messages.push((await request.json()).messages.map(({ content }: { content: string }) => content));
      const frame = { choices: [{ delta: { content: `第 ${messages.length} 次回复` }, finish_reason: 'stop' }] };
      return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
    }
    const request = new Request(url, init);
    const response = await worker.fetch(request, env);
    if (url.pathname === '/api/ai/chat') statuses.push(response.status);
    return response;
  });
  assert.equal(setWebAiMode('builtin', true), true);
  assert.equal(setBuiltinAiToken('site-token'), true);
  assert.equal((await fetchBuiltinAiStatus()).builtinEnabled, true);
  const { mountSingleReading } = await import('./reading-panel-harness');
  const reading = mountSingleReading(t, '本命盘原文');
  reading.start();
  await waitUntil(() => loadStoredSingleReadings().length > 0);
  assert.deepEqual(statuses, [200]);
  assert.equal(loadStoredSingleReadings()[0]?.messages[0]?.content, '第 1 次回复');

  env.AI_ACCESS_TOKEN = 'rotated-site-token';
  assert.equal(setBuiltinAiToken(env.AI_ACCESS_TOKEN), true);
  reading.ask('再看事业');
  await waitUntil(() => loadStoredSingleReadings()[0]?.messages.length === 3);
  assert.deepEqual(statuses, [200, 200]);
  assert.ok(messages[1].includes('第 1 次回复'));
  assert.match(messages[1].at(-1)!, /再看事业/);
  assert.equal(loadStoredSingleReadings()[0]?.messages.at(-1)?.content, '第 2 次回复');
});

test('IndexedDB 不可用环境下的占卜保存与删除直接写入单源 localStorage，IDB 故障时不降级脏写', async (t) => {
  const storage = browserStorage(t);
  setGlobal(t, 'indexedDB', undefined);
  const saved = await saveDivinationRecord({ method: 'tarot', question: '新问', inputJson: '{}', result: { prompt: { text: '原盘' } } });
  assert.ok(saved);
  assert.equal(JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!).length, 1);
  assert.deepEqual(await deleteDivinationRecord(saved.id), []);
  assert.deepEqual(JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!), []);

  setGlobal(t, 'indexedDB', { open() { throw new DOMException('unavailable', 'UnknownError'); } });
  assert.equal(await saveDivinationRecord({ method: 'tarot', question: '故障写', inputJson: '{}', result: { prompt: { text: '原盘' } } }), null);
  assert.deepEqual(JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!), []);
});

test('backup import accepts only remaining single-reading slots and existing conversations stay writable over the limit', async (t) => {
  const storage = browserStorage(t);
  const entry = (key: string, value = '原回复', updatedAt = '2026-12-01T00:00:00Z') =>
    ({ key, model: 'builtin', updatedAt, messages: [{ role: 'assistant' as const, content: value }] });
  const existing = Array.from({ length: MAX_STORED_SINGLE_READINGS - 1 }, (_, index) =>
    entry(`old-${index}`, '原回复', `2026-11-${String(index + 1).padStart(2, '0')}T00:00:00Z`));
  storage.setItem(SINGLE_READINGS_STORAGE_KEY, JSON.stringify(existing));
  const summary = await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({
    [SINGLE_READINGS_STORAGE_KEY]: JSON.stringify([entry('added'), entry('skip'), entry('skip'), entry('skip-2'),
      entry('old-0', '备份中的新回复', '2026-12-02T00:00:00Z')]),
  })));
  assert.equal(summary.singleReadingsSkippedCapacity, 2);
  assert.equal(loadStoredSingleReadings().length, MAX_STORED_SINGLE_READINGS);
  assert.equal(loadStoredSingleReadings().find(({ key }) => key === 'old-0')?.messages[0].content, '备份中的新回复');
  assert.ok(saveStoredSingleReading(entry('old-0', '满额仍可更新', '2026-12-02T12:00:00Z')));
  assert.equal(saveStoredSingleReading(entry('new-over-limit', '新解读触发淘汰', '2026-12-03T00:00:00Z')), true);
  const afterEvict = loadStoredSingleReadings();
  assert.equal(afterEvict.length, MAX_STORED_SINGLE_READINGS);
  assert.equal(afterEvict[0]?.key, 'new-over-limit');
  assert.equal(afterEvict[0]?.messages[0].content, '新解读触发淘汰');
  assert.equal(afterEvict.some(({ key }) => key === 'old-1'), false);
});

test('an undecodable annual shard reloads once and is evicted if the retry fails', async (t) => {
  const shard = JSON.parse(readFileSync('src/systems/qizheng/period-data/shard-2025-2049.json', 'utf8'));
  const bad = { years: { ...shard.years, 2026: { ...shard.years[2026], planets: 'AA==' } } };
  const missing = { years: { 2026: { ...shard.years[2026], mean: undefined } } };
  assert.equal(isQizhengPeriodShard(missing), false);
  assert.equal(isQizhengPeriodShard(bad), false);
  const requests: Array<RequestCache | undefined> = [];
  let fixed = false;
  setGlobal(t, '__MINGYU_BROWSER_ASSETS__', true);
  setGlobal(t, 'fetch', async (url: string, init?: RequestInit) => {
    assert.match(url, /shard-2025-2049\.json$/);
    requests.push(init?.cache);
    return Response.json(fixed && init?.cache === 'reload' ? shard : bad);
  });
  const input = {
    question: '年度流曜', birth: { year: 1990, month: 6, day: 15, hour: 12, minute: 0, timezone: 8, longitude: 121.47, latitude: 31.23 },
    flow: { kind: 'year' as const, year: 2026 }, periodEvents: true,
  };
  await assert.rejects(calculate('qizheng', input), /七政/);
  assert.deepEqual(requests, [undefined, 'reload']);
  fixed = true;
  assert.ok((await calculate('qizheng', input)).data.flowing?.period?.events.length);
  assert.deepEqual(requests, [undefined, 'reload', undefined, 'reload']);
  await calculate('qizheng', input);
  assert.equal(requests.length, 4);
});
