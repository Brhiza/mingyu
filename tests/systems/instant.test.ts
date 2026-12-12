import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import worker from '../../src/worker';
import { formatCivilDateTime } from '../../src/systems/shared/civil-time';
import { collectAstrolabeRange } from '../../src/core/astrolabe-range-client';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { sameJsonValue } from '../../src/core/json-value';
import { calculateCivilMoonPhaseEvidence } from '../../src/systems/astronomy/moon-phase-evidence';
import { scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { timestampToJulianDay } from '../../src/systems/astronomy/ephemeris';
import { westernChartAt } from '../../src/systems/astrology/geometry';
import { getSolarTermBoundary } from '../../src/systems/calendar';
import { getExactDayGanZhi, resolveDailyRange } from '../../src/systems/daily-range';
import { partitionDivinationRange } from '../../src/systems/divination-range';
import { createQizhengMoonPhaseCalculator, qizhengMoonPhase } from '../../src/systems/qizheng/moon-phase';
import { ziweiBirthSegments } from '../../src/systems/ziwei-birth-range';

const question = '这件事应当如何考虑？';
const at = '2025-01-01T00:00:00Z';
const observer = { longitude: 116.4, latitude: 39.9, timezone: 8 };

test('五种即时盘共用起盘瞬时，并保持与独立计算一致', async () => {
  const birth = { year: 2025, month: 1, day: 1, clock: { kind: 'exact', hour: 8, minute: 0, second: 0 }, timezone: 8 };
  const bazi = await calculate('bazi', { question, birth });
  const ziwei = await calculate('ziwei', { question, birth, gender: 'female' });
  const astro = await calculate('astrolabe', { question, birth: { year: 2025, month: 1, day: 1, hour: 8, minute: 0, second: 0, ...observer, coordinateAccuracy: 'user-provided', useTrueSolarTime: false } });
  const qizheng = await calculate('qizheng', { question, birth: { year: 2025, month: 1, day: 1, hour: 8, minute: 0, second: 0, ...observer } });
  for (const type of ['bazi', 'ziwei', 'bazi-ziwei', 'astrolabe', 'qizheng'] as const) {
    const result = await calculate('instant', { question, type, at, ...(['astrolabe', 'qizheng'].includes(type) ? { observer } : {}) });
    assert.equal(result.data.basis.utcDateTime, '2025-01-01T00:00:00.000Z');
    assert.match(result.prompt.text, /即时盘/);
    if (result.data.bazi) { assert.deepEqual(result.data.bazi.pillars, bazi.data.chart.pillars); assert.match(result.prompt.text, /四柱条件证据/); }
    if (result.data.ziwei) {
      assert.deepEqual(result.data.ziwei.palaces.map((p) => p.flyingTransformations), ziwei.data.natal.palaces.map((p: any) => p.flyingTransformations));
      assert.doesNotMatch(JSON.stringify(result.data.ziwei), /"gender"|"decadal"|"ages"|"changsheng12"|"boshi12"/);
      assert.match(result.prompt.text, /宫干四化/);
    }
    if (result.data.astrolabe) { assert.deepEqual(result.data.astrolabe.points, astro.data.points); assert.match(result.prompt.text, /相位：/); }
    if (result.data.qizheng) { assert.deepEqual(result.data.qizheng.stars, qizheng.data.stars); assert.match(result.prompt.text, /吊照：/); }
    const saved = JSON.parse(JSON.stringify(result));
    const continued = await reprompt({ method: 'instant', result: saved, question: '继续问', currentTime: '2026-01-01T00:00:00Z' });
    assert.match(continued.prompt.text, /2025-01-01 08:00:00/); assert.match(continued.prompt.text, /继续问/);
    saved.data.basis.utcDateTime = '2026-01-01T00:00:00.000Z';
    await assert.rejects(() => reprompt({ method: 'instant', result: saved, question: '追问' }), /不一致/);
  }
});

test('紫微默认与中州的男女共同星曜逐项核验，不泄漏岁限', async () => {
  for (const year of [1984, 1990, 2024]) for (const hour of [0, 9, 23]) for (const algorithm of ['default', 'zhongzhou'] as const) {
    const instantAt = `${year}-05-15T${String(hour).padStart(2, '0')}:30:00+08:00`;
    const result = await calculate('instant', { question, type: 'ziwei', at: instantAt, ziweiAlgorithm: algorithm });
    const birth = { year, month: 5, day: 15, clock: { kind: 'exact', hour, minute: 30, second: 0 }, timezone: 8 };
    const [male, female] = await Promise.all(['male', 'female'].map((gender) => calculate('ziwei', { question, birth, gender, rules: { algorithm } })));
    for (let i = 0; i < 12; i++) {
      const p = result.data.ziwei.palaces[i], a = male.data.natal.palaces[i], b = female.data.natal.palaces[i];
      for (const key of ['majorStars', 'minorStars', 'adjectiveStars'] as const) {
        for (const star of p[key]) { assert.ok(a[key].some((x: any) => JSON.stringify(x) === JSON.stringify(star))); assert.ok(b[key].some((x: any) => JSON.stringify(x) === JSON.stringify(star))); }
      }
      assert.deepEqual(p.flyingTransformations, a.flyingTransformations); assert.deepEqual(p.flyingTransformations, b.flyingTransformations);
    }
  }
});

test('默认当刻取整秒，时区回拨按真实瞬时区分且真太阳时使用指定经度', async () => {
  const now = await calculate('instant', { type: 'bazi', question, currentTime: '2025-01-01T00:00:00.987Z' });
  assert.equal(now.data.input.at, '2025-01-01T00:00:00.000Z');
  const where = { longitude: -74, latitude: 40.7, timeZoneId: 'America/New_York' };
  const [first, second] = await Promise.all(['2024-11-03T05:30:00Z', '2024-11-03T06:30:00Z'].map((at) => calculate('instant', { type: 'astrolabe', question, at, observer: where })));
  assert.equal(first.data.basis.localDateTime, second.data.basis.localDateTime);
  assert.equal(first.data.basis.timezone, -4); assert.equal(second.data.basis.timezone, -5);
  assert.notEqual(first.data.astrolabe.points[1].longitude, second.data.astrolabe.points[1].longitude);
  const source = { type: 'bazi-ziwei', question, at: '2024-02-04T08:00:00Z', timeStandard: 'true-solar', observer: { longitude: 87.6, timezone: 8 } };
  const solar = await calculate('instant', source);
  assert.equal(solar.data.basis.utcDateTime, '2024-02-04T08:00:00.000Z');
  assert.ok(solar.data.bazi.trueSolar); assert.ok(solar.data.ziwei.trueSolarCorrection);
  assert.notEqual(solar.data.ziwei.correctedLocalDateTime, solar.data.basis.localDateTime);
});

test('五种即时盘区分真实瞬时、民用钟表和真太阳时，追问保留同一时刻', async () => {
  const source = { question, at: '2024-05-15T06:30:00Z', timeStandard: 'true-solar', observer: { longitude: 100, latitude: 30, timezone: 8 } };
  for (const type of ['bazi', 'ziwei', 'bazi-ziwei', 'astrolabe', 'qizheng'] as const) {
    const result = await calculate('instant', { ...source, type });
    assert.equal(result.data.basis.utcDateTime, '2024-05-15T06:30:00.000Z');
    assert.equal(result.data.basis.localDateTime, '2024-05-15T14:30:00');
    assert.equal(result.data.basis.trueSolarDateTime, '2024-05-15T13:13:38');
    assert.match(result.prompt.text, /观测地民用时间 2024-05-15 14:30:00 UTC\+8/);
    assert.match(result.prompt.text, /真太阳时钟表 2024-05-15T13:13:38/);
    if (result.data.bazi) assert.equal(result.data.basis.trueSolarDateTime, formatCivilDateTime(result.data.bazi.calculationClock));
    if (result.data.ziwei) assert.equal(result.data.basis.trueSolarDateTime, result.data.ziwei.correctedLocalDateTime);
    if (result.data.qizheng) assert.equal(result.data.basis.trueSolarDateTime, formatCivilDateTime(result.data.qizheng.basis.palaceClock));
    if (type === 'astrolabe') assert.match(result.prompt.text, /西洋星盘仍按真实瞬时计算，真太阳时仅作参考/);
    if (type === 'qizheng') assert.match(result.prompt.text, /真太阳时用于命身宫时辰，星位仍按真实瞬时计算/);
    const follow = await reprompt({ method: 'instant', result: JSON.parse(JSON.stringify(result)), question: '继续问' });
    assert.match(follow.prompt.text, /真太阳时钟表 2024-05-15T13:13:38/);
  }
  const newYork = await calculate('instant', { question, type: 'qizheng', at: '2024-05-15T04:30:00Z', timeStandard: 'true-solar', observer: { longitude: -74, latitude: 40.7, timeZoneId: 'America/New_York' } });
  assert.equal(newYork.data.basis.timezone, -4);
  assert.equal(newYork.data.basis.localDateTime, '2024-05-15T00:30:00');
  assert.equal(newYork.data.basis.trueSolarDateTime, '2024-05-14T23:37:38');
  assert.equal(newYork.data.basis.trueSolarDateTime, formatCivilDateTime(newYork.data.qizheng.basis.palaceClock));
  const normal = await calculate('instant', { question, type: 'bazi', at: source.at });
  assert.equal(normal.data.basis.trueSolarDateTime, undefined);
  assert.match(normal.prompt.text, /起盘：北京时间 2024-05-15 14:30:00/);
  assert.doesNotMatch(normal.prompt.text, /真太阳时钟表/);
});

test('无效观测资料、不允许的选项和篡改结果明确拒绝', async () => {
  for (const input of [
    { type: 'astrolabe', question, at }, { type: 'qizheng', question, at, observer: { longitude: 116.4, timezone: 8 } },
    { type: 'bazi', question, at, timeStandard: 'true-solar' }, { type: 'bazi', question, at, ziweiAlgorithm: 'zhongzhou' },
    { type: 'ziwei', question, at: '2025-01-01T00:00:00.123Z' },
    { type: 'astrolabe', question, at, observer: { ...observer, timeZoneId: 'America/New_York' } },
    { type: 'astrolabe', question, at, observer: { ...observer, latitude: 90 } },
  ]) await assert.rejects(() => calculate('instant', input));
});

test('Worker HTTP 与 MCP 使用同一即时盘并复用结果', async () => {
  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'instant' };
  const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
  const input = { question, type: 'qizheng', at, observer, timeStandard: 'true-solar' };
  const http = await send('/api/calculate', { method: 'instant', input }); assert.equal(http.status, 200);
  const saved = await http.json();
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'instant', arguments: input } });
  const mcpResult = (await mcp.json()).result.structuredContent;
  assert.deepEqual(mcpResult.data, saved.data);
  assert.ok(saved.prompt.text.includes(`真太阳时钟表 ${saved.data.basis.trueSolarDateTime}`));
  assert.equal(mcpResult.prompt.text, saved.prompt.text);
  const follow = await send('/api/prompt', { method: 'instant', result: saved, question: '追问' });
  assert.equal(follow.status, 200);
  assert.ok((await follow.json()).prompt.text.includes(`真太阳时钟表 ${saved.data.basis.trueSolarDateTime}`));
  saved.data.input.at = '2024-01-01T00:00:00.000Z';
  assert.equal((await send('/api/prompt', { method: 'instant', result: saved, question: '追问' })).status, 400);
});

