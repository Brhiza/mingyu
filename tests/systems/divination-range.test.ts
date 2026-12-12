import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { parseDivinationRange, partitionDivinationRange } from '../../src/systems/divination-range';
import { SolarTerm, SolarTime } from 'tyme4ts';
import { divinationBoundaries } from '../../src/systems/divination-boundaries';
import { getUtcSolarTermTimestamp, getDivinationTime, getMonthLeaderByZhongqi, getSolarTermName } from '../../src/systems/calendar';
import { generateLiurenRange } from '../../src/systems/liuren';
import { calculate, reprompt } from '../../src/core';
import { buildDivinationPayload, createRunesDraw, createYapaiDraw, type DivinationFormStateSnapshot } from '../../src/app/components/divination/divination-form-helpers';
import { runesInput, yapaiInput } from '../../src/schemas/divination';
import { DomainError } from '../../src/core/domain-error-base';
import { isEffectiveLiuyaoMover } from '../../src/systems/liuyao/line-strength';
import { taiyi } from '../../src/systems/taiyi';
import { describeQimenLifetimeTiming, qimenLifetime } from '../../src/systems/qimen-lifetime';
import { resolveJinkouTargetDay } from '../../src/systems/jinkoujue/relations';
import { liuyao } from '../../src/systems/liuyao';
import { meihua } from '../../src/systems/meihua';
import { suyaoInput } from '../../src/schemas/astro-natal';
import { createUtcTimestamp } from '../../src/systems/shared/civil-time';
import { resolveCalendar } from '../../src/systems/huangji/datetime';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import worker from '../../src/worker';
import { castLiuyao, castYarrow } from '../../src/systems/liuyao/cast';
import reference from '../../src/systems/liuyao-reference.json';
import { calculateSolarTermEvidence } from '../../src/systems/astronomy/solar-term-evidence';
import { generateQimenRange } from '../../src/systems/qimen/range';
import { generateTaiyi } from '../../src/systems/taiyi/chart';

