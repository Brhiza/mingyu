import { formatDecadalCycleLines } from './bazi/fortune-compact';
import tables from './data/minglu-tables.json';
import rules from './data/minglu-copy.json';
import { bulletList, formatSections, indexBy, kvLines } from './shared/declarative';
import { birthTimezoneMinutes, isChinaHistoricalDstZone, lunarToCivilDate, resolveBirthClock, resolveChinaDstCandidateClock } from './birth-time';
import { QIZHENG_PALACE_RULERS, qizhengStarName } from './qizheng/tradition';
import { formatBaziZiweiTiming } from './bazi-ziwei-corroboration';
import type { z } from 'zod';
import { sameJsonValue } from '../core/json-value';
import { splitPromptQuestion } from '../prompt/prompt-question';
import type { RuntimeContext } from '../core/runtime-context';
import { includesMingluAsteroids, includesMingluSystem } from '../core/worker-budget';
import type { mingluInput } from '../schemas/birth';
import { getOppositeSeasonBranch } from './ganzhi-foundation';
import { astrolabeIndependent, renderAstrolabeIndependentData } from './astrolabe';
import { bazhai } from './bazhai';
import { BAZI_COMPACT_TIMING_HEADING, baziIndependent, renderBaziCompactTiming, selectBaziNatalClassics } from './bazi';
import { baziZiweiThemes } from './bazi-ziwei';
import { buildPatternRelations, formatPatternRelations } from './bazi/pattern-relations';
import { qizheng, renderQizhengData } from './qizheng';
import { describeQimenLifetimeTiming, qimenLifetime, renderQimenLifetime } from './qimen-lifetime';
import { isQimenLifetimeStageActive } from './qimen/lifetime/stages';
import { collectZiweiMajorStars, selectZiweiClassicsForPalaces, renderZiweiIndependentData, ziweiIndependent } from './ziwei';
import { getSolarTermPillarsAt } from './calendar';
import { UNIVERSAL_DEFAULTS } from './defaults';
import { resolveFortuneTimingMode, type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import { ensureClimateRulesLoaded } from './bazi/climate';
import {
  formatCorroborationSection,
  formatCrossSystemBalanceSection,
} from './bazi-ziwei-corroboration';
import { civilDateAtReference, createTimezoneOffsetReader, getCivilDateTimeAtFixedOffset, HOUR_MS, listCivilTimeCandidates, shiftUtcTimestampByTimezone } from './shared/civil-time';
import { evaluateHecanCorroborations, formatPairedCorroborationSection } from './hecan/corroboration';
import {
  extractCompactTimingLine,
  extractHumanDesignDepth,
  extractMayaDepth,
  extractQizhengDepth,
  extractSuyaoDepth,
  extractVedicDepth,
  joinHecanAnchors,
} from './hecan/evidence';
import type { HecanComputedEntry, HecanSystemId } from './hecan/meta';
import { selectMingluGlossary, type MingluGlossaryEntry } from './minglu-glossary';
import { buildMethodSituationDigest } from './situation-digest';
import { isVedicEphemerisYear } from './vedic/ephemeris-range';
import { dedupeExcerpts, formatClassicExcerpts, selectBazhaiClassics } from './classics/index';

type Input = z.infer<typeof mingluInput>;
export type MingluSource = Omit<Input, 'question' | 'currentTime' | 'prompt'>;

export const topicLabels: Record<NonNullable<NonNullable<Input['prompt']>['topic']>, string> = rules.topicLabels;

type ChapterId = keyof typeof rules.chapters;
type Chapter = { title: string; result: Extract<keyof MingluComputed, `${string}Result`>; summary: string; heading?: string; overview?: string };
const chapters = rules.chapters as Record<ChapterId, Chapter>;
const chapterIds = Object.keys(chapters) as ChapterId[];
type ChapterRenderer = (
  computed: MingluComputed, question: string, baziTimingQuestion: string, full: boolean,
) => string | undefined;

const chapterAdapters: Partial<Record<ChapterId, ChapterRenderer>> = {
  bazi: (c, _q, timingQuestion, full) => full && timingQuestion !== c.baziQuestion
    ? retimeMingluBazi(c, timingQuestion) : c.baziResult.prompt.text,
  astrolabe: ({ astrolabeResult: result, baziQuestion, subsystemSources, timingMode }, question, _timing, full) => {
    if (!result) return;
    const { currentTime: referenceTime } = subsystemSources;
    return full && question !== baziQuestion && referenceTime && !result.data.flow
      ? renderAstrolabeIndependentData(result.data, question, undefined, { referenceTime, timingMode }).text
      : result.prompt.text;
  },
  qizheng: ({ qizhengResult: result, baziQuestion, subsystemSources, timingMode }, question, _timing, full) => {
    if (!result) return;
    const { currentTime } = subsystemSources;
    return full && question !== baziQuestion && currentTime && !result.data.flowing
      ? renderQizhengData(result.data, question, undefined, currentTime, timingMode).text
      : result.prompt.text;
  },
};

const compactOmissions: Partial<Record<ChapterId, readonly string[]>> = tables.compactOmissions;

function buildSections(computed: MingluComputed, detailMode: 'compact' | 'full',
  baziTimingQuestion = computed.baziQuestion, question = computed.baziQuestion) {
  const full = detailMode === 'full';
  return chapterIds.flatMap((id) => {
    const chapter = chapters[id];
    const adapt = chapterAdapters[id];
    const result = computed[chapter.result];
    const text = adapt ? adapt(computed, question, baziTimingQuestion, full) : result?.prompt.text;
    if (text === undefined) return [];
    const blocks = splitPromptQuestion(text).body.split(/\n\n(?=【)/u).filter((block) =>
      !/^【(?:局势要点|任务|限制与任务|限制|问题)】/u.test(block)
      && !(id === 'bazhai' && /未提供住宅坐山|缺少住宅方向/u.test(block))
      && (full || !compactOmissions[id]?.some((heading) => block.startsWith(`【${heading}】`))));
    let markdown = (full ? blocks : blocks.slice(0, 4)).map((block) => {
      const heading = `【${chapter.heading}】`;
      return chapter.heading && block.startsWith(heading)
        ? `【${chapter.overview}】${block.slice(heading.length)}` : block;
    }).join('\n\n');
    if (id === 'bazi' && !full && computed.patternRelations && !markdown.includes('【格局组合与互制关系】')) {
      markdown += `\n\n【格局组合与互制关系】\n${formatPatternRelations(computed.patternRelations)}`;
    }
    return [{ id, title: chapter.title, markdown }];
  });
}

export function resolveLocalYear(isoWithOffset: string, timeZoneId?: string, offsetHours?: number): number {
  const ms = Date.parse(isoWithOffset);
  if (timeZoneId) {
    let formatter = localYearFormatters.get(timeZoneId);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timeZoneId, year: 'numeric' });
      if (localYearFormatters.size >= 32) localYearFormatters.delete(localYearFormatters.keys().next().value!);
      localYearFormatters.set(timeZoneId, formatter);
    }
    const parts = formatter.formatToParts(ms);
    const yr = parts.find((p) => p.type === 'year')?.value;
    if (yr) return Number(yr);
  }
  return new Date(ms + (offsetHours ?? 0) * 3600_000).getUTCFullYear();
}
const localYearFormatters = new Map<string, Intl.DateTimeFormat>();

const directions: Record<string, { include?: string; exclude?: string[]; includeAny?: string[] }> = rules.directionRules;
function dirMatchesWuxing(direction: string, wuxing: string): boolean {
  const rule = directions[wuxing];
  return Boolean(rule && (rule.includeAny?.some((name) => direction.includes(name))
    || (rule.include && direction.includes(rule.include) && !rule.exclude?.some((name) => direction.includes(name)))));
}

type MingluLifetimeResult = Awaited<ReturnType<typeof qimenLifetime>>;
const recentLifetimeCharts = new Map<string, {
  result: MingluLifetimeResult;
  captionKey: string | undefined;
  referenceTime: string;
}>();

function copyMingluComputed<T extends object>(snapshot: T): T {
  // These charts are plain records and arrays. Copy them without serializing
  // their strings, while preserving shared references and undefined fields.
  const copies = new Map<object, object>();
  let needsStructuredClone = false;
  const copy = (value: object): object => {
    const existing = copies.get(value);
    if (existing) return existing;
    if (Array.isArray(value)) {
      const target: unknown[] = value.slice();
      copies.set(value, target);
      for (let i = 0; i < target.length; i++) {
        const child = target[i];
        if (child && typeof child === 'object') target[i] = copy(child);
      }
      return target;
    }
    if (Object.getPrototypeOf(value) !== Object.prototype) {
      needsStructuredClone = true;
      return value;
    }
    const fields = value as Record<string, unknown>;
    const target = { ...fields };
    copies.set(value, target);
    for (const key in target) {
      const child = target[key];
      if (child && typeof child === 'object' && Object.hasOwn(target, key)) target[key] = copy(child);
    }
    return target;
  };
  const result = copy(snapshot) as T;
  return needsStructuredClone ? structuredClone(snapshot) : result;
}

