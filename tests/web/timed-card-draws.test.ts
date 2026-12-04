import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  buildDivinationPayload, createZiweiCardsDraw, type DivinationFormStateSnapshot,
} from '../../src/app/components/divination/divination-form-helpers';
import { runesInput, ziweiCardsInput } from '../../src/schemas/divination';
import { runes } from '../../src/systems/runes';
import { ziweiCards } from '../../src/systems/ziwei-cards';
import {
  deleteDivinationRecord, ensureDivinationHistoryReady, loadDivinationRecordResult, loadDivinationRecords,
} from '../../src/web/workspace/cases-store';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/history-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';

const beforeMidnight = '2026-08-24T15:59:59.000Z';
const afterMidnight = '2026-08-24T16:00:01.000Z';

test('紫微牌在抽满时锁定北京时间对应的日干，修改问题保留占时，重抽更新占时', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(beforeMidnight) });
  const form = {
    method: 'ziwei-cards', question: '原问题', timeMode: 'current', liveNowDate: new Date(),
    ziweiCardsSpread: 'three', ziweiCardsThreeMode: 'time', ziweiCardsDeckScope: 'major',
    ziweiCardsEnableSihua: true, ziweiCardsDrawMode: 'interactive', ziweiCardsDrawnCards: [],
  } as DivinationFormStateSnapshot;
  const cards = [
    { id: 1, cardId: 'ziwei', name: '紫微', position: '起因' },
    { id: 2, cardId: 'tianji', name: '天机', position: '现状' },
    { id: 3, cardId: 'taiyang', name: '太阳', position: '趋势' },
  ];
  const partial = createZiweiCardsDraw('three', cards.slice(0, 2));
  assert.equal(partial.ziweiCardsDrawnAt, undefined);
  const payload = (state: DivinationFormStateSnapshot) => ziweiCardsInput.parse(buildDivinationPayload(state));
  const mounted = await ziweiCards(payload({ ...form, ...partial }));

  t.mock.timers.setTime(Date.parse(afterMidnight));
  const completed = { ...form, ...createZiweiCardsDraw('three', cards) };
  const locked = payload(completed);
  const result = await ziweiCards(locked);
  assert.equal(locked.divinationTime, afterMidnight);
  assert.equal(result.data.timestamp, Date.parse(afterMidnight));
  assert.notEqual(result.data.siHuaStem, mounted.data.siHuaStem);

  const nextDay = '2026-08-25T16:00:01.000Z';
  t.mock.timers.setTime(Date.parse(nextDay));
  const edited = payload({ ...completed, question: '新问题' });
  assert.deepEqual(edited, { ...locked, question: '新问题' });

  const reset = createZiweiCardsDraw('three', []);
  assert.equal(reset.ziweiCardsDrawnAt, undefined);
  assert.equal(payload({ ...completed, ...reset }).ziweiCards?.manualCardIds, undefined);
  for (const mode of ['random', 'manual'] as const) {
    const redrawn = payload({ ...completed, ...createZiweiCardsDraw('three', cards), ziweiCardsDrawMode: mode });
    assert.equal(redrawn.divinationTime, nextDay);
    assert.equal(redrawn.ziweiCards?.selectionMode, mode);
  }
});

test('卢恩按抽取模式序列化，计算沿用符文顺序与正逆位', async () => {
  const form = {
    method: 'runes', question: '后续如何？', timeMode: 'current', liveNowDate: new Date(),
    runesSpread: 'three', runesThreeMode: 'time', runesAllowReversed: true,
    runesDrawMode: 'random',
    runesDrawnCards: [
      { id: 1, runeId: 'fehu', name: 'Fehu', position: '过去', reversed: true },
      { id: 2, runeId: 'uruz', name: 'Uruz', position: '现在', reversed: false },
      { id: 3, runeId: 'thurisaz', name: 'Thurisaz', position: '未来', reversed: true },
    ],
  } as DivinationFormStateSnapshot;
  const manualRunes = [
    { id: 'fehu', reversed: true }, { id: 'uruz', reversed: false }, { id: 'thurisaz', reversed: true },
  ];
  const expectedMethods = {
    random: '随机抽取', interactive: '逐张亲手抽符', manual: '手工录入',
  } as const;
  for (const selectionMode of ['random', 'interactive', 'manual'] as const) {
    const payload = runesInput.parse(buildDivinationPayload({ ...form, runesDrawMode: selectionMode }));
    assert.deepEqual(payload.runes, {
      spread: 'three', threeMode: 'time', allowReversed: true, selectionMode,
      manualRunes,
    });
    const result = await runes(payload, afterMidnight, () => { throw new Error('已有符文不应重抽'); });
    assert.deepEqual(result.data.drawn.map(({ rune, reversed }) => ({ id: rune.id, reversed })), manualRunes);
    assert.ok(result.data.drawMethod.includes(expectedMethods[selectionMode]));
    assert.ok(result.prompt.text.includes(result.data.drawMethod));
  }
  assert.deepEqual(buildDivinationPayload({ ...form, runesDrawnCards: [] }).runes, {
    spread: 'three', threeMode: 'time', allowReversed: true,
  });
});

