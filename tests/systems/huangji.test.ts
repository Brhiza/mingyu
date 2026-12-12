import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SolarTerm } from 'tyme4ts';
import { calculate, reprompt } from '../../src/core';
import { PROMPT_CATALOG as catalog } from '../../src/prompt/prompt-catalog';
import worker from '../../src/worker';
import { calculateCycle } from '../../src/systems/huangji/cycle';
import {
  calculateHuangjiSixDayCycleFromDate,
  parseHuangjiSixDayDateTime,
  calculateHuangjiSixDayCycle,
} from '../../src/systems/huangji/six-day';
import { generateHuangjiRange } from '../../src/systems/huangji-chart';
import {
  buildDivinationPayload,
  toBeijingIsoFromDate,
  type DivinationFormStateSnapshot,
} from '../../src/app/components/divination/divination-form-helpers';
import { describe } from 'node:test';

const currentTime = '2025-01-01T00:00:00Z';
const question = '整体变化如何';
const sixDayTime = '2026-08-24T15:30:00+08:00';
const epoch = '2026-08-20T00:00:00+08:00';

test('值年提示词包含各层卦辞爻象和断法，自定义纪元不虚构值年卦', async () => {
  const result = await calculate('huangji-jingshi', {
    currentTime, question, huangji: { mode: 'year', year: 2025 },
    prompt: { topicId: 'timing', subtopicId: 'decision', schools: ['yuanhui', 'guaqi'], includeClassics: true },
  });
  const chart = result.data.chart;
  for (const key of ['governing', 'yun', 'sixtyYear', 'decade'] as const) {
    const hexagram = chart.forecast!.hexagrams[key].hexagram;
    assert.ok(result.prompt.text.includes(hexagram.name));
    assert.ok(result.prompt.text.includes(hexagram.judgment));
  }
  for (const hexagram of Object.values(chart.forecast!.relatedHexagrams)) {
    assert.ok(result.prompt.text.includes(hexagram.name));
    assert.ok(result.prompt.text.includes(hexagram.judgment));
  }
  for (const text of ['决策时机', '元会运世法', '值年卦气法', '分别分析', '经典依据']) {
    assert.ok(result.prompt.text.includes(text), text);
  }
  const coordinate = await calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'coordinate', epochYear: 500, elapsedYears: 360 }, prompt: { schools: ['guaqi'] } });
  assert.match(coordinate.prompt.text, /没有通行值年卦/);
  assert.equal(coordinate.data.chart.forecast, undefined);
  const beforeEra = await calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'year', year: -1 } });
  assert.match(beforeEra.prompt.text, /目标年：公元前1年/);
  assert.match(beforeEra.prompt.text, /公元纪年（无公元0年）/);
});

test('年月日时及两种六日逐爻模型保留历元、时区与卦位', async () => {
  for (const date of ['2024-12-20T12:00:00Z', '2024-12-21T12:00:00Z', '2026-08-24T15:30:00+08:00']) {
    const result = await calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'datetime', date } });
    assert.ok(result.data.chart.dateTimeForecast?.hexagrams.hourJing.name);
  }
  for (const model of ['six-day-seven-part', 'six-day-explicit-epoch'] as const) {
    const settings = { mode: 'six-day' as const, dateTime: sixDayTime, calendarModel: model, ...(model === 'six-day-explicit-epoch' ? { epochDateTime: epoch } : {}) };
    const result = await calculate('huangji-jingshi', { currentTime, question, huangji: settings });
    assert.equal(result.data.chart.sixDayCycle?.calendar.model, model);
    assert.ok(result.prompt.text.includes(result.data.chart.sixDayCycle!.hexagrams.hourly.name));
  }
});

