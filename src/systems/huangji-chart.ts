import { readingEvidence } from './school-algorithms/format';
import { formatPromptQuestion } from '../prompt/prompt-question';
import type { z } from 'zod';
import type { huangjiInput } from '../schemas/index';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import { selectHuangjiClassics } from './classics/huangji';
import {
  formatClassicExcerpts,
  formatReferenceClassics,
  type ReferenceClassicEntry,
} from './classics/types';
import { calculateCycle } from './huangji/cycle';
import { calculateHuangjiDateTimeForecast } from './huangji/datetime';
import { calculateHuangjiSixDayCycleFromDate, parseHuangjiSixDayDateTime } from './huangji/six-day';
import { formatHuangjiCivilYear } from './huangji/standard';
import reference from './huangji-reference.json';
import { assertRangePillars, describeRangeTimeStandard, parseDivinationRange, partitionDivinationRange, renderDivinationRangePrompt } from './divination-range';
import { digestHuangjiJingshiChart } from './situation-digest/huangji';
import type { DigestRecord } from './situation-digest/types';
import { getDivinationTime } from './calendar';
import { resolveTrueSolarDivinationClock } from './shared/divination-clock';
import { buildHuangjiTopicFocus } from './huangji/topic-focus';

import { isKe, isSheng } from './ganzhi-foundation';
import { TRIGRAM_ELEMENTS } from './trigrams';

function describeTrigramRelation(upper?: string, lower?: string, prefix = ''): string {
  const u = upper ? TRIGRAM_ELEMENTS[upper] : '';
  const l = lower ? TRIGRAM_ELEMENTS[lower] : '';
  if (!u || !l) return '';
  const rel = u === l ? '比和' : isSheng(u, l) ? '上生下顺承' : isSheng(l, u) ? '下生上承助' : isKe(u, l) ? '上克下' : '下克上';
  return `${prefix}上${u}下${l}${rel}`;
}

type Input = z.infer<typeof huangjiInput>;
type Settings = Exclude<Input['huangji'], { mode: 'reference' }>;
type ChartInput = Input & { huangji: Settings };
const schools = {
  yuanhui: { label: '元会运世法', task: '以元、会、运、世的时间层级定位当前阶段，再结合已提供的值年卦观察长期与年度主题。', basis: '《皇极经世》的元会运世时间体系资料。' },
  guaqi: { label: '值年卦气法', task: '以实际提供的值年卦、互卦、错卦、综卦及所列变爻为主线，结合卦气与时间位置分析。', basis: '《皇极经世》值年卦与传统卦气资料。' },
};

async function calculate(settings: Settings) {
  if (settings.mode === 'year') return calculateCycle({ year: settings.year });
  if (settings.mode === 'coordinate') return calculateCycle({ epochYear: settings.epochYear, year: settings.year, elapsedYears: settings.elapsedYears });
  if (settings.mode === 'six-day') {
    const sixDayDate = parseHuangjiSixDayDateTime(settings.dateTime, settings.timezone, settings.timeZoneId, settings.calendarModel, settings.epochDateTime);
    const sixDayCycle = calculateHuangjiSixDayCycleFromDate(sixDayDate);
    const cycle = calculateCycle({ year: sixDayCycle.calendar.targetYear });
    return {
      ...cycle,
      input: { ...cycle.input, mode: '六日逐爻公历' as const },
      calculationChain: [...cycle.calculationChain, ...sixDayCycle.calculationChain],
      limitations: [...cycle.limitations, ...sixDayCycle.limitations],
      sixDayCycle,
    };
  }
  if (!settings.date) throw inputError('皇极经世年月日时模式缺少起盘时刻。', 'huangji.date');
  const actual = new Date(settings.date);
  const solar = await resolveTrueSolarDivinationClock(actual, settings);
  const dateTimeForecast = calculateHuangjiDateTimeForecast(solar ? solar.effectiveDate : actual, solar ? actual : undefined);
  const cycle = calculateCycle({ year: dateTimeForecast.calendar.forecastYear });
  return {
    ...cycle,
    input: { ...cycle.input, mode: '年月日时' as const },
    calculationChain: [...cycle.calculationChain, ...dateTimeForecast.calculationChain],
    limitations: [...cycle.limitations, ...dateTimeForecast.limitations],
    dateTimeForecast,
    ...(solar ? { timeContext: solar.timeContext } : {}),
  };
}
type Chart = Awaited<ReturnType<typeof calculate>>;