describe("divination range", () => {
  test('分段同时保留首末代表值，相同盘面跨边界合并', async () => {
    const start = Date.parse('2024-02-19T02:59:59Z'), end = start + 2000;
    const segments = await partitionDivinationRange({ start, end }, {}, { label: '测试', calculate: (timestamp) => ({ timestamp, board: '相同' }), fingerprint: (item) => item.board });
    assert.equal(segments.length, 1);
    assert.deepEqual(segments[0], { startTimestamp: start, endTimestamp: end, endExclusive: true, first: { timestamp: start, board: '相同' }, last: { timestamp: end - 1000, board: '相同' } });
  });

  test('公元早期与历表末年的交节边界不被日期构造偏移', async () => {
    for (const [year, index] of [[1, 3], [50, 3], [99, 3], [9999, 23]] as const) {
      const instant = getUtcSolarTermTimestamp(SolarTerm.fromIndex(year, index));
      assert.deepEqual(await divinationBoundaries(instant - 1000, instant + 1000, {}), [instant - 1000, instant, instant + 1000], `${year}/${index}`);
      const result = await generateLiurenRange({ start: new Date(instant - 1000).toISOString(), end: new Date(instant + 1000).toISOString() });
      assert.equal(result.branches.length, 2, `${year}/${index}`);
      assert.equal(result.branches[0].endTimestamp, instant, `${year}/${index}`);
    }
  });

  test('时辰边界分开不同盘面，未覆盖的盘面变化被拒绝', async () => {
    const start = Date.parse('2024-02-19T02:59:59Z'), end = start + 2000;
    const segments = await partitionDivinationRange({ start, end }, {}, { label: '测试', calculate: (timestamp) => timestamp, fingerprint: (timestamp) => timestamp < start + 1000 ? '前' : '后' });
    assert.deepEqual(segments.map((item) => [item.startTimestamp, item.endTimestamp]), [[start, start + 1000], [start + 1000, end]]);
    await assert.rejects(() => partitionDivinationRange({ start: start + 2000, end: start + 4000 }, {}, { label: '测试', calculate: (timestamp) => timestamp, fingerprint: String }), /未覆盖的盘面边界/);
    assert.throws(() => parseDivinationRange({ start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:01Z' }, '测试'), /不超过两小时/);
  });

  const preReformIso = '1500-03-03T10:00:00.000Z';

  test("小六壬按零点换日规则在晚子时取庚申日", async () => {
    const input = {
      question: '今晚事情如何？',
      divinationTime: '2026-06-15T15:30:00Z',
      xiaoliuren: { rule: 'common' as const, ziHourMode: '00:00' as const },
    };
    const current = await calculate('xiaoliuren', input);
    const currentData = current.data as {
      ganzhi: { year: string; month: string; day: string; hour: string };
    };
    assert.deepEqual(currentData.ganzhi, {
      year: '丙午',
      month: '甲午',
      day: '庚申',
      hour: '戊子',
    });
  });

  test("1582 年前小六壬新盘采用外推格里历", async () => {
    const input = {
      question: '古历时刻推演',
      divinationTime: preReformIso,
      xiaoliuren: { rule: 'common' as const },
    };
    const current = await calculate('xiaoliuren', input);
    const currentData = current.data as {
      lunarMonth: number;
      lunarDay: number;
      hourIndex: number;
      ganzhi: { day: string };
      calculation: { stepsText: string };
      sequence: { hour: { name: string } };
      primary: { name: string };
    };
    assert.equal(currentData.lunarMonth, 1);
    assert.equal(currentData.lunarDay, 23);
    assert.equal(currentData.ganzhi.day, '戊寅');

    // a791a181 按儒略历 1500-03-03 18:00（农历二月初四、酉时/戊子日）推导：月2、日5、时14
  });

  test('卢恩与牙牌抽满时锁定完成时刻，修改问题不改时刻、重抽刷新时刻且追问一致', async (t) => {
    const t0 = '2026-08-24T15:59:59.000Z';
    const t1 = '2026-08-24T16:00:01.000Z';
    const t2 = '2026-08-25T16:00:01.000Z';
    t.mock.timers.enable({ apis: ['Date'], now: new Date(t0) });

    // 1. 卢恩
    const runesBase = {
      method: 'runes',
      question: '工作走向如何？',
      timeMode: 'current',
      liveNowDate: new Date(),
      runesSpread: 'three',
      runesThreeMode: 'time',
      runesAllowReversed: true,
      runesDrawMode: 'interactive',
      runesDrawnCards: [],
    } as DivinationFormStateSnapshot;
    const runeCards = [
      { id: 1, runeId: 'fehu', name: 'Fehu', position: '过去', reversed: false },
      { id: 2, runeId: 'uruz', name: 'Uruz', position: '现在', reversed: true },
      { id: 3, runeId: 'ansuz', name: 'Ansuz', position: '未来', reversed: false },
    ];
    const runesPartial = createRunesDraw('three', 'time', runeCards.slice(0, 2));
    assert.equal(runesPartial.runesDrawnAt, undefined);

    t.mock.timers.setTime(Date.parse(t1));
    const runesDone = { ...runesBase, ...createRunesDraw('three', 'time', runeCards) };
    const runesPayload = runesInput.parse(buildDivinationPayload(runesDone));
    assert.equal(runesPayload.currentTime, t1);
    const runesRes = await calculate('runes', runesPayload);
    assert.equal((runesRes.data as { timestamp: number }).timestamp, Date.parse(t1));

    t.mock.timers.setTime(Date.parse(t2));
    const runesEdited = runesInput.parse(buildDivinationPayload({ ...runesDone, question: '换一个问法' }));
    assert.equal(runesEdited.currentTime, t1);
    assert.deepEqual(runesEdited, { ...runesPayload, question: '换一个问法' });

    const runesReset = createRunesDraw('three', 'time', []);
    assert.equal(runesReset.runesDrawnAt, undefined);
    assert.equal(runesInput.parse(buildDivinationPayload({ ...runesDone, ...runesReset })).currentTime, undefined);

    const runesRedrawn = runesInput.parse(buildDivinationPayload({
      ...runesDone,
      ...createRunesDraw('three', 'time', runeCards),
    }));
    assert.equal(runesRedrawn.currentTime, t2);
    assert.ok((await reprompt({ method: 'runes', result: runesRes, question: '补充追问' })).prompt.text.includes('【问题】'));

    // 2. 牙牌
    t.mock.timers.setTime(Date.parse(t0));
    const yapaiBase = {
      method: 'yapai',
      question: '此事可成否？',
      timeMode: 'current',
      liveNowDate: new Date(),
      yapaiSpread: 'single-set',
      yapaiDrawMode: 'interactive',
      yapaiDrawnCards: [],
    } as DivinationFormStateSnapshot;
    const yapaiCards = [
      { id: 1, name: '天牌一' },
      { id: 2, name: '天牌二' },
      { id: 3, name: '地牌三' },
    ];
    const yapaiPartial = createYapaiDraw('single-set', yapaiCards.slice(0, 2));
    assert.equal(yapaiPartial.yapaiDrawnAt, undefined);

    t.mock.timers.setTime(Date.parse(t1));
    const yapaiDone = { ...yapaiBase, ...createYapaiDraw('single-set', yapaiCards) };
    const yapaiPayload = yapaiInput.parse(buildDivinationPayload(yapaiDone));
    assert.equal(yapaiPayload.currentTime, t1);
    const yapaiRes = await calculate('yapai', yapaiPayload);
    assert.equal((yapaiRes.data as { timestamp: number }).timestamp, Date.parse(t1));

    t.mock.timers.setTime(Date.parse(t2));
    const yapaiEdited = yapaiInput.parse(buildDivinationPayload({ ...yapaiDone, question: '再问细节' }));
    assert.equal(yapaiEdited.currentTime, t1);
    assert.deepEqual(yapaiEdited, { ...yapaiPayload, question: '再问细节' });

    const yapaiReset = createYapaiDraw('single-set', []);
    assert.equal(yapaiReset.yapaiDrawnAt, undefined);
    assert.equal(yapaiInput.parse(buildDivinationPayload({ ...yapaiDone, ...yapaiReset })).currentTime, undefined);

    const yapaiRedrawn = yapaiInput.parse(buildDivinationPayload({
      ...yapaiDone,
      ...createYapaiDraw('single-set', yapaiCards),
    }));
    assert.equal(yapaiRedrawn.currentTime, t2);
    assert.ok((await reprompt({ method: 'yapai', result: yapaiRes, question: '补充追问' })).prompt.text.includes('【问题】'));
  });

  test('改历前太乙时计真太阳时范围沿用盘面历史历法时钟切分且与 calculate/reprompt 一致', async () => {
    const input = {
      question: '测试 1582-09-21 太乙时计真太阳时范围',
      range: { start: '1582-09-21T09:30:00+08:00', end: '1582-09-21T11:20:00+08:00' },
      taiyi: { scope: 'hour' as const, timeStandard: 'true-solar' as const, longitude: 120 },
    };
    const result = await calculate('taiyi', input);
    assert.equal(result.data.branches.length, 2);
    assert.equal(new Date(result.data.branches[0]!.endTimestamp).toISOString(), '1582-09-21T02:49:50.000Z');
    assert.equal(result.data.branches[1]!.startTimestamp, result.data.branches[0]!.endTimestamp);
    const followed = await reprompt({ method: 'taiyi', question: '继续核对两段差异', result });
    assert.match(followed.prompt.text, /【分支 1】/);
    assert.match(followed.prompt.text, /【分支 2】/);
  });

  test('Layer 4 Hardening: 六爻有效动爻排除休囚动化回头克', () => {
    assert.equal(isEffectiveLiuyaoMover({ isChanging: true, seasonState: '休', changeRelations: ['回头克'] }), false);
    assert.equal(isEffectiveLiuyaoMover({ isChanging: true, seasonState: '旺', changeRelations: ['回头克'] }), true);
    assert.equal(isEffectiveLiuyaoMover({ isChanging: true, seasonState: '旺', changeRelations: ['回头生'] }), true);
  });

  test('Layer 4 Hardening: 太乙在历史公历/儒略历切换前日期正常排盘', async () => {
    const res = await taiyi({
      taiyi: { scope: 'day', date: '1582-10-04T04:00:00Z' },
      question: '太乙日计占问',
    });
    assert.ok(res.data && res.prompt.text.includes('太乙'));
  });

  test('Layer 4 Hardening: 奇门终身局按当地时区取流年并校验年份边界', async () => {
    const lifetime = await qimenLifetime({
      birth: { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, timeZoneId: 'America/New_York' },
      gender: 'male',
      method: 'zhuanpan',
      scope: 'hour',
      question: '流年运势',
    });
    // UTC 2025-01-01T03:00:00Z 在纽约为 2024-12-31 22:00（仍属 2024 年）
    const ny2024End = Date.UTC(2025, 0, 1, 3, 0, 0);
    const timing = describeQimenLifetimeTiming(lifetime.data, ny2024End);
    assert.ok(timing && timing.includes('甲辰流年'));

    assert.throws(
      () => describeQimenLifetimeTiming(lifetime.data, Date.UTC(2205, 0, 1)),
      (e: unknown) => e instanceof DomainError,
    );
  });

  test('Layer 4 Hardening: 金口诀目标日日期格式化正确', () => {
    const target = resolveJinkouTargetDay(Date.UTC(2024, 1, 28, 4, 0, 0), '明天出行如何？');
    assert.equal(target?.dateStr, '2024-02-29');
  });

  test('Layer 4 Round 2: 六爻梅花真太阳时提示词展示校正钟表且金口诀晚子时明日同日不差1天', async () => {
    const ly = await liuyao({
      divinationTime: '2026-05-01T15:10:00Z', // 北京时间 23:10
      liuyao: {
        method: 'manual',
        yaos: [7, 7, 7, 7, 7, 7],
        timeStandard: 'true-solar',
        longitude: 100, // 经度差 -80 分钟 -> 真太阳时约 21:53
      },
      question: '测试真太阳时显示',
    }, '2026-05-01T15:10:00Z');
    assert.ok(!ly.prompt.text.includes('2026-05-01 23:10:00'));
    assert.ok(ly.prompt.text.includes('2026-05-01 21:5'));

    const mh = await meihua({
      divinationTime: '2026-05-01T04:00:00Z', // 北京时间 12:00
      meihua: {
        method: 'time',
        timeStandard: 'true-solar',
        longitude: -120, // 经度差 -960 分钟 -> 前一日约 20:00
      },
      question: '测试梅花真太阳时显示',
    }, '2026-05-01T04:00:00Z');
    assert.ok(mh.prompt.text.includes('2026-04-30 20:'));

    // 2024-02-28 23:10 北京时间 (UTC 15:10) 问「明天」-> 目标日应为 2024-02-29 及对应 2024-02-29 正午日干支
    const target = resolveJinkouTargetDay(Date.UTC(2024, 1, 28, 15, 10, 0), '明天顺利吗？');
    const expected = resolveJinkouTargetDay(Date.UTC(2024, 1, 29, 4, 0, 0), '今天');
    assert.equal(target?.dateStr, '2024-02-29');
    assert.equal(target?.dayGanZhi, '癸亥');
    assert.equal(expected, undefined);
  });

  test('梅花与小六壬支持不确定时间范围 range 排盘与 reprompt，宿曜拒绝缺小时但有分钟的输入', async () => {
    const currentTime = '2026-05-01T12:00:00Z';
    const range = { start: '2026-05-01T04:30:00Z', end: '2026-05-01T05:30:00Z' }; // 北京 12:30–13:30 跨午/未时

    const mhRange = await calculate('meihua', { range, meihua: { method: 'time' }, question: '范围梅花测试', currentTime });
    assert.equal(mhRange.data.kind, 'range');
    assert.equal(mhRange.data.branches.length, 2);
    const mhReplay = await reprompt({ method: 'meihua', result: mhRange, question: '追问梅花范围', currentTime });
    assert.ok(mhReplay.prompt.text.includes('【分支 2】'));

    const xlrRange = await calculate('xiaoliuren', { range, xiaoliuren: { rule: 'common' }, question: '范围小六壬测试', currentTime });
    assert.equal(xlrRange.data.kind, 'range');
    assert.equal(xlrRange.data.branches.length, 2);
    const xlrReplay = await reprompt({ method: 'xiaoliuren', result: xlrRange, question: '追问小六壬范围', currentTime });
    assert.ok(xlrReplay.prompt.text.includes('【分支 2】'));

    assert.equal(suyaoInput.safeParse({
      question: '宿曜',
      person1: { year: 1995, month: 5, day: 10, minute: 30, timezone: 8 },
    }).success, false);
  });
});

describe("huangji range", () => {
  const now = '2025-01-01T00:00:00Z';
  function termTime(year: number, index: number) {
    const t = SolarTerm.fromIndex(year, index).getJulianDay().getSolarTime();
    return createUtcTimestamp(t.getYear(), t.getMonth() - 1, t.getDay(), t.getHour() - 8, t.getMinute(), t.getSecond());
  }

  test('皇极真太阳时以实际占时定节气和皇极日序', async () => {
    for (let index = 0; index < 24; index++) for (const delta of [-1000, 1000]) for (const longitude of [75, 116.4, 150]) {
      const date = new Date(termTime(2024, index) + delta), corrected = new Date(trueSolarTime(date, longitude).effectiveTimestamp);
      const result = await calculate('huangji-jingshi', { question: '问题', currentTime: now, huangji: { mode: 'datetime', date: date.toISOString(), timeStandard: 'true-solar', longitude } });
      const actual = result.data.chart.dateTimeForecast;
      assert.match(result.prompt.text, /真太阳时钟表/);
      assert.match(result.prompt.text, /节气、皇极年及日序依据实际占时/);
      assert.doesNotMatch(actual.calculationChain[0], /按北京时间起盘/);
    }
  });

  test('皇极日序在交节后每个真实 24 小时边界切分', async () => {
    for (let index = 0; index < 24; index++) for (const day of [0, 1, 5, 10, 13]) {
      const at = termTime(2024, index) + day * 86_400_000;
      const result = await calculate('huangji-jingshi', { question: '问题', currentTime: now,
        range: { start: new Date(at - 1000).toISOString(), end: new Date(at + 1000).toISOString() }, huangji: { mode: 'datetime' } });
      const branches = (result.data as any).branches;
      assert.equal(branches.length, 2, `${index}/${day}`);
      assert.equal(branches[0].endTimestamp, at);
      assert.notDeepEqual(branches[0].chart.dateTimeForecast.calendar, branches[1].chart.dateTimeForecast.calendar);
    }
  });

  test('范围逐秒验证四小时时段、交节及皇极日序，分支首盘等于单盘', async () => {
    const cases = [
      { start: '2024-02-19T03:00:00Z', settings: { mode: 'datetime' as const } },
      { start: '2024-02-19T03:00:00Z', settings: { mode: 'datetime' as const, timeStandard: 'true-solar' as const, longitude: 116.4 } },
      { start: '2024-02-04T15:00:00Z', settings: { mode: 'datetime' as const, timeStandard: 'true-solar' as const, longitude: 75 } },
    ];
    for (const { start, settings } of cases) {
      const from = Date.parse(start), end = from + 7_200_000, range = { start, end: new Date(end).toISOString() };
      const result = await calculate('huangji-jingshi', { question: '问题', currentTime: now, range, huangji: settings });
      const branches = (result.data as any).branches;
      assert.match(result.prompt.text, /该分支起点的代表时刻/);
      for (const branch of branches) {
        const single = await calculate('huangji-jingshi', { question: '问题', currentTime: now, huangji: { ...settings, date: new Date(branch.startTimestamp).toISOString() } });
        assert.deepEqual(branch.chart, single.data.chart);
      }
      for (let timestamp = from; timestamp < end; timestamp += 1000) {
        const branch = branches.find((item: any) => item.startTimestamp <= timestamp && timestamp < item.endTimestamp);
        assert.ok(branch, `${start}/${timestamp}`);
        const actual = new Date(timestamp), adjusted = settings.timeStandard === 'true-solar' ? new Date(trueSolarTime(actual, settings.longitude).effectiveTimestamp) : actual;
        const expected = resolveCalendar(adjusted, actual), calendar = branch.chart.dateTimeForecast.calendar;
        for (const key of ['forecastYear', 'activeSolarTerm', 'actualDayInSolarTerm', 'mappedDayInSolarTerm', 'monthIndex', 'dayOfMonth', 'dayOfYear', 'hourSegment'] as const) assert.equal(calendar[key], expected[key], `${start}/${timestamp}/${key}`);
      }
    }
  });

  test('保存范围和单盘可追问，拒绝篡改、错误时间口径及不支持的组合', async () => {
    const range = { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' }, settings = { mode: 'datetime', timeStandard: 'true-solar', longitude: 116.4 };
    const saved = JSON.parse(JSON.stringify(await calculate('huangji-jingshi', { question: '问题', currentTime: now, range, huangji: settings })));
    assert.equal(saved.data.kind, 'range');
    assert.match((await reprompt({ method: 'huangji-jingshi', result: saved, question: '继续问' })).prompt.text, /继续问/);
    for (const mutate of [
      (data: any) => { data.branches[0].endTimestamp += 1000; },
      (data: any) => { data.branches[0].chart.dateTimeForecast.calendar.hourSegment = 99; },
      (data: any) => { data.branches[0].chart.timeContext.longitude += 1; },
      (data: any) => { data.source.endExclusive = false; },
    ]) {
      const bad = structuredClone(saved); mutate(bad.data);
      await assert.rejects(() => reprompt({ method: 'huangji-jingshi', result: bad, question: '追问' }));
    }
    const single = JSON.parse(JSON.stringify(await calculate('huangji-jingshi', { question: '问题', currentTime: now, huangji: { ...settings, date: range.start } })));
    assert.match((await reprompt({ method: 'huangji-jingshi', result: single, question: '追问' })).prompt.text, /真太阳时/);
    single.data.input.longitude = 0;
    await assert.rejects(() => reprompt({ method: 'huangji-jingshi', result: single, question: '追问' }));
    await assert.rejects(() => calculate('huangji-jingshi', { question: '问题', huangji: { mode: 'datetime' } }));
    await assert.rejects(() => calculate('huangji-jingshi', { question: '问题', range, huangji: { mode: 'datetime', date: range.start } }));
    await assert.rejects(() => calculate('huangji-jingshi', { question: '问题', range, huangji: { mode: 'year', year: 2024 } }));
    await assert.rejects(() => calculate('huangji-jingshi', { question: '问题', range, huangji: { mode: 'datetime', timeStandard: 'true-solar' } }));
    const pillars = getDivinationTime(new Date(range.start)).ganzhi;
    await assert.rejects(() => calculate('huangji-jingshi', { question: '问题', range: { ...range, pillars: { ...pillars, hour: '甲子' } }, huangji: { mode: 'datetime' } }));
  });

  test('Worker HTTP 和 MCP 提供真太阳时范围及原盘追问', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'huangji-jingshi' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { question: '问题', currentTime: now, range: { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' }, huangji: { mode: 'datetime', timeStandard: 'true-solar', longitude: 116.4 } };
    const response = await send('/api/calculate', { method: 'huangji-jingshi', input }); assert.equal(response.status, 200);
    const saved = await response.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'huangji-jingshi', arguments: input } });
    assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
    assert.equal((await send('/api/prompt', { method: 'huangji-jingshi', result: saved, question: '追问' })).status, 200);
  });
});

describe("liuren range", () => {
  const currentTime = '2025-01-01T00:00:00Z';
  const rain = { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' };

  test('全年二十四节气按实际交节秒分段，分支课盘等于独立单盘', async () => {
    for (let index = 0; index < 24; index++) {
      const t = SolarTerm.fromIndex(2024, index).getJulianDay().getSolarTime();
      const instant = Date.UTC(t.getYear(), t.getMonth() - 1, t.getDay(), t.getHour() - 8, t.getMinute(), t.getSecond());
      const range = { start: new Date(instant - 1000).toISOString(), end: new Date(instant + 1000).toISOString() };
      const settings = index % 2 ? { timeStandard: 'true-solar' as const, longitude: 75 } : {};
      const result = await calculate('liuren', { question: '问题', currentTime, range, liuren: settings });
      const data = result.data as any;
      assert.equal(data.branches.length, 2, String(index));
      assert.equal(data.branches[0].endTimestamp, instant);
      for (const branch of data.branches) {
        const single = await calculate('liuren', { question: '问题', currentTime, divinationTime: new Date(branch.startTimestamp).toISOString(), liuren: settings });
        const { pointSnapshotTime: _pointSnapshotTime, ...singleData } = single.data as Record<string, unknown>;
        assert.deepEqual(branch.data, singleData);
      }
    }
  });

  test('两小时范围逐秒覆盖北京时间和真太阳时的日时、节气与月将', async () => {
    const cases = [
      { start: rain.start, settings: {} },
      { start: rain.start, settings: { timeStandard: 'true-solar' as const, longitude: 116.4 } },
      { start: '2024-02-04T15:00:00Z', settings: { timeStandard: 'true-solar' as const, longitude: 75 } },
      { start: '2024-12-21T09:00:00Z', settings: { timeStandard: 'true-solar' as const, longitude: 180 } },
    ];
    for (const { start, settings } of cases) {
      const from = Date.parse(start), end = from + 7_200_000;
      const range = await generateLiurenRange({ start, end: new Date(end).toISOString() }, settings);
      assert.equal(range.branches[0].startTimestamp, from);
      assert.equal(range.branches.at(-1)?.endTimestamp, end);
      for (let i = 1; i < range.branches.length; i++) assert.equal(range.branches[i - 1].endTimestamp, range.branches[i].startTimestamp);
      for (let timestamp = from; timestamp < end; timestamp += 1000) {
        const branch = range.branches.find((item) => item.startTimestamp <= timestamp && timestamp < item.endTimestamp)!;
        const actual = getDivinationTime(new Date(timestamp)).ganzhi;
        const corrected = settings.timeStandard === 'true-solar' ? getDivinationTime(new Date(trueSolarTime(new Date(timestamp), settings.longitude).effectiveTimestamp)).ganzhi : actual;
        assert.deepEqual(branch.data.ganzhi, { ...corrected, year: actual.year, month: actual.month }, `${start}/${timestamp}`);
        assert.equal(branch.data.monthLeader, getMonthLeaderByZhongqi(timestamp));
        assert.ok(branch.data.lessonSummary?.includes(getSolarTermName(timestamp)));
      }
    }
  });

  test('范围追问复用所有分支，校验四柱、边界、时间口径及课盘', async () => {
    const settings = { timeStandard: 'true-solar', longitude: 116.4 };
    const saved = JSON.parse(JSON.stringify(await calculate('liuren', { question: '问题', currentTime, range: rain, liuren: settings })));
    assert.equal(saved.data.kind, 'range');
    assert.ok(saved.data.branches.length > 1);
    for (const branch of saved.data.branches) {
      assert.equal('evidence' in branch.data.evidenceAnalysis, false);
      assert.equal('promptText' in branch.data.evidenceAnalysis, false);
      assert.equal(branch.data.evidenceAnalysis.platePositionFacts.length, 12);
      assert.equal(branch.data.evidenceAnalysis.transmissions.length, 3);
    }
    assert.match(saved.prompt.text, /该分支起点的代表时刻/);
    saved.data.branches[0].data.evidenceAnalysis = { fake: '伪造' };
    const next = await reprompt({ method: 'liuren', result: saved, question: '继续问' });
    assert.match(next.prompt.text, /继续问/);
    assert.doesNotMatch(next.prompt.text, /伪造/);
    for (const mutate of [
      (data: any) => { data.branches[0].endTimestamp += 1000; },
      (data: any) => { data.branches[0].data.fourLessons[0].upper = '伪造'; },
      (data: any) => { data.branches[0].data.timeContext.longitude = 0; },
      (data: any) => { data.source.endExclusive = false; },
    ]) {
      const bad = structuredClone(saved); mutate(bad.data);
      await assert.rejects(() => reprompt({ method: 'liuren', result: bad, question: '追问' }));
    }
    const pillars = getDivinationTime(new Date(rain.start)).ganzhi;
    await assert.rejects(() => calculate('liuren', { question: '问题', range: { ...rain, pillars: { ...pillars, hour: '甲子' } } }));
    await assert.rejects(() => calculate('liuren', { question: '问题', range: rain, divinationTime: rain.start }));
    await assert.rejects(() => calculate('liuren', { question: '问题', range: { ...rain, end: '2024-02-19T05:00:01Z' } }));
    await assert.rejects(() => calculate('liuren', { question: '问题', range: { ...rain, start: '2024-02-19T03:00:00.500Z' } }));
    await assert.rejects(() => calculate('liuren', { question: '问题', range: rain, liuren: { timeStandard: 'true-solar' } }));
  });

  test('Worker HTTP 和 MCP 可计算范围并基于原区间追问', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'liuren' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { question: '问题', currentTime, range: rain, liuren: { timeStandard: 'true-solar', longitude: 116.4 } };
    const response = await send('/api/calculate', { method: 'liuren', input });
    assert.equal(response.status, 200); const saved = await response.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'liuren', arguments: input } });
    assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
    assert.equal((await send('/api/prompt', { method: 'liuren', result: saved, question: '追问' })).status, 200);
  });
});

