import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { generateQimen as generateV2Qimen, generateQimen } from '../../src/systems/qimen/chart';
import { getMonthQimenJuShu, getYearQimenJuShu } from '../../src/systems/qimen/year-month';
import {
  arrangeJiuGongGe,
  resolveZhiShiLandingPalace,
  getZhiFuZhiShiByGanZhi as newFuShi,
  checkSpecialHourConditions,
  getDunJiaStem,
} from '../../src/systems/qimen/layout';
import { analyzeQimenPatternRelations, getQimenPatternTags, buildPatternDetails, buildPalaceInsights } from '../../src/systems/qimen/patterns';
import { getStemRelations } from '../../src/systems/qimen/stem-relations';
import { getClassicPatterns } from '../../src/systems/qimen/classic-patterns';
import { detectQimenPatternCombos } from '../../src/systems/qimen/pattern-combos';
import { branchPalaces, hasTianPanStar, hasTianPanStem } from '../../src/systems/qimen/palace';
import { getQimenJuShu } from '../../src/systems/qimen/jushu';
import { buildQimenStarDoorStateSummary, getQimenActiveSpecialConditionText } from '../../src/systems/qimen/evidence';
import { getDivinationTime, getSolarTermName, getVoidBranches } from '../../src/systems/calendar';
import { SolarTerm, ChildLimit, China95ChildLimitProvider, SolarDay } from 'tyme4ts';
import { estimateYingQi } from '../../src/systems/qimen/ying-qi';
import { analyzeGanzhiInteractions } from '../../src/systems/qimen/interactions';
import { buildSeasonality } from '../../src/systems/qimen/seasonality';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import { PROMPT_CATALOG as catalog } from '../../src/prompt/prompt-catalog';
import worker from '../../src/worker';
import { createTimezoneOffsetReader } from '../../src/systems/shared/civil-time';
import { buildQimenTopicFocusBlock, resolveQimenFocusTopic } from '../../src/systems/qimen/topic-focus';
import { buildLifetimeFocusCrossRelations, filterLifetimeTopicsForQuestion } from '../../src/systems/qimen/lifetime/prompt-sections';
import { buildTopicCandidates, lifetimeTopics } from '../../src/systems/qimen/lifetime/markers';
import { type QimenData } from '../../src/systems/qimen/types';
import { calculateLifetime } from '../../src/systems/qimen/lifetime/chart';
import { computeQimen } from '../../src/systems/qimen/compute';
import { buildLifetimeStages, locateQimenLifetimeStage } from '../../src/systems/qimen/lifetime/stages';
import { buildDecadalLifetimeStages } from '../../src/systems/qimen/lifetime/decadal';
import { scanLifetimeDynamic } from '../../src/systems/qimen/lifetime/dynamic';