async function mingluLifetime(
  input: Pick<Parameters<typeof qimenLifetime>[0], 'birth' | 'gender' | 'juMethod' | 'question'>,
  referenceTime: string, timingMode: FortuneTimingMode,
) {
  // The timing block depends on the local day and active stage. The opening
  // section also quotes the exact clock, which must be updated on every hit.
  const key = JSON.stringify([input.birth, input.gender, input.juMethod, timingMode]);
  const cached = recentLifetimeCharts.get(key);
  const captionKey = ({ basis, stages }: MingluLifetimeResult['data']) => {
    const instant = Date.parse(referenceTime);
    if (!Number.isFinite(instant)) return;
    const offset = basis.timeZoneId ? createTimezoneOffsetReader(basis.timeZoneId)(instant) : basis.timezone;
    const day = new Date(instant + offset * HOUR_MS).toISOString().slice(0, 10);
    return JSON.stringify([input.question, day, stages.find((stage) => isQimenLifetimeStageActive(stage, instant, day))?.stageIndex]);
  };
  if (cached) {
    const { result } = cached;
    const caption = captionKey(result.data);
    if (caption !== undefined && caption === cached.captionKey) {
      return { ...result, prompt: { text: result.prompt.text.replace(
        `提示词时间：${cached.referenceTime}。`, () => `提示词时间：${referenceTime}。`,
      ) } };
    }
    const prompt = renderQimenLifetime(result.data, input.question, undefined, referenceTime, timingMode);
    const updated = { ...result, prompt };
    recentLifetimeCharts.set(key, { result: updated, captionKey: caption, referenceTime });
    return updated;
  }
  const result = await qimenLifetime(input, referenceTime, { timingMode });
  remember(recentLifetimeCharts, key, { result, captionKey: captionKey(result.data), referenceTime }, 32);
  return result;
}

// Each chart key scopes its question captions to that timing mode.
const recentMingluCharts = new Map<string, MingluComputed>();
const recentMingluRenders = new WeakMap<MingluComputed, {
  optionsKey: string; prepared: ReturnType<typeof prepareMingluRender>;
}>();
const recentMingluFollowups = new WeakMap<MingluComputed, { key: string; text: string }>();
const climateCacheIds = new WeakMap<Awaited<ReturnType<typeof ensureClimateRulesLoaded>>, number>();
let nextClimateCacheId = 1;

function isFrozenDataset(value: unknown): boolean {
  return !value || typeof value !== 'object' ||
    (Object.isFrozen(value) && Object.values(value).every(isFrozenDataset));
}

function climateCacheId(rules: Awaited<ReturnType<typeof ensureClimateRulesLoaded>>) {
  let id = climateCacheIds.get(rules);
  if (id === undefined) {
    id = isFrozenDataset(rules) ? nextClimateCacheId++ : 0;
    climateCacheIds.set(rules, id);
  }
  return id;
}

type MingluZiweiResult = Awaited<ReturnType<typeof ziweiIndependent>>;
type MingluChart<T> = { chart: T; captions: Map<string, string> };
const rotatingChartLimit = 32;
type MingluBaziResult = Awaited<ReturnType<typeof baziIndependent>>;
type MingluBaziChart = {
  baziResult: MingluBaziResult;
  patternRelations?: ReturnType<typeof buildPatternRelations>;
  captionKey?: string;
};
const recentBaziCharts = new Map<string, MingluBaziChart>();
const recentZiweiCharts = new Map<string, MingluChart<MingluZiweiResult>>();
const recentZiweiHours = new Map<string, MingluZiweiResult>();
type MingluQizhengResult = Awaited<ReturnType<typeof qizheng>>;
const recentQizhengCharts = new Map<string, MingluChart<MingluQizhengResult>>();
type MingluAstrolabeResult = Awaited<ReturnType<typeof astrolabeIndependent>>;
const recentAstrolabeCharts = new Map<string, MingluChart<MingluAstrolabeResult>>();
const recentVedicCharts = new Map<string, Awaited<ReturnType<typeof import('./vedic')['vedic']>>>();
const recentSuyaoCharts = new Map<string, Awaited<ReturnType<typeof import('./suyao')['suyao']>>>();
const recentHumanDesignCharts = new Map<string, Awaited<ReturnType<typeof import('./human-design')['humanDesign']>>>();
const recentMayaCharts = new Map<string, Awaited<ReturnType<typeof import('./maya')['maya']>>>();
const recentBazhaiCharts = new Map<string, ReturnType<typeof bazhai>>();

function remember<K, V>(cache: Map<K, V>, key: K, value: V, limit: number) {
  if (cache.size >= limit) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
}

async function reuseMingluChart<T extends object>(cache: Map<string, T>, key: string, calculate: () => T | Promise<T>, limit = 16) {
  const cached = cache.get(key);
  if (cached) return cached;
  const result = await calculate();
  remember(cache, key, result, limit);
  return result;
}

function reuseTimedChart<T extends object>(cache: Map<string, T>, source: unknown, anchor: unknown,
  calculate: () => T | Promise<T>, limit?: number) {
  return anchor ? reuseMingluChart(cache, JSON.stringify([source, anchor]), calculate, limit) : calculate();
}

function rememberChart<T extends { prompt: { text: string } }>(cache: Map<string, MingluChart<T>>, key: string, chart: T, captionKey: string) {
  remember(cache, key, { chart, captions: new Map([[captionKey, chart.prompt.text]]) }, rotatingChartLimit);
}

function chartCaption<T>(entry: MingluChart<T>, captionKey: string, render: (chart: T) => { text: string }) {
  const cached = entry.captions.get(captionKey);
  if (cached !== undefined) return { text: cached };
  const prompt = render(entry.chart);
  remember(entry.captions, captionKey, prompt.text, 2);
  return prompt;
}

function mingluZiweiKey(source: Omit<Parameters<typeof ziweiIndependent>[0], 'question' | 'currentTime'>,
  currentTime: string, timingMode: FortuneTimingMode) {
  // A daily range can use the calculation clock as its anchor.
  return JSON.stringify([source, source.dailyRange && currentTime, timingMode]);
}

function explicitZiweiHourKey(source: Parameters<typeof mingluZiweiKey>[0], question: string, timingMode: FortuneTimingMode) {
  const { birth, referenceTime, dailyRange, includeTimeline, ...natal } = source;
  if (!referenceTime || dailyRange || includeTimeline || birth.applyChinaDst || birth.timeStandard === 'true-solar') return;
  const timestamp = Date.parse(referenceTime);
  if (!Number.isFinite(timestamp)) return;
  const zone = birth.timeZoneId?.trim();
  const offset = zone ? createTimezoneOffsetReader(zone)(timestamp) : birthTimezoneMinutes(birth.timezone ?? 8) / 60;
  const local = new Date(shiftUtcTimestampByTimezone(timestamp, offset));
  if (local.getUTCFullYear() < 1 || local.getUTCFullYear() > 2500) return;
  const iso = local.toISOString();
  const localDateTime = `${local.getUTCFullYear()}${iso.slice(4, -5)}`;
  // A civil hour and UTC offset fix both the civil and chart-clock dates and
  // time indices. Jie boundaries can still change the exact flow year/month.
  const solarTerms = (source.rules?.horoscopeDivide ?? UNIVERSAL_DEFAULTS.ziwei.horoscopeDivide) === 'exact'
    ? getSolarTermPillarsAt(timestamp) : undefined;
  const key = JSON.stringify([birth, natal, question, timingMode,
    iso.slice(0, 13), offset, solarTerms?.year, solarTerms?.month]);
  return { key, timestamp, localDateTime, referenceTime };
}

async function mingluZiwei(input: Parameters<typeof ziweiIndependent>[0], currentTime: string | undefined,
  timingMode: FortuneTimingMode) {
  if (!currentTime || !Number.isFinite(Date.parse(currentTime)) || input.birth.clock.kind !== 'exact') {
    return ziweiIndependent(input, currentTime, { timingMode });
  }
  // Ziwei uses its bundled calendar and rules, independently of the BaZi dataset loader.
  const { question, currentTime: _currentTime, ...source } = input;
  const key = mingluZiweiKey(source, currentTime, timingMode);
  const entry = recentZiweiCharts.get(key);
  if (entry) {
    const text = await ziweiCaption(entry, question, currentTime, timingMode);
    return { ...entry.chart, prompt: { text } };
  }
  const hour = explicitZiweiHourKey(source, question, timingMode);
  const hourly = hour && recentZiweiHours.get(hour.key);
  if (hour && hourly && !('unknown' in hourly.data) && hourly.data.reference
      && hour.timestamp >= Date.parse(hourly.data.basis.utcDateTime)) {
    const { reference } = hourly.data;
    const text = hourly.prompt.text.replace(
      `【运限】\n参考当地 ${reference.localDateTime}（`, () => `【运限】\n参考当地 ${hour.localDateTime}（`,
    );
    return { ...hourly, data: {
      ...hourly.data,
      input: { ...hourly.data.input, referenceTime: hour.referenceTime },
      reference: { ...reference, utcTimestamp: hour.timestamp, localDateTime: hour.localDateTime },
    }, prompt: { text } };
  }
  const result = await ziweiIndependent(input, currentTime, { timingMode });
  rememberChart(recentZiweiCharts, key, result, JSON.stringify([question, source.referenceTime ?? currentTime]));
  if (hour) remember(recentZiweiHours, hour.key, result, rotatingChartLimit);
  return result;
}

function mingluQizhengKey({ birth, flow, gender, options }: MingluQizhengResult['data']['input'], timingMode: FortuneTimingMode) {
  return JSON.stringify([birth, flow, gender, options, timingMode]);
}

const validReferenceClock = (clock?: string): clock is string => Boolean(clock && Number.isFinite(Date.parse(clock)));

const qizhengCaptionKey = ({ birth, flow }: MingluQizhengResult['data']['input'], question: string, currentTime: string) =>
  JSON.stringify([question, flow ?? civilDateAtReference(currentTime, birth, 8)]);
const astrolabeCaptionKey = (question: string, currentTime: string) => JSON.stringify([question, currentTime]);

async function readCaptionedChart<T extends { prompt: { text: string } }>(
  cache: Map<string, MingluChart<T>>, key: string, caption: string,
  calculate: () => Promise<T>, render: (chart: T) => { text: string }, currentTime?: string,
) {
  const entry = cache.get(key);
  if (entry) return { ...entry.chart, ...(currentTime ? { currentTime } : {}), prompt: chartCaption(entry, caption, render) };
  const chart = await calculate();
  rememberChart(cache, key, chart, caption);
  return chart;
}