const CURRENT_TIME = '2026-06-15T04:00:00Z';

test('1. 真实月龄全链路接入：calendar / qizheng / qizheng-range / instant 与 moon-phase-evidence 零误差一致', async () => {
  // 1a. calendar moon-phase 跨越真朔前1秒、真朔当秒与半月后
  const newMoonAt = calculateCivilMoonPhaseEvidence(Date.parse('2024-04-08T18:20:50Z')).previousNewMoonUtcDateTime!;
  const newMoonMs = Date.parse(newMoonAt);
  for (const [ts, expectedZero] of [[newMoonMs - 1000, false], [newMoonMs, true], [newMoonMs + 10 * 86_400_000, false]] as const) {
    const iso = new Date(ts).toISOString();
    const ev = calculateCivilMoonPhaseEvidence(ts);
    const cal = await calculate('calendar', { question: '月龄如何？', calendar: { kind: 'moon-phase', at: iso } });
    const res = cal.data.result;
    assert.equal(res.kind, 'moon-phase');
    assert.equal(res.trueMoonAgeDays, ev.trueMoonAgeDays);
    assert.equal(res.previousNewMoonUtcDateTime, ev.previousNewMoonUtcDateTime);
    assert.equal(res.approximateMoonAgeDays, ev.approximateMoonAgeDays);
    if (expectedZero) assert.equal(res.trueMoonAgeDays, 0);
    else if (ts < newMoonMs) assert.ok(res.trueMoonAgeDays! > 28.5 && res.trueMoonAgeDays! < 29.9);
    assert.match(cal.prompt.text, /真实月龄 \d+\.\d{2} 日（起算自朔时/);
    assert.match(cal.prompt.text, /平均朔望月近似月龄 \d+\.\d{2} 日/);
    const follow = await reprompt({ method: 'calendar', result: JSON.parse(JSON.stringify(cal)), question: '再说明' });
    assert.match(follow.prompt.text, /真实月龄/);
  }

  // 1b. qizheng/moon-phase 与 createQizhengMoonPhaseCalculator 跨朔日缓存一致性与不变量
  const cached = createQizhengMoonPhaseCalculator();
  for (const offsetMs of [-2000, -1000, 0, 1000, 2000, 12 * 86_400_000, 29 * 86_400_000]) {
    const ts = newMoonMs + offsetMs;
    const ev = calculateCivilMoonPhaseEvidence(ts);
    const direct = qizhengMoonPhase(ts);
    const pooled = cached(ts);
    assert.equal(direct.trueMoonAgeDays, ev.trueMoonAgeDays);
    assert.equal(direct.previousNewMoonUtcDateTime, ev.previousNewMoonUtcDateTime);
    assert.ok(sameJsonValue(pooled, direct, 1e-9), `offset=${offsetMs}`);
  }

  // 1c. qizheng 单盘与 instant 提示词展示真实月龄，且 qizheng-range 守住 <= 3200 字门禁
  const birth = { year: 2024, month: 4, day: 18, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const qz = await calculate('qizheng', { question: '看月相与命局', birth, currentTime: CURRENT_TIME });
  assert.equal(qz.data.moonPhase.trueMoonAgeDays, calculateCivilMoonPhaseEvidence(qz.data.basis.utcTimestamp).trueMoonAgeDays);
  assert.match(qz.prompt.text, /真实月龄\d+\.\d+\/近似\d+\.\d+日/);
  const qzFull = await calculate('qizheng', { question: '详看', birth, currentTime: CURRENT_TIME, prompt: { includeStarMeanings: true } });
  assert.match(qzFull.prompt.text, /起算自朔时2024年4月8日/);

  const qzr = await calculate('qizheng-range', {
    question: '范围差异',
    birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, latitude: 39.9, longitude: 116.4, timezone: 8 },
    range: { start: '2024-02-19T11:24:48+08:00', end: '2024-02-19T11:24:52+08:00' },
    currentTime: CURRENT_TIME,
  });
  assert.ok(qzr.prompt.text.length <= 3200, `qizheng-range length=${qzr.prompt.text.length}`);
  assert.ok(qzr.data.branches[0].metrics['moon.trueMoonAgeDays']);

  const inst = await calculate('instant', {
    type: 'qizheng',
    question: '看即时月相',
    at: '2024-04-18T04:00:00Z',
    observer: { longitude: 116.4, latitude: 39.9, timezone: 8 },
  });
  assert.match(inst.prompt.text, /真实月龄\d+\.\d{2}日（近似\d+\.\d{2}日）/);
});

