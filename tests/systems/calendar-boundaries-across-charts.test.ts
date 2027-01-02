import { workerPost } from '../fixtures/worker';
import { loadBrowserStyles, renderBoard } from '../web/render-board';
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { Children, isValidElement, type ReactNode } from 'react';
import { calculate, reprompt } from '../../src/core';
import {
  getSolarTermBoundary,
  getSolarDayHourPillars,
  beijingSolarTimeToUtcTimestamp,
  getHistoricalBeijingDateTimeParts,
  getNoonGregorianDaySixtyCycle,
  getSolarTerm,
  getSolarTermPillarsAt,
  getSolarTermTime,
  getUtcSolarTermTimestamp,
  getSolarTermBoundaries,
  getHistoricalBeijingSolarDayAt,
  historicalBeijingLabelToUtcTimestamp,
} from '../../src/systems/calendar';
import { selectAnnualSyncAspects } from '../../src/systems/astrolabe/annual-sync';
import { SolarDay, SolarTerm } from 'tyme4ts';
import { calendarTool } from '../../src/systems/calendar-tool';
import { lunar2089Warning, lunar2097Warning, lunarDateDiscrepancy, lunarToCivilDate, resolveBirthClock } from '../../src/systems/birth-time';
import { divinationBoundaries } from '../../src/systems/divination-boundaries';
import { createLunarDateReader, getSolarDateFromLunarDate } from '../../src/systems/lunar-calendar';
import { resolveCivilDayStart, resolveCivilTime, resolveCivilDateThreshold, civilDateAtReference } from '../../src/systems/shared/civil-time';
import { formatPromptInstant, createUtcTimestamp } from '../../src/systems/shared/fixed-offset-time';
import { julianDayToLocalIso } from '../../src/systems/shared/julian-day';
import { birthTimeSegments } from '../../src/systems/shared/time-segments';
import { noblemanDayNightRange, resolveNoblemanDayNight } from '../../src/systems/nobleman-day-night';
import { getWuxingStrengthProfile } from '../../src/systems/ganzhi-wuxing';
import { tianyiBranches, wenchangBranch, getYiMa } from '../../src/systems/shared/shensha-tables';
import { lookupMetaphysicsTerm } from '../../src/systems/terms';
import { getTrueSolarDayHour, projectTrueSolarClock } from '../../src/systems/shared/divination-clock';
import { resolveCalendar } from '../../src/systems/huangji/datetime';
import { createLunarDateReader as createZiweiLunarReader } from '../../src/systems/ziwei/calendar';
import { resolveNumberMethod, resolveSoundMethod, resolveTimeMethod } from '../../src/systems/meihua/methods';
import { generateQimen } from '../../src/systems/qimen/chart';
import { arrangeJiuGongGe, getZhiFuZhiShiByGanZhi } from '../../src/systems/qimen/layout';
import { buildPillarFacts, calculateBaziPillars } from '../../src/systems/bazi/pillars';
import { calculateBaziShensha } from '../../src/systems/bazi/shensha';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { buildTransformation } from '../../src/systems/bazi/transformation';
import { buildShenShaFacts } from '../../src/systems/liuren/shensha';
import { DomainError } from '../../src/core/domain-error-base';
import { parseWholeSecondIso } from '../../src/core/whole-second-iso';
import { parseClockString, parseLooseDateTimeString } from '../../src/core/clock-parser';
import { mergeDualPersonBirth, parseLooseBirth } from '../../src/core/birth-shape-adapter';
import { normalizeCoordinate, normalizeTimeZone } from '../../src/core/date-coord-normalize';
import { solarNoons } from '../../src/systems/astronomy/solar-noon';
import { bracketedRoot, secantCandidate } from '../../src/systems/astronomy/root-finder';
import { eightMoonPhaseName } from '../../src/systems/astronomy/moon-phase-constants';
import { createAlmanacMoonPhaseReader } from '../../src/systems/astronomy/moon-phase-evidence';
import { resolveLocationCoordinates, searchLocations } from '../../src/systems/location';
import { ANHE_MAP, isAnhe, tallyWuxing } from '../../src/systems/ganzhi-foundation';
import { civilYmdFromIso, computeExactAge } from '../../src/systems/minor-guard';
import { HOUTIAN_TRIGRAM_NUMBERS, TRIGRAM_NAJIA_STEMS } from '../../src/systems/trigrams';
import {
  normalizeFixedOffsetHours,
  parseIsoOffsetHours,
  parseIsoTimestamp,
  projectInstantToTrueSolarClock,
  resolveInstantFromUtc,
} from '../../src/systems/shared/resolved-instant';

