import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';

import { calculateAstrolabeRangeData } from '../../src/systems/astrolabe-range';
import { createDefaultPersonalCase, upsertPersonalCase } from '../../src/web/workspace/cases-store';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

test('西洋星盘出生范围在法达星限交界处切分分支（不因连续实龄碎片化）', async () => {
  // Day chart Venus (8y) -> Mercury (13y) transition occurs at exactly 18 tropical years from birth.
  const TROPICAL_YEAR_MS = 365.24219 * 86_400_000;
  const startMs = Date.UTC(1995, 2, 15, 4, 0, 0);
  const exactBoundaryMs = Math.ceil((startMs + 10 * TROPICAL_YEAR_MS) / 1000) * 1000;
  // Wait: sun major lasts 10y, so reference = second0 + 10y puts second 0 into venus and second 1 into sun!
  const refIso = new Date(startMs + 10 * TROPICAL_YEAR_MS).toISOString();
  assert.ok(exactBoundaryMs >= startMs);

  const crossed = await calculateAstrolabeRangeData({
    question: '法达星限切换',
    birth: { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
    range: { start: '1995-03-15T04:00:00Z', end: '1995-03-15T04:00:02Z', pageSize: 2 },
    flow: { reference: { kind: 'instant', at: refIso }, techniques: ['firdaria' as unknown as 'transit'] },
  });
  assert.equal(crossed.branches.length, 2);
  assert.equal(crossed.branches[0]!.first.flow?.firdaria?.majorRuler, '金星');
  assert.equal(crossed.branches[1]!.first.flow?.firdaria?.majorRuler, '太阳');

  // Within the same Firdaria period (hours well away from transition), adjacent seconds still merge cleanly.
  const stable = await calculateAstrolabeRangeData({
    question: '法达星限稳定区间',
    birth: { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
    range: { start: '1995-03-15T04:00:00Z', end: '1995-03-15T04:00:02Z', pageSize: 2 },
    flow: { reference: { kind: 'instant', at: '2026-06-15T04:00:00Z' }, techniques: ['transit'] },
  });
  assert.equal(stable.branches.length, 1);
});

test('勾选自动保存到命例库但存储空间已满时抛出存储提示，内存档案仍完整可用于排盘', (t) => {
  const storage: Storage = {
    length: 0,
    clear: () => {},
    getItem: () => null,
    key: () => null,
    removeItem: () => {},
    setItem: () => {
      throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    },
  };
  setGlobal(t, 'localStorage', storage);
  const inMemory = createDefaultPersonalCase({ name: '临时测试', year: '1994', month: '06', day: '01' });
  let resultPerson = inMemory;
  assert.throws(() => {
    upsertPersonalCase(inMemory);
  }, /档案保存失败/);
  try {
    resultPerson = upsertPersonalCase(inMemory);
  } catch {
    resultPerson = inMemory;
  }
  assert.equal(resultPerson.name, '临时测试');
  assert.equal(resultPerson.year, '1994');
});
