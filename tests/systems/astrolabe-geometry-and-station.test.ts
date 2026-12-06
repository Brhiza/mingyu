import assert from 'node:assert/strict';
import test from 'node:test';
import { Engine } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { calculate } from '../../src/core';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { westernChartAt } from '../../src/systems/astrology/geometry';
import { timestampToJulianDay } from '../../src/systems/astronomy/ephemeris';

test('黄道与地平重合时西洋星盘与印占整宫盘均拒绝不唯一的上升点', async () => {
  for (const [latitude, longitude] of [[66.56159081410838, 169.84873659211394], [-66.56159081410838, -10.151263407886063]]) {
    const birth = { year: 2024, month: 1, day: 1, hour: 0, minute: 0, timezone: 0, latitude, longitude };
    const input = { birth, options: { houseSystem: 'whole_sign' as const }, question: '黄道地平重合' };
    await assert.rejects(() => calculate('astrolabe', input), /黄道与地平重合/);
    await assert.rejects(() => calculate('vedic', { birth, question: input.question }), /黄道与地平重合/);
    const { data } = await calculate('astrolabe', { ...input, birth: { ...birth, longitude: longitude - 1e-8 } });
    assert.equal(data.houses.length, 12);
  }
});

test('西洋星盘的星历与外部数据盘在水星停顺附近采用短差分', () => {
  const jd = timestampToJulianDay(Date.parse('2024-01-02T03:08:08Z'));
  for (const engine of [embeddedEphemeris, new Engine(embeddedData)]) {
    const { bodies } = westernChartAt(engine, jd, 0, 0, { houseSystem: 'whole_sign', aspects: {} });
    assert.equal(bodies.mercury.retrograde, false);
    assert.ok(Math.abs(bodies.mercury.speed - 0.00005869) < 1e-7);
  }
});
