import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ascendantLongitude, skyAt } from '../../src/systems/qizheng/positions';
import { resolveMingGong } from '../../src/systems/qizheng/ming-gong';
import { scanPeriodEvents } from '../../src/systems/qizheng/period-events';
import { longitudeToGateSubstructure } from '../../src/systems/human-design/bodygraph';
import { chartAxesAt, westernChartAt } from '../../src/systems/astrology/geometry';
import { embeddedEphemeris, fixedStarAt } from '../../src/systems/astrology/ephemeris';
import { localSolarDayNumber } from '../../src/systems/astrology/planetary-hour';
import { normalizeDegrees } from '../../src/systems/astronomy/circle-math';
import { vargaSignIndex, buildVargaChart } from '../../src/systems/vedic/vargas';
import { getVashyaTypeIndex } from '../../src/systems/vedic/ashtakoota';
import { toAshtakootaPerson } from '../../src/systems/vedic/analysis';
import type { GrahaKey } from '../../src/systems/vedic/constants';
import { convertLunarDate } from '../../src/systems/lunar-conversion';
import { createTimezoneOffsetReader, resolveWallClockWithDstPolicy } from '../../src/systems/shared/civil-time';
import { astroCivilClock } from '../../src/systems/astronomy/target-windows';
import { qizhengBirthdayMinorLimit } from '../../src/systems/qizheng/time-lords';

const SAMPLE_PALACES = [
  '命宫', '财帛', '兄弟', '田宅', '男女', '奴仆',
  '夫妻', '疾厄', '迁移', '官禄', '福德', '相貌',
].map((palace, signIndex) => ({
  palace,
  signIndex,
  signBranch: ['戌', '酉', '申', '未', '午', '巳', '辰', '卯', '寅', '丑', '子', '亥'][signIndex],
}));

