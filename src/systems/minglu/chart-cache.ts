import { documentPrompt } from '../../prompt/prompt-document';
import { remember, reuseMingluChart, rotatingChartLimit } from './cache-store';
import { mingluBazi, retimeMingluBazi } from './bazi-cache';
import { isFrozenDataset } from '../../lib/frozen';
import { birthTimezoneMinutes } from '../birth-time';
import type { RuntimeContext } from '../../core/runtime-context';
import { includesMingluAsteroids } from '../../core/worker-budget';
import { astrolabeForMinglu, buildAstrolabePromptMeta, renderAstrolabeIndependentData } from '../astrolabe';
import { bazhai } from '../bazhai';
import { renderBazhaiPrompt } from '../bazhai/prompt';
import { getEmbeddedEphemerisEpoch } from '../astrology/ephemeris';
import { cloneJsonValue } from '../shared/clone';
import { renderHumanDesignPrompt } from '../human-design/prompt';
import { renderMayaPrompt } from '../maya';
import { buildQizhengPromptMeta, qizheng, renderQizhengData } from '../qizheng';
import { buildQimenLifetimePromptMeta, qimenLifetime, renderQimenLifetime } from '../qimen-lifetime';
import { resolveLifetimeFlowYear } from '../qimen/lifetime/dynamic';
import { isQimenLifetimeStageActive } from '../qimen/lifetime/stages';
import { buildZiweiPromptMeta, renderZiweiIndependentData, ziweiIndependent } from '../ziwei';
import { renderSuyaoData } from '../suyao/prompt';
import { normalizeGrahaName } from '../vedic/analysis';
import { renderVedicData } from '../vedic/prompt';
import { getSolarTermPillarsAt } from '../calendar';
import { UNIVERSAL_DEFAULTS } from '../defaults';
import { resolveFortuneTimingMode, type FortuneTimingMode, type FortuneTimingOptions } from '../../router-model/fortune-timing-provider';
import { ensureClimateRulesLoaded } from '../bazi/climate';
import { renderBaziPrompt } from '../bazi/render';
import { civilDateAtReference, createTimezoneOffsetReader, HOUR_MS, parseIsoTimestamp, shiftUtcTimestampByTimezone } from '../shared/civil-time';
import { calculateMinglu, type MingluAstrolabeResult, type MingluBazhaiResult, type MingluComputed, type MingluHumanDesignResult, type MingluLifetimeResult, type MingluMayaResult, type MingluQizhengResult, type MingluSource, type MingluSubsystemRunners, type MingluSuyaoResult, type MingluVedicResult, type MingluZiweiResult, } from './orchestrate';

export { mingluBaziTiming, retimeMingluBazi } from './bazi-cache';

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

type MingluChart<T> = { chart: T; captions: Map<string, { text: string }> };

const recentLifetimeCharts = new Map<string, MingluChart<MingluLifetimeResult>>();
const recentMingluCharts = new Map<string, MingluComputed>();
const climateCacheIds = new WeakMap<Awaited<ReturnType<typeof ensureClimateRulesLoaded>>, number>();
let nextClimateCacheId = 1;

const recentZiweiCharts = new Map<string, MingluChart<MingluZiweiResult>>();
const recentZiweiHours = new Map<string, MingluZiweiResult>();
const recentQizhengCharts = new Map<string, MingluChart<MingluQizhengResult>>();
const recentAstrolabeCharts = new Map<string, MingluChart<MingluAstrolabeResult>>();
const recentVedicCharts = new Map<string, MingluChart<MingluVedicResult>>();
const recentSuyaoCharts = new Map<string, MingluChart<MingluSuyaoResult>>();
const recentHumanDesignCharts = new Map<string, MingluChart<MingluHumanDesignResult>>();
const recentMayaCharts = new Map<string, MingluChart<MingluMayaResult>>();
const recentBazhaiCharts = new Map<string, MingluChart<MingluBazhaiResult>>();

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

function rememberChart<T extends { prompt: { text: string } }>(cache: Map<string, MingluChart<T>>, key: string, chart: T, captionKey: string) {
  remember(cache, key, { chart, captions: new Map([[captionKey, chart.prompt]]) }, rotatingChartLimit);
}

