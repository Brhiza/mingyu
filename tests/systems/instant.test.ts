import { workerPost } from '../fixtures/worker';
import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { formatCivilDateTime } from '../../src/systems/shared/civil-time';
import { sameJsonValue } from '../../src/core/json-value';
import { calculateCivilMoonPhaseEvidence } from '../../src/systems/astronomy/moon-phase-evidence';
import { createQizhengMoonPhaseCalculator, qizhengMoonPhase } from '../../src/systems/qizheng/moon-phase';
import type { MethodDataMap } from '../../src/calculate';

function exactPalaces(data: MethodDataMap['ziwei']) {
  assert.ok('natal' in data);
  return data.natal.palaces;
}

const singleTypes = ['bazi', 'ziwei', 'astrolabe', 'qizheng'] as const;
const chartTypes = [...singleTypes, 'bazi-ziwei'] as const;

function assertChartTypes(type: typeof chartTypes[number], data: MethodDataMap['instant']) {
  assert.deepEqual(singleTypes.filter((key) => data[key]), type === 'bazi-ziwei' ? ['bazi', 'ziwei'] : [type]);
}

const question = '这件事应当如何考虑？';
const at = '2025-01-01T00:00:00Z';
const observer = { longitude: 116.4, latitude: 39.9, timezone: 8 };

