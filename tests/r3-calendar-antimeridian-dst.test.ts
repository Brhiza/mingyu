import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { trueSolarTime } from '../src/systems/astronomy/true-solar';
import { resolveBaziDayHour, resolveBaziPillarClock } from '../src/systems/bazi/pillars';
import { resolveUnknownBaziSegments } from '../src/systems/bazi/unknown-time';
import { correctBirthClock, resolveBirthClock } from '../src/systems/birth-time';
import { resolveBaziRules } from '../src/systems/defaults';
import { divinationBoundaries } from '../src/systems/divination-boundaries';
import { formatCivilDateTime, getCivilDateTimeAtFixedOffset } from '../src/systems/shared/civil-time';
import { calculateSuyaoData, matchesSavedSuyaoData } from '../src/systems/suyao';
import { ziweiBirthSegments } from '../src/systems/ziwei-birth-range';

const day = { year: 2024, month: 6, day: 15 };
const clock = { hour: 11, minute: 15, second: 0 };
const question = '日界与时辰';
const HOUR = 3_600_000;

function solarTimestamp(timestamp: number, longitude: number, longitudeMinutes: number) {
  const { equationOfTimeMinutes } = trueSolarTime(new Date(timestamp), longitude);
  return Math.floor((timestamp + (longitudeMinutes + equationOfTimeMinutes) * 60_000) / 1000) * 1000;
}

function assertFullDay(segments: ReadonlyArray<{ startTimestamp: number; endTimestamp: number; endExclusive: true }>, start: number) {
  let nextStart = start;
  for (const segment of segments) {
    assert.equal(segment.startTimestamp, nextStart);
    assert(segment.endTimestamp > segment.startTimestamp);
    assert.equal(segment.endExclusive, true);
    nextStart = segment.endTimestamp;
  }
  assert.equal(nextStart, start + 24 * HOUR);
}