describe("qimen", () => {
  const currentTime = '2025-01-01T00:00:00Z';
  const input = { question: '工作如何', currentTime, qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' } };

  test('真太阳时跨交节、日界和年界时保留真实瞬时', async () => {
    const cases = [
      ['2024-02-04T08:30:00Z', 116.4], ['2024-02-04T08:20:00Z', 135],
      ['2024-06-20T14:55:00Z', 75], ['2024-12-31T15:50:00Z', 150],
      ['2025-01-01T15:10:00Z', 60], ['2025-06-21T02:00:00Z', 0],
    ] as const;
    for (const [instant, longitude] of cases) {
      const actual = new Date(instant), correction = trueSolarTime(actual, longitude), timestamp = correction.effectiveTimestamp;
      for (const scope of ['hour', 'day', 'month', 'year'] as const) for (const method of ['zhuanpan', 'feipan'] as const) {
        const juMethod = scope === 'hour' || scope === 'day' ? 'zhirun' as const : undefined;
        const corrected = new Date(timestamp);
        const chart = generateV2Qimen(corrected, method, scope, juMethod, actual);
        assert.equal(chart.timeInfo.solarTerm, getSolarTermName(actual.getTime()));
        assert.deepEqual([chart.ganzhi.year, chart.ganzhi.month], [getDivinationTime(actual).ganzhi.year, getDivinationTime(actual).ganzhi.month]);
      }
      const saved = JSON.parse(JSON.stringify(await calculate('qimen', { question: '工作', divinationTime: instant, qimen: { timeStandard: 'true-solar', longitude, method: 'feipan', juMethod: 'zhirun' } })));
      assert.equal(saved.data.timestamp, timestamp);
      assert.match(saved.prompt.text, /真太阳时/);
      assert.match((await reprompt({ method: 'qimen', result: saved, question: '追问' })).prompt.text, /追问/);
      for (const change of [
        (data: any) => { data.timeContext.longitude += 1; },
        (data: any) => { data.termReferenceTimestamp += 1000; },
        (data: any) => { data.timeContext.totalCorrectionMinutes += 1; },
      ]) {
        const altered = structuredClone(saved); change(altered.data);
        await assert.rejects(() => reprompt({ method: 'qimen', result: altered, question: '追问' }));
      }
    }
    await assert.rejects(() => calculate('qimen', { question: '问题', qimen: { timeStandard: 'true-solar' } }));
    await assert.rejects(() => calculate('qimen', { question: '问题', qimen: { timeStandard: 'beijing', longitude: 116 } }));
  });

  test('追问核对原始盘面，忽略缓存证据并拒绝被修改的盘面', async () => {
    const saved = JSON.parse(JSON.stringify(await calculate('qimen', input)));
    saved.data.evidenceAnalysis.palaceFacts[0].promptText = '伪造证据';
    const next = await reprompt({ method: 'qimen', result: saved, question: '追问', prompt: { topicId: 'career', subtopicId: 'job-change', schools: ['gongwei', 'geju'], includeClassics: true } });
    assert.doesNotMatch(next.prompt.text, /伪造证据/);
    assert.match(next.prompt.text, /工作变动/);
    assert.match(next.prompt.text, /多口径合参/);
    assert.match(next.prompt.text, /经典依据/);
    for (const mutate of [
      (d: any) => { d.jiuGongGe[0].renPan.door = '伪造门'; },
      (d: any) => { d.zhiFu = '伪造值符'; },
      (d: any) => { d.ganzhi.day = '甲子'; },
      (d: any) => { d.timestamp += 86400000; },
      (d: any) => { d.patternTags.push('伪造格局'); },
      (d: any) => { d.directions.goodDirections.push({ gong: 1, name: '伪造方位', direction: '北', use: '伪造', reasons: [] }); },
      (d: any) => { d.specialConditions.description = '伪造特殊条件'; },
    ]) {
      const altered = structuredClone(saved); mutate(altered.data);
      await assert.rejects(() => reprompt({ method: 'qimen', result: altered, question: '追问' }));
    }
    for (const topic of catalog.qimen.topicIds) {
      const subtopics = (catalog.qimen.subtopics as Record<string, { id: string; label: string }[]>)[topic] ?? [];
      for (const subtopic of subtopics) {
        const selected = await reprompt({ method: 'qimen', result: saved, question: '追问', prompt: { topicId: topic, subtopicId: subtopic.id } });
        assert.ok(selected.prompt.text.split('【解读选择】')[1].includes(subtopic.label), `${topic}/${subtopic.id}`);
      }
    }
  });

  test('Worker HTTP 和 MCP 计算及复用奇门盘面', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qimen' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const http = await send('/api/calculate', { method: 'qimen', input });
    assert.equal(http.status, 200);
    const saved = await http.json();
    const next = await send('/api/prompt', { method: 'qimen', result: saved, question: '追问' });
    assert.equal(next.status, 200);
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qimen', arguments: input } });
    assert.equal(mcp.status, 200);
    assert.equal((await mcp.json()).result.structuredContent.data.zhiFu, saved.data.zhiFu);
  });
  test('六十干支、九局和阴阳遁的转飞盘均有九个不同宫位', () => {
    const stems = '甲乙丙丁戊己庚辛壬癸', branches = '子丑寅卯辰巳午未申酉戌亥';
    for (let i = 0; i < 60; i++) for (let juShu = 1; juShu <= 9; juShu++) for (const isYangDun of [true, false]) {
      const hour = stems[i % 10] + branches[i % 12];
      const { zhiFu, zhiShi, xunShouPalace } = newFuShi(hour, { juShu, isYangDun });
      for (const method of ['zhuanpan', 'feipan'] as const) {
        const board = arrangeJiuGongGe(isYangDun, juShu, zhiFu, zhiShi, { hour }, method);
        assert.equal(board.length, 9);
        assert.deepEqual(board.map((palace) => palace.gong).sort(), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
        assert.ok(board.some((palace) => palace.tianPan.star === zhiFu || palace.tianPan.companionStar === zhiFu));
        assert.ok(board.some((palace) => palace.gong === resolveZhiShiLandingPalace(isYangDun, zhiShi, hour, xunShouPalace, method)));
      }
    }
    assert.throws(() => arrangeJiuGongGe(true, 0, '天蓬', '休门', { hour: '甲子' }));
  });

  test('奇门阴遁八局甲子时两种飞盘星门伏吟，乙丑时星门各随落宫飞移', () => {
    const ju = { isYangDun: false, juShu: 8 };
    const stars = ['天蓬', '天芮', '天冲', '天辅', '天禽', '天心', '天柱', '天任', '天英'];
    const doors = ['休门', '死门', '伤门', '杜门', '中门', '开门', '惊门', '生门', '景门'];
    for (const mode of ['star-only', 'all-fly'] as const) {
      const { zhiFu, zhiShi } = newFuShi('甲子', ju, 'kun2', mode);
      const board = arrangeJiuGongGe(false, 8, zhiFu, zhiShi, { hour: '甲子' }, 'feipan', 'kun2', mode);
      assert.deepEqual(board.map(({ tianPan }) => tianPan.star), stars);
      assert.deepEqual(board.map(({ renPan }) => renPan.door), mode === 'all-fly' ? doors : doors.with(4, ''));
      const tags = getQimenPatternTags({ zhiFu, zhiShi, zhiFuLandingPalace: 8, zhiShiLandingPalace: 8,
        jiuGongGe: board, activeGanForFind: '戊', activeGanLabel: '时干' });
      assert.ok(tags.includes('星伏吟') && tags.includes('门伏吟'));
    }
    const shifted = arrangeJiuGongGe(false, 8, '天任', '生门', { hour: '乙丑' }, 'feipan', 'kun2', 'all-fly');
    assert.deepEqual(shifted.map(({ tianPan }) => tianPan.star), [stars[8], ...stars.slice(0, 8)]);
    assert.deepEqual(shifted.map(({ renPan }) => renPan.door), [...doors.slice(1), doors[0]]);
  });

  test('奇门全飞盘中五取中门，三参数定值使仍可与旧排盘配合', async () => {
    const ju = { isYangDun: true, juShu: 4 };
    const { zhiFu, zhiShi } = newFuShi('甲戌', ju, 'kun2');
    assert.equal(zhiShi, '死门');
    const legacy = arrangeJiuGongGe(true, 4, zhiFu, zhiShi, { hour: '甲戌' }, 'feipan', 'kun2', 'all-fly');
    assert.equal(legacy[4].renPan.door, zhiShi);
    assert.equal(legacy[4].anGan.stem, '己');
    assert.equal(newFuShi('甲戌', ju, 'kun2', 'all-fly').zhiShi, '中门');

    const divinationTime = '2026-01-14T23:00:00+08:00';
    for (const centerPalace of ['kun2', 'yang-gen8-yin-kun2'] as const) {
      const result = await calculate('qimen', { ...input, divinationTime,
        qimen: { ...input.qimen, method: 'feipan', feipanMode: 'all-fly', centerPalace } });
      const { data, prompt } = result;
      assert.deepEqual([data.isYangDun, data.juShu, data.ganzhi.hour], [true, 5, '甲子']);
      assert.deepEqual([data.zhiShi, data.jiuGongGe[4].renPan.door, data.jiuGongGe[4].anGan?.stem], ['中门', '中门', '戊']);
      assert.ok(data.patternTags?.includes('门伏吟'));
      assert.match(prompt.text, /值使中门/u);
      const followed = await reprompt({ method: 'qimen', result: JSON.parse(JSON.stringify(result)), question: '追问' });
      assert.match(followed.prompt.text, /值使中门/u);
    }
    assert.equal(newFuShi('甲戌', ju, 'yang-gen8-yin-kun2').zhiShi, '生门');
  });

  test('奇门门迫的开门不计救应，同宫三奇仍可救应', () => {
    const chart = generateV2Qimen(new Date('2026-01-02T05:00:00+08:00'));
    assert.equal(chart.jiuGongGe[3].renPan.door, '开门');
    const rescue = () => analyzeQimenPatternRelations(chart).badRescuePalaces.find(({ gong }) => gong === 4);
    assert.deepEqual(rescue()?.badPatterns, ['门迫', '癸击刑']);
    assert.deepEqual(rescue()?.rescueFactors, []);
    assert.equal(rescue()?.hasRescue, false);

    chart.jiuGongGe[3].tianPan.stem = '乙';
    assert.deepEqual(rescue()?.rescueFactors, ['天盘乙奇']);
    assert.equal(rescue()?.hasRescue, true);
  });

  test('奇门旺衰摘要收录转盘寄星与全飞盘中五的天禽', async () => {
    const divinationTime = '2026-01-14T23:00:00+08:00';
    const rotating = generateV2Qimen(new Date(divinationTime));
    assert.match(buildQimenStarDoorStateSummary(rotating), /坤二宫［天芮\(相\)\/天禽\(相\)\//u);
    const { prompt } = await calculate('qimen', { ...input, divinationTime,
      qimen: { ...input.qimen, method: 'feipan', feipanMode: 'all-fly' } });
    assert.match(prompt.text, /中五宫［天禽\(相\)］/u);
  });

  test('奇门置闰法按主流满九日门槛：2015 大雪超神 8 天不置闰，2016 芒种超神 10 天闰芒种', async () => {
    const { getQimenJuShu } = await import('../../src/systems/qimen/jushu');
    const dec2015 = getQimenJuShu({ year: 2015, month: 12, day: 15, hour: 12, minute: 0, second: 0 }, 'zhirun');
    assert.equal(dec2015.isZhiRun, false);
    const jun2016 = getQimenJuShu({ year: 2016, month: 6, day: 12, hour: 12, minute: 0, second: 0 }, 'zhirun');
    assert.equal(jun2016.isZhiRun, true);
    assert.equal(jun2016.jieQi, '芒种');
  });

  describe('qimen civil', () => {
    const question = '事情如何推进？';
    const currentTime = '2025-01-01T00:00:00Z';

    test('公开地方时单盘支持固定偏移、IANA 时区及四种层级', async () => {
      const date = new Date('2024-05-15T12:30:00Z');
      for (const [timezone, timeZoneId] of [[-5, undefined], [5.75, undefined], [14, undefined], [-4, 'America/New_York']] as const) {
        for (const scope of ['hour', 'day', 'month', 'year'] as const) for (const method of ['zhuanpan', 'feipan'] as const) {
          const qimen = { scope, method, timeStandard: 'civil', ...(timeZoneId ? { timeZoneId } : { timezone }) };
          const result = await calculate('qimen', { question, currentTime, divinationTime: date.toISOString(), qimen });
          assert.equal(result.data.timezoneOffsetMinutes, timezone * 60);
          assert.match(result.prompt.text, /UTC[+-]\d{2}:\d{2}/);
          if (timeZoneId) assert.ok(result.prompt.text.includes(timeZoneId));
          const saved = JSON.parse(JSON.stringify(result));
          assert.match((await reprompt({ method: 'qimen', result: saved, question: '后续' })).prompt.text, /后续/);
          saved.data.timezoneOffsetMinutes++;
          await assert.rejects(() => reprompt({ method: 'qimen', result: saved, question: '后续' }), /不一致/);
        }
      }
    });

    test('地方时范围按换时、地方时辰及日界分段，逐秒保留实际四柱', async () => {
      const cases = [
        { start: '2024-11-03T05:00:00Z', end: '2024-11-03T07:00:00Z', timeZoneId: 'America/New_York', jump: '2024-11-03T06:00:00Z', before: -4, after: -5 },
        { start: '2024-03-10T06:00:00Z', end: '2024-03-10T08:00:00Z', timeZoneId: 'America/New_York', jump: '2024-03-10T07:00:00Z', before: -5, after: -4 },
        { start: '2024-04-06T14:00:00Z', end: '2024-04-06T16:00:00Z', timeZoneId: 'Australia/Lord_Howe', jump: '2024-04-06T15:00:00Z', before: 11, after: 10.5 },
        { start: '2011-12-30T09:00:00Z', end: '2011-12-30T11:00:00Z', timeZoneId: 'Pacific/Apia', jump: '2011-12-30T10:00:00Z', before: -10, after: 14 },
        { start: '2024-11-03T05:00:00Z', end: '2024-11-03T07:00:00Z', timezone: 5.75 },
      ];
      for (const item of cases) {
        const { start, end, timeZoneId, timezone, jump, before, after } = item;
        const qimen = { timeStandard: 'civil', ...(timeZoneId ? { timeZoneId } : { timezone }) };
        const result = await calculate('qimen', { question, currentTime, range: { start, end }, qimen });
        const data = result.data, startMs = Date.parse(start), endMs = Date.parse(end), readOffset = timeZoneId ? createTimezoneOffsetReader(timeZoneId) : () => timezone!;
        assert.equal(data.source.startTimestamp, startMs); assert.equal(data.source.endTimestamp, endMs);
        assert.match(result.prompt.text, /地方民用时/);
        if (jump) {
          const boundary = Date.parse(jump);
          assert.equal(readOffset(boundary - 1000), before); assert.equal(readOffset(boundary), after);
          assert.ok(data.branches.some((branch: any) => branch.startTimestamp === boundary), `${timeZoneId} 换时须分段`);
        }
        for (const branch of data.branches) {
          const single = await calculate('qimen', { question, currentTime, divinationTime: new Date(branch.startTimestamp).toISOString(), qimen });
          const { pointSnapshotTime: _pointSnapshotTime, ...singleData } = single.data as Record<string, unknown>;
          assert.deepEqual(branch.data, singleData);
          assert.equal(branch.moonPhaseEvidence.start.utcTimestamp, branch.startTimestamp);
          assert.equal(branch.moonPhaseEvidence.end.utcTimestamp, branch.endTimestamp - 1000);
        }
        for (let timestamp = startMs; timestamp < endMs; timestamp += 1000) {
          const branch = data.branches.find((item: any) => item.startTimestamp <= timestamp && timestamp < item.endTimestamp);
          assert.ok(branch, `${timeZoneId ?? timezone}/${timestamp}`);
          const offset = readOffset(timestamp), local = getDivinationTime(new Date(timestamp), offset * 60).ganzhi, reference = getDivinationTime(new Date(timestamp)).ganzhi;
          assert.equal(branch.data.timezoneOffsetMinutes, offset * 60);
          assert.deepEqual(branch.data.ganzhi, { ...local, year: reference.year, month: reference.month }, `${timeZoneId ?? timezone}/${timestamp}`);
        }
        const saved = JSON.parse(JSON.stringify(result));
        assert.match((await reprompt({ method: 'qimen', result: saved, question: '继续问' })).prompt.text, /继续问/);
        saved.data.input.qimen.timeStandard = 'beijing';
        await assert.rejects(() => reprompt({ method: 'qimen', result: saved, question: '继续问' }));
      }
    });

    test('不完整或冲突的时区参数明确拒绝', async () => {
      const minuteOffset = await calculate('qimen', { question, currentTime, qimen: { timeStandard: 'civil', timezone: 4 + 1 / 60 } });
      assert.equal(minuteOffset.data.timezoneOffsetMinutes, 241);
      assert.match(minuteOffset.prompt.text, /UTC\+04:01/);
      assert.match((await reprompt({ method: 'qimen', result: JSON.parse(JSON.stringify(minuteOffset)), question: '后续' })).prompt.text, /后续/);
      for (const qimen of [
        { timeStandard: 'civil' }, { timeStandard: 'civil', timezone: 8, timeZoneId: 'Asia/Shanghai' },
        { timeStandard: 'civil', timezone: 8.001 }, { timeStandard: 'civil', timezone: 15 }, { timeStandard: 'civil', timeZoneId: 'Not/AZone' },
        { timeStandard: 'beijing', timezone: 8 }, { timeStandard: 'true-solar', longitude: 116.4, timezone: 8 },
        { timeStandard: 'civil', timezone: 8, longitude: 116.4 },
      ]) await assert.rejects(() => calculate('qimen', { question, currentTime, qimen }));
    });

    test('Worker HTTP 与 MCP 地方时范围一致并可追问', async () => {
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qimen' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const input = { question, currentTime, range: { start: '2024-11-03T05:59:58Z', end: '2024-11-03T06:00:02Z' }, qimen: { timeStandard: 'civil', timeZoneId: 'America/New_York' } };
      const response = await send('/api/calculate', { method: 'qimen', input }); assert.equal(response.status, 200); const saved = await response.json();
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qimen', arguments: input } });
      assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
      assert.equal((await send('/api/prompt', { method: 'qimen', result: saved, question: '追问' })).status, 200);
    });
  });

  function check(date: Date, offset: number, zone?: string) {
    for (const method of ['zhuanpan', 'feipan'] as const) for (const ju of ['chaibu', 'zhirun'] as const) {
      const chart = generateQimen(date, method, 'hour', ju, undefined, offset, zone);
      const local = getDivinationTime(date, offset).ganzhi, beijing = getDivinationTime(date).ganzhi;
      assert.deepEqual(chart.ganzhi, { ...local, year: beijing.year, month: beijing.month });
      assert.equal(chart.timezoneOffsetMinutes, offset);
    }
  }

  test('不同固定时区的日时和盘面口径一致', () => {
    for (const offset of [-720, -300, 0, 345, 480, 840]) for (let month = 0; month < 12; month++) {
      check(new Date(Date.UTC(2024, month, 15, month * 2, 30)), offset);
    }
  });

  test('跨交节、地方午夜及 IANA 历史夏令时保留正确日界', () => {
    for (const index of [1, 3, 11, 12, 23]) {
      const term = SolarTerm.fromIndex(2024, index).getJulianDay().getSolarTime();
      const instant = Date.UTC(term.getYear(), term.getMonth() - 1, term.getDay(), term.getHour() - 8, term.getMinute(), term.getSecond());
      for (const delta of [-1000, 0, 1000]) for (const [offset, zone] of [[-300, 'America/New_York'], [840, 'Pacific/Kiritimati'], [480, 'Asia/Shanghai']] as const) {
        const actualOffset = zone === 'America/New_York' && index >= 11 && index <= 12 ? -240 : offset;
        check(new Date(instant + delta), actualOffset, zone);
      }
    }
    for (const instant of ['2024-03-10T06:59:59Z', '2024-03-10T07:00:00Z', '2024-11-03T05:59:59Z', '2024-11-03T06:00:00Z']) {
      const date = new Date(instant), offset = instant === '2024-03-10T06:59:59Z' || instant === '2024-11-03T06:00:00Z' ? -300 : -240;
      check(date, offset, 'America/New_York');
    }
  });

  describe('qimen evidence simplification', () => {
    const currentTime = '2025-01-01T00:00:00Z';
    const range = { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' };

    function checkEvidence(chart: any) {
      const evidence = chart.evidenceAnalysis;
      assert.ok(evidence);
      for (const removed of ['evidence', 'promptText', 'calculationSteps', 'calculationFacts', 'calculationChain', 'ruleSources', 'counterEvidence', 'timingConditions', 'directionConditions', 'summaryFact', 'limitationFacts']) assert.equal(removed in evidence, false, removed);
      for (const field of ['calculationEvidenceFacts', 'ruleSourceFacts', 'palaceFacts', 'candidates', 'patternFacts', 'counterEvidenceFacts', 'timingFacts', 'directionFacts', 'limitations']) {
        assert.ok(Array.isArray(evidence[field]), field);
      }
      assert.equal(evidence.palaceFacts.length, 9);
      assert.ok(evidence.calculationEvidenceFacts.length > 0);
      assert.equal(evidence.limitations.length, 6);
      assert.ok(evidence.limitations.some((item: string) => item.includes('用神')));
      assert.ok(evidence.limitations.some((item: string) => item.includes('应期')));
    }

    test('四种奇门层级保留结构化证据与适用的节令提示词，原盘可追问', async () => {
      for (const scope of ['hour', 'day', 'month', 'year'] as const) for (const method of ['zhuanpan', 'feipan'] as const) {
        const saved = JSON.parse(JSON.stringify(await calculate('qimen', { question: '原问题', currentTime, qimen: { scope, method } })));
        checkEvidence(saved.data);
        if (scope === 'hour' || scope === 'day') {
          assert.match(saved.prompt.text, /【节令背景】/);
          assert.ok(saved.prompt.text.includes(`月相${saved.data.seasonality.lunarPhaseDetail || saved.data.seasonality.lunarPhase}`));
        } else assert.doesNotMatch(saved.prompt.text, /【节令背景】/);
        const next = await reprompt({ method: 'qimen', result: saved, question: '原问题', currentTime });
        assert.equal(next.prompt.text, saved.prompt.text, `${scope}/${method}`);
      }
    });

    test('范围分支与终身局保留证据，不重复旧通用提示词', async () => {
      const ranged = JSON.parse(JSON.stringify(await calculate('qimen', { question: '原问题', currentTime, range, qimen: { scope: 'hour' } })));
      for (const branch of ranged.data.branches) checkEvidence(branch.data);
      assert.equal((await reprompt({ method: 'qimen', result: ranged, question: '原问题', currentTime })).prompt.text, ranged.prompt.text);
      const lifetime = JSON.parse(JSON.stringify(await calculate('qimen-lifetime', { question: '原问题', currentTime, birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 } })));
      checkEvidence(lifetime.data.baseChart);
      assert.equal((await reprompt({ method: 'qimen-lifetime', result: lifetime, question: '原问题', currentTime })).prompt.text, lifetime.prompt.text);
    });
  });

  const NOW = '2026-05-15T04:00:00Z';
  const HOME_STAR_BY_GONG: Record<number, string> = {
    1: '天蓬', 2: '天芮', 3: '天冲', 4: '天辅', 5: '天禽', 6: '天心', 7: '天柱', 8: '天任', 9: '天英',
  };
  const ZANGFU_BY_ELEMENT: Record<string, string> = {
    木: '肝胆筋脉倾向', 火: '心血目神倾向', 土: '脾胃消化倾向', 金: '肺呼吸皮毛倾向', 水: '肾泌尿耳骨倾向',
  };

  function extractSection(text: string, header: string): string {
    const start = text.indexOf(header);
    assert.ok(start >= 0, `缺少区块 ${header}`);
    const rest = text.slice(start);
    const next = rest.indexOf('\n\n【', header.length);
    return next >= 0 ? rest.slice(0, next) : rest;
  }

  test('奇门事业、健康和失物专轴紧邻事项用神落宫并限制行数', async () => {
    const cases: ReadonlyArray<readonly [string, string, string]> = [
      ['shiye', '明年能升职加薪吗？', '事业职场'],
      ['guaishen', '最近总是失眠头晕健康状况如何？', '健康调养'],
      ['lost', '昨天钱包丢了还能找回来吗？', '失物寻觅'],
    ];

    for (const [topic, question, label] of cases) {
      assert.equal(resolveQimenFocusTopic(question), topic, `题型识别偏差: ${question}`);
      const res = await calculate('qimen', { question, divinationTime: NOW, currentTime: NOW });
      const block = extractSection(res.prompt.text, '【奇门专轴用神生克】');
      const lines = block.split('\n');
      assert.ok(lines.length >= 2 && lines.length <= 4, `${topic} 行数超预算: ${lines.length}`);
      assert.ok(block.includes(`专轴[${label}]`), `${topic} 缺少专轴标签 ${label}`);
      const idxMatter = res.prompt.text.indexOf('【事项用神落宫】');
      const idxTopic = res.prompt.text.indexOf('【奇门专轴用神生克】');
      assert.ok(idxMatter >= 0 && idxTopic > idxMatter, `${topic} 应紧跟事项用神落宫`);
    }
  });

  test('通用问题与空问题零开销零输出；非时家层级不误泄时干', async () => {
    const baseChart = generateQimen(new Date(NOW));
    for (const q of ['', '   ', '问题', '原问题', '追问', '最近整体运势如何', '整体形势如何？']) {
      assert.equal(resolveQimenFocusTopic(q), null, `应识别为通用问句: ${q}`);
      assert.equal(buildQimenTopicFocusBlock(baseChart, q), '', `通用问句应零输出: ${q}`);
    }

    const genericRes = await calculate('qimen', { question: '最近整体运势如何', divinationTime: NOW, currentTime: NOW });
    assert.doesNotMatch(genericRes.prompt.text, /【奇门专轴用神生克】/);

    for (const scope of ['day', 'month', 'year'] as const) {
      const res = await calculate('qimen', { question: '昨天钱包丢了还能找回来吗？', divinationTime: NOW, currentTime: NOW, qimen: { scope } });
      const block = extractSection(res.prompt.text, '【奇门专轴用神生克】');
      assert.doesNotMatch(block, /时干/, `${scope} 层级不应把时干作主干`);
    }
  });

  test('专轴真盘核验：诉讼天乙口径、生门/戊/日干三角与戊刑墓、健康天芮天心脏腑与医疗边界', async () => {
    // 1. 诉讼天乙：值符落宫地盘原始星今所临天盘宫
    const lit = await calculate('qimen', {
      question: '这起合同违约官司打官司找律师维权能赢吗？',
      divinationTime: NOW,
      currentTime: NOW,
    });
    const litData = lit.data as QimenData;
    const fuPalace = litData.jiuGongGe.find((p) => p.gong !== 5 && hasTianPanStar(p, litData.zhiFu))!;
    const homeStar = HOME_STAR_BY_GONG[fuPalace.gong];
    const tianYiPalace = litData.jiuGongGe.find((p) => p.gong !== 5 && hasTianPanStar(p, homeStar))!;
    const litBlock = extractSection(lit.prompt.text, '【奇门专轴用神生克】');
    assert.ok(litBlock.includes(`天乙(被告·${homeStar}·值符落宫地盘原星今临天盘)`), litBlock);
    assert.ok(litBlock.includes(tianYiPalace.name.replace(/宫$/u, '')), litBlock);
    assert.match(litBlock, /开门\(法官\)/);
    assert.match(litBlock, /惊\([^)]+\)\/景\([^)]+\)\/白虎\([^)]+\)/);

    // 2. 财富：生门 ↔ 甲子戊 ↔ 日干三角 + 戊宫刑/墓/空核查
    const wealth = await calculate('qimen', {
      question: '这笔投资能赚钱回本吗？',
      divinationTime: NOW,
      currentTime: NOW,
    });
    const wData = wealth.data as QimenData;
    const shengP = wData.jiuGongGe.find((p) => p.gong !== 5 && p.renPan.door === '生门')!;
    const wuP = wData.jiuGongGe.find((p) => p.gong !== 5 && hasTianPanStem(p, '戊'))!;
    const dStem = wData.ganzhi.day[0] === '甲' ? getDunJiaStem(wData.ganzhi.day) : wData.ganzhi.day[0];
    const dayP = wData.jiuGongGe.find((p) => p.gong !== 5 && hasTianPanStem(p, dStem))!;
    const wBlock = extractSection(wealth.prompt.text, '【奇门专轴用神生克】');
    assert.ok(wBlock.includes(`生门(利润)[${shengP.name.replace(/宫$/u, '')}`));
    assert.ok(wBlock.includes(`戊(本金)[${wuP.name.replace(/宫$/u, '')}`));
    assert.ok(wBlock.includes(`日干[${dayP.name.replace(/宫$/u, '')}`));

    // 验证戊落震3击刑、落乾6入墓场景
    const wuXingChart = structuredClone(wData);
    for (const p of wuXingChart.jiuGongGe) {
      if (p.gong === 3) { p.tianPan.stem = '戊'; p.tianPan.companionStem = undefined; }
      else if (hasTianPanStem(p, '戊')) { p.tianPan.stem = '己'; p.tianPan.companionStem = undefined; }
    }
    assert.match(buildQimenTopicFocusBlock(wuXingChart, '投资能赚钱吗？', { compact: true }), /戊击刑\(震3\)/);
    const wuMuChart = structuredClone(wData);
    for (const p of wuMuChart.jiuGongGe) {
      if (p.gong === 6) { p.tianPan.stem = '戊'; p.tianPan.companionStem = undefined; }
      else if (hasTianPanStem(p, '戊')) { p.tianPan.stem = '己'; p.tianPan.companionStem = undefined; }
    }
    assert.match(buildQimenTopicFocusBlock(wuMuChart, '投资能赚钱吗？', { compact: true }), /戊入墓\(乾6\)/);

    // 3. 健康：天芮(五行脏腑倾向) vs 天心 & 乙奇 + 死伤门 + 绝不做医疗诊断
    const health = await calculate('qimen', {
      question: '最近身体亚健康失眠怎么调理？',
      divinationTime: NOW,
      currentTime: NOW,
      prompt: { includeClassics: true },
    });
    const hData = health.data as QimenData;
    const ruiP = hData.jiuGongGe.find((p) => p.gong !== 5 && hasTianPanStar(p, '天芮'))!;
    const xinP = hData.jiuGongGe.find((p) => p.gong !== 5 && hasTianPanStar(p, '天心'))!;
    const hBlock = extractSection(health.prompt.text, '【奇门专轴用神生克】');
    assert.ok(hBlock.includes(ZANGFU_BY_ELEMENT[ruiP.element]), hBlock);
    assert.ok(hBlock.includes(`天心(医)[${xinP.name}`), hBlock);
    assert.match(hBlock, /死门\([^)]+\)\/伤门\([^)]+\)/);
    assert.match(hBlock, /不做医疗诊断/);
  });

  test('qimen-lifetime 事业筛选修复（shiye->career）与焦点主宫四害/内外盘标记', async () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 };
    const chart = generateQimen(new Date('1990-05-15T06:30:00Z'));
    const allTopics = buildTopicCandidates(chart, 'male');

    // “投简历/转行/被裁员”未在 TOPIC_KEYWORD_RULES 中，依赖 INFERRED_TO_LIFETIME_TOPIC['shiye'] === 'career'
    const filteredCareer = filterLifetimeTopicsForQuestion(allTopics, '最近投简历转行防被裁员怎么选？');
    assert.deepEqual(filteredCareer.map((t) => t.topic), ['career']);

    const filteredHouse = filterLifetimeTopicsForQuestion(allTopics, '近期租房装修看房子需要注意什么？');
    assert.ok(filteredHouse.some((t) => t.topic === 'relocation'));

    const filteredFamily = filterLifetimeTopicsForQuestion(allTopics, '最近亲戚关系怎么看？');
    assert.ok(filteredFamily.some((t) => t.topic === 'family'));

    const filteredSocial = filterLifetimeTopicsForQuestion(allTopics, '最近朋友闺蜜关系如何？');
    assert.ok(filteredSocial.some((t) => t.topic === 'partnership'));

    // buildLifetimeFocusCrossRelations 含焦点主宫内外盘/四害标记且保持 1 行
    const focusRels = buildLifetimeFocusCrossRelations(chart, filteredCareer, []);
    assert.equal(focusRels.length, 1);
    assert.match(focusRels[0], /(?:内盘|外盘)/);

    const lifetime = await calculate('qimen-lifetime', {
      birth,
      gender: 'male',
      stagePolicy: { model: 'decadalGanzhi' },
      question: '最近投简历转行合适吗？',
      currentTime: NOW,
    });
    const topicSec = extractSection(lifetime.prompt.text, '【人生主题候选宫】');
    assert.match(topicSec, /^事业官禄：/m);
    assert.doesNotMatch(topicSec, /^婚恋配偶：/m);
    const relSec = extractSection(lifetime.prompt.text, '【格局叠加与吉凶制衡关系】');
    assert.match(relSec, /候选宫生克：[^\n]*(?:内盘|外盘)/);
  });

  test('promptForQimen reprompt 快照一致，且追问可动态切换专轴', async () => {
    for (const question of ['这笔投资能赚钱回本吗？', '请律师打官司维权能赢吗？', '最近身体总是失眠健康如何？']) {
      const res = await calculate('qimen', { question, divinationTime: NOW, currentTime: NOW });
      const saved = JSON.parse(JSON.stringify(res));
      const same = await reprompt({ method: 'qimen', result: saved, question, currentTime: NOW });
      assert.equal(same.prompt.text, res.prompt.text, `reprompt 应与原 prompt 完全一致: ${question}`);
    }

    const initial = await calculate('qimen', { question: '最近整体运势如何', divinationTime: NOW, currentTime: NOW });
    assert.doesNotMatch(initial.prompt.text, /【奇门专轴用神生克】/);
    const switched = await reprompt({
      method: 'qimen',
      result: JSON.parse(JSON.stringify(initial)),
      question: '我到底能不能买房置业？',
      currentTime: NOW,
    });
    assert.match(switched.prompt.text, /【奇门专轴用神生克】\n- 专轴\[置业阳宅\]/);
  });
});