function chartCaption<T>(entry: MingluChart<T>, captionKey: string, render: (chart: T) => { text: string }) {
  const cached = entry.captions.get(captionKey);
  if (cached) return cached;
  const prompt = render(entry.chart);
  remember(entry.captions, captionKey, prompt, 2);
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
  const key = JSON.stringify([input.birth, input.gender, input.juMethod]);
  const entry = recentLifetimeCharts.get(key);
  if (entry) {
    const captionKey = lifetimeCaptionKey(entry.chart.data, input.question, referenceTime, timingMode);
    const render = (chart: MingluLifetimeResult) => renderQimenLifetime(chart.data, input.question, undefined, referenceTime, timingMode);
    const prompt = captionKey ? chartCaption(entry, captionKey, render) : render(entry.chart);
    return { ...entry.chart, prompt, promptMeta: buildQimenLifetimePromptMeta(entry.chart.data, undefined, undefined, timingMode) };
  }
  const chart = await qimenLifetime(input, referenceTime, { timingMode });
  const captionKey = lifetimeCaptionKey(chart.data, input.question, referenceTime, timingMode);
  if (captionKey) rememberChart(recentLifetimeCharts, key, chart, captionKey);
  else remember(recentLifetimeCharts, key, { chart, captions: new Map() }, rotatingChartLimit);
  return chart;
}

function mingluZiweiKey(source: Omit<Parameters<typeof ziweiIndependent>[0], 'question' | 'currentTime'>, currentTime?: string) {
  return JSON.stringify([source, source.dailyRange && currentTime]);
}

function explicitZiweiHourKey(source: Parameters<typeof mingluZiweiKey>[0]) {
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
  const key = JSON.stringify([birth, natal,
    iso.slice(0, 13), offset, solarTerms?.year, solarTerms?.month]);
  return { key, timestamp, localDateTime, referenceTime };
}

async function mingluZiwei(input: Parameters<typeof ziweiIndependent>[0], currentTime: string | undefined,
  timingMode: FortuneTimingMode) {
  if (!validReferenceClock(currentTime) || input.birth.clock.kind !== 'exact') {
    return ziweiIndependent(input, currentTime, { timingMode });
  }
  const { question, currentTime: _currentTime, ...source } = input;
  const key = mingluZiweiKey(source, currentTime);
  const entry = recentZiweiCharts.get(key);
  if (entry) {
    const prompt = await ziweiCaption(entry, question, currentTime, timingMode);
    return { ...entry.chart, prompt, promptMeta: buildZiweiPromptMeta(entry.chart.data, { timingMode }) };
  }
  const hour = explicitZiweiHourKey(source);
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
    return { ...hourly, data: updatedData, prompt, promptMeta: buildZiweiPromptMeta(updatedData, { timingMode }) };
  }
  const result = await ziweiIndependent(input, currentTime, { timingMode });
  rememberChart(recentZiweiCharts, key, result, ziweiCaptionKey(result, question, currentTime, timingMode));
  if (hour) remember(recentZiweiHours, hour.key, result, rotatingChartLimit);
  return result;
}

function mingluQizhengKey({ birth, flow, gender, options }: MingluQizhengResult['data']['input']) {
  return JSON.stringify([birth, flow, gender, options]);
}

const validReferenceClock = (clock?: string): clock is string => Boolean(clock && Number.isFinite(parseIsoTimestamp(clock)));

const qizhengCaptionKey = ({ birth, flow }: MingluQizhengResult['data']['input'], question: string, currentTime: string, timingMode: FortuneTimingMode) =>
  JSON.stringify([question, flow ?? civilDateAtReference(currentTime, birth, 8), timingMode]);
const astrolabeCaptionKey = (question: string, currentTime: string, timingMode: FortuneTimingMode) => JSON.stringify([question, currentTime, timingMode]);

export function mingluQizhengCaption(chart: MingluQizhengResult, question: string, currentTime: string, timingMode: FortuneTimingMode) {
  const { input } = chart.data;
  const entry = recentQizhengCharts.get(mingluQizhengKey(input));
  const render = (result: MingluQizhengResult) => renderQizhengData(result.data, question, undefined, currentTime, timingMode);
  return entry && validReferenceClock(currentTime) ? chartCaption(entry, qizhengCaptionKey(input, question, currentTime, timingMode), render) : render(chart);
}

async function mingluQizheng(input: Parameters<typeof qizheng>[0], context: RuntimeContext | undefined, timingMode: FortuneTimingMode) {
  const { question, currentTime } = input;
  const calculate = () => qizheng(input, context, { timingMode });
  if (!validReferenceClock(currentTime)) return calculate();
  const result = await readCaptionedChart(recentQizhengCharts, mingluQizhengKey(input),
    qizhengCaptionKey(input, question, currentTime, timingMode), calculate,
    ({ data }) => renderQizhengData(data, question, undefined, currentTime, timingMode));
  return { ...result, promptMeta: buildQizhengPromptMeta(result.data, timingMode) };
}

function mingluAstrolabeKey({ birth, flow, options }: MingluAstrolabeResult['data']['input']) {
  return JSON.stringify([birth, flow, options, getEmbeddedEphemerisEpoch()]);
}