for (const [timeZoneId, timezone, latitude, longitude, longitudeMinutes] of [
  ['Pacific/Apia', 13, -13.83, -171.75, -27],
  ['Pacific/Kiritimati', 14, 1.87, -157.36, -29.44],
  ['Pacific/Tongatapu', 13, -21.14, -175.2, -40.8],
  ['Pacific/Chatham', 12.75, -43.95, -176.55, -31.2],
] as const) {
  test(`${timeZoneId} keeps the local calendar date and corrects the hour across four birth charts`, async () => {
    const birthDate = { ...day, timeZoneId };
    const exact = { ...birthDate, clock: { kind: 'exact' as const, ...clock } };
    const solar = { timeStandard: 'true-solar' as const, longitude };
    const utc = Date.UTC(2024, 5, 15, 11, 15) - timezone * HOUR;
    const expectedSolar = solarTimestamp(utc, longitude, longitudeMinutes);

    for (const [settings, expectedTimestamp, expectedHourIndex] of [
      [{}, utc, 6],
      [solar, expectedSolar, 5],
    ] as const) {
      const walls = getCivilDateTimeAtFixedOffset(new Date(expectedTimestamp), timezone);
      assert.equal(walls.day, day.day);
      const bazi = await resolveBaziPillarClock({ ...exact, ...settings });
      assert.equal(bazi.resolved.utcTimestamp, utc);
      assert.deepEqual(bazi.calculationClock, walls);
      assert.equal(bazi.names.hour[1], expectedHourIndex === 6 ? '午' : '巳');

      const { data: ziwei } = await calculate('ziwei', { birth: { ...exact, ...settings }, gender: 'female', question });
      assert.equal(Date.parse(ziwei.basis.utcDateTime), utc);
      assert.equal(ziwei.basis.correctedLocalDateTime, formatCivilDateTime(walls));
      assert.equal(ziwei.basis.effectiveDate, '2024-06-15');
      assert.equal(ziwei.basis.timeIndex, expectedHourIndex);

      const { data: qizheng } = await calculate('qizheng', {
        birth: { ...birthDate, ...clock, ...settings, latitude, longitude }, question,
      });
      assert.equal(qizheng.basis.utcTimestamp, utc);
      assert.deepEqual(qizheng.basis.palaceClock, walls);
      assert.equal(qizheng.basis.timeBranchIndex, expectedHourIndex);

      const { data: qimen } = await calculate('qimen-lifetime', { birth: { ...birthDate, ...clock, ...settings }, question });
      assert.equal(qimen.basis.birthTimestamp, utc);
      assert.equal(qimen.baseChart.timestamp, expectedTimestamp);
      assert.deepEqual(qimen.baseChart.ganzhi, bazi.names);
      if (expectedTimestamp === expectedSolar) {
        assert.equal(qimen.baseChart.termReferenceTimestamp, utc);
        for (const correction of [bazi.trueSolar, ziwei.basis.trueSolarCorrection, qizheng.basis.trueSolarCorrection, qimen.baseChart.timeContext]) {
          assert(Math.abs(correction.longitudeCorrectionMinutes - longitudeMinutes) < 1e-9);
        }
      }
    }
  });

  test(`${timeZoneId} scans the full civil day and locates apparent-clock changes to the second`, async () => {
    const birth = { ...day, timeZoneId };
    const start = Date.UTC(2024, 5, 15) - timezone * HOUR;
    const baziRules = resolveBaziRules();
    for (const standard of ['civil', 'true-solar'] as const) {
      const settings = standard === 'true-solar' ? { timeStandard: standard, longitude } : {};
      const wallAt = (timestamp: number) => getCivilDateTimeAtFixedOffset(new Date(
        standard === 'true-solar' ? solarTimestamp(timestamp, longitude, longitudeMinutes) : timestamp,
      ), timezone);
      const { states } = await resolveUnknownBaziSegments({ ...birth, ...settings }, baziRules);
      assertFullDay(states, start);
      for (const segment of states) {
        for (const instant of [segment.startTimestamp, segment.endTimestamp - 1000]) {
          const expected = resolveBaziDayHour(wallAt(instant), baziRules);
          assert.equal(segment.names.day, expected.day);
          assert.equal(segment.names.hour, expected.hour);
        }
      }

      const { segments } = await ziweiBirthSegments({ ...birth, ...settings, clock: { kind: 'unknown' } });
      assertFullDay(segments, start);
      const wallKey = ({ year, month, day, hour }: ReturnType<typeof wallAt>) => `${year}-${month}-${day}:${Math.floor((hour + 1) / 2)}`;
      for (const segment of segments) {
        const first = wallAt(segment.startTimestamp);
        assert.deepEqual(segment.correctedStart, first);
        assert.equal(wallKey(wallAt(segment.endTimestamp - 1000)), wallKey(first));
        if (segment.endTimestamp < start + 24 * HOUR) {
          assert.notEqual(wallKey(wallAt(segment.endTimestamp)), wallKey(first));
        }
      }
    }
  });
}

test('longitude correction wraps in both Date Line directions and preserves Los Angeles on a UTC+8 clock', async () => {
  for (const [timezone, longitude, expectedMinutes] of [[12, -179, 4], [-11, 179, -64], [8, -118, -952]]) {
    const exact = { ...day, ...clock, timezone, timeStandard: 'true-solar' as const, longitude };
    const resolved = resolveBirthClock(exact);
    const corrected = await correctBirthClock(exact, resolved);
    assert.equal(corrected.correction?.longitudeCorrectionMinutes, expectedMinutes);
    assert.equal(corrected.timestamp, solarTimestamp(resolved.utcTimestamp, longitude, expectedMinutes));
  }
  const losAngeles = await resolveBaziPillarClock({ ...day, clock: { kind: 'exact', ...clock }, timezone: 8, timeStandard: 'true-solar', longitude: -118 });
  assert.equal(losAngeles.calculationClock.day, 14);
  assert.equal(losAngeles.calculationClock.hour, 19);
});

