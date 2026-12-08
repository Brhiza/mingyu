import { resolveFortuneTimingMode, type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import type { RuntimeContext } from '../core/runtime-context';
import { inputError } from '../core/domain-error-base';
import type { PromptMeta } from '../prompt/prompt-meta';
import { checkRemoteRangeMetricCount } from '../core/worker-budget';
import { parseWholeSecondIso } from '../core/whole-second-iso';
import type { z } from 'zod';
import type { qizhengRangeInput } from '../schemas/index';
import { parsePromptBlocks, renderPromptBlocks, type PromptBlock } from '../prompt/prompt-blocks';
import { splitPromptQuestion } from '../prompt/prompt-question';
import { sameJsonValue } from '../core/json-value';
import { snapshotTampered } from '../core/snapshot-verify';
import { mergeRangeMetrics } from '../core/range-metrics';
import { dedupeRangeBlockHeader, pushSecondBranch, validateRangeSpan } from './shared/range-scanner';
import { birthTimezoneMinutes, correctBirthClock, normalizeChinaHistoricalDstOffset, resolveBirthClock } from './birth-time';
import { formatCivilDateTime, getCivilDateTimeAtFixedOffset } from './shared/civil-time';
import { formatBeijingDateTime } from './shared/fixed-offset-time';
import { resolveInstantFromUtc, resolveOffsetAtInstant } from './shared/resolved-instant';
import { calculateQizhengData, renderQizhengData } from './qizheng';
import { formatClassicExcerpts, selectQizhengClassics } from './classics/index';
import { createSolarIlluminationCalculator } from './astronomy/solar-illumination';
import { createQizhengMoonPhaseCalculator } from './qizheng/moon-phase';
import { positionsAt } from './qizheng/positions';
import { resolveQizhengOptions } from './defaults';
import { resolveFlowTime } from './qizheng/flow-time';
import { renderQizhengStarMeanings } from './qizheng/star-meanings';
import { buildMethodSituationDigest } from './situation-digest';

export type QizhengRangeInput = z.infer<typeof qizhengRangeInput>;
type Input = QizhengRangeInput;
type Chart = Awaited<ReturnType<typeof calculateQizhengData>>;
export type QizhengRangeMetric = { first: number; last: number; min: number; max: number; circularPeriod?: number };
type Metric = QizhengRangeMetric;
export type QizhengRangeBranch = { startIndex: number; endIndex: number; fingerprint: string; first: Chart; last: Chart; metrics: Record<string, Metric> };
type Branch = QizhengRangeBranch;
type PeriodEvent = NonNullable<NonNullable<Chart['flowing']>['period']>['events'][number];

/** 同类事件可能在一个周期内多次出现，按发生顺序编号。 */
export function qizhengPeriodEventOccurrences(events: readonly PeriodEvent[]) {
  const counts = new Map<string, number>();
  return [...events].sort((a, b) => a.utcTimestamp - b.utcTimestamp).map((event) => {
    const base = JSON.stringify([event.kind, event.movingStar, event.targetStar ?? null, event.aspectType ?? null, event.aspectDirection ?? null, event.stationDirection ?? null, event.palace ?? null, event.signBranch ?? null, event.timezone]);
    const sequence = counts.get(base) ?? 0;
    counts.set(base, sequence + 1);
    return { identity: `${base}#${sequence}`, event };
  });
}

function discreteStars(stars: Chart['stars']) {
  return stars.map(({ name, kind, xiu, sevenStar, signIndex, signBranch, palace, retrograde, dignity, source, precision }) => ({ name, kind, xiu, sevenStar, signIndex, signBranch, palace, retrograde, dignity, source, precision }));
}
function discreteAspects(aspects: Chart['aspects']) {
  return aspects.map(({ star1, star2, type, closeness, precisionClass }) => ({ star1, star2, type, closeness, precisionClass })).sort((a, b) => {
    const left = `${a.star1}:${a.star2}:${a.type}`, right = `${b.star1}:${b.star2}:${b.type}`;
    return left < right ? -1 : left > right ? 1 : 0;
  });
}
// 指纹只包含离散事实；连续数值另外逐秒统计，避免每秒都产生一个分支。
export function qizhengRangeFingerprint(chart: Chart) {
  const limits = chart.timeLords, major = limits?.currentMajorLimit;
  return JSON.stringify({
    localDate: chart.basis.localDateTime.slice(0, 10), timezone: chart.basis.timezone, timeBranchIndex: chart.basis.timeBranchIndex, ...(chart.basis.civilTimezone !== undefined ? { civilTimezone: chart.basis.civilTimezone } : {}),
    mingGong: chart.mingGong, shenGong: chart.shenGong, mingZhu: chart.mingZhu, twelvePalaces: chart.twelvePalaces,
    mingDu: { xiu: chart.mingDu.xiu, duZhu: chart.mingDu.duZhu },
    tenStemTransforms: chart.tenStemTransforms, patterns: chart.patterns,
    stars: discreteStars(chart.stars), aspects: discreteAspects(chart.aspects),
    shensha: chart.shensha, enNan: chart.enNan,
    moonPhase: { eightPhaseName: chart.moonPhase.eightPhaseName, waxing: chart.moonPhase.waxing, previous: chart.moonPhase.previous.name, current: chart.moonPhase.current?.name ?? null, next: chart.moonPhase.next.name },
    illumination: {
      dayStartUtcMs: chart.illumination.window.startUtcMs,
      daylight: chart.illumination.daylight, sunriseSunset: chart.illumination.sunriseSunset.status, civilTwilight: chart.illumination.civilTwilight.status,
      nauticalTwilight: chart.illumination.nauticalTwilight.status, astronomicalTwilight: chart.illumination.astronomicalTwilight.status,
    },
    flowing: chart.flowing ? { time: chart.flowing.time, stars: discreteStars(chart.flowing.stars), transits: discreteAspects(chart.flowing.transits),
      period: chart.flowing.period ? { mode: chart.flowing.period.mode, startUtcMs: chart.flowing.period.startUtcMs, endUtcMs: chart.flowing.period.endUtcMs, movingStars: chart.flowing.period.movingStars, natalStars: chart.flowing.period.natalStars, aspectTypes: chart.flowing.period.aspectTypes, identities: qizhengPeriodEventOccurrences(chart.flowing.period.events).map((item) => item.identity).sort() } : null } : null,
    timeLords: limits ? {
      gender: limits.gender, model: limits.model, nominalAge: limits.nominalAge, annualGanZhi: limits.annualGanZhi,
      annualPalace: limits.annualPalace, currentMinorLimit: limits.currentMinorLimit, lichunMinorLimit: limits.lichunMinorLimit,
      standardPalace: limits.dongweiStandard?.activeLimit.palace, childLimitEndNominalAge: limits.childLimitEndNominalAge,
      major: major ? { palace: major.palace, cycleNumber: major.cycleNumber, limitXiu: major.limitXiu, limitDuZhu: major.limitDuZhu } : null,
    } : null,
  });
}
export function qizhengRangeSamples(chart: Chart): Array<[string, number, number?]> {
  const limits = chart.timeLords, major = limits?.currentMajorLimit;
  const metrics: Array<[string, number, number?]> = [
    ['mingDu.longitude', chart.mingDu.longitude, 360], ['mingDu.degreeInSign', chart.mingDu.degreeInSign], ['mingDu.xiuDegree', chart.mingDu.xiuDegree],
  ];
  if (major && limits) {
    for (const field of ['mingDegree', 'mingYears', 'totalCycleYears'] as const) {
      if (limits[field] !== null) metrics.push([`timeLords.${field}`, limits[field]]);
    }
    for (const field of ['years', 'startAge', 'endAge', 'startNominalAge', 'endNominalAge', 'effectiveAge', 'progress', 'degreeInPalace', 'limitXiuDegree'] as const) {
      metrics.push([`timeLords.currentMajorLimit.${field}`, major[field]]);
    }
    metrics.push(['timeLords.currentMajorLimit.limitLongitude', major.limitLongitude, 360]);
  }
  return [
    ...(metrics),
    ...chart.stars.flatMap((star): Array<[string, number, number?]> => [[`stars.${star.name}.longitude`, star.longitude, 360], [`stars.${star.name}.xiuDegree`, star.xiuDegree]]),
    ...chart.aspects.flatMap((aspect): Array<[string, number, number?]> => [[`aspects.${aspect.star1}.${aspect.star2}.${aspect.type}.actualAngle`, aspect.actualAngle], [`aspects.${aspect.star1}.${aspect.star2}.${aspect.type}.orb`, aspect.orb]]),
    ...(chart.flowing?.stars.flatMap((star): Array<[string, number, number?]> => [[`flowing.stars.${star.name}.longitude`, star.longitude, 360], [`flowing.stars.${star.name}.xiuDegree`, star.xiuDegree]]) ?? []),
    ...(chart.flowing?.transits.flatMap((aspect): Array<[string, number, number?]> => [[`flowing.transits.${aspect.star1}.${aspect.star2}.${aspect.type}.actualAngle`, aspect.actualAngle], [`flowing.transits.${aspect.star1}.${aspect.star2}.${aspect.type}.orb`, aspect.orb], [`flowing.transits.${aspect.star1}.${aspect.star2}.${aspect.type}.orbRatio`, aspect.orbRatio]]) ?? []),
    ...(chart.flowing?.period ? qizhengPeriodEventOccurrences(chart.flowing.period.events).map(({ identity, event }): [string, number] => [`period.events.${identity}.utcTimestamp`, event.utcTimestamp]) : []),
    ['sun.geometricAltitudeDegrees', chart.illumination.sun.geometricAltitudeDegrees], ['sun.azimuthDegrees', chart.illumination.sun.azimuthDegrees, 360],
    ['moon.phaseAngleDegrees', chart.moonPhase.phaseAngleDegrees, 360], ['moon.illuminationFraction', chart.moonPhase.illuminationFraction], ['moon.approximateMoonAgeDays', chart.moonPhase.approximateMoonAgeDays],
  ];
}
function addMetrics(metrics: Record<string, Metric>, chart: Chart) {
  for (const [key, value, period] of qizhengRangeSamples(chart)) {
    const existing = metrics[key];
    if (!existing) { metrics[key] = { first: value, last: value, min: value, max: value, ...(period ? { circularPeriod: period } : {}) }; continue; }
    const adjusted = period ? value + Math.round((existing.last - value) / period) * period : value;
    existing.last = adjusted; existing.min = Math.min(existing.min, adjusted); existing.max = Math.max(existing.max, adjusted);
  }
}
async function calculateRange(input: Input, runtime?: RuntimeContext) {
  const start = parseWholeSecondIso(input.range.start), end = parseWholeSecondIso(input.range.end);
  const duration = validateRangeSpan(start, end, '七政出生范围必须为 1 至 7200 秒的半开区间。');
  const clock = { ...input.birth, second: input.birth.second ?? 0, ...(input.birth.timeStandard === 'true-solar' ? {} : { longitude: undefined }) };
  const resolved = resolveBirthClock(clock);
  if (resolved.utcTimestamp !== start) throw inputError('出生钟表时间必须与范围起点表示同一瞬时。', 'range.start');
  const cursor = input.range.cursor ?? 0, pageEnd = Math.min(duration, cursor + (input.range.pageSize ?? (input.periodEvents ? 1 : 30)));
  if (cursor >= duration) throw inputError('范围游标超出待计算的秒数。', 'range.cursor');
  const birth = input.birth.timeZoneId ? input.birth : { ...input.birth, timezone: resolved.timezone };
  const zone = birth.timeZoneId ? { timeZoneId: birth.timeZoneId } : { timezone: resolved.timezone };
  const lastLocal = resolveInstantFromUtc(end - 1000, zone).civilParts;
  if (lastLocal.year < 1900 || lastLocal.year > 2200) throw inputError('七政出生范围必须完全位于当地 1900 至 2200 年。', 'range.end');
  const resolvedFlowTime = input.flow ? resolveFlowTime(input.flow, birth) : undefined;
  if (input.gender && resolvedFlowTime && (resolvedFlowTime.timestamp < end - 1000 || resolvedFlowTime.flowYear < lastLocal.year)) {
    throw inputError('行限的流曜时刻不得早于出生时刻；出生范围的所有候选均须满足。', 'flow');
  }
  const branches: Branch[] = [];
  const context = { qizhengPeriodData: runtime?.qizhengPeriodData, solarIllumination: createSolarIlluminationCalculator(), moonPhase: createQizhengMoonPhaseCalculator(), resolvedFlowTime,
    ...(input.flow && pageEnd - cursor > 1 ? { flowSky: new Map() } : {}) };
  for (let index = cursor; index < pageEnd; index++) {
    const timestamp = start + index * 1000;
    const { offsetHours: timezone, civilParts: local } = resolveInstantFromUtc(timestamp, zone);
    if (local.year < 1900 || local.year > 2200) throw inputError('七政出生范围必须完全位于当地 1900 至 2200 年。', 'range');
    const candidate = { ...birth, ...local, timezone };
    const chart = await calculateQizhengData({ birth: candidate, gender: input.gender, flow: input.flow, periodEvents: input.periodEvents, options: input.options, prompt: input.prompt },
      context, { resolvedInstant: { timestamp, civilTimezone: timezone } });
    pushSecondBranch(
      branches,
      index,
      qizhengRangeFingerprint(chart),
      chart,
      (sample) => Object.fromEntries(qizhengRangeSamples(sample).map(([k, value, period]) =>
        [k, { first: value, last: value, min: value, max: value, ...(period ? { circularPeriod: period } : {}) }])),
      mergeRangeMetrics,
    );
  }
  return { input: { birth: input.birth, range: input.range, ...(input.gender ? { gender: input.gender } : {}), ...(input.flow ? { flow: input.flow } : {}), ...(input.periodEvents !== undefined ? { periodEvents: input.periodEvents } : {}), ...(input.options ? { options: input.options } : {}), ...(input.prompt ? { prompt: input.prompt } : {}) },
    range: { startUtc: new Date(start).toISOString(), endUtc: new Date(end).toISOString(), totalSeconds: duration, startIndex: cursor, endIndex: pageEnd, nextCursor: pageEnd < duration ? pageEnd : null, complete: cursor === 0 && pageEnd === duration, endExclusive: true as const }, branches,
    limitation: `逐秒采样仅覆盖本页；相邻页指纹相同的边界分支属于同一连续分支。连续指标为采样最小最大值；圆周指标相对分支首值展开，可能超出 0–360。${input.periodEvents ? '周期事件仅覆盖结果列出的星曜与相位；时间范围为出生采样所得最小值和最大值。' : '流曜仅为指定瞬时，未扫描周期事件。'}` };
}
type RangePage = Awaited<ReturnType<typeof calculateRange>>;
export type QizhengRangeData = RangePage & { range: RangePage['range'] & { merged?: true } };
type Data = QizhengRangeData;
export function renderQizhengRange(data: Data, question: string, options?: Input['prompt'], referenceTime?: string, timingMode?: FortuneTimingMode) {
  const { timeZoneId, timezone } = data.input.birth;
  const zone = timeZoneId ?? `UTC${timezone! >= 0 ? '+' : ''}${timezone}`;
  const isBeijing = zone === 'Asia/Shanghai' || zone === 'UTC+8';
  const span = isBeijing
    ? `${formatBeijingDateTime(new Date(Date.parse(data.range.startUtc)))} 至 ${formatBeijingDateTime(new Date(Date.parse(data.range.endUtc)))}（UTC+08:00）`
    : `UTC ${data.range.startUtc} 至 ${data.range.endUtc}`;
  const header = `【七政四余出生时间范围】\n${span}（不含终点），共 ${data.range.totalSeconds} 秒；${data.range.complete ? '已覆盖整个区间。' : `本页覆盖第 ${data.range.startIndex} 至 ${data.range.endIndex - 1} 秒。${data.range.nextCursor === null ? '没有下一页。' : `下一页 cursor=${data.range.nextCursor}；本页不能代表完整区间。`}`}\n出生时区：${zone}。\n${data.limitation}`;
  const chosen = options ?? data.input.prompt;
  const meanings = chosen?.includeStarMeanings ? renderQizhengStarMeanings(data.branches[0].first.stars) : '';
  const pageFocalStars = [
    ...data.branches.flatMap((branch) => [
      branch.first.mingZhu,
      branch.first.mingDu.duZhu,
      '太阳',
      '太阴',
      ...branch.first.stars
        .filter((s) => s.palace === '命宫' || /庙|旺/.test(s.dignity))
        .map((s) => s.name),
    ]),
  ];
  const classics = chosen?.includeClassics
    ? formatClassicExcerpts(
        selectQizhengClassics(pageFocalStars, {
          schools: chosen?.schools,
          scopeNote: data.range.complete
            ? '完整范围分支'
            : `本页范围（第${data.range.startIndex}–${data.range.endIndex - 1}秒）`,
        }).slice(0, 6),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const branchOptions = chosen && (chosen.includeStarMeanings || chosen.includeClassics)
    ? { ...chosen, includeStarMeanings: false, includeClassics: false }
    : chosen;
  const TAIL_HEADERS = new Set(['【主题】']);
  const SKIP_BRANCH_HEADERS = new Set(['【局势要点】']);

  let sharedTailBlocks: PromptBlock[] = [];
  let baseSectionsByHeader = new Map<string, PromptBlock>();
  const baseChart = data.branches[0].first;
  const baseDiscreteStars = discreteStars(baseChart.stars);
  const baseDiscreteAspects = discreteAspects(baseChart.aspects);
  const seenBranchHeaders = new Set<string>();

  const texts = data.branches.map((branch, index) => {
    const events = chosen?.scope === 'natal' ? [] : qizhengPeriodEventOccurrences(branch.first.flowing?.period?.events ?? []);
    const selected = chosen?.eventDetail === 'full' ? events : events.slice(0, 20);
    const rangeBlock = selected.length
      ? dedupeRangeBlockHeader({
          header: '【周期事件出生范围】',
          body: `共 ${events.length} 项，列出 ${selected.length} 项；事件时刻为分支内出生秒采样的最小至最大 UTC。\n${selected.map(({ identity, event }) => {
            const metric = branch.metrics[`period.events.${identity}.utcTimestamp`], occurrence = Number(identity.slice(identity.lastIndexOf('#') + 1)) + 1;
            return `${event.kind} ${event.movingStar}${event.targetStar ? ` → ${event.targetStar}` : ''}${event.aspectType ? ` ${event.aspectType}` : ''}${event.aspectDirection ? ` ${event.aspectDirection}` : ''}${event.stationDirection ? ` ${event.stationDirection}` : ''}${event.signBranch ? ` ${event.signBranch}宫${event.palace ?? ''}` : ''}（同类第${occurrence}次）：${new Date(metric.min).toISOString()} 至 ${new Date(metric.max).toISOString()}`;
          }).join('\n')}`,
        }, seenBranchHeaders, index)
      : null;

    const rendered = renderQizhengData(branch.first, question, branchOptions, referenceTime, timingMode).text;
    const parts = parsePromptBlocks(splitPromptQuestion(rendered).body);
    const bodyParts = parts.filter((p) => !TAIL_HEADERS.has(p.header) && !SKIP_BRANCH_HEADERS.has(p.header));
    if (index === 0) {
      sharedTailBlocks = parts.filter((p) => TAIL_HEADERS.has(p.header));
      baseSectionsByHeader = new Map(bodyParts.map((p) => [p.header, p]));
      const dedupedBody = bodyParts.map((p) => dedupeRangeBlockHeader(p, seenBranchHeaders, index));
      return renderPromptBlocks([
        {
          header: `【${data.range.complete ? '区间' : '本页'}分支 1】`,
          body: '第 ' + branch.startIndex + ' 至 ' + (branch.endIndex - 1) + ' 秒；以下仅为该分支首秒盘面，连续指标范围见结构化结果。',
        },
        ...dedupedBody,
        ...(rangeBlock ? [rangeBlock] : []),
      ]);
    }

    const sameHeaders: string[] = [];
    const diffBlocks: Array<Pick<PromptBlock, 'header' | 'body'>> = [];
    for (const part of bodyParts) {
      const baseBlock = part.header ? baseSectionsByHeader.get(part.header) : undefined;
      if (part.header && baseBlock) {
        if (baseBlock.body === part.body) {
          sameHeaders.push(part.header.slice(1, -1));
          continue;
        }
        // 【吊照】按结构化离散相位对比，仅度数微动时折叠去重
        if (part.header === '【吊照】' && sameJsonValue(baseDiscreteAspects, discreteAspects(branch.first.aspects))) {
          sameHeaders.push('吊照（仅度数微动）');
          continue;
        }
        // 【十一星】按结构化离散星曜属性对比，仅列宿宫/庙旺/顺逆发生变化的星曜
        if (part.header === '【十一星】') {
          const curDiscreteStars = discreteStars(branch.first.stars);
          const curLines = part.lines;
          const changed = curLines.filter((_, i) => !sameJsonValue(curDiscreteStars[i], baseDiscreteStars[i]));
          if (changed.length === 0) {
            sameHeaders.push('十一星（仅黄经微动）');
          } else {
            diffBlocks.push(dedupeRangeBlockHeader({
              header: '【十一星（仅列变化项）】',
              body: `${changed.join('\n')}\n其余 ${Math.max(0, branch.first.stars.length - changed.length)} 颗星曜宿宫与分支 1 一致（仅黄经微动）。`,
            }, seenBranchHeaders, index));
          }
          continue;
        }
        // 【七政四余本命】逐行对比，折叠与分支 1 完全相同的行
        if (part.header === '【七政四余本命】') {
          const baseLineSet = new Set(baseBlock.lines);
          const changedLines = part.lines.filter((line) => !baseLineSet.has(line));
          if (changedLines.length > 0 && changedLines.length < part.lines.length) {
            diffBlocks.push(dedupeRangeBlockHeader({
              header: '【七政四余本命（与分支 1 差异项）】',
              body: changedLines.join('\n'),
            }, seenBranchHeaders, index));
            continue;
          }
        }
      }
      diffBlocks.push(dedupeRangeBlockHeader(part, seenBranchHeaders, index));
    }
    const sameNote = sameHeaders.length
      ? `与分支 1 完全相同的段落（略去重复）：${sameHeaders.join('、')}。`
      : '';
    return renderPromptBlocks([
      {
        header: `【${data.range.complete ? '区间' : '本页'}分支 ${index + 1}】`,
        body: `第 ${branch.startIndex} 至 ${branch.endIndex - 1} 秒；以下仅为该分支首秒盘面（与分支 1 相同项已折叠），连续指标范围见结构化结果。`,
      },
      ...(sameNote ? [{ header: '', body: sameNote }] : []),
      ...diffBlocks,
      ...(rangeBlock ? [rangeBlock] : []),
    ]);
  });
  const diffSummary = data.branches.length > 1
    ? `【分支差异速览】\n${data.branches.map((branch, idx) => {
        const f = branch.first;
        const mingBranch = f.twelvePalaces[0]?.signBranch ?? String(f.mingGong);
        const shenBranch = f.twelvePalaces.find((palace) => palace.signIndex === f.shenGong)?.signBranch ?? String(f.shenGong);
        const moon = f.stars.find((s) => s.name === '太阴');
        return `分支 ${idx + 1}（第 ${branch.startIndex}–${branch.endIndex - 1} 秒）：命宫${mingBranch}、身宫${shenBranch}、命主${f.mingZhu}、度主${f.mingDu.duZhu}${moon ? `、太阴在${moon.signBranch}宫${moon.palace}` : ''}`;
      }).join('\n')}`
    : '';
  const digestLines = buildMethodSituationDigest('qizheng-range', data, question);
  const digestBlock = digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '';
  const text = [header, digestBlock, diffSummary, meanings, classics, ...texts, renderPromptBlocks(sharedTailBlocks), `【问题】\n${question}`].filter(Boolean).join('\n\n');
  return { text };
}
export function buildQizhengRangePromptMeta(
  data: Data,
  timingModeOrInput?: FortuneTimingMode | { timingMode?: FortuneTimingMode },
  scope?: string,
): PromptMeta {
  const timingMode = typeof timingModeOrInput === 'string' ? timingModeOrInput : timingModeOrInput?.timingMode;
  const effectiveScope = scope ?? data.input.prompt?.scope;
  const resolvedTimingMode = resolveFortuneTimingMode(timingMode);
  const hasExplicitFlow = effectiveScope !== 'natal' && Boolean(data.input.flow || data.input.periodEvents || data.branches[0]?.first.flowing);
  const hasBuiltInTiming = effectiveScope !== 'natal' && resolvedTimingMode !== 'natal';
  return {
    uncertainTime: true,
    hasExactCrossBalance: false,
    isPaginated: Boolean(data.range.nextCursor !== null || !data.range.complete),
    hasTiming: hasExplicitFlow || hasBuiltInTiming,
  };
}
export async function qizhengRange(input: Input, context?: RuntimeContext, options?: FortuneTimingOptions) {
  const data = await calculateRange(input, context);
  checkRemoteRangeMetricCount(data.branches, context);
  return {
    data,
    summary: { title: '七政四余出生范围', lines: [`本页 ${data.range.endIndex - data.range.startIndex}/${data.range.totalSeconds} 秒`, `本页分支：${data.branches.length}`, data.range.nextCursor === null ? '已到末页' : `下一页：${data.range.nextCursor}`] },
    prompt: renderQizhengRange(data, input.question, input.prompt, input.currentTime, options?.timingMode),
    promptMeta: buildQizhengRangePromptMeta(data, options?.timingMode, input.prompt?.scope),
  };
}

export async function promptForSavedQizhengRange(data: unknown, input: Input, question: string, options?: Input['prompt'], context?: RuntimeContext, referenceTime?: string, timingMode?: FortuneTimingMode) {
  const saved = data as Partial<Data> | null;
  const savedRange = saved?.range;
  const branches = saved?.branches;
  const mismatch = () => snapshotTampered('七政出生范围结果与输入不一致。');
  const start = parseWholeSecondIso(input.range.start), end = parseWholeSecondIso(input.range.end);
  const duration = (end - start) / 1000;
  const cursor = savedRange?.merged === true ? 0 : input.range.cursor ?? 0;
  const pageEnd = savedRange?.merged === true ? duration : Math.min(duration, cursor + (input.range.pageSize ?? (input.periodEvents ? 1 : 30)));
  if (!savedRange || !Number.isSafeInteger(duration) || duration < 1 || duration > 7200
    || savedRange.startUtc !== new Date(start).toISOString() || savedRange.endUtc !== new Date(end).toISOString()
    || savedRange.startIndex !== cursor || savedRange.endIndex !== pageEnd
    || !Array.isArray(branches) || !branches.length) throw mismatch();
  const birth = input.birth;
  const zone = birth.timeZoneId ? { timeZoneId: birth.timeZoneId } : { timezone: birthTimezoneMinutes(birth.timezone!) / 60 };
  const readOffset = (timestamp: number) => resolveOffsetAtInstant(timestamp, zone);
  const correctedClocks = new Map<number, Awaited<ReturnType<typeof correctBirthClock>>>();
  const verifyPeriodNatal = input.periodEvents && input.flow?.kind === 'year';
  const natalPositions = new Map<number, Array<{ name: string; longitude: number }>>();
  const resolvedOptions = resolveQizhengOptions(input.options);
  let nextIndex = cursor;
  for (const branch of branches) {
    if (!branch || branch.startIndex !== nextIndex || !Number.isSafeInteger(branch.endIndex)
      || branch.endIndex <= nextIndex || branch.endIndex > pageEnd) throw mismatch();
    for (const [chart, index] of [[branch.first, branch.startIndex], [branch.last, branch.endIndex - 1]] as const) {
      const basis = chart?.basis, timestamp = start + index * 1000;
      if (basis?.utcTimestamp !== timestamp || basis.utcDateTime !== new Date(timestamp).toISOString()
        || basis.timeZoneId !== (birth.timeZoneId ?? null) || basis.latitude !== birth.latitude || basis.longitude !== birth.longitude) throw mismatch();
      const offset = readOffset(timestamp);
      const timezone = normalizeChinaHistoricalDstOffset(birth.timeZoneId, readOffset(timestamp));
      const civilClock = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
      if (basis.timezone !== timezone
        || basis.localDateTime !== formatCivilDateTime(civilClock)) throw mismatch();
      // Check every branch endpoint before any annual scan can load an ephemeris shard.
      if (verifyPeriodNatal) {
        let positions = natalPositions.get(timestamp);
        if (!positions) {
          positions = positionsAt(timestamp, resolvedOptions).map(({ name, longitude }) => ({ name, longitude }));
          natalPositions.set(timestamp, positions);
        }
        const stars = Array.isArray(chart.stars) && chart.stars.map((star) => star && { name: star.name, longitude: star.longitude });
        if (!sameJsonValue(stars, positions, 1e-9)) throw mismatch();
      }
      if (birth.timeStandard !== 'true-solar') {
        if (basis.trueSolarCorrection !== null || !sameJsonValue(basis.palaceClock, civilClock)) throw mismatch();
        continue;
      }
      let corrected = correctedClocks.get(timestamp);
      if (!corrected) {
        corrected = await correctBirthClock({ ...birth, second: birth.second ?? 0 }, { utcTimestamp: timestamp, timezone });
        correctedClocks.set(timestamp, corrected);
      }
      const matchesClock = (clock: typeof corrected) => sameJsonValue(basis.trueSolarCorrection, clock.correction, 1e-9)
        && sameJsonValue(basis.palaceClock, getCivilDateTimeAtFixedOffset(new Date(clock.timestamp), timezone));
      if (!matchesClock(corrected)) throw mismatch();
    }
    nextIndex = branch.endIndex;
  }
  if (nextIndex !== pageEnd) throw mismatch();

  const expected = savedRange?.merged === true
    ? (await (await import('../core/qizheng-range-client')).collectQizhengRange(input, (page) => calculateRange(page, context))).data
    : await calculateRange(input, context);
  if (!sameJsonValue(data, expected, 1e-9)) throw mismatch();
  return { ...renderQizhengRange(expected, question, options, referenceTime, timingMode), promptMeta: buildQizhengRangePromptMeta(expected, timingMode, options?.scope) };
}
