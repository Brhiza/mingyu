import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { collectAstrolabeRange } from '../../src/core/astrolabe-range-client';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { mergeRangeMetrics } from '../../src/core/range-metrics';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { prepareRemoteCalculationInput, remoteAstrolabeRangePageSize } from '../../src/core/worker-budget';
import { astrolabeRangeInput } from '../../src/schemas';
import { calculateAstrolabeRangeData } from '../../src/systems/astrolabe-range';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import { projectTrueSolarClock } from '../../src/systems/shared/divination-clock';
import { loadCompatibilityRecords, upsertCompatibilityRecord } from '../../src/web/workspace/cases-store';

const newYorkFold = { year: 2024, month: 11, day: 3, timeZoneId: 'America/New_York' };
const shanghai = { latitude: 31.2304, longitude: 121.4737, timeZoneId: 'Asia/Shanghai' };
const shanghaiDst = { year: 1986, month: 7, day: 15, hour: 0, minute: 30, timeZoneId: shanghai.timeZoneId };
const midnight = { year: 2024, month: 3, day: 21, hour: 0, minute: 0, second: 0 };

test('出生时间字符串的偏移为平面和嵌套钟表的 IANA 回拨消歧', async () => {
  for (const [timezone, utc] of [[-4, '05:30'], [-5, '06:30']] as const) {
    const birth = { ...newYorkFold, clock: `01:30:00${timezone === -4 ? '-04:00' : '-05:00'}` };
    const expected = `2024-11-03T${utc}:00.000Z`;
    const astro = await calculate('astrolabe', normalizeAgentToolInput('astrolabe', { birth }));
    const bazi = await calculate('bazi', normalizeAgentToolInput('bazi', { birth, gender: 'female' }));
    assert.equal(astro.data.basis.utcDateTime, expected);
    assert.equal(bazi.data.chart?.basis.utcTimestamp, Date.parse(expected));
  }
  for (const method of ['astrolabe', 'bazi'] as const) {
    const birth = { ...newYorkFold, clock: '01:30:00-05:00', timezone: -4 };
    assert.throws(() => normalizeAgentToolInput(method, { birth }), /clock 内的 UTC 偏移与显式 timezone 冲突/);
    assert.doesNotThrow(() => normalizeAgentToolInput(method, { birth: { ...birth, timezone: -5 } }));
  }
});

test('合盘历史保留双方的有效回拨偏移，重复保存同一瞬时仍查重', (t) => {
  const entries = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const first = { name: '甲', year: '2024', month: '11', day: '03', timeZoneId: newYorkFold.timeZoneId,
    birthTimeKind: 'exact' as const, birthHour: '01', birthMinute: '30', birthSecond: '00' };
  const second = { ...first, name: '乙' };
  const early = upsertCompatibilityRecord({ ...first, timezone: -4 }, { ...second, timezone: -4 });
  const lateFirst = upsertCompatibilityRecord({ ...first, timezone: -5 }, { ...second, timezone: -4 });
  const lateSecond = upsertCompatibilityRecord({ ...first, timezone: -4 }, { ...second, timezone: -5 });
  assert.equal(new Set([early.id, lateFirst.id, lateSecond.id]).size, 3);
  assert.equal(upsertCompatibilityRecord({ ...first, timezone: -5 }, { ...second, timezone: -4 }).id, lateFirst.id);
  assert.equal(loadCompatibilityRecords().length, 3);

  const unambiguous = { ...first, birthHour: '03' };
  const ordinary = upsertCompatibilityRecord(unambiguous, second);
  assert.equal(upsertCompatibilityRecord({ ...unambiguous, timezone: -5 }, second).id, ordinary.id);
});

test('上海历史夏令时午夜后按实际民用日期计算光照和正午', async () => {
  const { data } = await calculate('calendar', { calendar: { kind: 'solar-illumination', time: shanghaiDst,
    latitude: shanghai.latitude, longitude: shanghai.longitude } });
  const result = data.result;
  assert.equal(result.kind, 'solar-illumination');
  assert.equal(result.utcDateTime, '1986-07-14T15:30:00.000Z');
  assert.equal(result.localDateTime, '1986-07-15T00:30:00');
  assert.equal(result.timezone, 9);
  assert.equal(result.window.startUtcMs, Date.parse('1986-07-14T15:00:00Z'));
  assert.equal(result.window.endUtcMs, Date.parse('1986-07-15T15:00:00Z'));
  assert.equal(result.sunriseSunset.crossings.length, 2);
  assert.ok(result.sunriseSunset.crossings.every((event) => event.localDateTime.startsWith('1986-07-15T')));
  assert.equal(result.apparentSolarNoons.length, 1);
  assert.match(result.apparentSolarNoons[0].localDateTime, /^1986-07-15T/);
});