test('civil divination ranges cut exactly at an offset change, including the last sampled second', async () => {
  for (const [timeZoneId, instant] of [['America/New_York', '2024-11-03T06:00:00Z'], ['Pacific/Apia', '2011-12-30T10:00:00Z']]) {
    const transition = Date.parse(instant);
    const settings = { timeStandard: 'civil' as const, timeZoneId };
    assert.deepEqual(await divinationBoundaries(transition - 61_000, transition + 1000, settings, [], []),
      [transition - 61_000, transition, transition + 1000]);
    assert.deepEqual(await divinationBoundaries(transition - 61_000, transition, settings, [], []),
      [transition - 61_000, transition]);
  }
});

test('Suyao uses the birthplace civil date and UTC sidereal Moon, and verifies rolled-back UTC+8 snapshots', async () => {
  const date = { year: 1990, month: 5, day: 15 };
  const clock = { hour: 0, minute: 30, second: 0 };
  const person1 = { ...date, ...clock, timeZoneId: 'Asia/Shanghai' };
  const standardTime = { ...date, day: 14, hour: 23, minute: 30, second: 0, timezone: 8 };
  const currentTime = '2010-06-23T18:00:00Z';
  const result = await calculate('suyao', { person1, question, currentTime });
  const { data: standard } = await calculate('suyao', { person1: standardTime, question, currentTime });
  assert.equal(result.data.person1.solarDate, '1990-05-15');
  assert.equal(result.data.person1.lunarMansion.fullName, '危宿');
  assert.equal(result.data.person1.weekday.index, 2);
  assert.equal(result.data.person1.utcDateTime, '1990-05-14T15:30:00.000Z');
  assert.equal(result.data.person1.siderealMansion.fullName, '箕宿');
  assert.equal(standard.person1.solarDate, '1990-05-14');
  assert.equal(standard.person1.lunarMansion.fullName, '虚宿');
  assert.equal(standard.person1.weekday.index, 1);
  assert.equal(standard.person1.utcDateTime, result.data.person1.utcDateTime);
  assert.deepEqual(standard.person1.siderealMansion, result.data.person1.siderealMansion);
  assert.notDeepEqual(standard.mansions28.person1.duty, result.data.mansions28.person1.duty);

  const birth = { ...date, timeZoneId: person1.timeZoneId, clock: { kind: 'exact' as const, ...clock } };
  const bazi = await resolveBaziPillarClock(birth, { ziHourMode: 'split-zi' });
  const { data: ziwei } = await calculate('ziwei', { birth, gender: 'female', rules: { dayDivide: 'current' }, question });
  assert.equal(formatCivilDateTime(bazi.calculationClock), '1990-05-14T23:30:00');
  assert.equal(ziwei.basis.effectiveDate, standard.person1.solarDate);

  const followup = '复核历史夏令时';
  const current = await reprompt({ method: 'suyao', result, question: followup });
  assert.match(current.prompt.text, /公历 1990-05-15/);
  for (const legacyTiming of [false, true]) {
    // Fixed UTC+8 independently recreates the archived calendar date at the same instant.
    const legacy = await calculateSuyaoData({ person1: standardTime }, currentTime, legacyTiming);
    assert.deepEqual(legacy.person1, standard.person1);
    const snapshot = JSON.parse(JSON.stringify({ ...result, data: { ...legacy, input: result.data.input } }));
    const expected = await calculateSuyaoData({ person1 }, currentTime, legacyTiming);
    assert(matchesSavedSuyaoData(snapshot.data, expected));
    const replay = await reprompt({ method: 'suyao', result: snapshot, question: followup });
    assert.equal(replay.prompt.text, current.prompt.text);

    snapshot.data.person1.lunarDate.day += 1;
    await assert.rejects(() => reprompt({ method: 'suyao', result: snapshot, question: followup }), /不一致/);
  }
});