describe("liuyao range", () => {
  const currentTime = '2025-01-01T00:00:00Z';
  const range = { start: '2024-02-04T07:00:00Z', end: '2024-02-04T09:00:00Z' };
  const request = (liuyao: Record<string, unknown>, interval = range) => ({ question: '所问之事', currentTime, range: interval, liuyao });

  test('四种起卦方式跨节气时间范围共享一次卦象，保存后可追问', async () => {
    const splits = castYarrow().lines.flatMap((line) => line.changes.map((change) => change.left));
    const methods = [{ method: 'time' }, { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] }, { method: 'coins' },
      { method: 'coins', coinThrows: Array.from({ length: 6 }, () => ({ coins: [2, 2, 3], total: 7 })) },
      { method: 'yarrow' }, { method: 'yarrow', yarrowSplits: splits }];
    for (const liuyao of methods) {
      const saved = JSON.parse(JSON.stringify(await calculate('liuyao', request(liuyao))));
      assert.equal(saved.data.kind, 'range');
      assert.ok(saved.data.branches.length > 1);
      const original = saved.data.branches[0].data;
      for (const branch of saved.data.branches) {
        assert.deepEqual(branch.data.yaoArray, original.yaoArray);
        assert.deepEqual(branch.data.generation, original.generation);
      }
      if (liuyao.method === 'time') {
        assert.deepEqual(original.yaoArray, castLiuyao(Date.parse(range.start), { method: 'time' }).yaos);
        assert.equal(original.generation.coinThrows, undefined);
        assert.equal(original.evidenceAnalysis.generationFact.methodLabel, '时间起卦');
        assert.match(original.evidenceAnalysis.generationFact.promptText, /未实摇铜钱/);
        assert.match(saved.prompt.text, /起点只是取数代表/);
      }
      if (liuyao.method === 'coins') assert.equal(original.generation.coinSource, 'coinThrows' in liuyao ? 'user-record' : 'simulated');
      assert.match(saved.prompt.text, /分支代表时刻：/);
      assert.doesNotMatch(saved.prompt.text, /【时间】\n起卦：/);
      const follow = await reprompt({ method: 'liuyao', result: saved, question: '继续追问', prompt: { liuyaoTemplate: 'shiye' } });
      assert.match(follow.prompt.text, /继续追问/);
      assert.ok(follow.prompt.text.includes(reference.templates.shiye.split('；')[0]));
      assert.ok(saved.data.branches.every((branch: any) => branch.data.evidenceAnalysis.topic === 'general'));
      assert.ok(follow.prompt.text.includes(original.originalName));
      assert.doesNotMatch(JSON.stringify(saved), /"(?:seed|samples|randomTrace)"|随机轨迹|随机种子|\breplay\b/i);
    }
  });

  test('旧版范围卦盘追问可重新列出两个同支的月卦身落点', async () => {
    const saved = JSON.parse(JSON.stringify(await calculate('liuyao', request({ method: 'manual', yaos: [8, 7, 7, 8, 8, 8] }))));
    for (const branch of saved.data.branches) {
      assert.equal(branch.data.guaShen.position, 3);
      assert.deepEqual(branch.data.evidenceAnalysis.guaShenAll.map(({ position }: { position: number }) => position), [3, 6]);
      delete branch.data.evidenceAnalysis.guaShenAll;
    }
    const follow = await reprompt({ method: 'liuyao', result: saved, question: '继续追问' });
    assert.match(follow.prompt.text, /月卦身：酉（官鬼），落第3爻/);
    assert.match(follow.prompt.text, /月卦身：酉（官鬼），落第6爻/);
  });

  test('范围分支覆盖节气、子时和不同固定时区的全部秒数', async () => {
    const cases = [
      { range, offset: 480 },
      { range: { start: '2024-02-09T14:30:00Z', end: '2024-02-09T16:30:00Z' }, offset: 480 },
      { range: { start: '2024-06-10T16:00:00Z', end: '2024-06-10T18:00:00Z' }, offset: 345 },
    ];
    for (const item of cases) {
      const saved = await calculate('liuyao', request({ method: 'manual', yaos: [6, 7, 8, 9, 7, 8], timezoneOffsetMinutes: item.offset }, item.range));
      const branches = saved.data.branches;
      assert.equal(branches[0].startTimestamp, Date.parse(item.range.start));
      assert.equal(branches.at(-1).endTimestamp, Date.parse(item.range.end));
      for (let timestamp = Date.parse(item.range.start); timestamp < Date.parse(item.range.end); timestamp += 1000) {
        const matching = branches.filter((branch: any) => branch.startTimestamp <= timestamp && timestamp < branch.endTimestamp);
        assert.equal(matching.length, 1);
        const branch = matching[0], wall = new Date(timestamp + item.offset * 60_000);
        const lunar = SolarTime.fromYmdHms(wall.getUTCFullYear(), wall.getUTCMonth() + 1, wall.getUTCDate(), wall.getUTCHours(), wall.getUTCMinutes(), wall.getUTCSeconds()).getLunarHour().getLunarDay();
        assert.deepEqual(branch.data.ganzhi, getDivinationTime(new Date(timestamp), item.offset).ganzhi);
        assert.deepEqual(branch.background.solar, { year: wall.getUTCFullYear(), month: wall.getUTCMonth() + 1, day: wall.getUTCDate() });
        assert.equal(branch.background.lunar.day, lunar.getDay());
        assert.equal(branch.background.lunar.month, Math.abs(lunar.getLunarMonth().getMonth()));
        assert.equal(branch.background.solarTerm, getSolarTermName(timestamp));
      }
    }
  });

  test('随机起卦只抽一次，追问不再调用随机源且拒绝被篡改的分支', async () => {
    const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    let calls = 0;
    try {
      Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues(values: Uint32Array) { calls++; values.fill(0); return values; } } });
      const saved = JSON.parse(JSON.stringify(await calculate('liuyao', request({ method: 'coins' }))));
      assert.equal(calls, 18);
      await reprompt({ method: 'liuyao', result: saved, question: '追问一' });
      await reprompt({ method: 'liuyao', result: saved, question: '追问二' });
      assert.equal(calls, 18);
      for (const mutate of [
        (data: any) => { data.branches[0].endTimestamp += 1000; },
        (data: any) => { data.branches[0].data.generation.coinThrows[0].total = 9; },
        (data: any) => { data.branches.at(-1).data.ganzhi.day = '甲子'; },
        (data: any) => { data.branches[0].background.solarTerm = '伪造'; },
        (data: any) => { data.source.endExclusive = false; },
        (data: any) => { data.input.liuyao.method = 'manual'; },
        (data: any) => { data.branches[0].data.generation.coinSource = 'user-record'; },
      ]) {
        const bad = structuredClone(saved); mutate(bad.data);
        await assert.rejects(() => reprompt({ method: 'liuyao', result: bad, question: '追问' }));
      }
      saved.data.branches[0].data.evidenceAnalysis = { fake: '伪造证据' };
      assert.doesNotMatch((await reprompt({ method: 'liuyao', result: saved, question: '追问' })).prompt.text, /伪造证据/);
    } finally {
      if (originalCrypto) Object.defineProperty(globalThis, 'crypto', originalCrypto); else Reflect.deleteProperty(globalThis, 'crypto');
    }
    await assert.rejects(() => calculate('liuyao', { ...request({ method: 'time' }), divinationTime: range.start }));
    await assert.rejects(() => calculate('liuyao', request({ method: 'time' }, { ...range, end: '2024-02-04T09:00:01Z' })));
    await assert.rejects(() => calculate('liuyao', request({ method: 'time' }, { ...range, pillars: { year: '甲子', month: '甲子', day: '甲子', hour: '甲子' } } as typeof range)));
  });

  test('Worker HTTP 与 MCP 均可计算和追问六爻范围', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'liuyao' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = request({ method: 'coins' });
    const response = await send('/api/calculate', { method: 'liuyao', input });
    assert.equal(response.status, 200); const saved = await response.json();
    assert.equal((await send('/api/prompt', { method: 'liuyao', result: saved, question: '追问' })).status, 200);
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'liuyao', arguments: input } });
    assert.equal((await mcp.json()).result.structuredContent.data.kind, 'range');
  });
});

