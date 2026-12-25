import { referenceTermTimestamp } from '../fixtures/solar-term';
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import * as civil from '../../src/systems/shared/civil-time';
import { formatCivilDateTime, getCivilDateTimeAtFixedOffset } from '../../src/systems/shared/civil-time';
import { lunarToCivilDate, resolveBirthClock, correctBirthClock, CHINA_DST_RANGES, checkChinaDst, isChinaDstApplicable } from '../../src/systems/birth-time';
import { birthYearCandidates } from '../../src/systems/bazhai/foundation';
import { getCurrentSolarTermMonthIndex, getFlowMonthDays } from '../../src/systems/bazi/flow-calendar';
import { getMonthCommanderAt } from '../../src/systems/bazi/season';
import {
  getDivinationTime,
  getSolarTermBoundary,
  getSolarTermBoundaries,
  historicalBeijingLabelToUtcTimestamp,
  utcTimestampToHistoricalBeijingLabel,
} from '../../src/systems/calendar';
import { getLunarDayAt, getSolarDateFromLunarDate } from '../../src/systems/lunar-calendar';
import { getQimenJuShu } from '../../src/systems/qimen/jushu';
import { resolveFlowTime, resolveFlowWindow } from '../../src/systems/qizheng/flow-time';
import { calculateWuyunLiuqi, findLiuqiStepAt } from '../../src/systems/wuyun/index';
import { monthFlyingStar, monthFlyingStarAt } from '../../src/systems/xuankong/flow';
import { calculate } from '../../src/core';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import { resolveBaziDayHour, resolveBaziPillarClock } from '../../src/systems/bazi/pillars';
import { resolveUnknownBaziSegments } from '../../src/systems/bazi/unknown-time';
import { resolveBaziRules } from '../../src/systems/defaults';
import { divinationBoundaries } from '../../src/systems/divination-boundaries';
import { ziweiBirthSegments } from '../../src/systems/ziwei-birth-range';
import {
  getChinaCityOptions,
  getChinaDistrictOptions,
  getChinaProvinceOptions,
  getOverseasLocations,
  resolveLocationCoordinates,
  searchLocations,
} from '../../src/systems/location';
import { inputSchemas } from '../../src/schemas/index';
import {
  evaluateCompatMethodReadiness,
  evaluatePersonalMethodReadiness,
  inspectPersonBirthCompleteness,
  summarizeAllCompatReadiness,
  summarizeAllPersonalReadiness,
} from '../../src/web/workspace/birth-completeness';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';
import { buildCompatibilityChartPayload, buildPersonalChartPayload } from '../../src/web/workspace/chart-payloads';
import { COMPATIBILITY_CHART_TABS, PERSONAL_CHART_TABS } from '../../src/web/workspace/chart-tabs';
import {
  ALL_COMPAT_SYSTEMS,
  assembleMultiCompatResult,
  restoreMultiCompatData,
  runMultiCompat,
  type CompatComputedEntry,
} from '../../src/web/workspace/multi-compat';

