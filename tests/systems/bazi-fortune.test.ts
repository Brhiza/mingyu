import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculateBaziPillars, buildPillarFact, buildPillarFacts, type PillarNames } from '../../src/systems/bazi/pillars';
import { calculateBaziFortune, locateBaziFortune } from '../../src/systems/bazi/fortune';
import { calculateDecadalTimeline } from '../../src/systems/luck';
import { SolarTime, SixtyCycle } from 'tyme4ts';
import {
  getCurrentSolarTermMonthIndex,
  getFlowDayHours,
  getFlowMonthDays,
  getFlowMonthStartMeta,
  getShichenIndexForBeijingHour,
} from '../../src/systems/bazi/flow-calendar';
import { buildFortuneEvidence } from '../../src/systems/bazi/fortune-evidence';
import { calculate, reprompt } from '../../src/core';
import { calculateFortuneShensha, formatFortuneShensha } from '../../src/systems/bazi/fortune-shensha';
import worker from '../../src/worker';
import { getSolarTermBoundary } from '../../src/systems/calendar';
import { inferFortuneScope } from '../../src/router-model/index';
import { baziIndependent } from '../../src/systems/bazi';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { buildTransformation, formatTransformation } from '../../src/systems/bazi/transformation';
import { buildQuzhi } from '../../src/systems/bazi/quzhi';
import { buildCongEr } from '../../src/systems/bazi/conger';
import { buildExtremePattern, formatExtremePattern } from '../../src/systems/bazi/extreme';
import { buildPatternRelations } from '../../src/systems/bazi/pattern-relations';
import { buildCompactFortuneDynamics, formatCompactFortuneDynamics } from '../../src/systems/bazi/fortune-compact';
import { determineUsefulGod } from '../../src/systems/bazi/useful-god';
import { ensureClimateRulesLoaded } from '../../src/systems/bazi/climate';
import { buildNatalDirections, buildNatalPatterns } from '../../src/systems/bazi/natal-analysis';
import { buildNatalFacts } from '../../src/systems/bazi/natal-facts';
import { calculateBaziShensha } from '../../src/systems/bazi/shensha';
import { buildBaziTopicFocusBlock, type TopicFocusFortuneSlice } from '../../src/systems/bazi/topic-focus';
import { scanNextYearsWindow } from '../../src/systems/bazi/topic-timing-window';

