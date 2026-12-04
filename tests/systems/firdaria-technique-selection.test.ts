import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { calculate } from '../../src/core';
import { calculateAstrolabeRangeData } from '../../src/systems/astrolabe-range';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/history-codec';
import { ensureDivinationHistoryReady } from '../../src/web/workspace/cases-store';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

test('IndexedDB 成功读取后不复活旧版仅元数据镜像的已删除占卜记录', async (t) => {
  const deletedLegacyMirror = {
    id: 'deleted-legacy-id',
    method: 'tarot',
    question: '已从 IndexedDB 删除的旧镜像',
    inputJson: '{}',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const fallbackWithFullResult = {
    id: 'local-full-id',
    method: 'tarot',
    question: '尚未落库 IndexedDB 的本地记录',
    inputJson: '{}',
    fullResult: { method: 'tarot', data: { cards: [] } },
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  };

  const db = {
    objectStoreNames: { contains: () => true },
    transaction() {
      const tx = {
        oncomplete() {},
        onerror() {},
        onabort() {},
        objectStore() {
          return {
            getAll() {
              const req = { result: [] as unknown[], onsuccess() {}, onerror() {} };
              queueMicrotask(() => req.onsuccess());
              return req;
            },
          };
        },
      };
      setImmediate(() => tx.oncomplete());
      return tx;
    },
  };
  setGlobal(t, 'indexedDB', {
    open() {
      const req = { result: db, onsuccess() {} };
      queueMicrotask(() => req.onsuccess());
      return req;
    },
  });
  setGlobal(t, 'localStorage', {
    getItem: (key: string) => key === DIVINATION_RECORDS_STORAGE_KEY
      ? JSON.stringify([deletedLegacyMirror, fallbackWithFullResult])
      : null,
    setItem() {},
  });

  const loaded = await ensureDivinationHistoryReady();
  assert.deepEqual(loaded.map((item) => item.id), ['local-full-id']);
});

test('显式指定 flow.techniques 不含 firdaria 时不计算法达星限也不参与范围切分', async () => {
  const birth = { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const reference = { kind: 'day' as const, year: 2026, month: 6, day: 15 };

  const transitOnly = await calculate('astrolabe', {
    question: '仅看行运',
    birth,
    flow: { reference, techniques: ['transit'] },
  });
  const flowOnly = transitOnly.data.flow as Record<string, unknown>;
  assert.equal(Object.hasOwn(flowOnly, 'firdaria'), false);
  assert.equal(transitOnly.prompt.text.includes('【古典法达星限】'), false);

  const defaultTechs = await calculate('astrolabe', {
    question: '默认推运',
    birth,
    flow: { reference },
  });
  assert.ok((defaultTechs.data.flow as Record<string, unknown>).firdaria);
  assert.ok(defaultTechs.prompt.text.includes('【古典法达星限】'));

  const TROPICAL_YEAR_MS = 365.24219 * 86_400_000;
  const refIso = new Date(Date.UTC(1995, 2, 15, 4, 0, 0) + 10 * TROPICAL_YEAR_MS).toISOString();
  const rangeTransitOnly = await calculateAstrolabeRangeData({
    question: '法达边界仅选行运',
    birth,
    range: { start: '1995-03-15T04:00:00Z', end: '1995-03-15T04:00:02Z', pageSize: 2 },
    flow: { reference: { kind: 'instant', at: refIso }, techniques: ['transit'] },
  });
  assert.equal(rangeTransitOnly.branches.length, 1);
  assert.equal(Object.hasOwn(rangeTransitOnly.branches[0]!.first.flow ?? {}, 'firdaria'), false);

  const rangeWithFirdaria = await calculateAstrolabeRangeData({
    question: '法达边界包含法达',
    birth,
    range: { start: '1995-03-15T04:00:00Z', end: '1995-03-15T04:00:02Z', pageSize: 2 },
    flow: { reference: { kind: 'instant', at: refIso }, techniques: ['transit', 'firdaria' as unknown as 'transit'] },
  });
  assert.equal(rangeWithFirdaria.branches.length, 2);
});
