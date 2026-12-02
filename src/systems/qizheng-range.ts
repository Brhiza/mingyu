import { canReplayChinaHistoricalDst, verifyWithCompatPlan } from '../reprompt/compat-runner';
import type { RuntimeContext } from '../runtime-context';
import { checkRemoteRangeMetricCount } from '../worker-budget';
import { parseWholeSecondIso } from '../whole-second-iso';
import type { z } from 'zod';
import type { qizhengRangeInput } from '../schema';
import { splitPromptQuestion } from '../prompt-question';
import { sameJsonValue } from '../json-value';
import { birthSolarDateLineDays, birthTimezoneMinutes, correctBirthClock, legacyUnwrappedBirthClock, resolveBirthClock } from './birth-time';
import { civilDateTimeToUtcTimestamp, createTimezoneOffsetReader, formatCivilDateTime, getCivilDateTimeAtFixedOffset } from './huangji/civil-time';
import { calculateQizhengData, renderQizhengData, toLegacyQizhengChart, toBaselineQizhengChart, toPreDignityQizhengChart } from './qizheng';
import { formatClassicExcerpts, selectQizhengClassics } from './classics';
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
export function qizhengRangeFingerprint(chart: Chart, legacyFacts = false) {
  const limits = chart.timeLords, major = limits?.currentMajorLimit;
  return JSON.stringify({
    localDate: chart.basis.localDateTime.slice(0, 10), timezone: chart.basis.timezone, timeBranchIndex: chart.basis.timeBranchIndex, ...(!legacyFacts && chart.basis.civilTimezone !== undefined ? { civilTimezone: chart.basis.civilTimezone } : {}),
    mingGong: chart.mingGong, shenGong: chart.shenGong, mingZhu: chart.mingZhu, twelvePalaces: chart.twelvePalaces,
    ...(!legacyFacts ? { mingDu: { xiu: chart.mingDu.xiu, duZhu: chart.mingDu.duZhu },
      tenStemTransforms: chart.tenStemTransforms, patterns: chart.patterns } : {}),
    stars: discreteStars(chart.stars), aspects: discreteAspects(chart.aspects),
    shensha: chart.shensha, enNan: chart.enNan,
    moonPhase: { eightPhaseName: chart.moonPhase.eightPhaseName, waxing: chart.moonPhase.waxing, previous: chart.moonPhase.previous.name, current: chart.moonPhase.current?.name ?? null, next: chart.moonPhase.next.name },
    illumination: { daylight: chart.illumination.daylight, sunriseSunset: chart.illumination.sunriseSunset.status, civilTwilight: chart.illumination.civilTwilight.status, nauticalTwilight: chart.illumination.nauticalTwilight.status, astronomicalTwilight: chart.illumination.astronomicalTwilight.status },
    flowing: chart.flowing ? { time: chart.flowing.time, stars: discreteStars(chart.flowing.stars), transits: discreteAspects(chart.flowing.transits),
      period: chart.flowing.period ? { mode: chart.flowing.period.mode, startUtcMs: chart.flowing.period.startUtcMs, endUtcMs: chart.flowing.period.endUtcMs, movingStars: chart.flowing.period.movingStars, natalStars: chart.flowing.period.natalStars, aspectTypes: chart.flowing.period.aspectTypes, identities: qizhengPeriodEventOccurrences(chart.flowing.period.events).map((item) => item.identity).sort() } : null } : null,
    timeLords: legacyFacts ? limits : limits ? {
      gender: limits.gender, model: limits.model, nominalAge: limits.nominalAge, annualGanZhi: limits.annualGanZhi,
      annualPalace: limits.annualPalace, currentMinorLimit: limits.currentMinorLimit, lichunMinorLimit: limits.lichunMinorLimit,
      standardPalace: limits.dongweiStandard?.activeLimit.palace, childLimitEndNominalAge: limits.childLimitEndNominalAge,
      major: major ? { palace: major.palace, cycleNumber: major.cycleNumber, limitXiu: major.limitXiu, limitDuZhu: major.limitDuZhu } : null,
    } : null,
  });
}
export function qizhengRangeSamples(chart: Chart, legacyFacts = false): Array<[string, number, number?]> {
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
    ...(!legacyFacts ? metrics : []),
    ...chart.stars.flatMap((star): Array<[string, number, number?]> => [[`stars.${star.name}.longitude`, star.longitude, 360], [`stars.${star.name}.xiuDegree`, star.xiuDegree]]),
    ...chart.aspects.flatMap((aspect): Array<[string, number, number?]> => [[`aspects.${aspect.star1}.${aspect.star2}.${aspect.type}.actualAngle`, aspect.actualAngle], [`aspects.${aspect.star1}.${aspect.star2}.${aspect.type}.orb`, aspect.orb]]),
    ...(chart.flowing?.stars.flatMap((star): Array<[string, number, number?]> => [[`flowing.stars.${star.name}.longitude`, star.longitude, 360], [`flowing.stars.${star.name}.xiuDegree`, star.xiuDegree]]) ?? []),
    ...(chart.flowing?.transits.flatMap((aspect): Array<[string, number, number?]> => [[`flowing.transits.${aspect.star1}.${aspect.star2}.${aspect.type}.actualAngle`, aspect.actualAngle], [`flowing.transits.${aspect.star1}.${aspect.star2}.${aspect.type}.orb`, aspect.orb], [`flowing.transits.${aspect.star1}.${aspect.star2}.${aspect.type}.orbRatio`, aspect.orbRatio]]) ?? []),
    ...(chart.flowing?.period ? qizhengPeriodEventOccurrences(chart.flowing.period.events).map(({ identity, event }): [string, number] => [`period.events.${identity}.utcTimestamp`, event.utcTimestamp]) : []),
    ['sun.geometricAltitudeDegrees', chart.illumination.sun.geometricAltitudeDegrees], ['sun.azimuthDegrees', chart.illumination.sun.azimuthDegrees, 360],
    ['moon.phaseAngleDegrees', chart.moonPhase.phaseAngleDegrees, 360], ['moon.illuminationFraction', chart.moonPhase.illuminationFraction], ['moon.approximateMoonAgeDays', chart.moonPhase.approximateMoonAgeDays],
  ];
}
function addMetrics(metrics: Record<string, Metric>, chart: Chart, legacyFacts: boolean) {
  for (const [key, value, period] of qizhengRangeSamples(chart, legacyFacts)) {
    const existing = metrics[key];
    if (!existing) { metrics[key] = { first: value, last: value, min: value, max: value, ...(period ? { circularPeriod: period } : {}) }; continue; }
    const adjusted = period ? value + Math.round((existing.last - value) / period) * period : value;
    existing.last = adjusted; existing.min = Math.min(existing.min, adjusted); existing.max = Math.max(existing.max, adjusted);
  }
}
async function calculateRange(input: Input, runtime?: RuntimeContext, verification?: {
  legacyFacts?: boolean;
  legacyAsiaShanghaiDst?: boolean;
  legacyDayWindow?: boolean;
}) {
  const { legacyFacts = false, legacyAsiaShanghaiDst, legacyDayWindow } = verification ?? {};
  const start = parseWholeSecondIso(input.range.start), end = parseWholeSecondIso(input.range.end), duration = (end - start) / 1000;
  if (!Number.isInteger(duration) || duration < 1 || duration > 7200) throw new Error('七政出生范围必须为 1 至 7200 秒的半开区间。');
  const clock = { ...input.birth, second: input.birth.second ?? 0, ...(input.birth.timeStandard === 'true-solar' ? {} : { longitude: undefined }) };
  if (resolveBirthClock(clock).utcTimestamp !== start) throw new Error('出生钟表时间必须与范围起点表示同一瞬时。');
  const cursor = input.range.cursor ?? 0, pageEnd = Math.min(duration, cursor + (input.range.pageSize ?? (input.periodEvents ? 1 : 30)));
  if (cursor >= duration) throw new Error('范围游标超出待计算的秒数。');
  const readOffset = input.birth.timeZoneId ? createTimezoneOffsetReader(input.birth.timeZoneId) : () => input.birth.timezone!;
  const lastLocal = getCivilDateTimeAtFixedOffset(new Date(end - 1000), readOffset(end - 1000));
  if (lastLocal.year < 1900 || lastLocal.year > 2200) throw new Error('七政出生范围必须完全位于当地 1900 至 2200 年。');
  const resolvedFlowTime = input.flow ? resolveFlowTime(input.flow, input.birth) : undefined;
  if (input.gender && resolvedFlowTime && (resolvedFlowTime.timestamp < end - 1000 || resolvedFlowTime.flowYear < lastLocal.year)) {
    throw new Error('行限的流曜时刻不得早于出生时刻；出生范围的所有候选均须满足。');
  }
  const branches: Branch[] = [];
  const context = { qizhengPeriodData: runtime?.qizhengPeriodData, solarIllumination: createSolarIlluminationCalculator(), moonPhase: createQizhengMoonPhaseCalculator(), resolvedFlowTime,
    ...(input.flow && pageEnd - cursor > 1 ? { flowSky: new Map() } : {}) };
  for (let index = cursor; index < pageEnd; index++) {
    const timestamp = start + index * 1000, timezone = readOffset(timestamp);
    const local = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
    if (local.year < 1900 || local.year > 2200) throw new Error('七政出生范围必须完全位于当地 1900 至 2200 年。');
    const birth = { ...input.birth, ...local, timezone };
    const chart = await calculateQizhengData({ birth, gender: input.gender, flow: input.flow, periodEvents: input.periodEvents, options: input.options, prompt: input.prompt },
      context, { resolvedInstant: { timestamp, civilTimezone: timezone }, legacyAsiaShanghaiDst, legacyDayWindow });
    const key = qizhengRangeFingerprint(chart, legacyFacts), last = branches.at(-1);
    if (last?.fingerprint === key) { last.endIndex = index + 1; last.last = chart; addMetrics(last.metrics, chart, legacyFacts); }
    else { const metrics: Record<string, Metric> = {}; addMetrics(metrics, chart, legacyFacts); branches.push({ startIndex: index, endIndex: index + 1, fingerprint: key, first: chart, last: chart, metrics }); }
  }
  return { input: { birth: input.birth, range: input.range, ...(input.gender ? { gender: input.gender } : {}), ...(input.flow ? { flow: input.flow } : {}), ...(input.periodEvents !== undefined ? { periodEvents: input.periodEvents } : {}), ...(input.options ? { options: input.options } : {}), ...(input.prompt ? { prompt: input.prompt } : {}) },
    range: { startUtc: new Date(start).toISOString(), endUtc: new Date(end).toISOString(), totalSeconds: duration, startIndex: cursor, endIndex: pageEnd, nextCursor: pageEnd < duration ? pageEnd : null, complete: cursor === 0 && pageEnd === duration, endExclusive: true as const }, branches,
    limitation: `逐秒采样仅覆盖本页；相邻页指纹相同的边界分支属于同一连续分支。连续指标为采样最小最大值；圆周指标相对分支首值展开，可能超出 0–360。${input.periodEvents ? '周期事件仅覆盖结果列出的星曜与相位；时间范围为出生采样所得最小值和最大值。' : '流曜仅为指定瞬时，未扫描周期事件。'}` };
}
type RangePage = Awaited<ReturnType<typeof calculateRange>>;
export type QizhengRangeData = RangePage & { range: RangePage['range'] & { merged?: true } };
type Data = QizhengRangeData;
export function renderQizhengRange(data: Data, question: string, options?: Input['prompt'], referenceTime?: string) {
  const { timeZoneId, timezone } = data.input.birth;
  const zone = timeZoneId ?? `UTC${timezone! >= 0 ? '+' : ''}${timezone}`;
  const header = `【七政四余出生时间范围】\nUTC ${data.range.startUtc} 至 ${data.range.endUtc}（不含终点），共 ${data.range.totalSeconds} 秒；${data.range.complete ? '已覆盖整个区间。' : `本页覆盖第 ${data.range.startIndex} 至 ${data.range.endIndex - 1} 秒。${data.range.nextCursor === null ? '没有下一页。' : `下一页 cursor=${data.range.nextCursor}；本页不能代表完整区间。`}`}\n出生时区：${zone}。\n${data.limitation}`;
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
  const TAIL_HEADERS = new Set(['【主题与任务】', '【限制】']);
  const SKIP_BRANCH_HEADERS = new Set(['【局势要点】']);
  const splitSections = (raw: string) =>
    raw.split(/\n{2,}(?=【[^】\n]+】)/u).map((block) => {
      const m = /^(【[^】\n]+】)/u.exec(block.trim());
      return { header: m?.[1] ?? '', block: block.trim() };
    });

  let sharedTailBlocks: string[] = [];
  let baseSectionsByHeader = new Map<string, string>();
  const seenBranchHeaders = new Set<string>();

  const dedupeHeaderInBlock = (block: string, branchIndex: number): string => {
    const m = /^【([^】\n]+)】/u.exec(block);
    if (!m) return block;
    const fullHeader = m[0];
    if (!seenBranchHeaders.has(fullHeader)) {
      seenBranchHeaders.add(fullHeader);
      return block;
    }
    return `【分支 ${branchIndex + 1} · ${m[1]}】${block.slice(fullHeader.length)}`;
  };

  const texts = data.branches.map((branch, index) => {
    const events = chosen?.scope === 'natal' ? [] : qizhengPeriodEventOccurrences(branch.first.flowing?.period?.events ?? []);
    const selected = chosen?.eventDetail === 'full' ? events : events.slice(0, 20);
    const rangeRaw = selected.length ? `【周期事件出生范围】\n共 ${events.length} 项，列出 ${selected.length} 项；事件时刻为分支内出生秒采样的最小至最大 UTC。\n${selected.map(({ identity, event }) => {
      const metric = branch.metrics[`period.events.${identity}.utcTimestamp`], occurrence = Number(identity.slice(identity.lastIndexOf('#') + 1)) + 1;
      return `${event.kind} ${event.movingStar}${event.targetStar ? ` → ${event.targetStar}` : ''}${event.aspectType ? ` ${event.aspectType}` : ''}${event.aspectDirection ? ` ${event.aspectDirection}` : ''}${event.stationDirection ? ` ${event.stationDirection}` : ''}${event.signBranch ? ` ${event.signBranch}宫${event.palace ?? ''}` : ''}（同类第${occurrence}次）：${new Date(metric.min).toISOString()} 至 ${new Date(metric.max).toISOString()}`;
    }).join('\n')}` : '';
    const ranges = rangeRaw ? `\n\n${dedupeHeaderInBlock(rangeRaw, index)}` : '';

    const rendered = renderQizhengData(branch.first, question, branchOptions, false, referenceTime).text;
    const parts = splitSections(splitPromptQuestion(rendered).body);
    const bodyParts = parts.filter((p) => !TAIL_HEADERS.has(p.header) && !SKIP_BRANCH_HEADERS.has(p.header));
    if (index === 0) {
      sharedTailBlocks = parts.filter((p) => TAIL_HEADERS.has(p.header)).map((p) => p.block);
      baseSectionsByHeader = new Map(bodyParts.map((p) => [p.header, p.block]));
      const dedupedBody = bodyParts.map((p) => dedupeHeaderInBlock(p.block, index));
      return `【${data.range.complete ? '区间' : '本页'}分支 1】\n第 ${branch.startIndex} 至 ${branch.endIndex - 1} 秒；以下仅为该分支首秒盘面，连续指标范围见结构化结果。\n\n${dedupedBody.join('\n\n')}${ranges}`;
    }

    const normalizeNumericMicroDiff = (s: string) =>
      s.replace(/\d+(?:\.\d+)?°/g, '°').replace(/\s+/g, ' ').trim();

    const sameHeaders: string[] = [];
    const diffBlocks: string[] = [];
    for (const part of bodyParts) {
      const baseBlock = part.header ? baseSectionsByHeader.get(part.header) : undefined;
      if (part.header && baseBlock) {
        if (baseBlock === part.block) {
          sameHeaders.push(part.header.slice(1, -1));
          continue;
        }
        // 【吊照】仅黄经夹角/偏差秒级微动、星曜相位与紧密度完全一致时折叠去重
        if (part.header === '【吊照】' && normalizeNumericMicroDiff(baseBlock) === normalizeNumericMicroDiff(part.block)) {
          sameHeaders.push('吊照（仅度数微动）');
          continue;
        }
        // 【十一星】仅列宿宫/庙旺/顺逆发生变化的星曜，其余星曜折叠
        if (part.header === '【十一星】') {
          const baseLines = baseBlock.split('\n').slice(1);
          const curLines = part.block.split('\n').slice(1);
          const changed = curLines.filter((line, i) => normalizeNumericMicroDiff(line) !== normalizeNumericMicroDiff(baseLines[i] ?? ''));
          if (changed.length === 0) {
            sameHeaders.push('十一星（仅黄经微动）');
          } else {
            diffBlocks.push(dedupeHeaderInBlock(`【十一星（仅列变化项）】\n${changed.join('\n')}\n其余 ${curLines.length - changed.length} 颗星曜宿宫与分支 1 一致（仅黄经微动）。`, index));
          }
          continue;
        }
        // 【七政四余本命】逐行对比，折叠与分支 1 完全相同的行
        if (part.header === '【七政四余本命】') {
          const baseLineSet = new Set(baseBlock.split('\n').slice(1));
          const changedLines = part.block.split('\n').slice(1).filter((line) => !baseLineSet.has(line));
          if (changedLines.length > 0 && changedLines.length < part.block.split('\n').length - 1) {
            diffBlocks.push(dedupeHeaderInBlock(`【七政四余本命（与分支 1 差异项）】\n${changedLines.join('\n')}`, index));
            continue;
          }
        }
      }
      diffBlocks.push(dedupeHeaderInBlock(part.block, index));
    }
    const sameNote = sameHeaders.length
      ? `与分支 1 完全相同的段落（略去重复）：${sameHeaders.join('、')}。`
      : '';
    const detailBody = [sameNote, ...diffBlocks].filter(Boolean).join('\n\n');
    return `【${data.range.complete ? '区间' : '本页'}分支 ${index + 1}】\n第 ${branch.startIndex} 至 ${branch.endIndex - 1} 秒；以下仅为该分支首秒盘面（与分支 1 相同项已折叠），连续指标范围见结构化结果。\n\n${detailBody}${ranges}`;
  });
  const diffSummary = data.branches.length > 1
    ? `【分支差异速览】\n${data.branches.map((branch, idx) => {
        const f = branch.first;
        const moon = f.stars.find((s) => s.name === '月亮');
        return `分支 ${idx + 1}（第 ${branch.startIndex}–${branch.endIndex - 1} 秒）：命宫${f.mingGong}、身宫${f.shenGong}、命主${f.mingZhu}、度主${f.mingDu.duZhu}${moon ? `、月亮在${moon.signBranch}宫${moon.palace}` : ''}`;
      }).join('\n')}`
    : '';
  const digestLines = buildMethodSituationDigest('qizheng-range', data, question);
  const digestBlock = digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '';
  const text = [header, digestBlock, diffSummary, meanings, classics, ...texts, ...sharedTailBlocks, `【问题】\n${question}`].filter(Boolean).join('\n\n');
  return { text };
}
export async function qizhengRange(input: Input, context?: RuntimeContext) {
  const data = await calculateRange(input, context);
  checkRemoteRangeMetricCount(data.branches, context);
  return { data, summary: { title: '七政四余出生范围', lines: [`本页 ${data.range.endIndex - data.range.startIndex}/${data.range.totalSeconds} 秒`, `本页分支：${data.branches.length}`, data.range.nextCursor === null ? '已到末页' : `下一页：${data.range.nextCursor}`] }, prompt: renderQizhengRange(data, input.question, input.prompt, input.currentTime) };
}
export async function promptForSavedQizhengRange(data: unknown, input: Input, question: string, options?: Input['prompt'], context?: RuntimeContext, referenceTime?: string) {
  const saved = data as Partial<Data> | null;
  const savedRange = saved?.range;
  const branches = saved?.branches;
  const mismatch = () => new Error('七政出生范围结果与输入不一致。');
  const start = parseWholeSecondIso(input.range.start), end = parseWholeSecondIso(input.range.end);
  const duration = (end - start) / 1000;
  const cursor = savedRange?.merged === true ? 0 : input.range.cursor ?? 0;
  const pageEnd = savedRange?.merged === true ? duration : Math.min(duration, cursor + (input.range.pageSize ?? (input.periodEvents ? 1 : 30)));
  if (!savedRange || !Number.isSafeInteger(duration) || duration < 1 || duration > 7200
    || savedRange.startUtc !== new Date(start).toISOString() || savedRange.endUtc !== new Date(end).toISOString()
    || savedRange.startIndex !== cursor || savedRange.endIndex !== pageEnd
    || !Array.isArray(branches) || !branches.length) throw mismatch();
  const birth = input.birth;
  const readOffset = birth.timeZoneId ? createTimezoneOffsetReader(birth.timeZoneId) : () => birthTimezoneMinutes(birth.timezone!) / 60;
  const correctedClocks = new Map<number, Awaited<ReturnType<typeof correctBirthClock>>>();
  const verifyPeriodNatal = input.periodEvents && input.flow?.kind === 'year';
  const natalPositions = new Map<number, Array<{ name: string; longitude: number }>>();
  const resolvedOptions = resolveQizhengOptions(input.options);
  let legacyAsiaShanghaiDst: boolean | undefined, legacyUnwrappedClock: boolean | undefined;
  let nextIndex = cursor;
  for (const branch of branches) {
    if (!branch || branch.startIndex !== nextIndex || !Number.isSafeInteger(branch.endIndex)
      || branch.endIndex <= nextIndex || branch.endIndex > pageEnd) throw mismatch();
    for (const [chart, index] of [[branch.first, branch.startIndex], [branch.last, branch.endIndex - 1]] as const) {
      const basis = chart?.basis, timestamp = start + index * 1000;
      if (basis?.utcTimestamp !== timestamp || basis.utcDateTime !== new Date(timestamp).toISOString()
        || basis.timeZoneId !== (birth.timeZoneId ?? null) || basis.latitude !== birth.latitude || basis.longitude !== birth.longitude) throw mismatch();
      const offset = readOffset(timestamp);
      const historicalDst = offset === 9 && canReplayChinaHistoricalDst(birth.timeZoneId);
      const timezone = historicalDst && basis.timezone !== 9 ? 8 : offset;
      const civilClock = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
      if (basis.timezone !== timezone
        || basis.localDateTime !== formatCivilDateTime(civilClock)) throw mismatch();
      if (historicalDst) {
        const legacy = timezone === 9;
        if (legacyAsiaShanghaiDst !== undefined && legacyAsiaShanghaiDst !== legacy) throw mismatch();
        legacyAsiaShanghaiDst = legacy;
      }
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
      const canonical = matchesClock(corrected);
      if (!canonical && (!corrected.dateLineDays || !matchesClock(legacyUnwrappedBirthClock(corrected)))) throw mismatch();
      if (corrected.dateLineDays) {
        const legacy = !canonical;
        if (legacyUnwrappedClock !== undefined && legacyUnwrappedClock !== legacy) throw mismatch();
        legacyUnwrappedClock = legacy;
      }
    }
    nextIndex = branch.endIndex;
  }
  if (nextIndex !== pageEnd) throw mismatch();

  const expected = savedRange?.merged === true
    ? (await (await import('../qizheng-range-client')).collectQizhengRange(input, (page) => calculateRange(page, context))).data
    : await calculateRange(input, context);
  const unwrapped = (chart: Chart): Chart => {
    const { basis } = chart, correction = basis.trueSolarCorrection;
    if (!correction) return chart;
    const dateLineDays = birthSolarDateLineDays(correction.longitude, basis.timezone);
    if (!dateLineDays) return chart;
    const timestamp = civilDateTimeToUtcTimestamp(basis.palaceClock, basis.timezone);
    const legacy = legacyUnwrappedBirthClock({ timestamp, correction, dateLineDays });
    const palaceClock = getCivilDateTimeAtFixedOffset(new Date(legacy.timestamp), basis.timezone);
    return { ...chart, basis: { ...basis, palaceClock, trueSolarCorrection: legacy.correction ?? null } };
  };
  // A whole-day shift preserves the hour branch and every range fingerprint and metric.
  const projectClock = (candidate: Data): Data => legacyUnwrappedClock ? { ...candidate, branches: candidate.branches.map((branch) =>
    ({ ...branch, first: unwrapped(branch.first), last: unwrapped(branch.last) })) } : candidate;
  const projected = projectClock(expected);
  if (sameJsonValue(data, projected, 1e-9) || matchesSavedRange(data, projected)) return renderQizhengRange(expected, question, options, referenceTime);
  const { branches: _savedBranches, ...metadata } = saved;
  const { branches: _expectedBranches, ...expectedMetadata } = expected;
  if (branches[0]?.metrics) {
    const legacyFacts = !Object.hasOwn(branches[0].metrics, 'mingDu.longitude');
    if (!sameJsonValue(metadata, expectedMetadata, 1e-9) || !branches.every((branch) => {
      try {
        return sameJsonValue(JSON.parse(branch.fingerprint), JSON.parse(qizhengRangeFingerprint(branch.first, legacyFacts)), 1e-9);
      } catch {
        return false;
      }
    })) throw new Error('七政出生范围结果与输入不一致。');
    const legacyInput = savedRange?.merged === true
      ? { ...input, range: { ...input.range, cursor: 0, pageSize: expected.range.totalSeconds } }
      : input;
    const legacyDayWindow = branches.every((branch) => [branch?.first, branch?.last].every((chart) => {
        const window = chart?.illumination?.window;
        return window && !Object.hasOwn(window, 'intervals');
      }));
    const verified = await verifyWithCompatPlan(expected, false, () => [
      ...(legacyFacts || legacyAsiaShanghaiDst ? [{ legacyAsiaShanghaiDst }] : []),
      ...(legacyDayWindow ? [{ legacyDayWindow, legacyAsiaShanghaiDst }] : []),
    ], async (verification) => {
      try {
        const legacy = await calculateRange(legacyInput, context, { legacyFacts, ...verification });
        return matchesSavedRange(data, projectClock({ ...expected, branches: legacy.branches }), legacyFacts) ? expected : undefined;
      } catch {
        // A historical day-window calculation can fail across a skipped civil date.
        return undefined;
      }
    });
    if (verified) return renderQizhengRange(verified, question, options, referenceTime);
  }
  throw mismatch();
}