test('年月日时覆盖节气交接及四小时时段，保留经纬层级的资料', async () => {
  const timestamps: number[] = [];
  for (const year of [1900, 2024, 2199]) {
    for (let index = 0; index < 24; index++) {
      const time = SolarTerm.fromIndex(year, index).getJulianDay().getSolarTime();
      const date = new Date(0);
      date.setUTCFullYear(time.getYear(), time.getMonth() - 1, time.getDay());
      date.setUTCHours(time.getHour() - 8, time.getMinute(), time.getSecond(), 0);
      timestamps.push(date.getTime() - 1, date.getTime(), date.getTime() + 1);
    }
  }
  for (const hour of [0, 3, 4, 7, 8, 11, 12, 15, 16, 19, 20, 23]) {
    timestamps.push(Date.UTC(2024, 1, 29, hour - 8, 30));
  }
  for (const timestamp of timestamps) {
    const date = new Date(timestamp).toISOString();
    const result = await calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'datetime', date } });
    const detail = result.data.chart.dateTimeForecast!;
    for (const key of ['monthJing', 'xunWei', 'daily', 'hourJing'] as const) {
      assert.ok(result.prompt.text.includes(detail.hexagrams[key].name), `${date} ${key}`);
      assert.ok(result.prompt.text.includes(detail.hexagrams[key].judgment), `${date} ${key} 卦辞`);
    }
    assert.ok(result.prompt.text.includes(detail.calendar.hourRange), date);
    assert.match(result.prompt.text, /映射/);
  }
});

test('原盘追问保留起法及历元，拒绝修改盘面和错误组合', async () => {
  const modes = [
    { mode: 'year', year: 2025 },
    { mode: 'datetime', date: '2026-08-24T15:30:00+08:00' },
    { mode: 'coordinate', epochYear: 500, elapsedYears: 11845 },
    { mode: 'six-day', dateTime: sixDayTime, calendarModel: 'six-day-seven-part' },
    { mode: 'six-day', dateTime: sixDayTime, calendarModel: 'six-day-explicit-epoch', epochDateTime: epoch },
  ];
  for (const huangji of modes) {
    const saved = JSON.parse(JSON.stringify(await calculate('huangji-jingshi', { currentTime, question, huangji })));
    const next = await reprompt({ method: 'huangji-jingshi', result: saved, question: '新的问题', prompt: { schools: ['yuanhui', 'guaqi'], includeClassics: true } });
    assert.match(next.prompt.text, /新的问题/);
    assert.match(next.prompt.text, /元会运世法/);
    assert.match(next.prompt.text, /值年卦气法/);
    assert.match(next.prompt.text, /经典依据/);
    const bad = structuredClone(saved); bad.data.chart.position.shi.indexInYun = 999;
    await assert.rejects(() => reprompt({ method: 'huangji-jingshi', result: bad, question: '追问' }), /不一致/);
  }
  for (const invalid of [
    { mode: 'year', year: 0 }, { mode: 'year', year: 2025, epochYear: 1000 },
    { mode: 'datetime', date: '2026-08-24' }, { mode: 'coordinate', epochYear: 1000 },
    { mode: 'coordinate', epochYear: 1000, year: 2025, elapsedYears: 1025 },
    { mode: 'six-day', dateTime: sixDayTime, calendarModel: 'six-day-explicit-epoch' },
    { mode: 'six-day', dateTime: sixDayTime, calendarModel: 'six-day-seven-part', epochDateTime: epoch },
  ]) await assert.rejects(() => calculate('huangji-jingshi', { currentTime, question, huangji: invalid }));
  await assert.rejects(() => calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'year', year: 2025 }, prompt: { scope: 'yearly' } }));
  const baseline = JSON.parse(readFileSync(new URL('../fixtures/prompt-capabilities-baseline.json', import.meta.url), 'utf8'));
  const original = baseline.promptCapabilities.find((item: any) => item.methodId === 'huangji-jingshi');
  assert.deepEqual(catalog['huangji-jingshi'].topicIds, original.topicIds);
  assert.deepEqual(catalog['huangji-jingshi'].subtopics, original.subtopics);
  const saved = JSON.parse(JSON.stringify(await calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'year', year: 2025 } })));
  for (const [topicId, choices] of Object.entries(catalog['huangji-jingshi'].subtopics)) for (const choice of choices as { id: string; label: string }[]) {
    const response = await reprompt({ method: 'huangji-jingshi', result: saved, question: '追问', prompt: { topicId, subtopicId: choice.id } });
    assert.ok(response.prompt.text.includes(choice.label));
  }
});

