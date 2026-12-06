import assert from 'node:assert/strict';
import test from 'node:test';
import { Astronomy } from '../../src/systems/astronomy/engine';
import { DAY_MS, julianDayToTimestamp, signedDegreesDifference } from '../../src/systems/astronomy/ephemeris';
import { ascendantLongitude, positionsAt, sampleLongitudes } from '../../src/systems/qizheng/positions';

test('七政五星与月孛按黄经增减判顺逆', () => {
  const timestamp = Date.parse('2024-01-01T00:00:00Z');
  const flags = new Map(positionsAt(timestamp).map(({ name, retrograde }) => [name, retrograde]));
  assert.equal(flags.get('辰星(水)'), true);
  for (const name of ['太白(金)', '荧惑(火)', '岁星(木)', '镇星(土)', '月孛(水余)']) {
    assert.equal(flags.get(name), false, name);
  }
});

test('紫炁的本命与周期位置共用历元，按《时宪书》旧例校核黄经', () => {
  const name = '紫炁(木余)';
  const sample = (timestamp: number) => sampleLongitudes(timestamp, [name])[0].longitude;
  const epoch = julianDayToTimestamp(2188925.56 - (116 + 25 / 60) / 360);
  const ancientStart = epoch - 1256.5224 * DAY_MS;
  assert.ok(Math.abs(sample(ancientStart) - 260.9495) < 0.001);
  assert.ok(Math.abs(signedDegreesDifference(sample(epoch + 10227.1792 * DAY_MS), sample(epoch))) < 1e-9);
  assert.ok(Math.abs(signedDegreesDifference(sample(epoch + DAY_MS), sample(epoch)) - 360 / 10227.1792) < 1e-9);

  // 道光十三年正月初一北京子正为 1833-02-19 约 16:14 UTC；角距星黄经约 201.51°。
  const qing = Date.parse('1833-02-19T16:14:20Z');
  assert.ok(Math.abs(sample(qing) - (201.51 + 2 + 38 / 60)) < 2 / 60);
  const modern = Date.parse('2024-01-01T00:00:00Z');
  assert.ok(Math.abs(sample(modern) - 138.02) < 0.02);
  assert.equal(positionsAt(modern).find((point) => point.name === name)?.longitude, sample(modern));
});

test('地平真上升点拒绝南北两侧的黄道地平重合，但接受邻近时刻', () => {
  const timestamp = Date.parse('2024-01-01T00:00:00Z');
  const time = Astronomy.MakeTime(new Date(timestamp));
  const gst = Astronomy.SiderealTime(time) * 15;
  const polarCircle = 90 - Astronomy.e_tilt(time).tobl;
  for (const [latitude, longitude] of [[polarCircle, 270 - gst], [-polarCircle, 90 - gst]]) {
    assert.throws(() => ascendantLongitude(timestamp, latitude, longitude), /黄道与地平重合/);
    assert.ok(Number.isFinite(ascendantLongitude(timestamp, latitude, longitude - 1e-8)));
  }
});
