import { formatDecadalCycleLines } from '../bazi/fortune-compact';
import { isFrozenDataset } from '../../lib/frozen';
import { birthTimezoneMinutes, resolveChinaDstCandidateClock } from '../birth-time';
import { parsePromptBlocks, renderPromptBlocks } from '../../prompt/prompt-blocks';
import { splitPromptQuestion } from '../../prompt/prompt-question';
import type { RuntimeContext } from '../../core/runtime-context';
import { includesMingluAsteroids } from '../../core/worker-budget';
import { astrolabeIndependent, renderAstrolabeIndependentData } from '../astrolabe';
import { bazhai } from '../bazhai';
import { BAZI_COMPACT_TIMING_HEADING, baziIndependent, baziIndependentWithRelations, renderBaziCompactTiming, renderBaziIndependentData } from '../bazi';
import { cloneJsonValue } from '../shared/clone';
import { qizheng, renderQizhengData } from '../qizheng';
import { qimenLifetime, renderQimenLifetime } from '../qimen-lifetime';
import { resolveLifetimeFlowYear } from '../qimen/lifetime/dynamic';
import { isQimenLifetimeStageActive } from '../qimen/lifetime/stages';
import { renderZiweiIndependentData, ziweiIndependent } from '../ziwei';
import { getSolarTermPillarsAt } from '../calendar';
import { UNIVERSAL_DEFAULTS } from '../defaults';
import { resolveFortuneTimingMode, type FortuneTimingMode, type FortuneTimingOptions } from '../../router-model/fortune-timing-provider';
import { ensureClimateRulesLoaded } from '../bazi/climate';
import { civilDateAtReference, createTimezoneOffsetReader, HOUR_MS, parseIsoTimestamp, shiftUtcTimestampByTimezone } from '../shared/civil-time';
import {
  calculateMinglu,
  type MingluAstrolabeResult,
  type MingluBaziChart,
  type MingluBaziResult,
  type MingluBazhaiResult,
  type MingluComputed,
  type MingluHumanDesignResult,
  type MingluLifetimeResult,
  type MingluMayaResult,
  type MingluQizhengResult,
  type MingluSource,
  type MingluSubsystemRunners,
  type MingluSuyaoResult,
  type MingluVedicResult,
  type MingluZiweiResult,
} from './orchestrate';

export {
  chapterIds,
  chapters,
  resolveLocalYear,
  topicLabels,
  type Chapter,
  type ChapterId,
  type MingluComputed,
  type MingluInput,
  type MingluPromptOptions,
  type MingluSource,
} from './orchestrate';

type MingluChart<T> = { chart: T; captions: Map<string, string> };
type LifetimeCaptionTemplate = { before: string; after: string };
type MingluLifetimeChart = { chart: MingluLifetimeResult; templates: Map<string, LifetimeCaptionTemplate> };
const rotatingChartLimit = 32;

const recentLifetimeCharts = new Map<string, MingluLifetimeChart>();
const recentMingluCharts = new Map<string, MingluComputed>();
const climateCacheIds = new WeakMap<Awaited<ReturnType<typeof ensureClimateRulesLoaded>>, number>();
let nextClimateCacheId = 1;

const recentBaziCharts = new Map<string, MingluBaziChart>();
const recentZiweiCharts = new Map<string, MingluChart<MingluZiweiResult>>();
const recentZiweiHours = new Map<string, MingluZiweiResult>();
const recentQizhengCharts = new Map<string, MingluChart<MingluQizhengResult>>();
const recentAstrolabeCharts = new Map<string, MingluChart<MingluAstrolabeResult>>();
const recentVedicCharts = new Map<string, MingluVedicResult>();
const recentSuyaoCharts = new Map<string, MingluSuyaoResult>();
const recentHumanDesignCharts = new Map<string, MingluHumanDesignResult>();
const recentMayaCharts = new Map<string, MingluMayaResult>();
const recentBazhaiCharts = new Map<string, MingluBazhaiResult>();

export function copyMingluComputed<T extends object>(snapshot: T): T {
  return cloneJsonValue(snapshot);
}

function climateCacheId(rulesData: Awaited<ReturnType<typeof ensureClimateRulesLoaded>>) {
  let id = climateCacheIds.get(rulesData);
  if (id === undefined) {
    id = isFrozenDataset(rulesData) ? nextClimateCacheId++ : 0;
    climateCacheIds.set(rulesData, id);
  }
  return id;
}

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

const LIFETIME_STAMP_PREFIX = '年月与交节按真实瞬时；提示词时间：';

function splitLifetimePromptStamp(text: string, referenceTime: string): LifetimeCaptionTemplate | null {
  const needle = `${LIFETIME_STAMP_PREFIX}${referenceTime}。`;
  const index = text.indexOf(needle);
  if (index < 0) return null;
  const start = index + LIFETIME_STAMP_PREFIX.length;
  return { before: text.slice(0, start), after: text.slice(start + referenceTime.length) };
}

