import type { z } from 'zod';
import type { meihuaInput } from '../schemas/index';
import { formatPromptQuestion } from '../prompt/prompt-question';
import type { RuntimeContext } from '../core/runtime-context';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import { getProlepticGregorianSolarDay, getSolarTermBoundaries, getSolarTermName } from './calendar';
import { getCivilDateTimeAtFixedOffset } from './shared/civil-time';
import { lunarDateDiscrepancy } from './birth-time';
import { assertRangePillars, buildDivinationRangeBackground, dedupeDivinationRangeBranches, formatOffsetRangeTimestamp, matchesDivinationRangeSnapshot, parseDivinationRange, partitionDivinationRange, withoutCachedEvidence } from './divination-range';
import { projectTrueSolarClock } from './shared/divination-clock';
import { analyzeMeihuaEvidence, buildMeihuaPrompt, generateMeihuaChart, reconstructMeihua, type MeihuaData } from './meihua';

type Input = z.infer<typeof meihuaInput>;
type Settings = NonNullable<Input['meihua']>;
type Range = NonNullable<Input['range']>;

const background = buildDivinationRangeBackground;

async function generate(
  range: Range,
  settings: Settings,
  randomPick?: { upperTrigramIndex: number; lowerTrigramIndex: number; movingYaoIndex: number },
) {
  const bounds = parseDivinationRange(range, '梅花');
  const timeOptions = settings.timeStandard === 'true-solar' && typeof settings.longitude === 'number'
    ? { timeStandard: 'true-solar' as const, longitude: settings.longitude }
    : undefined;
  const civil = { timeStandard: 'civil' as const, timezone: 8 };
  const nextTerm = getSolarTermBoundaries(bounds.start).next;
  const basePick = settings.method === 'random'
    ? (randomPick ?? (() => {
        const sample = generateMeihuaChart(new Date(bounds.start), settings);
        return {
          upperTrigramIndex: sample.calculation.upperTrigramIndex!,
          lowerTrigramIndex: sample.calculation.lowerTrigramIndex!,
          movingYaoIndex: sample.movingYao.position,
        };
      })())
    : undefined;

  const segments = await partitionDivinationRange(bounds, timeOptions ?? civil, {
    termTimestampBasis: 'utc',
    trueSolarClockBasis: 'local-apparent',
    extraCuts: nextTerm ? [nextTerm.utcTimestamp] : [],
    label: '梅花',
    calculate: (timestamp) => {
      const chart = generateMeihuaChart(new Date(timestamp), settings, basePick);
      const wall = chart.timeContext
        ? projectTrueSolarClock(chart.timestamp, chart.timeContext.longitude, chart.timeContext.equationOfTimeMinutes)
        : getCivilDateTimeAtFixedOffset(new Date(timestamp), 8);
      return { chart, background: background(timestamp, wall) };
    },
    fingerprint: ({ chart, background: facts }) => {
      const { timestamp: _timestamp, timeContext: _context, ...rest } = chart;
      return JSON.stringify({ chart: rest, background: facts });
    },
    check: ({ chart }) => assertRangePillars(range.pillars, chart.ganzhi, '梅花'),
  });

  const branches = segments.map(({ startTimestamp, endTimestamp, first: { background: bg, chart } }) => ({
    startTimestamp, endTimestamp, endExclusive: true as const, background: bg,
    data: { ...chart, evidenceAnalysis: analyzeMeihuaEvidence(chart) },
  }));

  return {
    kind: 'range' as const,
    input: { range, meihua: settings },
    source: { startTimestamp: bounds.start, endTimestamp: bounds.end, endExclusive: true as const, timezoneOffsetMinutes: 480 },
    status: branches.length === 1 ? 'stable' as const : 'conditional' as const,
    branches,
  };
}

type Result = Awaited<ReturnType<typeof generate>>;