test('南北地理极点保留完整光照及阈值状态，视太阳正午为空', async () => {
  for (const [latitude, status] of [[90, '全天高于阈值'], [-90, '全天低于阈值']] as const) {
    const { data } = await calculate('calendar', { calendar: { kind: 'solar-illumination',
      time: { year: 2024, month: 6, day: 21, hour: 12, minute: 0, timezone: 0 }, latitude, longitude: 0 } });
    const result = data.result;
    assert.equal(result.kind, 'solar-illumination');
    assert.equal(result.sunriseSunset.status, status);
    assert.equal(result.daylight, latitude > 0);
    assert.ok(Number.isFinite(result.sun.geometricAltitudeDegrees));
    assert.deepEqual(result.apparentSolarNoons, []);
    assert.match(data.limitations.join('\n'), /地理极点.*不支持视太阳正午/);
  }
});

test('西洋即时盘的上海真太阳时按排盘偏移投影，保留原民用钟表', async () => {
  const { data } = await calculate('instant', { type: 'astrolabe', question: '核对时刻',
    at: '1986-07-14T15:30:00Z', timeStandard: 'true-solar', observer: { ...shanghai, longitude: 121 } });
  assert.equal(data.basis.utcDateTime, '1986-07-14T15:30:00.000Z');
  assert.equal(data.basis.localDateTime, '1986-07-15T00:30:00');
  assert.equal(data.basis.timezone, 9);
  assert.equal(data.astrolabe?.basis.timezone, 8);
  assert.equal(data.basis.trueSolarDateTime, '1986-07-14T23:28:11');
});

test('西洋与七政范围的近似整分钟固定偏移正确投影午夜首秒并可追问', async () => {
  const question = '核对午夜';
  const birth = { ...midnight, latitude: shanghai.latitude, longitude: shanghai.longitude, timezone: 7.99999999 };
  const input = { question, birth, range: { start: '2024-03-20T16:00:00Z', end: '2024-03-20T16:00:02Z' } };
  const astro = await calculate('astrolabe-range', input);
  const qizheng = await calculate('qizheng-range', input);
  for (const result of [astro, qizheng] as const) {
    const first = result.data.branches[0].first;
    assert.deepEqual(first.input.birth, { ...birth, timezone: 8 });
    assert.equal(first.basis.utcDateTime, '2024-03-20T16:00:00.000Z');
    assert.equal(first.basis.timezone, 8);
    assert.equal(result.data.branches.at(-1)?.last.basis.utcDateTime, '2024-03-20T16:00:01.000Z');
    const reply = await reprompt({ method: result.method, result, question: '继续核对午夜' });
    assert.match(reply.prompt.text, /继续核对午夜/);
  }
  assert.equal(qizheng.data.branches[0].first.basis.localDateTime, '2024-03-21T00:00:00');
});

test('七政收集器在上海夏令时民用午夜保留前后两个光照窗口', async () => {
  const input = { question: '核对民用日', birth: { ...shanghai, year: 1986, month: 7, day: 14,
    hour: 23, minute: 59, second: 59, timeStandard: 'true-solar' as const },
  range: { start: '1986-07-14T14:59:59Z', end: '1986-07-14T15:00:01Z', pageSize: 1 } };
  const pages = await collectQizhengRange(input, async (page) => (await calculate('qizheng-range', page)).data);
  const direct = await calculate('qizheng-range', { ...input, range: { ...input.range, pageSize: 2 } });
  const { branches } = pages.data;
  assert.deepEqual(branches, direct.data.branches);
  assert.deepEqual(branches.map(({ startIndex, endIndex }) => [startIndex, endIndex]), [[0, 1], [1, 2]]);
  assert.deepEqual(branches.map(({ first }) => first.basis.localDateTime.slice(0, 10)), ['1986-07-14', '1986-07-14']);
  assert.deepEqual(branches.map(({ first }) => first.illumination.window.startUtcMs),
    ['1986-07-13T15:00:00Z', '1986-07-14T15:00:00Z'].map(Date.parse));
  assert.deepEqual(branches.map(({ first }) => first.illumination.sunriseSunset.crossings[0].localDateTime.slice(0, 10)),
    ['1986-07-14', '1986-07-15']);
  assert.match((await reprompt({ method: 'qizheng-range', result: pages, question: '核对两天日出' })).prompt.text, /核对两天日出/);

  const [first, second] = branches;
  const fingerprint = JSON.parse(first.fingerprint);
  delete fingerprint.illumination.dayStartUtcMs;
  const archived = { ...pages, data: { ...pages.data, branches: [{
    ...first, fingerprint: JSON.stringify(fingerprint), endIndex: second.endIndex, last: second.last,
    metrics: mergeRangeMetrics(first.metrics, second.metrics),
  }] } };
  await assert.rejects(() => reprompt({ method: 'qizheng-range', result: archived, question: '恢复旧版范围' }), /不一致/);
});

