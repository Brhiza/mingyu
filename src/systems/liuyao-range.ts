import type { z } from 'zod';
import type { liuyaoInput } from '../schemas/index';
import { formatPromptQuestion } from '../prompt/prompt-question';
import type { RuntimeContext } from '../core/runtime-context';
import { inputError } from '../core/domain-error-base';
import { sameJsonValue } from '../core/json-value';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import { getSolarTermBoundaries } from './calendar';
import { parseWholeSecondIso } from '../core/whole-second-iso';
import { getCivilDateTimeAtFixedOffset } from './shared/civil-time';
import { assertRangePillars, buildDivinationRangeBackground, dedupeDivinationRangeBranches, formatOffsetRangeTimestamp, matchesDivinationRangeSnapshot, parseDivinationRange, partitionDivinationRange } from './divination-range';
import { castLiuyao } from './liuyao/cast';
import { projectTrueSolarClock } from './shared/divination-clock';
import { buildLiuyaoPromptMeta, buildPrompt, calculateLiuyaoChart, evidenceForQuestion, liuyaoTimeOptions, reconstruct } from './liuyao';

type Input = z.infer<typeof liuyaoInput>;
type Cast = ReturnType<typeof castLiuyao>;
type Settings = NonNullable<Input['liuyao']>;
type Range = NonNullable<Input['range']>;

const background = buildDivinationRangeBackground;

function checkCast(start: number, settings: Settings, cast: Cast) {
  const method = settings.method ?? (settings.yaos !== undefined ? 'manual' : 'time');
  if (cast.generation.method !== method) throw snapshotTampered('六爻范围起卦方式与记录不一致。');
  if (method === 'coins') {
    const throws = cast.generation.coinThrows;
    if (!throws || (settings.coinThrows && !sameJsonValue(settings.coinThrows, throws))) throw snapshotTampered('六爻范围三钱记录与输入不一致。');
    const source = settings.coinThrows === undefined ? 'simulated' : 'user-record';
    if (cast.generation.coinSource !== source) throw snapshotTampered('六爻范围三钱来源与输入不一致。');
    const rebuilt = castLiuyao(start, { ...settings, coinThrows: throws });
    assertSavedSnapshotMatch({ ...rebuilt, generation: { ...rebuilt.generation, coinSource: source } }, cast, '六爻范围三钱记录无效。');
  } else if (method === 'yarrow') {
    const yarrow = cast.generation.yarrow;
    if (!yarrow) throw snapshotTampered('六爻范围缺少蓍草记录。');
    const splits = yarrow.lines.flatMap((line) => line.changes.map((change) => change.left));
    const source = settings.yarrowSplitSource ?? (settings.yarrowSplits ? 'user-record' : 'simulated');
    const replay = castLiuyao(start, { ...settings, yarrowSplits: settings.yarrowSplits ?? splits, yarrowSplitSource: source });
    assertSavedSnapshotMatch(replay, cast, '六爻范围蓍草记录与输入不一致。');
  } else assertSavedSnapshotMatch(castLiuyao(start, settings), cast, '六爻范围起卦记录与输入不一致。');
}

async function generate(
  range: Range,
  settings: Settings,
  question: string,
  options: Input['prompt'],
  fixed?: Cast,
) {
  const bounds = parseDivinationRange(range, '六爻');
  const offset = settings.timezoneOffsetMinutes ?? 480;
  if (!Number.isInteger(offset) || offset < -720 || offset > 840) throw inputError('时区偏移必须是 -720 至 840 分钟的整数。', 'liuyao.timezoneOffsetMinutes');
  const method = settings.method ?? (settings.yaos !== undefined ? 'manual' : 'time');
  const isTimeMethod = method === 'time';
  const sharedCast = isTimeMethod ? undefined : (fixed ?? castLiuyao(bounds.start, settings));
  if (sharedCast) checkCast(bounds.start, settings, sharedCast);
  const timeOptions = liuyaoTimeOptions(settings);
  const civil = { timeStandard: 'civil' as const, timezone: offset / 60 };
  const nextTerm = getSolarTermBoundaries(bounds.start).next;
  const segments = await partitionDivinationRange(bounds, timeOptions ?? civil, {
    termTimestampBasis: 'utc',
    trueSolarClockBasis: 'local-apparent',
    extraCuts: nextTerm ? [nextTerm.utcTimestamp] : [],
    label: '六爻',
    calculate: (timestamp) => {
      const cast = sharedCast ?? castLiuyao(timestamp, settings);
      const chart = calculateLiuyaoChart(new Date(timestamp), cast, settings);
      const wall = chart.timeContext
        ? projectTrueSolarClock(chart.timestamp, chart.timeContext.longitude, chart.timeContext.equationOfTimeMinutes)
        : getCivilDateTimeAtFixedOffset(new Date(timestamp), offset / 60);
      return { chart, background: background(timestamp, wall) };
    },
    fingerprint: ({ chart, background: facts }) => {
      const { timestamp: _timestamp, timeContext: _context, ...rest } = chart;
      return JSON.stringify({ chart: rest, background: facts });
    },
    check: ({ chart }) => assertRangePillars(range.pillars, chart.ganzhi, '六爻'),
  });
  const branches = segments.map(({ startTimestamp, endTimestamp, first: { background, chart } }) => ({
    startTimestamp, endTimestamp, endExclusive: true as const, background,
    data: { ...chart, evidenceAnalysis: evidenceForQuestion(chart, question, options) },
  }));
  return { kind: 'range' as const, input: { range, liuyao: settings }, source: { startTimestamp: bounds.start, endTimestamp: bounds.end, endExclusive: true as const, timezoneOffsetMinutes: offset },
    status: branches.length === 1 ? 'stable' as const : 'conditional' as const, branches };
}
type Result = Awaited<ReturnType<typeof generate>>;