function matchesSavedRange(data: unknown, expected: Data, legacyFacts = false) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const { branches, ...metadata } = data as Partial<Data>;
  const { branches: expectedBranches, ...expectedMetadata } = expected;
  if (!sameJsonValue(metadata, expectedMetadata, 1e-9) || !Array.isArray(branches)
    || branches.length !== expectedBranches.length) return false;

  function matchesBranch(saved: Branch, expectedBranch: Branch, project?: (chart: Chart) => object) {
    if (!saved || typeof saved.fingerprint !== 'string') return false;
    const { fingerprint, ...facts } = saved;
    const first = project ? project(expectedBranch.first) : expectedBranch.first;
    const last = project ? project(expectedBranch.last) : expectedBranch.last;
    const { fingerprint: expectedFingerprint, ...expectedFacts } = expectedBranch;
    if (!sameJsonValue(facts, { ...expectedFacts, first, last }, 1e-9)) return false;
    try {
      const rebuilt = project ? qizhengRangeFingerprint(first as Chart, legacyFacts) : expectedFingerprint;
      return sameJsonValue(JSON.parse(fingerprint), JSON.parse(rebuilt), 1e-9);
    } catch {
      return false;
    }
  }

  return branches.every((branch, index) => matchesBranch(branch, expectedBranches[index]))
    || [toBaselineQizhengChart, toPreDignityQizhengChart, toLegacyQizhengChart].some((project) =>
      branches.every((branch, index) => matchesBranch(branch, expectedBranches[index], project)));
}