test('2. 1986–1991 中国 DST 跳时（缺 1 小时）与回拨（重 1 小时）全范围零误差', async () => {
  const shanghai = { latitude: 31.2, longitude: 121.5, timeZoneId: 'Asia/Shanghai' };

  // 2a. 1986-05-04 02:00 UTC+8 跳至 03:00 UTC+9（缺失 02:00–02:59）
  const springStart = '1986-05-03T17:59:58Z'; // 01:59:58+08:00
  const springEnd = '1986-05-03T18:00:02Z';   // 03:00:02+09:00
  const astroSpring = await calculate('astrolabe-range', {
    question: '跳时',
    birth: { year: 1986, month: 5, day: 4, hour: 1, minute: 59, second: 58, ...shanghai },
    range: { start: springStart, end: springEnd },
  });
  assert.deepEqual(astroSpring.data.branches.map((b: any) => [b.startIndex, b.endIndex, b.first.input.birth.hour, b.first.input.birth.timezone]), [
    [0, 2, 1, 8],
    [2, 4, 3, 9],
  ]);

  const qzSpring = await calculate('qizheng-range', {
    question: '跳时',
    birth: { year: 1986, month: 5, day: 4, hour: 1, minute: 59, second: 58, ...shanghai },
    range: { start: springStart, end: springEnd },
  });
  assert.deepEqual(qzSpring.data.branches.map((b: any) => [b.startIndex, b.endIndex, b.first.basis.timezone, b.first.basis.civilTimezone ?? 8]), [
    [0, 2, 8, 8],
    [2, 4, 8, 9],
  ]);

  // 2b. 1986-09-14 01:00–02:00 回拨重叠（UTC+9 跳回 UTC+8）
  const fallStart = '1986-09-13T16:59:58Z'; // 01:59:58+09:00
  const fallEnd = '1986-09-13T17:00:02Z';   // 01:00:02+08:00
  const astroFall = await calculate('astrolabe-range', {
    question: '回拨',
    birth: { year: 1986, month: 9, day: 14, hour: 1, minute: 59, second: 58, timezone: 9, ...shanghai },
    range: { start: fallStart, end: fallEnd },
  });
  assert.deepEqual(astroFall.data.branches.map((b: any) => [b.startIndex, b.endIndex, b.first.input.birth.minute, b.first.input.birth.timezone]), [
    [0, 2, 59, 9],
    [2, 4, 0, 8],
  ]);

  const qzFall = await calculate('qizheng-range', {
    question: '回拨',
    birth: { year: 1986, month: 9, day: 14, hour: 1, minute: 59, second: 58, timezone: 9, ...shanghai },
    range: { start: fallStart, end: fallEnd },
  });
  assert.deepEqual(qzFall.data.branches.map((b: any) => [b.startIndex, b.endIndex, b.first.basis.civilTimezone ?? 8]), [
    [0, 2, 9],
    [2, 4, 8],
  ]);
  const qzFallFollow = await reprompt({ method: 'qizheng-range', result: JSON.parse(JSON.stringify(qzFall)), question: '追问回拨' });
  assert.match(qzFallFollow.prompt.text, /追问回拨/);

  // 2c. 紫微出生范围：1986-05-04 全日 23h（丑时仅 1h）与 1986-09-14 全日 25h（丑时 3h 含 UTC+9 与 UTC+8 两段）
  const zwSpring = await ziweiBirthSegments({ year: 1986, month: 5, day: 4, clock: { kind: 'unknown' }, timeZoneId: 'Asia/Shanghai' });
  assert.equal(zwSpring.source.endTimestamp - zwSpring.source.startTimestamp, 23 * 3_600_000);
  const zwSpringChou = await ziweiBirthSegments({ year: 1986, month: 5, day: 4, clock: { kind: 'shichen', index: 1 }, applyChinaDst: true });
  assert.equal(zwSpringChou.segments.reduce((s, x) => s + x.endTimestamp - x.startTimestamp, 0), 3_600_000);

  const zwFall = await ziweiBirthSegments({ year: 1986, month: 9, day: 14, clock: { kind: 'shichen', index: 1 }, timeZoneId: 'Asia/Shanghai' });
  assert.equal(zwFall.segments.reduce((s, x) => s + x.endTimestamp - x.startTimestamp, 0), 3 * 3_600_000);
  assert.deepEqual([...new Set(zwFall.segments.map((s) => s.timezone))], [9, 8]);
  const zwFallApply = await ziweiBirthSegments({ year: 1986, month: 9, day: 14, clock: { kind: 'shichen', index: 1 }, applyChinaDst: true });
  assert.equal(zwFallApply.segments.reduce((s, x) => s + x.endTimestamp - x.startTimestamp, 0), 3 * 3_600_000);
  assert.deepEqual([...new Set(zwFallApply.segments.map((s) => s.timezone))], [9, 8]);
});