describe("qimen lifetime chart", () => {
  test('本命时局与出生资料、主题宫和四种阶段模型组合', async () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 };
    for (const model of ['pillarFourLimits', 'palaceWalk', 'fushiAlternating', 'decadalGanzhi'] as const) {
      const result = await calculateLifetime({ birth, gender: 'male', stagePolicy: { model }, topics: ['career', 'marriage'] });
      assert.equal(result.baseChart.ganzhi.year, '庚午');
      assert.equal(result.basis.birthTimestamp, Date.parse('1990-05-15T06:30:00Z'));
      assert.deepEqual(result.topicCandidates.map((t) => t.topic), ['career', 'marriage']);
      assert.ok(result.personalMarkers.some((m) => m.markerType === 'yearStem'));
      assert.equal(result.stages.length, model === 'pillarFourLimits' ? 4 : model === 'palaceWalk' ? 9 : model === 'fushiAlternating' ? 8 : 13);
      if (model === 'decadalGanzhi') assert.equal(result.basis.decadalLuck?.direction, 'forward');
    }
  });

  test('公历、农历、时区及真太阳时保留同一真实出生瞬时', async () => {
    const civil = await calculateLifetime({ birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 } });
    const lunar = await calculateLifetime({ birth: { year: 1990, month: 4, day: 21, hour: 14, minute: 30, second: 0, timezone: 8, calendar: 'lunar' } });
    const london = await calculateLifetime({ birth: { year: 1990, month: 5, day: 15, hour: 7, minute: 30, second: 0, timeZoneId: 'Europe/London' } });
    const solar = await calculateLifetime({ birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8, timeStandard: 'true-solar', longitude: 105 } });
    for (const result of [lunar, london, solar]) assert.equal(result.basis.birthTimestamp, civil.basis.birthTimestamp);
    assert.deepEqual(lunar.baseChart, civil.baseChart);
    assert.equal(london.baseChart.timezoneOffsetMinutes, 60);
    assert.equal(solar.baseChart.termReferenceTimestamp, civil.basis.birthTimestamp);
    assert.equal(solar.baseChart.timeContext?.longitude, 105);
  });

  test('真太阳时置闰按同一交节日计算时局和本命局的阴阳遁', async () => {
    const instant = new Date('1993-06-21T16:59:44+08:00');
    const settings = { juMethod: 'zhirun', timeStandard: 'true-solar', longitude: 75 } as const;
    const chart = await computeQimen(instant, settings);
    const { baseChart } = await calculateLifetime({
      juMethod: settings.juMethod,
      birth: { year: 1993, month: 6, day: 21, hour: 16, minute: 59, second: 44, timezone: 8,
        timeStandard: settings.timeStandard, longitude: settings.longitude },
    });
    assert.equal(chart.isYangDun, false);
    assert.equal(chart.juShu, 3);
    assert.equal(chart.timeInfo.juTerm, '夏至');
    assert.equal(chart.timeInfo.epoch, '中元');
    assert.equal(chart.timeInfo.isZhiRun, 'false');
    assert.equal(chart.termReferenceTimestamp, instant.getTime());
    assert.equal(chart.timestamp, baseChart.timestamp);
    assert.deepEqual(chart.timeInfo, baseChart.timeInfo);
    assert.deepEqual(chart.jiuGongGe, baseChart.jiuGongGe);
  });

  test('无效出生资料、夏令时歧义和缺少顺逆取法明确拒绝', async () => {
    const base = { year: 2024, month: 1, day: 1, hour: 12, minute: 0, second: 0 };
    await assert.rejects(() => calculateLifetime({ birth: { ...base, month: 2, day: 30 } }));
    await assert.rejects(() => calculateLifetime({ birth: { ...base, leapMonth: true } }));
    await assert.rejects(() => calculateLifetime({ birth: { ...base, timeStandard: 'true-solar' } }));
    await assert.rejects(() => calculateLifetime({ birth: base, stagePolicy: { model: 'decadalGanzhi' } }));
    await assert.rejects(() => calculateLifetime({ birth: base, topics: ['unknown' as any] }));
    await assert.rejects(() => calculateLifetime({ birth: { ...base, month: 11, day: 3, hour: 1, minute: 30, timeZoneId: 'America/New_York' } }));
    await assert.rejects(() => calculateLifetime({ birth: { ...base, month: 3, day: 10, hour: 2, minute: 30, timeZoneId: 'America/New_York' } }));
  });

  test('筛选主题不改变宫位；性别未知时保留两种婚恋取法', () => {
    const chart = generateQimen(new Date('1990-05-15T04:00:00Z'));
    const all = buildTopicCandidates(chart);
    assert.deepEqual(all.map((item) => item.topic), [...lifetimeTopics]);
    assert.deepEqual(buildTopicCandidates(chart, undefined, ['career', 'marriage']), all.filter((item) => ['career', 'marriage'].includes(item.topic)));
    const unknown = all.find((item) => item.topic === 'marriage')!;
    const male = buildTopicCandidates(chart, 'male').find((item) => item.topic === 'marriage')!;
    const female = buildTopicCandidates(chart, 'female').find((item) => item.topic === 'marriage')!;
    for (const palace of [...male.primaryPalaces, ...female.primaryPalaces]) assert.ok(unknown.primaryPalaces.includes(palace));
    assert.deepEqual(unknown.alternatives, [
      { rule: 'male', primaryPalaces: male.primaryPalaces, secondaryPalaces: male.secondaryPalaces },
      { rule: 'female', primaryPalaces: female.primaryPalaces, secondaryPalaces: female.secondaryPalaces },
    ]);
    assert.match(unknown.basis, /未指定性别/);
  });

  test('空天盘干不虚构六亲宫位', () => {
    const chart = generateQimen(new Date('2024-01-01T00:00:00Z'), 'zhuanpan');
    const center = chart.jiuGongGe.find((item) => item.gong === 5)!;
    assert.equal(center.tianPan.stem, '');
    const candidates = buildTopicCandidates(chart, 'male');
    assert.ok(candidates.every((item) => !item.primaryPalaces.includes(5)));
  });

  const civil = (year: number, month: number, day: number) => ({ year, month, day, hour: 12, minute: 0, second: 0 });

  test('闰日周年、末限和不同锚点均有正确的包含式日期边界', () => {
    const chart = generateQimen(new Date('2020-02-29T04:00:00Z'));
    const stages = buildLifetimeStages(chart, { birthCivilDate: civil(2020, 2, 29), timezone: 8, gender: 'male', policy: { model: 'palaceWalk' } });
    assert.deepEqual(stages.slice(0, 3).map((s) => [s.calendarStart, s.calendarEnd]), [['2020-02-29', '2030-02-27'], ['2030-02-28', '2040-02-28'], ['2040-02-29', '2050-02-27']]);
    assert.equal(stages[8].dominantPalaces[0].palace, stages[0].dominantPalaces[0].palace);
    assert.match(stages[0].limitations[0], /八宫循环/);
    const four = buildLifetimeStages(chart, { birthCivilDate: civil(2020, 2, 29), policy: { model: 'pillarFourLimits' } });
    assert.equal(four[3].calendarEnd, '2101-02-27');
    const input = { birthCivilDate: civil(2026, 6, 15), gender: 'male' as const, policy: { model: 'palaceWalk' as const, anchorRule: 'solarTermBoundary' as const } };
    assert.equal(buildLifetimeStages(chart, { ...input, timezone: 8 })[0].calendarStart, '2026-02-04');
    assert.equal(buildLifetimeStages(chart, { ...input, timezone: -6 })[0].calendarStart, '2026-02-03');
    assert.equal(buildLifetimeStages(chart, { ...input, timeZoneId: 'America/Chicago' })[0].calendarStart, '2026-02-03');
    assert.equal(buildLifetimeStages(chart, { ...input, birthCivilDate: civil(2025, 6, 15), policy: { ...input.policy, anchorRule: 'lunarNewYear' } })[0].calendarStart, '2025-01-29');
  });

  test('不完整、冲突和不支持的运限参数被拒绝', () => {
    const chart = generateQimen(new Date('2024-01-01T00:00:00Z'));
    const birthCivilDate = civil(2024, 1, 1);
    assert.throws(() => buildLifetimeStages(chart, { birthCivilDate, policy: { model: 'palaceWalk' } }), /性别/);
    for (const yearsPerStage of [0, -1, 1.5, Number.NaN, Infinity, 101]) assert.throws(() => buildLifetimeStages(chart, { birthCivilDate, gender: 'male', policy: { model: 'palaceWalk', yearsPerStage } }));
    assert.throws(() => buildLifetimeStages(chart, { birthCivilDate, policy: { model: 'pillarFourLimits', yearsPerStage: 10 } }));
    assert.throws(() => buildLifetimeStages(chart, { birthCivilDate: civil(2024, 2, 30), policy: { model: 'pillarFourLimits' } }));
    assert.throws(() => buildLifetimeStages(chart, { birthCivilDate: { ...civil(2024, 3, 10), hour: 2, minute: 30 }, timeZoneId: 'America/New_York', policy: { model: 'pillarFourLimits' } }), /不存在/);
    assert.throws(() => buildLifetimeStages(chart, { birthCivilDate: { ...civil(2024, 11, 3), hour: 1, minute: 30 }, timeZoneId: 'America/New_York', policy: { model: 'pillarFourLimits' } }), /歧义/);
    const resolved = buildLifetimeStages(chart, { birthCivilDate: { ...civil(2024, 11, 3), hour: 1, minute: 30 }, timeZoneId: 'America/New_York', timezone: -4, policy: { model: 'pillarFourLimits' } });
    assert.equal(resolved[0].calendarStart, '2024-11-03');
  });

  test('P0 #5: 农历新年与立春锚点在年初出生时回溯到真实所属年份，并按目标年实际节点划分阶段', async () => {
    // 1995-01-15 在 1995 年春节 (1995-01-31) 与立春 (1995-02-04) 之前，实际属于 1994 农历年/立春年
    const birth = { year: 1995, month: 1, day: 15, hour: 12, minute: 0, second: 0, timezone: 8 };
    const lunarRes = await calculateLifetime({
      birth,
      gender: 'male',
      stagePolicy: { model: 'pillarFourLimits', anchorRule: 'lunarNewYear' },
    });
    assert.equal(lunarRes.stages[0].calendarStart, '1994-02-10');
    // 阶段0为 0-16 岁，下一边界应为 1994+17=2011 年实际春节 (2011-02-03)，而非公历周年 2011-02-10
    assert.equal(lunarRes.stages[0].calendarEnd, '2011-02-02');
    assert.equal(lunarRes.stages[1].calendarStart, '2011-02-03');
    assert.equal(locateQimenLifetimeStage(lunarRes, lunarRes.basis.birthTimestamp)?.stageIndex, 0);

    const lichunRes = await calculateLifetime({
      birth,
      gender: 'male',
      stagePolicy: { model: 'palaceWalk', anchorRule: 'solarTermBoundary', yearsPerStage: 9 },
    });
    assert.equal(lichunRes.stages[0].calendarStart, '1994-02-04');
    // 1994 + 27 = 2021 年立春在东八区为 2021-02-03（与 1994-02-04 不同），验证按目标年实际立春切换
    assert.equal(lichunRes.stages[2].calendarEnd, '2021-02-02');
    assert.equal(lichunRes.stages[3].calendarStart, '2021-02-03');
    assert.equal(locateQimenLifetimeStage(lichunRes, lichunRes.basis.birthTimestamp)?.stageIndex, 0);
  });

  test('P2 #25: 奇门主题候选摘要在主宫含天禽寄宫时包含随行星与随行干', () => {
    const chart = generateQimen(new Date('1990-05-15T06:30:00Z'));
    const companionPalace = chart.jiuGongGe.find((p) => p.tianPan.companionStem && p.tianPan.companionStar);
    assert.ok(companionPalace, '转盘奇门应存在天禽寄宫');
    const candidates = buildTopicCandidates(chart, 'male');
    const matched = candidates.find((c) => c.primaryPalaces.includes(companionPalace.gong));
    assert.ok(matched, '应有主题以寄宫为主宫');
    const summaryLine = matched.patternSummary.find((line) => line.startsWith(`${companionPalace.name}:`));
    assert.ok(summaryLine);
    assert.ok(summaryLine.includes(companionPalace.tianPan.companionStar!), `应含随行星：${summaryLine}`);
    assert.ok(summaryLine.includes(`寄${companionPalace.tianPan.companionStem!}`), `应含随行干：${summaryLine}`);
  });

  const input = { birthTimestamp: Date.parse('1990-05-15T06:30:00Z'), gender: 'male' as const, timezone: 8 };

  test('时间轴按精确瞬时相接，不同时区和真太阳时不改变起运', async () => {
    const birth = new Date(input.birthTimestamp), chart = generateQimen(birth);
    const male = buildDecadalLifetimeStages(chart, input);
    const female = buildDecadalLifetimeStages(chart, { ...input, gender: 'female' });
    assert.equal(male.basis.direction, 'forward');
    assert.equal(female.basis.direction, 'backward');
    assert.deepEqual(male.stages.slice(1, 4).map((s) => s.ganzhi), ['壬午', '癸未', '甲申']);
    assert.deepEqual(female.stages.slice(1, 4).map((s) => s.ganzhi), ['庚辰', '己卯', '戊寅']);
    assert.equal(male.stages[2].startDateTime, '2007-08-05T23:06:00+08:00');
    for (const result of [male, female]) {
      assert.equal(result.stages.length, 13);
      for (let i = 0; i < result.stages.length - 1; i++) assert.equal(result.stages[i].endDateTimeExclusive, result.stages[i + 1].startDateTime);
      assert.ok(result.stages[3].associatedMarkers.some((item) => item.includes('甲遁庚')) || result === female);
    }
    const london = buildDecadalLifetimeStages(chart, { ...input, timezone: 1, timeZoneId: 'Europe/London' });
    const solarChart = await computeQimen(birth, { timeStandard: 'true-solar', longitude: 105 });
    const solar = buildDecadalLifetimeStages(solarChart, input);
    for (const result of [london, solar]) {
      assert.equal(Date.parse(result.basis.startDateTime), Date.parse(male.basis.startDateTime));
      assert.deepEqual(result.stages.map((s) => s.ganzhi), male.stages.map((s) => s.ganzhi));
    }
  });

  test('固定起运规则不受可变全局 provider 影响，也不改变它', () => {
    const chart = generateQimen(new Date(input.birthTimestamp));
    const expected = buildDecadalLifetimeStages(chart, input);
    const saved = ChildLimit.provider, alternate = new China95ChildLimitProvider();
    try {
      ChildLimit.provider = alternate;
      assert.deepEqual(buildDecadalLifetimeStages(chart, input), expected);
      assert.equal(ChildLimit.provider, alternate);
    } finally { ChildLimit.provider = saved; }
  });

  test('十年干支大运的虚岁从一岁起，按农历新年递增', () => {
    const birth = new Date('2024-12-20T12:00:00+08:00');
    const chart = generateQimen(birth);
    const settings = { birthTimestamp: birth.getTime(), gender: 'female' as const };
    const nominal = buildDecadalLifetimeStages(chart, { ...settings, ageSystem: 'nominalAge' });
    const full = buildDecadalLifetimeStages(chart, { ...settings, ageSystem: 'fullYears' });
    assert.equal(nominal.basis.startDateTime, '2029-06-24T01:54:00+08:00');
    assert.deepEqual(nominal.basis, full.basis);
    assert.deepEqual(nominal.stages.slice(0, 2).map(({ ageStart, ageEnd }) => [ageStart, ageEnd]), [[1, 6], [6, 16]]);
    assert.deepEqual(full.stages.slice(0, 2).map(({ ageStart, ageEnd }) => [ageStart, ageEnd]), [[0, 4], [4, 14]]);
    assert.deepEqual(nominal.stages.map(({ ganzhi }) => ganzhi), full.stages.map(({ ganzhi }) => ganzhi));
  });

  test('拒绝缺失取法、错误时间及不一致的本命盘或时区', () => {
    const chart = generateQimen(new Date(input.birthTimestamp));
    assert.throws(() => buildDecadalLifetimeStages(chart, { ...input, gender: undefined as any }), /性别/);
    assert.throws(() => buildDecadalLifetimeStages(chart, { ...input, birthTimestamp: input.birthTimestamp + 1 }), /整秒/);
    assert.throws(() => buildDecadalLifetimeStages(chart, { ...input, birthTimestamp: input.birthTimestamp + 1000 }), /不一致/);
    assert.throws(() => buildDecadalLifetimeStages(chart, { ...input, timezone: 8, timeZoneId: 'Europe/London' }), /不一致/);
  });
});

