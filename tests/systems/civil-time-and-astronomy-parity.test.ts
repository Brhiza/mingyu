import assert from 'node:assert/strict';
import test from 'node:test';
import { SolarTerm } from 'tyme4ts';
import * as civil from '../../src/systems/shared/civil-time';
import * as huangjiCivil from '../../src/systems/shared/civil-time';
import { lunarToCivilDate, resolveBirthClock } from '../../src/systems/birth-time';
import { birthYearCandidates } from '../../src/systems/bazhai/foundation';
import { getCurrentSolarTermMonthIndex, getFlowMonthDays } from '../../src/systems/bazi/flow-calendar';
import { getMonthCommanderAt } from '../../src/systems/bazi/season';
import {
  getDivinationTime, getSolarTermBoundary, getSolarTermBoundaries,
  historicalBeijingLabelToUtcTimestamp, utcTimestampToHistoricalBeijingLabel,
} from '../../src/systems/calendar';
import { getLunarDayAt, getSolarDateFromLunarDate } from '../../src/systems/lunar-calendar';
import { getQimenJuShu } from '../../src/systems/qimen/jushu';
import { resolveFlowTime, resolveFlowWindow } from '../../src/systems/qizheng/flow-time';
import { calculateWuyunLiuqi, findLiuqiStepAt } from '../../src/systems/wuyun/index';
import { monthFlyingStar, monthFlyingStarAt } from '../../src/systems/xuankong/flow';

const beijing = (timestamp: number) => civil.getCivilDateTimeAtFixedOffset(new Date(timestamp));
const secondDeltas = [-1000, 0, 1000];

function referenceTermTimestamp(year: number, index: number) {
  const time = SolarTerm.fromIndex(year, index).getJulianDay().getSolarTime();
  return Date.UTC(time.getYear(), time.getMonth() - 1, time.getDay(), time.getHour() - 8, time.getMinute(), time.getSecond());
}

test('共用民用时间与皇极兼容层同源，固定偏移往返保留跨日和历史秒偏移', () => {
  for (const key of Object.keys(civil) as Array<keyof typeof civil>) assert.equal(huangjiCivil[key], civil[key], key);
  const instant = Date.parse('2024-02-09T16:00:00Z');
  const wall = { year: 2024, month: 2, day: 10, hour: 0, minute: 0, second: 0 };
  assert.deepEqual(beijing(instant), wall);
  assert.equal(civil.civilDateTimeToUtcTimestamp(wall, 8), instant);
  assert.equal(civil.shiftUtcTimestampByTimezone(instant, 8), Date.parse('2024-02-10T00:00:00Z'));
  for (const minutes of [-720, -31, 31, 345, 840]) {
    const timezone = minutes / 60;
    assert.equal(civil.shiftUtcTimestampByTimezone(0, timezone), minutes * 60_000);
    const local = civil.getCivilDateTimeAtFixedOffset(new Date(0), timezone);
    assert.equal(civil.civilDateTimeToUtcTimestamp(local, timezone), 0);
  }
  const historical = Date.parse('1900-01-01T00:00:00Z');
  const offset = civil.createTimezoneOffsetReader('Asia/Shanghai')(historical);
  assert.equal(civil.formatFixedTimezoneOffset(offset), '+08:05:43');
  const local = civil.getCivilDateTimeAtFixedOffset(new Date(historical), offset);
  assert.equal(civil.resolveCivilTime({ ...local, timezone: offset, timeZoneId: 'Asia/Shanghai' }).utcTimestamp, historical);
});