test('六爻真太阳午夜以盘面和历法背景共同跨日的首个整秒切分', async () => {
  const almostMidnight = Date.parse('1969-12-31T14:40:50Z');
  const longitude = 140.56320313287088;
  const solar = trueSolarTime(new Date(almostMidnight), longitude);
  assert.equal(projectTrueSolarClock(almostMidnight, longitude, solar.equationOfTimeMinutes).clockTimestamp, -1000);
  const liuyao = { method: 'manual' as const, yaos: [7, 8, 7, 8, 7, 8], timeStandard: 'true-solar' as const,
    longitude, ziHourMode: '00:00' as const };
  const range = { start: '1969-12-31T14:40:48Z', end: '1969-12-31T14:40:53Z' };
  const { data } = await calculate('liuyao', { question: '核对换日', range, liuyao });
  assert.equal(data.kind, 'range');
  assert.deepEqual(data.branches.map(({ startTimestamp, endTimestamp }) => [startTimestamp, endTimestamp]),
    [[Date.parse(range.start), almostMidnight + 1000], [almostMidnight + 1000, Date.parse(range.end)]]);
  assert.deepEqual(data.branches.map(({ background }) => background.solar),
    [{ year: 1969, month: 12, day: 31 }, { year: 1970, month: 1, day: 1 }]);
  assert.notEqual(data.branches[0].data.ganzhi.day, data.branches[1].data.ganzhi.day);
  for (const timestamp of [almostMidnight, almostMidnight + 1000]) {
    const single = await calculate('liuyao', { question: '核对单盘', divinationTime: new Date(timestamp).toISOString(), liuyao });
    assert.ok('ganzhi' in single.data);
    assert.deepEqual(single.data.ganzhi, data.branches[timestamp === almostMidnight ? 0 : 1].data.ganzhi);
  }
});

test('远程西洋星盘小行星范围默认按 4 秒分页并可完整收集', async () => {
  const input = { question: '核对分页', birth: { ...midnight, ...shanghai }, options: { includeAsteroids: true },
    range: { start: '2024-03-20T16:00:00Z', end: '2024-03-20T16:00:09Z' } };
  const prepare = (value: unknown) => astrolabeRangeInput.parse(
    prepareRemoteCalculationInput('astrolabe-range', value, (source) => astrolabeRangeInput.parse(source)),
  );
  assert.equal(remoteAstrolabeRangePageSize(input), 4);
  assert.equal(remoteAstrolabeRangePageSize({ ...input, options: undefined }), 10);
  assert.equal(remoteAstrolabeRangePageSize({ birth: { timezone: 8 } }), 12);
  assert.equal(remoteAstrolabeRangePageSize({ flow: {} }), 2);
  assert.equal(remoteAstrolabeRangePageSize({ flow: { period: {} } }), 1);
  assert.equal(prepare({ ...input, options: undefined }).range.pageSize, undefined);
  assert.equal(prepare({ ...input, range: { ...input.range, pageSize: 2 } }).range.pageSize, 2);
  assert.throws(() => prepare({ ...input, range: { ...input.range, pageSize: 5 } }), /每页最多 4 秒/);
  const progress: number[] = [];
  const collected = await collectAstrolabeRange(input, (page) => {
    const prepared = prepare(page);
    assert.equal(prepared.range.pageSize, 4);
    return calculateAstrolabeRangeData(prepared);
  }, { onProgress: (completed) => progress.push(completed) });
  assert.deepEqual(progress, [4, 8, 9]);
  const local = await calculateAstrolabeRangeData(astrolabeRangeInput.parse(input));
  assert.deepEqual(collected.data.branches, local.branches);
});