describe("qimen range", () => {
  const rain = { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' };
  const currentTime = '2025-01-01T00:00:00Z';

  test('全年所有交节、五日和十日边界正确切分', async () => {
    for (let index = 0; index < 24; index++) for (const day of [0, 5, 10]) {
      const timestamp = calculateSolarTermEvidence(2024, index).utcTimestamp + day * 86_400_000;
      const range = await generateQimenRange({ start: new Date(timestamp - 1000).toISOString(), end: new Date(timestamp + 1000).toISOString() }, { scope: 'hour', method: 'feipan', juMethod: 'zhirun' });
      assert.equal(range.branches.length, 2, `${index}/${day}`);
      assert.equal(range.branches[0].endTimestamp, timestamp);
    }
  });

  test('交节秒按半开区间切分四种层级，分支保持完整盘面及月相采样', async () => {
    for (const scope of ['hour', 'day', 'month', 'year']) {
      const result = await calculate('qimen', { question: '事业', currentTime, range: rain, qimen: { scope, method: 'feipan' } });
      const data = result.data as any;
      assert.equal(data.kind, 'range');
      assert.equal(data.status, 'conditional');
      assert.equal(data.branches.length, 2);
      assert.deepEqual(data.branches.map((branch: any) => branch.data.timeInfo.solarTerm), ['立春', '雨水']);
      assert.equal(data.branches[0].endTimestamp, Date.parse('2024-02-19T04:13:12Z'));
      assert.equal(data.branches[1].startTimestamp, data.branches[0].endTimestamp);
      assert.equal(data.branches[0].moonPhaseEvidence.start.utcTimestamp, Date.parse(rain.start));
      assert.equal(data.branches[1].moonPhaseEvidence.end.utcTimestamp, Date.parse(rain.end) - 1000);
      assert.match(result.prompt.text, /分支 1/);
      assert.match(result.prompt.text, /分支 2/);
      assert.match(result.prompt.text, /起点含、终点不含/);
      if (scope === 'hour' || scope === 'day') assert.match(result.prompt.text, /月相连续变化/);
    }
  });

  test('稳定时段和午夜合并，子初、时辰及节气五日阶段在边界切分', async () => {
    async function run(start: string, end: string, scope = 'hour') {
      return (await calculate('qimen', { question: '问题', currentTime, range: { start, end }, qimen: { scope } })).data as any;
    }
    const stable = await run('2024-02-19T01:00:00Z', '2024-02-19T03:00:00Z');
    assert.equal(stable.status, 'stable');
    assert.equal(stable.branches.length, 1);
    const midnight = await run('2024-02-04T15:00:00Z', '2024-02-04T17:00:00Z');
    assert.equal(midnight.status, 'stable');
    const lateZi = await run('2024-02-04T14:59:59Z', '2024-02-04T15:00:01Z');
    assert.deepEqual(lateZi.branches.map((branch: any) => branch.data.seasonality.dayOfficer), ['成', '收']);
    const hour = await run('2024-02-19T02:59:59Z', '2024-02-19T03:00:01Z');
    assert.equal(hour.branches.length, 2);
    assert.notEqual(hour.branches[0].data.ganzhi.hour, hour.branches[1].data.ganzhi.hour);
    const phase = calculateSolarTermEvidence(2024, 3).utcTimestamp + 5 * 86_400_000;
    const from = new Date(phase - 1000).toISOString(), to = new Date(phase + 1000).toISOString();
    const phased = await run(from, to);
    assert.deepEqual(phased.branches.map((branch: any) => branch.data.seasonality.jieQiPhase.phase), ['上元', '中元']);
    const monthly = await run(from, to, 'month');
    assert.equal(monthly.status, 'stable');
    const upper = await run('2200-01-20T07:17:07Z', '2200-01-20T07:17:09Z');
    assert.equal(upper.branches[0].endTimestamp, Date.parse('2200-01-20T07:17:08Z'));
  });

  test('可选四柱、区间限制与复用时篡改校验', async () => {
    const pillars = getDivinationTime(new Date(rain.start)).ganzhi;
    const result = await calculate('qimen', { question: '问题', currentTime, range: { ...rain, pillars } });
    const saved = JSON.parse(JSON.stringify(result));
    saved.data.branches[0].data.evidenceAnalysis.palaceFacts[0].promptText = '伪造证据';
    const next = await reprompt({ method: 'qimen', result: saved, question: '继续问' });
    assert.match(next.prompt.text, /继续问/);
    assert.doesNotMatch(next.prompt.text, /伪造证据/);
    for (const mutate of [
      (d: any) => { d.branches[0].data.zhiFu = '伪造值符'; },
      (d: any) => { d.branches[0].endTimestamp += 1000; },
      (d: any) => { d.branches[1].moonPhaseEvidence.end.illuminationPercent = -1; },
      (d: any) => { d.source.endExclusive = false; },
    ]) {
      const altered = structuredClone(saved); mutate(altered.data);
      await assert.rejects(() => reprompt({ method: 'qimen', result: altered, question: '继续问' }));
    }
    await assert.rejects(() => calculate('qimen', { question: '问题', range: { ...rain, pillars: { ...pillars, hour: '甲子' } } }));
    await assert.rejects(() => calculate('qimen', { question: '问题', range: { ...rain, end: '2024-02-19T05:00:01Z' } }));
    await assert.rejects(() => calculate('qimen', { question: '问题', range: { ...rain, start: '2024-02-19T03:00:00.500Z' } }));
    await assert.rejects(() => calculate('qimen', { question: '问题', range: rain, divinationTime: rain.start }));
    await assert.rejects(() => calculate('qimen', { question: '问题', range: rain, qimen: { timeStandard: 'true-solar' } }));
  });

  test('Worker HTTP 和 MCP 接收范围并可基于原区间追问', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qimen' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { question: '问题', currentTime, range: rain, qimen: { method: 'feipan', scope: 'hour' } };
    const response = await send('/api/calculate', { method: 'qimen', input });
    assert.equal(response.status, 200);
    const saved = await response.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qimen', arguments: input } });
    assert.equal(mcp.status, 200);
    assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
    assert.equal((await send('/api/prompt', { method: 'qimen', result: saved, question: '继续问' })).status, 200);
  });

  test('真太阳时范围逐秒覆盖修正时辰与日界，并保留真实交节', async () => {
    const cases = [
      { start: '2024-02-19T03:00:00Z', longitude: 116.4 },
      { start: '2024-02-04T15:00:00Z', longitude: 120 },
      { start: '2024-06-20T14:00:00Z', longitude: -180 },
      { start: '2024-12-21T09:00:00Z', longitude: 180 },
      { start: '2025-01-01T00:00:00Z', longitude: -73.9 },
    ];
    for (const { start, longitude } of cases) {
      const from = Date.parse(start), end = from + 2 * 3_600_000;
      const input = { question: '问题', currentTime, range: { start, end: new Date(end).toISOString() }, qimen: { timeStandard: 'true-solar', longitude } };
      const result = await calculate('qimen', input);
      const data = result.data as any;
      assert.match(result.prompt.text, /真太阳时/);
      for (const branch of data.branches) {
        const single = await calculate('qimen', { question: '问题', currentTime, divinationTime: new Date(branch.startTimestamp).toISOString(), qimen: input.qimen });
        const { pointSnapshotTime: _pointSnapshotTime, ...singleData } = single.data as Record<string, unknown>;
        assert.deepEqual(branch.data, singleData);
        assert.equal(branch.moonPhaseEvidence.start.utcTimestamp, branch.startTimestamp);
        assert.equal(branch.moonPhaseEvidence.end.utcTimestamp, branch.endTimestamp - 1000);
      }
      // Independent second-by-second check of all four pillars catches misplaced or missing cuts.
      for (let t = from; t < end; t += 1000) {
        const branch = data.branches.find((item: any) => item.startTimestamp <= t && t < item.endTimestamp);
        assert.ok(branch, `${start}/${longitude}/${t}`);
        const corrected = getDivinationTime(new Date(trueSolarTime(new Date(t), longitude).effectiveTimestamp)).ganzhi;
        const actual = getDivinationTime(new Date(t)).ganzhi;
        assert.deepEqual(branch.data.ganzhi, { ...corrected, year: actual.year, month: actual.month }, `${start}/${longitude}/${t}`);
      }
    }
    const result = await calculate('qimen', { question: '问题', currentTime, range: rain, qimen: { timeStandard: 'true-solar', longitude: 116.4 } });
    const branches = (result.data as any).branches;
    assert.deepEqual(branches.map((item: any) => item.startTimestamp), [Date.parse(rain.start), Date.parse('2024-02-19T03:28:17Z'), Date.parse('2024-02-19T04:13:12Z')]);
    const saved = JSON.parse(JSON.stringify(result));
    assert.match((await reprompt({ method: 'qimen', result: saved, question: '继续问' })).prompt.text, /继续问/);
    saved.data.branches[1].data.timeContext.longitude = 0;
    await assert.rejects(() => reprompt({ method: 'qimen', result: saved, question: '继续问' }));
    for (const scope of ['hour', 'day', 'month', 'year']) for (const method of ['zhuanpan', 'feipan']) {
      const scoped = await calculate('qimen', { question: '问题', currentTime, range: rain, qimen: { scope, method, timeStandard: 'true-solar', longitude: 116.4 } });
      for (const branch of (scoped.data as any).branches) {
        const single = await calculate('qimen', { question: '问题', currentTime, divinationTime: new Date(branch.startTimestamp).toISOString(), qimen: { scope, method, timeStandard: 'true-solar', longitude: 116.4 } });
        const { pointSnapshotTime: _pointSnapshotTime, ...singleData } = single.data as Record<string, unknown>;
        assert.deepEqual(branch.data, singleData);
      }
    }
  });

  test('Worker HTTP 和 MCP 使用相同的真太阳时范围盘与追问', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qimen' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { question: '问题', currentTime, range: rain, qimen: { timeStandard: 'true-solar', longitude: 116.4 } };
    const response = await send('/api/calculate', { method: 'qimen', input });
    assert.equal(response.status, 200);
    const saved = await response.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qimen', arguments: input } });
    assert.equal(mcp.status, 200);
    assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
    assert.equal((await send('/api/prompt', { method: 'qimen', result: saved, question: '继续问' })).status, 200);
  });
});

