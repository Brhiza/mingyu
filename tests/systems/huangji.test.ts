import { referenceTermTimestamp } from '../fixtures/solar-term';
import { workerPost } from '../fixtures/worker';
import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { PROMPT_CATALOG as catalog } from '../../src/prompt/prompt-catalog';
import { calculateHuangjiSixDayCycle } from '../../src/systems/huangji/six-day';
import { getHexagramByShortName } from '../../src/systems/huangji/hexagram';
import {
  buildDivinationPayload,
  toBeijingIsoFromDate,
  type ActiveDivinationState,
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

test('两种六日逐爻模型保留历元和卦位', async () => {
  for (const model of ['six-day-seven-part', 'six-day-explicit-epoch'] as const) {
    const settings = { mode: 'six-day' as const, dateTime: sixDayTime, calendarModel: model, ...(model === 'six-day-explicit-epoch' ? { epochDateTime: epoch } : {}) };
    const result = await calculate('huangji-jingshi', { currentTime, question, huangji: settings });
    assert.equal(result.data.chart.sixDayCycle?.calendar.model, model);
    assert.ok(result.prompt.text.includes(result.data.chart.sixDayCycle!.hexagrams.hourly.name));
  }
});

test('冬至交节毫秒切换皇极年，闰日六个时段保留经纬卦辞', async () => {
  for (const year of [1900, 2024, 2199]) {
    const winter = referenceTermTimestamp(year, 0);
    for (const delta of [-1, 0, 1]) {
      const date = new Date(winter + delta).toISOString();
      const result = await calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'datetime', date } });
      const calendar = result.data.chart.dateTimeForecast!.calendar;
      assert.equal(calendar.activeSolarTerm, delta < 0 ? '大雪' : '冬至', date);
      assert.equal(calendar.forecastYear, delta < 0 ? year - 1 : year, date);
    }
  }
  for (let hour = 0; hour < 24; hour += 4) {
    const date = new Date(Date.UTC(2024, 1, 29, hour - 8)).toISOString();
    const result = await calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'datetime', date } });
    const detail = result.data.chart.dateTimeForecast!;
    assert.equal(detail.calendar.hourSegment, hour / 4 + 1);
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
  const saved = JSON.parse(JSON.stringify(await calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'year', year: 2025 } })));
  for (const [topicId, choices] of Object.entries(catalog['huangji-jingshi'].subtopics)) for (const choice of choices as { id: string; label: string }[]) {
    const response = await reprompt({ method: 'huangji-jingshi', result: saved, question: '追问', prompt: { topicId, subtopicId: choice.id } });
    assert.ok(response.prompt.text.includes(choice.label));
  }
});