describe("civil time and astronomy parity", () => {
  const beijing = (timestamp: number) => civil.getCivilDateTimeAtFixedOffset(new Date(timestamp));
  const secondDeltas = [-1000, 0, 1000];

  test('固定偏移往返保留跨日和历史秒偏移', () => {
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
});

describe("location and dst", () => {
  test('省市区县精确查找与级联选项', () => {
    const provinces = getChinaProvinceOptions();
    assert.equal(provinces.length, 34);
    assert.ok(getChinaCityOptions('广东省').some((c) => c.name === '广州市'));
    assert.ok(getChinaDistrictOptions('广东省', '广州市').some((d) => d.name === '天河区'));

    const tianhe = resolveLocationCoordinates('广东省', '广州市', '天河区');
    assert.ok(tianhe);
    assert.equal(tianhe.level, 'district');
    assert.equal(tianhe.timezone, 8);
    assert.ok(Math.abs(tianhe.longitude - 113.361597) < 1e-4);
    assert.ok(Math.abs((tianhe.latitude ?? 0) - 23.124817) < 1e-4);

    // 支持省略行政区后缀及直辖市简写
    const gzShort = resolveLocationCoordinates('广东', '广州');
    assert.ok(gzShort);
    assert.equal(gzShort.name, '广州市');
    assert.equal(gzShort.timezone, 8);

    const bjChaoyang = resolveLocationCoordinates('北京市', '朝阳区');
    assert.ok(bjChaoyang);
    assert.equal(bjChaoyang.displayName, '北京市 朝阳区');
    assert.ok(Math.abs(bjChaoyang.longitude - 116.443136) < 1e-4);

    // 原始数据中个别区县缺少纬度时应回退到上级城市/省级纬度
    const cqJiangbei = resolveLocationCoordinates('重庆市', '重庆城区', '江北区');
    assert.ok(cqJiangbei);
    assert.equal(typeof cqJiangbei.latitude, 'number');

    assert.equal(resolveLocationCoordinates('不存在省', '不存在市'), null);
  });

  test('模糊搜索支持中文、英文别名与数量限制', () => {
    assert.deepEqual(searchLocations('   '), []);

    const hz = searchLocations('杭州', 5);
    assert.ok(hz.length > 0 && hz.length <= 5);
    assert.ok(hz.some((item) => item.name === '杭州市' && item.timezone === 8));

    const limited = searchLocations('区', 3);
    assert.equal(limited.length, 3);
  });

  test('海外常用城市查找包含准确 IANA 时区与经纬度', () => {
    const overseas = getOverseasLocations();
    assert.ok(overseas.length >= 16);

    const expectedCities = [
      ['东京', 'Asia/Tokyo'],
      ['首尔', 'Asia/Seoul'],
      ['新加坡', 'Asia/Singapore'],
      ['吉隆坡', 'Asia/Kuala_Lumpur'],
      ['曼谷', 'Asia/Bangkok'],
      ['悉尼', 'Australia/Sydney'],
      ['墨尔本', 'Australia/Melbourne'],
      ['奥克兰', 'Pacific/Auckland'],
      ['伦敦', 'Europe/London'],
      ['巴黎', 'Europe/Paris'],
      ['法兰克福', 'Europe/Berlin'],
      ['纽约', 'America/New_York'],
      ['旧金山', 'America/Los_Angeles'],
      ['洛杉矶', 'America/Los_Angeles'],
      ['温哥华', 'America/Vancouver'],
      ['多伦多', 'America/Toronto'],
    ] as const;

    for (const [city, timeZoneId] of expectedCities) {
      const resolved = resolveLocationCoordinates(city);
      assert.ok(resolved, `应找到海外城市 ${city}`);
      assert.equal(resolved.level, 'overseas');
      assert.equal(resolved.timeZoneId, timeZoneId);
      assert.equal(resolved.timezone, undefined);
    }

    const sfByEnglish = searchLocations('San Francisco', 5);
    assert.equal(sfByEnglish[0]?.name, '旧金山');
    assert.equal(sfByEnglish[0]?.timeZoneId, 'America/Los_Angeles');

    const tokyoByCountry = resolveLocationCoordinates('日本', '东京');
    assert.equal(tokyoByCountry?.timeZoneId, 'Asia/Tokyo');
  });

  test('1986–1991 中国历史夏令时区间边界检测', () => {
    const offset = civil.createTimezoneOffsetReader('Asia/Shanghai');
    const standard = { inDst: false, offsetMinutes: 0, ambiguous: false, nonexistent: false };
    const summer = { ...standard, inDst: true, offsetMinutes: -60 };
    assert.deepEqual(CHINA_DST_RANGES.map(({ start }) => start[0]), [1986, 1987, 1988, 1989, 1990, 1991]);
    for (const { start: [sy, sm, sd, sh], end: [ey, em, ed, eh] } of CHINA_DST_RANGES) {
      // 用 IANA 独立核对表内的跳时与回拨秒。
      const start = Date.UTC(sy, sm - 1, sd, sh - 9), end = Date.UTC(ey, em - 1, ed, eh - 9);
      assert.deepEqual([offset(start - 1000), offset(start), offset(end - 1000), offset(end)], [8, 9, 9, 8], String(sy));
      assert.deepEqual(checkChinaDst(sy, sm, sd, sh - 2, 59), standard);
      assert.deepEqual(checkChinaDst(sy, sm, sd, sh, 0), summer);
      assert.deepEqual(checkChinaDst(ey, em, ed, eh, 0), standard);
      for (const minute of [0, 30, 59]) {
        assert.deepEqual(checkChinaDst(sy, sm, sd, sh - 1, minute), { ...summer, nonexistent: true });
        assert.deepEqual(checkChinaDst(ey, em, ed, eh - 1, minute), { ...summer, ambiguous: true });
      }
      const july = resolveBirthClock({ year: sy, month: 7, day: 15, hour: 12, minute: 0, second: 0, applyChinaDst: true });
      assert.equal(july.localDateTime, `${sy}-07-15T11:00:00`);
    }

    // 非夏令时年份与非夏令时日期
    assert.equal(checkChinaDst(1985, 7, 15, 12, 0).inDst, false);
    assert.equal(checkChinaDst(1992, 7, 15, 12, 0).inDst, false);
    assert.equal(checkChinaDst(1988, 1, 15, 12, 0).inDst, false);
  });

  test('resolveBirthClock 保持默认行为不变并支持可选 applyChinaDst', () => {
    const baseInput = { year: 1988, month: 7, day: 15, hour: 12, minute: 0, second: 0 };

    // 不传 applyChinaDst：100% 保持原行为
    const withoutFlag = resolveBirthClock(baseInput);
    assert.equal(withoutFlag.localDateTime, '1988-07-15T12:00:00');
    assert.equal('usedChinaDstCorrection' in withoutFlag, false);

    // 传 applyChinaDst: true：夏令时内回拨 1 小时至标准北京时间
    const withFlag = resolveBirthClock({ ...baseInput, applyChinaDst: true });
    assert.equal(withFlag.localDateTime, '1988-07-15T11:00:00');
    assert.equal(withFlag.utcTimestamp, withoutFlag.utcTimestamp - 3_600_000);
    assert.equal((withFlag as { usedChinaDstCorrection?: boolean }).usedChinaDstCorrection, true);

    // 非夏令时日期传 applyChinaDst: true：不作偏移
    const nonDst = resolveBirthClock({ year: 1988, month: 1, day: 15, hour: 12, minute: 0, second: 0, applyChinaDst: true });
    assert.equal(nonDst.localDateTime, '1988-01-15T12:00:00');
    assert.equal((nonDst as { usedChinaDstCorrection?: boolean }).usedChinaDstCorrection, false);

    // 显式时区与手动夏令时修正冲突
    assert.throws(() =>
      resolveBirthClock({ ...baseInput, timeZoneId: 'Asia/Shanghai', applyChinaDst: true }),
    );
    assert.throws(() =>
      resolveBirthClock({ ...baseInput, timezone: 9, applyChinaDst: true }),
    );
  });

  test('八字与紫微主流程支持 applyChinaDst 且未开启时对 1986–1991 夏令时出生给出提醒', async () => {
    const { calculate } = await import('../../src/core');
    const baseBirth = {
      year: 1988, month: 7, day: 1,
      clock: { kind: 'exact' as const, hour: 1, minute: 30, second: 0 },
      timezone: 8,
    };
    const baziNoDst = await calculate('bazi', { birth: baseBirth, gender: 'male', question: '事业' });
    assert.match(baziNoDst.data.chart!.basis.chinaDstWarning ?? '', /1986–1991/);
    assert.match(baziNoDst.prompt.text, /1986–1991 年中国大陆历史夏令时/);
    const baziWithDst = await calculate('bazi', { birth: { ...baseBirth, applyChinaDst: true }, gender: 'male', question: '事业' });
    assert.equal(baziWithDst.data.chart!.basis.usedChinaDstCorrection, true);
    assert.equal(baziWithDst.data.chart!.basis.chinaDstWarning, undefined);
    // 01:30 丑时减 1 小时为 00:30 子时
    assert.equal(baziNoDst.data.chart!.pillars.hour.zhi, '丑');
    assert.equal(baziWithDst.data.chart!.pillars.hour.zhi, '子');

    const ziweiNoDst = await calculate('ziwei', { birth: baseBirth, gender: 'male', question: '事业' });
    assert.ok(ziweiNoDst.data.limitations.some((line: string) => line.includes('1986–1991')));
    const ziweiWithDst = await calculate('ziwei', { birth: { ...baseBirth, applyChinaDst: true }, gender: 'male', question: '事业' });
    assert.equal(ziweiWithDst.data.basis.usedChinaDstCorrection, true);
    assert.equal(ziweiWithDst.data.basis.timeIndex, 0);
    assert.ok(!ziweiWithDst.data.limitations.some((line: string) => line.includes('1986–1991')));
  });

  test('isChinaDstApplicable 精确限定 1986–1991 东八区无 IANA 时区区间', () => {
    // 1990 年夏令时范围：4月15日03:00（缺口自02:00起）至9月16日02:00
    assert.equal(isChinaDstApplicable({ year: 1990, month: 1, day: 1, hour: 12, minute: 0 }), false);
    assert.equal(isChinaDstApplicable({ year: 1990, month: 4, day: 15, hour: 1, minute: 59 }), false);
    assert.equal(isChinaDstApplicable({ year: 1990, month: 4, day: 15, hour: 2, minute: 0 }), true);
    assert.equal(isChinaDstApplicable({ year: 1990, month: 7, day: 15, hour: 10, minute: 30 }), true);
    assert.equal(isChinaDstApplicable({ year: 1990, month: 9, day: 16, hour: 1, minute: 59 }), true);
    assert.equal(isChinaDstApplicable({ year: 1990, month: 9, day: 16, hour: 2, minute: 0 }), false);
    // 时辰/全天判定
    assert.equal(isChinaDstApplicable({ year: 1990, month: 4, day: 15, shichen: { startHour: 0, endHour: 1 } }), false);
    assert.equal(isChinaDstApplicable({ year: 1990, month: 4, day: 15, shichen: { startHour: 1, endHour: 3 } }), true);
    assert.equal(isChinaDstApplicable({ year: 1990, month: 4, day: 14 }), false);
    assert.equal(isChinaDstApplicable({ year: 1990, month: 4, day: 15 }), true);
    // 非 1986–1991 年份
    assert.equal(isChinaDstApplicable({ year: 1985, month: 7, day: 15, hour: 12, minute: 0 }), false);
    assert.equal(isChinaDstApplicable({ year: 1992, month: 7, day: 15, hour: 12, minute: 0 }), false);
    assert.equal(isChinaDstApplicable({ year: 2026, month: 7, day: 15, hour: 12, minute: 0 }), false);
    // 非东八区与 IANA 时区
    assert.equal(isChinaDstApplicable({ year: 1990, month: 7, day: 15, hour: 12, minute: 0, timezone: 9 }), false);
    assert.equal(isChinaDstApplicable({ year: 1990, month: 7, day: 15, hour: 12, minute: 0, timeZoneId: 'Asia/Shanghai' }), false);
    assert.equal(isChinaDstApplicable({ year: 1990, month: 7, day: 15, hour: 12, minute: 0, timezone: 8 }), true);
    // 农历换算跨边界：1990 农历五月廿三 = 公历 1990-06-15（在夏令时内）；1990 农历正月初一（不在夏令时内）
    assert.equal(isChinaDstApplicable({ year: 1990, month: 5, day: 23, calendar: 'lunar', hour: 12, minute: 0 }), true);
    assert.equal(isChinaDstApplicable({ year: 1990, month: 1, day: 1, calendar: 'lunar', hour: 12, minute: 0 }), false);
    // 1986 农历四月初一 = 公历 1986-05-09（在 1986 夏令时内）
    assert.equal(isChinaDstApplicable({ year: 1986, month: 4, day: 1, calendar: 'lunar', hour: 12, minute: 0 }), true);
    // 1985 农历十二月初一 = 公历 1986-01-10（不在夏令时内）
    assert.equal(isChinaDstApplicable({ year: 1985, month: 12, day: 1, calendar: 'lunar', hour: 12, minute: 0 }), false);
  });

  test('almanac 与 bazhai 对非历史夏令时日期传 applyChinaDst 时不输出夏令时标注', async () => {
    const { calculate } = await import('../../src/core');
    const almanacWinter = await calculate('almanac', {
      question: '择日',
      topic: 'move',
      startDate: '2026-01-10',
      endDate: '2026-01-12',
      participants: [{
        name: '甲',
        birth: {
          year: 1990, month: 1, day: 1, calendar: 'solar',
          clock: { kind: 'exact', hour: 12, minute: 0, second: 0 },
          timezone: 8, applyChinaDst: true,
        },
      }],
    });
    assert.equal(almanacWinter.data.participants[0]?.basis.applyChinaDst, undefined);
    assert.doesNotMatch(almanacWinter.prompt.text, /中国历史夏令时/);

    const almanacSummer = await calculate('almanac', {
      question: '择日',
      topic: 'move',
      startDate: '2026-01-10',
      endDate: '2026-01-12',
      participants: [{
        name: '乙',
        birth: {
          year: 1990, month: 7, day: 15, calendar: 'solar',
          clock: { kind: 'exact', hour: 12, minute: 0, second: 0 },
          timezone: 8, applyChinaDst: true,
        },
      }],
    });
    assert.equal(almanacSummer.data.participants[0]?.basis.applyChinaDst, true);
    assert.match(almanacSummer.prompt.text, /按中国历史夏令时表核时/);

    const bazhaiWinter = await calculate('bazhai', {
      question: '看命卦',
      person: {
        kind: 'birth', year: 1990, month: 1, day: 1, gender: 'male',
        clock: { hour: 12, minute: 0, second: 0 }, timezone: 8, applyChinaDst: true,
      },
    });
    assert.doesNotMatch(bazhaiWinter.prompt.text, /核中国历史夏令时/);

    const bazhaiSummer = await calculate('bazhai', {
      question: '看命卦',
      person: {
        kind: 'birth', year: 1990, month: 7, day: 15, gender: 'male',
        clock: { hour: 12, minute: 0, second: 0 }, timezone: 8, applyChinaDst: true,
      },
    });
    assert.match(bazhaiSummer.prompt.text, /核中国历史夏令时/);
  });

  test('统一出生资料完善度检测：仅生日 / 缺出生地 / 完整资料逐项提示与全盘兼容校验', () => {
    const dateOnly = createDefaultPersonalCase({
      name: '小满',
      year: '1996',
      month: '5',
      day: '21',
      timeIndex: 'unknown',
      birthHour: '',
      birthMinute: '',
      birthPlace: '',
    });

    const infoMin = inspectPersonBirthCompleteness(dateOnly);
    assert.equal(infoMin.hasDate, true);
    assert.equal(infoMin.hasAnyTime, false);
    assert.equal(infoMin.hasBirthPlace, false);

    assert.equal(evaluatePersonalMethodReadiness(dateOnly, 'maya').bannerText, null);
    assert.ok(evaluatePersonalMethodReadiness(dateOnly, 'human-design').bannerText?.includes('正午'));
    assert.ok(evaluatePersonalMethodReadiness(dateOnly, 'astrolabe').bannerText?.includes('12:00'));
    assert.match(summarizeAllPersonalReadiness(dateOnly).summaryText, /仅填公\/农历生日/);

    // 最小化资料必须能让全部 10 项个人排盘都产出合法入参且不崩溃
    for (const tab of PERSONAL_CHART_TABS) {
      const payload = buildPersonalChartPayload(dateOnly, tab.id, '请解析核心特点');
      assert.doesNotThrow(
        () => inputSchemas[tab.id].parse(payload),
        `个人排盘 ${tab.id} 对仅生日输入应兼容`,
      );
    }

    const fullPerson = createDefaultPersonalCase({
      name: '立夏',
      year: '1994',
      month: '5',
      day: '6',
      birthHour: '08',
      birthMinute: '30',
      birthPlace: '北京市 东城区',
      latitude: 39.9042,
      longitude: 116.4074,
    });

    for (const tab of PERSONAL_CHART_TABS) {
      assert.equal(
        evaluatePersonalMethodReadiness(fullPerson, tab.id).bannerText,
        null,
        `${tab.id} 资料完整时不应出现补齐提示`,
      );
    }
    const fullSummary = summarizeAllPersonalReadiness(fullPerson);
    assert.deepEqual(fullSummary.preciseLabels, ['全部 10 项个人排盘']);
    assert.match(fullSummary.summaryText, /资料完整.*均可精确排盘/);

    // 双人合盘全部 7 项体系（含印占与人类图合图）对最小输入同样兼容
    for (const tab of COMPATIBILITY_CHART_TABS) {
      const compatPayload = buildCompatibilityChartPayload(dateOnly, fullPerson, tab.id, '双方关系如何？');
      assert.doesNotThrow(
        () => inputSchemas[tab.id].parse(compatPayload),
        `双人合盘 ${tab.id} 对宽容输入应兼容`,
      );
    }
    const vedic = inputSchemas.vedic.parse(buildCompatibilityChartPayload(dateOnly, fullPerson, 'vedic'));
    assert.deepEqual([vedic.birth.hour, vedic.birth.minute], [12, 0]);
    assert.deepEqual([vedic.birth2?.hour, vedic.birth2?.minute], [8, 30]);
    assert.equal(vedic.referenceTime, undefined);
    assert.deepEqual(evaluateCompatMethodReadiness(dateOnly, fullPerson, 'vedic').missing, ['time', 'birthPlace']);
    assert.match(evaluateCompatMethodReadiness(dateOnly, fullPerson, 'vedic').bannerText ?? '', /八部合婚分值/);
    assert.equal(evaluateCompatMethodReadiness(fullPerson, fullPerson, 'vedic').status, 'precise');
    const timedVedic = inputSchemas.vedic.parse(buildCompatibilityChartPayload(fullPerson, fullPerson, 'vedic', '感情如何', { flowYear: 2027 }));
    assert.equal(timedVedic.referenceTime, '2027-06-15T12:00:00+08:00');

    assert.ok(evaluateCompatMethodReadiness(dateOnly, fullPerson, 'overview').bannerText?.includes('出生时间'));
    assert.equal(evaluateCompatMethodReadiness(fullPerson, fullPerson, 'overview').bannerText, null);
    const compatSummary = summarizeAllCompatReadiness(fullPerson, fullPerson);
    assert.deepEqual(compatSummary.preciseLabels, ['全部 7 大合盘体系']);
    assert.match(compatSummary.summaryText, /双方资料完整.*均可精准出盘/);
  });

  test('综合合盘总览聚合：汇总 7 项分盘结果与提示词且不编造跨体系百分比', async () => {
    const p1 = createDefaultPersonalCase({
      name: '甲方',
      year: '1990',
      month: '5',
      day: '15',
      birthHour: '14',
      birthMinute: '30',
      birthPlace: '北京市 东城区',
      latitude: 39.9042,
      longitude: 116.4074,
    });
    const p2 = createDefaultPersonalCase({
      name: '乙方',
      year: '1992',
      month: '8',
      day: '12',
      birthHour: '09',
      birthMinute: '00',
      birthPlace: '上海市 黄浦区',
      latitude: 31.2304,
      longitude: 121.4737,
    });

    const selected = COMPATIBILITY_CHART_TABS.map((t) => t.id);
    assert.equal(selected.length, 7);
    assert.deepEqual(new Set(selected), new Set(ALL_COMPAT_SYSTEMS));
    const computedMap: Partial<Record<(typeof selected)[number], CompatComputedEntry>> = {};
    for (const id of selected) {
      const payload = buildCompatibilityChartPayload(p1, p2, id, '适合合伙或婚姻吗？', {
        relationship: 'marriage',
      });
      const res = await calculate(id, payload);
      computedMap[id] = { systemId: id, payload, result: res as CompatComputedEntry['result'] };
    }

    const assembled = assembleMultiCompatResult({
      person1: p1,
      person2: p2,
      selectedSystems: selected,
      computedMap,
      relationship: 'marriage',
      question: '适合长期相处吗？',
    });

    assert.equal(assembled.data.kind, 'multi-compat');
    assert.equal(assembled.data.cards.length, 7);
    const vedic = assembled.data.cards.find((card) => card.systemId === 'vedic');
    assert.match(vedic?.headline ?? '', /八部合婚 \d+(?:\.5)?\/36/);
    assert.match(vedic?.highlights.join('\n') ?? '', /月宿脉系[\s\S]*火星煞/);
    assert.match(assembled.prompt.text, /【合盘总览原则】/);
    assert.match(assembled.prompt.text, /【人类图合图】/);
    assert.match(assembled.prompt.text, /【印占合盘】[\s\S]*【双人八部合婚】/);
    assert.match(assembled.prompt.text, /严禁编造跨体系百分比或打分公式/);
  });

  test('印占极点拒算时保留其他卡片，单项重试复用成功结果', async () => {
    const polar = createDefaultPersonalCase({ latitude: 90, longitude: 0 });
    const partner = createDefaultPersonalCase();
    const opts = { cache: new Map<string, CompatComputedEntry>() };
    const params = {
      person1: polar,
      person2: partner,
      selectedSystems: ['vedic', 'maya'] as ['vedic', 'maya'],
      relationship: 'general' as const,
      question: '相处建议',
    };
    const initial = await runMultiCompat({ ...params, options: opts });
    assert.deepEqual(initial.result.data.cards.map(({ systemId }) => systemId), ['maya']);
    assert.deepEqual(initial.result.data.errors.map(({ systemId }) => systemId), ['vedic']);
    assert.match(initial.result.data.errors[0]!.reason, /地理极点/);
    assert.deepEqual(restoreMultiCompatData(initial.result.data, polar, partner), initial.result.data);
    opts.cache.clear();
    const retried = await runMultiCompat({
      ...params, options: { ...opts, retry: { systemId: 'vedic', previous: initial.result.data } },
    });
    assert.equal(retried.computedMap.maya, initial.computedMap.maya);
    assert.equal(opts.cache.size, 0);
    assert.deepEqual(retried.result.data.errors, initial.result.data.errors);
  });

  test('模糊时辰和缺坐标保留在印占总览与提示词，残缺快照须重算', () => {
    const person = createDefaultPersonalCase({ birthTimeKind: 'range', timeIndex: 7 });
    const entry: CompatComputedEntry = { systemId: 'vedic', payload: {}, result: { summary: { lines: ['八部合婚'] } } };
    const { data, prompt } = assembleMultiCompatResult({
      person1: person, person2: person, relationship: 'marriage', question: '相处建议',
      selectedSystems: ['vedic'], computedMap: { vedic: entry },
    });
    const card = data.cards[0]!;
    assert.match(card.precisionNote ?? '', /按时辰估算，地点为估算，宫位与合婚分数可能变化/);
    assert.ok(prompt.text.includes(card.precisionNote!));
    assert.ok(restoreMultiCompatData(data, person, person));
    assert.equal(restoreMultiCompatData({ ...data, cards: undefined }), undefined);
    assert.equal(restoreMultiCompatData({ ...data, selectedSystems: undefined }), undefined);
    assert.equal(restoreMultiCompatData({ ...data, cards: [{ ...card, headline: undefined }] }), undefined);
    assert.equal(restoreMultiCompatData({ ...data, cards: [{ ...card, precisionNote: undefined }] }, person, person), undefined);
  });
});