function lifetimeCaptionKey(
  data: MingluLifetimeResult['data'],
  question: string,
  referenceTime: string,
  timingMode: FortuneTimingMode,
): string | null {
  const refTs = parseIsoTimestamp(referenceTime);
  if (!Number.isFinite(refTs)) return null;
  const offset = data.basis.timeZoneId
    ? createTimezoneOffsetReader(data.basis.timeZoneId)(refTs)
    : data.basis.timezone;
  const refDate = new Date(refTs + Math.round(offset * HOUR_MS));
  const civilDate = refDate.toISOString().slice(0, 10);
  const refYear = refDate.getUTCFullYear();
  const currentStageIndex = data.stages.find((stage) => isQimenLifetimeStageActive(stage, refTs, civilDate))?.stageIndex ?? -1;
  const { flowYear } = resolveLifetimeFlowYear(refTs, refYear);
  return JSON.stringify([question, civilDate, timingMode, currentStageIndex, flowYear]);
}

async function mingluLifetime(
  input: Pick<Parameters<typeof qimenLifetime>[0], 'birth' | 'gender' | 'juMethod' | 'question'>,
  referenceTime: string, timingMode: FortuneTimingMode,
) {
  const key = JSON.stringify([input.birth, input.gender, input.juMethod, timingMode]);
  const entry = recentLifetimeCharts.get(key);
  if (entry) {
    const captionKey = lifetimeCaptionKey(entry.chart.data, input.question, referenceTime, timingMode);
    if (captionKey) {
      const template = entry.templates.get(captionKey);
      if (template) {
        return { ...entry.chart, prompt: { text: `${template.before}${referenceTime}${template.after}` } };
      }
    }
    const prompt = renderQimenLifetime(entry.chart.data, input.question, undefined, referenceTime, timingMode);
    if (captionKey) {
      const template = splitLifetimePromptStamp(prompt.text, referenceTime);
      if (template) remember(entry.templates, captionKey, template, 2);
    }
    return { ...entry.chart, prompt };
  }
  const chart = await qimenLifetime(input, referenceTime, { timingMode });
  const templates = new Map<string, LifetimeCaptionTemplate>();
  const captionKey = lifetimeCaptionKey(chart.data, input.question, referenceTime, timingMode);
  const template = captionKey ? splitLifetimePromptStamp(chart.prompt.text, referenceTime) : null;
  if (captionKey && template) templates.set(captionKey, template);
  remember(recentLifetimeCharts, key, { chart, templates }, rotatingChartLimit);
  return chart;
}

function mingluZiweiKey(source: Omit<Parameters<typeof ziweiIndependent>[0], 'question' | 'currentTime'>,
  currentTime: string, timingMode: FortuneTimingMode) {
  return JSON.stringify([source, source.dailyRange && currentTime, timingMode]);
}

function explicitZiweiHourKey(source: Parameters<typeof mingluZiweiKey>[0], question: string, timingMode: FortuneTimingMode) {
  const { birth, referenceTime, dailyRange, includeTimeline, ...natal } = source;
  if (!referenceTime || dailyRange || includeTimeline || birth.applyChinaDst || birth.timeStandard === 'true-solar') return;
  const timestamp = parseIsoTimestamp(referenceTime);
  if (!Number.isFinite(timestamp)) return;
  const zone = birth.timeZoneId?.trim();
  const offset = zone ? createTimezoneOffsetReader(zone)(timestamp) : birthTimezoneMinutes(birth.timezone ?? 8) / 60;
  const local = new Date(shiftUtcTimestampByTimezone(timestamp, offset));
  if (local.getUTCFullYear() < 1 || local.getUTCFullYear() > 2500) return;
  const iso = local.toISOString();
  const localDateTime = `${local.getUTCFullYear()}${iso.slice(4, -5)}`;
  const solarTerms = (source.rules?.horoscopeDivide ?? UNIVERSAL_DEFAULTS.ziwei.horoscopeDivide) === 'exact'
    ? getSolarTermPillarsAt(timestamp) : undefined;
  const key = JSON.stringify([birth, natal, question, timingMode,
    iso.slice(0, 13), offset, solarTerms?.year, solarTerms?.month]);
  return { key, timestamp, localDateTime, referenceTime };
}