test('Worker HTTP 与 MCP 使用同一皇极盘面及提示词', async () => {
  const send = workerPost('huangji-jingshi');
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
    const send = workerPost('huangji-jingshi');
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

test('皇极经世历史六日逐爻按冬至或显式历元起算，保存后可追问并拒绝篡改', async () => {
  const cases = [
    { dateTime: '1579-01-01T09:00:00+08:00', expectedDay: 11 },
    { dateTime: '1582-10-15T12:00:00+08:00', expectedDay: 294 },
    { dateTime: '1579-01-01T09:00:00+08:00', epochDateTime: '1578-12-20T00:00:00+08:00', expectedDay: 13 },
  ];
  for (const { dateTime, epochDateTime, expectedDay } of cases) {
    const huangji = {
      mode: 'six-day', dateTime, timezone: 8,
      ...(epochDateTime ? { calendarModel: 'six-day-explicit-epoch', epochDateTime } : { calendarModel: 'six-day-seven-part' }),
    };
    const result = await calculate('huangji-jingshi', { currentTime: dateTime, huangji, question: '核查六日逐爻' });
    const saved = JSON.parse(JSON.stringify(result));
    const cycle = saved.data.chart.sixDayCycle;
    assert.equal(cycle.calendar.model, huangji.calendarModel);
    assert.equal(cycle.dayOfCycle, expectedDay, dateTime);
    const follow = () => reprompt({ method: 'huangji-jingshi', result: saved, question: '请继续解盘' });
    const reply = await follow();
    assert.ok(reply.prompt.text.includes(`周期第${expectedDay}日`));
    if (epochDateTime) {
      assert.match(reply.prompt.text, /显式历元/);
      cycle.calendar.targetYear++;
    } else cycle.dayOfCycle++;
    await assert.rejects(follow, { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  }
});

test('皇极经世历史范围盘保留冬至后日序，追问拒绝被修改的日序', async () => {
  const result = await calculate('huangji-jingshi', {
    currentTime: '1579-01-01T08:30:00+08:00',
    range: { start: '1579-01-01T00:30:00.000Z', end: '1579-01-01T01:30:00.000Z' },
    huangji: { mode: 'datetime' }, question: '核查历史范围盘面',
  });
  const saved = JSON.parse(JSON.stringify(result));
  assert.equal(saved.data.branches.length, 1);
  const calendar = saved.data.branches[0].chart.dateTimeForecast.calendar;
  assert.equal(calendar.dayOfYear, 10);
  const follow = () => reprompt({ method: 'huangji-jingshi', result: saved, question: '复问历史范围盘面' });
  assert.match((await follow()).prompt.text, /分支 1/);
  calendar.dayOfYear++;
  await assert.rejects(follow, { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('紫微牌按外推格里历的北京日期取日干，午夜换日', async () => {
  const reformGap = await calculate('ziwei-cards', {
    divinationTime: '1582-10-10T12:00:00+08:00',
    ziweiCards: {
      spread: 'three',
      selectionMode: 'manual',
      manualCardIds: ['ziwei', 'tianji', 'taiyang'],
    },
    question: '改历空缺日占卜',
  });
  assert.equal(reformGap.data.siHuaStem, '己');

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

  year1000Data.siHuaStem = '癸';
  await assert.rejects(() => reprompt({
    method: 'ziwei-cards', result: year1000, question: '核对占日干',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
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
      const { dateTime } = settings;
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
    const send = workerPost('huangji-jingshi');
    const input = { currentTime, question, huangji: { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2026-07-01T12:00:00', timeZoneId: 'America/New_York' } };
    const response = await send('/api/calculate', { method: 'huangji-jingshi', input });
    assert.equal(response.status, 200);
    const saved = await response.json();
    assert.equal((await send('/api/prompt', { method: 'huangji-jingshi', result: saved, question: '追问' })).status, 200);
    const called = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'huangji-jingshi', arguments: input } });
    assert.equal(called.status, 200);
    assert.deepEqual((await called.json()).result.structuredContent.data.chart, saved.data.chart);
  });

  test('表单在此刻与自选模式下均为六日逐爻生成带 +08:00 偏移的北京时间并成功起盘', async () => {
    assert.equal(
      toBeijingIsoFromDate(new Date('2025-12-31T18:15:42Z')),
      '2026-01-01T02:15:42+08:00',
    );

    const form = {
      method: 'huangji-jingshi', question, huangjiMode: 'six-day', huangjiYear: '2026',
      nowYear: 2026, timeMode: 'current', liveNowDate: new Date('2025-12-31T18:15:42Z'),
      customDate: '2026-08-24', customTime: '15:30',
      useTrueSolar: false, placeLatitude: 39.9, placeLongitude: 116.416,
    } satisfies ActiveDivinationState;
    const currentPayload = buildDivinationPayload(form) as {
      question: string; huangji: { mode: 'six-day'; dateTime: string; calendarModel: 'six-day-seven-part'; timezone: number };
    };
    assert.equal(currentPayload.huangji.dateTime, '2026-01-01T02:15:42+08:00');
    assert.equal(currentPayload.huangji.timezone, 8);

    const currentResult = await calculate('huangji-jingshi', { currentTime, ...currentPayload });
    const currentCycle = currentResult.data.chart.sixDayCycle!;
    assert.equal(currentCycle.civilTime.dateTime, '2026-01-01T02:15:42+08:00');
    assert.equal(currentCycle.civilTime.utcDateTime, '2025-12-31T18:15:42.000Z');
    assert.equal(currentCycle.civilTime.timezone, 8);
    assert.equal(currentCycle.civilTime.hour, 2);

    const customPayload = buildDivinationPayload({ ...form, timeMode: 'custom' }) as typeof currentPayload;
    assert.equal(customPayload.huangji.dateTime, '2026-08-24T15:30:00+08:00');
    assert.equal(customPayload.huangji.timezone, 8);

    const customResult = await calculate('huangji-jingshi', { currentTime, ...customPayload });
    const customCycle = customResult.data.chart.sixDayCycle!;
    assert.equal(customCycle.civilTime.dateTime, '2026-08-24T15:30:00+08:00');
    assert.equal(customCycle.civilTime.timezone, 8);
  });

  test('简称查卦拒绝空字符串而非静默回落首卦', () => {
    assert.throws(() => getHexagramByShortName(''), /缺少皇极经世卦象资料/);
  });
});