test('IANA 跳时和回拨保留实际 23/25 小时的民用日及两次当地 01:30', () => {
  const timeZoneId = 'America/New_York';
  const spring = { year: 2024, month: 3, day: 10, timeZoneId };
  const fall = { year: 2024, month: 11, day: 3, timeZoneId };
  const midnight = (day: typeof spring) => civil.resolveCivilDayWindow(day);
  assert.equal(midnight(spring).endUtcMs - midnight(spring).startUtcMs, 23 * 3_600_000);
  assert.equal(midnight(fall).endUtcMs - midnight(fall).startUtcMs, 25 * 3_600_000);
  assert.throws(() => civil.resolveCivilTime({ ...spring, hour: 2, minute: 30, second: 0 }), /不存在/);
  const repeated = { ...fall, hour: 1, minute: 30, second: 0 };
  assert.throws(() => civil.resolveCivilTime(repeated), /回拨歧义/);
  for (const [timezone, utcDateTime] of [[-4, '2024-11-03T05:30:00.000Z'], [-5, '2024-11-03T06:30:00.000Z']] as const) {
    const resolved = civil.resolveCivilTime({ ...repeated, timezone });
    assert.equal(resolved.utcDateTime, utcDateTime);
    assert.equal(resolveBirthClock({ ...repeated, timezone }).utcTimestamp, resolved.utcTimestamp);
  }
});

