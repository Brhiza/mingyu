import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { SolarDay } from 'tyme4ts';
import { z } from 'zod';
import { methodExamples } from '../scripts/method-examples.mjs';
import { packRepromptToken } from '../src/compact';
import { calculate, reprompt } from '../src/core';
import { DomainError, domainErrorBodySchema } from '../src/domain-error';
import { createRepromptRequest } from '../src/schema';
import { getSolarDayNineStar } from '../src/systems/almanac/rules';
import { resolveBirthCivilDay } from '../src/systems/birth-time';
import {
  getDivinationTime, getSolarTermBoundaries, getSolarTermBoundary, getSolarTermPillarsAt,
  getSolarYmdDaySixtyCycle, historicalBeijingLabelToUtcTimestamp,
} from '../src/systems/calendar';
import { HUANGJI_GUAYI_SOURCES } from '../src/systems/huangji/guayi';
import { getLunarDayAt, getLunarDayForSolarDate } from '../src/systems/lunar-calendar';
import { calculateHoraryData } from '../src/systems/horary';
import {
  getHistoricalTimezoneOffsetAt, resolveCivilDayStart, resolveCivilDayWindow, resolveCivilTime,
} from '../src/systems/shared/civil-time';
import { runAgentTurn } from '../src/web-agent';
import worker from '../src/worker';

const currentTime = '2026-06-15T04:00:00Z';
const question = '继续分析原盘';
const query = { currentTime, question };
const env = {
  ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
  ENABLED_METHODS: 'ziwei-synastry,random-divination',
};
const origin = 'https://mingyu.example';

function continueChart(result: { method: string }) {
  return reprompt({ ...query, method: result.method, result });
}

function tampered(error: unknown) {
  return error instanceof DomainError && error.code === 'REPROMPT_SNAPSHOT_TAMPERED';
}

test('紫微合盘双方省略时区及 syncYears 时使用本命盘默认东八区', async () => {
  const example = methodExamples['ziwei-synastry'];
  const expected = await calculate('ziwei-synastry', { ...example, ...query });
  const { timezone: _firstZone, ...firstBirth } = example.person1.birth;
  const { timezone: _secondZone, ...secondBirth } = example.person2.birth;
  const result = await calculate('ziwei-synastry', {
    ...example, ...query,
    person1: { ...example.person1, birth: firstBirth },
    person2: { ...example.person2, birth: secondBirth },
  });
  for (const person of ['person1', 'person2'] as const) {
    const { input: _input, ...chart } = result.data.charts[person];
    const { input: _explicitInput, ...explicitChart } = expected.data.charts[person];
    assert.deepEqual(chart, explicitChart);
  }
  assert.deepEqual(result.data.selected, expected.data.selected);
  assert.equal(result.data.annualSync, undefined);
  assert.equal(result.prompt.text, expected.prompt.text);
  await assert.doesNotReject(continueChart(result));
});

function legacyHuangjiChart<T extends { guayi: unknown; sources: unknown[]; limitations: string[] }>(chart: T) {
  const { guayi: _guayi, sources, limitations, ...core } = chart;
  return { ...core, sources: sources.slice(0, -HUANGJI_GUAYI_SOURCES.length), limitations: limitations.slice(2) };
}

test('皇极年盘、时盘、范围盘补齐已知旧字段并核验盘位与范围', async () => {
  for (const huangji of [{ mode: 'year', year: 2026 }, { mode: 'datetime', date: currentTime }] as const) {
    const fresh = await calculate('huangji-jingshi', { ...query, huangji });
    const chart = legacyHuangjiChart(fresh.data.chart);
    const legacy = { ...fresh, data: { ...fresh.data, chart } };
    const current = await continueChart(fresh);
    assert.equal((await continueChart(legacy)).prompt.text, current.prompt.text);
    assert.match(current.prompt.text, /挂一图/);
    assert.equal((await continueChart({
      ...legacy, data: { ...legacy.data, chart: { ...fresh.data.chart, limitations: chart.limitations } },
    })).prompt.text, current.prompt.text);
    await assert.rejects(continueChart({
      ...legacy, data: { ...legacy.data, chart: { ...chart, guayi: { ...fresh.data.chart.guayi, model: '伪造' } } },
    }), tampered);
    const modified = structuredClone(legacy);
    modified.data.chart.position.yuan.indexFromEpoch++;
    await assert.rejects(continueChart(modified), tampered);
  }

  const result = await calculate('huangji-jingshi', {
    ...query, huangji: { mode: 'datetime' },
    range: { start: '2024-02-19T03:59:59Z', end: '2024-02-19T04:00:01Z' },
  });
  assert.ok('branches' in result.data);
  const legacy = { ...result, data: {
    ...result.data, branches: result.data.branches.map((branch) => ({ ...branch, chart: legacyHuangjiChart(branch.chart) })),
  } };
  assert.equal(legacy.data.branches.length, 2);
  const token = await packRepromptToken(legacy);
  assert.equal((await reprompt({ ...query, repromptToken: token })).prompt.text, (await continueChart(result)).prompt.text);
  legacy.data.branches[0].endTimestamp++;
  await assert.rejects(continueChart(legacy), tampered);
});