const relatedHexagramLabels = [['mutual', '互卦'], ['opposite', '错卦'], ['reversed', '综卦']] as const;

function buildPrompt(chart: Chart, question: string, options: Input['prompt'], includeQuestion = true) {
  const { input, position, forecast } = chart;
  const dateTime = 'dateTimeForecast' in chart ? chart.dateTimeForecast : undefined;
  const sixDay = 'sixDayCycle' in chart ? chart.sixDayCycle : undefined;
  const year = (value: number) => input.calendar === '公元纪年（无公元0年）' ? formatHuangjiCivilYear(value) : String(value);
  const selection = resolvePromptSelection('huangji-jingshi', options);
  const selectedSchools = forecast
    ? formatSchoolGuidance(options?.schools, schools)
    : options?.schools?.length
      ? `【解读口径】\n${options.schools.map(id => id === 'yuanhui' ? '元会运世法：只按自定义纪元定位层级与进度。' : '值年卦气法在本模式无对应盘面，不推值年卦、互错综或变爻。').join('\n')}`
      : '';
  const cycle = [
    `口径：${input.mode}·${input.calendar}；纪元：${year(input.epochYear)}；目标年：${year(input.year)}。`,
    `元：第${position.yuan.indexFromEpoch}元（${year(position.yuan.startYear)}至${year(position.yuan.endYear)}）；会：第${position.hui.indexInYuan}会${forecast ? `（${forecast.hui.branch}会·` : '（'}${year(position.hui.startYear)}至${year(position.hui.endYear)}）。`,
    `运：本元第${position.yun.indexInYuan}运、本会第${position.yun.indexInHui}运（${year(position.yun.startYear)}至${year(position.yun.endYear)}）。`,
    `世：本元第${position.shi.indexInYuan}世、本运第${position.shi.indexInYun}世（${year(position.shi.startYear)}至${year(position.shi.endYear)}）。`,
    `年：本世第${position.year.indexInShi}年、本元第${position.year.indexInYuan}年。`,
  ].join('\n');
  const annual = forecast && (() => {
    const h = forecast.hexagrams;
    const periods = [['会内统卦', h.governing], ['运卦', h.yun], ['六十年统卦', h.sixtyYear], ['十年卦', h.decade]] as const;
    return [
      ...periods.map(([label, period]) => {
        const lineNote = period.changedLineText
          ? (period.derivedFrom && period.changedLine
            ? `；由${period.derivedFrom}第${period.changedLine}爻「${period.changedLineText}」变入`
            : `；变爻：${period.changedLineText}`)
          : '';
        const cardinalNote = 'normalizedFrom' in period && period.normalizedFrom
          ? `（先变${period.normalizedFrom}，依四正卦例顺取）`
          : '';
        return `${label}：${period.hexagram.name}（${year(period.startYear)}至${year(period.endYear)}）${cardinalNote}；卦辞：${period.hexagram.judgment}${lineNote}。`;
      }),
      `值年卦：${h.annual.name}（${h.annual.ganzhi}，${h.annual.symbol}，${h.annual.upper}上${h.annual.lower}下${describeTrigramRelation(h.annual.upper, h.annual.lower, '·')}）；卦辞：${h.annual.judgment}。`,
      relatedHexagramLabels.map(([key, label]) => {
        const hexagram = forecast.relatedHexagrams[key];
        return `${label}：${hexagram.name}（卦辞：${hexagram.judgment}）`;
      }).join('；') + '。',
      chart.eraTrend?.summary ?? '',
    ].filter(Boolean).join('\n');
  })();
  const timeDetails = dateTime && (() => {
    const { civilTime: time, calendar, hexagrams: h } = dateTime;
    const derived = [['月经卦', h.monthJing], ['旬纬卦', h.xunWei], ['日卦', h.daily], ['时经卦', h.hourJing]] as const;
    const sw = calendar.nextSwitches;
    const switchParts = sw ? [
      `时经卦下次换卦 ${sw.nextHourJingAt}`,
      sw.nextDailyAt ? `日卦下次换卦 ${sw.nextDailyAt}` : '',
      sw.nextXunWeiAt ? `旬纬卦下次换卦 ${sw.nextXunWeiAt}` : '',
      sw.nextMonthJingAt ? `月经卦下次换卦 ${sw.nextMonthJingAt}` : '',
      sw.nextSolarTermName && sw.nextSolarTermAt ? `下节气${sw.nextSolarTermName} ${sw.nextSolarTermAt}` : '',
    ].filter(Boolean) : [];
    const switchClockLabel = 'timeContext' in chart && chart.timeContext
      ? '（时经卦按真太阳时钟表，其余按北京时间）'
      : '（北京时间）';
    return [
      'timeContext' in chart && chart.timeContext
        ? `真太阳时钟表：${time.dateTime}（按北京时间钟表口径）；实际占时：${time.termReferenceDateTime}（${time.timezone}）；经度${chart.timeContext.longitude}°，经度修正${chart.timeContext.longitudeCorrectionMinutes.toFixed(3)}分钟，均时差${chart.timeContext.equationOfTimeMinutes.toFixed(3)}分钟。节气、皇极年及日序依据实际占时，时段依据真太阳时钟表。`
        : `起盘时间：${time.dateTime}（${time.timezone}）。`,
      `皇极历位：${year(calendar.forecastYear)}，${calendar.monthBranch}月第${calendar.dayOfMonth}日，${calendar.activeSolarTerm}后实际第${calendar.actualDayInSolarTerm}日（映射第${calendar.mappedDayInSolarTerm}日、年内第${calendar.dayOfYear}日）。`,
      ...(switchParts.length ? [`下次切换${switchClockLabel}：${switchParts.join('；')}。`] : []),
      ...derived.map(([label, hexagram]) => {
        const rel = describeTrigramRelation(hexagram.upper, hexagram.lower);
        const yaoNote = hexagram.changedLineText ? `｜第${hexagram.changedLine}动爻：${hexagram.changedLineText}` : '';
        return `${label}${label === '时经卦' ? `（${calendar.hourRange}）` : ''}：${hexagram.name}${rel ? `（${rel}）` : ''}；卦辞：${hexagram.judgment}。${yaoNote}`;
      }),
    ].join('\n');
  })();
  const sixDayDetails = sixDay && (() => {
    const { civilTime: time, calendar, hexagrams: h } = sixDay;
    const mapping = sixDay.model === '书绪言六日逐爻·显式历元'
      ? [
          `显式历元：${sixDay.anchor.dateTime}；经${sixDay.calendar.actualElapsedDays}个公历日，定位三百六十日第${sixDay.dayOfCycle}日。`,
        ]
      : [
          `冬至岁周锚点：${sixDay.anchor.dateTime}（目标地${sixDay.anchor.localDateTime}，冬至日干支${sixDay.anchor.dayGanZhi}）。`,
          ...(sixDay.calendar.endpointClamped ? ['下一冬至当地日首点已到但真实瞬时未到，逻辑位置仍属上一岁周末端。'] : []),
        ];
    return [
      `六日逐爻公历时间：${time.dateTime.replace('T', ' ')}${time.timeZoneId ? `（${time.timeZoneId}）` : ''}。`,
      ...mapping,
      `值年取${year(calendar.targetYear)}；周期第${sixDay.dayOfCycle}日，经卦第${sixDay.dayLine}爻当日，${sixDay.hourRange}对应第${sixDay.hourLine}爻。`,
      ...(calendar.nextSwitches ? [`下次切换：时变爻 ${calendar.nextSwitches.nextHourLineAt}；${calendar.nextSwitches.nextDayLineKind === 'proportional' ? '下一逻辑日' : '下一公历日'} ${calendar.nextSwitches.nextDayLineAt}。`] : []),
      ...([['经卦', h.jing], ['当日变卦', h.daily], ['时变卦', h.hourly]] as const).map(([label, hexagram]) => {
        const hx = hexagram as { name: string; judgment: string; upper?: string; lower?: string; changedLine?: number; changedLineText?: string };
        const rel = describeTrigramRelation(hx.upper, hx.lower);
        const yaoNote = hx.changedLineText ? `｜第${hx.changedLine}动爻：${hx.changedLineText}` : '';
        return `${label}：${hx.name}${rel ? `（${rel}）` : ''}；卦辞：${hx.judgment}。${yaoNote}`;
      }),
      ...(options?.includeClassics ? [`资料来源：${sixDay.sources.map((item) => `${item.title}：${item.scope}`).join('；')}`] : []),
    ].join('\n');
  })();
  function readingCycle() {
    if (dateTime) {
      const { monthJing, xunWei, daily, hourJing } = dateTime.hexagrams;
      return `月经卦${monthJing.name}第${xunWei.changedLine}爻变为旬纬卦${xunWei.name}。日卦另从月经卦排六十卦序，自${daily.sequenceStart}顺推${daily.sequenceOffset}位得${daily.name}，第${hourJing.changedLine}爻变为时经卦${hourJing.name}。`;
    }
    if (sixDay) {
      const { jing, daily, hourly } = sixDay.hexagrams;
      return `六日逐爻另据${sixDay.model}，经卦${jing.name}第${sixDay.dayLine}爻变为${daily.name}，再变第${sixDay.hourLine}爻得${hourly.name}。`;
    }
    return '';
  }
  const digestLines = digestHuangjiJingshiChart(chart as unknown as DigestRecord);
  // 范围只在末尾汇总一次问题，各段仍按本段盘面生成占事专轴。
  const topicFocus = buildHuangjiTopicFocus(chart, question, options);
  const guayiRaw = chart.limitations.find((item) => item.startsWith('挂一图'));
  const guayiLine = guayiRaw ? (options?.includeClassics ? guayiRaw : guayiRaw.replace(/依据《.*$/u, '').trim()) : '';
  const user = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【周期资料】\n${[cycle, guayiLine, annual ? '' : '自定义纪元仅计算周期坐标，没有通行值年卦。'].filter(Boolean).join('\n')}`,
    !annual ? topicFocus : '',
    annual ? `【值年卦及层级】\n${annual}` : '',
    annual ? topicFocus : '',
    timeDetails ? `【年月日时卦】\n${timeDetails}` : '',
    sixDayDetails ? `【六日逐爻】\n${sixDayDetails}` : '',
    selection ? `【解读选择】\n${selection.section}` : '',
    readingEvidence('huangji-jingshi', options, {
      yuanhui: () => `本元第${position.hui.indexInYuan}会、本会第${position.yun.indexInHui}运、本运第${position.shi.indexInYun}世、本世第${position.year.indexInShi}年。本世余${chart.progress.shi.remainingYearsAfterCurrent}年（不计本年）。`,
      guaqi: () => forecast
        ? [forecast.hexagrams.governing.hexagram.name, forecast.hexagrams.yun.hexagram.name, forecast.hexagrams.sixtyYear.hexagram.name, forecast.hexagrams.decade.hexagram.name, forecast.hexagrams.annual.name].join(' → ') + '（会内统卦至值年卦，逐层核父卦及变爻）。' + readingCycle()
        : '本模式未排卦气，不以周期坐标替代值年卦。',
    }),
    selectedSchools,
    options?.includeClassics
      ? formatReferenceClassics(
          reference.classics as readonly ReferenceClassicEntry[],
          (entry) => {
            if (entry.id === 'huangji-yuanhui-coordinate') {
              const matched = Boolean(
                chart.position?.yuan
                  && chart.position?.hui
                  && chart.position?.yun
                  && chart.position?.shi,
              );
              const boundaryNote = sixDay
                ? '当前含六日逐爻现代换算模型，元会运世坐标仅对应值年背景层级'
                : !annual
                  ? '当前为自定义纪元坐标模式，仅适用元会运世层级，不含通行值年卦'
                  : '当前为通行公元纪年与元会运世层级模式';
              return {
                matched,
                matchedCondition: `第 ${chart.position.yuan.indexFromEpoch} 元·第 ${chart.position.hui.indexInYuan} 会·第 ${chart.position.yun.indexInHui} 运·第 ${chart.position.shi.indexInYun} 世（${boundaryNote}）`,
              };
            }
            return false;
          },
          '经典依据',
        )
      : '',
    options?.includeClassics
      ? formatClassicExcerpts(
          selectHuangjiClassics([
            '元',
            '会',
            '运',
            '世',
            ...(annual ? ['年'] : []),
            ...(dateTime ? ['观物外篇'] : []),
          ]),
          '典籍片段',
          { showEmptyNote: true },
        )
      : '',
    includeQuestion ? formatPromptQuestion(question) : '',
  ].filter(Boolean).join('\n\n');
  return { text: user };
}

type Range = NonNullable<Input['range']>;
type DateTimeSettings = Extract<Settings, { mode: 'datetime' }>;
type HuangjiRange = { kind: 'range'; input: { range: Range; huangji: DateTimeSettings }; source: { startTimestamp: number; endTimestamp: number; endExclusive: true; timezone: 'UTC+08:00' }; status: 'stable' | 'conditional'; branches: Array<{ startTimestamp: number; endTimestamp: number; endExclusive: true; chart: Chart }> };

function chartFacts(chart: Chart) {
  if (!('dateTimeForecast' in chart) || !chart.dateTimeForecast) throw new Error('皇极范围缺少年月日时盘面。');
  const { calculationChain: _chain, dateTimeForecast, timeContext: _context, ...facts } = chart;
  const { civilTime: _clock, calculationChain: _timeChain, ...forecast } = dateTimeForecast;
  return JSON.stringify({ ...facts, dateTimeForecast: forecast });
}

export async function generateHuangjiRange(
  range: Range,
  settings: DateTimeSettings,
): Promise<HuangjiRange> {
  const { start, end } = parseDivinationRange(range, '皇极经世');
  if (settings.date) throw inputError('皇极经世范围起盘不能同时提供单一时刻。', 'huangji.date');
  const make = async (timestamp: number) => {
    const actual = new Date(timestamp), chart = await calculate({ ...settings, date: actual.toISOString() });
    if (range.pillars) {
      const corrected = 'timeContext' in chart && chart.timeContext ? (await import('./astronomy/true-solar')).trueSolarTime(actual, chart.timeContext.longitude).effectiveTimestamp : timestamp;
      const clock = getDivinationTime(new Date(corrected)).ganzhi, term = getDivinationTime(actual).ganzhi;
      assertRangePillars(range.pillars, { ...clock, year: term.year, month: term.month }, '皇极经世');
    }
    return chart;
  };
  const segments = await partitionDivinationRange({ start, end }, settings, {
    label: '皇极经世',
    calculate: make,
    fingerprint: chartFacts,
    termOffsetsDays: Array.from({ length: 17 }, (_, index) => index),
    clockHours: [0, 1, 3, 4, 5, 7, 8, 9, 11, 12, 13, 15, 16, 17, 19, 20, 21, 23],
    termTimestampBasis: 'utc',
  });
  const branches = segments.map(({ startTimestamp, endTimestamp, endExclusive, first }) => ({ startTimestamp, endTimestamp, endExclusive, chart: first }));
  return { kind: 'range', input: { range, huangji: settings }, source: { startTimestamp: start, endTimestamp: end, endExclusive: true, timezone: 'UTC+08:00' }, status: branches.length === 1 ? 'stable' : 'conditional', branches };
}

function rangePrompt(range: HuangjiRange, question: string, options: Input['prompt'], _now: string) {
  return renderDivinationRangePrompt({
    startTimestamp: range.source.startTimestamp,
    endTimestamp: range.source.endTimestamp,
    headerNote: `按${describeRangeTimeStandard(range.input.huangji)}确定时段，节气和皇极日序依据实际起盘时刻。`,
    branches: range.branches,
    renderBranch: (branch, _index, format) => `${format(branch.startTimestamp)} 至 ${format(branch.endTimestamp)}（起点含、终点不含）；以下盘面时间为该分支起点的代表时刻。\n${buildPrompt(branch.chart, question, options, false).text}`,
    taskLine: '分别比较各分支的共同点和差异，结论须标明适用时间段；不能把某一分支起点当作确定起盘时刻。',
    question,
  });
}

export async function promptForHuangjiRange(data: unknown, input: ChartInput, now: string) {
  if (!data || typeof data !== 'object' || !input.range || input.huangji.mode !== 'datetime') throw snapshotTampered('皇极经世范围结果缺少有效区间。');
  const saved = data as HuangjiRange;
  if (saved.kind !== 'range' || !saved.input || !Array.isArray(saved.branches)) throw snapshotTampered('皇极经世范围结果缺少原始输入或分支。');
  const expected = await generateHuangjiRange(input.range, input.huangji);
  assertSavedSnapshotMatch(saved, expected, '皇极经世范围结果与原始输入不一致。');
  return rangePrompt(expected, input.question, input.prompt, now);
}

export function buildHuangjiPromptMeta(isRange: boolean): PromptMeta {
  return {
    uncertainTime: isRange,
    hasTiming: true,
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}

export async function huangjiChart(input: ChartInput, now: string) {
  if (input.range) {
    if (input.huangji.mode !== 'datetime') throw inputError('皇极范围仅支持年月日时模式。', 'huangji.mode');
    const data = await generateHuangjiRange(input.range, input.huangji);
    return { data, summary: { title: '皇极经世范围起盘', tags: [data.status === 'stable' ? '盘面稳定' : '条件分支', `${data.branches.length} 段`],
      lines: data.branches.map((branch, index) => `分支 ${index + 1}：${new Date(branch.startTimestamp).toISOString()} 至 ${new Date(branch.endTimestamp).toISOString()}（终点不含）`) },
      prompt: rangePrompt(data, input.question, input.prompt, now), promptMeta: buildHuangjiPromptMeta(true) };
  }
  const chart = await calculate(input.huangji);
  return {
    data: { input: input.huangji, chart },
    summary: {
      title: '皇极经世',
      tags: [`模式：${chart.input.mode}`, `目标年：${chart.input.calendar === '公元纪年（无公元0年）' ? formatHuangjiCivilYear(chart.input.year) : chart.input.year}`, ...(chart.forecast ? [`值年卦：${chart.forecast.hexagrams.annual.name}`] : [])],
      lines: [`元：${chart.position.yuan.indexFromEpoch}；会：${chart.position.hui.indexInYuan}；运：${chart.position.yun.indexInHui}；世：${chart.position.shi.indexInYun}`],
    },
    prompt: buildPrompt(chart, input.question, input.prompt),
    promptMeta: buildHuangjiPromptMeta(false),
  };
}

export async function promptForHuangjiChart(data: Record<string, unknown>, input: ChartInput, _now: string) {
  const chart = await calculate(input.huangji);
  assertSavedSnapshotMatch(data, { input: input.huangji, chart }, '皇极经世盘面与起盘资料不一致。');
  return buildPrompt(chart, input.question, input.prompt);
}