function mingluQizhengCaption(chart: MingluQizhengResult, question: string, currentTime: string, timingMode: FortuneTimingMode) {
  const { input } = chart.data;
  const entry = recentQizhengCharts.get(mingluQizhengKey(input, timingMode));
  const render = (result: MingluQizhengResult) => renderQizhengData(result.data, question, undefined, currentTime, timingMode);
  return entry && validReferenceClock(currentTime) ? chartCaption(entry, qizhengCaptionKey(input, question, currentTime), render) : render(chart);
}

function mingluQizheng(input: Parameters<typeof qizheng>[0], context: RuntimeContext | undefined, timingMode: FortuneTimingMode) {
  const { question, currentTime } = input;
  const calculate = () => qizheng(input, context, { timingMode });
  if (!validReferenceClock(currentTime)) return calculate();
  // Minglu uses an instant flow and never loads period-event datasets.
  return readCaptionedChart(recentQizhengCharts, mingluQizhengKey(input, timingMode),
    qizhengCaptionKey(input, question, currentTime), calculate,
    ({ data }) => renderQizhengData(data, question, undefined, currentTime, timingMode));
}

function mingluAstrolabeKey({ birth, flow, options }: MingluAstrolabeResult['data']['input'], timingMode: FortuneTimingMode) {
  return JSON.stringify([birth, flow, options, timingMode]);
}

function mingluAstrolabeCaption(chart: MingluAstrolabeResult, question: string, timingMode: FortuneTimingMode) {
  const { currentTime, data: { input } } = chart;
  const entry = input.options?.includeAsteroids ? undefined : recentAstrolabeCharts.get(mingluAstrolabeKey(input, timingMode));
  const render = (result: MingluAstrolabeResult) =>
    renderAstrolabeIndependentData(result.data, question, undefined, { referenceTime: currentTime, timingMode });
  return entry && validReferenceClock(currentTime) ? chartCaption(entry, astrolabeCaptionKey(question, currentTime), render) : render(chart);
}

function mingluAstrolabe(input: Parameters<typeof astrolabeIndependent>[0], context: RuntimeContext | undefined, timingMode: FortuneTimingMode) {
  const { currentTime, question } = input;
  const calculate = () => astrolabeIndependent(input, context, { timingMode });
  if (!validReferenceClock(currentTime) || input.options?.includeAsteroids) return calculate();
  return readCaptionedChart(recentAstrolabeCharts, mingluAstrolabeKey(input, timingMode), astrolabeCaptionKey(question, currentTime), calculate,
    ({ data }) => renderAstrolabeIndependentData(data, question, undefined, { referenceTime: currentTime, timingMode }), currentTime);
}

const dayMs = 24 * HOUR_MS;

async function ziweiCaption(entry: MingluChart<MingluZiweiResult>, question: string, currentTime: string, timingMode: FortuneTimingMode) {
  const captionKey = JSON.stringify([question, entry.chart.data.input.referenceTime ?? currentTime]);
  const cached = entry.captions.get(captionKey);
  if (cached !== undefined) return cached;
  const { text } = await renderZiweiIndependentData(entry.chart.data, question, undefined, undefined, { timingMode }, currentTime);
  remember(entry.captions, captionKey, text, 2);
  return text;
}

async function renderMingluZiwei(result: MingluZiweiResult, question: string, currentTime: string, timingMode: FortuneTimingMode) {
  const key = mingluZiweiKey(result.data.input, currentTime, timingMode);
  const entry = recentZiweiCharts.get(key);
  // Only the privately computed chart can add a cached caption.
  const text = entry ? await ziweiCaption(entry, question, currentTime, timingMode)
    : (await renderZiweiIndependentData(result.data, question, undefined, undefined, { timingMode }, currentTime)).text;
  return { ...result, prompt: { text } };
}

export async function computeMinglu(
  source: MingluSource, question: string, context?: RuntimeContext, currentTime?: string,
  options: FortuneTimingOptions = {},
): Promise<MingluComputed> {
  return copyMingluComputed(await readMingluComputed(source, question, context, currentTime, options));
}

async function readMingluComputed(
  source: MingluSource, question: string, context?: RuntimeContext, currentTime?: string,
  options: FortuneTimingOptions = {},
): Promise<MingluComputed> {
  // Subsystem caches share their charts internally. Copy caller inputs before
  // a calculation can retain them, and copy snapshots at the public boundary.
  const timingMode = resolveFortuneTimingMode(options.timingMode);
  const loadDataset = context?.staticDataset;
  let datasetId: number | undefined = loadDataset ? undefined : 0;
  const calculate = () => calculateMinglu(copyMingluComputed(source), question, context, currentTime, timingMode, datasetId);
  if (!currentTime || (context?.asteroidData && includesMingluAsteroids(source))) {
    return calculate();
  }
  if (loadDataset) {
    // BaZi climate rules are the sole static dataset used by calculateMinglu.
    const rules = await ensureClimateRulesLoaded(loadDataset);
    datasetId = climateCacheId(rules);
    context = { ...context, staticDataset: (name) => name === 'bazi-climate-rules' ? Promise.resolve(rules) : loadDataset(name) };
    if (!datasetId) {
      datasetId = undefined;
      return calculate();
    }
  }
  const key = JSON.stringify([source, question, currentTime, timingMode, datasetId]);
  return reuseMingluChart(recentMingluCharts, key, calculate);
}