describe("calendar boundaries across charts", () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, timezone: 8 };
  const compactYears = (prompt: string) => {
    const section = prompt.split('【阶段运限与流年落宫（压平精要）】\n')[1];
    assert.ok(section);
    return section.split('\n')[1]!;
  };
  const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));

  function findBoardDetail(tree: ReactNode, label: string): (() => ReactNode) | undefined {
    for (const child of Children.toArray(tree)) {
      if (!isValidElement<{ label?: string; renderContent?: () => ReactNode; children?: ReactNode }>(child)) continue;
      if (child.props.label === label) return child.props.renderContent;
      const nested = findBoardDetail(child.props.children, label);
      if (nested) return nested;
    }
  }

  test('奇门终身局的指定日、相对日和动态扫描共用立春瞬时', async () => {
    const currentTime = '2025-01-15T04:00:00Z';
    const before = await calculate('qimen-lifetime', {
      birth, currentTime, question: '今天如何？',
      periodRange: { startDate: '2025-01-15', endDate: '2025-01-15' },
    });
    assert.match(compactYears(before.prompt.text), /2025年立春前（甲辰）\(天盘甲遁壬落/);
    assert.doesNotMatch(compactYears(before.prompt.text), /乙巳/);
    assert.match(before.prompt.text, /甲辰太岁落巽四宫/);

    const specified = await calculate('qimen-lifetime', {
      birth, currentTime: '2025-05-01T04:00:00Z', question: '2025年1月15日如何？',
    });
    assert.match(compactYears(specified.prompt.text), /^流年：2025年立春前（甲辰）/);
    const relative = await calculate('qimen-lifetime', { birth, currentTime, question: '今天如何？' });
    assert.match(compactYears(relative.prompt.text), /^流年：2025年立春前（甲辰）/);
    const currentYear = await calculate('qimen-lifetime', { birth, currentTime, question: '今年如何？' });
    assert.match(compactYears(currentYear.prompt.text), /^流年：2025年立春前（甲辰）.+2025年立春后（乙巳）/);

    const cross = await calculate('qimen-lifetime', {
      birth, currentTime, question: '立春前后如何安排？',
      periodRange: { startDate: '2025-02-02', endDate: '2025-02-05' },
    });
    const spring = getSolarTermBoundary(2025, 3).utcTimestamp;
    const iso = new Date(spring).toISOString();
    const annual = cross.data.dynamicFacts.filter((fact: any) => fact.kind === 'annual');
    assert.deepEqual(annual.map((fact: any) => fact.flowYear), ['甲辰', '乙巳']);
    assert.equal(annual[0].interval.endTimestamp, spring);
    assert.equal(annual[1].interval.startTimestamp, spring);
    const compact = compactYears(cross.prompt.text).split('｜');
    assert.ok(compact[0]!.includes(`至 ${iso}，起点含、终点不含`));
    assert.ok(compact[1]!.includes(`［${iso} 至`));
    const followup = await reprompt({ method: 'qimen-lifetime', result: json(cross), question: '继续看立春前后' });
    assert.equal(compactYears(followup.prompt.text), compactYears(cross.prompt.text));
  });

  test('西洋合盘年度共同引动在提示词和详盘均保留双侧证据', async (t) => {
    const location = { latitude: 39.9, longitude: 116.4, timezone: 8 };
    const result = await calculate('astrolabe-synastry', {
      question: '年度同步如何？',
      person1: { ...birth, ...location, name: '甲' },
      person2: { ...birth, ...location, name: '乙', year: 1992, month: 8, day: 12 },
      syncYears: { startYear: 2024, endYear: 2024 },
    });
    const annual = result.data.annualSync.years[0];
    assert.ok(annual.sharedBodies.includes('土星') && annual.sharedBodies.includes('北交点'));
    const line = result.prompt.text.split('\n').find((line) => line.includes('2024年（同引动：'))!;
    const sides = /对甲\[(.+?)\]；对乙\[(.+?)\]/.exec(line)!;
    for (const [index, hits] of [annual.toPerson1, annual.toPerson2].entries()) {
      for (const name of annual.sharedBodies) {
        const hit = hits.find((hit: any) => hit.transitName === name)!;
        const evidence = `${hit.transitName}${hit.label}${hit.natalName}`;
        assert.ok(sides[index + 1]!.includes(evidence), evidence);
      }
    }
    loadBrowserStyles(t);
    const { AstrolabeSynastryBoard } = await import('../../src/app/components/boards/astro/AstrolabeSynastryBoard');
    const boardProps = { data: result.data, result };
    const detailLabel = '相位明细、落宫与多年同步';
    assert.ok((await renderBoard(AstrolabeSynastryBoard, boardProps)).includes(detailLabel));
    const detail = findBoardDetail(AstrolabeSynastryBoard(boardProps), detailLabel);
    assert.ok(detail);
    const markup = await renderBoard(detail, {});
    assert.match(markup, /2024 年/);
    const detailSides = /甲：([^<]+) ｜ 乙：([^<]+)/.exec(markup);
    assert.ok(detailSides);
    for (const [index, hits] of [annual.toPerson1, annual.toPerson2].entries()) {
      for (const name of annual.sharedBodies) {
        const hit = hits.find(({ transitName }: { transitName: string }) => transitName === name)!;
        const evidence = `${hit.transitName}${hit.label}${hit.natalName}`;
        assert.ok(detailSides[index + 1]!.includes(evidence), evidence);
      }
    }
    const hits = ['木星', '土星', '天王星', '海王星', '北交点'].map((transitName) => ({ transitName }));
    assert.deepEqual(selectAnnualSyncAspects(hits, ['土星', '海王星', '北交点'], 2), [hits[1], hits[3], hits[4]]);
    assert.deepEqual(selectAnnualSyncAspects(hits, ['北交点'], 2), [hits[0], hits[4]]);
  });

  test('玛雅 React 盘面保留闰日双候选，缺少流年字段时仍显示波符和神谕', async (t) => {
    loadBrowserStyles(t);
    const { MayaBoard } = await import('../../src/app/components/boards/astro/MayaBoard');
    const person1 = { year: 2000, month: 2, day: 29 };
    const person2 = { year: 2004, month: 2, day: 29 };
    const result = await calculate('maya', { person1, person2, question: '玛雅合盘如何？', targetDate: { year: 2025, month: 5, day: 15 } });
    const board = (snapshot: typeof result) => renderBoard(MayaBoard, { method: 'maya', data: snapshot.data, result: snapshot });
    const markup = await board(result);
    const [before, after] = result.data.composite.partnerNatalKinCandidates;
    assert.match(markup, /当地 12:00 前 Kin 211，12:00 起 Kin 212/);
    assert.ok(markup.includes(`当地 12:00 前 Kin ${before.kin}，12:00 起 Kin ${after.kin}`));
    assert.equal(markup.match(/class="maya-year-btn/g)?.length, 13);

    // 午前本命 Kin 211，满 25 岁为 (211 + 25 × 105) mod 260 = 236，搭配当日 Kin 52 得 28。
    assert.match(markup, /2025 流年与流日共振[^]*?Kin 28 /);
    assert.match(result.prompt.text, /流年与流日共振 Kin 28 /);
    assert.match(result.prompt.text, /流年与流日共振 Kin 29 /);
    const next = await calculate('maya', { person1, question: '切换日期', targetDate: { year: 2026, month: 5, day: 15 } });
    const updated = await renderBoard(MayaBoard, { method: 'maya', data: next.data, result: next });
    assert.match(updated, /2026 流年与流日共振[^]*?Kin 238 /);
    assert.match((await reprompt({ method: 'maya', result: next, question: '核对参考日期' })).prompt.text, /流年与流日共振 Kin 238 /);

    for (const field of ['cycle', 'node', 'dayNode'] as const) {
      const sparse = json(result);
      if (field === 'cycle') delete sparse.data.personalYear.cycle;
      else if (field === 'node') delete sparse.data.personalYear.node;
      else delete sparse.data.dailyTransit.dayNode;
      const html = await board(sparse);
      assert.match(html, /缺少个人流年资料/);
      assert.equal(html.match(/class="maya-wavespell-step/g)?.length, 13);
      assert.equal(html.match(/class="maya-oracle-tile/g)?.length, 5);
      assert.match(html, /当地 12:00 前 Kin 211，12:00 起 Kin 212/);
    }
  });

  test('宿曜列出两人出生与目标日期的农历历表分歧', async () => {
    const targetDate = { year: 2057, month: 9, day: 28 };
    const result = await calculate('suyao', {
      question: '宿曜查表如何？',
      person1: { ...targetDate, timezone: 8 }, person2: { ...targetDate, day: 29, timezone: 8 }, targetDate,
    });
    for (const label of ['甲方出生日期 2057-09-28', '乙方出生日期 2057-09-29', '目标日期 2057-09-28']) {
      assert.ok(result.data.limitations.some((line: string) => line.includes(label) && line.includes('香港天文台')));
      assert.ok(result.summary.lines.some((line: string) => line.includes(label)));
      assert.ok(result.prompt.text.includes(label));
    }
    const followup = await reprompt({ method: 'suyao', result: json(result), question: '宿曜历表如何取用？' });
    assert.match(followup.prompt.text, /目标日期 2057-09-28[^\n]+香港天文台/);
  });

  test('奇门时局历史秒偏移保留真实节气瞬时，范围按当地钟表切分并验真', async () => {
    const qimen = { timeStandard: 'civil', timeZoneId: 'Europe/Paris' };
    const currentTime = '2025-01-01T00:00:00Z';
    const term = getSolarTermBoundary(1900, 3).utcTimestamp;
    for (const before of [true, false]) {
      const timestamp = term - (before ? 1000 : 0);
      const point = await calculate('qimen', { qimen, currentTime, question: '奇门时局如何？', divinationTime: new Date(timestamp).toISOString() });
      assert.equal(point.data.timestamp, timestamp);
      assert.equal(point.data.timezoneOffsetMinutes, 561 / 60);
      assert.equal(point.data.timeInfo.solarTerm, before ? '大寒' : '立春');
      assert.equal(point.data.seasonality.moonPhaseEvidence.utcTimestamp, timestamp);
      assert.match(point.prompt.text, /UTC\+00:09:21（Europe\/Paris）/);
      assert.match((await reprompt({ method: 'qimen', result: json(point), question: '巴黎旧时追问' })).prompt.text, /巴黎旧时追问/);
      const tampered = json(point);
      tampered.data.timezoneOffsetMinutes = 9;
      await assert.rejects(() => reprompt({ method: 'qimen', result: tampered, question: '追问' }), /不一致/);
    }
    const range = { start: '1900-06-15T00:50:37Z', end: '1900-06-15T00:50:42Z' };
    const result = await calculate('qimen', { qimen, range, currentTime, question: '奇门时局如何？' });
    const boundary = Date.parse('1900-06-15T00:50:39Z');
    assert.deepEqual(result.data.branches.map((branch: any) => branch.startTimestamp), [Date.parse(range.start), boundary]);
    for (const [index, branch] of result.data.branches.entries()) {
      const expected = getSolarDayHourPillars({ year: 1900, month: 6, day: 15, hour: index });
      assert.equal(branch.data.ganzhi.hour, expected.hour);
      assert.equal(branch.moonPhaseEvidence.start.utcTimestamp, branch.startTimestamp);
      assert.equal(branch.moonPhaseEvidence.end.utcTimestamp, branch.endTimestamp - 1000);
    }
    assert.match(result.prompt.text, /1900-06-15 01:00:00（UTC\+00:09:21/);
    assert.match((await reprompt({ method: 'qimen', result: json(result), question: '继续比较范围' })).prompt.text, /继续比较范围/);
    const forged = json(result);
    forged.data.branches[1].startTimestamp += 1000;
    await assert.rejects(() => reprompt({ method: 'qimen', result: forged, question: '追问' }), /不一致/);
  });

  test('人类图按完整巴黎历史偏移显示出生与设计时刻', async () => {
    const result = await calculate('human-design', {
      question: '人类图如何？',
      birth: { year: 1900, month: 6, day: 15, hour: 0, minute: 0, second: 0, latitude: 48.9, longitude: 2.4, timeZoneId: 'Europe/Paris' },
      referenceTime: '2025-01-01T00:00:00Z',
    });
    const { basis } = result.data;
    assert.equal(basis.natalUtcIso, '1900-06-14T23:50:39.000Z');
    assert.equal(basis.natalLocalIso, '1900-06-15T00:00:00.000+00:09:21');
    const designWall = new Date(Date.parse(basis.designUtcIso) + 561_000).toISOString().slice(0, -1);
    assert.equal(basis.designLocalIso, designWall + '+00:09:21');
    const old = json(result);
    assert.match((await reprompt({ method: 'human-design', result: json(result), question: '继续看人类图' })).prompt.text, /继续看人类图/);
    old.data.basis.designLocalIso = '1900-01-01T23:59:39.000+00:09';
    await assert.rejects(() => reprompt({ method: 'human-design', result: old, question: '追问' }), /不一致/);
  });

  test('Layer 1: 1582 改历前亚秒不提前进位，古代儒略闰日农历转外推格里历正确', () => {
    const preReform = getHistoricalBeijingDateTimeParts(Date.parse('1582-10-14T15:59:59.900Z'));
    assert.deepEqual(preReform, { year: 1582, month: 10, day: 4, hour: 23, minute: 59, second: 59 });

    assert.deepEqual(getSolarDateFromLunarDate(1500, 2, 1), { year: 1500, month: 3, day: 10 });
    assert.deepEqual(lunarToCivilDate(1500, 2, 1), { year: 1500, month: 3, day: 10 });
    assert.deepEqual(lunarToCivilDate(1500, 2, 2), { year: 1500, month: 3, day: 11 });

    const resolved = resolveBirthClock({
      year: 1500,
      month: 2,
      day: 2,
      hour: 12,
      minute: 0,
      second: 0,
      calendar: 'lunar',
      timezone: 8,
    });
    assert.equal(resolved.utcDateTime, '1500-03-11T04:00:00.000Z');
  });

  test('Layer 1: 公元 1 年元旦太乙与跨 0/9999 年节气边界完整扫描', async () => {
    const taiyiRes = await calculate('taiyi', {
      question: 'audit',
      taiyi: { scope: 'day', date: '0001-01-01T12:00:00+08:00' },
    });
    assert.ok(taiyiRes);

    const termNeg = getSolarTerm(-1, 1);
    const termZeroPrev = getSolarTerm(0, -1);
    assert.ok(getUtcSolarTermTimestamp(termNeg) < getUtcSolarTermTimestamp(termZeroPrev));

    const year9999Start = Date.parse('9999-12-31T13:14:52Z');
    const year9999End = Date.parse('9999-12-31T13:14:54Z');
    assert.notEqual(getSolarTermPillarsAt(year9999Start).month, getSolarTermPillarsAt(year9999End).month);
    const year9999Bounds = await divinationBoundaries(year9999Start, year9999End, {}, [0], [], 'utc');
    assert.ok(year9999Bounds.includes(Date.parse('9999-12-31T13:14:53Z')));

    const year0SolsticeStart = Date.parse('0000-12-20T18:27:00Z');
    const year0SolsticeEnd = Date.parse('0000-12-20T18:27:20Z');
    const year0Bounds = await divinationBoundaries(year0SolsticeStart, year0SolsticeEnd, {}, [0], [], 'utc');
    assert.ok(year0Bounds.length > 2);
  });

  test('Layer 1: getSolarTermTime 与 getUtcSolarTermTimestamp 秒级口径严格一致', () => {
    for (const [year, index] of [
      [2, 3],
      [4297, 5],
      [7778, 7],
    ] as const) {
      const term = getSolarTerm(year, index);
      assert.equal(beijingSolarTimeToUtcTimestamp(getSolarTermTime(term)), getUtcSolarTermTimestamp(term));
    }
  });

  test('Layer 1: 时区投影、夏令时真太阳时修正、世纪初跨日与提示词格式化一致', async () => {
    const iso = julianDayToLocalIso(2451545, 9.35);
    assert.equal(iso, '2000-01-01T12:09:00.000+00:09');

    const dstSolar = await calendarTool({
      calendar: {
        kind: 'true-solar',
        birth: { year: 1991, month: 7, day: 1, hour: 12, minute: 0, second: 0, timeZoneId: 'Asia/Shanghai' },
        longitude: 120,
      },
    });
    const dstResult = dstSolar.data.result as { timezone: number; correction: { totalCorrectionMinutes: number } };
    assert.equal(dstResult.timezone, 9);
    assert.ok(dstResult.correction.totalCorrectionMinutes < -60 && dstResult.correction.totalCorrectionMinutes > -65);

    const manualDst = resolveBirthClock({
      year: 1991,
      month: 7,
      day: 1,
      hour: 12,
      minute: 0,
      second: 0,
      timezone: 8,
      applyChinaDst: true,
    });
    assert.equal('civilTimezone' in manualDst ? manualDst.civilTimezone : undefined, 9);

    const year99Rollover = await calendarTool({
      calendar: {
        kind: 'true-solar',
        birth: { year: 99, month: 12, day: 31, hour: 23, minute: 30, second: 0, timezone: 0 },
        longitude: 179,
      },
    });
    assert.equal((year99Rollover.data.result as { dayChange: number }).dayChange, 1);

    const juneau = resolveCivilTime({ year: 1850, month: 1, day: 1, hour: 12, minute: 0, second: 0, timeZoneId: 'America/Juneau' });
    assert.equal(juneau.utcDateTime, '1849-12-31T20:57:41.000Z');
    const juneauDayStart = resolveCivilDayStart({ year: 1850, month: 1, day: 1, timeZoneId: 'America/Juneau' });
    assert.equal(juneauDayStart.localTime.day, 1);

    assert.equal(
      formatPromptInstant('2024-07-01T16:00:00Z', { timeZoneId: 'America/New_York', timezone: -5 }),
      '2024-07-01 12:00:00（America/New_York）',
    );
    assert.equal(
      formatPromptInstant('1991-07-01T03:00:00Z', { timeZoneId: 'Asia/Shanghai' }),
      '1991-07-01 12:00:00（Asia/Shanghai）',
    );
    assert.equal(
      formatPromptInstant('2024-07-01T03:00:00Z', { timeZoneId: 'Asia/Shanghai' }),
      '北京时间 2024-07-01 11:00:00',
    );

    const start = Date.parse('2024-06-01T00:00:00Z');
    const end = Date.parse('2024-06-01T02:00:00Z');
    const bounds = await divinationBoundaries(start, end, { timeStandard: 'civil', timezone: 5.500000001 });
    assert.ok(bounds.length >= 2);
  });

  test('Layer 1: 农历读取缓存、未来歧义日预警、贵人多日范围、分段边界及杂项查表校验', () => {
    const reader = createLunarDateReader();
    const jan1 = reader(SolarDay.fromYmd(1, 1, 1));
    assert.equal(jan1.signedMonth, 11);
    assert.equal(jan1.day, 18);

    assert.equal(lunarDateDiscrepancy({ year: 2089, month: 9, day: 4 }), lunar2089Warning);
    assert.equal(lunarDateDiscrepancy({ year: 2097, month: 9, day: 5 }), lunar2097Warning);

    const rangeStart = Date.parse('2024-06-20T00:00:00Z');
    const rangeEnd = Date.parse('2024-06-23T00:00:00Z');
    const settings = { dayNightMode: 'sunrise-sunset', latitude: 40, longitude: 0 } as const;
    const nobleman = noblemanDayNightRange(rangeStart, rangeEnd, settings);
    assert.deepEqual(nobleman.extraCuts?.map(t => new Date(t).getUTCHours()), [4, 19, 4, 19, 4, 19]);
    const sunrise = nobleman.extraCuts![0];
    const at = (t: number) => resolveNoblemanDayNight(t, '午', settings, nobleman.sunlight).dayNight;
    assert.equal(at(sunrise - 1000), '夜占');
    assert.equal(at(sunrise), '昼占');

    assert.deepEqual([...birthTimeSegments(60_000, 60_000, () => 8, (t) => ({ key: t }))], []);

    assert.throws(() => getNoonGregorianDaySixtyCycle(1500, 2, 29));
    const yinDefault = getWuxingStrengthProfile(['寅']);
    const yinEmptyOpts = getWuxingStrengthProfile(['寅'], {});
    assert.deepEqual(yinEmptyOpts.counts, yinDefault.counts);

    assert.equal(tianyiBranches('toString'), undefined);
    assert.equal(wenchangBranch('toString'), undefined);
    assert.equal(lookupMetaphysicsTerm('甲', { category: '八字' })?.term, '甲木');

    assert.throws(
      () => lunarToCivilDate(2024, 4, 1, true),
      (err: unknown) => err instanceof Error && err.name === 'DomainError' && (err as { status?: number }).status === 400,
    );
    assert.throws(
      () => getSolarDateFromLunarDate(2024, 1, 31),
      (err: unknown) => err instanceof Error && err.name === 'DomainError' && (err as { status?: number }).status === 400,
    );
    assert.throws(
      () => getSolarDateFromLunarDate(2024, 1, 1.5),
      (err: unknown) => err instanceof Error && err.name === 'DomainError' && (err as { status?: number }).status === 400,
    );
  });

  test('Layer 1: Codex 复核边界回归（DST 民用日交节、紫微晚子大限年、改历前奇门与非1986-1991上海时区）', async () => {
    const { resolveBaziPillarClock } = await import('../../src/systems/bazi/pillars');
    const { generateQimen } = await import('../../src/systems/qimen/chart');

    // 1. America/Cancun 1999-04-04 DST spring-forward civil-day solar term boundary
    const cancunMorning = await resolveBaziPillarClock(
      { year: 1999, month: 4, day: 4, clock: { kind: 'exact', hour: 0, minute: 44, second: 37 }, timeZoneId: 'America/Cancun' },
      { solarTermMode: 'civil-day' },
    );
    const cancunNoon = await resolveBaziPillarClock(
      { year: 1999, month: 4, day: 4, clock: { kind: 'exact', hour: 12, minute: 44, second: 37 }, timeZoneId: 'America/Cancun' },
      { solarTermMode: 'civil-day' },
    );
    assert.equal(cancunMorning.names.month, '丁卯');
    assert.equal(cancunNoon.names.month, '丁卯');

    // 2. ZiWei late-Zi crossing Lunar New Year shares the same decadal year span
    const zwLateZi = await calculate('ziwei', {
      question: '请看2026年大限',
      birth: { year: 2000, month: 2, day: 4, clock: { kind: 'exact', hour: 23, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: '2026-06-01T12:00:00+08:00',
    });
    const zwEarlyZi = await calculate('ziwei', {
      question: '请看2026年大限',
      birth: { year: 2000, month: 2, day: 5, clock: { kind: 'exact', hour: 0, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: '2026-06-01T12:00:00+08:00',
    });
    assert.match(zwLateZi.prompt.text, /北京2024-02-09 23:00:00～2034-02-18 23:00:00/);
    assert.match(zwEarlyZi.prompt.text, /北京2024-02-09 23:00:00～2034-02-18 23:00:00/);

    // 3. Pre-Gregorian Qimen preserves exact instant solar term across timezones and 1582 cutover
    const qm8 = generateQimen(new Date('1500-02-28T12:00:00Z'), 'zhuanpan', 'hour', 'maoshan', undefined, 480, undefined, { evidence: false, seasonality: false });
    const qm0 = generateQimen(new Date('1500-02-28T12:00:00Z'), 'zhuanpan', 'hour', 'maoshan', undefined, 0, undefined, { evidence: false, seasonality: false });
    assert.equal(qm8.juShu, qm0.juShu);
    assert.equal(qm8.timeInfo.actualSolarTerm ?? qm8.timeInfo.solarTerm, qm0.timeInfo.actualSolarTerm ?? qm0.timeInfo.solarTerm);
    const qm1582 = generateQimen(new Date('1582-10-08T12:00:00Z'), 'zhuanpan', 'hour', 'maoshan', undefined, 0, undefined, { evidence: false, seasonality: false });
    assert.equal(qm1582.juShu, 4);

    // 4. Asia/Shanghai outside 1986-1991 (e.g. 1945) preserves historical UTC+9 without DST rollback
    const sh1945 = await resolveBaziPillarClock({ year: 1945, month: 1, day: 15, clock: { kind: 'exact', hour: 23, minute: 30, second: 0 }, timeZoneId: 'Asia/Shanghai' });
    const fx1945 = await resolveBaziPillarClock({ year: 1945, month: 1, day: 15, clock: { kind: 'exact', hour: 23, minute: 30, second: 0 }, timezone: 9 });
    assert.equal(sh1945.resolved.utcDateTime, fx1945.resolved.utcDateTime);
    assert.deepEqual(sh1945.names, fx1945.names);
  });

  const warning = /香港天文台预测中相差一天/;
  const currentTime = '2057-09-27T00:00:00Z';
  const question = '比较情况';

  test('黄历按实际结果页标记受影响的日期，筛选和追问保留限制', async () => {
    const base = { question, currentTime, topic: 'travel', startDate: '2057-09-27', endDate: '2057-09-29' };
    const outside = await calculate('almanac', { ...base, page: { offset: 0, limit: 1 } });
    assert.doesNotMatch(outside.prompt.text, warning); assert.equal(outside.data.days[0].lunarDateWarning, undefined);
    const page = await calculate('almanac', { ...base, page: { offset: 1, limit: 2 } });
    assert.equal(page.data.days.length, 2);
    for (const day of page.data.days) assert.match(day.lunarDateWarning!, warning);
    assert.match(page.prompt.text, warning); assert.ok(page.summary.lines.some((line) => warning.test(line)));
    const saved = JSON.parse(JSON.stringify(page));
    const follow = await reprompt({ method: 'almanac', result: saved, question: '仅看后一天', prompt: { dates: ['2057-09-29'] } });
    assert.match(follow.prompt.text, warning); assert.match(follow.prompt.text, /2057-09-29 星期/);
    saved.data.days[0].lunarDateWarning = '伪造';
    await assert.rejects(() => reprompt({ method: 'almanac', result: saved, question }), /不一致/);
  });

  test('六爻范围跨当地午夜时，按每个分支的当地日期标记历法背景', async () => {
    for (const [timezoneOffsetMinutes, start, end] of [
      [480, '2057-09-27T15:30:00Z', '2057-09-27T16:30:00Z'],
      [-300, '2057-09-28T04:30:00Z', '2057-09-28T05:30:00Z'],
    ] as const) {
      const result = await calculate('liuyao', { question, currentTime, range: { start, end }, liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 8], timezoneOffsetMinutes } });
      const branches = result.data.branches;
      assert.ok(branches.length >= 2);
      assert.equal(branches[0].background.solar.day, 27); assert.equal(branches[0].background.lunarDateWarning, undefined);
      assert.equal(branches.at(-1)!.background.solar.day, 28); assert.match(branches.at(-1)!.background.lunarDateWarning!, warning);
      assert.match(result.prompt.text, warning); assert.ok(result.summary.lines.some((line) => warning.test(line)));
      const follow = await reprompt({ method: 'liuyao', result: JSON.parse(JSON.stringify(result)), question: '继续问' });
      assert.match(follow.prompt.text, warning);
    }
  });

  test('奇门单局和范围保留所用钟表日期的月相历表差异', async () => {
    const before = await calculate('qimen', { question, currentTime, divinationTime: '2057-09-27T04:00:00Z', qimen: { scope: 'hour' } });
    assert.doesNotMatch(before.prompt.text, warning);
    const after = await calculate('qimen', { question, currentTime, divinationTime: '2057-09-28T04:00:00Z', qimen: { scope: 'hour' } });
    assert.match(after.data.seasonality!.lunarDateWarning!, warning); assert.match(after.prompt.text, warning);
    for (const scope of ['hour', 'month', 'year'] as const) {
      const result = await calculate('qimen', { question, currentTime, range: { start: '2057-09-27T15:30:00Z', end: '2057-09-27T16:30:00Z' }, qimen: { scope } });
      assert.ok(result.data.branches.length >= 2, scope);
      assert.equal(result.data.branches[0].data.seasonality!.lunarDateWarning, undefined);
      assert.match(result.data.branches.at(-1)!.data.seasonality!.lunarDateWarning!, warning);
      assert.match(result.prompt.text, warning);
      const follow = await reprompt({ method: 'qimen', result: JSON.parse(JSON.stringify(result)), question: '继续问' });
      assert.match(follow.prompt.text, warning);
    }
    for (const [start, end, setting] of [
      ['2057-09-28T04:30:00Z', '2057-09-28T05:30:00Z', { scope: 'hour', timeStandard: 'civil', timezone: -5 }],
      ['2057-09-27T15:30:00Z', '2057-09-27T16:30:00Z', { scope: 'hour', timeStandard: 'true-solar', longitude: 120 }],
    ] as const) {
      const result = await calculate('qimen', { question, currentTime, range: { start, end }, qimen: setting });
      assert.ok(result.data.branches.length >= 2);
      assert.equal(result.data.branches[0].data.seasonality!.lunarDateWarning, undefined);
      assert.match(result.data.branches.at(-1)!.data.seasonality!.lunarDateWarning!, warning);
      assert.match(result.prompt.text, warning);
      assert.match((await reprompt({ method: 'qimen', result: JSON.parse(JSON.stringify(result)), question })).prompt.text, warning);
    }
  });

  test('奇门终身局按本命盘所用钟表日期提示，追问及出生范围候选复用同一提示', async () => {
    const birth = { year: 2057, month: 9, day: 27, hour: 23, minute: 59, second: 59, timezone: 8 };
    const range = { start: '2057-09-27T15:59:59Z', end: '2057-09-27T16:00:01Z' };
    const first = await calculate('qimen-lifetime', { question, currentTime, birth, birthRange: range });
    const next = await calculate('qimen-lifetime', { question, currentTime, birth, birthRange: { ...range, index: 1 } });
    assert.equal(first.data.baseChart.seasonality!.lunarDateWarning, undefined);
    assert.doesNotMatch(first.prompt.text, warning);
    assert.match(next.data.baseChart.seasonality!.lunarDateWarning!, warning);
    assert.match(next.prompt.text, warning);
    assert.ok(next.summary.lines.some((line) => warning.test(line)));
    const follow = await reprompt({ method: 'qimen-lifetime', result: JSON.parse(JSON.stringify(next)), question: '继续问', prompt: { scope: 'natal' } });
    assert.match(follow.prompt.text, warning);
    for (const [input, expected] of [
      [{ ...birth, day: 28, hour: 0, minute: 0, second: 0, timezone: -5 }, true],
      [{ ...birth, minute: 50, second: 0, timeStandard: 'true-solar', longitude: 120 }, false],
      [{ ...birth, minute: 59, second: 0, timeStandard: 'true-solar', longitude: 120 }, true],
      [{ ...birth, month: 10, day: 28, hour: 0, minute: 0, second: 0 }, false],
    ] as const) {
      const result = await calculate('qimen-lifetime', { question, currentTime, birth: input });
      assert.equal(warning.test(result.prompt.text), expected);
      assert.equal(result.summary.lines.some((line) => warning.test(line)), expected);
    }
  });

  test('黄历、六爻与奇门的 HTTP 和 MCP 返回相同的分歧提示', async () => {
    const send = workerPost('almanac,liuyao,qimen,qimen-lifetime');
    const cases = [
      ['almanac', { question, currentTime, topic: 'travel', startDate: '2057-09-28', endDate: '2057-09-28' }],
      ['liuyao', { question, currentTime, range: { start: '2057-09-27T15:30:00Z', end: '2057-09-27T16:30:00Z' }, liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] } }],
      ['qimen', { question, currentTime, range: { start: '2057-09-27T15:30:00Z', end: '2057-09-27T16:30:00Z' }, qimen: { scope: 'month' } }],
      ['qimen-lifetime', { question, currentTime, birth: { year: 2057, month: 9, day: 28, hour: 12, minute: 0, second: 0, timezone: 8 } }],
    ] as const;
    for (const [method, input] of cases) {
      const http = await send('/api/calculate', { method, input }); assert.equal(http.status, 200); const saved: any = await http.json();
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: method, arguments: input } });
      const body: any = await mcp.json();
      assert.deepEqual(body.result.structuredContent.data, saved.data);
      assert.match(body.result.structuredContent.prompt.text, warning);
      const follow = await send('/api/prompt', { method, result: saved, question: '继续问' });
      assert.equal(follow.status, 200); assert.match((await follow.json() as any).prompt.text, warning);
    }
  });
});

describe("chinese calendar and chart primitives", () => {
  const request = { question: '事务如何推进？', currentTime: '2024-02-10T04:00:00Z' };
  const iso = (timestamp: number) => new Date(timestamp).toISOString();

  test('真太阳钟表只应用经度与均时差，并分开子初时柱和午夜日柱', () => {
    const utc = Date.parse('2024-02-09T20:00:00Z');
    const clock = projectTrueSolarClock(utc, 60, -0.5);
    assert.deepEqual(clock, {
      clockTimestamp: Date.parse('2024-02-09T23:59:30Z'),
      year: 2024, month: 2, day: 9, hour: 23, minute: 59, second: 30,
    });
    assert.deepEqual(getTrueSolarDayHour(clock), { day: '甲辰', hour: '甲子' });
    assert.deepEqual(getTrueSolarDayHour(clock, '00:00'), { day: '癸卯', hour: '甲子' });
    assert.equal(projectTrueSolarClock(utc, 60, 0).day, 10);
  });

  test('六爻真太阳时的手工卦、范围干支和农历背景独立于民用时区', async () => {
    const start = request.currentTime, end = '2024-02-10T06:00:00Z';
    const settings = { method: 'manual', yaos: [6, 7, 8, 9, 7, 8], timeStandard: 'true-solar', longitude: 0 };
    const results = await Promise.all([480, 0].map(async (timezoneOffsetMinutes) => {
      const liuyao = { ...settings, timezoneOffsetMinutes };
      const single = await calculate('liuyao', { ...request, divinationTime: start, liuyao });
      const range = await calculate('liuyao', { ...request, range: { start, end }, liuyao });
      assert.equal(single.data.ganzhi.hour, '丙寅');
      assert.deepEqual(range.data.branches[0].data.ganzhi, single.data.ganzhi);
      assert.deepEqual(range.data.branches[0].data.yaoArray, single.data.yaoArray);
      assert.equal(range.data.branches[0].background.lunar.day, 1);
      assert.equal(range.data.branches.length, 2);
      return range.data.branches.map(({ startTimestamp, endTimestamp, background, data }: any) =>
        ({ startTimestamp, endTimestamp, background, ganzhi: data.ganzhi, yaos: data.yaoArray }));
    }));
    assert.deepEqual(results[0], results[1]);
  });

  test('连续 JD 在古代立春交节秒更新上下界和皇极月日序', () => {
    const term = SolarTerm.fromIndex(1500, 3);
    const boundary = Date.parse('1500-02-04T04:12:43Z');
    assert.equal(term.getJulianDay().getSolarTime().getDay(), 26);
    assert.equal(getUtcSolarTermTimestamp(term), boundary);
    for (const delta of [-1000, 0, 1000]) {
      const timestamp = boundary + delta;
      const { active, next } = getSolarTermBoundaries(timestamp);
      const chart = resolveCalendar(new Date(timestamp));
      assert.equal(active?.term.getName(), delta < 0 ? '大寒' : '立春');
      assert.equal(next?.term.getName(), delta < 0 ? '立春' : '雨水');
      assert.equal(chart.activeSolarTerm, active?.term.getName());
      if (delta >= 0) assert.equal(chart.actualDayInSolarTerm, 1);
    }
    assert.equal(getSolarTermBoundaries(boundary - 1000, 'jie').next?.utcTimestamp, boundary);
    assert.equal(getSolarTermBoundaries(boundary + 86_400_000).active?.utcTimestamp, boundary);
    assert.equal(resolveCalendar(new Date(boundary + 86_400_000)).actualDayInSolarTerm, 2);
  });

  test('太乙公元一年冬至的前秒、当秒和后秒共用二至起积', async () => {
    const boundary = Date.parse('0001-12-23T00:19:28Z');
    const charts = await Promise.all([-1000, 0, 1000].map(async (delta) =>
      (await calculate('taiyi', { ...request, taiyi: { scope: 'hour', date: iso(boundary + delta) } })).data.chart));
    assert.deepEqual(charts.map((chart) => [chart.yinYang, chart.hourDirectGate.solstice, chart.hourDirectGate.gate]), [
      ['阴遁', '夏至', '杜门'], ['阳遁', '冬至', '开门'], ['阳遁', '冬至', '开门'],
    ]);
    for (const chart of charts.slice(1)) {
      assert.equal(chart.hourDirectGate.startTimestamp, boundary);
      assert.equal(iso(chart.hourDirectGate.startUtcTimestamp), '0001-12-21T00:19:28.000Z');
      assert.equal(chart.hourDirectGate.accumulatedHours, 1);
    }
    const range = await calculate('taiyi', { ...request, taiyi: { scope: 'hour' },
      range: { start: iso(boundary - 1000), end: iso(boundary + 2000) } });
    assert.deepEqual(range.data.branches.map((branch: any) => [branch.startTimestamp, branch.chart.yinYang]),
      [[boundary - 1000, '阴遁'], [boundary, '阳遁']]);
  });

  test('中立农历读取保留闰月、年界和紫微兼容入口，梅花按农历年支取数', async () => {
    assert.equal(createZiweiLunarReader, createLunarDateReader);
    const read = createLunarDateReader();
    const dates = [[2023, 3, 22], [2023, 3, 23], [2023, 4, 20], [2024, 2, 9], [2024, 2, 10]] as const;
    assert.deepEqual(dates.map(([year, month, day]) => {
      const lunar = read(SolarDay.fromYmd(year, month, day));
      return [lunar.year, lunar.signedMonth, lunar.day, lunar.monthLength];
    }), [[2023, -2, 1, 29], [2023, -2, 2, 29], [2023, 3, 1, 29], [2023, 12, 30, 30], [2024, 1, 1, 29]]);
    const before = resolveTimeMethod({ year: '甲辰', month: '丙寅', day: '癸卯', hour: '戊午' }, SolarDay.fromYmd(2024, 2, 9));
    assert.equal(before.calculation.yearZhi, '卯');
    for (const [day, branch] of [[9, '卯'], [10, '辰']] as const) {
      const result = await calculate('meihua', { ...request, currentTime: `2024-02-${day.toString().padStart(2, '0')}T04:00:00Z` });
      assert.equal(result.data.calculation.yearZhi, branch);
    }
  });

  test('梅花数字和声音的安全整数边界逐项取余，保留精确求和留痕', () => {
    for (const value of [7, Number.MAX_SAFE_INTEGER - 12, Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER]) {
      for (const [index, branch] of [...'子丑寅卯辰巳午未申酉戌亥'].entries()) {
        const timeIndex = index + 1;
        const sum = BigInt(value) + BigInt(timeIndex);
        const number = resolveNumberMethod(value, branch);
        const sound = resolveSoundMethod(value, branch);
        assert.equal(number.lowerTrigramIndex, timeIndex % 8 || 8);
        assert.equal(sound.lowerTrigramIndex, Number(sum % 8n) || 8);
        for (const result of [number, sound]) {
          assert.equal(result.upperTrigramIndex, value % 8 || 8);
          assert.equal(result.movingYaoIndex, Number(sum % 6n) || 6);
          assert.equal(result.calculation.totalWithTimeExact ?? String(result.calculation.totalWithTime), sum.toString());
        }
      }
    }
  });

  test('奇门甲戌值使死门遇地盘同干转中五起暗己，否则从值使宫起布', () => {
    const chart = generateQimen(new Date('2024-01-01T12:00:00Z'));
    assert.equal(chart.isYangDun, true);
    assert.equal(chart.juShu, 1);
    assert.equal(chart.ganzhi.hour, '甲戌');
    assert.equal(chart.zhiShi, '死门');
    const gate = chart.jiuGongGe.find((palace) => palace.renPan.door === chart.zhiShi);
    assert.equal(gate?.gong, 2);
    assert.equal(gate?.diPan.stem, '己');
    assert.deepEqual(chart.jiuGongGe[4].anGan, { stem: '己', method: 'zhishi-fly' });
    assert.deepEqual(gate.anGan, { stem: '丙', method: 'zhishi-fly' });
    assert.equal(new Set(chart.jiuGongGe.map((palace) => palace.anGan.stem)).size, 9);
    for (const [method, center, flight, expected] of [
      ['zhuanpan', 'kun2', 'star-only', 2],
      ['zhuanpan', 'yang-gen8-yin-kun2', 'star-only', 8],
      ['feipan', 'kun2', 'all-fly', 5],
    ] as const) {
      const { zhiFu, zhiShi } = getZhiFuZhiShiByGanZhi('甲戌', { isYangDun: true, juShu: 4 }, center);
      const layout = arrangeJiuGongGe(true, 4, zhiFu, zhiShi, { hour: '甲戌' }, method, center, flight);
      assert.equal(layout[expected - 1].renPan.door, zhiShi);
      assert.equal(layout[expected - 1].anGan.stem, '己');
    }
    const yin = arrangeJiuGongGe(false, 3, '天芮', '死门', { hour: '甲戌' });
    assert.equal(yin[1].diPan.stem, '己');
    assert.equal(yin[4].anGan.stem, '己');
    assert.equal(yin[3].anGan.stem, '庚');
    assert.equal(yin[1].anGan.stem, '壬');
    assert.equal(yin[0].anGan.stem, '癸');
  });

  test('奇门建除与同盘立春和子初换日同步', () => {
    const snapshots = [
      ['2024-02-04T08:27:06Z', '乙丑', '戊戌', '收'],
      ['2024-02-04T08:27:07Z', '丙寅', '戊戌', '成'],
      ['2024-02-04T14:59:59Z', '丙寅', '戊戌', '成'],
      ['2024-02-04T15:00:00Z', '丙寅', '己亥', '收'],
    ];
    for (const [date, month, day, officer] of snapshots) {
      const chart = generateQimen(new Date(date));
      assert.deepEqual([chart.ganzhi.month, chart.ganzhi.day, chart.seasonality?.dayOfficer], [month, day, officer]);
    }
  });

  test('八字同一土行设置贯通日柱、根气、转化与神煞', async () => {
    const birth = { year: 2000, month: 1, day: 1, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } } as const;
    for (const [earthRule, dayStage, hiddenStage, blade] of [
      ['follow-fire', '帝旺', '临官', '午'], ['follow-water', '胎', '绝', '子'], ['independent', '帝旺', '帝旺', '午'],
    ] as const) {
      const chart = await calculateBaziPillars(birth, undefined, { earthRule });
      assert.equal(chart.pillars.day.ganZhi, '戊午');
      assert.equal(chart.pillars.day.lifeStage, dayStage);
      assert.equal(chart.strength.roots.find((root) => root.position === 'day' && root.stem === '己')?.stage, hiddenStage);
      assert.deepEqual([...new Set(chart.shensha.entries.filter((hit) => hit.name === '羊刃').map((hit) => hit.target))], [blade]);
    }
    const pillars = buildPillarFacts({ year: '戊寅', month: '癸巳', day: '戊午', hour: '壬申' }, 'follow-water');
    const strength = buildDayMasterStrength(pillars, '丙');
    assert.deepEqual(buildTransformation(pillars, strength)?.dayRoots, strength.roots);
    const shensha = calculateBaziShensha(pillars, undefined, undefined, { shenshaBaseMode: 'day-only', xueTangMode: 'stem-changsheng' });
    assert.deepEqual(shensha.entries.filter((hit) => hit.name === '学堂').map((hit) => hit.target), ['申']);
    assert.deepEqual(shensha.entries.filter((hit) => hit.name === '禄神').map((hit) => hit.target), ['巳']);
  });

  test('紫微生日换岁与春节换流年的交集独立标示流年及四化', async () => {
    const referenceTime = '2024-02-01T04:00:00Z';
    const result = await calculate('ziwei', { ...request, referenceTime, gender: 'male', includeTimeline: true,
      birth: { year: 1990, month: 6, day: 1, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
      rules: { ageDivide: 'birthday', horoscopeDivide: 'normal' } });
    const rows = result.data.reference.yearlyTimeline;
    const current = rows.filter((row: any) => row.isReferenceInterval);
    assert.deepEqual(current.map((row: any) => [row.age, row.solarYear, row.ganZhi]), [[34, 2023, '癸卯']]);
    const year35 = rows.filter((row: any) => row.age === 35);
    assert.deepEqual(year35.map((row: any) => [row.solarYear, row.ganZhi, row.mutagen]), [
      [2024, '甲辰', ['廉贞', '破军', '武曲', '太阳']], [2025, '乙巳', ['天机', '天梁', '紫微', '太阴']],
    ]);
    assert.deepEqual(year35.map((row: any) => [iso(row.startTimestamp), iso(row.endTimestamp), row.endExclusive]), [
      ['2024-05-31T16:00:00.000Z', '2025-01-28T15:00:00.000Z', true],
      ['2025-01-28T15:00:00.000Z', '2025-05-31T16:00:00.000Z', true],
    ]);
    assert.match(result.prompt.text, /2024年（虚岁35岁）甲辰/);
    assert.match(result.prompt.text, /2025年（虚岁35岁）乙巳/);
  });

  test('紫微立春换流年可在同一农历虚岁中切出交节秒', async () => {
    const boundary = Date.parse('2024-02-04T08:27:07Z');
    const base = { ...request, gender: 'male', includeTimeline: true,
      birth: { year: 1990, month: 6, day: 1, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
      rules: { ageDivide: 'normal', horoscopeDivide: 'exact' } };
    for (const delta of [-1000, 0]) {
      const { data } = await calculate('ziwei', { ...base, referenceTime: iso(boundary + delta) });
      const current = data.reference.yearlyTimeline.find((row: any) => row.isReferenceInterval);
      assert.equal(current.age, 34);
      assert.equal(current.ganZhi, delta < 0 ? '癸卯' : '甲辰');
      assert.equal(delta < 0 ? current.endTimestamp : current.startTimestamp, boundary);
    }
  });

  test('大六壬月德取德庆课天干，逐月表的巳落点单独注明', () => {
    const months = [...'寅卯辰巳午未申酉戌亥子丑'];
    for (const [index, month] of months.entries()) {
      const [fact, ...rest] = buildShenShaFacts(month, '子', '甲').filter((item) => item.name === '月德');
      assert.equal(rest.length, 0);
      assert.equal(fact.target, '丙甲壬庚'[index % 4]);
      assert.equal(fact.targetType, '天干');
      assert.deepEqual(fact.sources, ['《六壬大全》卷八“德庆课”月德诀']);
      assert.match(fact.rule, /卷一逐月表正月巳为地支读法/);
    }
  });

  test('梅花公开入口支持最大安全整数数字与声音起卦并保持证据完整与追问一致', async () => {
    for (const [subKey, payload] of [
      ['number', { number: Number.MAX_SAFE_INTEGER }],
      ['sound', { soundCount: Number.MAX_SAFE_INTEGER }],
    ] as const) {
      const res = await calculate('meihua', {
        question: '此事可行否？',
        divinationTime: '2024-02-10T04:00:00Z',
        meihua: { method: subKey, ...payload },
      });
      assert.equal(res.data.calculation.totalWithTime, undefined);
      assert.match(String(res.data.calculation.totalWithTimeExact), /^\d+$/);
      const followed = await reprompt({ method: 'meihua', question: '再确认一次', result: res });
      assert.match(followed.prompt.text, /取数/);
    }
  });

  test('奇门追问核验暗干存在且与盘面一致', async () => {
    const res = await calculate('qimen', {
      question: '明日出行如何？',
      divinationTime: '2024-01-01T12:00:00Z',
    });
    const legacySaved = {
      ...res,
      data: {
        ...res.data,
        jiuGongGe: res.data.jiuGongGe.map((palace: Record<string, unknown>) => {
          const { anGan: _anGan, ...rest } = palace;
          return rest;
        }),
      },
    };
    const ok = await reprompt({ method: 'qimen', question: '再问方位', result: res });
    await assert.rejects(reprompt({ method: 'qimen', question: '再问方位', result: legacySaved }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
    assert.match(ok.prompt.text, /甲戌/);
    const tampered = {
      ...res,
      data: {
        ...res.data,
        jiuGongGe: res.data.jiuGongGe.map((palace: Record<string, unknown>, idx: number) =>
          idx === 1 ? { ...palace, anGan: { stem: '戊', method: 'zhishi-fly' } } : palace,
        ),
      },
    };
    await assert.rejects(
      reprompt({ method: 'qimen', question: '篡改后', result: tampered }),
      /奇门盘面与起局时间和排盘设置不一致/,
    );
  });

  test('Layer 1 Hardening: parseWholeSecondIso 拦截亚毫秒截断并支持历史秒级偏移', () => {
    assert.ok(Number.isNaN(parseWholeSecondIso('2024-01-01T00:00:00.0001')));
    assert.ok(Number.isNaN(parseWholeSecondIso('2024-01-01T00:00:00.0001Z ')));
    assert.ok(Number.isFinite(parseWholeSecondIso('2024-01-01T00:00:00.000Z ')));
    assert.ok(Number.isFinite(parseWholeSecondIso('1880-01-01T12:00:00+00:09:21')));
  });

  test('Layer 1 Hardening: parseClockString 支持省略分的秒数表达并拦截越界时区', () => {
    assert.deepEqual(parseClockString('10点5秒'), { hour: 10, minute: 0, second: 5 });
    assert.deepEqual(parseClockString('10点5分3秒'), { hour: 10, minute: 5, second: 3 });
    assert.deepEqual(parseClockString('10点05'), { hour: 10, minute: 5 });
    assert.deepEqual(parseClockString('10点半'), { hour: 10, minute: 30 });
    assert.ok(Object.is(parseClockString('12:00-00:00')?.timezone, 0));
    assert.throws(() => parseClockString('12:00+20:00'), (e: unknown) => e instanceof DomainError);
  });

  test('Layer 1 Hardening: birth-shape-adapter 拒绝平铺与嵌套时钟冲突及无效出生串', () => {
    assert.throws(
      () => parseLooseBirth({ year: 1990, month: 5, day: 15, hour: 10, clock: { kind: 'exact', hour: 12 } }, {}, { kind: 'clock' }),
      (e: unknown) => e instanceof DomainError,
    );
    assert.throws(
      () => parseLooseBirth({ year: 1990, month: 5, day: 15, hour: 10, clock: 'unknown' }, {}, { kind: 'clock' }),
      (e: unknown) => e instanceof DomainError,
    );
    assert.throws(
      () => parseLooseBirth({ year: 1990, month: 5, day: 15, hour: 10, clock: { kind: 'exact', hour: 12, minute: 30 } }, {}, { kind: 'qimen' }),
      (e: unknown) => e instanceof DomainError,
    );
    assert.throws(
      () => mergeDualPersonBirth({ birth: 'not-a-date', name: '张三' }),
      (e: unknown) => e instanceof DomainError,
    );
  });

  test('Layer 1 Hardening: normalizeCoordinate 与 normalizeTimeZone 边界防护', () => {
    assert.ok(Object.is(normalizeCoordinate(-0, 'latitude'), 0));
    assert.deepEqual(normalizeTimeZone({ timeZoneId: 'Asia/Shanghai', disambiguationOffset: 99 }), { timeZoneId: 'Asia/Shanghai' });
    assert.ok(Object.is((normalizeTimeZone({ timezone: -0 }) as { timezone: number }).timezone, 0));
  });

  test('Layer 1 Hardening: solarNoons 支持超过 16 天的跨度且 root-finder 与月相边界安全', () => {
    const start = Date.UTC(2024, 0, 1);
    const end = Date.UTC(2024, 1, 1);
    const noons = solarNoons(start, end, 39.9, 116.4, 8);
    assert.ok(noons.length >= 30 && noons.length <= 32);

    assert.equal(bracketedRoot((x) => x, -Infinity, 1, 1e-3), null);
    assert.equal(bracketedRoot((x) => x, Number.NaN, 1, 1e-3), null);
    assert.equal(secantCandidate((x) => x, -1, 1, -1, 1, 0, 1e-3), undefined);

    assert.equal(eightMoonPhaseName(-30), '残月');
    assert.equal(eightMoonPhaseName(390), '蛾眉月');
    assert.throws(() => eightMoonPhaseName(Number.NaN));

    const readMoon = createAlmanacMoonPhaseReader();
    assert.throws(() => readMoon(Number.NaN), (e: unknown) => e instanceof DomainError);
  });

  test('divinationBoundaries 三年跨度不漏节气', async () => {
    const start = Date.UTC(2022, 0, 1);
    const end = Date.UTC(2025, 0, 1);
    const boundaries = await divinationBoundaries(start, end, { timeStandard: 'beijing' }, [0], []);
    assert.ok(boundaries.length >= 72);
  });

  test('时间尺度按 UTC 判断历史表起点，公元 50 年走历史多项式而不当作 1950 年', async () => {
    const scales = (year: number, timezone: number) => calendarTool({
      calendar: { kind: 'time-scales', time: { year, month: 1, day: 1, hour: 0, minute: 0, timezone } },
    });
    const year50 = (await scales(50, 0)).data.result;
    assert.equal(year50.kind, 'time-scales');
    assert.equal(year50.source, 'polynomial');
    assert.ok(year50.deltaTSeconds > 5000, `year 50 ΔT should be historical, got ${year50.deltaTSeconds}`);
    const before1899 = (await scales(1899, 8)).data.result;
    assert.equal(before1899.kind, 'time-scales');
    assert.equal(before1899.source, 'polynomial');
    const at1899 = (await scales(1899, 0)).data.result;
    assert.equal(at1899.kind, 'time-scales');
    assert.equal(at1899.source, 'usno-historical');
    assert.ok(Math.abs(before1899.deltaTSeconds - at1899.deltaTSeconds) < 0.1);
  });

  test('Layer 1 Hardening: location 支持自治州简写及异常 limit 防护', () => {
    const enshi = resolveLocationCoordinates('湖北省', '恩施');
    assert.ok(enshi && enshi.name.includes('恩施'));
    const results = searchLocations('北京', Number.NaN);
    assert.ok(results.length > 0);
  });

  test('Layer 1 Round 2: 历史历表边界、未知时间字符串与同层时区冲突防护', async () => {
    const beforeYear1 = createUtcTimestamp(0, 0, 1);
    assert.throws(() => getHistoricalBeijingSolarDayAt(beforeYear1), (e: unknown) => e instanceof DomainError);
    assert.throws(() => historicalBeijingLabelToUtcTimestamp(Date.UTC(1582, 9, 8)), (e: unknown) => e instanceof DomainError);
    assert.ok(Number.isFinite(historicalBeijingLabelToUtcTimestamp(beforeYear1)));

    assert.deepEqual(parseLooseDateTimeString('1990-05-15 未知'), { year: 1990, month: 5, day: 15 });
    assert.deepEqual(parseLooseDateTimeString('1990-05-15 unknown'), { year: 1990, month: 5, day: 15 });

    assert.throws(
      () => mergeDualPersonBirth({ year: 1990, month: 5, day: 15, hour: 12, timezone: -5, timeZoneId: 'Asia/Shanghai' }),
      (e: unknown) => e instanceof DomainError,
    );

    const bounds = await divinationBoundaries(
      Date.UTC(2024, 5, 1, 0, 0, 0) + 500,
      Date.UTC(2024, 5, 1, 4, 0, 0) + 500,
      { timeStandard: 'true-solar', longitude: 120 },
    );
    const innerBounds = bounds.slice(1, -1);
    assert.ok(innerBounds.every((b) => b % 1000 === 0));
  });

  test('Layer 2 Hardening: 地支暗合映射与判定准确', () => {
    assert.equal(ANHE_MAP['寅'], '丑');
    assert.equal(isAnhe('寅', '丑'), true);
    assert.equal(isAnhe('午', '亥'), true);
    assert.equal(isAnhe('卯', '申'), true);
    assert.equal(isAnhe('子', '午'), false);
    assert.throws(() => isAnhe('X', '丑'));
  });

  test('Layer 2 Hardening: tallyWuxing 拒绝非法干支而非静默忽略', () => {
    assert.throws(() => tallyWuxing(['XX']));
    assert.throws(() => tallyWuxing(['子午']));
    assert.throws(() => getWuxingStrengthProfile(['无效']));
    assert.deepEqual(tallyWuxing(['', '甲']), { 木: 1, 火: 0, 土: 0, 金: 0, 水: 0 });
  });

  test('Layer 2 Hardening: 贵人昼夜、驿马、术语原型链与未成年日期边界', () => {
    assert.throws(() => resolveNoblemanDayNight(Date.now(), '无效'));
    assert.throws(() => resolveNoblemanDayNight(Number.NaN, '午', { dayNightMode: 'sunrise-sunset' }));
    assert.throws(() => resolveNoblemanDayNight(Date.now(), '午', { dayNightMode: 'sunrise-sunset', latitude: 95 }));

    assert.throws(() => getYiMa('toString'));
    assert.equal(getYiMa('申'), '寅');

    assert.equal(lookupMetaphysicsTerm('toString'), undefined);
    assert.equal(lookupMetaphysicsTerm('constructor'), undefined);

    assert.equal(civilYmdFromIso('2024-99-99'), undefined);
    assert.equal(civilYmdFromIso('2023-02-29'), undefined);
    assert.deepEqual(civilYmdFromIso('2024-02-29'), { year: 2024, month: 2, day: 29 });
    assert.equal(computeExactAge({ year: 2010, month: 13, day: 40 }, { year: 2024, month: 5, day: 1 }), 14);
  });

  test('Layer 2 Hardening: 后天八卦九宫数与京房纳甲映射完整', () => {
    assert.equal(HOUTIAN_TRIGRAM_NUMBERS['坎'], 1);
    assert.equal(HOUTIAN_TRIGRAM_NUMBERS['离'], 9);
    assert.deepEqual(TRIGRAM_NAJIA_STEMS['乾'], ['甲', '壬']);
    assert.deepEqual(TRIGRAM_NAJIA_STEMS['坤'], ['乙', '癸']);
  });
});

describe("calendar tool", () => {
  const call = (calendar: unknown) => calculate('calendar', { question: '请说明结果', currentTime: '2025-01-01T00:00:00Z', calendar });

  test('单项和全年节气保留历表、独立核验及跨年冬至', async () => {
    for (const year of [1900, 1986, 2024, 2199]) {
      const annual: any = (await call({ kind: 'solar-term', year })).data.result;
      assert.equal(annual.terms.length, 24);
      assert.ok(annual.terms.every((term: any) => new Date(term.utcTimestamp + 8 * 3600_000).getUTCFullYear() === year));
      assert.equal(annual.terms.at(-1).name, '冬至');
    }
    const winter: any = (await call({ kind: 'solar-term', year: 2024, index: 0 })).data.result;
    assert.equal(winter.terms[0].utcDateTime.slice(0, 4), '2023');
    await call({ kind: 'solar-term', year: 2200, index: 3 });
    await assert.rejects(() => call({ kind: 'solar-term', year: 2200 }));
    await assert.rejects(() => call({ kind: 'solar-term', year: 2024, index: 24 }));
  });

  test('月相与四正事件支持独立样例与边界校验', async () => {
    const newMoon: any = (await call({ kind: 'moon-phase', at: '2024-04-08T18:21:00Z' })).data.result;
    assert.equal(newMoon.eightPhaseName, '新月');
    assert.ok(Math.abs(Date.parse(newMoon.previousPrincipalPhase.utcDateTime) - Date.parse('2024-04-08T18:21:00Z')) < 60_000);
    await assert.rejects(() => call({ kind: 'moon-phase', at: '2024-04-08T18:21:00.001Z' }));
  });

  test('时间尺度区分 UTC、近似 UT1 和近似 TT；夏令时歧义不猜测', async () => {
    const j2000: any = (await call({ kind: 'time-scales', time: { year: 2000, month: 1, day: 1, hour: 12, minute: 0, timezone: 0 } })).data.result;
    assert.equal(j2000.julianDayUtc, 2451545);
    assert.equal(j2000.ttMinusUtcSeconds, 64.184);
    assert.ok(Math.abs(j2000.deltaTSeconds - 63.829) < 0.001);
    assert.ok(Math.abs((j2000.approximateJulianDayUt1 - j2000.julianDayUtc) * 86400 - 0.355) < 0.001);
    assert.ok(Math.abs((j2000.approximateJulianDayTt - j2000.approximateJulianDayUt1) * 86400 - j2000.deltaTSeconds) < 0.0001);
    const local = { year: 2024, month: 11, day: 3, hour: 1, minute: 30, timeZoneId: 'America/New_York' };
    await assert.rejects(() => call({ kind: 'time-scales', time: local }), /歧义/);
    const a: any = (await call({ kind: 'time-scales', time: { ...local, timezone: -4 } })).data.result;
    const b: any = (await call({ kind: 'time-scales', time: { ...local, timezone: -5 } })).data.result;
    assert.equal(b.utcTimestamp - a.utcTimestamp, 3600_000);
    await assert.rejects(() => call({ kind: 'time-scales', time: { year: 2024, month: 3, day: 10, hour: 2, minute: 30, timeZoneId: 'America/New_York' } }), /不存在/);
    await assert.rejects(() => call({ kind: 'time-scales', time: { year: 2024, month: 1, day: 1, hour: 0, minute: 0 } }));
  });

  test('真太阳时使用真实 UTC 与用户经度，跨日、农历和历史时区明确', async () => {
    const birth = { year: 2024, month: 2, day: 10, hour: 0, minute: 5, timezone: 8 };
    const result: any = (await call({ kind: 'true-solar', birth, longitude: 75 })).data.result;
    assert.equal(result.utcDateTime, '2024-02-09T16:05:00.000Z');
    assert.equal(result.dayChange, -1); assert.equal(result.correction.longitudeCorrectionMinutes, -180);
    assert.equal(result.shichenIndex, 10);
    const lunar: any = (await call({ kind: 'true-solar', birth: { ...birth, month: 1, day: 1, calendar: 'lunar' }, longitude: 75 })).data.result;
    assert.equal(lunar.utcDateTime, result.utcDateTime); assert.equal(lunar.trueSolarDateTime, result.trueSolarDateTime);
    await assert.rejects(() => call({ kind: 'true-solar', birth, longitude: 181 }));
    await assert.rejects(() => call({ kind: 'true-solar', birth: { ...birth, leapMonth: true }, longitude: 75 }));
  });

  test('太阳光照保留正常日出日落、极昼极夜及民用日跨度', async () => {
    const time = { year: 2024, month: 6, day: 21, hour: 12, minute: 0, timezone: 0 };
    const normal: any = (await call({ kind: 'solar-illumination', time, latitude: 40, longitude: 0 })).data.result;
    assert.equal(normal.sunriseSunset.status, '正常交点');
    assert.deepEqual(normal.sunriseSunset.crossings.map((event: any) => event.direction), ['上行', '下行']);
    assert.equal(normal.window.endUtcMs - normal.window.startUtcMs, 86400_000);
    assert.equal(normal.daylight, true);
    assert.equal(normal.apparentSolarNoons.length, 1);
    assert.ok(normal.apparentSolarNoons[0].localDateTime.startsWith('2024-06-21T'));
    const polar: any = (await call({ kind: 'solar-illumination', time, latitude: 80, longitude: 0 })).data.result;
    assert.equal(polar.sunriseSunset.status, '全天高于阈值'); assert.equal(polar.daylight, true);
    const dark: any = (await call({ kind: 'solar-illumination', time: { ...time, month: 12 }, latitude: 80, longitude: 0 })).data.result;
    assert.equal(dark.sunriseSunset.status, '全天低于阈值'); assert.equal(dark.daylight, false);
    const dst: any = (await call({ kind: 'solar-illumination', time: { year: 2024, month: 11, day: 3, hour: 12, minute: 0, timeZoneId: 'America/New_York' }, latitude: 40.7, longitude: -74 })).data.result;
    assert.equal(dst.window.endUtcMs - dst.window.startUtcMs, 25 * 3600_000);
    const repeated: any = (await call({ kind: 'solar-illumination', time: { year: 1969, month: 9, day: 30, hour: 12, minute: 0, timezone: 11, timeZoneId: 'Pacific/Kwajalein' }, latitude: 8.7, longitude: 167.7 })).data.result;
    assert.equal(repeated.window.endUtcMs - repeated.window.startUtcMs, 47 * 3600_000);
    assert.deepEqual(repeated.apparentSolarNoons.map((event: any) => event.timezone), [11, -12]);
    assert.ok(repeated.apparentSolarNoons.every((event: any) => event.localDateTime.startsWith('1969-09-30T')));
  });

  test('六种结果均可追问并拒绝篡改，HTTP 与 MCP 共用入口', async () => {
    const cases = [{ kind: 'lunar-conversion', from: 'solar', year: 2057, month: 9, day: 28 },
      { kind: 'solar-term', year: 2024, index: 3 }, { kind: 'moon-phase', at: '2024-04-08T18:21:00Z' },
      { kind: 'time-scales', time: { year: 2000, month: 1, day: 1, hour: 12, minute: 0, timezone: 0 } },
      { kind: 'true-solar', birth: { year: 2024, month: 2, day: 10, hour: 8, minute: 0, timezone: 8 }, longitude: 116.4 },
      { kind: 'solar-illumination', time: { year: 2024, month: 6, day: 21, hour: 12, minute: 0, timezone: 0 }, latitude: 40, longitude: 0 }];
    for (const calendar of cases) {
      const saved: any = JSON.parse(JSON.stringify(await call(calendar)));
      assert.match((await reprompt({ method: 'calendar', result: saved, question: '继续说明' })).prompt.text, /继续说明/);
      saved.data.result.kind = '伪造';
      await assert.rejects(() => reprompt({ method: 'calendar', result: saved, question: '继续说明' }), /不一致/);
    }
    const send = workerPost('calendar');
    for (const calendar of cases) {
      const response = await send('/api/calculate', { method: 'calendar', input: { question: '问题', calendar } });
      assert.equal(response.status, 200); const saved = await response.json();
      assert.equal((await send('/api/prompt', { method: 'calendar', result: saved, question: '追问' })).status, 200);
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'calendar', arguments: { question: '问题', calendar } } });
      assert.equal((await mcp.json()).result.structuredContent.data.result.kind, calendar.kind);
    }
  });

  test('紫微按生辰换岁在跨午夜回拨日拆分早段与回拨间隙，参考虚岁与当前流年区间一致', async () => {
    const threshold = resolveCivilDateThreshold({ year: 2009, month: 11, day: 1, timeZoneId: 'America/St_Johns' });
    assert.deepEqual(
      threshold.earlyIntervals.map(({ startUtcMs, endUtcMs }) => [new Date(startUtcMs).toISOString(), new Date(endUtcMs).toISOString()]),
      [['2009-11-01T02:30:00.000Z', '2009-11-01T02:31:00.000Z']],
    );
    assert.deepEqual(
      threshold.rollbackGaps.map(({ startUtcMs, endUtcMs }) => [new Date(startUtcMs).toISOString(), new Date(endUtcMs).toISOString()]),
      [['2009-11-01T02:31:00.000Z', '2009-11-01T03:30:00.000Z']],
    );
    assert.equal(new Date(threshold.mainStartUtcMs).toISOString(), '2009-11-01T03:30:00.000Z');

    const birth = {
      year: 1986,
      month: 11,
      day: 1,
      clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 },
      timeZoneId: 'America/St_Johns',
    };

    for (const [referenceTime, expectedAge, expectedStart, expectedEnd] of [
      ['2009-11-01T02:30:30Z', 24, Date.parse('2009-11-01T02:30:00.000Z'), Date.parse('2009-11-01T02:31:00.000Z')],
      ['2009-11-01T03:00:00Z', 23, Date.parse('2009-11-01T02:31:00.000Z'), Date.parse('2009-11-01T03:30:00.000Z')],
      ['2009-11-01T03:30:30Z', 24, Date.parse('2009-11-01T03:30:00.000Z'), undefined],
    ] as const) {
      const res = await calculate('ziwei', {
        question: '检查回拨日生日换岁流年',
        gender: 'male',
        birth,
        referenceTime,
        includeTimeline: true,
        rules: { ageDivide: 'birthday' },
      });
      const ref = (res.data as {
        reference: {
          layers: { age: { nominalAge: number } };
          yearlyTimeline: Array<{
            age: number;
            startTimestamp: number;
            endTimestamp: number;
            isReferenceAge: boolean;
            isReferenceInterval: boolean;
          }>;
        };
      }).reference;

      assert.equal(ref.layers.age.nominalAge, expectedAge);
      const active = ref.yearlyTimeline.filter((item) => item.isReferenceInterval);
      assert.equal(active.length, 1);
      assert.equal(active[0]!.age, expectedAge);
      assert.equal(active[0]!.isReferenceAge, true);
      assert.equal(active[0]!.startTimestamp, expectedStart);
      if (expectedEnd !== undefined) assert.equal(active[0]!.endTimestamp, expectedEnd);

      if (referenceTime === '2009-11-01T02:30:30Z') {
        const resumed = await reprompt({
          method: 'ziwei',
          result: res,
          question: '确认首段生日区间的追问校验',
        });
        assert.ok(resumed.prompt.text.length > 0);
      }
    }
  });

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
});