async function mingluZiwei(input: Parameters<typeof ziweiIndependent>[0], currentTime: string | undefined,
  timingMode: FortuneTimingMode) {
  if (!currentTime || !Number.isFinite(parseIsoTimestamp(currentTime)) || input.birth.clock.kind !== 'exact') {
    return ziweiIndependent(input, currentTime, { timingMode });
  }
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
      && hour.timestamp >= parseIsoTimestamp(hourly.data.basis.utcDateTime)) {
    const { reference } = hourly.data;
    const updatedData = {
      ...hourly.data,
      input: { ...hourly.data.input, referenceTime: hour.referenceTime },
      reference: { ...reference, utcTimestamp: hour.timestamp, localDateTime: hour.localDateTime },
    };
    const prompt = await renderZiweiIndependentData(updatedData, question, undefined, undefined, { timingMode }, hour.referenceTime);
    return { ...hourly, data: updatedData, prompt };
  }
  const result = await ziweiIndependent(input, currentTime, { timingMode });
  rememberChart(recentZiweiCharts, key, result, JSON.stringify([question, source.referenceTime ?? currentTime]));
  if (hour) remember(recentZiweiHours, hour.key, result, rotatingChartLimit);
  return result;
}

function mingluQizhengKey({ birth, flow, gender, options }: MingluQizhengResult['data']['input'], timingMode: FortuneTimingMode) {
  return JSON.stringify([birth, flow, gender, options, timingMode]);
}

const validReferenceClock = (clock?: string): clock is string => Boolean(clock && Number.isFinite(parseIsoTimestamp(clock)));

const qizhengCaptionKey = ({ birth, flow }: MingluQizhengResult['data']['input'], question: string, currentTime: string) =>
  JSON.stringify([question, flow ?? civilDateAtReference(currentTime, birth, 8)]);
const astrolabeCaptionKey = (question: string, currentTime: string) => JSON.stringify([question, currentTime]);

export function mingluQizhengCaption(chart: MingluQizhengResult, question: string, currentTime: string, timingMode: FortuneTimingMode) {
  const { input } = chart.data;
  const entry = recentQizhengCharts.get(mingluQizhengKey(input, timingMode));
  const render = (result: MingluQizhengResult) => renderQizhengData(result.data, question, undefined, currentTime, timingMode);
  return entry && validReferenceClock(currentTime) ? chartCaption(entry, qizhengCaptionKey(input, question, currentTime), render) : render(chart);
}

function mingluQizheng(input: Parameters<typeof qizheng>[0], context: RuntimeContext | undefined, timingMode: FortuneTimingMode) {
  const { question, currentTime } = input;
  const calculate = () => qizheng(input, context, { timingMode });
  if (!validReferenceClock(currentTime)) return calculate();
  return readCaptionedChart(recentQizhengCharts, mingluQizhengKey(input, timingMode),
    qizhengCaptionKey(input, question, currentTime), calculate,
    ({ data }) => renderQizhengData(data, question, undefined, currentTime, timingMode));
}

function mingluAstrolabeKey({ birth, flow, options }: MingluAstrolabeResult['data']['input'], timingMode: FortuneTimingMode) {
  return JSON.stringify([birth, flow, options, timingMode]);
}

export function mingluAstrolabeCaption(chart: MingluAstrolabeResult, question: string, timingMode: FortuneTimingMode) {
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
  const text = entry ? await ziweiCaption(entry, question, currentTime, timingMode)
    : (await renderZiweiIndependentData(result.data, question, undefined, undefined, { timingMode }, currentTime)).text;
  return { ...result, prompt: { text } };
}