async function render(result: Result, question: string, options: Input['prompt'], now: string, context?: RuntimeContext) {
  const format = (time: number) => formatOffsetRangeTimestamp(time, result.source.timezoneOffsetMinutes);
  const method = result.branches[0].data.generation?.method;
  const origin = method === 'time' ? '时间起卦按各分支代表时刻的农历年月日时独立起卦。' : '本次只起一卦，所有时间分支共用同一卦象及起卦记录。';
  const rawPrompts = await Promise.all(result.branches.map(async (branch) => {
    const evidence = branch.data.evidenceAnalysis;
    return (await buildPrompt(branch.data, evidence, question, options, now, '分支代表时刻', context, false)).text;
  }));
  const dedupedPrompts = dedupeDivinationRangeBranches(rawPrompts);
  const sections = result.branches.map((branch, index) => {
    const { solar, lunar, solarTerm } = branch.background;
    const { body, omittedCount } = dedupedPrompts[index]!;
    const omitNote = omittedCount ? `（与分支 1 相同 ${omittedCount} 项已省，仅列差异）` : '';
    return `【分支 ${index + 1}】\n${format(branch.startTimestamp)} 至 ${format(branch.endTimestamp)}（起点含、终点不含）；盘面时间为该分支的代表时刻。${omitNote}\n历法背景：公历 ${solar.year}-${solar.month}-${solar.day}；农历 ${lunar.year} 年${lunar.monthName}${lunar.dayName}；节气 ${solarTerm}。${branch.background.lunarDateWarning ? `\n${branch.background.lunarDateWarning}` : ''}${body ? `\n${body}` : ''}`;
  });
  const offset = result.source.timezoneOffsetMinutes;
  const trueSolarNote = result.input.liuyao?.timeStandard === 'true-solar' && result.input.liuyao?.longitude !== undefined
    ? `真太阳时（经度 ${result.input.liuyao.longitude}°），范围时刻按 UTC${offset >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')}:${String(Math.abs(offset) % 60).padStart(2, '0')} 标注`
    : `时区偏移 ${offset} 分钟`;
  const text = [`【起卦时间范围】\n${format(result.source.startTimestamp)} 至 ${format(result.source.endTimestamp)}（起点含、终点不含）；${trueSolarNote}。${origin}`, ...sections,
    '【范围解读要求】\n分别说明各分支的共同点与差异，不能假定具体时刻或给候选分支赋予概率。',
    formatPromptQuestion(question)].join('\n\n');
  return { text };
}

export async function calculateLiuyaoRange(input: Input, now: string, context?: RuntimeContext) {
  if (!input.range) throw inputError('六爻范围缺少起止时间。', 'range');
  const data = await generate(input.range, input.liuyao ?? {}, input.question, input.prompt);
  const warnings = [...new Set(data.branches.map((branch) => branch.background.lunarDateWarning).filter((w): w is string => Boolean(w)))];
  const firstOriginal = data.branches[0].data.originalName;
  const sameOriginal = data.branches.every((branch) => branch.data.originalName === firstOriginal);
  return { data, summary: { title: '六爻范围起卦', tags: [`${data.branches.length} 个时间分支`, `${sameOriginal ? '主卦' : '首分支主卦'}：${firstOriginal}`], lines: warnings },
    prompt: await render(data, input.question, input.prompt, now, context), promptMeta: buildLiuyaoPromptMeta(true) };
}

export async function promptForLiuyaoRange(value: unknown, input: Input, now: string, context?: RuntimeContext) {
  if (!value || typeof value !== 'object' || !input.range) throw snapshotTampered('六爻范围结果缺少有效区间。');
  const saved = value as Result;
  if (saved.kind !== 'range' || !Array.isArray(saved.branches) || !saved.branches.length) throw snapshotTampered('六爻范围结果缺少分支。');
  const first = saved.branches[0]?.data;
  if (!first) throw snapshotTampered('六爻范围结果缺少首分支卦盘。');
  if (first.timestamp !== parseWholeSecondIso(input.range.start)) throw snapshotTampered('六爻范围起卦代表时间与范围不一致。');
  const settings = input.liuyao ?? {};
  const method = settings.method ?? (settings.yaos !== undefined ? 'manual' : 'time');
  let expected: Result;
  if (method === 'time') {
    if (first.generation?.method !== 'time') throw snapshotTampered('六爻范围起卦方式与记录不一致。');
    expected = await generate(input.range, settings, input.question, input.prompt);
  } else {
    const { cast } = reconstruct(first);
    expected = await generate(input.range, settings, input.question, input.prompt, cast);
  }
  if (!matchesDivinationRangeSnapshot('liuyao', saved, expected)) throw snapshotTampered('六爻范围结果与原始输入不一致。');
  return render(expected, input.question, input.prompt, now, context);
}
