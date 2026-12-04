import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { calculate, reprompt } from '../../src/core';

function stubCrypto(t: TestContext, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'crypto', before);
    else Reflect.deleteProperty(globalThis, 'crypto');
  });
}

test("三山圣筶在改历前统一采用外推格里历", async () => {
  const input = {
    question: '古历筶象如何？',
    divinationTime: '1582-10-04T04:00:00.000Z',
    sanshanShengbei: {
      method: 'manual' as const,
      casts: ['sacred', 'yin', 'sacred', 'yin'] as ['sacred', 'yin', 'sacred', 'yin'],
    },
  };
  const current = await calculate('sanshan-shengbei', input);
  const currentData = current.data as {
    ganzhi: { year: string; month: string; day: string; hour: string };
    solarTerm: { nextJieName: string; nextJieDate: string };
    timeBasis?: unknown;
  };
  assert.equal(currentData.ganzhi.day, '癸亥');
  assert.equal(currentData.solarTerm.nextJieDate, '1582-10-09');
});

test('非安全上下文缺少 crypto.subtle 时牙牌纯 JS SHA-256 兜底与原生摘要逐字节一致且支持跨环境追问', async (t) => {
  const currentTime = '2026-12-01T01:00:00.000Z';
  const manualInput = {
    question: '今天推进是否顺利？',
    currentTime,
    yapai: { spread: 'single-set' as const, manualTileIds: [1, 2, 3], selectionMode: 'manual' as const },
  };
  const nativeManual = await calculate('yapai', manualInput);
  const nativeData = nativeManual.data as { integrity: string; tiles: Array<{ id: number }> };
  assert.match(nativeData.integrity, /^[0-9a-f]{64}$/);

  const originalCrypto = globalThis.crypto;
  stubCrypto(t, { getRandomValues: originalCrypto.getRandomValues.bind(originalCrypto) });

  const fallbackManual = await calculate('yapai', manualInput);
  const fallbackData = fallbackManual.data as typeof nativeData;
  assert.equal(fallbackData.integrity, nativeData.integrity);

  const fallbackRandom = await calculate('yapai', {
    question: '随机抽牌能否执行？',
    currentTime,
    yapai: { spread: 'single-set' as const },
  });
  assert.match((fallbackRandom.data as typeof nativeData).integrity, /^[0-9a-f]{64}$/);

  assert.ok((await reprompt({ method: 'yapai', result: fallbackManual, question: '追问手动牌阵' })).prompt.text.includes('【问题】'));
  assert.ok((await reprompt({ method: 'yapai', result: fallbackRandom, question: '追问随机牌阵' })).prompt.text.includes('【问题】'));

  const tampered = JSON.parse(JSON.stringify(fallbackManual)) as { data: typeof nativeData };
  tampered.data.tiles[0]!.id = 4;
  await assert.rejects(() => reprompt({
    method: 'yapai',
    result: tampered,
    question: '追问',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});