test('显式占时灵签和圣筶沿用旧盘校验，新 timeBasis 和旧盘干支篡改仍被拒绝', async () => {
  for (const method of ['ssgw', 'sanshan-shengbei'] as const) {
    const result = await calculate(method, { ...methodExamples[method], ...query, divinationTime: '2025-01-01T05:00:00Z' });
    assert.notEqual(result.data.timestamp, Date.parse(result.currentTime));
    const { timeBasis, ...data } = result.data;
    const legacy = { ...result, data };
    assert.equal((await continueChart(legacy)).prompt.text, (await continueChart(result)).prompt.text);
    const modified = structuredClone(legacy);
    modified.data.ganzhi.day = '伪造';
    await assert.rejects(continueChart(modified), tampered);
    await assert.rejects(continueChart({
      ...result, data: { ...data, timeBasis: { ...timeBasis, divinationTime: currentTime } },
    }), tampered);
  }
});

test('卜卦未标记旧盘按 UTC 日出星期复核并延续原合根性', async () => {
  const civil = await calculate('horary', { ...query, divinationTime: '2026-06-15T12:00:00+08:00' });
  const utc = await calculate('horary', { ...query, divinationTime: '2026-06-15T04:00:00Z' });
  const utcOffset = await calculate('horary', { ...query, divinationTime: '2026-06-15T04:00:00+00:00' });
  assert.equal(civil.data.planetaryHourWeekdayBasis, 'civil-sunrise');
  assert.equal(civil.data.planetaryHour?.dayRuler, 'moon');
  assert.equal(utc.data.planetaryHour?.dayRuler, 'moon');
  assert.equal(utcOffset.data.planetaryHour?.dayRuler, 'moon');
  assert.deepEqual(utc.data.planetaryHour, civil.data.planetaryHour);
  assert.deepEqual(utcOffset.data.planetaryHour, civil.data.planetaryHour);

  const archivedUtcSunrise = calculateHoraryData({
    divinationTime: '2026-06-15T12:00:00+08:00',
    horary: { latitude: 39.9042, longitude: 116.4074, quesitedHouse: 7, houseSystem: 'regiomontanus', timezone: 0 },
  }, true);
  assert.equal(archivedUtcSunrise.planetaryHour?.dayRuler, 'sun');
  const { planetaryHourWeekdayBasis: utcBasis, ...unversioned } = archivedUtcSunrise;
  const legacy = { ...civil, data: { ...unversioned, input: civil.data.input } };
  const continuation = await continueChart(legacy);
  assert.ok(continuation.prompt.text.includes(archivedUtcSunrise.radicality.reasonZh));
  assert.equal(continuation.prompt.text.includes(civil.data.radicality.reasonZh), false);
  await assert.rejects(continueChart({ ...legacy, data: { ...legacy.data, planetaryHourWeekdayBasis: utcBasis } }), tampered);
  const modified = structuredClone(legacy);
  modified.data.planets.moon.lon += 1;
  await assert.rejects(continueChart(modified), tampered);
});