async function calculateMinglu(
  source: MingluSource,
  question: string,
  context: RuntimeContext | undefined,
  currentTime: string | undefined,
  timingMode: FortuneTimingMode,
  datasetId?: number,
) {
  const omitted: Array<{ system: string; reason: string }> = [];
  const { birth, gender, location, referenceTime, include } = source;
  const timingReference = referenceTime ?? currentTime;
  const baziInput = {
    question,
    birth,
    birthRange: source.birthRange,
    gender,
    referenceTime,
    timelineYear: source.timelineYear,
    rules: source.baziRules,
  };
  const { baziResult, patternRelations } = await mingluBazi(baziInput, context, currentTime, timingMode, datasetId);
  const baziChart = baziResult.data.chart;

  // A candidate can supply a range for BaZi and a midpoint clock for the other charts.
  const resolved = baziChart?.basis.precision === 'exact' ? baziChart.basis
    : birth?.clock?.kind === 'exact' ? resolveBirthClock({ ...birth, ...birth.clock })
      : undefined;
  // BaZi's true-solar clock may differ from the civil clock used for subcharts.
  const localTime = resolved && getCivilDateTimeAtFixedOffset(new Date(resolved.utcTimestamp), resolved.timezone);
  const solarYmd = localTime
    ? { year: localTime.year, month: localTime.month, day: localTime.day }
    : birth?.calendar === 'lunar'
      ? lunarToCivilDate(birth.year, birth.month, birth.day, birth.leapMonth)
      : birth && { year: birth.year, month: birth.month, day: birth.day };
  const usedChinaDstCorrection = resolved !== undefined && 'usedChinaDstCorrection' in resolved
    && resolved.usedChinaDstCorrection === true;
  const zone = birth?.timeZoneId && !(usedChinaDstCorrection && isChinaHistoricalDstZone(birth.timeZoneId))
    ? { timeZoneId: birth.timeZoneId }
    : {};
  const civilBirth = resolved && localTime && {
    ...localTime, timezone: resolved.timezone, ...zone,
  };
  const dateBirth = civilBirth ?? (solarYmd && {
    ...solarYmd, ...(birth?.timeZoneId ? zone : { timezone: birth?.timezone ?? 8 }),
  });
  const useTrueSolarTime = birth?.timeStandard === 'true-solar';
  const astronomicalBirth = civilBirth && location && {
    ...civilBirth,
    ...location,
    ...(useTrueSolarTime ? { useTrueSolarTime } : {}),
  };
  const chinaDstBasis = usedChinaDstCorrection && resolved
    ? { usedChinaDstCorrection: true as const, localDateTime: resolved.localDateTime }
    : undefined;

  const want = (id: Exclude<keyof NonNullable<Input['include']>, 'all'>) => includesMingluSystem(include, id);
  const missingExact = '需提供精确出生时刻。';
  const missingLocation = '需提供出生地经纬度。';
  const missingDay = '仅提供 birthRange，需补充单一出生日期。';
  const disabled = (id: 'ziwei' | 'astrolabe' | 'bazhai', system: string) =>
    includesMingluSystem(include, id) ? undefined : `调用方已关闭${system}。`;
  async function run<T>(system: string, reason: string | undefined, calculate: () => T): Promise<Awaited<T> | null> {
    if (reason) {
      omitted.push({ system, reason });
      return null;
    }
    return await calculate();
  }

  const solarYearOverflowReason = solarYmd && (solarYmd.year < 1900 || solarYmd.year > 2100)
    ? '农历转换后的公历年份超出 1900 至 2100 年支持范围。'
    : undefined;
  const vedicRefYear = timingReference ? new Date(timingReference).getUTCFullYear() : undefined;
  const vedicRefOverflowReason = vedicRefYear !== undefined && !isVedicEphemerisYear(vedicRefYear)
    ? '参考时间超出印占星历支持范围（1900–2100 年）。'
    : undefined;
  const astrolabeReason = disabled('astrolabe', '西洋星盘')
    ?? (!civilBirth ? '未提供精确时分秒出生资料，不以候选首秒或中点冒充确定本命盘。'
      : solarYearOverflowReason
        ? solarYearOverflowReason
        : !location ? '未提供出生地经纬度，无法计算西洋星盘宫位与四轴。'
          : birth?.timezone === undefined && !birth?.timeZoneId ? '未提供固定时区偏移或 IANA 时区，无法组装西洋星盘。'
            : undefined);
  const vedicSource = want('vedic') && !solarYearOverflowReason && !vedicRefOverflowReason && astronomicalBirth ? { question, birth: astronomicalBirth, referenceTime } : undefined;
  const historicalDst = usedChinaDstCorrection && birth?.applyChinaDst;
  const civilExactBirth = birth && resolved && localTime && (() => {
    const timezone = historicalDst ? 9 : birth.timezone;
    return {
      ...(usedChinaDstCorrection ? getCivilDateTimeAtFixedOffset(new Date(resolved.utcTimestamp), 9) : localTime),
      ...(timezone !== undefined ? { timezone } : {}),
      ...(birth.timeZoneId !== undefined ? { timeZoneId: birth.timeZoneId } : {}),
    };
  })();
  // Western profections use anniversaries in the original civil zone.
  const refUtcYear = referenceTime ? new Date(referenceTime).getUTCFullYear() : undefined;
  const astrolabeFlowInRange = refUtcYear === undefined || (refUtcYear >= 1900 && refUtcYear <= 2100);
  const astrolabeBirth = astronomicalBirth && civilExactBirth && usedChinaDstCorrection && birth?.timeZoneId
    ? { ...astronomicalBirth, ...civilExactBirth, timezone: 9 }
    : astronomicalBirth;
  if (!astrolabeReason && astrolabeBirth && referenceTime && !astrolabeFlowInRange) {
    omitted.push({ system: '西洋星盘流运', reason: '参考时间超出西洋星盘推运支持范围（1900–2100 年），仅保留本命盘。' });
  }
  const astrolabeSource = !astrolabeReason && astrolabeBirth
    ? { question, birth: astrolabeBirth, options: source.astroOptions,
        currentTime: astrolabeFlowInRange ? (referenceTime ?? currentTime) : currentTime,
        ...(referenceTime && astrolabeFlowInRange ? { flow: {
          reference: { kind: 'instant' as const, at: referenceTime },
          techniques: ['transit', 'solar-return', 'profection', 'firdaria'] as Array<'transit' | 'solar-return' | 'profection' | 'firdaria'>,
        } } : {}),
      }
    : undefined;
  // 日期型宿曜取当地正午以定位恒星真宿。当地正午无唯一瞬时时保留其他子盘。
  const suyaoNoonUnavailable = want('suyao') && !solarYearOverflowReason && !civilBirth && solarYmd && birth?.timeZoneId
    && listCivilTimeCandidates({ ...solarYmd, hour: 12, minute: 0, second: 0, timeZoneId: birth.timeZoneId }).length !== 1;
  const suyaoBirth = civilExactBirth ?? dateBirth;
  const suyaoSource = want('suyao') && !solarYearOverflowReason && !suyaoNoonUnavailable && suyaoBirth
    ? { question, person1: suyaoBirth } : undefined;
  // Qizheng resolves its palace clock and its civil solar day separately.
  let qizhengBirth: Omit<Parameters<typeof qizheng>[0]['birth'], 'latitude' | 'longitude'> | undefined = civilBirth;
  if (resolved && civilExactBirth) {
    if (birth?.applyChinaDst) {
      const timeZoneId = 'Asia/Shanghai';
      const timezone = createTimezoneOffsetReader(timeZoneId)(resolved.utcTimestamp);
      // Preserve the resolved instant even when the zone used a historical
      // offset other than UTC+8 or UTC+9.
      qizhengBirth = { ...getCivilDateTimeAtFixedOffset(new Date(resolved.utcTimestamp), timezone), timezone, timeZoneId };
    } else if (usedChinaDstCorrection) {
      qizhengBirth = { ...civilExactBirth, timeZoneId: birth?.timeZoneId };
    }
  }
  const qizhengSourceAt = (clock: NonNullable<typeof qizhengBirth>): Parameters<typeof qizheng>[0] => ({
    question, currentTime,
    birth: {
      ...clock, latitude: location!.latitude, longitude: location!.longitude,
      ...(birth?.timeStandard ? { timeStandard: birth.timeStandard } : {}),
    },
    options: source.qizhengOptions,
    ...(referenceTime
      ? { flow: { kind: 'instant', at: referenceTime }, ...(gender ? { gender } : {}) }
      : {}),
  });
  const humanDesignSource = want('humanDesign') && !solarYearOverflowReason && civilBirth ? {
    question,
    birth: {
      ...civilBirth,
      latitude: location?.latitude ?? 0,
      longitude: location?.longitude ?? birth?.longitude ?? 0,
      ...(location?.locationName ? { locationName: location.locationName } : {}),
      ...(useTrueSolarTime ? { useTrueSolarTime } : {}),
      coordinateAccuracy: location ? ('user-provided' as const) : ('unspecified' as const),
    },
  } : undefined;
  const mayaDateOnly = solarYmd && { ...solarYmd, timezone: birth?.timezone, timeZoneId: birth?.timeZoneId };
  const mayaSource = want('maya') && !solarYearOverflowReason && mayaDateOnly ? {
    question,
    person1: civilExactBirth ? {
      ...civilExactBirth,
      timezone: civilExactBirth.timezone ?? (birth?.timeZoneId ? undefined : resolved ? resolved.timezone : undefined),
    } : mayaDateOnly,
  } : undefined;

  const shichen = birth?.clock?.kind === 'shichen' ? birth.clock : undefined;
  const [
    ziweiResult, astrolabeResult, bazhaiResult, qizhengResult, qimenLifetimeResult,
    vedicResult, suyaoResult, humanDesignResult, mayaResult,
  ] = await Promise.all([
    run('紫微斗数', disabled('ziwei', '紫微斗数')
      ?? (!birth ? '仅提供 birthRange 时暂不直接组装紫微盘面，请改用 ziwei。' : !gender ? '未提供性别，无法排定紫微大限顺逆。' : undefined),
    () => mingluZiwei({ question, currentTime, birth: birth!, gender: gender!, referenceTime, rules: source.ziweiRules }, currentTime, timingMode)),
    run('西洋星盘', astrolabeReason,
    () => mingluAstrolabe(astrolabeSource!, context, timingMode)),
    run('八宅命卦', disabled('bazhai', '八宅命卦')
      ?? (!solarYmd ? '仅提供 birthRange 时不推断单一年份命卦。'
        : solarYearOverflowReason
          ? solarYearOverflowReason
          : !gender ? '未提供性别，无法计算八宅命卦。' : undefined),
    () => {
      const input: Parameters<typeof bazhai>[0] = {
        question,
        person: resolved && localTime
          ? {
              kind: 'birth',
              ...localTime,
              gender: gender!,
              clock: { hour: localTime.hour, minute: localTime.minute, second: localTime.second },
              timezone: resolved.timezone,
              ...zone,
            }
          : {
              kind: 'birth',
              ...solarYmd!,
              gender: gender!,
              ...(shichen ? { clock: shichen } : {}),
              ...(birth?.applyChinaDst ? { applyChinaDst: true } : {}),
              // A fixed offset can filter an IANA shichen, while a date uses the whole civil day.
              ...(birth?.timezone !== undefined && (!birth.timeZoneId || shichen)
                ? { timezone: birth.timezone } : {}),
              ...(birth?.timeZoneId ? { timeZoneId: birth.timeZoneId } : {}),
            },
        ...(source.house ? { house: source.house } : {}),
      };
      return reuseMingluChart(recentBazhaiCharts, JSON.stringify(input), () => bazhai(input), 32);
    }),
    want('qizheng') ? run('七政四余', !civilBirth ? missingExact : !location ? missingLocation : undefined,
      () => mingluQizheng(qizhengSourceAt(qizhengBirth!), context, timingMode)) : null,
    want('qimenLifetime') ? run('奇门终身局', !civilBirth ? missingExact : undefined,
      () => mingluLifetime({
        question,
        birth: {
          ...civilBirth!,
          ...(birth?.timeStandard ? { timeStandard: birth.timeStandard } : {}),
          ...(useTrueSolarTime ? { longitude: birth?.longitude } : {}),
        },
        ...(gender ? { gender } : {}),
        ...(source.qimenJuMethod ? { juMethod: source.qimenJuMethod } : {}),
      }, referenceTime ?? currentTime ?? '2026-01-01T00:00:00.000Z', timingMode)) : null,
    want('vedic') ? run('印度占星', !civilBirth ? missingExact : solarYearOverflowReason ?? vedicRefOverflowReason ?? (!location ? missingLocation : Math.abs(location.latitude) === 90 ? '地理极点无法确定完整印占命宫。' : undefined),
      async () => {
        const calculate = async () => (await import('./vedic')).vedic(vedicSource!, currentTime);
        return reuseTimedChart(recentVedicCharts, vedicSource, timingReference, calculate);
      }) : null,
    want('suyao') ? run('宿曜占星', !dateBirth ? missingDay : suyaoNoonUnavailable
      ? '出生时辰未知，且当地正午不存在或有多个瞬时，无法定位恒星真宿。' : solarYearOverflowReason,
      async () => {
        const calculate = async () => (await import('./suyao')).suyao(suyaoSource!, timingReference);
        // Suyao uses the consultation's local date, including historical offsets.
        const date = timingReference && civilDateAtReference(timingReference, suyaoSource!.person1, 8);
        return reuseTimedChart(recentSuyaoCharts, suyaoSource, date, calculate, 32);
      }) : null,
    want('humanDesign') ? run('人类图', !civilBirth ? missingExact
      : solarYearOverflowReason
      ?? (useTrueSolarTime && location?.longitude === undefined && birth?.longitude === undefined ? '真太阳时需提供出生地经度。' : undefined),
      async () => {
        const calculate = async () => (await import('./human-design')).humanDesign(humanDesignSource!, timingReference);
        return reuseTimedChart(recentHumanDesignCharts, humanDesignSource, timingReference, calculate);
      }) : null,
    want('maya') ? run('玛雅历', !solarYmd ? missingDay : solarYearOverflowReason,
      async () => {
        const calculate = async () => (await import('./maya')).maya(mayaSource!, timingReference);
        const date = timingReference && civilDateAtReference(timingReference, mayaSource!.person1);
        return reuseTimedChart(recentMayaCharts, mayaSource, date, calculate, 32);
      }) : null,
  ]);

  return {
    timingMode, chinaDstBasis, baziResult, baziQuestion: question, patternRelations, ziweiResult, bazhaiResult, qimenLifetimeResult, omitted,
    vedicResult, suyaoResult, humanDesignResult, mayaResult,
    subsystemSources: { timingReference, currentTime },
    astrolabeResult: astrolabeResult && {
      ...astrolabeResult, data: { ...astrolabeResult.data, basis: { ...astrolabeResult.data.basis, ...chinaDstBasis } },
    },
    qizhengResult: qizhengResult && {
      ...qizhengResult, data: { ...qizhengResult.data, basis: { ...qizhengResult.data.basis, ...chinaDstBasis } },
    },
  };
}