test('Worker HTTP 与 MCP 使用同一皇极盘面及提示词', async () => {
  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'huangji-jingshi' };
  const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
  const input = { currentTime, question, huangji: { mode: 'year', year: 2025 } };
  const response = await send('/api/calculate', { method: 'huangji-jingshi', input });
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal((await send('/api/prompt', { method: 'huangji-jingshi', result: saved, question: '追问' })).status, 200);
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'huangji-jingshi', arguments: input } });
  assert.equal(mcp.status, 200);
  assert.equal((await mcp.json()).result.structuredContent.data.chart.input.year, 2025);
  const timed = { currentTime, question, huangji: { mode: 'datetime', date: '2024-12-21T12:00:00Z' } };
  const httpTimed = await send('/api/calculate', { method: 'huangji-jingshi', input: timed });
  assert.equal(httpTimed.status, 200);
  const timedResult = await httpTimed.json();
  const continued = await send('/api/prompt', { method: 'huangji-jingshi', result: timedResult, question: '继续分析时经卦' });
  assert.equal(continued.status, 200);
  assert.ok((await continued.json()).prompt.text.includes(timedResult.data.chart.dateTimeForecast.hexagrams.hourJing.name));
  const mcpTimed = await send('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'huangji-jingshi', arguments: timed } });
  assert.equal(mcpTimed.status, 200);
  assert.deepEqual((await mcpTimed.json()).result.structuredContent.data.chart, timedResult.data.chart);
});

describe('huangji reference', () => {
  const currentTime = '2025-01-01T00:00:00Z';
  const question = '解释这份资料';

  test('资料表追问复核来源、行文和参数，不混用排盘口径', async () => {
    for (const huangji of [
      { mode: 'reference', table: 'sound-rhythm' },
      { mode: 'reference', table: 'animal-plant' },
      { mode: 'reference', table: 'historical-era', shiIndex: 2190 },
    ]) {
      const saved = JSON.parse(JSON.stringify(await calculate('huangji-jingshi', { currentTime, question, huangji })));
      const next = await reprompt({ method: 'huangji-jingshi', result: saved, question: '继续解释' });
      assert.match(next.prompt.text, /继续解释/);
      assert.ok(next.prompt.text.includes(saved.data.reference.title));
      const changed = structuredClone(saved); changed.data.reference.title = '伪造资料';
      await assert.rejects(() => reprompt({ method: 'huangji-jingshi', result: changed, question: '追问' }), /不一致/);
    }
    for (const huangji of [
      { mode: 'reference', table: 'historical-era' },
      { mode: 'reference', table: 'historical-era', shiIndex: 2148 },
      { mode: 'reference', table: 'historical-era', shiIndex: 2209 },
      { mode: 'reference', table: 'animal-plant', shiIndex: 2190 },
      { mode: 'reference', table: 'unknown' },
    ]) await assert.rejects(() => calculate('huangji-jingshi', { currentTime, question, huangji }));
    await assert.rejects(() => calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'reference', table: 'sound-rhythm' }, prompt: { schools: ['yuanhui'] } }));
  });

  test('Worker HTTP 和 MCP 提供原表及追问', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'huangji-jingshi' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { currentTime, question, huangji: { mode: 'reference', table: 'historical-era', shiIndex: 2190 } };
    const response = await send('/api/calculate', { method: 'huangji-jingshi', input });
    assert.equal(response.status, 200);
    const saved = await response.json();
    assert.equal((await send('/api/prompt', { method: 'huangji-jingshi', result: saved, question: '追问' })).status, 200);
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'huangji-jingshi', arguments: input } });
    assert.equal(mcp.status, 200);
    assert.equal((await mcp.json()).result.structuredContent.data.reference.rows.length, 30);
  });
  test('全部经辰表分页保留三十行与出处，资料表注明来源', async () => {
    for (const table of ['sound-rhythm', 'animal-plant'] as const) {
      const result = await calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'reference', table } });
      assert.ok(result.prompt.text.includes(result.data.reference.title));
      assert.ok(result.data.reference.source.every((source) => result.prompt.text.includes(source.revision)));
    }
    for (let shiIndex = 2149; shiIndex <= 2208; shiIndex++) {
      const result = await calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'reference', table: 'historical-era', shiIndex } });
      assert.equal(result.data.reference.shiIndex, shiIndex);
      assert.equal(result.data.reference.rows.length, 30);
      assert.ok(result.prompt.text.includes(result.data.reference.source.revision));
      for (const row of result.data.reference.rows) if (row.sourceText) assert.ok(result.prompt.text.includes(row.sourceText));
    }
  });
});

