import type { z } from 'zod';
import type { xiaoliurenInput } from '../schemas/index';
import { formatPromptQuestion } from '../prompt/prompt-question';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import { getProlepticGregorianSolarDay, getSolarTermBoundaries, getSolarTermName } from './calendar';
import { getCivilDateTimeAtFixedOffset } from './shared/civil-time';
import { lunarDateDiscrepancy } from './birth-time';
import { assertRangePillars, buildDivinationRangeBackground, dedupeDivinationRangeBranches, formatOffsetRangeTimestamp, parseDivinationRange, partitionDivinationRange } from './divination-range';
import { projectTrueSolarClock } from './shared/divination-clock';
import { buildXiaoliurenPrompt, createXiaoliurenData, type XiaoliurenData } from './xiaoliuren';

type Input = z.infer<typeof xiaoliurenInput>;
type Settings = NonNullable<Input['xiaoliuren']>;
type Range = NonNullable<Input['range']>;

const background = buildDivinationRangeBackground;

async function generate(range: Range, settings: Settings, question: string) {
  const bounds = parseDivinationRange(range, '小六壬');
  const rule = settings.rule ?? 'common';
  const timeOptions = settings.timeStandard === 'true-solar' && typeof settings.longitude === 'number'
    ? { timeStandard: 'true-solar' as const, longitude: settings.longitude }
    : undefined;
  const civil = { timeStandard: 'civil' as const, timezone: 8 };
  const nextTerm = getSolarTermBoundaries(bounds.start).next;
  const segments = await partitionDivinationRange(bounds, timeOptions ?? civil, {
    termTimestampBasis: 'utc',
    trueSolarClockBasis: 'local-apparent',
    extraCuts: nextTerm ? [nextTerm.utcTimestamp] : [],
    label: '小六壬',
    calculate: (timestamp) => {
      const chart = createXiaoliurenData(new Date(timestamp), rule, settings);
      const wall = chart.timeContext
        ? projectTrueSolarClock(chart.timestamp, chart.timeContext.longitude, chart.timeContext.equationOfTimeMinutes)
        : getCivilDateTimeAtFixedOffset(new Date(timestamp), 8);
      return { chart, background: background(timestamp, wall) };
    },
    fingerprint: ({ chart, background: facts }) => {
      const { timestamp: _timestamp, timeContext: _context, ...rest } = chart;
      return JSON.stringify({ chart: rest, background: facts });
    },
    check: ({ chart }) => assertRangePillars(range.pillars, chart.ganzhi, '小六壬'),
  });

  const branches = segments.map(({ startTimestamp, endTimestamp, first: { background: bg, chart } }) => ({
    startTimestamp, endTimestamp, endExclusive: true as const, background: bg,
    data: chart,
  }));

  return {
    kind: 'range' as const,
    input: { range, xiaoliuren: settings },
    source: { startTimestamp: bounds.start, endTimestamp: bounds.end, endExclusive: true as const, timezoneOffsetMinutes: 480 },
    status: branches.length === 1 ? 'stable' as const : 'conditional' as const,
    branches,
    question,
  };
}

type Result = Awaited<ReturnType<typeof generate>>;

function render(result: Result, question: string, options: Input['prompt'], now: string) {
  const format = (time: number) => formatOffsetRangeTimestamp(time, result.source.timezoneOffsetMinutes);
  const dedupedPrompts = dedupeDivinationRangeBranches(
    result.branches.map((branch) => buildXiaoliurenPrompt(branch.data, question, options, now, false).text),
  );
  const sections = result.branches.map((branch, index) => {
    const { solar, lunar, solarTerm } = branch.background;
    const { body, omittedCount } = dedupedPrompts[index]!;
    const omitNote = omittedCount ? `（与分支 1 相同 ${omittedCount} 项已省，仅列差异）` : '';
    return `【分支 ${index + 1}】\n${format(branch.startTimestamp)} 至 ${format(branch.endTimestamp)}（起点含、终点不含）；盘面时间为该分支的代表时刻。${omitNote}\n历法背景：公历 ${solar.year}-${solar.month}-${solar.day}；农历 ${lunar.year} 年${lunar.monthName}${lunar.dayName}；节气 ${solarTerm}。${branch.background.lunarDateWarning ? `\n${branch.background.lunarDateWarning}` : ''}${body ? `\n${body}` : ''}`;
  });
  const text = [
    `【起课时间范围】\n${format(result.source.startTimestamp)} 至 ${format(result.source.endTimestamp)}（起点含、终点不含）；时区偏移 ${result.source.timezoneOffsetMinutes} 分钟。`,
    ...sections,
    '【范围解读要求】\n分别说明各分支的共同点与差异，不能假定具体时刻或给候选分支赋予概率。',
    formatPromptQuestion(question),
  ].join('\n\n');
  return { text };
}

export async function calculateXiaoliurenRange(input: Input, now: string) {
  const settings = input.xiaoliuren ?? {};
  const { question: _q, ...result } = await generate(input.range!, settings, input.question);
  const first = result.branches[0].data;
  return {
    data: result,
    summary: {
      title: '小六壬范围起课',
      tags: [`状态：${result.status === 'stable' ? '稳定' : '有条件'}`, `分支：${result.branches.length}`],
      lines: [
        `首分支占得：${first.primary.name}（${first.sequence.month.name}→${first.sequence.day.name}→${first.primary.name}）`,
        `${result.branches.length} 个候选时段（起点含、终点不含）`,
      ],
    },
    prompt: render({ ...result, question: input.question }, input.question, input.prompt, now),
  };
}

export async function promptForXiaoliurenRange(value: unknown, input: Input, now: string) {
  const saved = value as Partial<Omit<Result, 'question'>> | undefined;
  const settings = input.xiaoliuren ?? {};
  const expected = await generate(input.range!, settings, input.question);
  if (!saved || saved.kind !== 'range' || !Array.isArray(saved.branches) || saved.branches.length !== expected.branches.length) {
    throw snapshotTampered('小六壬范围盘面与起课范围不一致。');
  }
  const { question: _q, ...expectedSnapshot } = expected;
  assertSavedSnapshotMatch(saved, expectedSnapshot, '小六壬范围盘面或分支信息与原起课不一致。');
  return render(expected, input.question, input.prompt, now);
}