test('跨午夜回拨精确分段，普通跳时回拨和整日跳过仍正确', async () => {
  const timeZoneId = 'America/St_Johns';
  const before = { year: 1988, month: 10, day: 29, timeZoneId };
  const after = { ...before, day: 30 };
  const window = (start: string, end: string) => ({ startUtcMs: Date.parse(start), endUtcMs: Date.parse(end), endExclusive: true });
  const first = resolveCivilDayWindow(before);
  const second = resolveCivilDayWindow(after);
  assert.deepEqual(first.intervals, [
    window('1988-10-29T01:30:00Z', '1988-10-30T01:30:00Z'),
    window('1988-10-30T01:31:00Z', '1988-10-30T03:30:00Z'),
  ]);
  assert.deepEqual(second.intervals, [
    window('1988-10-30T01:30:00Z', '1988-10-30T01:31:00Z'),
    window('1988-10-30T03:30:00Z', '1988-10-31T03:30:00Z'),
  ]);
  assert.equal(resolveCivilDayStart(after).utcTimestamp, second.intervals[0].startUtcMs);
  assert.deepEqual(resolveBirthCivilDay(before, { timeZoneId }).intervals, first.intervals);
  for (const [birth, { intervals }] of [[before, first], [after, second]] as const) {
    const { data } = await calculate('ziwei', { ...query, birth: { ...birth, clock: { kind: 'unknown' } }, gender: 'female' });
    const candidates = data.unknown!.candidates;
    assert.ok(candidates.every(({ startTimestamp, endTimestamp }) =>
      intervals.some(({ startUtcMs, endUtcMs }) => startTimestamp >= startUtcMs && endTimestamp <= endUtcMs)));
    assert.equal(candidates.reduce((sum, { startTimestamp, endTimestamp }) => sum + endTimestamp - startTimestamp, 0),
      intervals.reduce((sum, { startUtcMs, endUtcMs }) => sum + endUtcMs - startUtcMs, 0));
  }
  for (const [month, day, hours] of [[3, 10, 23], [11, 3, 25]]) {
    const { intervals } = resolveCivilDayWindow({ year: 2024, month, day, timeZoneId: 'America/New_York' });
    assert.equal(intervals.length, 1);
    assert.equal(intervals[0].endUtcMs - intervals[0].startUtcMs, hours * 3_600_000);
  }
  const apia = { year: 2011, month: 12, day: 30, timeZoneId: 'Pacific/Apia' };
  assert.throws(() => resolveCivilDayWindow(apia), /整日不存在/);
  assert.equal(resolveCivilDayWindow({ ...apia, day: 29 }).endUtcMs, Date.parse('2011-12-30T10:00:00Z'));
});

test('民用纪元、儒略历改历和历表首末年份使用各自明确的日期口径', () => {
  const clock = { year: 1, month: 1, day: 1, hour: 0, minute: 0, second: 0, timeZoneId: 'Asia/Shanghai' };
  assert.equal(resolveCivilTime(clock).utcDateTime, '0000-12-31T15:54:17.000Z');
  assert.equal(getHistoricalTimezoneOffsetAt(new Date('0000-01-01T00:00:00Z'), 'UTC'), 0);
  assert.throws(() => resolveCivilTime({ ...clock, year: 0 }), /年份/);
  assert.equal(resolveCivilDayWindow({ year: 9999, month: 12, day: 31, timezone: 0 }).endUtcMs,
    Date.parse('+010000-01-01T00:00:00Z'));

  const before = Date.parse('0001-01-01T00:00:00+08:00');
  assert.equal(getSolarTermPillarsAt(before).solarTermYear, -1);
  assert.equal(getSolarTermPillarsAt(before).jieName, '大雪');
  const last = Date.parse('9999-12-31T23:00:00+08:00');
  const { active, next } = getSolarTermBoundaries(last, 'jie');
  assert.ok(active && active.utcTimestamp <= last && next && next.utcTimestamp > last);
  assert.equal(getSolarTermPillarsAt(last).solarTermYear, 9999);
  for (const day of [SolarDay.fromYmd(1, 1, 1), SolarDay.fromYmd(9999, 12, 31)]) {
    assert.match(getSolarDayNineStar(day).fullName, /^[一二三四五六七八九]/);
  }

  const julianOctober4 = Date.parse('1582-10-04T12:00:00+08:00');
  const gregorianOctober14 = historicalBeijingLabelToUtcTimestamp(julianOctober4);
  assert.equal(gregorianOctober14, Date.parse('1582-10-14T12:00:00+08:00'));
  assert.throws(() => historicalBeijingLabelToUtcTimestamp(Date.parse('1582-10-10T12:00:00+08:00')),
    /illegal solar day/);
  assert.equal(getDivinationTime(new Date(gregorianOctober14)).ganzhi.day, getSolarYmdDaySixtyCycle(1582, 10, 4));
  assert.equal(getLunarDayAt(gregorianOctober14).toString(), getLunarDayForSolarDate({ year: 1582, month: 10, day: 4 }).toString());
});

test('皇极六日逐爻在 1500 年按连续 UTC 冬至秒换岁周', async () => {
  const { utcTimestamp } = getSolarTermBoundary(1501, 0);
  assert.match(new Date(utcTimestamp).toISOString(), /^1500-12-2[12]T/);
  for (const [delta, targetYear] of [[-1000, 1500], [0, 1501], [1000, 1501]]) {
    const { data } = await calculate('huangji-jingshi', {
      ...query,
      huangji: { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: new Date(utcTimestamp + delta).toISOString() },
    });
    const cycle = data.chart.sixDayCycle;
    assert.equal(cycle?.calendar.targetYear, targetYear);
    if (delta >= 0) assert.equal(cycle?.anchor.utcDateTime, new Date(utcTimestamp).toISOString());
  }
});

function post(path: string, payload: unknown) {
  return worker.fetch(new Request(origin + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify(payload),
  }), env);
}