function setGlobal(t: TestContext, name: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  });
}

test('历史镜像写失败时已提交的删除标记仍隐藏原盘', async (t) => {
  const row = (id: string) => ({
    id, method: 'tarot', question: id, createdAt: beforeMidnight, updatedAt: beforeMidnight,
  });
  const dbRow = row('database');
  const localRow = row('local');
  const original = { data: { cards: [1] } };
  const metadata = new Map<string, { id: string; tombstoned?: true }>([[dbRow.id, dbRow]]);
  const originals = new Map([[dbRow.id, { id: dbRow.id, result: original }]]);
  const db = {
    transaction() {
      const tx = {
        oncomplete() {},
        objectStore(name: string) {
          assert.ok(name === HISTORY_META_STORE || name === HISTORY_RESULT_STORE);
          const store: Map<string, { id: string }> = name === HISTORY_META_STORE ? metadata : originals;
          const request = (result: unknown) => {
            const req = { result, onsuccess() {} };
            queueMicrotask(() => req.onsuccess());
            return req;
          };
          return {
            getAll: () => request([...store.values()]),
            get: (id: string) => request(store.get(id)),
            put: (value: { id: string }) => store.set(value.id, value),
            delete: (id: string) => store.delete(id),
          };
        },
      };
      setImmediate(() => tx.oncomplete());
      return tx;
    },
  };
  setGlobal(t, 'indexedDB', {
    open() {
      const request = { result: db, onsuccess() {} };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  });
  const mirror = JSON.stringify([{ ...dbRow, mirrored: true }, { ...localRow, fullResult: original }]);
  const storage = {
    getItem: (key: string) => key === DIVINATION_RECORDS_STORAGE_KEY ? mirror : null,
    setItem: () => { throw new DOMException('quota', 'QuotaExceededError'); },
  };
  setGlobal(t, 'localStorage', storage);
  const window = new EventTarget();
  const toasts: Array<{ tone: string; message: string }> = [];
  window.addEventListener('mingyu:toast', (event) => toasts.push((event as CustomEvent).detail));
  setGlobal(t, 'window', window);

  const ids = (rows: Array<{ id: string }>) => rows.map(({ id }) => id).sort();
  assert.deepEqual(ids(await ensureDivinationHistoryReady()), [dbRow.id, localRow.id]);
  assert.deepEqual(await loadDivinationRecordResult(dbRow.id), original);
  const published: string[][] = [];
  window.addEventListener('mingyu:history-records', () => published.push(ids(loadDivinationRecords())));
  assert.deepEqual(ids(await deleteDivinationRecord(dbRow.id)), [localRow.id]);
  assert.deepEqual(ids(loadDivinationRecords()), [localRow.id]);
  assert.deepEqual(published, [[localRow.id]]);
  assert.equal(Object.hasOwn(metadata.get(dbRow.id)!, 'tombstoned'), true);
  assert.equal(originals.has(dbRow.id), false);
  assert.equal(await loadDivinationRecordResult(dbRow.id), undefined);
  assert.equal(toasts.at(-1)?.tone, 'info');
  assert.match(toasts.at(-1)?.message ?? '', /镜像未能更新/);

  assert.deepEqual(ids(await deleteDivinationRecord(localRow.id)), []);
  assert.equal(await loadDivinationRecordResult(localRow.id), undefined);
  assert.equal(toasts.at(-1)?.tone, 'info');
  assert.equal(JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!).some(({ id }: { id: string }) => id === localRow.id), true);

  Object.defineProperty(globalThis, 'indexedDB', { value: undefined });
  assert.deepEqual(loadDivinationRecords(), []);
  assert.equal(await loadDivinationRecordResult(localRow.id), undefined);
  assert.deepEqual(published, [[localRow.id], []]);
});
