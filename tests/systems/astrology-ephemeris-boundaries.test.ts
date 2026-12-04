import assert from 'node:assert/strict';

import test from 'node:test';

import { calculate, reprompt } from '../../src/core';

const vedicBaseBirth = {
  year: 1990,
  month: 5,
  day: 15,
  hour: 12,
  minute: 0,
  second: 0,
  timezone: 8,
  latitude: 39.9042,
  longitude: 116.4074,
} as const;

test('印占支持本地 1900/2100 年跨相邻 UTC 年边界的出生时刻计算与追问，仍拒绝超界本地年份', async () => {
  const referenceTime = '2026-06-15T12:00:00Z';
  const boundaryCases = [
    {
      label: '1900-01-01 00:30 +08:00 -> 1899-12-31T16:30:00.000Z',
      birth: { ...vedicBaseBirth, year: 1900, month: 1, day: 1, hour: 0, minute: 30, timezone: 8 },
      expectedUtc: '1899-12-31T16:30:00.000Z',
    },
    {
      label: '2100-12-31 23:30 -05:00 -> 2101-01-01T04:30:00.000Z',
      birth: { ...vedicBaseBirth, year: 2100, month: 12, day: 31, hour: 23, minute: 30, timezone: -5 },
      expectedUtc: '2101-01-01T04:30:00.000Z',
    },
  ] as const;

  for (const item of boundaryCases) {
    const input = { birth: item.birth, referenceTime, question: '整体运势' };
    const result = await calculate('vedic', input);
    assert.equal(result.data.basis.utcDateTime, item.expectedUtc, item.label);
    assert.ok(Number.isFinite(result.data.lagna.lon), item.label);
    assert.ok(Number.isFinite(result.data.shadbala.ranking[0]?.totalVirupas), item.label);

    const saved = JSON.parse(JSON.stringify(result));
    const followedUp = await reprompt({ method: 'vedic', result: saved, question: '追问大运与行星力量' });
    assert.match(followedUp.prompt.text, /追问大运与行星力量/);

    saved.data.lagna.lon = (saved.data.lagna.lon + 10) % 360;
    await assert.rejects(
      () => reprompt({ method: 'vedic', result: saved, question: '篡改后追问' }),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === 'REPROMPT_SNAPSHOT_TAMPERED',
    );
  }

  for (const invalidYear of [1899, 2101]) {
    await assert.rejects(
      () => calculate('vedic', { birth: { ...vedicBaseBirth, year: invalidYear }, referenceTime, question: '边界拒绝' }),
      /1900 至 2100/,
    );
  }
});