test('五种即时盘共用起盘瞬时，并保持与独立计算一致', async () => {
  const birth = { year: 2025, month: 1, day: 1, clock: { kind: 'exact', hour: 8, minute: 0, second: 0 }, timezone: 8 };
  const bazi = await calculate('bazi', { question, birth });
  assert.ok(bazi.data.chart);
  const ziwei = await calculate('ziwei', { question, birth, gender: 'female' });
  const astro = await calculate('astrolabe', { question, birth: { year: 2025, month: 1, day: 1, hour: 8, minute: 0, second: 0, ...observer, coordinateAccuracy: 'user-provided', useTrueSolarTime: false } });
  const qizheng = await calculate('qizheng', { question, birth: { year: 2025, month: 1, day: 1, hour: 8, minute: 0, second: 0, ...observer } });
  for (const type of chartTypes) {
    const result = await calculate('instant', { question, type, at, ...(['astrolabe', 'qizheng'].includes(type) ? { observer } : {}) });
    assertChartTypes(type, result.data);
    assert.equal(result.data.basis.utcDateTime, '2025-01-01T00:00:00.000Z');
    assert.match(result.prompt.text, /即时盘/);
    if (result.data.bazi) { assert.deepEqual(result.data.bazi.pillars, bazi.data.chart.pillars); assert.match(result.prompt.text, /四柱条件证据/); }
    if (result.data.ziwei) {
      assert.deepEqual(result.data.ziwei.palaces.map((p) => p.flyingTransformations), exactPalaces(ziwei.data).map((p) => p.flyingTransformations));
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

test('默认和中州即时紫微逐宫保留男女两盘的全部共同星曜', async () => {
  for (const [year, hour] of [[1984, 0], [1991, 9], [2024, 23]]) for (const algorithm of ['default', 'zhongzhou'] as const) {
    const instantAt = `${year}-05-15T${String(hour).padStart(2, '0')}:30:00+08:00`;
    const result = await calculate('instant', { question, type: 'ziwei', at: instantAt, ziweiRules: {algorithm} });
    const birth = { year, month: 5, day: 15, clock: { kind: 'exact', hour, minute: 30, second: 0 }, timezone: 8 };
    const [male, female] = await Promise.all(['male', 'female'].map((gender) => calculate('ziwei', { question, birth, gender, rules: { algorithm } })));
    const men = exactPalaces(male.data), women = exactPalaces(female.data);
    assert.equal(result.data.ziwei?.palaces.length, 12);
    for (const [i, p] of result.data.ziwei.palaces.entries()) {
      const a = men[i], b = women[i];
      for (const key of ['majorStars', 'minorStars', 'adjectiveStars'] as const) {
        const shared = a[key].filter((star) => b[key].some((other) => sameJsonValue(star, other)));
        assert.deepEqual(p[key], shared, [algorithm, year, p.name, key].join(' '));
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
  assert.ok(first.data.astrolabe && second.data.astrolabe);
  assert.notEqual(first.data.astrolabe.points[1].longitude, second.data.astrolabe.points[1].longitude);
  const source = { type: 'bazi-ziwei', question, at: '2024-02-04T08:00:00Z', timeStandard: 'true-solar', observer: { longitude: 87.6, timezone: 8 } };
  const solar = await calculate('instant', source);
  assert.equal(solar.data.basis.utcDateTime, '2024-02-04T08:00:00.000Z');
  assert.ok(solar.data.bazi?.trueSolar); assert.ok(solar.data.ziwei?.trueSolarCorrection);
  assert.notEqual(solar.data.ziwei.correctedLocalDateTime, solar.data.basis.localDateTime);
});

test('五种即时盘区分真实瞬时、民用钟表和真太阳时，追问保留同一时刻', async () => {
  const source = { question, at: '2024-05-15T06:30:00Z', timeStandard: 'true-solar', observer: { longitude: 100, latitude: 30, timezone: 8 } };
  for (const type of chartTypes) {
    const result = await calculate('instant', { ...source, type });
    assertChartTypes(type, result.data);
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
  assert.ok(newYork.data.qizheng);
  assert.equal(newYork.data.basis.trueSolarDateTime, formatCivilDateTime(newYork.data.qizheng.basis.palaceClock));
  const normal = await calculate('instant', { question, type: 'bazi', at: source.at });
  assert.equal(normal.data.basis.trueSolarDateTime, undefined);
  assert.match(normal.prompt.text, /起盘：北京时间 2024-05-15 14:30:00/);
  assert.doesNotMatch(normal.prompt.text, /真太阳时钟表/);
});

test('即时盘拒绝无效观测资料和不适用的选项', async () => {
  for (const input of [
    { type: 'astrolabe', question, at }, { type: 'qizheng', question, at, observer: { longitude: 116.4, timezone: 8 } },
    { type: 'bazi', question, at, timeStandard: 'true-solar' }, { type: 'bazi', question, at, ziweiAlgorithm: 'zhongzhou' },
    { type: 'ziwei', question, at: '2025-01-01T00:00:00.123Z' },
    { type: 'astrolabe', question, at, observer: { ...observer, timeZoneId: 'America/New_York' } },
    { type: 'astrolabe', question, at, observer: { ...observer, latitude: 90 } },
  ]) await assert.rejects(() => calculate('instant', input));
});

test('Worker HTTP 与 MCP 使用同一即时盘并复用结果', async () => {
  const send = workerPost('instant');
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

test('历法和七政跨朔时按同一瞬间计算真实月龄', async () => {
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

  const cached = createQizhengMoonPhaseCalculator();
  for (const offsetMs of [-1000, 0, 1000, 29 * 86_400_000]) {
    const ts = newMoonMs + offsetMs;
    const ev = calculateCivilMoonPhaseEvidence(ts);
    const direct = qizhengMoonPhase(ts);
    const pooled = cached(ts);
    assert.equal(direct.trueMoonAgeDays, ev.trueMoonAgeDays);
    assert.equal(direct.previousNewMoonUtcDateTime, ev.previousNewMoonUtcDateTime);
    assert.ok(sameJsonValue(pooled, direct, 1e-9), `offset=${offsetMs}`);
  }
});

test('七政单盘、范围分支和即时盘都展示真实月龄', async () => {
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
  const { branches } = qzr.data;
  assert.equal(branches.length, 2);
  const ages = branches.map(({ first, metrics }) => {
    const age = calculateCivilMoonPhaseEvidence(first.basis.utcTimestamp).trueMoonAgeDays;
    assert.ok(age !== undefined);
    assert.equal(metrics['moon.trueMoonAgeDays'].first, age);
    return `真实月龄${age.toFixed(1)}`;
  });
  assert.deepEqual(qzr.prompt.text.match(/真实月龄\d+\.\d/g), ages);

  const inst = await calculate('instant', {
    type: 'qizheng',
    question: '看即时月相',
    at: '2024-04-18T04:00:00Z',
    observer: { longitude: 116.4, latitude: 39.9, timezone: 8 },
  });
  assert.match(inst.prompt.text, /真实月龄\d+\.\d{2}日（近似\d+\.\d{2}日）/);
});

test('夏令时、立春和晚子时的八字紫微双盘与各自单盘使用同一时刻', async () => {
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
      assert.ok(bzZw.data.ziwei && bzZw.data.bazi);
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
      assert.ok(bzSolo.data.bazi && zwSolo.data.ziwei);
      assert.deepEqual(bzZw.data.bazi.pillars, bzSolo.data.bazi.pillars);
      assert.deepEqual(bzZw.data.ziwei.palaces, zwSolo.data.ziwei.palaces);
    }
  }
});
