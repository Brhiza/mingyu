import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { calculate } from '../../src/calculate';
import { findNearestGanzhiDates } from '../../src/systems/shared/ganzhi-date-scan';
import {
  calculateHuangjiSixDayCycleFromDate,
  HUANGJI_SIX_DAY_CALENDAR_MODEL,
  HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL,
} from '../../src/systems/huangji/six-day';
import { buildYingQiHints } from '../../src/systems/liuyao/pattern-timing';

describe('Round 8 divination boundary regressions (2 P0 + 3 P1)', () => {
  test('P0-1: late-zi 23:30 advances scan base day so requireNextXun enters next xun and never echoes active dayGanZhi', async () => {
    // 2026-03-09 23:30 BJT：中午 3/9=壬午、3/10=癸未（甲戌旬尾）、3/11=甲申（甲申旬首）
    const mar09Late = Date.parse('2026-03-09T15:30:00Z');
    const nextXun = findNearestGanzhiDates(mar09Late, {
      branches: ['未'],
      requireNextXun: true,
      dayGanZhi: '癸未',
      ziHourMode: '23:00',
      limit: 1,
    });
    assert.equal(nextXun[0]?.date, '2026-03-22', 'must skip 3/10 癸未 (still inside 甲戌旬) and land on 3/22 乙未');

    const jkj = await calculate('jinkoujue', {
      question: '何时有结果？',
      divinationTime: '2026-03-09T15:30:00Z',
      currentTime: '2026-03-09T15:30:00Z',
    });
    assert.doesNotMatch(jkj.prompt.text, /华盖未\(3\/10 癸未\)/u);

    const mh = await calculate('meihua', {
      question: '何时有结果？',
      divinationTime: '2026-03-09T15:30:00Z',
      currentTime: '2026-03-09T15:30:00Z',
    });
    assert.doesNotMatch(mh.prompt.text, /\[最近3\/10 癸未\]/u);

    const xlr23 = await calculate('xiaoliuren', {
      question: '出行？',
      divinationTime: '2026-03-09T15:30:00Z',
      currentTime: '2026-03-09T15:30:00Z',
      xiaoliuren: { ziHourMode: '23:00' },
    });
    assert.doesNotMatch(xlr23.prompt.text, /最近填实3\/10 癸未/u);
  });

  test('P0-2: huangji six-day proportional endpointClamped=true never reports past nextDayLineAt', () => {
    const targetMs = Date.UTC(2025, 11, 21, 4, 0, 0); // 2025-12-21 12:00:00+08:00 (solstice 23:03 BJT)
    const result = calculateHuangjiSixDayCycleFromDate({
      calendarModel: HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL,
      year: 2025,
      month: 12,
      day: 21,
      hour: 12,
      minute: 0,
      second: 0,
      timezone: 8,
    });
    assert.equal(result.calendar.endpointClamped, true);
    const nextDayIso = result.calendar.nextSwitches!.nextDayLineAt.replace(' ', 'T');
    assert.ok(Date.parse(nextDayIso) > targetMs, `nextDayLineAt (${nextDayIso}) must be strictly after target time`);
    assert.match(result.calendar.nextSwitches!.nextDayLineAt, /^2025-12-21 23:03:/u);
  });

  test('P1-3: huangji six-day DST spring-forward updates offset and wall clock for nextSwitches', () => {
    const exp = calculateHuangjiSixDayCycleFromDate({
      calendarModel: HUANGJI_SIX_DAY_CALENDAR_MODEL,
      year: 2026,
      month: 3,
      day: 8,
      hour: 1,
      minute: 30,
      second: 0,
      timeZoneId: 'America/New_York',
      epochDateTime: '2025-12-21T00:00:00',
    });
    assert.equal(exp.calendar.nextSwitches?.nextHourLineAt, '2026-03-08 04:00:00-04:00');
    assert.equal(exp.calendar.nextSwitches?.nextDayLineAt, '2026-03-09 00:00:00-04:00');

    const prop = calculateHuangjiSixDayCycleFromDate({
      calendarModel: HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL,
      year: 2026,
      month: 3,
      day: 8,
      hour: 1,
      minute: 30,
      second: 0,
      timeZoneId: 'America/New_York',
    });
    assert.equal(prop.calendar.nextSwitches?.nextHourLineAt, '2026-03-08 04:00:00-04:00');
    assert.match(prop.calendar.nextSwitches!.nextDayLineAt, /-04:00$/u);
  });

  test('P1-4: taiyi true-solar nextGateTimestamp converts accurately back to Beijing UTC+8 and switches 30 -> 1', async () => {
    const initial = await calculate('taiyi', {
      question: '何时？',
      taiyi: { scope: 'hour', date: '2026-06-15T04:00:00Z', timeStandard: 'true-solar', longitude: 75 },
      currentTime: '2026-06-15T04:00:00Z',
    });
    const g = (initial.data as { chart: { hourDirectGate: { nextGateTimestamp: number; nextSolsticeTimestamp: number } } }).chart.hourDirectGate;
    const before = await calculate('taiyi', {
      question: '何时？',
      taiyi: { scope: 'hour', date: new Date(g.nextGateTimestamp - 1000).toISOString(), timeStandard: 'true-solar', longitude: 75 },
      currentTime: new Date(g.nextGateTimestamp - 1000).toISOString(),
    });
    const atNext = await calculate('taiyi', {
      question: '何时？',
      taiyi: { scope: 'hour', date: new Date(g.nextGateTimestamp).toISOString(), timeStandard: 'true-solar', longitude: 75 },
      currentTime: new Date(g.nextGateTimestamp).toISOString(),
    });
    assert.equal((before.data as { chart: { hourDirectGate: { hourInGate: number } } }).chart.hourDirectGate.hourInGate, 30);
    assert.equal((atNext.data as { chart: { hourDirectGate: { hourInGate: number } } }).chart.hourDirectGate.hourInGate, 1);
    assert.ok(g.nextGateTimestamp <= g.nextSolsticeTimestamp);
    assert.match(initial.prompt.text, /按本经度真太阳时折算/u);
  });

  test('P1-5: liuyao remainingMonthWindow distinguishes flourishing 辰 month earth storage from weak tomb', async () => {
    const res = await calculate('liuyao', {
      question: '年底前如何？',
      divinationTime: '2026-02-15T04:00:00Z',
      currentTime: '2026-02-15T04:00:00Z',
      liuyao: { method: 'manual', yaos: [7, 7, 7, 7, 7, 6] },
    });
    const base = res.data as import('../../src/systems/liuyao/types').LiuyaoData;
    const fakeChou = { ...base.yaosDetail[0]!, position: 1, najiaDizhi: '丑', wuxing: '土', isChanging: false, isHiddenMove: false, isMonthBreak: false };
    const hints = buildYingQiHints({
      data: base,
      monthBranch: '寅',
      dayBranch: '午',
      activeYaos: [],
      movingYaos: [],
      targetVisibleYaos: [fakeChou as never],
      targetHiddenSpirits: [],
      targetElem: '土',
      byPosition: new Map([[1, fakeChou as never]]),
      heBanHints: [],
      question: '年底前如何？',
    });
    const win = hints.find((h) => h.includes('余月')) ?? '';
    assert.doesNotMatch(win, /休囚土墓/u);
    assert.match(win, /辰\(土库\(休囚方论墓\)\)/u);
  });
});