describe("taiyi range", () => {
  const currentTime = '2025-01-01T00:00:00Z';
  const range = { start: '2024-06-20T18:00:00Z', end: '2024-06-20T20:00:00Z' };
  const fingerprint = (result: ReturnType<typeof generateTaiyi> & { hourDirectGate?: unknown }) => {
    const { dateTime: _date, termReferenceDateTime: _actual, prompt: _prompt, evidenceAnalysis: _evidence, hourDirectGate: _hourDirectGate, ...facts } = result;
    return facts;
  };

  test('范围保留月、日、时计稳定分支，代表盘与单盘一致', async () => {
    for (const scope of ['month', 'day', 'hour'] as const) for (const solar of [false, true]) {
      const settings = { scope, ...(solar ? { timeStandard: 'true-solar' as const, longitude: 116.4 } : {}) };
      const result = await calculate('taiyi', { question: '问题', currentTime, range, taiyi: settings });
      const data = result.data as any;
      assert.equal(data.kind, 'range');
      assert.equal(data.branches[0].startTimestamp, Date.parse(range.start));
      assert.equal(data.branches.at(-1).endTimestamp, Date.parse(range.end));
      assert.match(result.prompt.text, /该分支起点的代表时刻/);
      for (const branch of data.branches) {
        const single = await calculate('taiyi', { question: '问题', currentTime, taiyi: { ...settings, date: new Date(branch.startTimestamp).toISOString() } });
        assert.deepEqual(branch.chart, single.data.chart);
      }
    }
  });

  test('时计阴阳遁在冬至与夏至实际交节秒切换', async () => {
    for (const [index, before, after] of [[0, '阴遁', '阳遁'], [12, '阳遁', '阴遁']] as const) {
      const t = SolarTerm.fromIndex(2024, index).getJulianDay().getSolarTime();
      const instant = Date.UTC(t.getYear(), t.getMonth() - 1, t.getDay(), t.getHour() - 8, t.getMinute(), t.getSecond());
      const result = await calculate('taiyi', { question: '问题', currentTime,
        range: { start: new Date(instant - 1000).toISOString(), end: new Date(instant + 1000).toISOString() },
        taiyi: { scope: 'hour', timeStandard: 'true-solar', longitude: 75 } });
      const branches = (result.data as any).branches;
      assert.equal(branches.length, 2);
      assert.equal(branches[0].endTimestamp, instant);
      assert.deepEqual(branches.map((branch: any) => branch.chart.yinYang), [before, after]);
    }
  });

  test('真太阳时范围逐秒验证本计干支并抽查完整盘面', async () => {
    const cases = [
      { start: '2024-06-20T18:00:00Z', longitude: 116.4 },
      { start: '2024-12-21T09:00:00Z', longitude: 180 },
      { start: '2024-12-31T15:00:00Z', longitude: 75 },
    ];
    for (const { start, longitude } of cases) for (const scope of ['month', 'day', 'hour'] as const) {
      const from = Date.parse(start), end = from + 7_200_000, endText = new Date(end).toISOString();
      const result = await calculate('taiyi', { question: '问题', currentTime, range: { start, end: endText }, taiyi: { scope, timeStandard: 'true-solar', longitude } });
      const branches = (result.data as any).branches;
      for (let timestamp = from; timestamp < end; timestamp += 1000) {
        const branch = branches.find((item: any) => item.startTimestamp <= timestamp && timestamp < item.endTimestamp);
        assert.ok(branch, `${scope}/${start}/${timestamp}`);
        const date = new Date(timestamp), corrected = new Date(trueSolarTime(date, longitude).effectiveTimestamp);
        const actual = getDivinationTime(date).ganzhi, clock = getDivinationTime(corrected).ganzhi;
        assert.equal(branch.chart.ganZhi, (scope === 'month' ? actual : clock)[scope], `${scope}/${timestamp}`);
        if ((timestamp - from) % 60_000 === 0) assert.deepEqual(fingerprint(branch.chart), fingerprint(generateTaiyi({ scope, date: corrected, termReferenceDate: date })), `${scope}/${timestamp}`);
      }
    }
  });

  test('范围与单盘追问校验输入、盘面和时间口径', async () => {
    const settings = { scope: 'hour', timeStandard: 'true-solar', longitude: 116.4 };
    const saved = JSON.parse(JSON.stringify(await calculate('taiyi', { question: '问题', currentTime, range, taiyi: settings })));
    saved.data.branches[0].chart.evidenceAnalysis = { fake: '伪造' };
    const next = await reprompt({ method: 'taiyi', result: saved, question: '继续问' });
    assert.match(next.prompt.text, /继续问/); assert.doesNotMatch(next.prompt.text, /伪造/);
    for (const mutate of [
      (data: any) => { data.branches[0].endTimestamp += 1000; },
      (data: any) => { data.branches[0].chart.bureau = 999; },
      (data: any) => { data.branches[0].chart.dateTime = '伪造'; },
      (data: any) => { data.source.endExclusive = false; },
    ]) {
      const bad = structuredClone(saved); mutate(bad.data);
      await assert.rejects(() => reprompt({ method: 'taiyi', result: bad, question: '追问' }));
    }
    const single = JSON.parse(JSON.stringify(await calculate('taiyi', { question: '问题', currentTime, taiyi: { ...settings, date: range.start } })));
    assert.match((await reprompt({ method: 'taiyi', result: single, question: '继续问' })).prompt.text, /经度 116.4°/);
    single.data.input.longitude = 0;
    await assert.rejects(() => reprompt({ method: 'taiyi', result: single, question: '追问' }));
    await assert.rejects(() => calculate('taiyi', { question: '问题', range, taiyi: { scope: 'year', year: 2024 } }));
    await assert.rejects(() => calculate('taiyi', { question: '问题', range, taiyi: { scope: 'hour', date: range.start } }));
    await assert.rejects(() => calculate('taiyi', { question: '问题', taiyi: { scope: 'year', year: 2024, timeStandard: 'true-solar', longitude: 116.4 } }));
    await assert.rejects(() => calculate('taiyi', { question: '问题', range, taiyi: { scope: 'hour', timeStandard: 'true-solar' } }));
    await assert.rejects(() => calculate('taiyi', { question: '问题', range: { ...range, pillars: { ...getDivinationTime(new Date(range.start)).ganzhi, hour: '甲子' } }, taiyi: { scope: 'hour' } }));
  });

  test('Worker HTTP 和 MCP 计算太乙范围并复用原区间', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'taiyi' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { question: '问题', currentTime, range, taiyi: { scope: 'hour', timeStandard: 'true-solar', longitude: 116.4 } };
    const response = await send('/api/calculate', { method: 'taiyi', input });
    assert.equal(response.status, 200); const saved = await response.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'taiyi', arguments: input } });
    assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
    assert.equal((await send('/api/prompt', { method: 'taiyi', result: saved, question: '追问' })).status, 200);
  });
});