async function mcp(mode: 'full' | 'router', name: string, args: unknown) {
  const response = await post(`/mcp?mode=${mode}`, {
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
  });
  assert.equal(response.status, 200);
  const { result } = await response.json();
  assert.equal(result.isError, true);
  return result.structuredContent;
}

test('HTTP、MCP Full/Router、CLI 对齐小时越界及未启用方法的错误码', async () => {
  const example = methodExamples['ziwei-synastry'];
  const invalidHour = { ...example, person1: { ...example.person1,
    birth: { ...example.person1.birth, clock: { ...example.person1.birth.clock, hour: 25 } },
  } };
  for (const [method, input, code, issueCode, path] of [
    ['ziwei-synastry', invalidHour, 'INPUT_VALIDATION_ERROR', 'too_big', 'person1.birth.clock.hour'],
    ['tarot', methodExamples.tarot, 'UNSUPPORTED_METHOD', 'UNSUPPORTED_METHOD', 'method'],
  ] as const) {
    const payload = { method, input };
    const http = await post('/api/calculate', payload);
    assert.equal(http.status, 400);
    const cli = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'calculate', method], {
      input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, ENABLED_METHODS: env.ENABLED_METHODS },
    });
    assert.ifError(cli.error);
    assert.equal(cli.status, 1);
    for (const raw of [await http.json(), await mcp('full', method, input), await mcp('router', 'calculate', payload), JSON.parse(cli.stderr)]) {
      const body = domainErrorBodySchema.parse(raw);
      assert.equal(body.code, code);
      assert.equal(body.status, 400);
      assert.equal(body.issues?.[0]?.path, path);
      assert.equal(body.issues?.[0]?.code, issueCode);
    }
  }
});

test('已知 HTTP 路径的错误动词返回 405 和 Allow，未知路径仍是 404', async () => {
  for (const [path, wrong, allowed] of [['/api/calculate', 'GET', 'POST'], ['/api/schema', 'POST', 'GET']]) {
    const response = await worker.fetch(new Request(origin + path, { method: wrong }), env);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), `${allowed}, OPTIONS`);
    assert.equal(domainErrorBodySchema.parse(await response.json()).code, 'METHOD_NOT_ALLOWED');
  }
  assert.equal((await worker.fetch(new Request(origin + '/api/unknown'), env)).status, 404);
});

test('随机占法追问 JSON Schema 按保存的已选方法约束显式与沿用选项', async () => {
  const result = await calculate('random-divination', { ...query, methods: ['tarot'] });
  assert.equal(result.data.selectedMethod, 'tarot');
  const request = { ...query, method: 'random-divination', result };
  const parser = createRepromptRequest(['random-divination']);
  const validate = new AjvJsonSchemaValidator().getValidator(z.toJSONSchema(parser));
  for (const [payload, valid] of [
    [request, true],
    [{ ...request, prompt: { schools: ['rws'] } }, true],
    [{ ...request, prompt: { schools: ['huozhulin'] } }, false],
    [{ ...request, result: { ...result, promptOptions: { schools: ['huozhulin'] } } }, false],
    [{ ...request, prompt: {}, result: { ...result, promptOptions: { schools: ['huozhulin'] } } }, true],
    [{ ...query, method: 'random-divination', repromptToken: 'token' }, true],
  ] as const) {
    assert.equal(validate(payload).valid, valid);
    assert.equal(parser.safeParse(payload).success, valid);
  }
});

test('网页 Agent 追问通过共享入口拒绝同时传入令牌和完整原盘', async (t) => {
  const result = await calculate('tarot', { ...methodExamples.tarot, ...query });
  const args = { question, result, repromptToken: await packRepromptToken(result) };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    const choice = calls++ === 0
      ? { delta: { tool_calls: [{ index: 0, id: 'follow-up', type: 'function',
        function: { name: 'reprompt', arguments: JSON.stringify(args) } }] }, finish_reason: 'tool_calls' }
      : { delta: { content: '追问参数存在冲突。' }, finish_reason: 'stop' };
    return new Response(`data: ${JSON.stringify({ choices: [choice] })}\n\ndata: [DONE]\n\n`,
      { headers: { 'content-type': 'text/event-stream' } });
  });
  const turn = await runAgentTurn({
    userText: question, priorApiHistory: [], attachedCase: null,
    config: { baseUrl: 'https://provider.example/v1', apiKey: 'test', model: 'test' },
    callbacks: { onAssistantUpdate: () => {} },
  });
  assert.equal(turn.toolTraces[0]?.status, 'error');
  assert.match(turn.toolTraces[0]?.errorMessage ?? '', /不能同时提供 result 与 repromptToken/);
});