export function mingluAstrolabeCaption(chart: MingluAstrolabeResult, question: string, timingMode: FortuneTimingMode) {
  const { currentTime, data: { input } } = chart;
  const entry = input.options?.includeAsteroids ? undefined : recentAstrolabeCharts.get(mingluAstrolabeKey(input));
  const render = (result: MingluAstrolabeResult) =>
    renderAstrolabeIndependentData(result.data, question, undefined, { referenceTime: currentTime, timingMode });
  return entry && validReferenceClock(currentTime) ? chartCaption(entry, astrolabeCaptionKey(question, currentTime, timingMode), render) : render(chart);
}

async function mingluAstrolabe(input: Parameters<typeof astrolabeForMinglu>[0], context: RuntimeContext | undefined, timingMode: FortuneTimingMode) {
  const { currentTime, question } = input;
  const calculate = () => astrolabeForMinglu(input, context, timingMode);
  if (!validReferenceClock(currentTime) || input.options?.includeAsteroids) return calculate();
  const result = await readCaptionedChart(recentAstrolabeCharts, mingluAstrolabeKey(input), astrolabeCaptionKey(question, currentTime, timingMode), calculate,
    ({ data }) => renderAstrolabeIndependentData(data, question, undefined, { referenceTime: currentTime, timingMode }), currentTime);
  return { ...result, promptMeta: buildAstrolabePromptMeta(result.data, timingMode) };
}

function ziweiCaptionKey({ data }: MingluZiweiResult, question: string, currentTime: string, timingMode: FortuneTimingMode) {
  const { birth, referenceTime } = data.input;
  const timestamp = parseIsoTimestamp(currentTime);
  // The implicit civil render uses date-level facts and comparisons against
  // whole-second boundaries. Keep the exact boundary separate from its open second.
  const clock = !referenceTime && birth.timeStandard !== 'true-solar' && !birth.applyChinaDst
    && Number.isFinite(timestamp) && timestamp % 1_000 !== 0 ? Math.floor(timestamp / 1_000) : currentTime;
  return JSON.stringify([question, referenceTime ?? clock, timingMode]);
}

async function ziweiCaption(entry: MingluChart<MingluZiweiResult>, question: string, currentTime: string, timingMode: FortuneTimingMode) {
  const captionKey = ziweiCaptionKey(entry.chart, question, currentTime, timingMode);
  const cached = entry.captions.get(captionKey);
  if (cached !== undefined) return cached;
  const prompt = await renderZiweiIndependentData(entry.chart.data, question, undefined, undefined, { timingMode }, currentTime);
  remember(entry.captions, captionKey, prompt, 2);
  return prompt;
}

async function renderMingluZiwei(result: MingluZiweiResult, question: string, currentTime: string, timingMode: FortuneTimingMode) {
  const key = mingluZiweiKey(result.data.input, currentTime);
  const entry = recentZiweiCharts.get(key);
  const prompt = entry ? await ziweiCaption(entry, question, currentTime, timingMode)
    : await renderZiweiIndependentData(result.data, question, undefined, undefined, { timingMode }, currentTime);
  return { ...result, prompt };
}

export const mingluTopicCaptions = {
  bazhai: ({ data }: MingluBazhaiResult, question: string, options?: Parameters<typeof bazhai>[0]['prompt']) =>
    renderBazhaiPrompt(data, question, options),
  vedic: ({ data }: MingluVedicResult, question: string) => renderVedicData(data, question, data.input.prompt, normalizeGrahaName),
  suyao: ({ data }: MingluSuyaoResult, question: string) => renderSuyaoData(data, question, data.input.prompt),
  humanDesign: ({ data }: MingluHumanDesignResult, question: string) => renderHumanDesignPrompt(data, question, data.input.prompt),
  maya: ({ data }: MingluMayaResult, question: string) => renderMayaPrompt(data, question, data.input.prompt),
};