describe("bazi fortune", () => {
  const inputs = [
    { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, gender: 'male' as const },
    { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, gender: 'female' as const },
    { year: 2000, month: 2, day: 29, hour: 23, minute: 59, second: 59, gender: 'male' as const },
    { year: 2024, month: 2, day: 4, hour: 16, minute: 27, second: 7, gender: 'female' as const },
  ];

  test('不同出生资料的大运连续，交运前一秒与交运时落在相邻运程', async () => {
    for (const { year, month, day, hour, minute, second, gender } of inputs) {
      const chart = await calculateBaziPillars({ year, month, day, clock: { kind: 'exact', hour, minute, second }, timezone: 8 });
      const fortune = calculateBaziFortune(chart, gender);
      assert.equal(fortune.cycles.length, 12); assert.equal(fortune.firstTimestamp, fortune.cycles[0].startTimestamp);
      for (let index = 1; index < fortune.cycles.length; index++) {
        const boundary = fortune.cycles[index].startTimestamp;
        assert.equal(fortune.cycles[index - 1].endTimestamp, boundary);
        assert.equal(locateBaziFortune(chart, fortune, boundary - 1000).cycle?.index, index - 1);
        assert.equal(locateBaziFortune(chart, fortune, boundary).cycle?.index, index);
      }
      assert.throws(() => locateBaziFortune(chart, fortune, fortune.birthTimestamp - 1000));
      assert.throws(() => locateBaziFortune(chart, fortune, fortune.cycles.at(-1)!.endTimestamp));
    }
  });

  test('时辰中点不能伪装精确起运；同一瞬时在不同时区有相同起运轴', async () => {
    const partial = await calculateBaziPillars({ year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index: 7 } });
    assert.throws(() => calculateBaziFortune(partial, 'male'), /明确出生时分秒/);
    const china = await calculateBaziPillars({ year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 });
    const london = await calculateBaziPillars({ year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 7, minute: 30, second: 0 }, timeZoneId: 'Europe/London' });
    assert.equal(china.basis.utcTimestamp, london.basis.utcTimestamp);
    const a = calculateBaziFortune(china, 'male'), b = calculateBaziFortune(london, 'male');
    assert.equal(a.firstTimestamp, b.firstTimestamp);
    assert.deepEqual(a.cycles.map((item) => item.ganZhi), b.cycles.map((item) => item.ganZhi));
    assert.deepEqual(calculateDecadalTimeline(a.birthTimestamp, 'male').cycles.map((cycle) => cycle.startTimestamp), a.cycles.map((cycle) => cycle.startTimestamp));
  });

  test('getFlowMonthDays 按节气准确列出 2026 亥月全部流日及干支', () => {
    const days = getFlowMonthDays(2026, 9);
    assert.equal(days[0]?.key, '2026-11-07');
    assert.equal(days.at(-1)?.key, '2026-12-07');
    assert.equal(days.length, 31);
    assert.ok(days.every((d) => typeof d.lunarLabel === 'string' && d.lunarLabel.length > 0));

    const nov28 = days.find((d) => d.key === '2026-11-28');
    assert.equal(nov28?.shortDate, '11/28');
    assert.equal(nov28?.ganZhi, '丙午');
  });

  test('八字流日表保留儒略历 1500-02-29 闰日且日期/起始时间戳严格连续无重叠', () => {
    const days = getFlowMonthDays(1500, 1);
    const feb28 = days.find((d) => d.key === '1500-02-28');
    const feb29 = days.find((d) => d.key === '1500-02-29');
    const mar01 = days.find((d) => d.key === '1500-03-01');
    assert.ok(feb28 && feb29 && mar01, '1500 年惊蛰月应包含 2/28、2/29、3/01 三天');
    assert.equal(feb29.segments[0]!.startTimestamp - feb28.segments[0]!.startTimestamp, 86_400_000);
    assert.equal(mar01.segments[0]!.startTimestamp - feb29.segments[0]!.startTimestamp, 86_400_000);
    assert.notEqual(feb29.ganZhi, mar01.ganZhi);
    assert.notEqual(feb28.ganZhi, feb29.ganZhi);
  });

  test('getFlowMonthStartMeta 返回准确的节气名与交节公历日期', () => {
    const yinMeta = getFlowMonthStartMeta(2026, 0);
    assert.equal(yinMeta.termName, '立春');
    assert.equal(yinMeta.shortDate, '2/4');

    const haiMeta = getFlowMonthStartMeta(2026, 9);
    assert.equal(haiMeta.termName, '立冬');
    assert.equal(haiMeta.shortDate, '11/7');
  });

  test('getFlowMonthDays 跨公历新年处理 2026 丑月（小寒至次年立春前）', () => {
    const days = getFlowMonthDays(2026, 11);
    assert.equal(days[0]?.key, '2027-01-05');
    assert.equal(days.at(-1)?.key, '2027-02-04');
    assert.equal(days.length, 31);
  });

  test('getFlowDayHours 按五鼠遁精确推导早晚子时及其余流时干支且与 tyme4ts 一致', () => {
    const hours = getFlowDayHours('丙午');
    assert.equal(hours.length, 13);
    assert.equal(hours[0]?.label, '早子时');
    assert.equal(hours[0]?.ganZhi, '戊子');
    assert.equal(hours[6]?.label, '午时');
    assert.equal(hours[6]?.ganZhi, '甲午');
    assert.equal(hours[11]?.label, '亥时');
    assert.equal(hours[11]?.ganZhi, '己亥');

    const middayEc = SolarTime.fromYmdHms(2026, 11, 28, 12, 0, 0).getLunarHour().getEightChar();
    assert.equal(hours[6]?.ganZhi, middayEc.getHour().getName());
  });

  test('getShichenIndexForBeijingHour 与 getCurrentSolarTermMonthIndex 边界准确', () => {
    assert.equal(getShichenIndexForBeijingHour(23), 12);
    assert.equal(getShichenIndexForBeijingHour(0), 0);
    assert.equal(getShichenIndexForBeijingHour(1), 1);
    assert.equal(getShichenIndexForBeijingHour(12), 6);
    assert.equal(getShichenIndexForBeijingHour(22), 11);

    const bjDate = new Date(Date.UTC(2026, 10, 28, 12, 0, 0));
    const cur = getCurrentSolarTermMonthIndex(bjDate);
    assert.deepEqual(cur, { flowYear: 2026, monthIndex: 9 });
  });

  test('大运与各流层逐对比较，保留岁运并临和岁运补全三支的来源', () => {
    const pillars = buildPillarFacts({ year: '甲申', month: '丙子', day: '戊寅', hour: '庚寅' });
    const layer = (id: 'dayun' | 'year' | 'month' | 'day' | 'hour', ganZhi: string) => ({ id, ganZhi, pillar: buildPillarFact(ganZhi, pillars.day.gan) });
    const active = [layer('dayun', '壬辰'), layer('year', '壬辰'), layer('month', '甲午'), layer('day', '丙戌'), layer('hour', '戊子')];
    const current = buildFortuneEvidence(pillars, active);
    assert.equal(current.comparisons.length, 30);
    assert.ok(current.comparisons.find((x) => x.source === 'year' && x.target === 'dayun')!.relations.some((x) => x.name === '岁运并临'));
    const water = current.formations.find((x) => x.name === '三合局' && x.element === '水')!;
    assert.deepEqual(water.triggers.map((x) => x.layer), ['dayun', 'year']);
    assert.ok(water.participants.some((x) => x.layer === 'natal-year' && x.branch === '申'));
    assert.match(current.limitation, /不等于成化/);
  });

  test('实际定位在童限和交运后分别只比较存在的岁运层级', async () => {
    const chart = await calculateBaziPillars({ year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } });
    const fortune = calculateBaziFortune(chart, 'male');
    const childhood = locateBaziFortune(chart, fortune, fortune.birthTimestamp);
    assert.equal(childhood.evidence.comparisons.length, 22);
    assert.ok(childhood.evidence.comparisons.every((x) => x.source !== 'dayun' && x.target !== 'dayun'));
    const adulthood = locateBaziFortune(chart, fortune, fortune.firstTimestamp);
    assert.equal(adulthood.evidence.comparisons.length, 30);
    assert.ok(adulthood.evidence.comparisons.some((x) => x.source === 'dayun'));
  });

  const names = { year: '甲子', month: '丙寅', day: '丙申', hour: '己亥' };
  const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 };
  const input = { birth, gender: 'female', question: '岁运如何？', referenceTime: '2025-05-15T04:00:00Z' };

  test('流年起例保留本命年干，不把流年覆盖为本命年柱', () => {
    const pillars = buildPillarFacts(names);
    const target = buildPillarFact('乙丑', pillars.day.gan);
    const result = calculateFortuneShensha(pillars, [{ id: 'year', pillar: target }], 'female');
    const match = result.layers[0].entries.find((item) => item.name === '天乙贵人');
    assert.deepEqual(match?.basis, [{ pillar: 'year', kind: '干', value: '甲', target: '丑' }]);
    assert.ok(!result.layers[0].entries.some((item) => 'position' in item));
    assert.match(result.rule, /不替换本命年柱/);
  });

  test('60 个目标干支保留本命起例，不受本命时柱替换影响', () => {
    const first = buildPillarFacts(names), second = buildPillarFacts({ ...names, hour: '庚子' });
    for (let index = 0; index < 60; index++) {
      const ganZhi = SixtyCycle.fromIndex(index).getName(), pillar = buildPillarFact(ganZhi, first.day.gan);
      const layer = [{ id: 'year' as const, pillar }];
      const result = calculateFortuneShensha(first, layer, 'male');
      assert.deepEqual(result, calculateFortuneShensha(second, layer, 'male'), ganZhi);
      assert.equal(result.layers[0].ganZhi, ganZhi);
      assert.ok(result.layers[0].entries.every((entry) => entry.basis.every((basis) => ['year', 'month', 'day'].includes(basis.pillar))), ganZhi);
      assert.ok(!result.layers[0].entries.some((entry) => ['魁罡', '三奇贵人', '拱禄', '童子煞'].includes(entry.name)), ganZhi);
    }
  });

  test('不同提示词范围只展示实际选定的岁运层级，追问保留依据并验证结果', async () => {
    const saved = await calculate('bazi', input), data = saved.data.located!.shensha;
    assert.deepEqual(data.layers.map((layer) => layer.id), ['dayun', 'year', 'month', 'day', 'hour']);
    const year = await reprompt({ method: 'bazi', result: saved, question: '今年？', prompt: { scope: 'year', detailMode: 'full' } });
    assert.ok(year.prompt.text.includes(formatFortuneShensha(data, ['dayun', 'year'], true)));
    const section = year.prompt.text.split('【岁运神煞】')[1].split('【')[0];
    assert.match(section, /大运|流年/); assert.doesNotMatch(section, /流月|流日|流时/);
    const natal = await reprompt({ method: 'bazi', result: saved, question: '本命？', prompt: { scope: 'natal' } });
    assert.doesNotMatch(natal.prompt.text, /【岁运神煞】/);
    const altered = structuredClone(saved); altered.data.located!.shensha.included.pop();
    await assert.rejects(() => reprompt({ method: 'bazi', result: altered, question: '继续' }), /不一致/);
  });

  test('合参的时机主题、HTTP 与 MCP 复用同一岁运神煞事实', async () => {
    const combined = await calculate('bazi-ziwei', { ...input, prompt: { topic: 'timing', detailLevel: 'professional' } });
    assert.match(combined.prompt.text, /【八字岁运神煞】/);
    assert.ok(combined.prompt.text.includes(formatFortuneShensha(combined.data.charts.bazi.located!.shensha, ['dayun', 'year', 'month', 'day', 'hour'], true)));
    const follow = await reprompt({ method: 'bazi-ziwei', result: combined, question: '继续问', prompt: { topic: 'timing' } });
    assert.match(follow.prompt.text, /【八字岁运神煞】/);
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'bazi' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const http = await send('/api/calculate', { method: 'bazi', input }); assert.equal(http.status, 200);
    const a: any = await http.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'bazi', arguments: input } }); assert.equal(mcp.status, 200);
    const b: any = await mcp.json();
    assert.deepEqual(a.data.located.shensha, b.result.structuredContent.data.located.shensha);
    assert.match(a.prompt.text, /【岁运神煞】/);
  });

  describe('bazi fortune timeline', () => {
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const base = { birth, gender: 'male', question: '这一年的流月如何？', currentTime: '2025-01-01T00:00:00Z' };
    // 台北市立天文科学教育馆《2024 天文年鉴》节气表，UTC+8，分钟级。
    const jie = [
      ['立春', '2024-02-04T16:27:00+08:00', '寅'], ['惊蛰', '2024-03-05T10:23:00+08:00', '卯'],
      ['清明', '2024-04-04T15:02:00+08:00', '辰'], ['立夏', '2024-05-05T08:10:00+08:00', '巳'],
      ['芒种', '2024-06-05T12:10:00+08:00', '午'], ['小暑', '2024-07-06T22:20:00+08:00', '未'],
      ['立秋', '2024-08-07T08:09:00+08:00', '申'], ['白露', '2024-09-07T11:11:00+08:00', '酉'],
      ['寒露', '2024-10-08T03:00:00+08:00', '戌'], ['立冬', '2024-11-07T06:20:00+08:00', '亥'],
      ['大雪', '2024-12-06T23:17:00+08:00', '子'],
    ] as const;

    test('立春年包含十二流月，以年鉴交节时刻及月支核对', async () => {
      const result = await calculate('bazi', { ...base, timelineYear: 2024 });
      const timeline = result.data.timeline!;
      assert.equal(timeline.year, 2024); assert.equal(timeline.timezone, 'UTC+08:00');
      assert.equal(timeline.segments.length, 12);
      for (const [index, [name, time, branch]] of jie.entries()) {
        const segment = timeline.segments[index];
        assert.equal(segment.jie.name, name);
        assert.ok(Math.abs(segment.startTimestamp - Date.parse(time)) < 60_000, name);
        assert.equal(segment.year.ganZhi, '甲辰'); assert.equal(segment.month.zhi, branch);
        assert.equal(segment.endTimestamp, timeline.segments[index + 1].startTimestamp);
      }
      const last = timeline.segments.at(-1)!;
      assert.equal(last.jie.name, '小寒'); assert.equal(last.month.zhi, '丑');
      assert.equal(last.endTimestamp, timeline.yearEndTimestamp);
      assert.match(result.prompt.text, /【2024立春年流月时间线】/);
      assert.match(result.prompt.text, /不代表整段内的流日、流时/);
    });

    test('出生、童限、交运和末运边界裁剪并与单时刻定位一致', async () => {
      for (const year of [1990, 1997, 2017, 2100, 2117]) {
        const result = await calculate('bazi', { ...base, timelineYear: year });
        const { timeline, chart, fortune } = result.data;
        assert.ok(timeline && chart && fortune);
        assert.equal(timeline.startTimestamp, Math.max(timeline.yearStartTimestamp, fortune.birthTimestamp));
        assert.equal(timeline.endTimestamp, Math.min(timeline.yearEndTimestamp, fortune.cycles.at(-1)!.endTimestamp));
        assert.equal(timeline.segments[0].startTimestamp, timeline.startTimestamp);
        assert.equal(timeline.segments.at(-1)!.endTimestamp, timeline.endTimestamp);
        for (const [index, segment] of timeline.segments.entries()) {
          if (index) assert.equal(segment.startTimestamp, timeline.segments[index - 1].endTimestamp);
          assert.ok(segment.startTimestamp < segment.endTimestamp);
          for (const timestamp of [segment.startTimestamp, segment.endTimestamp - 1000]) {
            const exact = locateBaziFortune(chart, fortune, timestamp);
            assert.equal(segment.year.ganZhi, exact.year.ganZhi, `${year}/${timestamp}`);
            assert.equal(segment.month.ganZhi, exact.month.ganZhi, `${year}/${timestamp}`);
            assert.equal(segment.cycle?.index ?? null, exact.cycle?.index ?? null, `${year}/${timestamp}`);
            assert.equal(segment.childhood, exact.inChildhood, `${year}/${timestamp}`);
            const relevant = exact.evidence.comparisons.filter((pair) => ['dayun', 'year', 'month'].includes(pair.source));
            assert.deepEqual(segment.evidence.comparisons, relevant, `${year}/${timestamp}`);
          }
        }
        if (year === 1990) assert.equal(timeline.startTimestamp, fortune.birthTimestamp);
        if (year === 2017) assert.ok(timeline.segments.some((segment, index) => index && segment.jie.name === timeline.segments[index - 1].jie.name && segment.cycle?.index !== timeline.segments[index - 1].cycle?.index));
        if (year === 2117) assert.equal(timeline.endTimestamp, fortune.cycles.at(-1)!.endTimestamp);
      }
    });

    test('立春年内的两个春节和冬至各自切分流月，整段岁运与单点定位一致', async () => {
      const solstice = getSolarTermBoundary(2025, 0).utcTimestamp;
      for (const [rules, cuts] of [
        [{ yearBoundary: 'lunar-new-year', solarTermMode: 'exact-instant' }, [
          [Date.parse('2024-02-10T00:00:00+08:00'), '癸卯', '甲辰'],
          [Date.parse('2025-01-29T00:00:00+08:00'), '甲辰', '乙巳'],
        ]],
        [{ yearBoundary: 'dongzhi', solarTermMode: 'exact-instant' }, [[solstice, '甲辰', '乙巳']]],
        [{ yearBoundary: 'dongzhi', solarTermMode: 'civil-day' }, [[Date.parse('2024-12-21T00:00:00+08:00'), '甲辰', '乙巳']]],
      ] as const) {
        const { data: { chart, fortune, timeline } } = await calculate('bazi', { ...base, rules, timelineYear: 2024 });
        assert.ok(chart && fortune && timeline);
        assert.equal(timeline.segments.length, 12 + cuts.length);
        for (const [cut, priorYear, nextYear] of cuts) {
          const nextIndex = timeline.segments.findIndex(({ startTimestamp }) => startTimestamp === cut);
          assert.ok(nextIndex > 0, `缺少换年切点 ${new Date(cut).toISOString()}`);
          const [before, after] = timeline.segments.slice(nextIndex - 1, nextIndex + 1);
          assert.equal(before.endTimestamp, cut);
          assert.equal(before.jie.name, after.jie.name);
          assert.equal(before.month.ganZhi, after.month.ganZhi);
          assert.equal(before.year.ganZhi, priorYear);
          assert.equal(after.year.ganZhi, nextYear);
        }
        for (const segment of timeline.segments) {
          for (const timestamp of [segment.startTimestamp, segment.endTimestamp - 1000]) {
            const exact = locateBaziFortune(chart, fortune, timestamp, rules);
            assert.equal(segment.year.ganZhi, exact.year.ganZhi);
            assert.deepEqual(segment.evidence.comparisons,
              exact.evidence.comparisons.filter(({ source }) => source === 'dayun' || source === 'year' || source === 'month'));
          }
        }
      }
    });

    test('输入边界、保存追问和作用范围明确', async () => {
      for (const invalid of [
        { ...base, timelineYear: 1989 }, { ...base, timelineYear: 2118 }, { ...base, timelineYear: 2200 }, { ...base, timelineYear: 2024.5 },
        { ...base, gender: undefined, timelineYear: 2024 },
        { ...base, birth: { ...birth, clock: { kind: 'unknown' } }, timelineYear: 2024 },
        { ...base, birth: undefined, birthRange: { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:31:00Z', timezone: 8 }, timelineYear: 2024 },
      ]) await assert.rejects(() => calculate('bazi', invalid));
      const saved = JSON.parse(JSON.stringify(await calculate('bazi', { ...base, timelineYear: 2024 })));
      const reply = await reprompt({ method: 'bazi', result: saved, question: '继续比较' });
      assert.match(reply.prompt.text, /2024立春年流月时间线/); assert.match(reply.prompt.text, /继续比较/);
      const natal = await reprompt({ method: 'bazi', result: saved, question: '只看本命', prompt: { scope: 'natal' } });
      assert.doesNotMatch(natal.prompt.text, /流月时间线/);
      saved.data.timeline.segments[0].month.ganZhi = '甲子';
      await assert.rejects(() => reprompt({ method: 'bazi', result: saved, question: '继续' }), /不一致/);
    });

    test('支持年份两端，最后一个流月可跨公历年', async () => {
      for (const [birthYear, timelineYear] of [[1900, 1900], [2080, 2199]] as const) {
        const result = await calculate('bazi', { ...base, birth: { ...birth, year: birthYear, month: 6 }, timelineYear });
        const timeline = result.data.timeline!;
        assert.ok(timeline.segments.length > 0);
        assert.equal(new Date(timeline.yearEndTimestamp + 8 * 3_600_000).getUTCFullYear(), timelineYear + 1);
        assert.equal(timeline.segments.at(-1)!.endTimestamp, timeline.endTimestamp);
      }
    });

    test('HTTP、MCP 返回相同时间线并支持原盘追问', async () => {
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'bazi' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const input = { ...base, timelineYear: 2024 };
      const http = await send('/api/calculate', { method: 'bazi', input }); assert.equal(http.status, 200); const saved: any = await http.json();
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'bazi', arguments: input } });
      const response: any = await mcp.json();
      assert.deepEqual(response.result.structuredContent.data.timeline, saved.data.timeline);
      const follow = await send('/api/prompt', { method: 'bazi', result: saved, question: '继续' });
      assert.equal(follow.status, 200); assert.match((await follow.json() as any).prompt.text, /流月时间线/);
    });
  });
});