function buildLegacySixDayChart(settings: {
  dateTime: string;
  timezone: number;
  calendarModel: 'six-day-seven-part' | 'six-day-explicit-epoch';
  epochDateTime?: string;
}) {
  const sixDayDate = parseHuangjiSixDayDateTime(settings.dateTime, settings.timezone, undefined, settings.calendarModel, settings.epochDateTime);
  const sixDayCycle = calculateHuangjiSixDayCycleFromDate(sixDayDate, { legacyHistoricalTerms: true });
  const cycle = calculateCycle({ year: sixDayCycle.calendar.targetYear });
  return {
    ...cycle,
    input: { ...cycle.input, mode: '六日逐爻公历' as const },
    calculationChain: [...cycle.calculationChain, ...sixDayCycle.calculationChain],
    limitations: [...cycle.limitations, ...sixDayCycle.limitations],
    sixDayCycle,
  };
}

test('皇极经世 six-day（含 1579 与 1582-10-15 及显式历元）旧快照可通过复问并拒绝篡改', async () => {
  for (const dateTime of ['1579-01-01T09:00:00+08:00', '1582-10-15T12:00:00+08:00'] as const) {
    const huangji = {
      mode: 'six-day' as const,
      dateTime,
      timezone: 8,
      calendarModel: 'six-day-seven-part' as const,
    };
    const input = { currentTime: dateTime, huangji, question: '核查六日逐爻历史冬至锚点' };
    const modern = await calculate('huangji-jingshi', input);
    const legacyChart = buildLegacySixDayChart(huangji);

    const reprompted = await reprompt({
      method: 'huangji-jingshi',
      result: { ...modern, data: { input: huangji, chart: legacyChart } },
      question: '请继续解盘',
    });
    assert.ok(reprompted.prompt.text.includes(`周期第${legacyChart.sixDayCycle.dayOfCycle}日`));

    const tampered = structuredClone(legacyChart);
    tampered.sixDayCycle.dayOfCycle += 1;
    await assert.rejects(
      reprompt({ method: 'huangji-jingshi', result: { ...modern, data: { input: huangji, chart: tampered } }, question: '篡改' }),
      /不一致/,
    );
  }

  const explicitSettings = {
    mode: 'six-day' as const,
    dateTime: '1579-01-01T09:00:00+08:00',
    timezone: 8,
    calendarModel: 'six-day-explicit-epoch' as const,
    epochDateTime: '1578-12-20T00:00:00+08:00',
  };
  const explicitModern = await calculate('huangji-jingshi', {
    currentTime: '1579-01-01T09:00:00+08:00',
    huangji: explicitSettings,
    question: '核查显式历元历史值年背景',
  });
  const explicitLegacyChart = buildLegacySixDayChart(explicitSettings);
  const explicitReprompted = await reprompt({
    method: 'huangji-jingshi',
    result: { ...explicitModern, data: { input: explicitSettings, chart: explicitLegacyChart } },
    question: '复问显式历元',
  });
  assert.ok(explicitReprompted.prompt.text.includes('显式历元'));

  const explicitTampered = structuredClone(explicitLegacyChart);
  explicitTampered.sixDayCycle.calendar.targetYear += 1;
  await assert.rejects(
    reprompt({ method: 'huangji-jingshi', result: { ...explicitModern, data: { input: explicitSettings, chart: explicitTampered } }, question: '篡改' }),
    /不一致/,
  );
});

test('皇极经世 range 历史节气旧快照可通过复问并拒绝篡改', async () => {
  const input = {
    currentTime: '1579-01-01T08:30:00+08:00',
    range: { start: '1579-01-01T00:30:00.000Z', end: '1579-01-01T01:30:00.000Z' },
    huangji: { mode: 'datetime' as const },
    question: '核查历史范围盘面',
  };
  const modern = await calculate('huangji-jingshi', input);
  const legacyRange = await generateHuangjiRange(input.range, input.huangji, { legacyHistoricalTerms: true });

  const reprompted = await reprompt({
    method: 'huangji-jingshi',
    result: { ...modern, data: legacyRange },
    question: '复问历史范围盘面',
  });
  assert.ok(reprompted.prompt.text.includes('分支 1'));

  const tampered = structuredClone(legacyRange) as Record<string, any>;
  tampered.branches[0].chart.dateTimeForecast.calendar.dayOfYear += 1;
  await assert.rejects(
    reprompt({ method: 'huangji-jingshi', result: { ...modern, data: tampered }, question: '篡改' }),
    /不一致/,
  );
});