describe('algo-astro audit boundary regressions', () => {
  test('qizheng ascendantLongitude and skyAt reject non-finite or out-of-range inputs', () => {
    const validTs = Date.UTC(2000, 0, 1, 12, 0, 0);
    assert.throws(() => ascendantLongitude(Number.NaN, 39.9, 116.4), /有效时刻/);
    assert.throws(() => ascendantLongitude(validTs, Number.NaN, 116.4), /纬度/);
    assert.throws(() => ascendantLongitude(validTs, 90, 116.4), /极点/);
    assert.throws(() => ascendantLongitude(validTs, -90, 116.4), /极点/);
    assert.throws(() => ascendantLongitude(validTs, 39.9, Number.NaN), /有效经度/);
    assert.throws(() => ascendantLongitude(validTs, 39.9, Number.POSITIVE_INFINITY), /有效经度/);

    assert.throws(() => skyAt(Number.NaN, 39.9, 116.4), /有效时刻/);
    assert.throws(() => skyAt(validTs, 90.1, 116.4), /经纬度/);
    assert.throws(() => skyAt(validTs, -90.1, 116.4), /经纬度/);
    assert.throws(() => skyAt(validTs, 39.9, Number.NaN), /经纬度/);
    assert.ok(Number.isFinite(skyAt(validTs, 90, 0).sunAltitudeDegrees));
  });

  test('human-design longitudeToGateSubstructure rejects non-finite longitudes', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      assert.throws(() => longitudeToGateSubstructure(bad), RangeError);
    }
    const valid = longitudeToGateSubstructure(0);
    assert.equal(typeof valid.gate, 'number');
    assert.ok(Number.isFinite(valid.line));
  });

  test('astrology chartAxesAt and westernChartAt guard invalid coordinates and non-finite axes', () => {
    const jd = 2451545.0;
    assert.throws(() => chartAxesAt(embeddedEphemeris, Number.NaN, 39.9, 116.4), /儒略日|经纬度/);
    assert.throws(() => chartAxesAt(embeddedEphemeris, jd, Number.NaN, 116.4), /儒略日|经纬度/);
    assert.throws(() => chartAxesAt(embeddedEphemeris, jd, 91, 116.4), /纬度/);
    assert.throws(() => chartAxesAt(embeddedEphemeris, jd, -91, 116.4), /纬度/);
    assert.throws(() => chartAxesAt(embeddedEphemeris, jd, 39.9, Number.POSITIVE_INFINITY), /经纬度/);
    assert.equal(chartAxesAt(embeddedEphemeris, jd, 90, 0).axes, null);

    const badEngine = {
      ...embeddedEphemeris,
      data: embeddedEphemeris.data,
      chartAt: () => ({
        bodies: {},
        aspects: [],
        angles: { asc: Number.NaN, mc: 120 },
      }),
    } as unknown as typeof embeddedEphemeris;
    assert.throws(
      () => westernChartAt(badEngine, jd, 39.9, 116.4, { houseSystem: 'whole_sign' }),
      /四轴计算结果无效/,
    );
  });

  test('fixedStarAt handles ecliptic poles without division-by-zero NaN', () => {
    const jd = 2451545.0;
    for (const lat of [90, -90, 89.999999999999]) {
      const star = fixedStarAt(123.45, lat, jd);
      assert.ok(Number.isFinite(star.longitude), `expected finite longitude at ecliptic lat=${lat}`);
      assert.ok(Number.isFinite(star.precessionCorrectionDeg));
    }
  });

  test('qizheng scanPeriodEvents catches near-zero same-sign residual at window start', () => {
    const startUtcMs = Date.UTC(2026, 2, 1, 0, 0, 0);
    const endUtcMs = startUtcMs + 6 * 3_600_000;
    const targetLon = 0.5;
    // 1.11e-16 is strictly positive yet within Number.EPSILON of zero.
    const startEpsilonLon = targetLon + 2 ** -53;
    const result = scanPeriodEvents({
      startUtcMs,
      endUtcMs,
      mode: 'yearly',
      timezone: 8,
      natalStars: [{ name: '太阳', longitude: targetLon }],
      palaces: SAMPLE_PALACES,
      sample: (timestamp, names) => {
        const progress = Math.max(0, (timestamp - startUtcMs) / (endUtcMs - startUtcMs));
        return names.map((name) => ({
          name,
          longitude: name === '太阳' ? startEpsilonLon + progress * 2 : 180 + progress * 0.2,
        }));
      },
    });
    const exactHit = result.events.find(
      (event) =>
        event.kind === '精确吊照' &&
        event.movingStar === '太阳' &&
        event.targetStar === '太阳' &&
        event.aspectType === '同宫' &&
        event.utcTimestamp === startUtcMs,
    );
    assert.ok(exactHit, 'expected exact conjunction at startUtcMs despite +1 ULP residual');
  });

  test('qizheng resolveMingGong normalizes negative sun longitude for mingDuDegreeInSign', () => {
    const ts = Date.UTC(2000, 0, 1, 12, 0, 0);
    const result = resolveMingGong(ts, { latitude: 39.9, longitude: 116.4 }, -10, 0, false);
    assert.equal(result.mingDuDegreeInSign, 20);
    assert.ok(result.mingDuLongitude >= 0 && result.mingDuLongitude < 360);
  });

  test('vedic vargas D60 part matches vargaSignIndex across exact rational boundaries', () => {
    const grahas = Object.fromEntries(
      (['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'] as GrahaKey[]).map((key) => [key, 0]),
    ) as Record<GrahaKey, number>;
    for (let k = 0; k < 720; k += 17) {
      const boundary = k * 0.5;
      for (const delta of [-1e-13, 0, 1e-13]) {
        const lon = normalizeDegrees(boundary + delta);
        const chart = buildVargaChart(60, lon, { ...grahas, sun: lon });
        const expectedSign = vargaSignIndex(lon, 60);
        assert.equal(chart.lagna.signIndex, expectedSign);
        assert.equal(chart.grahas.sun.signIndex, expectedSign);
        assert.ok(chart.grahas.sun.part !== undefined && chart.grahas.sun.part >= 1 && chart.grahas.sun.part <= 60);
        const rasi = Math.floor(lon / 30);
        assert.equal((rasi + chart.grahas.sun.part - 1) % 12, expectedSign);
      }
    }
  });

  test('vedic getVashyaTypeIndex rejects out-of-range degrees and toAshtakootaPerson normalizes negative longitude', () => {
    for (const bad of [Number.NaN, -0.01, 30, 45]) {
      assert.throws(() => getVashyaTypeIndex(0, bad), RangeError);
    }
    assert.equal(typeof getVashyaTypeIndex(0, 0), 'number');
    assert.equal(typeof getVashyaTypeIndex(0, 29.999), 'number');

    const person = toAshtakootaPerson(
      { signIndex: 11, nakshatra: { index: 26, pada: 4 }, d9SignIndex: 11 } as Parameters<typeof toAshtakootaPerson>[0],
      -10,
      { isManglik: false } as Parameters<typeof toAshtakootaPerson>[2],
    );
    assert.equal(person.degreeInSign, 20);
  });

  test('lunar conversion reports range error for out-of-range lunar years', () => {
    assert.throws(
      () => convertLunarDate({ from: 'lunar', year: 2200, month: 1, day: 1 }),
      /1901 年 1 月 1 日至 2100 年 12 月 31 日/,
    );
    assert.throws(
      () => convertLunarDate({ from: 'lunar', year: 1850, month: 1, day: 1 }),
      /1901 年 1 月 1 日至 2100 年 12 月 31 日/,
    );
  });

  test('planetary-hour weekday index wraps cleanly for negative solar day numbers', () => {
    const dayNum = localSolarDayNumber(-2, 0, { timezone: 0 });
    assert.ok(dayNum < 0);
    const wrapped = normalizeDegrees(dayNum + 1, 7);
    assert.ok(wrapped >= 0 && wrapped < 7);
  });

  test('resolveWallClockWithDstPolicy handles DST gap and rollback consistently across callers', () => {
    const shanghaiOffset = createTimezoneOffsetReader('Asia/Shanghai');
    // 1986-05-04 02:30 does not exist in Asia/Shanghai (jumps 02:00 CST -> 03:00 CDT); policy shifts forward to 03:30 CDT.
    const gapWallMs = Date.UTC(1986, 4, 4, 2, 30, 0);
    const gapInstant = resolveWallClockWithDstPolicy(gapWallMs, shanghaiOffset);
    assert.equal(gapInstant, Date.UTC(1986, 4, 3, 18, 30, 0));

    // 1986-09-14 01:30 occurs twice in Asia/Shanghai (01:30 CDT then 01:30 CST); policy picks the first (CDT, UTC+9).
    const rollbackWallMs = Date.UTC(1986, 8, 14, 1, 30, 0);
    const rollbackInstant = resolveWallClockWithDstPolicy(rollbackWallMs, shanghaiOffset);
    assert.equal(rollbackInstant, Date.UTC(1986, 8, 13, 16, 30, 0));

    const clock = astroCivilClock({ timeZoneId: 'Asia/Shanghai' });
    assert.equal(clock.fromWall(gapWallMs), gapInstant);
    assert.equal(clock.fromWall(rollbackWallMs), rollbackInstant);

    // Confirm qizhengBirthdayMinorLimit uses the same earliest-occurrence rollback instant.
    const birthTs = Date.UTC(1985, 8, 13, 17, 30, 0); // 1985-09-14 01:30 CST (+8)
    const beforeSecond = qizhengBirthdayMinorLimit(SAMPLE_PALACES, birthTs, rollbackInstant - 1000, 8, 9, 'Asia/Shanghai');
    const atFirst = qizhengBirthdayMinorLimit(SAMPLE_PALACES, birthTs, rollbackInstant, 8, 9, 'Asia/Shanghai');
    assert.equal(beforeSecond.completedAge, 0);
    assert.equal(atFirst.completedAge, 1);
  });
});
