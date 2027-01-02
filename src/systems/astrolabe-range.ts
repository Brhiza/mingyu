import { resolveFortuneTimingMode, type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import type { RangeMetric } from '../core/range-metrics';
import { defaultAstrolabeRangePageSize } from '../core/range-page';
import { parsePromptBlocks, renderPromptBlocks } from '../prompt/prompt-blocks';
import { addedBranchLines, absentBranchHeaders, formatRangeWindow, formatRangePage } from './shared/range/branch-prompt';
import { dedupeRangeBlockHeader } from './shared/range-scanner';
import { resolveBirthRangePage, scanBirthRangePage } from './shared/range/birth-page';
import { formatSkyInstant } from './shared/sky-clock';
import type { z } from 'zod';
import type { astrolabeRangeInput } from '../schemas/index';
import type { AstrolabeFlowCache } from './astrolabe-flow';
import type { RuntimeContext } from '../core/runtime-context';
import type { PromptMeta } from '../prompt/prompt-meta';
import { checkRemoteRangeMetricCount } from '../core/worker-budget';
import { replaySavedRange } from '../core/range/saved-snapshot';
import { parseIsoTimestamp } from './shared/resolved-instant';
import { calculateAstrolabeIndependentData, formatAstrolabeClassics, renderAstrolabeIndependentData } from './astrolabe';
import { astrolabePeriodOccurrences, astrolabeRangeFingerprint, astrolabeRangeSamples } from './astrolabe/range-evidence';
import { astroEventLabels, astroEventDirections, astroEclipseLabels } from './astrology/event-labels';
import { ASTRO_BODY_LABELS } from './prompt-format';
import { digestAstrologyRange } from './situation-digest/astrology-range';
import type { DigestRecord } from './situation-digest/types';

export { astrolabePeriodOccurrences, astrolabeRangeFingerprint, astrolabeRangeSamples };

export type AstrolabeRangeInput = z.infer<typeof astrolabeRangeInput>;
type Input = AstrolabeRangeInput;
type Chart = Awaited<ReturnType<typeof calculateAstrolabeIndependentData>>;
export type AstrolabeRangeMetric = RangeMetric;
export type AstrolabeRangeBranch = { startIndex: number; endIndex: number; fingerprint: string; first: Chart; last: Chart; metrics: Record<string, AstrolabeRangeMetric> };
export function astrolabeRangePageInput(input: Input) {
  return { birth: input.birth, range: input.range, ...(input.options ? { options: input.options } : {}),
    ...(input.flow ? { flow: input.flow } : {}), ...(input.prompt ? { prompt: input.prompt } : {}) };
}

export async function calculateAstrolabeRangeData(input: Input, context?: RuntimeContext) {
  const { year, month, day, hour, minute, second, timezone, timeZoneId } = input.birth;
  const window = resolveBirthRangePage(input.range, { year, month, day, hour, minute, second: second ?? 0, timezone, timeZoneId }, {
    defaultPageSize: defaultAstrolabeRangePageSize(input),
    maxYear: 2100,
    spanError: '西洋星盘出生范围须为 1 至 7200 秒的半开区间。',
    cursorError: '出生范围游标超出范围。',
    yearError: '出生范围须完全位于出生地当地 1900 至 2100 年。',
  });
  const { startIndex, endIndex } = window.coverage;
  const flowCache: AstrolabeFlowCache | undefined = input.flow && endIndex - startIndex > 1
    ? { transits: new Map() }
    : undefined;
  const limitation = `逐秒仅计算本页；邻页相同指纹的边界分支可合并。首末盘为实际候选秒，不代表确定出生时刻；连续指标为逐秒采样最小值和最大值，圆周值按顺序展开，可能超出 0–360。${input.flow?.period ? '周期事件仅覆盖所选事件类型、星体与当前周期页；事件时刻范围来自各出生秒的采样。' : '未启用出生范围的周期事件扫描。'}`;
  return scanBirthRangePage(window, astrolabeRangePageInput(input), limitation, {
    calculate: (birth) => calculateAstrolabeIndependentData({ birth, options: input.options, flow: input.flow, prompt: input.prompt }, context, flowCache),
    timestampOf: (chart) => parseIsoTimestamp(chart.basis.utcDateTime),
    fingerprint: astrolabeRangeFingerprint,
    samples: astrolabeRangeSamples,
  });
}
type RangePage = Awaited<ReturnType<typeof calculateAstrolabeRangeData>>;
export type AstrolabeRangeData = RangePage & { range: RangePage['range'] & { merged?: true } };
const ASTRO_METRIC_POINT_RE = /^points\.(asc|mc|desc|ic|sun|moon)\.longitude$/;
const ASTRO_METRIC_SOLAR_RETURN_RE = /^flow\.solarReturn\.(\d+)\.timestamp$/;
const ASTRO_RANGE_METRIC_FILTER_RE = /^flow\.(solarReturn\.\d+\.timestamp|solarArc\.arcDegrees|(?:secondary|tertiary)\.progressedTimestamp)$/;

function formatAstrolabeRangeMetricLine(key: string, v: AstrolabeRangeMetric, tzOpts?: { timezone?: number; timeZoneId?: string }): string {
  const ptMatch = ASTRO_METRIC_POINT_RE.exec(key);
  if (ptMatch) {
    const label = `${ASTRO_BODY_LABELS[ptMatch[1]] ?? ptMatch[1]}黄经`;
    return `${label}：${v.min.toFixed(4)}° 至 ${v.max.toFixed(4)}°${v.circularPeriod ? `（圆周 ${v.circularPeriod}°）` : ''}`;
  }
  if (key === 'flow.solarArc.arcDegrees') {
    return `太阳弧推进度数：${v.min.toFixed(4)}° 至 ${v.max.toFixed(4)}°`;
  }
  if (key === 'flow.secondary.progressedTimestamp' || key === 'flow.tertiary.progressedTimestamp') {
    const label = key === 'flow.secondary.progressedTimestamp' ? '次限' : '三限';
    return `${label}推进时刻：${formatSkyInstant(new Date(v.min).toISOString(), tzOpts)} 至 ${formatSkyInstant(new Date(v.max).toISOString(), tzOpts)}`;
  }
  const srMatch = ASTRO_METRIC_SOLAR_RETURN_RE.exec(key);
  if (srMatch) {
    return `第 ${Number(srMatch[1]) + 1} 次太阳返照时刻：${formatSkyInstant(new Date(v.min).toISOString(), tzOpts)} 至 ${formatSkyInstant(new Date(v.max).toISOString(), tzOpts)}`;
  }
  return `${key}：${v.min} 至 ${v.max}${v.circularPeriod ? `（圆周 ${v.circularPeriod}）` : ''}`;
}

export function renderAstrolabeRange(data: AstrolabeRangeData, question: string, options?: Input['prompt'], referenceTime?: string, timingMode?: FortuneTimingMode) {
  const tzOpts = { timezone: data.input.birth.timezone, timeZoneId: data.input.birth.timeZoneId };
  const { span } = formatRangeWindow(data.range.startUtc, data.range.endUtc, tzOpts);
  const header = `【西洋星盘出生范围】\n${span}（不含终点），共 ${data.range.totalSeconds} 秒；${formatRangePage(data.range)}\n${data.limitation}`;
  const chosen = options ?? data.input.prompt;
  const classics = formatAstrolabeClassics(chosen?.includeClassics, data.branches[0]?.first, chosen?.schools);
  const classicalScope = chosen?.schools?.some(id => id === 'traditional' || id === 'hellenistic')
    ? '古典尊贵、恒星紧合及各点落宫按各分支首秒核对，未逐秒列出者不可外推为全段不变。'
    : '';
  const branchOptions = chosen?.includeClassics ? { ...chosen, includeClassics: false } : chosen;
  const seenHeaders = new Set<string>();
  const baseBlocksByHeader = new Map<string, string>();
  const branchDiffSummaries: string[] = [];
  const branches = data.branches.map((branch, index) => {
    const selected = Object.entries(branch.metrics).filter(([key]) => ASTRO_METRIC_POINT_RE.test(key) || ASTRO_RANGE_METRIC_FILTER_RE.test(key));
    const metrics = selected.map(([key, v]) => formatAstrolabeRangeMetricLine(key, v, tzOpts)).join('\n');
    const period = branch.first.flow?.period, occurrences = period ? astrolabePeriodOccurrences(period.events) : [];
    const shown = chosen?.eventDetail === 'full' ? occurrences : occurrences.slice(0, 20);
    const eventBlock = period ? dedupeRangeBlockHeader({
      header: '【周期事件出生范围】',
      body: `${formatSkyInstant(period.page.start, tzOpts)} 至 ${formatSkyInstant(period.page.end, tzOpts)}（不含终点）；${period.page.nextCursor ? `下一周期页游标：${period.page.nextCursor}` : '该周期没有下一页'}。共 ${occurrences.length} 项，列出 ${shown.length} 项；时刻是该分支出生秒采样的最早至最晚。\n${shown.map(({ identity, sequence, event }) => {
        const metric = branch.metrics[`flow.period.events.${identity}.utcTimestamp`];
        if (!metric) throw new Error('周期事件缺少时间范围。');
        const details = [event.movingName, event.targetName ? `${event.kind === 'transit_aspect' ? '本命' : ''}${event.targetName}` : undefined, event.aspectName, event.sign, event.house ? `第${event.house}宫` : undefined, event.direction ? astroEventDirections[event.direction] ?? event.direction : undefined, event.phase, event.eclipse ? astroEclipseLabels[event.eclipse] ?? event.eclipse : undefined].filter(Boolean).join(' ');
        const touches = event.touches?.map((touch) => {
          const value = branch.metrics[`flow.period.events.${identity}.touch.${touch.point}.${touch.aspect}.deviation`];
          if (!value) throw new Error('周期事件缺少本命触及范围。');
          return `${touch.pointName}${touch.aspect}偏差${value.min.toFixed(4)}°至${value.max.toFixed(4)}°`;
        }).join('、');
        return `${astroEventLabels[event.kind]} ${details}（同类第${sequence + 1}次）：${formatSkyInstant(new Date(metric.min).toISOString(), tzOpts)} 至 ${formatSkyInstant(new Date(metric.max).toISOString(), tzOpts)}${touches ? `；${touches}` : ''}`;
      }).join('\n') || '本页无所选事件。'}\n${period.limitations.join('\n')}`,
    }, seenHeaders, index) : null;
    const rawBranchBlocks = parsePromptBlocks(
      renderAstrolabeIndependentData(branch.first, question, branchOptions, { includePeriod: false, includeQuestion: false, referenceTime, timingMode, skipAutoTransit: true }).text,
    ).filter((b) => b.header !== '【局势要点】');
    let branchBlocks: ReturnType<typeof dedupeRangeBlockHeader>[];
    let omittedCount = 0;
    let lineDiffedCount = 0;
    const keyDiffSamples: string[] = [];
    if (index === 0) {
      for (const b of rawBranchBlocks) {
        if (b.header) {
          baseBlocksByHeader.set(b.header, b.body);
        }
      }
      branchBlocks = rawBranchBlocks.map((b) => dedupeRangeBlockHeader(b, seenHeaders, index));
      branchDiffSummaries.push(`- 分支 1（第 ${branch.startIndex}–${branch.endIndex - 1} 秒）：基准盘（共 ${rawBranchBlocks.length} 项区块）`);
    } else {
      branchBlocks = [];
      for (const b of rawBranchBlocks) {
        const baseBody = b.header ? baseBlocksByHeader.get(b.header) : undefined;
        if (baseBody === b.body) {
          omittedCount++;
          continue;
        }
        let nextBlock = b;
        if (baseBody !== undefined) {
          const allLines = b.body.split('\n');
          const baseLines = baseBody.split('\n');
          const additions = addedBranchLines(baseLines, allLines);
          if (additions?.length === 0) {
            omittedCount++;
            continue;
          }
          if (additions) {
            lineDiffedCount++;
            nextBlock = { ...b, body: '在分支 1 基础上新增：\n' + additions.join('\n') };
          }
          const sample = additions?.[0] ?? allLines.find((line, i) => line !== baseLines[i]);
          if (keyDiffSamples.length < 2 && sample) {
            keyDiffSamples.push(`${b.header.replace(/[【】]/g, '')}：${sample.trim()}`);
          }
        }
        branchBlocks.push(dedupeRangeBlockHeader(nextBlock, seenHeaders, index));
      }
      const diffNote = keyDiffSamples.length ? keyDiffSamples.join('；') : '主要差异见连续指标';
      branchDiffSummaries.push(
        `- 分支 ${index + 1}（第 ${branch.startIndex}–${branch.endIndex - 1} 秒）：同分支1省 ${omittedCount} 项、行级缩减 ${lineDiffedCount} 项；${diffNote}`,
      );
    }
    const projectionRemoved = index && data.branches[0].first.basis.solarProjection?.some(
      line => !branch.first.basis.solarProjection?.includes(line));
    const missingNote = index ? absentBranchHeaders(baseBlocksByHeader.keys(), rawBranchBlocks)
      + (projectionRemoved ? '日面投影状态已变，不沿用分支 1 的凌日或遮掩提示。' : '') : '';
    const metricsBlock = dedupeRangeBlockHeader({
      header: '【连续指标】',
      body: metrics,
    }, seenHeaders, index);
    return renderPromptBlocks([
      {
        header: `【${data.range.complete ? '区间' : '候选'}分支 ${index + 1}】`,
        body: `第 ${branch.startIndex} 至 ${branch.endIndex - 1} 秒；下列为首秒盘，实际范围见指标。${missingNote}${omittedCount || lineDiffedCount ? `（与分支 1 相同 ${omittedCount} 项已省，${lineDiffedCount} 项仅列差异行）` : ''}`,
      },
      ...branchBlocks,
      metricsBlock,
      ...(eventBlock ? [eventBlock] : []),
    ]);
  });
  const digestLines = digestAstrologyRange(data as unknown as DigestRecord);
  const digestBlock = digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '';
  const crossBranchBlock = branchDiffSummaries.length >= 2
    ? `【跨分支核心差异对照】\n${branchDiffSummaries.join('\n')}`
    : '';
  const text = [header, classicalScope, digestBlock, classics, crossBranchBlock, ...branches, `【问题】\n${question}`].filter(Boolean).join('\n\n');
  return { text };
}
export function buildAstrolabeRangePromptMeta(
  data: AstrolabeRangeData,
  timingModeOrInput?: FortuneTimingMode | { timingMode?: FortuneTimingMode },
): PromptMeta {
  const timingMode = typeof timingModeOrInput === 'string' ? timingModeOrInput : timingModeOrInput?.timingMode;
  const firstPeriod = data.branches[0]?.first.flow?.period;
  const hasIncompletePeriodPage = Boolean(firstPeriod && (firstPeriod.page.nextCursor !== null || firstPeriod.page.start !== firstPeriod.scope.start));
  const resolvedTimingMode = resolveFortuneTimingMode(timingMode);
  return {
    uncertainTime: true,
    hasExactCrossBalance: false,
    isPaginated: Boolean(data.range.nextCursor !== null || !data.range.complete || hasIncompletePeriodPage),
    hasTiming: Boolean(data.branches[0]?.first.flow) || resolvedTimingMode !== 'natal',
  };
}
export async function astrolabeRange(input: Input, context?: RuntimeContext, options?: FortuneTimingOptions) {
  const data = await calculateAstrolabeRangeData(input, context);
  checkRemoteRangeMetricCount(data.branches, context);
  return {
    data,
    summary: { title: '西洋星盘出生范围', lines: [`本页 ${data.range.endIndex - data.range.startIndex}/${data.range.totalSeconds} 秒`, `分支 ${data.branches.length} 个`, data.range.nextCursor === null ? '已到末页' : `下一页：${data.range.nextCursor}`] },
    prompt: renderAstrolabeRange(data, input.question, input.prompt, input.currentTime, options?.timingMode),
    promptMeta: buildAstrolabeRangePromptMeta(data, options?.timingMode),
  };
}
export async function promptForSavedAstrolabeRange(data: unknown, input: Input, question: string, options?: Input['prompt'], context?: RuntimeContext, referenceTime?: string, timingMode?: FortuneTimingMode) {
  const expected = await replaySavedRange(data, input, {
    defaultPageSize: defaultAstrolabeRangePageSize(input),
    mismatchMessage: '西洋星盘出生范围结果与输入不一致。',
    calculatePage: (page) => calculateAstrolabeRangeData(page, context),
    collectPages: async (source) => {
      const { collectAstrolabeRange } = await import('../core/astrolabe-range-client');
      return (await collectAstrolabeRange(source, (page) => calculateAstrolabeRangeData(page, context))).data;
    },
  });
  return { ...renderAstrolabeRange(expected, question, options, referenceTime, timingMode), promptMeta: buildAstrolabeRangePromptMeta(expected, timingMode) };
}