async function mingluBazi(input: Parameters<typeof baziIndependent>[0], context: RuntimeContext | undefined, currentTime: string | undefined,
  timingMode: FortuneTimingMode, datasetId?: number): Promise<MingluBaziChart> {
  const calculate = () => baziIndependentWithRelations(input, context, currentTime, { timingMode });
  const timestamp = parseIsoTimestamp(currentTime ?? '');
  if (datasetId === undefined || !Number.isFinite(timestamp) ||
    input.birth?.clock.kind !== 'exact' || input.birthRange || input.dailyRange) return calculate();
  const { referenceTime, ...natal } = input;
  const reference = referenceTime ? parseIsoTimestamp(referenceTime) : NaN;
  const useReferenceHour = !!referenceTime && Number.isSafeInteger(reference) && reference % 1000 === 0;
  const key = JSON.stringify([natal, useReferenceHour ? Math.floor(reference / HOUR_MS) : referenceTime, datasetId, timingMode]);
  const civilDay = (chart: NonNullable<MingluBaziResult['data']['chart']>, instant: number) => {
    const { timeZoneId, timezone = 8 } = chart.basis;
    const offset = timeZoneId ? createTimezoneOffsetReader(timeZoneId)(instant)
      : chart.input?.applyChinaDst && resolveChinaDstCandidateClock(instant).usedChinaDstCorrection ? 9 : timezone;
    return Math.floor((instant + offset * HOUR_MS) / dayMs);
  };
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
      if (period && period.startTimestamp <= reference && reference < period.endTimestamp
          && commander.startTimestamp <= reference && reference < commander.endTimestamp
          && civilDay(chart, reference) === civilDay(chart, located.timestamp)) {
        const updatedData = {
          ...data,
          input: { ...data.input, referenceTime },
          located: { ...located, timestamp: reference },
        };
        const prompt = await renderBaziIndependentData(updatedData, input.question, undefined, context, undefined, currentTime, timingMode);
        return { ...cached, baziResult: { ...baziResult, data: updatedData, prompt } };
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

const cachedRunners: MingluSubsystemRunners = {
  bazi: mingluBazi,
  ziwei: mingluZiwei,
  astrolabe: mingluAstrolabe,
  bazhai: (input) => reuseMingluChart(recentBazhaiCharts, JSON.stringify(input), () => bazhai(input), 32),
  qizheng: mingluQizheng,
  lifetime: mingluLifetime,
  vedic: (vedicSource, timingReference, currentTime) =>
    reuseTimedChart(recentVedicCharts, vedicSource, timingReference, async () => (await import('../vedic')).vedic(vedicSource, currentTime), 32),
  suyao: (suyaoSource, timingReference) => {
    const date = timingReference && civilDateAtReference(timingReference, suyaoSource.person1, 8);
    return reuseTimedChart(recentSuyaoCharts, suyaoSource, date, async () => (await import('../suyao')).suyao(suyaoSource, timingReference), 32);
  },
  humanDesign: (humanDesignSource, timingReference) =>
    reuseTimedChart(recentHumanDesignCharts, humanDesignSource, timingReference, async () => (await import('../human-design')).humanDesign(humanDesignSource, timingReference), 32),
  maya: (mayaSource, timingReference) => {
    const date = timingReference && civilDateAtReference(timingReference, mayaSource.person1);
    return reuseTimedChart(recentMayaCharts, mayaSource, date, async () => (await import('../maya')).maya(mayaSource, timingReference), 32);
  },
};

export async function computeMinglu(
  source: MingluSource, question: string, context?: RuntimeContext, currentTime?: string,
  options: FortuneTimingOptions = {},
): Promise<MingluComputed> {
  return copyMingluComputed(await readMingluComputed(source, question, context, currentTime, options));
}

export async function readMingluComputed(
  source: MingluSource, question: string, context?: RuntimeContext, currentTime?: string,
  options: FortuneTimingOptions = {},
): Promise<MingluComputed> {
  const timingMode = resolveFortuneTimingMode(options.timingMode);
  const loadDataset = context?.staticDataset;
  let datasetId: number | undefined = loadDataset ? undefined : 0;
  const calculate = () => calculateMinglu(copyMingluComputed(source), question, context, currentTime, timingMode, cachedRunners, datasetId);
  if (!currentTime || (context?.asteroidData && includesMingluAsteroids(source))) {
    return calculate();
  }
  if (loadDataset) {
    const rulesData = await ensureClimateRulesLoaded(loadDataset);
    datasetId = climateCacheId(rulesData);
    context = { ...context, staticDataset: (name) => name === 'bazi-climate-rules' ? Promise.resolve(rulesData) : loadDataset(name) };
    if (!datasetId) {
      datasetId = undefined;
      return calculate();
    }
  }
  const key = JSON.stringify([source, question, currentTime, timingMode, datasetId]);
  return reuseMingluChart(recentMingluCharts, key, calculate);
}

export function mingluBaziTiming(computed: MingluComputed, question: string) {
  return computed.patternRelations
    ? renderBaziCompactTiming(computed.baziResult.data, computed.patternRelations, question, computed.subsystemSources.currentTime, computed.timingMode)
    : '';
}

export function retimeMingluBazi(computed: MingluComputed, question: string) {
  return replaceMingluBaziTiming(computed.baziResult, mingluBaziTiming(computed, question));
}

function replaceMingluBaziTiming({ data: { fortune }, prompt }: MingluBaziResult, timing: string) {
  if (!fortune) return prompt.text;
  const blocks = parsePromptBlocks(splitPromptQuestion(prompt.text).body);
  const index = blocks.findIndex((block) => block.header === '【大运】');
  if (index < 0) return renderPromptBlocks(blocks);
  const priorTiming = blocks[index + 1]?.header === BAZI_COMPACT_TIMING_HEADING;
  const firstLine = blocks[index]!.lines[0] ?? '';
  const body = timing
    ? firstLine
    : [firstLine, ...formatDecadalCycleLines(fortune.cycles)].filter(Boolean).join('\n');
  blocks[index] = { ...blocks[index]!, body };
  const nextBlocks = [
    ...blocks.slice(0, index + 1),
    ...(timing ? [{ header: '', body: timing, lines: [] }] : []),
    ...blocks.slice(index + 1 + (priorTiming ? 1 : 0)),
  ];
  return renderPromptBlocks(nextBlocks);
}

export async function withMingluQuestion(computed: MingluComputed, question: string, currentTime: string,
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