test('3. 跨午夜/23:00 晚子时换日、立春秒级切分、daily-range 与 divination-range 边界', async () => {
  // 3a. 六爻范围跨 23:00 与 00:00（ziHourMode 23:00 vs 00:00）精确一致
  for (const ziHourMode of ['23:00', '00:00'] as const) {
    const start = '2024-02-09T14:59:58Z'; // 22:59:58+08:00
    const end = '2024-02-09T16:00:02Z';   // 00:00:02+08:00
    const res = await calculate('liuyao', {
      question: '跨晚子与午夜',
      range: { start, end },
      liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8], ziHourMode },
    });
    const branches = res.data.branches;
    assert.equal(branches[0].startTimestamp, Date.parse(start));
    assert.equal(branches.at(-1)!.endTimestamp, Date.parse(end));
    for (let i = 1; i < branches.length; i++) assert.equal(branches[i - 1].endTimestamp, branches[i].startTimestamp);
    for (const branch of branches) {
      for (const ts of [branch.startTimestamp, branch.endTimestamp - 1000]) {
        const single = await calculate('liuyao', {
          question: '单盘核对',
          divinationTime: new Date(ts).toISOString(),
          liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8], ziHourMode },
        });
        assert.deepEqual(branch.data.ganzhi, single.data.ganzhi);
      }
    }
  }

  // 3b. 六爻与紫微范围跨立春秒级切分
  const lichun = getSolarTermBoundary(2024, 3).utcTimestamp;
  const lyTerm = await calculate('liuyao', {
    question: '立春交节',
    range: { start: new Date(lichun - 2000).toISOString(), end: new Date(lichun + 2000).toISOString() },
    liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] },
  });
  assert.deepEqual(lyTerm.data.branches.map((b: any) => [b.startTimestamp, b.endTimestamp, b.data.ganzhi.year, b.data.ganzhi.month]), [
    [lichun - 2000, lichun, '癸卯', '乙丑'],
    [lichun, lichun + 2000, '甲辰', '丙寅'],
  ]);

  const zwLichun = await ziweiBirthSegments(
    { year: 2024, month: 2, day: 4, clock: { kind: 'shichen', index: 8 }, timezone: 8 },
    { yearDivide: 'exact', horoscopeDivide: 'exact' } as never,
  );
  assert.ok(zwLichun.segments.some((s) => s.endTimestamp === lichun));
  assert.ok(zwLichun.segments.some((s) => s.startTimestamp === lichun));

  // 3c. daily-range 跨年、闰二月、31天极限、非法月校验与甲子连续性
  const leapFeb = resolveDailyRange({ preset: 'month', year: 2024, month: 2 });
  assert.equal(leapFeb.daysCount, 29);
  assert.equal(leapFeb.endDate, '2024-02-29');
  const decCross = resolveDailyRange({ preset: 'week', anchorDate: '2024-12-29' });
  assert.equal(decCross.startDate, '2024-12-29');
  assert.equal(decCross.endDate, '2025-01-04');
  assert.equal(getExactDayGanZhi(2024, 2, 29), '癸亥');
  assert.equal(getExactDayGanZhi(2024, 3, 1), '甲子');
  assert.throws(() => resolveDailyRange({ preset: 'month', year: 2024, month: 13 }), /无效/);
  assert.throws(() => resolveDailyRange({ startDate: '2024-01-01', endDate: '2024-02-01' }), /最多支持 31 天/);

  // 3d. divination-range 通用分区拼接零漏秒零重秒
  const segs = await partitionDivinationRange(
    { start: lichun - 3000, end: lichun + 3000 },
    { timeStandard: 'beijing' },
    {
      label: '测试交节',
      calculate: (ts) => ({ ts, phase: ts < lichun ? '前' : '后' }),
      fingerprint: (v) => v.phase,
    },
  );
  assert.deepEqual(segs.map((s) => [s.startTimestamp, s.endTimestamp]), [
    [lichun - 3000, lichun],
    [lichun, lichun + 3000],
  ]);
});

