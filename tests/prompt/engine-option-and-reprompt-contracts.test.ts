import assert from 'node:assert/strict';

import test from 'node:test';

import { calculateDavisonChart } from '../../src/systems/astrology/advanced';
import { calculateBaziIndependentData } from '../../src/systems/bazi';
import { calculateHoraryData } from '../../src/systems/horary';
import { julianDayToUtcIso } from '../../src/systems/human-design';
import { jdToUtcIso } from '../../src/systems/astronomy/ephemeris';

import { calculateVedicData } from '../../src/systems/vedic';

const currentTime = '2026-06-15T04:00:00Z';

const location = { latitude: 39.9, longitude: 116.4 };
const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8, ...location };
const baziBirth = {
  year: birth.year, month: birth.month, day: birth.day, timezone: birth.timezone,
  clock: { kind: 'exact' as const, hour: birth.hour, minute: birth.minute, second: birth.second },
};

test('关系盘、八字、印占和卜卦的历史位置参数与具名选项等价', async () => {
  const first = { julianDay: 2448026.5, ...location };
  const second = { julianDay: 2449070.5, latitude: 31.2, longitude: 121.5 };
  assert.deepEqual(calculateDavisonChart(first, second, 'whole_sign', undefined, undefined, true, true),
    calculateDavisonChart(first, second, 'whole_sign', undefined, undefined, { legacyHouses: true, unsnappedWholeSign: true }));
  const bazi = { birth: baziBirth, gender: 'male' as const };
  assert.deepEqual(await calculateBaziIndependentData(bazi, undefined, true, currentTime),
    await calculateBaziIndependentData(bazi, undefined, { legacyEarthRule: true }, currentTime));
  const vedic = { birth, referenceTime: currentTime };
  assert.deepEqual(await calculateVedicData(vedic, undefined, true, false, undefined),
    await calculateVedicData(vedic, undefined, { legacyDepth: true }));
  assert.deepEqual(await calculateVedicData(vedic, undefined, false, false, true),
    await calculateVedicData(vedic, undefined, { legacyClassical: true }));
  const horary = { divinationTime: currentTime, horary: { ...location, quesitedHouse: 7, houseSystem: 'whole_sign' as const } };
  assert.deepEqual(calculateHoraryData(horary, true), calculateHoraryData(horary, { legacyClassical: true }));
});

test('人类图保留午夜毫秒截顶及历史历法输出', () => {
  const beforeMidnight = 2461218.5 - 2 ** -31;
  assert.match(julianDayToUtcIso(beforeMidnight), /T23:59:59\.999Z$/);
  assert.match(jdToUtcIso(beforeMidnight), /T00:00:00\.000Z$/);
  assert.notEqual(julianDayToUtcIso(2299160), jdToUtcIso(2299160));
});