export type MingluComputed = Awaited<ReturnType<typeof calculateMinglu>>;

async function mingluBazi(input: Parameters<typeof baziIndependent>[0], context: RuntimeContext | undefined, currentTime: string | undefined,
  timingMode: FortuneTimingMode, datasetId?: number): Promise<MingluBaziChart> {
  const calculate = async () => {
    const baziResult = await baziIndependent(input, context, currentTime, { timingMode });
    return { baziResult, patternRelations: baziResult.data.chart ? buildPatternRelations(baziResult.data.chart) : undefined };
  };
  const timestamp = Date.parse(currentTime ?? '');
  if (datasetId === undefined || !Number.isFinite(timestamp) ||
    input.birth?.clock.kind !== 'exact' || input.birthRange || input.dailyRange) return calculate();
  const { referenceTime, ...natal } = input;
  const reference = referenceTime ? Date.parse(referenceTime) : NaN;
  const useReferenceHour = !!referenceTime && Number.isSafeInteger(reference) && reference % 1000 === 0;
  const key = JSON.stringify([natal, useReferenceHour ? Math.floor(reference / HOUR_MS) : referenceTime, datasetId, timingMode]);
  const civilDay = (chart: NonNullable<MingluBaziResult['data']['chart']>, instant: number) => {
    const { timeZoneId, timezone = 8 } = chart.basis;
    const offset = timeZoneId ? createTimezoneOffsetReader(timeZoneId)(instant)
      : chart.input?.applyChinaDst && resolveChinaDstCandidateClock(instant).usedChinaDstCorrection ? 9 : timezone;
    return Math.floor((instant + offset * HOUR_MS) / dayMs);
  };
  // Compact BaZi timing uses the native civil day, the Li Chun year and
  // the active decade. The chart and situation digest use the natal inputs.
  const captionKey = ({ chart, fortune, located }: MingluBaziResult['data']) => {
    if (!chart || !fortune || located) return;
    const cycle = fortune.cycles.findIndex(({ startTimestamp, endTimestamp }) => startTimestamp <= timestamp && timestamp < endTimestamp);
    return JSON.stringify([civilDay(chart, timestamp), getSolarTermPillarsAt(timestamp).solarTermYear, cycle]);
  };
  const cached = recentBaziCharts.get(key);
  if (cached) {
    const { baziResult, patternRelations } = cached;
    if (useReferenceHour) {
      const { data } = baziResult;
      const { chart, located, fortune } = data;
      if (!chart || !located) return calculate();
      const period = located.cycle ?? fortune?.childhood;
      const commander = located.monthCommander;
      // Within this Beijing hour, only the reference instant can change. A
      // decade transition or a Jie/commander boundary requires a fresh chart.
      if (period && period.startTimestamp <= reference && reference < period.endTimestamp
          && commander.startTimestamp <= reference && reference < commander.endTimestamp
          && civilDay(chart, reference) === civilDay(chart, located.timestamp)) {
        const text = baziResult.prompt.text.replace(
          `【指定时刻岁运】\n参考时刻 ${new Date(located.timestamp).toISOString()}；`,
          () => `【指定时刻岁运】\n参考时刻 ${new Date(reference).toISOString()}；`,
        );
        return { ...cached, baziResult: { ...baziResult, data: {
          ...data, input: { ...data.input, referenceTime }, located: { ...located, timestamp: reference },
        }, prompt: { text } } };
      }
      return calculate();
    }
    const caption = captionKey(baziResult.data);
    if (caption === cached.captionKey || !patternRelations) return cached;
    const timing = renderBaziCompactTiming(baziResult.data, patternRelations, input.question, currentTime, timingMode);
    const { questionSection } = splitPromptQuestion(baziResult.prompt.text);
    const prompt = { text: `${replaceMingluBaziTiming(baziResult, timing)}\n\n${questionSection}` };
    const updated = { baziResult: { ...baziResult, prompt }, patternRelations, captionKey: caption };
    recentBaziCharts.set(key, updated);
    return updated;
  }
  const result = await calculate();
  remember(recentBaziCharts, key, { ...result, captionKey: captionKey(result.baziResult.data) }, rotatingChartLimit);
  return result;
}

function mingluBaziTiming(computed: MingluComputed, question: string) {
  return computed.patternRelations
    ? renderBaziCompactTiming(computed.baziResult.data, computed.patternRelations, question, computed.subsystemSources.currentTime, computed.timingMode)
    : '';
}

function retimeMingluBazi(computed: MingluComputed, question: string) {
  return replaceMingluBaziTiming(computed.baziResult, mingluBaziTiming(computed, question));
}

function replaceMingluBaziTiming({ data: { fortune }, prompt }: MingluBaziResult, timing: string) {
  if (!fortune) return prompt.text;
  const blocks = splitPromptQuestion(prompt.text).body.split(/\n\n(?=【)/u);
  const index = blocks.findIndex((block) => block.startsWith('【大运】\n'));
  const priorTiming = blocks[index + 1]?.startsWith(`${BAZI_COMPACT_TIMING_HEADING}\n`);
  const heading = blocks[index].split('\n', 2).join('\n');
  if (timing) blocks[index] = heading;
  else if (priorTiming && fortune.cycles.length) {
    blocks[index] = [heading, ...formatDecadalCycleLines(fortune.cycles)].filter(Boolean).join('\n');
  }
  blocks.splice(index + 1, priorTiming ? 1 : 0, ...(timing ? [timing] : []));
  return blocks.join('\n\n');
}

async function withMingluQuestion(computed: MingluComputed, question: string, currentTime: string,
  timingMode = computed.timingMode) {
  const { baziResult, ziweiResult, astrolabeResult, qizhengResult, qimenLifetimeResult } = computed;
  const baziTiming = retimeMingluBazi({ ...computed, timingMode }, question);
  const ziwei = ziweiResult && await renderMingluZiwei(ziweiResult, question, currentTime, timingMode);
  return {
    ...computed,
    timingMode,
    baziQuestion: question,
    baziResult: { ...baziResult, prompt: { text: baziTiming } },
    ziweiResult: ziwei,
    astrolabeResult: astrolabeResult && { ...astrolabeResult, prompt: mingluAstrolabeCaption(astrolabeResult, question, timingMode) },
    qizhengResult: qizhengResult && { ...qizhengResult, prompt: mingluQizhengCaption(qizhengResult, question, currentTime, timingMode) },
    qimenLifetimeResult: qimenLifetimeResult && { ...qimenLifetimeResult, prompt: renderQimenLifetime(qimenLifetimeResult.data, question, undefined, computed.baziResult.data.input.referenceTime ?? currentTime, timingMode) },
  } satisfies MingluComputed;
}

export function extractMingluDepth(computed: MingluComputed) {
  return {
    qizheng: extractQizhengDepth(computed.qizhengResult?.data),
    vedic: extractVedicDepth(computed.vedicResult?.data),
    suyao: extractSuyaoDepth(computed.suyaoResult?.data),
    humanDesign: extractHumanDesignDepth(computed.humanDesignResult?.data),
    maya: extractMayaDepth(computed.mayaResult?.data),
  };
}

const emptyFocus = tables.emptyFocus;
const focusLabels = Object.entries(rules.focusLabels) as [keyof typeof rules.focusLabels, string][];
type SynthesisFocus = Partial<Record<keyof typeof emptyFocus, string | null>>;
const synthesisDimension = (id: string, label: string, focus: SynthesisFocus) =>
  ({ id, label, ...emptyFocus, ...focus });

