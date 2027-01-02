import { MINGLU_PRIVATE_NATAL, remember, reuseMingluChart, rotatingChartLimit } from './cache-store';
import { mingluBazi } from './bazi-cache';
import { renderBaziResultWithRelations } from '../bazi';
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
import { qimenLifetimeReference } from '../qimen/lifetime/stages';
import { buildZiweiPromptMeta, renderZiweiIndependentData, prepareZiweiCalculation } from '../ziwei';
import { renderSuyaoData } from '../suyao/prompt';
import { normalizeGrahaName } from '../vedic/analysis';
import { renderVedicData } from '../vedic/prompt';
import { getSolarTermPillarsAt } from '../calendar';
import { UNIVERSAL_DEFAULTS } from '../defaults';
import { resolveFortuneTimingMode, type FortuneTimingMode, type FortuneTimingOptions } from '../../router-model/fortune-timing-provider';
import { ensureClimateRulesLoaded } from '../bazi/climate';
import { civilDateAtReference, createTimezoneOffsetReader, parseIsoTimestamp, shiftUtcTimestampByTimezone } from '../shared/civil-time';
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
  const { refDate, refDateStr, current, beforeBirth } = qimenLifetimeReference(data, refTs);
  const { flowYear } = resolveLifetimeFlowYear(refTs, refDate.getUTCFullYear());
  return JSON.stringify([question, refDateStr, timingMode, beforeBirth, current?.stageIndex, flowYear]);
}

