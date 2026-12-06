import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeFixedOffsetHours,
  parseIsoOffsetHours,
  parseIsoTimestamp,
  projectInstantToTrueSolarClock,
  resolveInstantFromUtc,
} from '../../src/systems/shared/resolved-instant';
import { civilDateAtReference } from '../../src/systems/shared/civil-time';

test('parseIsoTimestamp 与 parseIsoOffsetHours 精确支持历史秒级偏移', () => {
  assert.equal(parseIsoOffsetHours('1901-01-15T12:00:00+00:09:21'), 9 / 60 + 21 / 3600);
  assert.equal(parseIsoOffsetHours('1901-01-15T12:00:00-04:56:02'), -(4 + 56 / 60 + 2 / 3600));
  assert.equal(parseIsoOffsetHours('2026-06-15T04:00:00Z'), 0);
  assert.equal(
    parseIsoTimestamp('1901-01-15T12:00:00+00:09:21'),
    Date.UTC(1901, 0, 15, 12, 0, 0) - (9 * 60 + 21) * 1000,
  );
  const dstRef = civilDateAtReference('1901-01-15T23:55:00+00:09:21');
  assert.deepEqual(dstRef, { year: 1901, month: 1, day: 15 });
});

test('normalizeFixedOffsetHours 对浮点接近整分钟的固定偏移只归一一次', () => {
  assert.equal(normalizeFixedOffsetHours(7.99999999), 8);
  assert.equal(normalizeFixedOffsetHours(-0), 0);
  assert.throws(() => normalizeFixedOffsetHours(8.1234));
});

test('resolveInstantFromUtc 从唯一 UTC 瞬时同步投影历史夏令时与回拨双方民用钟表', () => {
  // 纽约秋令时回拨前后两瞬时（05:30Z vs 06:30Z）
  const before = resolveInstantFromUtc(Date.parse('2024-11-03T05:30:00Z'), { timeZoneId: 'America/New_York' });
  const after = resolveInstantFromUtc(Date.parse('2024-11-03T06:30:00Z'), { timeZoneId: 'America/New_York' });
  assert.equal(before.offsetHours, -4);
  assert.equal(after.offsetHours, -5);
  assert.equal(before.civilIso, '2024-11-03T01:30:00');
  assert.equal(after.civilIso, '2024-11-03T01:30:00');

  // 中国历史夏令时 1986-07-15 00:30 UTC+9 = 1986-07-14T15:30:00Z
  const shanghai = resolveInstantFromUtc(Date.parse('1986-07-14T15:30:00Z'), { timeZoneId: 'Asia/Shanghai' });
  assert.equal(shanghai.offsetHours, 9);
  assert.equal(shanghai.civilIso, '1986-07-15T00:30:00');
});

test('projectInstantToTrueSolarClock 统一按整秒地板截取视太阳钟表', () => {
  const projected = projectInstantToTrueSolarClock(Date.parse('1970-01-01T00:00:04Z'), 0.8, 0);
  assert.equal(projected.clockTimestamp, Date.parse('1970-01-01T00:03:16Z'));
  assert.equal(projected.hour, 0);
  assert.equal(projected.minute, 3);
  assert.equal(projected.second, 16);
});