test('4. 逆行停驻区间边界（astrolabe-period）与分页游标拼接零漏秒零重秒', async () => {
  // 4a. 2024-04 水星逆行停驻（2024-04-01/02 附近顺转逆，2024-04-25 附近逆转顺）跨页与单页一致
  const birth = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const chart = westernChartAt(embeddedEphemeris, timestampToJulianDay(Date.parse('1990-05-15T04:00:00Z')), birth.latitude, birth.longitude, {});
  const natal = {
    points: Object.entries(chart.bodies).map(([id, b]) => ({ id, name: id, longitude: b.lon })),
    derived: [{ id: 'south_node', name: '南交点', longitude: (chart.bodies.true_node.lon + 180) % 360 }],
    angles: [{ id: 'asc', name: '上升', longitude: chart.angles.asc }, { id: 'mc', name: '天顶', longitude: chart.angles.mc }],
    houses: chart.cusps.map((longitude) => ({ longitude })),
  };
  const scope = { start: '2024-03-31T00:00:00Z', end: '2024-04-04T00:00:00Z', bodies: ['mercury'] as const, kinds: ['station', 'sign_ingress'] as const };
  const whole = scanAstrolabePeriod({ ...scope, pageDays: 4 }, birth, natal);
  const pagedEvents = [];
  let cursor: string | undefined = scope.start;
  while (cursor) {
    const page = scanAstrolabePeriod({ ...scope, pageDays: 1, cursor }, birth, natal);
    pagedEvents.push(...page.events);
    assert.ok(page.events.every((e) => e.utcTimestamp >= Date.parse(page.page.start) && e.utcTimestamp < Date.parse(page.page.end)));
    cursor = page.page.nextCursor ?? undefined;
  }
  assert.ok(whole.events.some((e) => e.kind === 'station' && e.direction === 'retrograde'));
  assert.deepEqual(pagedEvents, whole.events);

  // 4b. astrolabe-range 分页拼接零漏秒零重秒（本命分页与推运分页）
  const astroInput = {
    question: '分页拼接',
    birth: { year: 2024, month: 3, day: 20, hour: 11, minute: 6, second: 20, latitude: 39.9, longitude: 116.4, timezone: 8 },
    range: { start: '2024-03-20T11:06:20+08:00', end: '2024-03-20T11:06:32+08:00', pageSize: 5 },
  };
  const collectedAstro = await collectAstrolabeRange(astroInput, async (p) => (await calculate('astrolabe-range', p)).data);
  const directAstro = await calculate('astrolabe-range', { ...astroInput, range: { ...astroInput.range, pageSize: 12 } });
  assert.deepEqual(collectedAstro.data.branches, directAstro.data.branches);

  const astroFlowInput = {
    ...astroInput,
    range: { start: '2024-03-20T11:06:20+08:00', end: '2024-03-20T11:06:22+08:00', pageSize: 1 },
    flow: { reference: { kind: 'year' as const, year: 2025 }, techniques: ['transit' as const] },
  };
  const collectedFlow = await collectAstrolabeRange(astroFlowInput, async (p) => (await calculate('astrolabe-range', p)).data);
  const directFlow = await calculate('astrolabe-range', { ...astroFlowInput, range: { ...astroFlowInput.range, pageSize: 2 } });
  assert.deepEqual(collectedFlow.data.branches, directFlow.data.branches);

  // 4c. qizheng-range 跨页拼接与直接全页严格一致
  const qzInput = {
    question: '七政分页拼接',
    birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, latitude: 39.9, longitude: 116.4, timezone: 8 },
    range: { start: '2024-02-19T11:24:48+08:00', end: '2024-02-19T11:24:54+08:00', pageSize: 2 },
  };
  const collectedQz = await collectQizhengRange(qzInput, async (p) => (await calculate('qizheng-range', p)).data);
  const directQz = await calculate('qizheng-range', { ...qzInput, range: { ...qzInput.range, pageSize: 6 } });
  assert.deepEqual(collectedQz.data.branches, directQz.data.branches);
});