test("紫微牌按外推格里历北京日期取日干四化并保持子时换日", async () => {
  const reformGap = await calculate('ziwei-cards', {
    divinationTime: '1582-10-10T12:00:00+08:00',
    ziweiCards: {
      spread: 'three',
      selectionMode: 'manual',
      manualCardIds: ['ziwei', 'tianji', 'taiyang'],
    },
    question: '改历空缺日占卜',
  });
  assert.ok((reformGap.data as { siHuaStem: string }).siHuaStem);

  const year1000Input = {
    currentTime: '1000-06-01T12:00:00+08:00',
    divinationTime: '1000-06-01T12:00:00+08:00',
    ziweiCards: {
      spread: 'three' as const,
      selectionMode: 'manual' as const,
      manualCardIds: ['jumen', 'pojun', 'ziwei'],
    },
    question: '公元1000年占日干',
  };
  const year1000 = await calculate('ziwei-cards', year1000Input);
  const year1000Data = year1000.data as Record<string, any>;
  assert.equal(year1000Data.siHuaStem, '丁');

  // 保持北京时间 00:00 零点日界，不在 23:00 提前换日干
  const lateEvening = await calculate('ziwei-cards', {
    divinationTime: '2026-03-15T23:30:00+08:00',
    ziweiCards: { spread: 'single', selectionMode: 'manual', manualCardIds: ['ziwei'] },
    question: '23:30日干',
  });
  const noonSameDay = await calculate('ziwei-cards', {
    divinationTime: '2026-03-15T12:00:00+08:00',
    ziweiCards: { spread: 'single', selectionMode: 'manual', manualCardIds: ['ziwei'] },
    question: '12:00日干',
  });
  const nextMidnight = await calculate('ziwei-cards', {
    divinationTime: '2026-03-16T00:00:00+08:00',
    ziweiCards: { spread: 'single', selectionMode: 'manual', manualCardIds: ['ziwei'] },
    question: '00:00日干',
  });
  assert.equal((lateEvening.data as { siHuaStem: string }).siHuaStem, (noonSameDay.data as { siHuaStem: string }).siHuaStem);
  assert.notEqual((nextMidnight.data as { siHuaStem: string }).siHuaStem, (noonSameDay.data as { siHuaStem: string }).siHuaStem);

  // 兼容旧版按儒略历取日干的已保存快照（1000-06-01 原为 癸）并拒绝篡改
});