async function render(result: Result, question: string, options: Input['prompt'], now: string, context?: RuntimeContext) {
  const format = (time: number) => formatOffsetRangeTimestamp(time, result.source.timezoneOffsetMinutes);
  const rawPrompts = await Promise.all(result.branches.map(async (branch) => {
    const evidence = branch.data.evidenceAnalysis;
    return (await buildMeihuaPrompt(branch.data, evidence, question, options, now, context, false)).text;
  }));
  const dedupedPrompts = dedupeDivinationRangeBranches(rawPrompts);
  const sections = result.branches.map((branch, index) => {
    const { solar, lunar, solarTerm } = branch.background;
    const { body, omittedCount } = dedupedPrompts[index]!;
    const omitNote = omittedCount ? `（与分支 1 相同 ${omittedCount} 项已省，仅列差异）` : '';
    return `【分支 ${index + 1}】\n${format(branch.startTimestamp)} 至 ${format(branch.endTimestamp)}（起点含、终点不含）；盘面时间为该分支的代表时刻。${omitNote}\n历法背景：公历 ${solar.year}-${solar.month}-${solar.day}；农历 ${lunar.year} 年${lunar.monthName}${lunar.dayName}；节气 ${solarTerm}。${branch.background.lunarDateWarning ? `\n${branch.background.lunarDateWarning}` : ''}${body ? `\n${body}` : ''}`;
  });
  const text = [
    `【起卦时间范围】\n${format(result.source.startTimestamp)} 至 ${format(result.source.endTimestamp)}（起点含、终点不含）；时区偏移 ${result.source.timezoneOffsetMinutes} 分钟。`,
    ...sections,
    '【范围解读要求】\n分别说明各分支的共同点与差异，不能假定具体时刻或给候选分支赋予概率。',
    formatPromptQuestion(question),
  ].join('\n\n');
  return { text };
}

export async function calculateMeihuaRange(input: Input, now: string, context?: RuntimeContext) {
  const settings = input.meihua ?? {};
  const result = await generate(input.range!, settings);
  const first = result.branches[0].data;
  return {
    data: result,
    summary: {
      title: '梅花易数范围起卦',
      tags: [`状态：${result.status === 'stable' ? '稳定' : '有条件'}`, `分支：${result.branches.length}`],
      lines: [
        `首分支主卦：${first.originalName}，变卦：${first.changedName}`,
        `${result.branches.length} 个候选时段（起点含、终点不含）`,
      ],
    },
    prompt: await render(result, input.question, input.prompt, now, context),
  };
}

export async function promptForMeihuaRange(value: unknown, input: Input, now: string, context?: RuntimeContext) {
  const saved = value as Partial<Result> | undefined;
  const settings = input.meihua ?? {};
  const firstChart = saved?.branches?.[0]?.data as MeihuaData | undefined;
  const randomPick = settings.method === 'random' && firstChart?.calculation
    ? {
        upperTrigramIndex: firstChart.calculation.upperTrigramIndex!,
        lowerTrigramIndex: firstChart.calculation.lowerTrigramIndex!,
        movingYaoIndex: firstChart.movingYao.position,
      }
    : undefined;
  const expected = await generate(input.range!, settings, randomPick);
  if (!saved || saved.kind !== 'range' || !Array.isArray(saved.branches) || saved.branches.length !== expected.branches.length) {
    throw snapshotTampered('梅花范围盘面与起卦范围不一致。');
  }
  const matches = matchesDivinationRangeSnapshot(
    saved as Result,
    expected,
    (actualBranch, expBranch) => {
      reconstructMeihua(actualBranch.data as Parameters<typeof reconstructMeihua>[0]);
      const { data: actualData, ...actualMeta } = actualBranch;
      const { data: expData, ...expMeta } = expBranch;
      assertSavedSnapshotMatch(actualMeta, expMeta, '梅花范围分支时间或背景资料与起卦范围不一致。');
      assertSavedSnapshotMatch(withoutCachedEvidence(actualData as unknown as Record<string, unknown>), withoutCachedEvidence(expData as unknown as Record<string, unknown>), '梅花范围分支盘面与原起卦不一致。');
      return true;
    },
  );
  if (!matches) throw snapshotTampered('梅花范围盘面元数据与起卦范围不一致。');
  return render(expected, input.question, input.prompt, now, context);
}
