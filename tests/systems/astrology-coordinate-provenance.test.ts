import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { calculate } from '../../src/core';

import { inputSchemas } from '../../src/schemas/index';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import {
  deleteDivinationRecord, loadDivinationRecords, saveDivinationRecord,
} from '../../src/web/workspace/cases-store';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/history-codec';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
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

test('无 IndexedDB 时同题重存不遗留阻塞删除的 replaces 标记，留存记录可正常删除', async (t) => {
  const storage = memoryStorage();
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'indexedDB', undefined);

  const first = await saveDivinationRecord({
    id: 'first-save',
    type: 'divination',
    method: 'tarot',
    question: '工作机会如何',
    inputJson: '{"spread":"three"}',
    result: { data: { cards: [1, 2, 3] } },
  });
  const second = await saveDivinationRecord({
    id: 'second-save',
    type: 'divination',
    method: 'tarot',
    question: '工作机会如何',
    inputJson: '{"spread":"three"}',
    result: { data: { cards: [1, 2, 3] } },
  });
  assert.equal(first?.id, 'first-save');
  assert.equal(second?.id, 'second-save');

  const rawRows = JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!) as Array<{ id: string; replaces?: string[] }>;
  assert.equal(rawRows.length, 1);
  assert.equal(rawRows[0]?.id, 'second-save');
  assert.equal(rawRows[0]?.replaces, undefined);

  const remaining = await deleteDivinationRecord('second-save');
  assert.deepEqual(remaining, []);
  assert.deepEqual(loadDivinationRecords(), []);
});

test('印占、人类图与西洋星盘补齐默认坐标时撤销 user-provided 标注并保留非精确提醒，七政不注入该字段', async () => {
  for (const method of ['vedic', 'human-design', 'astrolabe'] as const) {
    const normalized = normalizeAgentToolInput(method, {
      question: '事业走势',
      birth: {
        year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0,
        latitude: 40.7, timezone: -4, coordinateAccuracy: 'user-provided',
      },
    }) as { birth: Record<string, unknown> };
    assert.equal(normalized.birth.longitude, 116.4074);
    assert.equal(normalized.birth.coordinateAccuracy, 'unspecified');
    const parsed = inputSchemas[method].parse(normalized);
    assert.equal(parsed.birth.coordinateAccuracy, 'unspecified');
    const calculated = await calculate(method, parsed);
    const dataText = JSON.stringify(calculated.data);
    assert.match(dataText, /近似|未经确认|unspecified/);
  }

  const qizhengNormalized = normalizeAgentToolInput('qizheng', {
    question: '事业走势',
    birth: { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 40.7, timezone: -4 },
  }) as { birth: Record<string, unknown> };
  assert.equal('coordinateAccuracy' in qizhengNormalized.birth, false);
  assert.equal(inputSchemas.qizheng.safeParse(qizhengNormalized).success, true);
});