test('5. instant 多体系同步盘干支/宫位/时间锚点 100% 一致（真太阳时、中国 DST、晚子与跨立春）', async () => {
  const observer = { longitude: 87.6, latitude: 43.8, timeZoneId: 'Asia/Shanghai' };
  const instants = [
    '1988-07-14T15:30:00Z', // 1988 中国夏令时 UTC+9 午夜 00:30（东八区 23:30 晚子）
    '2024-02-04T08:26:53Z', // 2024 立春交节当秒（乌鲁木齐真太阳时仍在交节前钟表，但年月按真实瞬时换甲辰丙寅）
    '2024-02-09T15:00:00Z', // 北京 23:00 晚子（乌鲁木齐真太阳时约 20:42 戌时）
  ];
  for (const at of instants) {
    for (const timeStandard of ['beijing', 'true-solar'] as const) {
      const [bzZw, ast, qz] = await Promise.all([
        calculate('instant', { type: 'bazi-ziwei', question: '同步核对', at, timeStandard, observer }),
        calculate('instant', { type: 'astrolabe', question: '同步核对', at, timeStandard, observer }),
        calculate('instant', { type: 'qizheng', question: '同步核对', at, timeStandard, observer }),
      ]);
      assert.equal(bzZw.data.basis.utcDateTime, new Date(at).toISOString());
      assert.equal(ast.data.basis.utcDateTime, bzZw.data.basis.utcDateTime);
      assert.equal(qz.data.basis.utcDateTime, bzZw.data.basis.utcDateTime);
      if (timeStandard === 'true-solar') {
        assert.equal(ast.data.basis.trueSolarDateTime, bzZw.data.basis.trueSolarDateTime);
        assert.equal(qz.data.basis.trueSolarDateTime, bzZw.data.basis.trueSolarDateTime);
        assert.equal(bzZw.data.ziwei.correctedLocalDateTime, bzZw.data.basis.trueSolarDateTime);
      }
      // 同步对比独立紫微与独立八字干支（同瞬时、同观测参数）
      const [bzSolo, zwSolo] = await Promise.all([
        calculate('instant', { type: 'bazi', question: '核对', at, timeStandard, ...(timeStandard === 'true-solar' ? { observer } : {}) }),
        calculate('instant', { type: 'ziwei', question: '核对', at, timeStandard, ...(timeStandard === 'true-solar' ? { observer } : {}) }),
      ]);
      assert.deepEqual(bzZw.data.bazi.pillars, bzSolo.data.bazi.pillars);
      assert.deepEqual(bzZw.data.ziwei.palaces, zwSolo.data.ziwei.palaces);
    }
  }
});
