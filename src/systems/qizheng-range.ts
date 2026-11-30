import type { RuntimeContext } from '../runtime-context';
import { parseWholeSecondIso } from '../whole-second-iso';
import type { z } from 'zod';
import type { qizhengRangeInput } from '../schema';
import { splitPromptQuestion } from '../prompt-question';
import { sameJsonValue } from '../json-value';
import { resolveBirthClock } from './birth-time';
import { createTimezoneOffsetReader, getCivilDateTimeAtFixedOffset } from './huangji/civil-time';
import { calculateQizhengData, renderQizhengData, toLegacyQizhengChart } from './qizheng';
import { formatClassicExcerpts, selectQizhengClassics } from './classics';
import { createSolarIlluminationCalculator } from './astronomy/solar-illumination';
import { createQizhengMoonPhaseCalculator } from './qizheng/moon-phase';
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
  return JSON.stringify({
    localDate: chart.basis.localDateTime.slice(0, 10), timezone: chart.basis.timezone, timeBranchIndex: chart.basis.timeBranchIndex,
    mingGong: chart.mingGong, shenGong: chart.shenGong, mingZhu: chart.mingZhu, twelvePalaces: chart.twelvePalaces,
    stars: discreteStars(chart.stars), aspects: discreteAspects(chart.aspects),
    shensha: chart.shensha, enNan: chart.enNan,
    moonPhase: { eightPhaseName: chart.moonPhase.eightPhaseName, waxing: chart.moonPhase.waxing, previous: chart.moonPhase.previous.name, current: chart.moonPhase.current?.name ?? null, next: chart.moonPhase.next.name },
    illumination: { daylight: chart.illumination.daylight, sunriseSunset: chart.illumination.sunriseSunset.status, civilTwilight: chart.illumination.civilTwilight.status, nauticalTwilight: chart.illumination.nauticalTwilight.status, astronomicalTwilight: chart.illumination.astronomicalTwilight.status },
    flowing: chart.flowing ? { time: chart.flowing.time, stars: discreteStars(chart.flowing.stars), transits: discreteAspects(chart.flowing.transits),
      period: chart.flowing.period ? { mode: chart.flowing.period.mode, startUtcMs: chart.flowing.period.startUtcMs, endUtcMs: chart.flowing.period.endUtcMs, movingStars: chart.flowing.period.movingStars, natalStars: chart.flowing.period.natalStars, aspectTypes: chart.flowing.period.aspectTypes, identities: qizhengPeriodEventOccurrences(chart.flowing.period.events).map((item) => item.identity).sort() } : null } : null,
    timeLords: chart.timeLords,
  });
}
export function qizhengRangeSamples(chart: Chart): Array<[string, number, number?]> {
  return [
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
  const start = parseWholeSecondIso(input.range.start), end = parseWholeSecondIso(input.range.end), duration = (end - start) / 1000;
  if (!Number.isInteger(duration) || duration < 1 || duration > 7200) throw new Error('七政出生范围必须为 1 至 7200 秒的半开区间。');
  const clock = { ...input.birth, second: input.birth.second ?? 0, ...(input.birth.timeStandard === 'true-solar' ? {} : { longitude: undefined }) };
  if (resolveBirthClock(clock).utcTimestamp !== start) throw new Error('出生钟表时间必须与范围起点表示同一瞬时。');
  const cursor = input.range.cursor ?? 0, pageEnd = Math.min(duration, cursor + (input.range.pageSize ?? (input.periodEvents ? 1 : 30)));
  if (cursor >= duration) throw new Error('范围游标超出待计算的秒数。');
  const readOffset = input.birth.timeZoneId ? createTimezoneOffsetReader(input.birth.timeZoneId) : () => input.birth.timezone!;
  const lastLocal = getCivilDateTimeAtFixedOffset(new Date(end - 1000), readOffset(end - 1000));
  if (lastLocal.year < 1900 || lastLocal.year > 2200) throw new Error('七政出生范围必须完全位于当地 1900 至 2200 年。');
  if (input.gender && input.flow) {
    const flow = resolveFlowTime(input.flow, input.birth);
    if (flow.timestamp < end - 1000 || flow.flowYear < lastLocal.year) throw new Error('行限的流曜时刻不得早于出生时刻；出生范围的所有候选均须满足。');
  }
  const branches: Branch[] = [];
  const context = { qizhengPeriodData: runtime?.qizhengPeriodData, solarIllumination: createSolarIlluminationCalculator(), moonPhase: createQizhengMoonPhaseCalculator(),
    ...(input.flow && pageEnd - cursor > 1 ? { flowSky: new Map() } : {}) };
  for (let index = cursor; index < pageEnd; index++) {
    const timestamp = start + index * 1000, timezone = readOffset(timestamp);
    const local = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
    if (local.year < 1900 || local.year > 2200) throw new Error('七政出生范围必须完全位于当地 1900 至 2200 年。');
    const birth = { ...input.birth, ...local, timezone };
    const chart = await calculateQizhengData({ birth, gender: input.gender, flow: input.flow, periodEvents: input.periodEvents, options: input.options, prompt: input.prompt }, context);
    const key = qizhengRangeFingerprint(chart), last = branches.at(-1);
    if (last?.fingerprint === key) { last.endIndex = index + 1; last.last = chart; addMetrics(last.metrics, chart); }
    else { const metrics: Record<string, Metric> = {}; addMetrics(metrics, chart); branches.push({ startIndex: index, endIndex: index + 1, fingerprint: key, first: chart, last: chart, metrics }); }
  }
  return { input: { birth: input.birth, range: input.range, ...(input.gender ? { gender: input.gender } : {}), ...(input.flow ? { flow: input.flow } : {}), ...(input.periodEvents !== undefined ? { periodEvents: input.periodEvents } : {}), ...(input.options ? { options: input.options } : {}), ...(input.prompt ? { prompt: input.prompt } : {}) },
    range: { startUtc: new Date(start).toISOString(), endUtc: new Date(end).toISOString(), totalSeconds: duration, startIndex: cursor, endIndex: pageEnd, nextCursor: pageEnd < duration ? pageEnd : null, complete: cursor === 0 && pageEnd === duration, endExclusive: true as const }, branches,
    limitation: `逐秒采样仅覆盖本页；相邻页指纹相同的边界分支属于同一连续分支。连续指标为采样最小最大值；圆周指标相对分支首值展开，可能超出 0–360。${input.periodEvents ? '周期事件仅覆盖结果列出的星曜与相位；时间范围为出生采样所得最小值和最大值。' : '流曜仅为指定瞬时，未扫描周期事件。'}` };
}
type RangePage = Awaited<ReturnType<typeof calculateRange>>;
export type QizhengRangeData = RangePage & { range: RangePage['range'] & { merged?: true } };
type Data = QizhengRangeData;
export function renderQizhengRange(data: Data, question: string, options?: Input['prompt']) {
  const header = `【七政四余出生时间范围】\nUTC ${data.range.startUtc} 至 ${data.range.endUtc}（不含终点），共 ${data.range.totalSeconds} 秒；${data.range.complete ? '已覆盖整个区间。' : `本页覆盖第 ${data.range.startIndex} 至 ${data.range.endIndex - 1} 秒。${data.range.nextCursor === null ? '没有下一页。' : `下一页 cursor=${data.range.nextCursor}；本页不能代表完整区间。`}`}\n${data.limitation}`;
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

    const rendered = renderQizhengData(branch.first, question, branchOptions).text;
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
  return { data, summary: { title: '七政四余出生范围', lines: [`本页 ${data.range.endIndex - data.range.startIndex}/${data.range.totalSeconds} 秒`, `本页分支：${data.branches.length}`, data.range.nextCursor === null ? '已到末页' : `下一页：${data.range.nextCursor}`] }, prompt: renderQizhengRange(data, input.question, input.prompt) };
}
export async function promptForSavedQizhengRange(data: unknown, input: Input, question: string, options?: Input['prompt'], context?: RuntimeContext) {
  const savedRange = (data as Partial<QizhengRangeData> | undefined)?.range;
  const expected = savedRange?.merged === true
    ? (await (await import('../qizheng-range-client')).collectQizhengRange(input, (page) => calculateRange(page, context))).data
    : await calculateRange(input, context);
  const firstSaved = (data as Partial<QizhengRangeData> | undefined)?.branches?.[0]?.first as Record<string, unknown> | undefined;
  const isLegacy = Boolean(firstSaved && typeof firstSaved === 'object' && !('tenStemTransforms' in firstSaved) && !('patterns' in firstSaved));
  const comparable = isLegacy
    ? {
        ...expected,
        branches: expected.branches.map((branch) => {
          const first = toLegacyQizhengChart(branch.first);
          const last = toLegacyQizhengChart(branch.last);
          return { ...branch, fingerprint: qizhengRangeFingerprint(first as Chart), first, last };
        }),
      }
    : expected;
  if (!sameJsonValue(data, comparable, 1e-9)) throw new Error('七政出生范围结果与输入不一致。');
  return renderQizhengRange(expected, question, options);
}