export function buildCrossSynthesis(
  computed: MingluComputed,
  topic: NonNullable<NonNullable<Input['prompt']>['topic']>,
  depth: ReturnType<typeof extractMingluDepth>,
) {
  const baziChart = computed.baziResult.data.chart;
  const ziweiData = computed.ziweiResult?.data;
  const ziweiExact = ziweiData && !('unknown' in ziweiData) ? ziweiData : null;
  const astroData = computed.astrolabeResult?.data ?? null;
  const bazhaiData = computed.bazhaiResult?.data ?? null;
  const qizhengData = computed.qizhengResult?.data ?? null;
  const qimenData = computed.qimenLifetimeResult?.data ?? null;
  const vedicData = computed.vedicResult?.data;
  const suyaoData = computed.suyaoResult?.data.person1;
  const humanDesignData = computed.humanDesignResult?.data;
  const mayaData = computed.mayaResult?.data;

  const computedSystems: HecanSystemId[] = [];
  const computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {};
  for (const id of rules.corroborationSystems as HecanSystemId[]) {
    const result = computed[chapters[id].result];
    if (!result || !('input' in result.data)) continue;
    computedSystems.push(id);
    computedMap[id] = { systemId: id, payload: { ...result.data.input }, result };
  }
  const corroborations = evaluateHecanCorroborations({ computedSystems, computedMap });
  const timingFor = (id: HecanSystemId) => {
    const entry = computedMap[id];
    return entry ? extractCompactTimingLine(id, entry) : null;
  };
  const ziweiPalaces = indexBy(ziweiExact?.natal.palaces ?? [], (palace) => palace.name);
  const qizhengPalaceByName = indexBy(qizhengData?.twelvePalaces ?? [], (palace) => palace.palace);
  const qizhengStarByName = new Map([...(qizhengData?.stars ?? [])].reverse()
    .map((star) => [qizhengStarName(star.name), star]));
  const astroPoints = indexBy(astroData?.points ?? [], (point) => point.id);
  const astroAngles = indexBy(astroData?.angles ?? [], (angle) => angle.id);
  const ziweiMajorStars = (name: string, empty = '借对宫') =>
    ziweiPalaces.get(name)?.majorStars.map((star) => star.name).join('、') || empty;
  const qizhengPalaces = (names: readonly string[]) => qizhengData ? names.flatMap((name) => {
    const palace = qizhengPalaceByName.get(name);
    if (!palace) return [];
    const ruler = QIZHENG_PALACE_RULERS[palace.signBranch];
    const rulerStar = qizhengStarByName.get(qizhengStarName(ruler));
    const describe = (star: typeof qizhengData.stars[number]) => star.name + star.xiu + '宿' + star.xiuDegree.toFixed(2) + '°';
    const occupants = qizhengData.stars.filter((star) => star.palace === name).map(describe);
    return [name + '（' + palace.signBranch + '宫）主' + ruler
      + (rulerStar ? '落' + rulerStar.palace + '·' + describe(rulerStar) : '')
      + '，守宫' + (occupants.join('、') || '无曜')];
  }).join('；') : null;
  const astroFlow = astroData?.flow;
  const annual = astroFlow?.profection?.status === 'calculated' ? astroFlow.profection.annual : null;
  const solarReturn = astroFlow?.solarReturn?.status === 'calculated' ? astroFlow.solarReturn.previousUtcDateTime : null;
  const transit = astroFlow?.transit?.aspects[0];
  const baziTiming = timingFor('bazi');
  const timing = synthesisDimension('timing', rules.synthesisLabels['timing'], {
    baziFocus: baziTiming,
    ziweiFocus: timingFor('ziwei'),
    astrolabeFocus: joinHecanAnchors(
      annual && `年小限第${annual.house}宫${annual.signZh}·年主${annual.lordZh}`,
      solarReturn && `当前太阳返照 ${solarReturn}`,
      transit && `${transit.movingName}${transit.label}本命${transit.natalName}`,
    ) || null,
    qizhengFocus: depth.qizheng.limit || null,
    qimenFocus: qimenData ? describeQimenLifetimeTiming(qimenData, Date.parse(computed.subsystemSources.timingReference ?? '')) : null,
    vedicFocus: depth.vedic.transit ? timingFor('vedic') : null,
    suyaoFocus: depth.suyao.timing || null,
    humanDesignFocus: joinHecanAnchors(depth.humanDesign.returns, depth.humanDesign.transit) || null,
    mayaFocus: joinHecanAnchors(depth.maya.annual, depth.maya.castle) || null,
  });

  const topicDimension = topic === 'family' || topic === 'health' ? (() => {
    const theme = topic === 'family' ? baziZiweiThemes.find(({ id }) => id === 'family')! : baziZiweiThemes.find(({ id }) => id === 'wellbeing')!;
    const labels = tables.labels;
    const pillars = baziChart && theme.pillars.map((position) => {
      const { ganZhi, tenGod, hiddenStems } = baziChart.pillars[position];
      return `${labels[position]}柱${ganZhi}（${tenGod}；藏${hiddenStems.map(({ stem, tenGod }) => stem + tenGod).join('、')}）`;
    }).join('、');
    const ziweiFocus = ziweiExact && theme.palaces.map((name) => {
      const palace = ziweiPalaces.get(name);
      if (!palace) return '';
      const stars = palace.majorStars.map(({ name, brightness }) => name + (brightness ?? '')).join('、');
      return `${name}宫${palace.earthlyBranch}（${stars || '借对宫'}）`;
    }).filter(Boolean).join('、');
    return synthesisDimension(topic, topicLabels[topic], {
      baziFocus: baziChart && joinHecanAnchors(
        pillars,
        topic === 'health' ? `月令${baziChart.pillars.month.zhi}、日主${baziChart.strength.status}；调候取向${baziChart.climateDecision.referenceOrder.join('、') || '未列'}` : null,
      ),
      ziweiFocus,
      qizhengFocus: qizhengPalaces(topic === 'family' ? ['父母', '兄弟', '男女', '田宅'] : ['疾厄', '福德']),
    });
  })() : null;
  const hasTiming = (Object.keys(emptyFocus) as (keyof SynthesisFocus)[]).some((key) => timing[key]);
  const dimensions = [
    synthesisDimension('temperament', rules.synthesisLabels['temperament'], {
      baziFocus: baziChart
        ? `日主${baziChart.pillars.day.gan}${baziChart.pillars.day.stemElement}（旺衰${baziChart.strength.status}，格局${baziChart.patternOverview.pattern}，主用${baziChart.usefulGod.useful}）`
        : '出生时段未定（见各候选四柱与用神方向）',
      ziweiFocus: ziweiExact
        ? `命宫${ziweiExact.natal.soulBranch}（${ziweiMajorStars('命宫', '无主星')}）、身宫${ziweiExact.natal.bodyBranch}、${ziweiExact.natal.fiveElementsClass}`
        : null,
      astrolabeFocus: astroData
        ? `太阳${astroPoints.get('sun')?.sign ?? ''}、月亮${astroPoints.get('moon')?.sign ?? ''}、上升${astroAngles.get('asc')?.sign ?? ''}；四元素分布${astroData.distributions.elements.map((e) => `${e.label}${e.members.length}`).join('/')}`
        : null,
      qizhengFocus: qizhengData
        ? `命宫${qizhengPalaceByName.get('命宫')?.signBranch ?? ''}宫（命主${qizhengData.mingZhu}，度主${qizhengData.mingDu.duZhu}）`
        : null,
      qimenFocus: qimenData?.baseChart
        ? `${qimenData.baseChart.isYangDun ? '阳遁' : '阴遁'}${qimenData.baseChart.juShu}局（值符${qimenData.baseChart.zhiFu}、值使${qimenData.baseChart.zhiShi}）`
        : null,
      bazhaiFocus: bazhaiData
        ? `命卦${bazhaiData.mingPalaces.map((m) => `${m.gua}卦`).join(' / ')}`
        : null,
      vedicFocus: vedicData
        ? joinHecanAnchors(`恒星黄道上升${vedicData.lagna.signZh}、本命月宿${vedicData.dashas.birthMoonNakshatra.suyaoZh}`, depth.vedic.sav)
        : null,
      suyaoFocus: suyaoData
        ? `农历宿${suyaoData.lunarMansion.fullName}${suyaoData.clockProvided ? `、天文真宿${suyaoData.siderealMansion.fullName}` : ''}`
        : null,
      humanDesignFocus: humanDesignData
        ? `${humanDesignData.type.nameZh} · 策略${humanDesignData.type.strategyZh} · ${humanDesignData.authority.nameZh}`
        : null,
      mayaFocus: mayaData ? `Kin ${mayaData.kin} ${mayaData.fullName}` : null,
    }),
    synthesisDimension('career-wealth', rules.synthesisLabels['career-wealth'], {
      baziFocus: baziChart
        ? `月柱${baziChart.pillars.month.ganZhi}（${baziChart.pillars.month.tenGod}）、时柱${baziChart.pillars.hour.ganZhi}（${baziChart.pillars.hour.tenGod}）；喜用五行${baziChart.usefulGod.favorableWuxing.join('、') || '待定'}`
        : '需先确定出生时辰以核对时柱与最终用神落位',
      ziweiFocus: ziweiExact
        ? `官禄宫（${ziweiMajorStars('官禄')}）、财帛宫（${ziweiMajorStars('财帛')}）`
        : null,
      astrolabeFocus: astroData
        ? `天顶${astroAngles.get('mc')?.sign ?? ''}；第10宫星体：${astroData.points.filter((p) => p.house === 10).map((p) => p.name).join('、') || '无'}；第2宫星体：${astroData.points.filter((p) => p.house === 2).map((p) => p.name).join('、') || '无'}`
        : null,
      qizhengFocus: qizhengData ? joinHecanAnchors(qizhengPalaces(['官禄', '财帛']), depth.qizheng.patterns) : null,
      qimenFocus: qimenData?.stages ? `终身局分 ${qimenData.stages.length} 个阶段（详见奇门终身局分节）` : null,
      bazhaiFocus: bazhaiData
        ? `生气方：${bazhaiData.mingPalaces.map((m) => m.palaces.find((p) => p.label === '生气')?.direction ?? '').join('/')}；延年方：${bazhaiData.mingPalaces.map((m) => m.palaces.find((p) => p.label === '延年')?.direction ?? '').join('/')}`
        : null,
      vedicFocus: vedicData
        ? joinHecanAnchors(`灵魂星${vedicData.atmakaraka.zhName}（D1 第${vedicData.atmakaraka.houseD1}宫），参考达莎大运`, depth.vedic.career)
        : null,
      mayaFocus: mayaData ? `${mayaData.wavespell.nameZh}波符第${mayaData.wavespell.day}天` : null,
    }),
    synthesisDimension('relationships', rules.synthesisLabels['relationships'], {
      baziFocus: baziChart
        ? `日支夫妻宫${baziChart.pillars.day.zhi}（藏${baziChart.pillars.day.hiddenStems.map((h) => `${h.stem}${h.tenGod}`).join('、')}）`
        : `日支候选：${computed.baziResult.data.unknown?.possible.day.map((gz) => gz[1]).join('、') ?? '跨日界多候选'}`,
      ziweiFocus: ziweiExact
        ? `夫妻宫（${ziweiMajorStars('夫妻')}）、福德宫（${ziweiMajorStars('福德')}）`
        : null,
      astrolabeFocus: astroData
        ? `下降点${astroAngles.get('desc')?.sign ?? ''}；金星${astroPoints.get('venus')?.sign ?? ''}（第${astroPoints.get('venus')?.house ?? ''}宫）、第7宫星体：${astroData.points.filter((p) => p.house === 7).map((p) => p.name).join('、') || '无'}`
        : null,
      qizhengFocus: qizhengPalaces(['妻妾']),
      vedicFocus: vedicData ? joinHecanAnchors(`D9 上升${vedicData.lagna.d9SignZh}、金星${vedicData.grahas.venus.d9SignZh}`, depth.vedic.relationship, depth.vedic.dosha) : null,
      suyaoFocus: depth.suyao.natal || null,
      humanDesignFocus: humanDesignData
        ? `人生角色${humanDesignData.profile.code}、${humanDesignData.definition.nameZh}、${humanDesignData.definedChannels.length} 条通道`
        : null,
    }),
    ...(topicDimension ? [topicDimension] : []),
    ...(hasTiming ? [timing] : []),
  ];

  const directionConflicts: string[] = [];
  if (baziChart && bazhaiData) {
    const unfavorable = baziChart.usefulGod.unfavorableWuxing;
    const favorable = baziChart.usefulGod.favorableWuxing;
    for (const m of bazhaiData.mingPalaces) {
      const goodDirs = m.palaces.filter((p) => p.label === '生气' || p.label === '延年' || p.label === '天医');
      for (const p of goodDirs) {
        const hitUnfavorable = unfavorable.filter((el) => dirMatchesWuxing(p.direction, el));
        if (hitUnfavorable.length > 0) {
          directionConflicts.push(
            `八宅${m.gua}卦「${p.label}」吉方在${p.direction}，与八字忌神「${hitUnfavorable.join('、')}」方位重叠；权衡边界：八字定行业/材质/人事主线，八宅仅作宅内动静参考，宜优先选用与八字喜用（${favorable.join('、') || '中和'}）一致的其它吉方`,
          );
        }
      }
    }
  }

  return {
    topic,
    topicLabel: topicLabels[topic],
    dimensions,
    baziZiweiAlignment: corroborations.alignment ?? null,
    baziZiweiCorroboration: corroborations.baziZiwei ?? null,
    pairedCorroborations: corroborations.pairedCorroborations,
    directionConflicts,
    note: rules.synthesisNote,
  };
}