describe("qimen lifetime birth range", () => {
  const birth = { year: 2024, month: 2, day: 19, hour: 11, minute: 0, second: 0, timezone: 8 };
  const birthRange = { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' };
  const currentTime = '2025-01-01T00:00:00Z';
  const base = { birth, birthRange, gender: 'male', stagePolicy: { model: 'decadalGanzhi' }, question: '事业如何？', currentTime };

  test('出生范围逐秒跨交节，保留完整来源与分页位置', async () => {
    const first = await calculate('qimen-lifetime', base);
    const transition = await calculate('qimen-lifetime', { ...base, birthRange: { ...birthRange, index: 4392 } });
    const last = await calculate('qimen-lifetime', { ...base, birthRange: { ...birthRange, index: 7199 } });
    assert.equal(first.data.birthRange!.totalSamples, 7200);
    assert.equal(first.data.birthRange!.nextIndex, 1);
    assert.equal(first.data.birthRange!.endExclusive, true);
    assert.equal(first.data.baseChart.timeInfo.solarTerm, '立春');
    assert.equal(transition.data.baseChart.timeInfo.solarTerm, '雨水');
    assert.equal(transition.data.basis.birthTimestamp, Date.parse('2024-02-19T04:13:12Z'));
    assert.equal(last.data.birthRange!.timestamp, Date.parse(birthRange.end) - 1000);
    assert.equal(last.data.birthRange!.nextIndex, null);
    assert.match(transition.prompt.text, /第 4393 个候选秒，共 7200 个/);
    assert.match(transition.prompt.text, /不把本次结果当作整个出生区间的确定结论/);
    const point = await calculate('qimen-lifetime', { ...base, birthRange: undefined, birth: { ...birth, hour: 12, minute: 13, second: 12 } });
    assert.deepEqual(transition.data.baseChart, point.data.baseChart);
    assert.deepEqual(transition.data.stages, point.data.stages);
    assert.deepEqual(transition.data.personalMarkers, point.data.personalMarkers);
    assert.deepEqual(transition.data.input.birth, birth);
    const dynamicRange = { startDate: '2026-01-01', endDate: '2026-12-31' };
    const rangedDynamic = await calculate('qimen-lifetime', { ...base, birthRange: { ...birthRange, index: 4392 }, periodRange: dynamicRange });
    const pointDynamic = await calculate('qimen-lifetime', { ...base, birthRange: undefined, birth: { ...birth, hour: 12, minute: 13, second: 12 }, periodRange: dynamicRange });
    assert.deepEqual(rangedDynamic.data.dynamicFacts, pointDynamic.data.dynamicFacts);
    assert.match((await reprompt({ method: 'qimen-lifetime', result: JSON.parse(JSON.stringify(rangedDynamic)), question: '继续问' })).prompt.text, /动态时间事实/);
  });

  test('夏令时回拨候选按真实瞬时读取对应偏移，真太阳时仍保留实际出生', async () => {
    const start = { year: 2024, month: 11, day: 3, hour: 1, minute: 59, second: 59, timezone: -4, timeZoneId: 'America/New_York', timeStandard: 'true-solar', longitude: -74 };
    const input = { question: '问题', currentTime, birth: start, birthRange: { start: '2024-11-03T05:59:59Z', end: '2024-11-03T06:00:01Z', index: 1 } };
    const result = await calculate('qimen-lifetime', input);
    assert.equal(result.data.basis.localDateTime, '2024-11-03T01:00:00');
    assert.equal(result.data.basis.timezone, -5);
    assert.equal(result.data.basis.birthTimestamp, Date.parse('2024-11-03T06:00:00Z'));
    assert.equal(result.data.baseChart.timeContext?.referenceTimestamp, Date.parse('2024-11-03T06:00:00Z'));
    const point = await calculate('qimen-lifetime', { question: '问题', currentTime, birth: { ...start, hour: 1, minute: 0, second: 0, timezone: -5 } });
    assert.deepEqual(result.data.baseChart, point.data.baseChart);
    assert.deepEqual(result.data.stages, point.data.stages);
  });

  test('农历闰月起点可用于范围，候选秒仍按实际时区换算', async () => {
    const lunar = { year: 2023, month: 2, day: 1, hour: 12, minute: 0, second: 0, calendar: 'lunar', leapMonth: true, timezone: 8 };
    const result = await calculate('qimen-lifetime', { question: '问题', birth: lunar, birthRange: { start: '2023-03-22T04:00:00Z', end: '2023-03-22T04:00:02Z', index: 1 } });
    assert.equal(result.data.basis.localDateTime, '2023-03-22T12:00:01');
    assert.equal(result.data.basis.calendar, 'lunar');
    assert.equal(result.data.input.birth.leapMonth, true);
  });

  test('出生范围和原始输入不一致、无效索引及篡改结果均被拒绝', async () => {
    for (const invalid of [
      { ...birthRange, index: -1 }, { ...birthRange, index: 7200 }, { ...birthRange, index: 1.5 },
      { ...birthRange, end: '2024-02-19T05:00:01Z' }, { ...birthRange, end: birthRange.start },
      { ...birthRange, start: '2024-02-19T03:00:00.500Z' }, { ...birthRange, start: '2024-02-19T03:00:01Z' },
    ]) await assert.rejects(() => calculate('qimen-lifetime', { ...base, birthRange: invalid }));
    const result = await calculate('qimen-lifetime', { ...base, birthRange: { ...birthRange, index: 4392 } });
    const saved = JSON.parse(JSON.stringify(result));
    const next = await reprompt({ method: 'qimen-lifetime', result: saved, question: '继续问' });
    assert.match(next.prompt.text, /第 4393 个候选秒/);
    for (const mutate of [(d: any) => d.birthRange.index++, (d: any) => d.birthRange.endTimestamp += 1000, (d: any) => d.baseChart.zhiFu = '伪造']) {
      const altered = structuredClone(saved); mutate(altered.data);
      await assert.rejects(() => reprompt({ method: 'qimen-lifetime', result: altered, question: '继续问' }), /不一致/);
    }
  });

  test('Worker HTTP 和 MCP 对范围候选及原盘追问保持一致', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qimen-lifetime' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { ...base, birthRange: { ...birthRange, index: 4392 } };
    const http = await send('/api/calculate', { method: 'qimen-lifetime', input });
    assert.equal(http.status, 200); const saved = await http.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qimen-lifetime', arguments: input } });
    assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
    assert.equal((await send('/api/prompt', { method: 'qimen-lifetime', result: saved, question: '继续问' })).status, 200);
  });

  describe('qimen lifetime dynamic', () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 };
    const range = { startDate: '2026-01-01', endDate: '2028-12-31' };

    test('立春瞬时和精确交运重合时，前后年片段分别归入正确阶段', async () => {
      const data = await calculateLifetime({ birth, gender: 'male', stagePolicy: { model: 'decadalGanzhi' } });
      const term = SolarTerm.fromIndex(2026, 3).getJulianDay().getSolarTime();
      const instant = Date.UTC(term.getYear(), term.getMonth() - 1, term.getDay(), term.getHour() - 8, term.getMinute(), term.getSecond());
      const boundary = new Date(instant).toISOString();
      const stages = [
        { ...data.stages[1], stageIndex: 0, calendarStart: '2026-01-01', calendarEnd: '2026-02-04', startDateTime: '2026-01-01T00:00:00+08:00', endDateTimeExclusive: boundary },
        { ...data.stages[2], stageIndex: 1, calendarStart: '2026-02-03', calendarEnd: '2026-12-31', startDateTime: boundary, endDateTimeExclusive: '2027-01-01T00:00:00+08:00' },
      ];
      const facts = scanLifetimeDynamic(data.baseChart, stages, { startDate: '2026-02-03', endDate: '2026-02-04' }, { timezone: 8 });
      const before = facts.find((f) => f.kind === 'annual' && f.label.includes('立春前'))!;
      const after = facts.find((f) => f.kind === 'annual' && f.label.includes('立春后'))!;
      assert.equal(before.interval!.endTimestamp, instant);
      assert.equal(after.interval!.startTimestamp, instant);
      assert.deepEqual(before.stageIndices, [0]); assert.deepEqual(after.stageIndices, [1]);
      for (const d of facts.flatMap((f) => f.dates ?? []).filter((d) => d.date === '2026-02-04')) assert.deepEqual(d.stageIndices, [0, 1]);
    });

    test('当地立春日期、范围限制及 IANA 跳过的整日明确处理', async () => {
      const data = await calculateLifetime({ birth, gender: 'male' });
      const china = scanLifetimeDynamic(data.baseChart, data.stages, { startDate: '2026-02-03', endDate: '2026-02-04' }, { timezone: 8 });
      const chicago = scanLifetimeDynamic(data.baseChart, data.stages, { startDate: '2026-02-03', endDate: '2026-02-04' }, { timezone: -6, timeZoneId: 'America/Chicago' });
      assert.equal(china.find((f) => f.kind === 'annual' && f.label.includes('立春后'))!.interval!.startTimestamp, chicago.find((f) => f.kind === 'annual' && f.label.includes('立春后'))!.interval!.startTimestamp);
      assert.throws(() => scanLifetimeDynamic(data.baseChart, data.stages, { startDate: '2026-02-30', endDate: '2026-03-01' }, { timezone: 8 }));
      assert.throws(() => scanLifetimeDynamic(data.baseChart, data.stages, { startDate: '2026-01-01', endDate: '2057-01-01' }, { timezone: 8 }));
      const apiaFacts = scanLifetimeDynamic(data.baseChart, data.stages, { startDate: '2011-12-29', endDate: '2011-12-31' }, { timezone: 14, timeZoneId: 'Pacific/Apia' });
      assert.ok(apiaFacts.some((fact) => fact.kind === 'calendar-note' && fact.label === '2011-12-30 当地公历日缺失'));
      assert.ok(apiaFacts.some((fact) => fact.kind === 'annual'));
    });

    test('跨 31 年的相邻立春前后片段对同一流年使用一致盘面事实', async () => {
      const data = await calculateLifetime({ birth, gender: 'male' });
      for (const context of [{ timezone: 8 }, { timezone: -5, timeZoneId: 'America/New_York' }]) {
        const facts = scanLifetimeDynamic(data.baseChart, data.stages, { startDate: '2026-01-01', endDate: '2056-12-31' }, context);
        for (let year = 2026; year < 2056; year++) {
          const after = facts.find((fact) => fact.kind === 'annual' && fact.label.startsWith(`${year}年立春后`));
          const nextBefore = facts.find((fact) => fact.kind === 'annual' && fact.label.startsWith(`${year + 1}年立春前`));
          assert.ok(after && nextBefore, `${context.timeZoneId ?? 'UTC+8'}/${year}`);
          for (const field of ['flowYear', 'branch', 'palace', 'details', 'supports', 'constraints', 'topics'] as const) {
            assert.deepEqual(after[field], nextBefore[field], `${context.timeZoneId ?? 'UTC+8'}/${year}/${field}`);
          }
        }
      }
    });

    test('动态事实进入提示词，支持完整日期、单阶段与保存后追问', async () => {
      const input = { question: '事业如何？', currentTime: '2025-01-01T00:00:00Z', birth, gender: 'male', stagePolicy: { model: 'decadalGanzhi' }, periodRange: range };
      const result = await calculate('qimen-lifetime', input);
      assert.ok(result.data.dynamicFacts!.some((fact) => fact.kind === 'annual'));
      assert.ok(result.data.dynamicFacts!.some((fact) => fact.kind === 'month-clash'));
      assert.match(result.prompt.text, /【动态时间事实】/);
      const day = result.data.dynamicFacts!.find((fact) => fact.kind === 'daily')!.dates![0];
      assert.ok(!result.prompt.text.includes(`${day.date} ${day.ganzhi}`));
      const complete = await reprompt({ method: 'qimen-lifetime', result: JSON.parse(JSON.stringify(result)), question: '逐日查看', prompt: { detailMode: 'full' } });
      assert.ok(complete.prompt.text.includes(`${day.date} ${day.ganzhi}`));
      const focused = await reprompt({ method: 'qimen-lifetime', result, question: '只看此阶段', prompt: { scope: 'stage', stageIndex: 3, detailMode: 'full' } });
      assert.match(focused.prompt.text, /仅列与所选阶段相交/);
      const altered = structuredClone(result); altered.data.dynamicFacts![0].label = '伪造';
      await assert.rejects(() => reprompt({ method: 'qimen-lifetime', result: altered, question: '继续' }), /不一致/);
    });

    test('动态扫描在 Worker HTTP 与 MCP 结果和追问保持一致', async () => {
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qimen-lifetime' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const input = { question: '问题', birth, gender: 'male', currentTime: '2025-01-01T00:00:00Z', periodRange: { startDate: '2026-01-01', endDate: '2026-12-31' } };
      const http = await send('/api/calculate', { method: 'qimen-lifetime', input });
      assert.equal(http.status, 200); const saved = await http.json();
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qimen-lifetime', arguments: input } });
      assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
      assert.equal((await send('/api/prompt', { method: 'qimen-lifetime', result: saved, question: '继续问' })).status, 200);
    });
  });
});
