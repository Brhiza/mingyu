import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { generateTaiyiRange } from '../src/systems/taiyi';

test('R30-1: 保留旧版六爻 true-solar 范围（民用钟表分段、无 timeContext）现代与前公历期追问，并拒绝篡改', async () => {
  for (const [label, range] of [
    ['现代 2026-06-15', { start: '2026-06-15T10:30:00+08:00', end: '2026-06-15T11:30:00+08:00' }],
    ['改历前 1582-09-21', { start: '1582-09-21T09:30:00+08:00', end: '1582-09-21T11:20:00+08:00' }],
  ] as const) {
    const baseLiuyao = { method: 'manual' as const, yaos: [6, 7, 8, 9, 7, 8] as const };
    const trueSolarReq = {
      question: `核对 ${label} 六爻真太阳时范围`,
      range,
      liuyao: { ...baseLiuyao, timeStandard: 'true-solar' as const, longitude: 120 },
    };
    const modern = await calculate('liuyao', trueSolarReq);
    assert.ok(modern.data.branches[0]!.data.timeContext);
    assert.notEqual(modern.data.branches[0]!.endTimestamp, Date.parse(range.start.slice(0, 10) + 'T11:00:00+08:00'));

    // Reconstruct the exact HEAD civil-clock range snapshot (where timeStandard: 'true-solar' stayed civil without timeContext).
    const civil = await calculate('liuyao', {
      question: trueSolarReq.question,
      range,
      liuyao: { ...baseLiuyao, timeStandard: 'beijing' as const },
    });
    const legacySnapshot = JSON.parse(JSON.stringify(civil)) as {
      data: {
        input: { liuyao: Record<string, unknown> };
        branches: Array<{ startTimestamp: number; endTimestamp: number; data: Record<string, unknown> }>;
      };
    };
    legacySnapshot.data.input.liuyao = { ...baseLiuyao, timeStandard: 'true-solar', longitude: 120 };
    assert.equal(legacySnapshot.data.branches[0]!.endTimestamp, Date.parse(`${range.start.slice(0, 10)}T11:00:00+08:00`));
    assert.equal(Object.hasOwn(legacySnapshot.data.branches[0]!.data, 'timeContext'), false);

    const followed = await reprompt({
      method: 'liuyao',
      question: '继续追问旧版六爻真太阳时范围',
      result: { ...modern, data: legacySnapshot.data },
    });
    assert.match(followed.prompt.text, /【分支 1】/);
    assert.match(followed.prompt.text, /【分支 2】/);

    const tampered = structuredClone(legacySnapshot);
    tampered.data.branches[0]!.endTimestamp += 1000;
    tampered.data.branches[1]!.startTimestamp += 1000;
    await assert.rejects(
      () => reprompt({ method: 'liuyao', question: '追问', result: { ...modern, data: tampered.data } }),
      /不一致/,
    );
  }
});

test('R30-2: 改历前太乙时计真太阳时范围沿用盘面历史历法时钟切分且与 calculate/reprompt 一致', async () => {
  const input = {
    question: '测试 1582-09-21 太乙时计真太阳时范围',
    range: { start: '1582-09-21T09:30:00+08:00', end: '1582-09-21T11:20:00+08:00' },
    taiyi: { scope: 'hour' as const, timeStandard: 'true-solar' as const, longitude: 120 },
  };
  const result = await calculate('taiyi', input);
  assert.equal(result.data.branches.length, 2);
  assert.equal(new Date(result.data.branches[0]!.endTimestamp).toISOString(), '1582-09-21T02:49:50.000Z');
  assert.equal(result.data.branches[1]!.startTimestamp, result.data.branches[0]!.endTimestamp);
  const followed = await reprompt({ method: 'taiyi', question: '继续核对两段差异', result });
  assert.match(followed.prompt.text, /【分支 1】/);
  assert.match(followed.prompt.text, /【分支 2】/);
});

test('R30-3: 保留太乙日计与时计真太阳时旧时钟范围快照追问，并拒绝篡改', async () => {
  for (const [scope, longitude] of [
    ['day', 112],
    ['hour', 120],
  ] as const) {
    const taiyi = { scope, timeStandard: 'true-solar' as const, longitude };
    const range = { start: '1582-09-21T09:30:00+08:00', end: '1582-09-21T11:20:00+08:00' };
    const modern = await calculate('taiyi', { question: `太乙${scope}计核对`, range, taiyi });
    const legacyRange = await generateTaiyiRange(range, taiyi, { legacyTrueSolar: true });
    assert.equal(Object.hasOwn(legacyRange.branches[0]!.chart, 'hourDirectGate'), false);

    const followed = await reprompt({
      method: 'taiyi',
      question: '继续追问旧版太乙真太阳时范围',
      result: { ...modern, data: legacyRange },
    });
    assert.match(followed.prompt.text, /【分支 1】/);

    const tampered = JSON.parse(JSON.stringify(legacyRange)) as {
      branches: Array<{ chart: { taiyiPalace: number } }>;
    };
    tampered.branches[0]!.chart.taiyiPalace = (tampered.branches[0]!.chart.taiyiPalace % 9) + 1;
    await assert.rejects(
      () => reprompt({ method: 'taiyi', question: '追问', result: { ...modern, data: tampered } }),
      /不一致/,
    );
  }
});