export const depthGlossary = rules.depthGlossary as { [K in keyof typeof rules.depthGlossary]: MingluGlossaryEntry };

export function collectMatchedGlossary(computed: MingluComputed, depth: ReturnType<typeof extractMingluDepth>) {
  const baziData = computed.baziResult.data;
  const dayStems = new Set<string>();
  const tenGods = new Set<string>();
  const shenshaNames = new Set<string>();
  let hasExternalPattern = Boolean(computed.patternRelations?.specialPatterns.length);
  for (const chart of baziData.chart ? [baziData.chart] : baziData.unknown?.segments ?? []) {
    dayStems.add(chart.pillars.day.gan);
    for (const item of chart.natalFacts.tenGodDistribution) {
      if (item.visible.length || item.hidden.length) tenGods.add(item.tenGod);
    }
    for (const item of chart.shensha.global) shenshaNames.add(item.name);
    for (const item of chart.shensha.entries) shenshaNames.add(item.name);
    hasExternalPattern ||= /从|专旺|化气|曲直/u.test(chart.patternOverview.pattern ?? '');
  }
  const ziweiData = computed.ziweiResult?.data;
  const ziweiStars = new Set<string>();
  if (ziweiData && 'unknown' in ziweiData) {
    for (const candidate of ziweiData.unknown.candidates) {
      for (const star of collectZiweiMajorStars(candidate.chart.natal.palaces)) ziweiStars.add(star);
      // These are the only major star names that selectMingluGlossary matches.
      if (ziweiStars.has('紫微') && ziweiStars.has('天府')) break;
    }
  } else if (ziweiData) {
    for (const star of collectZiweiMajorStars(ziweiData.natal.palaces)) ziweiStars.add(star);
  }
  const qizheng = computed.qizhengResult?.data;
  const qimen = computed.qimenLifetimeResult?.data;
  const glossaryChecks = {
    extraPalaces: baziData.chart?.extraPalaces, externalPattern: hasExternalPattern,
    unknownTime: baziData.input.birth?.clock.kind === 'unknown' && baziData.unknown,
    qizheng, timeLords: qizheng?.timeLords, qimen: qimen?.baseChart,
    yearStem: qimen?.personalMarkers.some((marker) => marker.markerType === 'yearStem'),
    vedic: computed.vedicResult, suyao: computed.suyaoResult,
    humanDesign: computed.humanDesignResult, maya: computed.mayaResult,
  };
  const additionalTerms = (Object.keys(glossaryChecks) as (keyof typeof glossaryChecks)[])
    .flatMap((key) => glossaryChecks[key] ? rules.additionalGlossary[key] : []);
  const base = selectMingluGlossary({
    dayStems: [...dayStems],
    tenGods: [...tenGods],
    shenshaNames: [...shenshaNames],
    ziweiStars: [...ziweiStars],
    hasZiwei: !!computed.ziweiResult,
    hasAstrolabe: !!computed.astrolabeResult,
    hasBazhai: !!computed.bazhaiResult,
    additionalTerms,
  });
  const advancedMatches = {
    qizhengPatterns: depth.qizheng.patterns,
    measuredLimit: depth.qizheng.limit,
    sav: depth.vedic.sav,
    gochara: depth.vedic.transit,
    dosha: depth.vedic.dosha,
    suyaoNatal: depth.suyao.natal,
    suyaoTiming: depth.suyao.timing,
    hdReturns: depth.humanDesign.returns,
    hdTransit: depth.humanDesign.transit,
    mayaAnnual: depth.maya.annual,
    mayaCastle: depth.maya.castle,
  };
  return [...base, ...(Object.keys(advancedMatches) as Array<keyof typeof advancedMatches>)
    .filter((key) => advancedMatches[key])
    .map((key) => depthGlossary[key])];
}

