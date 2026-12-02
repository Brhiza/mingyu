import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { calculateCycle } from '../src/systems/huangji/cycle';
import { calculateHuangjiDateTimeForecast } from '../src/systems/huangji/datetime';
import { calculateHuangjiSixDayCycleFromDate, parseHuangjiSixDayDateTime } from '../src/systems/huangji/six-day';
import { generateHuangjiRange } from '../src/systems/huangji-chart';
import { MUTAGEN_LABELS, STEM_MUTAGENS } from '../src/systems/ziwei/constants';

function buildLegacyDateTimeChart(dateIso: string) {
  const actual = new Date(dateIso);
  const dateTimeForecast = calculateHuangjiDateTimeForecast(actual, undefined, { legacyHistoricalTerms: true });
  const cycle = calculateCycle({ year: dateTimeForecast.calendar.forecastYear });
  return {
    ...cycle,
    input: { ...cycle.input, mode: '年月日时' as const },
    calculationChain: [...cycle.calculationChain, ...dateTimeForecast.calculationChain],
    limitations: [...cycle.limitations, ...dateTimeForecast.limitations],
    dateTimeForecast,
  };
}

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

test('R23-1a: 皇极经世 datetime 历史节气旧快照可通过复问并拒绝篡改', async () => {
  const input = {
    currentTime: '1579-01-01T09:00:00+08:00',
    huangji: { mode: 'datetime' as const, date: '1579-01-01T09:00:00+08:00' },
    question: '核查 1579 年历史节气盘面',
  };
  const modern = await calculate('huangji-jingshi', input);
  const modernChart = (modern.data as { chart: ReturnType<typeof buildLegacyDateTimeChart> }).chart;
  const legacyChart = buildLegacyDateTimeChart('1579-01-01T09:00:00+08:00');

  assert.notEqual(legacyChart.dateTimeForecast.calendar.dayOfYear, modernChart.dateTimeForecast.calendar.dayOfYear);

  const reprompted = await reprompt({
    method: 'huangji-jingshi',
    result: { ...modern, data: { input: input.huangji, chart: legacyChart } },
    question: '请依据旧版皇极日序继续分析',
  });
  assert.ok(reprompted.prompt.text.includes(`皇极年内第${legacyChart.dateTimeForecast.calendar.dayOfYear}日`));

  const tampered = structuredClone(legacyChart);
  tampered.dateTimeForecast.calendar.dayOfYear += 1;
  await assert.rejects(
    reprompt({ method: 'huangji-jingshi', result: { ...modern, data: { input: input.huangji, chart: tampered } }, question: '篡改' }),
    /不一致/,
  );
});

test('R23-1b: 皇极经世 six-day（含 1579 与 1582-10-15 及显式历元）旧快照可通过复问并拒绝篡改', async () => {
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

test('R23-1c: 皇极经世 range 历史节气旧快照可通过复问并拒绝篡改', async () => {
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

test('R23-2: 紫微牌按外推格里历北京日期取日干四化、保持子时换日并兼容旧儒略历日干快照', async () => {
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
  const legacySnapshot = structuredClone(year1000Data);
  const guiStars: readonly string[] = STEM_MUTAGENS['癸'];
  legacySnapshot.siHuaStem = '癸';
  legacySnapshot.drawn = legacySnapshot.drawn.map((entry: any) => {
    const idx = guiStars.indexOf(entry.card.nameZh);
    return { ...entry, siHua: idx >= 0 ? `化${MUTAGEN_LABELS[idx]}` : null };
  });

  const reprompted = await reprompt({
    method: 'ziwei-cards',
    result: { ...year1000, data: legacySnapshot },
    question: '复问旧版1000年紫微牌',
  });
  assert.ok(reprompted.prompt.text.includes('癸（北京时间占日干）'));

  const tampered = structuredClone(legacySnapshot);
  tampered.siHuaStem = '甲';
  await assert.rejects(
    reprompt({ method: 'ziwei-cards', result: { ...year1000, data: tampered }, question: '篡改四化干' }),
    /防篡改校验失败/,
  );
});