const cachedRunners: MingluSubsystemRunners = {
  bazi: mingluBazi,
  ziwei: mingluZiwei,
  astrolabe: mingluAstrolabe,
  bazhai: ({ question, ...source }) => readCaptionedChart(recentBazhaiCharts, JSON.stringify(source), question,
    async () => bazhai({ ...source, question }), (chart) => mingluTopicCaptions.bazhai(chart, question, source.prompt)),
  qizheng: mingluQizheng,
  lifetime: mingluLifetime,
  vedic: async ({ question, ...source }, timingReference, currentTime) => {
    const { vedic } = await import('../vedic');
    const calculate = () => vedic({ ...source, question }, currentTime);
    return timingReference ? readCaptionedChart(recentVedicCharts, JSON.stringify([source, timingReference]), question, calculate,
      (chart) => mingluTopicCaptions.vedic(chart, question)) : calculate();
  },
  suyao: async ({ question, ...source }, timingReference) => {
    const { suyao } = await import('../suyao');
    const calculate = () => suyao({ ...source, question }, timingReference);
    const date = timingReference && civilDateAtReference(timingReference, source.person1, 8);
    return date ? readCaptionedChart(recentSuyaoCharts, JSON.stringify([source, date, getEmbeddedEphemerisEpoch()]), question, calculate,
      (chart) => mingluTopicCaptions.suyao(chart, question)) : calculate();
  },
  humanDesign: async ({ question, ...source }, timingReference) => {
    const { humanDesign } = await import('../human-design');
    const calculate = () => humanDesign({ ...source, question }, timingReference);
    return timingReference ? readCaptionedChart(recentHumanDesignCharts, JSON.stringify([source, timingReference]), question, calculate,
      (chart) => mingluTopicCaptions.humanDesign(chart, question)) : calculate();
  },
  maya: async ({ question, ...source }, timingReference) => {
    const { maya } = await import('../maya');
    const calculate = () => maya({ ...source, question }, timingReference);
    const date = timingReference && civilDateAtReference(timingReference, source.person1);
    return date ? readCaptionedChart(recentMayaCharts, JSON.stringify([source, date]), question, calculate,
      (chart) => mingluTopicCaptions.maya(chart, question)) : calculate();
  },
};

export async function computeMinglu(
  source: MingluSource, question: string, context?: RuntimeContext, currentTime?: string,
  options: FortuneTimingOptions = {},
): Promise<MingluComputed> {
  return copyMingluComputed(await readPrivateMingluComputed(source, question, context, currentTime, options));
}

/** Internal rendering borrows cached facts. Public calculation results own their data. */
export async function readPrivateMingluComputed(
  source: MingluSource, question: string, context?: RuntimeContext, currentTime?: string,
  options: FortuneTimingOptions = {},
): Promise<MingluComputed> {
  const timingMode = resolveFortuneTimingMode(options.timingMode);
  const loadDataset = context?.staticDataset;
  let datasetId: number | undefined = loadDataset ? undefined : 0;
  const calculate = () => calculateMinglu(copyMingluComputed(source), question, context, currentTime, timingMode, cachedRunners, datasetId);
  if (loadDataset) {
    const rulesData = await ensureClimateRulesLoaded(loadDataset);
    datasetId = climateCacheId(rulesData);
    context = { ...context, staticDataset: (name) => name === 'bazi-climate-rules' ? Promise.resolve(rulesData) : loadDataset(name) };
    if (!datasetId) {
      datasetId = undefined;
      return calculate();
    }
  }
  if (!currentTime || (context?.asteroidData && includesMingluAsteroids(source))) return calculate();
  const key = JSON.stringify([source, question, currentTime, timingMode, datasetId, getEmbeddedEphemerisEpoch()]);
  return reuseMingluChart(recentMingluCharts, key, calculate);
}

export async function withMingluQuestion(computed: MingluComputed, question: string, currentTime: string,
  timingMode = computed.timingMode, full = false) {
  const { baziResult, ziweiResult, astrolabeResult, qizhengResult, qimenLifetimeResult } = computed;
  const baziPrompt = full && question !== computed.baziQuestion
    ? await renderBaziPrompt(baziResult.data, question, undefined, undefined,
      'dynamicTriggers' in baziResult ? baziResult.dynamicTriggers : undefined,
      computed.subsystemSources.currentTime, timingMode, computed.patternRelations)
    : documentPrompt(retimeMingluBazi({ ...computed, timingMode }, question));
  const ziwei = ziweiResult && await renderMingluZiwei(ziweiResult, question, currentTime, timingMode);
  return {
    ...computed,
    timingMode,
    baziQuestion: question,
    baziResult: { ...baziResult, prompt: baziPrompt },
    ziweiResult: ziwei,
    astrolabeResult: astrolabeResult && { ...astrolabeResult, prompt: mingluAstrolabeCaption(astrolabeResult, question, timingMode) },
    qizhengResult: qizhengResult && { ...qizhengResult, prompt: mingluQizhengCaption(qizhengResult, question, currentTime, timingMode) },
    qimenLifetimeResult: qimenLifetimeResult && { ...qimenLifetimeResult, prompt: renderQimenLifetime(qimenLifetimeResult.data, question, undefined, computed.baziResult.data.input.referenceTime ?? currentTime, timingMode) },
  } satisfies MingluComputed;
}