export function prepareMingluRender(
  source: MingluSource,
  computed: Awaited<ReturnType<typeof computeMinglu>>,
  question: string,
  options?: Input['prompt'],
  sections = buildSections(computed, options?.detailMode ?? 'compact', question, question),
) {
  const detailMode = options?.detailMode ?? 'compact';
  const topic = options?.topic ?? 'overview';
  // Full snapshot replay receives data separately from the envelope's original question.
  const savedTiming = detailMode === 'full' && computed.baziResult.data.fortune
    ? sections[0].markdown.split('\n\n').find((block) => block.startsWith(`${BAZI_COMPACT_TIMING_HEADING}\n`)) ?? ''
    : undefined;
  const baziTimingQuestion = savedTiming !== undefined && savedTiming !== mingluBaziTiming(computed, '') ? question : undefined;
  const omittedText = computed.omitted.map((item) => `- **${item.system}**：${item.reason}`).join('\n');
  const depth = extractMingluDepth(computed);
  const crossSynthesis = buildCrossSynthesis(computed, topic, depth);
  const matchedGlossary = collectMatchedGlossary(computed, depth);
  const markdown = [
    '# 命录综合资料',
    ...sections.map((section) => `## ${section.title}\n\n${section.markdown}`),
    ...(omittedText ? [`## 未计算项目与原因\n\n${omittedText}`] : []),
  ].join('\n\n');
  const southernHemisphereNote = source.location && source.location.latitude < 0
    ? (() => {
        const baziChart = computed.baziResult.data.chart;
        const monthBranch = baziChart?.pillars.month.zhi;
        const mirrorBranch = monthBranch ? getOppositeSeasonBranch(monthBranch) : null;
        return `出生地位于南半球（纬度 ${source.location.latitude}°）：八字主盘仍按全球统一节气（太阳黄经）起${monthBranch ? `${monthBranch}月` : '月令'}；若按南半球寒暖季节反推调候派参看，对应季节月令约为${mirrorBranch ? `${mirrorBranch}月` : '对冲六合节令'}，仅作流派对照附注。`;
      })()
    : undefined;
  const data = {
    input: source,
    ...(computed.timingMode !== 'auto' ? { timingMode: computed.timingMode } : {}),
    bazi: {
      ...computed.baziResult.data,
      ...(computed.patternRelations ? { specialPatterns: computed.patternRelations.specialPatterns } : {}),
    },
    ziwei: computed.ziweiResult?.data ?? null,
    astrolabe: computed.astrolabeResult?.data ?? null,
    bazhai: computed.bazhaiResult?.data ?? null,
    ...(computed.qizhengResult ? { qizheng: computed.qizhengResult.data } : {}),
    ...(computed.qimenLifetimeResult ? { qimenLifetime: computed.qimenLifetimeResult.data } : {}),
    vedic: computed.vedicResult?.data ?? null,
    suyao: computed.suyaoResult?.data ?? null,
    humanDesign: computed.humanDesignResult?.data ?? null,
    maya: computed.mayaResult?.data ?? null,
    omitted: computed.omitted,
    crossSynthesis,
    ...(southernHemisphereNote ? { southernHemisphereNote } : {}),
    matchedGlossary,
    sections,
    markdown,
    ...(baziTimingQuestion !== undefined ? { baziTimingQuestion } : {}),
  };
  const renderPrompt = () => {
    const { baziZiweiAlignment, baziZiweiCorroboration, directionConflicts } = crossSynthesis;
    const alignmentReason = baziZiweiAlignment?.kind === 'incompatible'
      ? `${baziZiweiAlignment.reason}（不可强行并盘互证）` : rules.unconfirmedAlignment;
    const boundaryNotes = [
      !baziZiweiCorroboration && computed.ziweiResult && `- 八字×紫微互证边界：${alignmentReason}`,
      sections.some(({ id }) => id !== 'bazi' && id !== 'ziwei') && rules.unpairedBoundary,
      computed.bazhaiResult && !source.house && rules.housingBoundary,
      ...directionConflicts.slice(0, 3).map((conflict) => `- 跨体系方位权衡提示：${conflict}。`),
    ].filter(Boolean);
    const timingCorroboration = crossSynthesis.baziZiweiCorroboration?.timing;
    const synthesisText = [
      `【跨体系同题合参对照（${crossSynthesis.topicLabel}）】`,
      ...(timingCorroboration ? [formatBaziZiweiTiming(timingCorroboration)] : []),
      ...crossSynthesis.dimensions.map((dim) => [
        `- **${dim.label}**：`,
        `  - 八字：${dim.baziFocus}`,
        ...bulletList(kvLines(focusLabels.map(([key, label]) => [label, dim[key]])), '  - '),
      ].join('\n')),
      ...(crossSynthesis.baziZiweiCorroboration
        ? [
            '【八字×紫微专用结构化互证（同确切出生时刻）】',
            formatCorroborationSection(crossSynthesis.baziZiweiCorroboration),
            formatCrossSystemBalanceSection(crossSynthesis.baziZiweiCorroboration),
          ]
        : []),
      ...(crossSynthesis.pairedCorroborations.length
        ? ['【同源互证】', ...crossSynthesis.pairedCorroborations.map(formatPairedCorroborationSection)]
        : []),
      ...boundaryNotes,
    ].join('\n');
    const glossaryText = detailMode === 'full' && matchedGlossary.length
      ? `【盘面命中核心术语释义（共 ${matchedGlossary.length} 条）】\n${matchedGlossary.map((g) => `- **${g.term}**（${g.category}）：${g.shortDesc}`).join('\n')}`
      : '';
    const classics = options?.includeClassics
      ? (() => {
          const baziData = computed.baziResult.data;
          const baziExcerpts = baziData.chart ? selectBaziNatalClassics(baziData.chart)
            : baziData.unknown?.segments.flatMap((segment) => selectBaziNatalClassics(segment, { isUnknownTime: true })) ?? [];
          const ziweiData = computed.ziweiResult?.data;
          const ziweiExcerpts = !ziweiData
            ? []
            : 'unknown' in ziweiData
              ? ziweiData.unknown.candidates.flatMap((c) =>
                  selectZiweiClassicsForPalaces(c.chart.natal.palaces, { isUnknownTime: true }),
                )
              : selectZiweiClassicsForPalaces(ziweiData.natal.palaces, { isUnknownTime: false });
          const bazhaiData = computed.bazhaiResult?.data;
          const bazhaiExcerpts = bazhaiData
            ? selectBazhaiClassics(
                bazhaiData.housePalaces.length
                  ? bazhaiData.housePalaces.flatMap((p) =>
                      p.starPalaces
                        .filter((x) => x.label === '生气' || x.label === '延年' || x.label === '绝命')
                        .map((x) => x.label),
                    )
                  : bazhaiData.mingPalaces.flatMap((p) =>
                      p.palaces.filter((x) => x.label === '生气' || x.label === '天医' || x.label === '绝命').map((x) => x.label),
                    ),
              )
            : [];
          return formatClassicExcerpts(
            dedupeExcerpts([...baziExcerpts, ...ziweiExcerpts, ...bazhaiExcerpts]),
            '典籍片段',
            { showEmptyNote: true },
          );
        })()
      : '';
    const digestLines = buildMethodSituationDigest('minglu', {
      bazi: computed.baziResult.data,
      ziwei: computed.ziweiResult?.data ?? null,
      astrolabe: computed.astrolabeResult?.data ?? null,
      baziZiweiCorroboration: crossSynthesis.baziZiweiCorroboration,
    }, question);
    const promptText = formatSections([
      { title: '命录综合资料（V2 聚合）', lines: [
        `${source.gender === 'male' ? '性别：乾造（男）；' : source.gender === 'female' ? '性别：坤造（女）；' : ''}主题：${topicLabels[topic]}；详略：${detailMode === 'full' ? '完整' : '精简'}。`,
      ] },
      { title: '局势要点', lines: digestLines },
      { title: '南半球节令对照说明', lines: [southernHemisphereNote] },
      { title: '出生时间校正', lines: [computed.chinaDstBasis &&
        `统一按中国历史夏令时回拨一小时，排盘钟表 ${computed.chinaDstBasis.localDateTime}。`] },
      { lines: [synthesisText] },
      ...sections.map(({ title, markdown }) => ({ lines: [`【${title}】\n${markdown}`] })),
      { title: '未计算项目与原因', lines: [omittedText] },
      { lines: [glossaryText] },
      { lines: [classics] },
      { title: '任务', lines: [
        `围绕「${topicLabels[topic]}」分开陈述各已计算体系的盘面依据、成立条件与资料缺口；未计算项目不得凭空补造。\n\n【问题】\n${question}`,
      ] },
    ]);
    return { text: promptText };
  };
  return { data, renderPrompt };
}

export function renderMingluPrompt(...args: Parameters<typeof prepareMingluRender>) {
  const { data, renderPrompt } = prepareMingluRender(...args);
  return { data, prompt: renderPrompt() };
}

export async function renderMingluFollowup(source: MingluSource, computed: MingluComputed,
  question: string, options: Input['prompt'], currentTime: string, timingMode?: FortuneTimingMode) {
  const followup = await withMingluQuestion(computed, question, currentTime, timingMode);
  return prepareMingluRender(source, followup, question, options).renderPrompt();
}

// Only internally computed snapshots use these caches. Public rendering
// helpers may receive mutable charts and therefore always render from them.
function preparePrivateMinglu(source: MingluSource, computed: MingluComputed, options?: MingluPromptOptions) {
  const optionsKey = JSON.stringify(options ?? null);
  const cached = recentMingluRenders.get(computed);
  if (cached?.optionsKey === optionsKey) return cached.prepared;
  const stableOptions = options && copyMingluComputed(options);
  const result = prepareMingluRender(copyMingluComputed(source), computed, computed.baziQuestion, stableOptions);
  let text: string | undefined;
  const prepared = { data: result.data, renderPrompt: () => ({ text: text ??= result.renderPrompt().text }) };
  recentMingluRenders.set(computed, { optionsKey, prepared });
  return prepared;
}

async function renderPrivateMingluFollowup(source: MingluSource, computed: MingluComputed, question: string,
  options: MingluPromptOptions, currentTime: string, timingMode: FortuneTimingMode) {
  const key = JSON.stringify([question, options, currentTime, timingMode]);
  const cached = recentMingluFollowups.get(computed);
  if (cached?.key === key) return { text: cached.text };
  const stableOptions = options && copyMingluComputed(options);
  const { text } = await renderMingluFollowup(copyMingluComputed(source), computed, question, stableOptions, currentTime, timingMode);
  recentMingluFollowups.set(computed, { key, text });
  return { text };
}

export async function prepareMingluReplay(source: MingluSource, {
  originalQuestion, savedOptions, question, options, currentTime, issuanceMode,
}: {
  originalQuestion: string; savedOptions: Input['prompt']; question: string; options: Input['prompt'];
  currentTime: string; issuanceMode: FortuneTimingMode;
}, context?: RuntimeContext) {
  const computed = await readMingluComputed(source, originalQuestion, context, currentTime, { timingMode: issuanceMode });
  const saved = preparePrivateMinglu(source, computed, savedOptions);
  return {
    data: copyMingluComputed(saved.data),
    render: async (renderOptions?: FortuneTimingOptions) => {
      const timingMode = resolveFortuneTimingMode(renderOptions?.timingMode);
      if (question !== originalQuestion || timingMode !== issuanceMode) {
        return renderPrivateMingluFollowup(saved.data.input, computed, question, options, currentTime, timingMode);
      }
      return sameJsonValue(options, savedOptions) ? saved.renderPrompt()
        : preparePrivateMinglu(saved.data.input, computed, options).renderPrompt();
    },
  };
}

export async function minglu(input: Input, context?: RuntimeContext, timing?: FortuneTimingOptions) {
  const { question, currentTime, prompt: options, ...source } = input;
  const computed = await readMingluComputed(source, question, context, currentTime, timing);
  const rendered = preparePrivateMinglu(source, computed, options);
  const included = chapterIds.flatMap((id) => computed[chapters[id].result] ? [chapters[id].summary] : []);
  return {
    data: copyMingluComputed({ ...rendered.data, input: source }),
    summary: {
      title: '命录综合资料',
      tags: included,
      lines: [
        `已聚合：${included.join('、')}`,
        ...(computed.omitted.length ? [`未计算：${computed.omitted.map((item) => item.system).join('、')}`] : []),
      ],
    },
    prompt: rendered.renderPrompt(),
  };
}

export type MingluPromptOptions = Input['prompt'];
export type MingluRendered = ReturnType<typeof renderMingluPrompt>;

interface MingluRepromptOptions extends FortuneTimingOptions {
  savedQuestion?: string;
  savedPrompt?: MingluPromptOptions;
}

export async function promptForSavedMinglu(
  data: unknown,
  source: MingluSource,
  question: string,
  options?: MingluPromptOptions,
  context?: RuntimeContext,
  currentTime = new Date().toISOString(),
  { savedQuestion, savedPrompt, timingMode }: MingluRepromptOptions = {},
) {
  const mismatch = () => new Error('命录结果与保存的出生资料不一致。');
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw mismatch();
  const saved = data as Partial<MingluRendered['data']>;
  if (!sameJsonValue(saved.input, source)) throw mismatch();
  if (typeof saved.crossSynthesis?.topic !== 'string') throw mismatch();
  const savedMode = saved.timingMode ?? 'auto';
  if (!['auto', 'natal', 'years', 'months', 'days'].includes(savedMode)) throw mismatch();
  const originalQuestion = savedQuestion ?? saved.baziTimingQuestion ?? question;
  const computed = await readMingluComputed(source, originalQuestion, context, currentTime, { timingMode: savedMode });
  const originalOptions = savedPrompt ?? { topic: saved.crossSynthesis.topic };
  const expected = preparePrivateMinglu(source, computed, originalOptions);
  if (!sameJsonValue(data, expected.data, 1e-9)) throw mismatch();
  const followupMode = timingMode ?? savedMode;
  if (originalQuestion === question && savedMode === followupMode) {
    return preparePrivateMinglu(source, computed, options).renderPrompt();
  }
  return renderPrivateMingluFollowup(source, computed, question, options, currentTime, followupMode);
}