test('立春前一秒、当秒和后一秒共用八字、奇门、玄空、八宅和七政年界', () => {
  const boundary = referenceTermTimestamp(2024, 3);
  assert.equal(getSolarTermBoundary(2024, 3).utcTimestamp, boundary);
  const birth = { year: 1990, month: 1, day: 15, hour: 12, minute: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const thisYear = { kind: 'year', year: 2024 } as const;
  const lastYear = { kind: 'year', year: 2023 } as const;
  assert.equal(resolveFlowTime(thisYear, birth).timestamp, boundary);
  const previous = resolveFlowWindow(lastYear, birth, resolveFlowTime(lastYear, birth));
  const current = resolveFlowWindow(thisYear, birth, resolveFlowTime(thisYear, birth));
  assert.equal(previous.endUtcMs, boundary);
  assert.equal(current.startUtcMs, boundary);

  for (const delta of secondDeltas) {
    const timestamp = boundary + delta;
    const year = delta < 0 ? 2023 : 2024;
    const branch = delta < 0 ? '丑' : '寅';
    const wall = beijing(timestamp);
    const { year: yearPillar, month: monthPillar, day } = getDivinationTime(new Date(timestamp)).ganzhi;
    assert.deepEqual([yearPillar, monthPillar], delta < 0 ? ['癸卯', '乙丑'] : ['甲辰', '丙寅']);
    const wallDate = new Date(civil.shiftUtcTimestampByTimezone(timestamp, 8));
    assert.deepEqual(getCurrentSolarTermMonthIndex(wallDate), { flowYear: year, monthIndex: delta < 0 ? 11 : 0 });
    const flowDay = getFlowMonthDays(2024, 0)[0];
    const segment = flowDay.segments.find((s) => s.startTimestamp <= timestamp && timestamp < s.endTimestamp);
    assert.deepEqual([segment?.monthGanZhi, segment?.dayGanZhi], [monthPillar, day]);
    assert.equal(flowDay.monthOverlap.startTimestamp, boundary);
    assert.equal(getMonthCommanderAt(timestamp).branch, branch);

    for (const method of ['chaibu', 'maoshan', 'zhirun'] as const) {
      assert.equal(getQimenJuShu(wall, method).actualJieQi, delta < 0 ? '大寒' : '立春');
    }
    const flying = monthFlyingStarAt(timestamp);
    assert.deepEqual([flying.solarTermYear, flying.monthBranch, flying.yearPlate.year], [year, branch, year]);
    assert.deepEqual(birthYearCandidates({ year: wall.year, month: wall.month, day: wall.day, clock: wall, timezone: 8 }).years, [year]);

    const annual = [previous, current].findIndex((w) => w.startUtcMs <= timestamp && timestamp < w.endUtcMs);
    assert.equal(annual, delta < 0 ? 0 : 1);
    const february = { kind: 'month', year: 2024, month: 2 } as const;
    const monthWindow = resolveFlowWindow(february, birth, resolveFlowTime(february, birth));
    assert.deepEqual([monthWindow.startUtcMs, monthWindow.endUtcMs], [Date.parse('2024-01-31T16:00:00Z'), Date.parse('2024-02-29T16:00:00Z')]);
    assert.ok(monthWindow.startUtcMs <= timestamp && timestamp < monthWindow.endUtcMs);
  }
  const date = beijing(boundary);
  const noon = civil.civilDateTimeToUtcTimestamp({ ...date, hour: 12, minute: 0, second: 0 }, 8);
  assert.equal(monthFlyingStar(date.year, date.month, date.day).monthBranch, monthFlyingStarAt(noon).monthBranch);
});

test('五运六气在大寒交节秒换年度，与奇门节气一致且八字节月连续', () => {
  const boundary = referenceTermTimestamp(2024, 2);
  const previous = calculateWuyunLiuqi({ year: 2023 }).qiSteps;
  const current = calculateWuyunLiuqi({ year: 2024 }).qiSteps;
  assert.equal(previous.at(-1)?.boundaryTime?.endTimestampExclusive, boundary);
  assert.equal(current[0].boundaryTime?.startTimestamp, boundary);
  for (const delta of secondDeltas) {
    const timestamp = boundary + delta;
    const term = delta < 0 ? '小寒' : '大寒';
    assert.equal(getSolarTermBoundaries(timestamp).active?.term.getName(), term);
    assert.equal(getQimenJuShu(beijing(timestamp), 'maoshan').actualJieQi, term);
    assert.equal(getDivinationTime(new Date(timestamp)).ganzhi.month, '乙丑');
    assert.equal(findLiuqiStepAt(previous, timestamp), delta < 0 ? previous.at(-1) : undefined);
    assert.equal(findLiuqiStepAt(current, timestamp), delta < 0 ? undefined : current[0]);
  }
});

test('古代连续 UTC 交节与历表标签互换，八字流日和奇门按同一秒跨节', () => {
  const boundary = Date.parse('1500-02-04T04:12:43Z');
  assert.equal(getSolarTermBoundary(1500, 3).utcTimestamp, boundary);
  const [firstDay] = getFlowMonthDays(1500, 0);
  assert.equal(firstDay.key, '1500-01-26');
  assert.equal(firstDay.monthOverlap.startTimestamp, boundary);
  for (const delta of secondDeltas) {
    const timestamp = boundary + delta;
    const label = utcTimestampToHistoricalBeijingLabel(timestamp);
    const solar = beijing(label);
    assert.equal(historicalBeijingLabelToUtcTimestamp(label), timestamp);
    assert.equal(getQimenJuShu(solar, 'maoshan').actualJieQi, delta < 0 ? '大寒' : '立春');
    assert.deepEqual(getCurrentSolarTermMonthIndex(new Date(civil.shiftUtcTimestampByTimezone(label, 8))),
      { flowYear: delta < 0 ? 1499 : 1500, monthIndex: delta < 0 ? 11 : 0 });
  }
});

test('北京时间午夜换农历日，闰二月和春节往返不漂移', () => {
  for (const [iso, signedMonth, lunarDay, expected] of [
    ['2023-03-21T16:00:00Z', -2, 1, { year: 2023, month: 3, day: 22 }],
    ['2023-04-19T16:00:00Z', 3, 1, { year: 2023, month: 4, day: 20 }],
    ['2024-02-09T16:00:00Z', 1, 1, { year: 2024, month: 2, day: 10 }],
  ] as const) {
    const timestamp = Date.parse(iso);
    const lunar = getLunarDayAt(timestamp);
    assert.deepEqual([lunar.getYear(), lunar.getMonth(), lunar.getDay()], [expected.year, signedMonth, lunarDay]);
    assert.deepEqual(getSolarDateFromLunarDate(lunar.getYear(), lunar.getMonth(), lunar.getDay()), expected);
    assert.deepEqual(lunarToCivilDate(lunar.getYear(), Math.abs(signedMonth), lunarDay, signedMonth < 0), expected);
    assert.notEqual(getLunarDayAt(timestamp - 1000).getMonth(), signedMonth);
    assert.equal(getLunarDayAt(timestamp + 1000).getDay(), lunarDay);
    const justBefore = getDivinationTime(new Date(timestamp - 1000)).ganzhi;
    const atMidnight = getDivinationTime(new Date(timestamp)).ganzhi;
    assert.deepEqual([justBefore.day, justBefore.hour], [atMidnight.day, atMidnight.hour]);
    assert.notEqual(getDivinationTime(new Date(timestamp - 3_601_000)).ganzhi.day, justBefore.day);
  }
});