describe("bazi fortune compact", () => {
  test('inferFortuneScope: 精准识别显式年份、近期、中期多年、长期大运与默认提问', () => {
    const s1 = inferFortuneScope('2026年运势怎么样', 2026);
    assert.equal(s1.focus, 'explicit-years');
    assert.deepEqual(s1.explicitYears, [2026]);
    assert.deepEqual(s1.years, [2025, 2026, 2027]);

    const s2 = inferFortuneScope('2028和2029年适合买房签约吗', 2026);
    assert.equal(s2.focus, 'explicit-years');
    assert.deepEqual(s2.explicitYears, [2028, 2029]);
    assert.deepEqual(s2.years, [2027, 2028, 2029, 2030]);

    // 忽略出生年份，不误判为目标流年
    const s3 = inferFortuneScope('1992年5月1日出生，今年适合跳槽吗', 2026);
    assert.equal(s3.focus, 'short-term');
    assert.deepEqual(s3.explicitYears, []);
    assert.deepEqual(s3.years, [2026, 2027, 2028]);

    const s4 = inferFortuneScope('未来五年事业和财运走势如何', 2026);
    assert.equal(s4.focus, 'medium-term');
    assert.deepEqual(s4.years, [2026, 2027, 2028, 2029, 2030]);

    const s5 = inferFortuneScope('这辈子什么时候发财，哪步大运最好', 2026);
    assert.equal(s5.focus, 'lifetime');
    assert.deepEqual(s5.years, [2026, 2027, 2028]);

    const s6 = inferFortuneScope('帮我看看命局特点和事业方向', 2026);
    assert.equal(s6.focus, 'default');
    assert.deepEqual(s6.years, [2026, 2027, 2028]);
  });

  test('fortune-compact: 压平大运与流年引动准确标注当前大运、喜忌、补药救格/引动病灶与六冲，字数紧凑且无 ISO 时间戳', async () => {
    // 选用一个带显性破格救应链（枭神夺食）的精确出生盘：
    // 1990-05-15 14:30:00 UTC+8 男（庚午 辛巳 庚辰 癸未）或验证带枭神夺食/印重成病的盘
    const baseChart = await calculateBaziPillars(
      {
        year: 1990,
        month: 5,
        day: 15,
        clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
        timezone: 8,
      },
      'male',
    );
    const chart = { ...baseChart, usefulGod: determineUsefulGod(baseChart) };
    const fortune = calculateBaziFortune(chart, 'male');

    // 构造显性「枭神夺食」破格链来验证补药救格与引动病灶的精确触发
    // 日主庚金：正财甲/偏财乙（木）为补药制枭；偏印戊（土）为引动病灶
    const mockRelations = buildPatternRelations({
      pillars: chart.pillars,
      strength: chart.strength,
      patternOverview: chart.patternOverview,
      ordinaryPattern: chart.ordinaryPattern,
      usefulGod: chart.usefulGod,
    });
    const relationsWithXiao = {
      ...mockRelations,
      conflictChains: [
        {
          conflict: '枭神夺食',
          target: '月干偏印克制时干食神',
          remedyNeeded: '财星（尤喜明透偏财）制枭护食',
          rescueStatus: '原局无救（破格待运补药）' as const,
          evidence: '全盘无财星制枭',
        },
      ],
    };

    // 2024 甲辰（甲木偏财制枭）、2025 乙巳（乙木正财制枭）、2028 戊申（戊土偏印引动枭夺）
    const dynamics = buildCompactFortuneDynamics({
      chart,
      fortune,
      patternRelations: relationsWithXiao,
      question: '2024和2028年走势如何',
      referenceTime: '2026-06-15T04:00:00Z',
      referenceYear: 2026,
    });

    assert.equal(dynamics.dayun.length, 8);
    assert.equal(dynamics.dayun.filter((d) => d.isCurrent).length, 1);

    const y2024 = dynamics.years.find((y) => y.year === 2024);
    const y2028 = dynamics.years.find((y) => y.year === 2028);
    assert.ok(y2024, '应包含 2024 年');
    assert.ok(y2028, '应包含 2028 年');
    assert.equal(y2024.triggersRemedy, true, '2024 甲辰带财星应触发补药制枭');
    assert.equal(y2024.remedyTag, '补药制枭');
    assert.equal(y2028.triggersPathogen, true, '2028 戊申带偏印应触发引动枭夺');
    assert.equal(y2028.pathogenTag, '引动枭夺');

    // 检验日支六冲（日支为辰，戌年冲日支：2018戊戌）
    const clashDynamics = buildCompactFortuneDynamics({
      chart,
      fortune,
      patternRelations: relationsWithXiao,
      question: '2018年怎么样',
      referenceTime: '2026-06-15T04:00:00Z',
      referenceYear: 2026,
    });
    const y2018 = clashDynamics.years.find((y) => y.year === 2018);
    assert.ok(y2018?.clashTags.includes('冲日支'), '日支辰见戊戌年应标出冲日支');

    const formatted = formatCompactFortuneDynamics(dynamics);
    assert.ok(formatted.includes('·当前'), '压平文本应标出当前大运');
    assert.ok(formatted.includes('补药制枭'), '压平流年应标出补药制枭');
    assert.ok(formatted.includes('引动枭夺'), '压平流年应标出引动枭夺');
    assert.doesNotMatch(formatted, /T\d{2}:\d{2}:\d{2}/, '压平块不得包含冗余 ISO 时间戳');
    assert.ok(formatted.length >= 160 && formatted.length <= 500, `压平块字数应在紧凑区间，实际 ${formatted.length} 字`);

    // 检验 lifetime 模式会输出佳运摘要
    const lifeDynamics = buildCompactFortuneDynamics({
      chart,
      fortune,
      patternRelations: mockRelations,
      question: '这辈子哪步大运最好',
      referenceTime: '2026-06-15T04:00:00Z',
      referenceYear: 2026,
    });
    assert.equal(lifeDynamics.scope.focus, 'lifetime');
    const lifeText = formatCompactFortuneDynamics(lifeDynamics);
    assert.ok(lifeText.includes('长期大运'), '长期提问应标出长期大运窗');
  });

  test('baziIndependent: full 模式下原生输出【岁运动态与格局引动（压平精要）】紧邻【大运】之后，natal 模式不输出', async () => {
    const fullRes = await baziIndependent({
      question: '未来五年事业和跳槽机会',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: '2026-06-15T04:00:00Z',
      prompt: { scope: 'full' },
    });
    const text = fullRes.prompt.text;
    const idxDayun = text.indexOf('【大运】');
    const idxCompact = text.indexOf('【岁运动态与格局引动（压平精要）】');
    assert.ok(idxDayun > 0, '应包含【大运】');
    assert.ok(idxCompact > idxDayun, '【岁运动态与格局引动（压平精要）】应紧邻【大运】之后');
    assert.match(text, /2026丙午.*2030庚戌/, '未来五年提问应自动展开 2026-2030 五年流年');

    const natalRes = await baziIndependent({
      question: '只看本命',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      prompt: { scope: 'natal' },
    });
    assert.doesNotMatch(natalRes.prompt.text, /【岁运动态与格局引动（压平精要）】/);
  });

  test('极端边界 dt-hua-05（丙午 癸巳 戊午 丁巳）：满局化神极旺从化，戊癸真化火格成化', () => {
    const pillars = buildPillarFacts({ year: '丙午', month: '癸巳', day: '戊午', hour: '丁巳' });
    const strength = buildDayMasterStrength(pillars, pillars.month.hiddenStems[0].stem);
    const tr = buildTransformation(pillars, strength);
    assert.ok(tr);
    assert.equal(tr.pattern, '戊癸化火格');
    assert.equal(tr.status, '成化');
    assert.equal(tr.extremeTransformDominance, true);
    assert.equal(tr.blockers.length, 0);
    assert.match(tr.verdictReason, /满局化神极旺从化/);
    assert.match(formatTransformation(tr), /成化/);
  });

  test('极端边界 dt-jiacong-01（癸巳 乙卯 己亥 癸酉）：唯一微弱印根遭日支直冲受破，准确标出假从杀格候选提示', () => {
    const pillars = buildPillarFacts({ year: '癸巳', month: '乙卯', day: '己亥', hour: '癸酉' });
    const commander = pillars.month.hiddenStems[0].stem;
    const strength = buildDayMasterStrength(pillars, commander);
    const quzhi = buildQuzhi(pillars);
    const conger = buildCongEr(pillars, strength, commander);
    const extreme = buildExtremePattern(pillars, strength, commander, quzhi, conger);

    assert.ok(extreme, '应返回假从候选对象而非 null');
    assert.equal(extreme.candidate, '假从杀格');
    assert.equal(extreme.status, '假从候选（印根受日支冲破）');
    assert.ok(extreme.fakeFollowHint && extreme.fakeFollowHint.includes('假从杀格'));
    assert.ok(extreme.fakeFollowHint.includes('六冲受破'));
    const formatted = formatExtremePattern(extreme);
    assert.match(formatted, /假从杀格：假从候选（印根受日支冲破）/);
    assert.match(formatted, /假从提示：/);
  });

  test('bazi-fortune-compact: 最近几个月自动附带压平流月，问哪一天或具体日期自动附带压平流日', async () => {
    const rMonth = await baziIndependent({
      birth: { year: 1992, month: 5, day: 14, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
      gender: 'male',
      question: '最近几个月事业和财运顺不顺？',
    });
    assert.match(rMonth.prompt.text, /流月\(按月初节气交节换柱，月初未交节属上月\)：/);

    const rDay = await baziIndependent({
      birth: { year: 1992, month: 5, day: 14, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
      gender: 'male',
      question: '2026年12月8日适合去签约谈大单吗？',
    });
    assert.match(rDay.prompt.text, /流日：/);
    assert.match(rDay.prompt.text, /12\/8丙辰/);

    const rPick = await baziIndependent({
      birth: { year: 1992, month: 5, day: 14, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
      gender: 'male',
      question: '这几天哪一天最适合去面试？',
    });
    assert.match(rPick.prompt.text, /流日：/);
    assert.match(rPick.prompt.text, /流月\(按月初节气交节换柱，月初未交节属上月\)：/);
  });

  test('fortune-compact: 高龄 80+ 岁自动覆盖当前大运、起运岁数与 fortune.startAge 一致且标出冲年支', async () => {
    const baseChart = await calculateBaziPillars(
      { year: 1935, month: 5, day: 15, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
      'male',
    );
    const chart = { ...baseChart, usefulGod: determineUsefulGod(baseChart) };
    const fortune = calculateBaziFortune(chart, 'male');
    const patternRelations = buildPatternRelations({
      pillars: chart.pillars,
      strength: chart.strength,
      patternOverview: chart.patternOverview,
      ordinaryPattern: chart.ordinaryPattern,
      usefulGod: chart.usefulGod,
    });

    // 1935 乙亥年，2026 年虚岁 92 处于第 9/10 步大运，且 2025 乙巳年冲乙亥年支
    const dynamics = buildCompactFortuneDynamics({
      chart,
      fortune,
      patternRelations,
      question: '2025和2026年运势如何',
      referenceTime: '2026-06-15T04:00:00Z',
      referenceYear: 2026,
    });
    assert.ok(dynamics.dayun.length > 8, '80+ 岁应自动延伸覆盖当前大运');
    assert.equal(dynamics.dayun.filter((d) => d.isCurrent).length, 1, '高龄盘也必须恰好标出 1 步当前大运');
    assert.equal(dynamics.dayun[0].startAge, fortune.startAge.years);
    const y2025 = dynamics.years.find((y) => y.year === 2025);
    assert.ok(y2025?.clashTags.includes('冲年支'), '2025乙巳年冲1935乙亥年支应标出冲年支');
  });

  async function buildSyntheticChart(names: PillarNames, gender: 'male' | 'female' = 'male') {
    await ensureClimateRulesLoaded();
    const pillars = buildPillarFacts(names);
    const commander = pillars.month.hiddenStems[0]!.stem;
    const patterns = buildNatalPatterns(pillars, commander, 'traditional');
    const directions = buildNatalDirections(
      pillars,
      { strength: patterns.strength, patternOverview: patterns.patternOverview, usefulBaseline: patterns.usefulBaseline },
      commander,
      undefined,
      undefined,
    );
    const natalFacts = buildNatalFacts(pillars, commander);
    const shensha = calculateBaziShensha(pillars, gender);
    const usefulGod = determineUsefulGod({
      pillars,
      strength: patterns.strength,
      patternOverview: patterns.patternOverview,
      patternEvidence: {
        candidate: patterns.ordinaryPattern.candidate,
        source: patterns.patternOverview.source,
        decision: { status: '成格', reason: 'test' },
        items: [],
        limitation: '',
      } as Parameters<typeof determineUsefulGod>[0]['patternEvidence'],
      transformation: patterns.transformation,
      climate: directions.climate,
      climateDecision: directions.climateDecision,
      monthCommander: { stem: commander },
    });
    return { pillars, natalFacts, shensha, climate: directions.climate, climateDecision: directions.climateDecision, usefulGod, strength: patterns.strength, gender };
  }

  function makeMockFortune(cycleGanZhi: string, dayGan: string, startYear = 2020, endYear = 2030): TopicFocusFortuneSlice {
    const pillar = buildPillarFact(cycleGanZhi, dayGan);
    return {
      cycles: [
        {
          index: 0,
          ganZhi: cycleGanZhi,
          pillar,
          startTimestamp: Date.UTC(startYear, 0, 1),
          endTimestamp: Date.UTC(endYear, 0, 1),
          startAge: 30,
          endAge: 40,
        },
      ],
    } as unknown as TopicFocusFortuneSlice;
  }

  test('Task 1: 流年地支本气十神、岁运并临、伏吟/天克地冲日月柱、大运干支喜忌底盘', async () => {
    // 1990-05-15 男命 (庚辰日、辛巳月、甲申大运)：2026丙午(午本气丁=正官)，2027丁未(未本气己=正印)
    const exactRes = await calculate('bazi', {
      question: '近期事业发展如何？',
      currentTime: '2026-05-15T04:00:00Z',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
    });
    assert.match(exactRes.prompt.text, /大运甲申\(干忌支喜\)·近3年：/);
    assert.match(exactRes.prompt.text, /2026丙午\([^)\n]*透七杀[^)\n]*支藏正官/);
    assert.match(exactRes.prompt.text, /2027丁未\([^)\n]*透正官[^)\n]*支藏正印/);

    // 岁运并临 (大运丙午 + 2026丙午)、伏吟日柱 (日柱丙午)、天克地冲月柱 (月柱壬子 vs 2026丙午)
    const chart = await buildSyntheticChart({ year: '庚寅', month: '壬子', day: '丙午', hour: '戊戌' }, 'male');
    const fortune = makeMockFortune('丙午', '丙');
    const win = scanNextYearsWindow('丙', chart.usefulGod, '午', ['比肩', '正财'], fortune, '2026-06-15T12:00:00+08:00', undefined, chart.pillars, undefined, 'shiye');
    assert.match(win, /大运丙午\(干[喜忌平]支[喜忌平]\)·近3年：/);
    assert.match(win, /2026丙午\([^)\n]*岁运并临[^)\n]*伏吟日柱[^)\n]*天克地冲月柱/);

    // 天克地冲日柱 + 伏吟月柱 (月柱丁未 + 日柱癸丑，2027丁未)
    const chart2 = await buildSyntheticChart({ year: '庚寅', month: '丁未', day: '癸丑', hour: '甲寅' }, 'male');
    const win2 = scanNextYearsWindow('癸', chart2.usefulGod, '丑', ['偏财', '七杀'], undefined, '2026-06-15T12:00:00+08:00', undefined, chart2.pillars, undefined, 'caifu');
    assert.match(win2, /2027丁未\([^)\n]*天克地冲日柱/);
    assert.match(win2, /2027丁未\([^)\n]*伏吟月柱/);
    assert.match(win2, /2026丙午\([^)\n]*支藏偏财/);
  });

  test('Task 1: 专题流年神煞触发 (感情红鸾天喜桃花 / 出行驿马 / 学业文昌 / 官非健康构三刑或羊刃冲)', async () => {
    // 1. ganqing：戌年(year=庚戌) -> 红鸾在巳(2025? 换2026午)：子年红鸾卯/天喜酉；午年(2026丙午)红鸾酉(2029)/天喜卯(2023)；
    //    丑年(year=辛丑)：yIdx=1 -> 红鸾(3-1=2=寅)、天喜(9-1=8=申, 2028戊申值天喜)；卯年(癸卯)：红鸾子/天喜午(2026丙午值天喜)；寅年(丙寅)：寅午戌桃花在卯(2027丁卯值桃花)!
    const loveChart = await buildSyntheticChart({ year: '庚寅', month: '己卯', day: '甲卯'.replace('甲卯', '乙卯') as string, hour: '丙子' }, 'female');
    const loveOut = buildBaziTopicFocusBlock({ chart: loveChart, question: '感情婚姻如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    // 寅年：yIdx=2 -> 红鸾=(3-2=1=丑), 天喜=(9-2=7=未 -> 2027丁未值天喜)；寅午戌桃花在卯(-> 无卯), 卯日亥卯未桃花在子(2020)
    assert.match(loveOut, /2027丁未\([^)\n]*值天喜/);

    const loveChart2 = await buildSyntheticChart({ year: '辛丑', month: '庚寅', day: '丙午', hour: '戊戌' }, 'female');
    // 丑年：巳酉丑桃花在午(2026丙午值桃花)；天喜在申(2028戊申值天喜)
    const loveOut2 = buildBaziTopicFocusBlock({ chart: loveChart2, question: '感情婚姻如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(loveOut2, /2026丙午\([^)\n]*值桃花/);
    assert.match(loveOut2, /2028戊申\([^)\n]*值天喜/);

    // 辰年：yIdx=4 -> 红鸾=(3-4+12=11=亥), 亥年(yIdx=11) -> 红鸾=(3-11+12=4=辰), 酉年(yIdx=9) -> 红鸾=(3-9+12=6=午 -> 2026丙午值红鸾!)
    const loveChart3 = await buildSyntheticChart({ year: '辛酉', month: '庚寅', day: '丙辰', hour: '戊戌' }, 'female');
    const loveOut3 = buildBaziTopicFocusBlock({ chart: loveChart3, question: '感情婚姻如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(loveOut3, /2026丙午\([^)\n]*值红鸾/);

    // 2. travel：驿马（寅午戌马在申 -> 2028戊申值驿马）
    const travelChart = await buildSyntheticChart({ year: '丙寅', month: '庚寅', day: '甲戌', hour: '戊辰' }, 'male');
    const travelOut = buildBaziTopicFocusBlock({ chart: travelChart, question: '适合远行出差吗？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(travelOut, /2028戊申\([^)\n]*值驿马/);

    // 3. academic：文昌（乙日主文昌在午 -> 2026丙午值文昌；丙戊日主文昌在申 -> 2028戊申值文昌）
    const acadChart = await buildSyntheticChart({ year: '庚寅', month: '己卯', day: '乙未', hour: '丙子' }, 'male');
    const acadOut = buildBaziTopicFocusBlock({ chart: acadChart, question: '今年学业考运如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(acadOut, /2026丙午\([^)\n]*值文昌/);

    // 4. litigation / guaishen：构三刑 (原局寅巳 + 2028戊申补全寅巳申三刑；原局丑戌 + 2027丁未补全丑戌未三刑) & 羊刃冲 (甲羊刃卯，原局有卯，2029己酉/2027? 用丁日羊刃午，原局有午? 2026丙午羊刃冲日支子!)
    const xingChart = await buildSyntheticChart({ year: '丙寅', month: '癸巳', day: '甲戌', hour: '己巳' }, 'male');
    for (const q of ['近期会遇到官非诉讼吗？', '近期健康需要注意什么？']) {
      const out = buildBaziTopicFocusBlock({ chart: xingChart, question: q, referenceTime: '2026-06-15T12:00:00+08:00' });
      assert.match(out, /2028戊申\([^)\n]*构寅巳申三刑/, `missing 构寅巳申三刑 for ${q}`);
    }

    // 羊刃冲：丁日羊刃在午，日支子 -> 2026丙午流年羊刃冲日；且原局含丑戌 -> 2027丁未构丑戌未三刑
    const yangRenChart = await buildSyntheticChart({ year: '辛丑', month: '庚戌', day: '丁子'.replace('丁子', '壬子') as string, hour: '丙午' }, 'male');
    // 壬日羊刃在子(日支)，若2026丙午则流年冲原局羊刃(子) -> 羊刃冲(子)!
    const yrOut = buildBaziTopicFocusBlock({ chart: yangRenChart, question: '近期健康注意事项？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(yrOut, /2026丙午\([^)\n]*羊刃冲\(子\)/);
    assert.match(yrOut, /2027丁未\([^)\n]*构丑戌未三刑/);
  });

  test('未知时辰在专轴与预聚类保留已定三柱和待核变量，屏蔽未成年成人主题', async () => {
    // 1. epochs.length === 1（split-zi 子正换日使全天 12 候共享同一三柱）
    const topicCases = [
      ['不知时辰，看看感情婚姻如何？', '感情婚恋'],
      ['不知时辰，看看健康调养注意事项？', '健康调养'],
      ['不知时辰，看看学业考运如何？', '学业考运'],
    ] as const;

    for (const [q, label] of topicCases) {
      const res = await calculate('bazi', {
        question: q,
        currentTime: '2026-05-15T04:00:00Z',
        gender: 'female',
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
        rules: { ziHourMode: 'split-zi' },
      });
      assert.match(res.prompt.text, new RegExp(`【固定三柱专轴聚焦·${label}（待时柱核定变量）】`), `missing ${label}`);
      const block = res.prompt.text.split(`【固定三柱专轴聚焦·${label}（待时柱核定变量）】`)[1]!.split('\n\n')[0]!;
      assert.match(block, /已定三柱：/);
      assert.match(block, /待时柱变量：/);
    }

    // 通用问题 0 输出
    const generalRes = await calculate('bazi', {
      question: '不知时辰，请综合分析一下此命盘。',
      currentTime: '2026-05-15T04:00:00Z',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      rules: { ziHourMode: 'split-zi' },
    });
    assert.doesNotMatch(generalRes.prompt.text, /【固定三柱专轴聚焦/);

    // 未成年护栏：屏蔽 ganqing/caifu/shiye，放行 academic/family 且零成人术语泄漏
    const minorAdultQ = await calculate('bazi', {
      question: '孩子以后事业、财运和婚姻怎么样？',
      currentTime: '2026-05-15T04:00:00Z',
      gender: 'male',
      birth: { year: 2018, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      rules: { ziHourMode: 'split-zi' },
    });
    assert.doesNotMatch(minorAdultQ.prompt.text, /【固定三柱专轴聚焦·(?:感情婚恋|财运积蓄|事业仕途)/);
    assert.doesNotMatch(minorAdultQ.prompt.text, /婚恋|子女缘|职场晋升|资产配置|现金流|跳槽|配偶性格/);

    const minorAcadQ = await calculate('bazi', {
      question: '孩子近期学业考试和家庭关系如何？',
      currentTime: '2026-05-15T04:00:00Z',
      gender: 'male',
      birth: { year: 2018, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      rules: { ziHourMode: 'split-zi' },
    });
    assert.match(minorAcadQ.prompt.text, /【固定三柱专轴聚焦·学业考运（待时柱核定变量）】/);
    assert.doesNotMatch(minorAcadQ.prompt.text, /婚恋|子女缘|职场晋升|资产配置|现金流|跳槽|配偶性格/);

    // 2. adultCueForProfile 覆盖 caifu / shiye / academic / guaishen / house / travel / litigation 差异验证
    const cueExpectations = [
      ['今年求财积蓄如何？', /回款|变现|任财|扛财|止损/],
      ['今年健康调养注意什么？', /作息|耗神|脾胃|休养|防急躁|调养/],
      ['今年会有官非诉讼纠纷吗？', /律法|口舌|致讼|法务|和解|牵连/],
    ] as const;

    for (const [q, pattern] of cueExpectations) {
      const res = await calculate('bazi', {
        question: q,
        currentTime: '2026-05-15T04:00:00Z',
        gender: 'male',
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      });
      const clusterBlock = res.prompt.text.split('【考时预聚类与定盘核验锚点】')[1]!.split('\n\n')[0]!;
      assert.match(clusterBlock, pattern, `cluster cue did not adapt for ${q}`);
    }
  });

  test('Task 3: 八字×紫微未知时辰同题焦点速览、通用盘0输出与未成年护栏', async () => {
    // 1. 具体事项：输出【未知时辰同题焦点速览·<主题>】，含三柱基调与紫微焦点宫星曜/吉煞差异
    const cases = [
      { q: '不知时辰，看看事业仕途发展', topic: 'career' as const, header: '事业仕途', palace: '官禄' },
      { q: '不知时辰，今年求财积蓄如何', topic: 'wealth' as const, header: '求财积蓄', palace: '财帛' },
      { q: '不知时辰，感情婚恋如何', topic: 'relationships' as const, header: '感情婚恋', palace: '夫妻' },
      { q: '不知时辰，学业考运如何', header: '学业考运', palace: '官禄' },
      { q: '不知时辰，适合买房置业吗', header: '家宅置业', palace: '田宅' },
      { q: '不知时辰，适合出差迁移吗', topic: 'mobility' as const, header: '迁移出行', palace: '迁移' },
    ];

    for (const item of cases) {
      const res = await calculate('bazi-ziwei', {
        question: item.q,
        currentTime: '2026-05-15T04:00:00Z',
        gender: 'male',
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
        ...(item.topic ? { prompt: { topic: item.topic } } : {}),
      });
      assert.match(res.prompt.text, new RegExp(`【未知时辰同题焦点速览·${item.header}】`), `missing ${item.header}`);
      const block = res.prompt.text.split(`【未知时辰同题焦点速览·${item.header}】`)[1]!.split('\n\n')[0]!;
      assert.match(block, /三柱基调：/);
      assert.match(block, new RegExp(`紫微「${item.palace}」宫差异：`));
      assert.doesNotMatch(res.prompt.text, /【双盘同题互证/);
    }

    // 2. 通用盘 0 输出
    const general = await calculate('bazi-ziwei', {
      question: '不知时辰，请综合看看整体命局总览。',
      currentTime: '2026-05-15T04:00:00Z',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      prompt: { topic: 'overview' },
    });
    assert.doesNotMatch(general.prompt.text, /【未知时辰同题焦点速览/);

    // 3. 未成年人 (2018 vs anchorYear 2026 -> 8岁 < 16岁)：屏蔽成人向主题，放行学业/家庭且无成人术语
    const minorAdult = await calculate('bazi-ziwei', {
      question: '孩子以后事业、财运和感情婚姻怎么样？',
      currentTime: '2026-05-15T04:00:00Z',
      gender: 'female',
      birth: { year: 2018, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    });
    assert.doesNotMatch(minorAdult.prompt.text, /【未知时辰同题焦点速览·(?:事业仕途|求财积蓄|感情婚恋)/);

    const minorAcademic = await calculate('bazi-ziwei', {
      question: '不知时辰，学习成绩与考运如何？',
      currentTime: '2026-05-15T04:00:00Z',
      gender: 'female',
      birth: { year: 2018, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    });
    assert.match(minorAcademic.prompt.text, /【未知时辰同题焦点速览·学业考运】/);
    const minorBlock = minorAcademic.prompt.text.split('【未知时辰同题焦点速览·学业考运】')[1]!.split('\n\n')[0]!;
    assert.doesNotMatch(minorBlock, /婚恋|子女缘|职场晋升|资产配置|现金流|跳槽|配偶性格|求财|配偶/);

    const minorFamily = await calculate('bazi-ziwei', {
      question: '孩子不知时辰，家庭亲子关系如何？',
      currentTime: '2026-05-15T04:00:00Z',
      gender: 'female',
      birth: { year: 2018, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    });
    assert.match(minorFamily.prompt.text, /【未知时辰同题焦点速览·家庭六亲】/);
    const minorFamBlock = minorFamily.prompt.text.split('【未知时辰同题焦点速览·家庭六亲】')[1]!.split('\n\n')[0]!;
    assert.doesNotMatch(minorFamBlock, /婚恋|子女缘|职场晋升|资产配置|现金流|跳槽|配偶性格|求财|配偶/);

    // 4. reprompt 一致性
    const saved = JSON.parse(JSON.stringify(minorAcademic));
    const follow = await reprompt({
      method: 'bazi-ziwei',
      result: saved,
      question: '不知时辰，学习成绩与考运如何？',
      currentTime: '2026-05-15T04:00:00Z',
    });
    assert.equal(follow.prompt.text, minorAcademic.prompt.text);
  });
});
