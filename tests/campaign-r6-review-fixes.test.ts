import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { calculate, reprompt } from '../src/core';
import { packRepromptToken } from '../src/compact';
import { inputSchemas } from '../src/schema';
import { scanLegacyAstrolabePeriod } from '../src/systems/astrolabe-period';
import { normalizeAgentToolInput } from '../src/tool-input-normalizer';
import {
  deleteDivinationRecord, loadDivinationRecords, saveDivinationRecord,
} from '../src/v2-ui/cases-store';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../src/v2-ui/history-codec';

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

test('R6-1: 西洋星盘兼容含停滞时刻（如 2024-04-01 水星停滞）的旧版扫描追问，并拒绝篡改', async () => {
  const input = {
    question: '水星停滞前后节奏如何？',
    birth: { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
    flow: {
      reference: { kind: 'instant' as const, at: '2024-04-01T00:00:00Z' },
      period: {
        start: '2024-04-01T00:00:00.000Z',
        end: '2024-04-03T00:00:00.000Z',
        bodies: ['mercury' as const],
        kinds: ['station' as const],
      },
    },
  };
  const current = await calculate('astrolabe', input);
  const currentData = current.data as {
    flow: { period: { events: Array<{ utcDateTime: string; utcTimestamp: number }> } };
  };
  assert.equal(currentData.flow.period.events[0]?.utcDateTime, '2024-04-01T22:14:28.000Z');

  const legacyData = JSON.parse(JSON.stringify(current.data)) as {
    classicalDignities?: unknown;
    basis: { julianDay: number; utcDateTime: string; houseSystem: 'placidus' };
    points: Array<{ id: string; name: string; longitude: number }>;
    derived: Array<{ id: string; name: string; longitude: number }>;
    angles: Array<{ id: string; name: string; longitude: number }>;
    houses: Array<{ house: number; longitude: number }>;
    flow: { period: ReturnType<typeof scanLegacyAstrolabePeriod> };
  };
  delete legacyData.classicalDignities;
  legacyData.flow.period = scanLegacyAstrolabePeriod(input.flow.period, input.birth, legacyData);
  assert.equal(legacyData.flow.period.events[0]?.utcDateTime, '2024-04-01T22:14:58.000Z');

  const token = await packRepromptToken({ ...current, data: legacyData });
  const followed = await reprompt({
    method: 'astrolabe',
    repromptToken: token,
    question: '请解释水星逆行拐点影响',
  });
  assert.ok(followed.prompt.text.includes('【问题】'));

  const tampered = JSON.parse(JSON.stringify(legacyData)) as typeof legacyData;
  tampered.flow.period.events[0]!.utcTimestamp += 60_000;
  tampered.flow.period.events[0]!.utcDateTime = new Date(tampered.flow.period.events[0]!.utcTimestamp).toISOString();
  const tamperedToken = await packRepromptToken({ ...current, data: tampered });
  await assert.rejects(() => reprompt({
    method: 'astrolabe',
    repromptToken: tamperedToken,
    question: '追问',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('R6-2: 无 IndexedDB 时同题重存不遗留阻塞删除的 replaces 标记，留存记录可正常删除', async (t) => {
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

test('R6-3: 印占、人类图与西洋星盘补齐默认坐标时撤销 user-provided 标注并保留非精确提醒，七政不注入该字段', async () => {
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
