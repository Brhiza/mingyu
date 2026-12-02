import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { calculate, reprompt } from '../src/core';
import { packRepromptToken } from '../src/compact';
import { legacyQimenDayOfficer } from '../src/systems/qimen/seasonality';

function stubCrypto(t: TestContext, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'crypto', before);
    else Reflect.deleteProperty(globalThis, 'crypto');
  });
}

test('R9-1: 奇门节气交接日（如 2024-02-04）新盘取收日，兼容旧版建除（成日）存盘追问并拒绝篡改', async () => {
  const input = {
    question: '立春日动向如何？',
    divinationTime: '2024-02-04T04:00:00Z',
    qimen: { method: 'zhuanpan' as const, scope: 'hour' as const, juMethod: 'chaibu' as const },
  };
  const current = await calculate('qimen', input);
  const currentData = current.data as {
    timestamp: number;
    timezoneOffsetMinutes: number;
    seasonality: {
      dayOfficer: string;
      dayOfficerFortuneLabel: string;
      dayOfficerAdvice: string;
    };
  };
  assert.equal(currentData.seasonality.dayOfficer, '收');

  const legacyOfficer = legacyQimenDayOfficer(new Date(currentData.timestamp), currentData.timezoneOffsetMinutes);
  assert.equal(legacyOfficer.dayOfficer, '成');

  const legacySnapshot = JSON.parse(JSON.stringify(currentData)) as typeof currentData;
  Object.assign(legacySnapshot.seasonality, legacyOfficer);
  const legacyToken = await packRepromptToken({ ...current, data: legacySnapshot });
  const followed = await reprompt({ method: 'qimen', repromptToken: legacyToken, question: '追问吉凶' });
  assert.ok(followed.prompt.text.includes('【问题】'));

  const tampered = JSON.parse(JSON.stringify(legacySnapshot)) as typeof legacySnapshot;
  tampered.seasonality.dayOfficer = '破';
  const tamperedToken = await packRepromptToken({ ...current, data: tampered });
  await assert.rejects(() => reprompt({
    method: 'qimen',
    repromptToken: tamperedToken,
    question: '追问吉凶',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

  // 范围起局同样兼容旧版建除并拒绝篡改
  const rangeInput = {
    question: '立春时段范围如何？',
    range: { start: '2024-02-04T04:00:00Z', end: '2024-02-04T04:30:00Z' },
    qimen: { method: 'zhuanpan' as const, scope: 'hour' as const, juMethod: 'chaibu' as const },
  };
  const rangeCurrent = await calculate('qimen', rangeInput);
  const rangeLegacy = JSON.parse(JSON.stringify(rangeCurrent.data)) as {
    branches: Array<{ data: typeof currentData }>;
  };
  Object.assign(rangeLegacy.branches[0]!.data.seasonality, legacyOfficer);
  const rangeToken = await packRepromptToken({ ...rangeCurrent, data: rangeLegacy });
  assert.ok((await reprompt({ method: 'qimen', repromptToken: rangeToken, question: '范围追问' })).prompt.text.includes('【问题】'));
});

test('R9-2: 三山圣筶 1582 年前新盘统一外推格里历（癸亥日/10-09），兼容旧版混合历法追问并拒绝篡改', async () => {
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

  const legacySnapshot = JSON.parse(JSON.stringify(currentData)) as typeof currentData;
  delete legacySnapshot.timeBasis;
  legacySnapshot.ganzhi.month = '庚戌';
  legacySnapshot.ganzhi.day = '癸酉';
  legacySnapshot.ganzhi.hour = '戊午';
  legacySnapshot.solarTerm.nextJieDate = '1582-09-29';

  const legacyToken = await packRepromptToken({ ...current, data: legacySnapshot });
  const followed = await reprompt({ method: 'sanshan-shengbei', repromptToken: legacyToken, question: '复核古历' });
  assert.ok(followed.prompt.text.includes('【问题】'));

  const tampered = JSON.parse(JSON.stringify(legacySnapshot)) as typeof legacySnapshot;
  tampered.ganzhi.day = '甲戌';
  const tamperedToken = await packRepromptToken({ ...current, data: tampered });
  await assert.rejects(() => reprompt({
    method: 'sanshan-shengbei',
    repromptToken: tamperedToken,
    question: '复核古历',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('R9-3: 非安全上下文缺少 crypto.subtle 时牙牌纯 JS SHA-256 兜底与原生摘要逐字节一致且支持跨环境追问', async (t) => {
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