async function mingluLifetime(
  input: Parameters<MingluSubsystemRunners['lifetime']>[0],
  referenceTime: string, timingMode: FortuneTimingMode,
) {
  const key = JSON.stringify([input.birth, input.gender, input.juMethod, input.method, input.centerPalace, input.feipanMode]);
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

function mingluZiweiKey(source: Omit<Parameters<typeof prepareZiweiCalculation>[0], 'question' | 'currentTime'>, currentTime?: string) {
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
  const localDateTime = `${String(local.getUTCFullYear()).padStart(4, '0')}${iso.slice(4, -5)}`;
  const solarTerms = (source.rules?.horoscopeDivide ?? UNIVERSAL_DEFAULTS.ziwei.horoscopeDivide) === 'exact'
    ? getSolarTermPillarsAt(timestamp) : undefined;
  const key = JSON.stringify([birth, natal,
    iso.slice(0, 13), offset, solarTerms?.year, solarTerms?.month]);
  return { key, timestamp, localDateTime, referenceTime };
}

async function mingluZiwei(input: Parameters<typeof prepareZiweiCalculation>[0], currentTime: string | undefined,
  timingMode: FortuneTimingMode) {
  if (!validReferenceClock(currentTime) || input.birth.clock.kind !== 'exact') {
    return prepareZiweiCalculation(input, currentTime, { timingMode });
  }
  const { question, currentTime: _currentTime, ...source } = input;
  const key = mingluZiweiKey(source, currentTime);
  const entry = recentZiweiCharts.get(key);
  if (entry) {
    const prompt = await ziweiCaption(entry, question, currentTime, timingMode);
    return { ...entry.chart, prompt, promptMeta: buildZiweiPromptMeta(entry.chart.data, { timingMode }, currentTime) };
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
    // 飞化链只依本命十二宫与同一张盘的四化表。参考时刻、运限和问事仍按本次数据渲染。
    const prompt = await renderZiweiIndependentData(updatedData, question, undefined, hourly.flyingTrace, { timingMode }, hour.referenceTime);
    return { ...hourly, data: updatedData, prompt, promptMeta: buildZiweiPromptMeta(updatedData, { timingMode }) };
  }
  const result = await prepareZiweiCalculation(input, currentTime, { timingMode });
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

async function mingluQizheng(input: Parameters<typeof qizheng>[0], context: RuntimeContext | undefined, timingMode: FortuneTimingMode) {
  const { question, currentTime } = input;
  const calculate = () => qizheng(input, context, { timingMode }, MINGLU_PRIVATE_NATAL);
  if (!validReferenceClock(currentTime)) return calculate();
  const result = await readCaptionedChart(recentQizhengCharts, mingluQizhengKey(input),
    qizhengCaptionKey(input, question, currentTime, timingMode), calculate,
    ({ data }) => renderQizhengData(data, question, undefined, currentTime, timingMode, 'embedded'));
  return { ...result, promptMeta: buildQizhengPromptMeta(result.data, timingMode) };
}

function mingluAstrolabeKey({ birth, flow, options }: MingluAstrolabeResult['data']['input']) {
  return JSON.stringify([birth, flow, options, getEmbeddedEphemerisEpoch()]);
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
  const prompt = await renderZiweiIndependentData(entry.chart.data, question, undefined, entry.chart.flyingTrace, { timingMode }, currentTime);
  remember(entry.captions, captionKey, prompt, 2);
  return prompt;
}

export const mingluTopicCaptions = {
  bazhai: ({ data }: MingluBazhaiResult, question: string, options?: Parameters<typeof bazhai>[0]['prompt']) =>
    renderBazhaiPrompt(data, question, options),
  vedic: ({ data }: MingluVedicResult, question: string) => renderVedicData(data, question, data.input.prompt, normalizeGrahaName),
  suyao: ({ data }: MingluSuyaoResult, question: string) => renderSuyaoData(data, question, data.input.prompt, 'embedded'),
  humanDesign: ({ data }: MingluHumanDesignResult, question: string) => renderHumanDesignPrompt(data, question, data.input.prompt),
  maya: ({ data }: MingluMayaResult, question: string) => renderMayaPrompt(data, question, data.input.prompt),
};

// 同一参考时刻和模式只更新各章的问事内容。复用核验过的盘面，避免二次装载星历。
export async function renderMingluChapters(original: MingluComputed, question: string, context?: RuntimeContext): Promise<MingluComputed> {
  const { baziResult, ziweiResult, astrolabeResult, qizhengResult, qimenLifetimeResult, timingMode,
    subsystemSources: { currentTime, timingReference } } = original;
  const [bazi, ziweiPrompt] = await Promise.all([
    renderBaziResultWithRelations({ ...baziResult.data.input, question }, baziResult.data,
      context, currentTime, timingMode, original.patternRelations),
    ziweiResult && renderZiweiIndependentData(ziweiResult.data, question, undefined, ziweiResult.flyingTrace, { timingMode }, currentTime),
  ]);
  const caption = <T extends { prompt: { text: string } }>(item: T | null, render: (item: T, question: string) => { text: string }) =>
    item && { ...item, prompt: render(item, question) };
  return {
    ...original, ...bazi, baziQuestion: question, topicChapterQuestion: question,
    ziweiResult: ziweiResult && ziweiPrompt ? { ...ziweiResult, prompt: ziweiPrompt } : null,
    astrolabeResult: caption(astrolabeResult, (item) => renderAstrolabeIndependentData(item.data, question,
      undefined, { referenceTime: item.data.flow ? timingReference : currentTime, timingMode })),
    qizhengResult: caption(qizhengResult, (item) => renderQizhengData(item.data, question, undefined, currentTime, timingMode, 'embedded')),
    qimenLifetimeResult: timingReference ? caption(qimenLifetimeResult, (item) => renderQimenLifetime(item.data, question, undefined, timingReference, timingMode)) : qimenLifetimeResult,
    bazhaiResult: caption(original.bazhaiResult, mingluTopicCaptions.bazhai),
    vedicResult: caption(original.vedicResult, mingluTopicCaptions.vedic),
    suyaoResult: caption(original.suyaoResult, mingluTopicCaptions.suyao),
    humanDesignResult: caption(original.humanDesignResult, mingluTopicCaptions.humanDesign),
    mayaResult: caption(original.mayaResult, mingluTopicCaptions.maya),
  };
}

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
    const calculate = () => vedic({ ...source, question }, currentTime, MINGLU_PRIVATE_NATAL);
    return timingReference ? readCaptionedChart(recentVedicCharts, JSON.stringify([source, timingReference]), question, calculate,
      (chart) => mingluTopicCaptions.vedic(chart, question)) : calculate();
  },
  suyao: async ({ question, ...source }, timingReference) => {
    const { suyao } = await import('../suyao');
    const calculate = () => suyao({ ...source, question }, timingReference, 'embedded');
    const date = timingReference && civilDateAtReference(timingReference, source.person1, 8);
    return date ? readCaptionedChart(recentSuyaoCharts, JSON.stringify([source, date, getEmbeddedEphemerisEpoch()]), question, calculate,
      (chart) => mingluTopicCaptions.suyao(chart, question)) : calculate();
  },
  humanDesign: async ({ question, ...source }, timingReference) => {
    const { humanDesign } = await import('../human-design');
    const calculate = () => humanDesign({ ...source, question }, timingReference, MINGLU_PRIVATE_NATAL);
    return timingReference ? readCaptionedChart(recentHumanDesignCharts, JSON.stringify([source, timingReference, getEmbeddedEphemerisEpoch()]), question, calculate,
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