describe('huangji six day', () => {
  const currentTime = '2025-01-01T00:00:00Z';
  const question = '此时变化如何？';

  test('书绪言扫描例的复卦六日及四小时变爻', () => {
    // 《书绪言》中华书局聚珍仿宋本第二册第 10 页：复初变坤，次变临，历明夷震屯颐。
    const daily = ['坤', '临', '明夷', '震', '屯', '颐', '剥'];
    for (const [elapsedDays, name] of daily.entries()) {
      const result = calculateHuangjiSixDayCycle({ elapsedDays, hour: 0 });
      assert.equal(result.hexagrams.jing.shortName, elapsedDays < 6 ? '复' : '颐');
      assert.equal(result.hexagrams.daily.shortName, name);
    }
    for (const [index, name] of ['复', '师', '谦', '豫', '比', '剥'].entries()) {
      assert.equal(calculateHuangjiSixDayCycle({ elapsedDays: 0, hour: index * 4 }).hexagrams.hourly.shortName, name);
    }
  });

  test('两种六日逐爻模型保留历元、时区、毫秒和冬至边界', async () => {
    const cases = [
      { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2026-08-24T15:30:00+08:00' },
      { mode: 'six-day', calendarModel: 'six-day-explicit-epoch', dateTime: '2026-08-24T15:30:00+08:00', epochDateTime: '2026-08-20T00:00:00+08:00' },
      { mode: 'six-day', calendarModel: 'six-day-explicit-epoch', dateTime: '2026-03-09T00:00:00', epochDateTime: '2026-03-07T00:00:00', timeZoneId: 'America/New_York' },
      { mode: 'six-day', calendarModel: 'six-day-explicit-epoch', dateTime: '2026-11-01T01:30:00-04:00', epochDateTime: '2026-03-07T00:00:00-05:00', timeZoneId: 'America/New_York' },
      { mode: 'six-day', calendarModel: 'six-day-explicit-epoch', dateTime: '2026-11-01T01:30:00-05:00', epochDateTime: '2026-03-07T00:00:00-05:00', timeZoneId: 'America/New_York' },
      { mode: 'six-day', calendarModel: 'six-day-explicit-epoch', dateTime: '2016-11-06T00:00:00.001-05:00', epochDateTime: '2016-11-06T00:00:00-05:00', timeZoneId: 'America/Havana' },
      { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '1974-12-22T12:00:00', timeZoneId: 'America/Montevideo' },
      { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '1900-01-02T12:00:00', timeZoneId: 'Asia/Shanghai' },
      { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '0001-12-24T00:00:00+08:00' },
      { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '9999-01-07T00:00:00+08:00' },
      { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2025-12-22T05:03:04+14:00' },
      { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2025-12-22T05:03:05+14:00' },
      { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2025-12-21T05:03:04-10:00' },
      { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2025-12-21T05:03:05-10:00' },
    ] as const;
    for (const settings of cases) {
      const { dateTime, calendarModel } = settings;
      const result = await calculate('huangji-jingshi', { currentTime, question, huangji: settings });
      const cycle = result.data.chart.sixDayCycle!;
      for (const hexagram of Object.values(cycle.hexagrams)) {
        assert.ok(result.prompt.text.includes(hexagram.name), dateTime);
        assert.ok(result.prompt.text.includes(hexagram.judgment), dateTime);
      }
      assert.ok(result.prompt.text.includes(cycle.anchor.dateTime), dateTime);
      assert.ok(result.prompt.text.includes(cycle.hourRange), dateTime);
      const next = await reprompt({ method: 'huangji-jingshi', result: JSON.parse(JSON.stringify(result)), question: '继续追问' });
      assert.match(next.prompt.text, /继续追问/);
      assert.ok(next.prompt.text.includes(cycle.hexagrams.hourly.name));
    }
  });

  test('不存在或未消歧的当地时刻、时区冲突及历元越界均被拒绝', async () => {
    const cases = [
      { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2026-03-08T02:30:00', timeZoneId: 'America/New_York' },
      { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2026-11-01T01:30:00', timeZoneId: 'America/New_York' },
      { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2026-07-01T12:00:00-05:00', timeZoneId: 'America/New_York' },
      { mode: 'six-day', calendarModel: 'six-day-explicit-epoch', dateTime: '2026-01-01T00:00:00+08:00', epochDateTime: '2026-01-02T00:00:00+08:00' },
      { mode: 'six-day', calendarModel: 'six-day-explicit-epoch', dateTime: '2027-01-01T00:00:00+08:00', epochDateTime: '2026-01-01T00:00:00+08:00' },
      { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2026-02-30T12:00:00+08:00' },
    ];
    for (const huangji of cases) await assert.rejects(() => calculate('huangji-jingshi', { currentTime, question, huangji }), undefined, JSON.stringify(huangji));
  });

  test('Worker 与 MCP 在六日逐爻上返回同一盘面并可追问', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'huangji-jingshi' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { currentTime, question, huangji: { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2026-07-01T12:00:00', timeZoneId: 'America/New_York' } };
    const response = await send('/api/calculate', { method: 'huangji-jingshi', input });
    assert.equal(response.status, 200);
    const saved = await response.json();
    assert.equal((await send('/api/prompt', { method: 'huangji-jingshi', result: saved, question: '追问' })).status, 200);
    const called = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'huangji-jingshi', arguments: input } });
    assert.equal(called.status, 200);
    assert.deepEqual((await called.json()).result.structuredContent.data.chart, saved.data.chart);
  });

  function createHuangjiSixDayFormSnapshot(
    overrides: Partial<DivinationFormStateSnapshot> = {},
  ): DivinationFormStateSnapshot {
    return {
      method: 'huangji-jingshi',
      question,
      nowYear: 2026,
      timeMode: 'current',
      customDate: '2026-08-24',
      customTime: '15:30',
      liveNowDate: new Date('2025-12-31T18:15:42Z'),
      useTrueSolar: false,
      placeLongitude: 116.416,
      liuyaoCastMode: 'coins',
      liuyaoCoinThrows: [],
      liuyaoManualYaos: [7, 8, 7, 8, 7, 8],
      liuyaoYarrowLines: [],
      meihuaCastMode: 'time',
      meihuaNumber: '',
      meihuaCharText: '',
      meihuaSoundCount: '',
      meihuaDirection: 'south',
      meihuaObjectType: 'fire',
      qimenMethod: 'zhuanpan',
      qimenScope: 'hour',
      liurenGuiRenTable: 'jia-wu-geng-chou-wei',
      jinkoujueMode: 'time',
      jinkoujueBranch: '午',
      jinkoujueNumber: '',
      taiyiScope: 'year',
      taiyiYear: '2026',
      xiaoliurenRule: 'common',
      xiaoliurenMode: 'time',
      xiaoliurenNumbers: ['', '', ''],
      huangjiMode: 'six-day',
      huangjiYear: '2026',
      wuyunYear: '2026',
      tarotDeckScope: 'all',
      tarotSpreadId: 'three',
      tarotDrawMode: 'random',
      tarotReversalMode: 'realistic',
      tarotDrawnCards: [],
      lenormandSpreadId: 'three',
      lenormandDrawMode: 'random',
      lenormandDrawnCards: [],
      zhugeCastMode: 'text',
      zhugeChars: ['', '', ''],
      zhugeNumbers: ['', '', ''],
      kongmingCoins: [],
      ssgwMode: 'random',
      ssgwNumber: '',
      ssgwConfirmed: false,
      almanacTopic: 'move',
      almanacCustomKeyword: '',
      almanacStartDate: '2026-08-24',
      almanacEndDate: '2026-08-24',
      almanacWeekendPref: 'any',
      almanacTimePrefs: [],
      almanacParticipants: [],
      fengshuiOrientationKind: 'mountain',
      fengshuiSitMountain: '子',
      fengshuiDegree: 0,
      fengshuiConstructionYear: 2024,
      fengshuiFlowYear: 2026,
      fengshuiMode: '下卦',
      fengshuiPersonYear: '1990',
      fengshuiPersonGender: 'female',
      ...overrides,
    };
  }

  test('表单在此刻与自选模式下均为六日逐爻生成带 +08:00 偏移的北京时间并成功起盘', async () => {
    assert.equal(
      toBeijingIsoFromDate(new Date('2025-12-31T18:15:42Z')),
      '2026-01-01T02:15:42+08:00',
    );

    const currentPayload = buildDivinationPayload(
      createHuangjiSixDayFormSnapshot({
        timeMode: 'current',
        liveNowDate: new Date('2025-12-31T18:15:42Z'),
      }),
    ) as { question: string; huangji: { mode: 'six-day'; dateTime: string; calendarModel: 'six-day-seven-part'; timezone: number } };
    assert.equal(currentPayload.huangji.dateTime, '2026-01-01T02:15:42+08:00');
    assert.equal(currentPayload.huangji.timezone, 8);

    const currentResult = await calculate('huangji-jingshi', { currentTime, ...currentPayload });
    const currentCycle = currentResult.data.chart.sixDayCycle!;
    assert.equal(currentCycle.civilTime.dateTime, '2026-01-01T02:15:42+08:00');
    assert.equal(currentCycle.civilTime.utcDateTime, '2025-12-31T18:15:42.000Z');
    assert.equal(currentCycle.civilTime.timezone, 8);
    assert.equal(currentCycle.civilTime.hour, 2);

    const customPayload = buildDivinationPayload(
      createHuangjiSixDayFormSnapshot({
        timeMode: 'custom',
        customDate: '2026-08-24',
        customTime: '15:30',
      }),
    ) as { question: string; huangji: { mode: 'six-day'; dateTime: string; calendarModel: 'six-day-seven-part'; timezone: number } };
    assert.equal(customPayload.huangji.dateTime, '2026-08-24T15:30:00+08:00');
    assert.equal(customPayload.huangji.timezone, 8);

    const customResult = await calculate('huangji-jingshi', { currentTime, ...customPayload });
    const customCycle = customResult.data.chart.sixDayCycle!;
    assert.equal(customCycle.civilTime.dateTime, '2026-08-24T15:30:00+08:00');
    assert.equal(customCycle.civilTime.timezone, 8);
  });
});
