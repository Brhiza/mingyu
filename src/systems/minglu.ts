import { birthTimezoneMinutes, correctBirthClock, isChinaHistoricalDstZone, chinaDstAdvisoryText, legacyChinaDstAdvisoryText, lunarToCivilDate, resolveBirthClock, resolveChinaDstCandidateClock } from './birth-time';
import { QIZHENG_PALACE_RULERS, qizhengStarName } from './qizheng/tradition';
import { formatBaziZiweiTiming } from './bazi-ziwei-corroboration';
import type { z } from 'zod';
import { sameJsonValue } from '../json-value';
import { splitPromptQuestion } from '../prompt-question';
import type { RuntimeContext } from '../runtime-context';
import type { Method } from '../schema';
import { includesMingluSystem } from '../worker-budget';
import type { mingluInput } from '../schemas/birth';
import { getOppositeSeasonBranch, getSixtyCycleName, getYearSixtyCycle } from './ganzhi-foundation';
import { astrolabeIndependent, renderAstrolabeIndependentData } from './astrolabe';
import { bazhai } from './bazhai';
import { BAZI_COMPACT_TIMING_HEADING, baziIndependent, renderBaziCompactTiming } from './bazi';
import { baziZiweiThemes } from './bazi-ziwei';
import { buildPatternRelations, formatPatternRelations } from './bazi/pattern-relations';
import { qizheng, renderQizhengData } from './qizheng';
import { describeQimenLifetimeTiming, qimenLifetime, renderQimenLifetime } from './qimen-lifetime';
import { isQimenLifetimeStageActive } from './qimen/lifetime/stages';
import { collectZiweiMajorStars, selectZiweiClassicsForPalaces, ziweiIndependent, type ZiweiExactData } from './ziwei';
import { buildZiweiHoroscope, getMutagensByStem, parseSolarDate, solarToLunarInfo, type HeavenlyStem, type ZiweiAstrolabe } from './ziwei/index';
import { getStemBranchSet } from './ziwei/calendar';
import { formatScopeMutagens, locateScopeMutagens } from './ziwei-flying';
import { getSolarTermBoundaries, getSolarTermPillarsAt } from './calendar';
import { annualYearsForCivilScope } from './bazi/fortune-compact';
import { UNIVERSAL_DEFAULTS } from './defaults';
import { inferFortuneScope, withLegacyFortuneScope, type LegacyFortuneScope } from '../router-model/fortune-scope';
import { getDefaultFortuneTimingModeProvider, getTransientFortuneTimingMode, setTransientFortuneTimingMode, type FortuneTimingMode } from '../router-model/fortune-timing-provider';
import { ensureClimateRulesLoaded } from './bazi/climate';
import {
  formatCorroborationSection,
  formatCrossSystemBalanceSection,
} from './bazi-ziwei-corroboration';
import { civilDateAtReference, createTimezoneOffsetReader, createUtcTimestamp, getCivilDateTimeAtFixedOffset, getUtcDateParts, HOUR_MS, listCivilTimeCandidates, shiftUtcTimestampByTimezone } from './shared/civil-time';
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
import { dedupeExcerpts, formatClassicExcerpts, selectBaziClassics, selectBazhaiClassics } from './classics';

type Input = z.infer<typeof mingluInput>;
export type MingluSource = Omit<Input, 'question' | 'currentTime' | 'prompt'>;

export const topicLabels: Record<NonNullable<NonNullable<Input['prompt']>['topic']>, string> = {
  overview: '综合命录总览',
  career: '事业与职业路径',
  wealth: '财富与资源配置',
  relationships: '情感与人际关系',
  family: '家庭与六亲结构',
  health: '身心状态与节律',
  timing: '岁运与阶段节奏',
};

function buildSections(
  computed: Awaited<ReturnType<typeof computeMinglu>>,
  detailMode: 'compact' | 'full',
  baziTimingQuestion = computed.baziQuestion,
  question = computed.baziQuestion,
) {
  const clip = (text: string, systemId: string) => {
    if (systemId === 'bazi' && detailMode === 'full' && baziTimingQuestion !== computed.baziQuestion) {
      text = retimeMingluBazi(computed, baziTimingQuestion);
    }
    const remapSubHeader = (block: string) => {
      if (systemId === 'bazi') return block.replace(/^【八字命盘】/u, '【八字命盘概况】');
      if (systemId === 'ziwei') return block.replace(/^【紫微斗数】/u, '【紫微命盘概况】');
      if (systemId === 'astrolabe') return block.replace(/^【西洋星盘本命】/u, '【西洋星盘概况】');
      if (systemId === 'qizheng') return block.replace(/^【七政四余本命】/u, '【七政四余概况】');
      if (systemId === 'qimen-lifetime') return block.replace(/^【奇门终身局基础盘】/u, '【奇门终身局概况】');
      return block;
    };
    const blocks: string[] = [];
    for (const block of splitPromptQuestion(text).body.split(/\n\n(?=【)/u)) {
      if (/^【(?:局势要点|任务|限制与任务|限制|问题)】/u.test(block)) continue;
      if (systemId === 'bazhai' && /未提供住宅坐山|缺少住宅方向/u.test(block)) continue;
      if (detailMode !== 'full' && systemId === 'ziwei' && (block.startsWith('【本命宫干四化】') || block.startsWith('【计算口径】'))) continue;
      if (detailMode !== 'full' && systemId === 'bazhai' && block.startsWith('【八方六亲归宫与门主灶布局指引】')) continue;
      blocks.push(remapSubHeader(block));
      if (detailMode !== 'full' && blocks.length === 4) break;
    }
    return blocks.join('\n\n');
  };
  const baziBase = clip(computed.baziResult.prompt.text, 'bazi');
  const baziPatternBlock = detailMode !== 'full' && computed.patternRelations && !baziBase.includes('【格局组合与互制关系】')
    ? `【格局组合与互制关系】\n${formatPatternRelations(computed.patternRelations)}`
    : '';
  const sections: Array<{ id: string; title: string; markdown: string }> = [
    { id: 'bazi', title: '一、八字资料', markdown: baziPatternBlock ? `${baziBase}\n\n${baziPatternBlock}` : baziBase },
  ];
  const additional = [
    ['ziwei', '二、紫微斗数资料', computed.ziweiResult],
    ['astrolabe', '三、西洋星盘资料', computed.astrolabeResult],
    ['bazhai', '四、八宅命卦资料', computed.bazhaiResult],
    ['qizheng', '五、七政四余资料', computed.qizhengResult],
    ['qimen-lifetime', '六、奇门终身局资料', computed.qimenLifetimeResult],
    ['vedic', '七、印度占星资料', computed.vedicResult],
    ['suyao', '八、宿曜占星资料', computed.suyaoResult],
    ['human-design', '九、人类图资料', computed.humanDesignResult],
    ['maya', '十、玛雅历资料', computed.mayaResult],
  ] as const;
  for (const [id, title, result] of additional) {
    if (!result) continue;
    let { text } = result.prompt;
    const referenceTime = computed.subsystemSources.currentTime;
    // The compact-token follow-up also re-renders these captions. Anchor
    // natal-only captions to the saved time when there is no flow reference.
    if (detailMode === 'full' && question !== computed.baziQuestion && referenceTime) {
      if (id === 'astrolabe' && !result.data.flow) {
        text = renderAstrolabeIndependentData(result.data, question, undefined, { referenceTime }).text;
      } else if (id === 'qizheng' && !result.data.flowing) {
        text = renderQizhengData(result.data, question, undefined, false, referenceTime).text;
      }
    }
    sections.push({ id, title, markdown: clip(text, id) });
  }
  return sections;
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

function dirMatchesWuxing(direction: string, wuxing: string): boolean {
  if (wuxing === '木') return direction.includes('东') && !direction.includes('东北');
  if (wuxing === '火') return direction.includes('南') && !direction.includes('西南') && !direction.includes('东南');
  if (wuxing === '金') return direction.includes('西') && !direction.includes('西南');
  if (wuxing === '水') return direction.includes('北') && !direction.includes('东北') && !direction.includes('西北');
  if (wuxing === '土') return direction.includes('东北') || direction.includes('西南') || direction.includes('中');
  return false;
}

type MingluLifetimeResult = Awaited<ReturnType<typeof qimenLifetime>>;
const recentLifetimeCharts = new Map<string, {
  result: MingluLifetimeResult;
  captionKey: string | undefined;
  referenceTime: string;
}>();

function mingluTimingMode() {
  return getTransientFortuneTimingMode() ?? getDefaultFortuneTimingModeProvider()?.() ?? 'auto';
}

function withMingluTimingMode<T>(mode: FortuneTimingMode | undefined, render: () => T): T {
  if (mode === undefined || mode === mingluTimingMode()) return render();
  const previous = getTransientFortuneTimingMode();
  setTransientFortuneTimingMode(mode);
  try {
    return render();
  } finally {
    setTransientFortuneTimingMode(previous);
  }
}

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
  referenceTime: string, legacyClock?: Parameters<typeof qimenLifetime>[2],
) {
  // The timing block depends on the local day and active stage. The opening
  // section also quotes the exact clock, which must be updated on every hit.
  const timingMode = mingluTimingMode();
  const key = JSON.stringify([input.birth, input.gender, input.juMethod, legacyClock, timingMode]);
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
    const prompt = renderQimenLifetime(result.data, input.question, undefined, referenceTime);
    const updated = { ...result, prompt };
    recentLifetimeCharts.set(key, { result: updated, captionKey: caption, referenceTime });
    return updated;
  }
  const result = await qimenLifetime(input, referenceTime, legacyClock);
  if (mingluTimingMode() === timingMode) {
    if (recentLifetimeCharts.size >= 32) recentLifetimeCharts.delete(recentLifetimeCharts.keys().next().value!);
    recentLifetimeCharts.set(key, { result, captionKey: captionKey(result.data), referenceTime });
  }
  return result;
}

type MingluCalculationOptions = {
  legacy?: boolean;
  legacyTiming?: boolean;
  legacyAstrolabeFlow?: boolean;
  legacyAsiaShanghaiDst?: boolean;
  legacyQizhengBirth?: boolean;
};

// Each chart key scopes its question captions to that timing mode.
const recentMingluCharts = new Map<string, Map<string, MingluComputed>>();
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

async function reuseMingluChart<T extends object>(cache: Map<string, T>, key: string, calculate: () => T | Promise<T>, limit = 16) {
  const cached = cache.get(key);
  if (cached) return cached;
  const result = await calculate();
  if (cache.size >= limit) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}

function rememberChart<T extends { prompt: { text: string } }>(cache: Map<string, MingluChart<T>>, key: string, chart: T, captionKey: string) {
  if (cache.size >= rotatingChartLimit) cache.delete(cache.keys().next().value!);
  cache.set(key, { chart, captions: new Map([[captionKey, chart.prompt.text]]) });
}

function chartCaption<T>(entry: MingluChart<T>, captionKey: string, render: (chart: T) => { text: string }) {
  const cached = entry.captions.get(captionKey);
  if (cached !== undefined) return { text: cached };
  const prompt = render(entry.chart);
  if (entry.captions.size >= 2) entry.captions.delete(entry.captions.keys().next().value!);
  entry.captions.set(captionKey, prompt.text);
  return prompt;
}

function mingluZiweiKey(source: Omit<Parameters<typeof ziweiIndependent>[0], 'question' | 'currentTime'>,
  currentTime: string, options?: { legacyAsiaShanghaiDst: boolean }) {
  // A daily range can use the calculation clock as its anchor.
  return JSON.stringify([source, source.dailyRange && currentTime, options, mingluTimingMode()]);
}

function explicitZiweiHourKey(source: Parameters<typeof mingluZiweiKey>[0], question: string, options?: { legacyAsiaShanghaiDst: boolean }) {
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
  const key = JSON.stringify([birth, natal, options, question, mingluTimingMode(),
    iso.slice(0, 13), offset, solarTerms?.year, solarTerms?.month]);
  return { key, timestamp, localDateTime, referenceTime };
}

async function mingluZiwei(input: Parameters<typeof ziweiIndependent>[0], currentTime?: string,
  options?: { legacyAsiaShanghaiDst: boolean }) {
  if (!currentTime || !Number.isFinite(Date.parse(currentTime)) || input.birth.clock.kind !== 'exact') {
    return ziweiIndependent(input, currentTime, options);
  }
  // Ziwei uses its bundled calendar and rules, independently of the BaZi dataset loader.
  const { question, currentTime: _currentTime, ...source } = input;
  const timingMode = mingluTimingMode();
  const key = mingluZiweiKey(source, currentTime, options);
  const entry = recentZiweiCharts.get(key);
  if (entry) {
    const text = await ziweiCaption(entry, question, currentTime, options?.legacyAsiaShanghaiDst);
    return { ...entry.chart, prompt: { text } };
  }
  const hour = explicitZiweiHourKey(source, question, options);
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
  const result = await ziweiIndependent(input, currentTime, options);
  if (mingluTimingMode() === timingMode) {
    rememberChart(recentZiweiCharts, key, result, JSON.stringify([question, source.referenceTime ?? currentTime]));
    if (hour) {
      if (recentZiweiHours.size >= rotatingChartLimit) recentZiweiHours.delete(recentZiweiHours.keys().next().value!);
      recentZiweiHours.set(hour.key, result);
    }
  }
  return result;
}

function mingluQizhengKey({ birth, flow, gender, options }: MingluQizhengResult['data']['input'], legacyAsiaShanghaiDst?: boolean) {
  return JSON.stringify([birth, flow, gender, options, !!legacyAsiaShanghaiDst, mingluTimingMode()]);
}

function qizhengCaptionKey({ birth, flow }: MingluQizhengResult['data']['input'], question: string, currentTime: string) {
  return JSON.stringify([question, flow ?? civilDateAtReference(currentTime, birth, 8)]);
}

function mingluQizhengCaption(result: MingluQizhengResult, question: string, currentTime: string,
  legacyAsiaShanghaiDst?: boolean, legacyFortuneScope?: LegacyFortuneScope) {
  const entry = legacyFortuneScope ? undefined
    : recentQizhengCharts.get(mingluQizhengKey(result.data.input, legacyAsiaShanghaiDst));
  const render = (chart: MingluQizhengResult) => renderQizhengData(chart.data, question, undefined, false, currentTime);
  return entry && Number.isFinite(Date.parse(currentTime))
    ? chartCaption(entry, qizhengCaptionKey(result.data.input, question, currentTime), render) : render(result);
}

async function mingluQizheng(input: Parameters<typeof qizheng>[0], context?: RuntimeContext, legacyClock?: { legacyAsiaShanghaiDst: boolean }) {
  const { question, currentTime, ...source } = input;
  if (!currentTime || !Number.isFinite(Date.parse(currentTime))) return qizheng(input, context, legacyClock);
  // Minglu uses an instant flow and never loads period-event datasets.
  const timingMode = mingluTimingMode();
  const key = mingluQizhengKey(source, legacyClock?.legacyAsiaShanghaiDst);
  const entry = recentQizhengCharts.get(key);
  const captionKey = qizhengCaptionKey(source, question, currentTime);
  if (entry) {
    return { ...entry.chart, prompt: chartCaption(entry, captionKey, ({ data }) => renderQizhengData(data, question, undefined, false, currentTime)) };
  }
  const chart = await qizheng(input, context, legacyClock);
  if (mingluTimingMode() === timingMode) rememberChart(recentQizhengCharts, key, chart, captionKey);
  return chart;
}

function mingluAstrolabeKey({ birth, flow, options }: MingluAstrolabeResult['data']['input'], legacyAsiaShanghaiDst?: boolean) {
  return JSON.stringify([birth, flow, options, !!legacyAsiaShanghaiDst, mingluTimingMode()]);
}

function mingluAstrolabeCaption(result: MingluAstrolabeResult, question: string,
  legacyAsiaShanghaiDst?: boolean, legacyFortuneScope?: LegacyFortuneScope) {
  const { currentTime } = result;
  const render = (chart: MingluAstrolabeResult) => renderAstrolabeIndependentData(chart.data, question, undefined, { referenceTime: currentTime });
  // Archived scopes and caller-supplied asteroid packs need invocation-specific captions.
  const entry = legacyFortuneScope || result.data.input.options?.includeAsteroids ? undefined
    : recentAstrolabeCharts.get(mingluAstrolabeKey(result.data.input, legacyAsiaShanghaiDst));
  return entry && Number.isFinite(Date.parse(currentTime))
    ? chartCaption(entry, JSON.stringify([question, currentTime]), render) : render(result);
}

async function mingluAstrolabe(input: Parameters<typeof astrolabeIndependent>[0], context?: RuntimeContext, legacyClock?: { legacyAsiaShanghaiDst: boolean }) {
  const { currentTime, question } = input;
  if (!currentTime || !Number.isFinite(Date.parse(currentTime)) || input.options?.includeAsteroids) {
    return astrolabeIndependent(input, context, legacyClock);
  }
  const timingMode = mingluTimingMode();
  const key = mingluAstrolabeKey(input, legacyClock?.legacyAsiaShanghaiDst);
  const captionKey = JSON.stringify([question, currentTime]);
  const entry = recentAstrolabeCharts.get(key);
  if (entry) {
    const prompt = chartCaption(entry, captionKey, ({ data }) => renderAstrolabeIndependentData(data, question, undefined, { referenceTime: currentTime }));
    return { ...entry.chart, currentTime, prompt };
  }
  const chart = await astrolabeIndependent(input, context, legacyClock);
  if (mingluTimingMode() === timingMode) rememberChart(recentAstrolabeCharts, key, chart, captionKey);
  return chart;
}

const ziweiTimingHeading = '【运限动态与流年四化（压平精要）】';
const dayMs = 24 * HOUR_MS;

async function mingluZiweiTiming(data: ZiweiExactData, question: string, currentTime: string,
  legacyAsiaShanghaiDst?: boolean, timingMode?: FortuneTimingMode, legacyFortuneScope?: LegacyFortuneScope) {
  const { birth, gender } = data.input;
  if (birth.clock.kind !== 'exact') return '';
  const { rules, timezone, effectiveDate, effectiveTimeIndex, utcDateTime, usedChinaDstCorrection } = data.basis;
  const birthClock = { ...birth, ...birth.clock };
  const zone = birth.timeZoneId?.trim();
  const offsetFor = zone ? createTimezoneOffsetReader(zone) : birth.applyChinaDst
    ? (timestamp: number) => resolveChinaDstCandidateClock(timestamp).usedChinaDstCorrection ? 9 : 8
    : () => timezone;
  const civil = (timestamp: number) => getCivilDateTimeAtFixedOffset(new Date(timestamp), offsetFor(timestamp));
  const corrected = async (timestamp: number) => {
    const civilOffset = offsetFor(timestamp);
    const offset = birth.applyChinaDst || (isChinaHistoricalDstZone(zone) && civilOffset === 9 && !legacyAsiaShanghaiDst)
      ? 8 : civilOffset;
    const clock = await correctBirthClock(birthClock, { utcTimestamp: timestamp, timezone: offset });
    return { offset, timestamp: clock.timestamp };
  };
  const boundary = async (wall: number, chartClock: boolean) => {
    if (!zone && !birth.applyChinaDst && (!chartClock || birth.timeStandard !== 'true-solar')) {
      return wall - Math.round(timezone * 3600) * 1000;
    }
    let low = wall / 1000 - 172_800, high = wall / 1000 + 172_800;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      const instant = chartClock ? await corrected(mid * 1000) : { timestamp: mid * 1000, offset: offsetFor(mid * 1000) };
      if (instant.timestamp + instant.offset * HOUR_MS < wall) low = mid;
      else high = mid;
    }
    return high * 1000;
  };
  const birthTimestamp = Date.parse(utcDateTime);
  const birthDate = parseSolarDate(effectiveDate);
  const ref = data.reference;
  const refTs = ref?.utcTimestamp ?? Date.parse(currentTime);
  const refCivil = civil(refTs);
  const civilWall = ref ? Date.parse(`${ref.localDateTime}Z`) : createUtcTimestamp(refCivil.year, refCivil.month - 1, refCivil.day);
  const rawRefYear = new Date(civilWall).getUTCFullYear();
  const yearRange = { minYear: 1900, maxYear: 2500 };
  const scope = withLegacyFortuneScope(legacyFortuneScope, () =>
    inferFortuneScope(question, rawRefYear, civilWall - 8 * HOUR_MS, birthDate.year, timingMode, yearRange));
  if (scope.granularity === 'natal') return '';

  // Project the horoscope input from the already computed natal palaces. Only
  // the requested reference layers need to be calculated for the new question.
  const natal = data.natal;
  const chart: ZiweiAstrolabe = {
    ...natal, gender: gender === 'male' ? '男' : '女', rules,
    earthlyBranchOfSoulPalace: natal.soulBranch, earthlyBranchOfBodyPalace: natal.bodyBranch,
    rawDates: { lunarDate: solarToLunarInfo(birthDate), chineseDate: getStemBranchSet(birthDate, effectiveTimeIndex, {
      yearDivide: rules.yearDivide, monthDivide: rules.horoscopeDivide, leapMonthMode: rules.leapMonthMode,
      solarTermTimestamp: birthTimestamp,
    }) },
  };
  const horoscopeAt = async (timestamp: number, birthCivilDate: ReturnType<typeof civil>) => {
    const clock = await corrected(timestamp);
    const wall = getCivilDateTimeAtFixedOffset(new Date(clock.timestamp), clock.offset);
    return buildZiweiHoroscope(chart, wall, Math.floor((wall.hour + 1) / 2), {
      solarTermTimestamp: timestamp, birthCivilDate, referenceCivilDate: civil(timestamp), mutagenTable: rules.mutagenSchool,
    });
  };
  const current = !ref && refTs >= birthTimestamp && rawRefYear >= 1 && rawRefYear <= 2500
    ? await horoscopeAt(refTs, getCivilDateTimeAtFixedOffset(new Date(birthTimestamp), usedChinaDstCorrection ? 9 : timezone)) : undefined;
  const currentAge = ref?.layers.age.nominalAge ?? current?.age.nominalAge;
  const currentYear = ref?.layers.yearly ?? current?.yearly;
  const yearGanZhi = currentYear && currentYear.heavenlyStem + currentYear.earthlyBranch;
  const refYear = [rawRefYear, rawRefYear - 1, rawRefYear + 1].find((year) => getYearSixtyCycle(year) === yearGanZhi) ?? rawRefYear;
  const decadal = [...natal.palaces].sort((a, b) => a.decadal.range[0] - b.decadal.range[0]).slice(0, 8)
    .map((palace) => {
      const [start, end] = palace.decadal.range;
      return `${palace.name}${palace.heavenlyStem}${palace.earthlyBranch}(${start}-${end}${currentAge !== undefined && currentAge >= start && currentAge <= end ? '·当前' : ''})`;
    }).join('｜');
  const yearly = annualYearsForCivilScope(scope, refYear, yearRange.maxYear).map((year) => {
    const ganZhi = getYearSixtyCycle(year);
    const [lu, , , ji] = getMutagensByStem(ganZhi[0] as HeavenlyStem, rules.mutagenSchool);
    const palace = natal.palaces.find(({ earthlyBranch }) => earthlyBranch === ganZhi[1]);
    return `${year}${ganZhi}(落${palace ? palace.name + ganZhi[1] : `${ganZhi[1]}宫`}${lu && ji ? `·禄${lu}/忌${ji}` : ''})`;
  }).join('｜');

  const civilBirth = civil(birthTimestamp);
  const monthly = await Promise.all(scope.months.map(async ({ year, month }) => {
    const civilStart = createUtcTimestamp(year, month - 1, 1);
    const civilEnd = createUtcTimestamp(year, month, 1);
    const start = Math.max(birthTimestamp, await boundary(civilStart, false));
    const end = await boundary(civilEnd, false);
    if (start >= end) return [];
    const cuts = [start];
    if (rules.horoscopeDivide === 'exact') {
      for (let next = getSolarTermBoundaries(start, 'jie').next?.utcTimestamp; next !== undefined && next < end;
        next = getSolarTermBoundaries(next, 'jie').next?.utcTimestamp) cuts.push(next);
    } else {
      for (let day = civilStart - 2 * dayMs; day <= civilEnd + 2 * dayMs; day += dayMs) {
        const date = getUtcDateParts(new Date(day));
        if (date.year < 1 || date.year > 2500) continue;
        const lunar = solarToLunarInfo(date);
        if (lunar.lunarDay !== 1 && !(lunar.isLeap && lunar.lunarDay === 16 && rules.leapMonthMode === 'split-15')) continue;
        const timestamp = await boundary(day - (rules.dayDivide === 'forward' ? HOUR_MS : 0), true);
        if (start < timestamp && timestamp < end) cuts.push(timestamp);
      }
    }
    cuts.sort((a, b) => a - b);
    cuts.push(end);
    const label = (timestamp: number) => new Date(timestamp).toISOString().replace('T', ' ').replace('.000Z', 'Z');
    return Promise.all(cuts.slice(0, -1).map(async (timestamp, i) => {
      const { monthly: layer } = await horoscopeAt(timestamp, civilBirth);
      return `公历${year}/${month}月〔${label(timestamp)} 至 ${label(cuts[i + 1]!) }，终点不含〕${layer.monthLabel}${layer.heavenlyStem}${layer.earthlyBranch}，流月命宫叠本命${natal.palaces[layer.index].name}；${formatScopeMutagens(locateScopeMutagens(natal.palaces, layer))}`;
    }));
  }));
  const lines = [ziweiTimingHeading, `大限：${decadal}`, `流年：${yearly}`];
  if (monthly.some((rows) => rows.length)) lines.push(`参考流月：\n${monthly.flat().join('\n')}`);
  const dates = scope.dates.map(({ year, month, day }) =>
    `${month}/${day}${getSixtyCycleName(54 + Math.round((Date.UTC(year, month - 1, day) - Date.UTC(2000, 0, 1)) / dayMs))}`);
  if (dates.length > 8) {
    lines.push(`参考流日（共${dates.length}天）：`);
    for (let i = 0; i < dates.length; i += 8) lines.push(dates.slice(i, i + 8).join('｜'));
  } else if (dates.length) lines.push(`参考流日：${dates.join('｜')}`);
  return lines.join('\n');
}

async function renderMingluZiweiCaption(result: MingluZiweiResult, question: string, currentTime: string,
  legacyAsiaShanghaiDst?: boolean, timingMode?: FortuneTimingMode, legacyFortuneScope?: LegacyFortuneScope) {
  const { data } = result;
  if ('unknown' in data) return retargetMingluPrompt(result.prompt.text, 'ziwei', data, question);
  const timing = await mingluZiweiTiming(data, question, currentTime, legacyAsiaShanghaiDst, timingMode, legacyFortuneScope);
  const blocks = splitPromptQuestion(result.prompt.text).body.split(/\n\n(?=【)/u);
  const index = blocks.findIndex((block) => block.startsWith(`${ziweiTimingHeading}\n`));
  if (index >= 0) blocks.splice(index, 1, timing);
  else if (timing) blocks.splice(blocks.findIndex((block) => block.startsWith('【格局叠合与成败制衡关系】')) + 1, 0, timing);
  return retargetMingluPrompt(blocks.filter(Boolean).join('\n\n'), 'ziwei', data, question);
}

async function ziweiCaption(entry: MingluChart<MingluZiweiResult>, question: string, currentTime: string, legacyAsiaShanghaiDst?: boolean) {
  const captionKey = JSON.stringify([question, entry.chart.data.input.referenceTime ?? currentTime]);
  const cached = entry.captions.get(captionKey);
  if (cached !== undefined) return cached;
  const timingMode = mingluTimingMode();
  const text = await renderMingluZiweiCaption(entry.chart, question, currentTime, legacyAsiaShanghaiDst);
  if (mingluTimingMode() !== timingMode) return text;
  if (entry.captions.size >= 2) entry.captions.delete(entry.captions.keys().next().value!);
  entry.captions.set(captionKey, text);
  return text;
}

async function renderMingluZiwei(result: MingluZiweiResult, question: string, currentTime: string, legacyAsiaShanghaiDst?: boolean) {
  const key = mingluZiweiKey(result.data.input, currentTime, legacyAsiaShanghaiDst ? { legacyAsiaShanghaiDst } : undefined);
  const entry = recentZiweiCharts.get(key);
  // Only the privately computed chart can add a cached caption.
  const text = entry ? await ziweiCaption(entry, question, currentTime, legacyAsiaShanghaiDst)
    : await renderMingluZiweiCaption(result, question, currentTime, legacyAsiaShanghaiDst);
  return { ...result, prompt: { text } };
}

export async function computeMinglu(
  source: MingluSource, question: string, context?: RuntimeContext, currentTime?: string,
  options: MingluCalculationOptions = {},
): Promise<MingluComputed> {
  return copyMingluComputed(await readMingluComputed(source, question, context, currentTime, options));
}

async function readMingluComputed(
  source: MingluSource, question: string, context?: RuntimeContext, currentTime?: string,
  options: MingluCalculationOptions = {},
): Promise<MingluComputed> {
  // Subsystem caches share their charts internally. Copy caller inputs before
  // a calculation can retain them, and copy snapshots at the public boundary.
  const loadDataset = context?.staticDataset;
  let datasetId: number | undefined = loadDataset ? undefined : 0;
  const calculate = () => calculateMinglu(copyMingluComputed(source), question, context, currentTime, options, datasetId);
  if (!currentTime || (context?.asteroidData && source.astroOptions?.includeAsteroids)) {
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
  const timingMode = mingluTimingMode();
  // Preserve nested input key order for the d2 digest.
  const key = JSON.stringify([source, currentTime, options, timingMode, datasetId]);
  let captions = recentMingluCharts.get(key);
  const cached = captions?.get(question);
  if (cached) return cached;
  const base = captions?.values().next().value;
  const computed = base
    ? await withMingluQuestion(base, question, currentTime, { legacyAsiaShanghaiDst: options.legacyAsiaShanghaiDst })
    : await calculate();
  if (mingluTimingMode() !== timingMode) return computed;
  if (!captions) {
    if (recentMingluCharts.size >= 16) recentMingluCharts.delete(recentMingluCharts.keys().next().value!);
    captions = new Map();
    recentMingluCharts.set(key, captions);
  }
  if (captions.size >= 2) captions.delete(captions.keys().next().value!);
  captions.set(question, computed);
  return computed;
}

async function calculateMinglu(
  source: MingluSource,
  question: string,
  context?: RuntimeContext,
  currentTime?: string,
  options?: MingluCalculationOptions,
  datasetId?: number,
) {
  const omitted: Array<{ system: string; reason: string }> = [];
  const { birth, gender, location, referenceTime, include } = source;
  const timingReference = options?.legacyTiming ? currentTime : referenceTime ?? currentTime;
  const legacyDstClock = options?.legacyAsiaShanghaiDst ? { legacyAsiaShanghaiDst: true } : undefined;
  const baziInput = {
    question,
    birth,
    birthRange: source.birthRange,
    gender,
    referenceTime,
    timelineYear: source.timelineYear,
    rules: source.baziRules,
  };
  const { baziResult, patternRelations } = await mingluBazi(baziInput, context, currentTime, legacyDstClock, datasetId);
  const baziChart = baziResult.data.chart;

  // A candidate can supply a range for BaZi and a midpoint clock for the other charts.
  const resolved = baziChart?.basis.precision === 'exact' ? baziChart.basis
    : birth?.clock?.kind === 'exact' ? resolveBirthClock({ ...birth, ...birth.clock }, legacyDstClock)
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

  const legacy = options?.legacy === true;
  const legacyNewIds = new Set<keyof NonNullable<Input['include']>>(['vedic', 'suyao', 'humanDesign', 'maya']);
  const want = (id: Exclude<keyof NonNullable<Input['include']>, 'all'>) =>
    !(legacy && legacyNewIds.has(id)) && includesMingluSystem(include, id);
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
  const astrolabeReason = disabled('astrolabe', '西洋星盘')
    ?? (!civilBirth ? '未提供精确时分秒出生资料，不以候选首秒或中点冒充确定本命盘。'
      : solarYearOverflowReason
        ? solarYearOverflowReason
      : legacy && birth?.calendar === 'lunar' ? '当前仅对公历精确出生直接组装西洋星盘。'
        : !location ? '未提供出生地经纬度，无法计算西洋星盘宫位与四轴。'
          : birth?.timezone === undefined && !birth?.timeZoneId ? '未提供固定时区偏移或 IANA 时区，无法组装西洋星盘。'
            : undefined);
  const astrolabeSource = !astrolabeReason && astronomicalBirth
    ? { question, birth: astronomicalBirth, options: source.astroOptions,
        currentTime: referenceTime ?? currentTime,
        ...(referenceTime && !options?.legacyAstrolabeFlow ? { flow: {
          reference: { kind: 'instant' as const, at: referenceTime },
          techniques: ['transit', 'solar-return', 'profection', 'firdaria'] as Array<'transit' | 'solar-return' | 'profection' | 'firdaria'>,
        } } : {}),
      }
    : undefined;
  const vedicSource = want('vedic') && !solarYearOverflowReason && astronomicalBirth ? { question, birth: astronomicalBirth, referenceTime } : undefined;
  const historicalDst = usedChinaDstCorrection && birth?.applyChinaDst;
  const civilExactBirth = birth && resolved && localTime && (() => {
    const timezone = historicalDst ? 9 : birth.timezone;
    return {
      ...(usedChinaDstCorrection ? getCivilDateTimeAtFixedOffset(new Date(resolved.utcTimestamp), 9) : localTime),
      ...(timezone !== undefined ? { timezone } : {}),
      ...(birth.timeZoneId !== undefined ? { timeZoneId: birth.timeZoneId } : {}),
    };
  })();
  // 日期型宿曜取当地正午以定位恒星真宿。当地正午无唯一瞬时时保留其他子盘。
  const suyaoNoonUnavailable = want('suyao') && !solarYearOverflowReason && !civilBirth && solarYmd && birth?.timeZoneId
    && listCivilTimeCandidates({ ...solarYmd, hour: 12, minute: 0, second: 0, timeZoneId: birth.timeZoneId }).length !== 1;
  const suyaoBirth = civilExactBirth ?? dateBirth;
  const suyaoSource = want('suyao') && !solarYearOverflowReason && !suyaoNoonUnavailable && suyaoBirth
    ? { question, person1: suyaoBirth } : undefined;
  const legacySuyaoSource = suyaoSource && dateBirth && !sameJsonValue(suyaoBirth, dateBirth)
    ? { question, person1: dateBirth } : undefined;
  // Qizheng resolves its palace clock and its civil solar day separately.
  let qizhengBirth: Omit<Parameters<typeof qizheng>[0]['birth'], 'latitude' | 'longitude'> | undefined = civilBirth;
  if (!legacy && !options?.legacyQizhengBirth && resolved && civilExactBirth) {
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
    () => mingluZiwei({ question, currentTime, birth: birth!, gender: gender!, referenceTime, rules: source.ziweiRules }, currentTime, legacyDstClock)),
    run('西洋星盘', astrolabeReason,
    () => mingluAstrolabe(astrolabeSource!, context, legacyDstClock)),
    run('八宅命卦', disabled('bazhai', '八宅命卦')
      ?? (!solarYmd ? '仅提供 birthRange 时不推断单一年份命卦。'
        : solarYearOverflowReason
          ? solarYearOverflowReason
        : !gender ? '未提供性别，无法计算八宅命卦。'
          : legacy && birth?.calendar === 'lunar' ? '命卦立春换年按公历出生资料核对；当前未直接换算农历。'
            : undefined),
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
    want('qizheng') ? run('七政四余',
      legacy
        ? (!birth || birth.clock.kind !== 'exact' ? '未提供精确时分秒出生资料，无法直接排定七政四余本命盘。'
          : birth.calendar === 'lunar' ? '当前仅对公历精确出生直接组装七政四余。'
            : !location ? '未提供出生地经纬度，无法计算七政四余命度与宫位。'
              : birth.timezone === undefined && !birth?.timeZoneId ? '未提供固定时区偏移或 IANA 时区，无法组装七政四余。'
                : undefined)
        : (!civilBirth ? missingExact : !location ? missingLocation : undefined),
      () => mingluQizheng({
        question, currentTime,
        birth: {
          ...qizhengBirth!, latitude: location!.latitude, longitude: location!.longitude,
          ...(birth?.timeStandard ? { timeStandard: birth.timeStandard } : {}),
        },
        options: source.qizhengOptions,
        ...(referenceTime
          ? (legacy
            ? { flow: { kind: 'year' as const, year: resolveLocalYear(referenceTime, birth?.timeZoneId, birth?.timezone) } }
            : { flow: { kind: 'instant', at: referenceTime }, ...(gender ? { gender } : {}) })
          : {}),
      }, context, legacyDstClock)) : null,
    want('qimenLifetime') ? run('奇门终身局', !civilBirth ? (legacy ? '未提供精确时分秒出生资料，无法直接排定奇门终身局。' : missingExact) : undefined,
      () => mingluLifetime({
        question,
        birth: {
          ...civilBirth!,
          ...(birth?.timeStandard ? { timeStandard: birth.timeStandard } : {}),
          ...(useTrueSolarTime ? { longitude: birth?.longitude } : {}),
        },
        ...(gender ? { gender } : {}),
        ...(source.qimenJuMethod ? { juMethod: source.qimenJuMethod } : {}),
      }, referenceTime ?? currentTime ?? '2026-01-01T00:00:00.000Z', legacyDstClock)) : null,
    want('vedic') ? run('印度占星', !civilBirth ? missingExact : solarYearOverflowReason ?? (!location ? missingLocation : Math.abs(location.latitude) === 90 ? '地理极点无法确定完整印占命宫。' : undefined),
      async () => {
        const calculate = async () => (await import('./vedic')).vedic(vedicSource!, currentTime);
        const anchor = referenceTime ?? currentTime;
        return anchor ? reuseMingluChart(recentVedicCharts, JSON.stringify([vedicSource, anchor]), calculate) : calculate();
      }) : null,
    want('suyao') ? run('宿曜占星', !dateBirth ? missingDay : suyaoNoonUnavailable
      ? '出生时辰未知，且当地正午不存在或有多个瞬时，无法定位恒星真宿。' : solarYearOverflowReason,
      async () => {
        const calculate = async () => (await import('./suyao')).suyao(suyaoSource!, timingReference);
        if (!timingReference) return calculate();
        // Suyao uses the consultation's local date, including historical offsets.
        const referenceDate = civilDateAtReference(timingReference, suyaoSource!.person1, 8);
        return reuseMingluChart(recentSuyaoCharts, JSON.stringify([suyaoSource, referenceDate]), calculate, 32);
      }) : null,
    want('humanDesign') ? run('人类图', !civilBirth ? missingExact
      : solarYearOverflowReason
      ?? (useTrueSolarTime && location?.longitude === undefined && birth?.longitude === undefined ? '真太阳时需提供出生地经度。' : undefined),
      async () => {
        const calculate = async () => (await import('./human-design')).humanDesign(humanDesignSource!, timingReference);
        return timingReference
          ? reuseMingluChart(recentHumanDesignCharts, JSON.stringify([humanDesignSource, timingReference]), calculate) : calculate();
      }) : null,
    want('maya') ? run('玛雅历', !solarYmd ? missingDay : solarYearOverflowReason,
      async () => {
        const calculate = async () => (await import('./maya')).maya(mayaSource!, timingReference);
        if (!timingReference) return calculate();
        const referenceDate = civilDateAtReference(timingReference, mayaSource!.person1);
        return reuseMingluChart(recentMayaCharts, JSON.stringify([mayaSource, referenceDate]), calculate, 32);
      }) : null,
  ]);

  return {
    chinaDstBasis, baziResult, baziQuestion: question, patternRelations, ziweiResult, bazhaiResult, qimenLifetimeResult, omitted,
    vedicResult, suyaoResult, humanDesignResult, mayaResult,
    subsystemSources: { astrolabeSource, vedicSource, suyaoSource, legacySuyaoSource, humanDesignSource, mayaSource, mayaDateOnly, civilExactBirth, timingReference, currentTime },
    astrolabeResult: astrolabeResult && {
      ...astrolabeResult, data: { ...astrolabeResult.data, basis: { ...astrolabeResult.data.basis, ...chinaDstBasis } },
    },
    qizhengResult: qizhengResult && {
      ...qizhengResult, data: { ...qizhengResult.data, basis: { ...qizhengResult.data.basis, ...chinaDstBasis } },
    },
  };
}

export type MingluComputed = Awaited<ReturnType<typeof calculateMinglu>>;

async function mingluBazi(input: Parameters<typeof baziIndependent>[0], context?: RuntimeContext, currentTime?: string,
  legacyClock?: Parameters<typeof baziIndependent>[3], datasetId?: number): Promise<MingluBaziChart> {
  const calculate = async () => {
    const baziResult = await baziIndependent(input, context, currentTime, legacyClock);
    return { baziResult, patternRelations: baziResult.data.chart ? buildPatternRelations(baziResult.data.chart) : undefined };
  };
  const timestamp = Date.parse(currentTime ?? '');
  if (datasetId === undefined || !Number.isFinite(timestamp) ||
    input.birth?.clock.kind !== 'exact' || input.birthRange || input.dailyRange) return calculate();
  const timingMode = mingluTimingMode();
  const { referenceTime, ...natal } = input;
  const reference = referenceTime ? Date.parse(referenceTime) : NaN;
  const useReferenceHour = !!referenceTime && Number.isSafeInteger(reference) && reference % 1000 === 0;
  const key = JSON.stringify([natal, useReferenceHour ? Math.floor(reference / HOUR_MS) : referenceTime, legacyClock, datasetId, timingMode]);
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
    const timing = renderBaziCompactTiming(baziResult.data, patternRelations, input.question, currentTime);
    const { questionSection } = splitPromptQuestion(baziResult.prompt.text);
    const prompt = { text: `${replaceMingluBaziTiming(baziResult, timing)}\n\n${questionSection}` };
    const updated = { baziResult: { ...baziResult, prompt }, patternRelations, captionKey: caption };
    recentBaziCharts.set(key, updated);
    return updated;
  }
  const result = await calculate();
  if (mingluTimingMode() === timingMode) {
    if (recentBaziCharts.size >= rotatingChartLimit) recentBaziCharts.delete(recentBaziCharts.keys().next().value!);
    recentBaziCharts.set(key, { ...result, captionKey: captionKey(result.baziResult.data) });
  }
  return result;
}

function mingluBaziTiming(computed: MingluComputed, question: string) {
  return computed.patternRelations
    ? renderBaziCompactTiming(computed.baziResult.data, computed.patternRelations, question, computed.subsystemSources.currentTime)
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
  const localYear = (timestamp: number) => new Date(timestamp + 8 * HOUR_MS).getUTCFullYear();
  const cycles = !timing && priorTiming ? fortune.cycles.map((cycle) =>
    `${cycle.index + 1}：${cycle.ganZhi}（${cycle.pillar.tenGod}/${cycle.pillar.hiddenStems[0]?.tenGod ?? ''}，${cycle.pillar.naYin}，${cycle.pillar.lifeStage}），${localYear(cycle.startTimestamp)}–${localYear(cycle.endTimestamp)}年`) : [];
  blocks[index] = timing ? heading : cycles.length
    ? [heading, cycles.slice(0, 4).join('；'), cycles.slice(4, 8).join('；'), cycles.slice(8, 12).join('；')].filter(Boolean).join('\n')
    : blocks[index];
  blocks.splice(index + 1, priorTiming ? 1 : 0, ...(timing ? [timing] : []));
  return blocks.join('\n\n');
}

function retargetMingluPrompt(text: string, method: Method, data: unknown, question: string) {
  const blocks = splitPromptQuestion(text).body.split(/\n\n(?=【)/u);
  const index = blocks.findIndex((block) => block.startsWith('【局势要点】\n'));
  const digest = buildMethodSituationDigest(method, data, question);
  blocks.splice(index === -1 ? 1 : index, index === -1 ? 0 : 1, ...(digest.length ? [`【局势要点】\n${digest.join('\n')}`] : []));
  return [...blocks, `【问题】\n${question}`].join('\n\n');
}

async function withMingluQuestion(computed: MingluComputed, question: string, currentTime: string,
  { legacyAsiaShanghaiDst, aggregateOnly, timingMode, legacyFortuneScope }: {
    legacyAsiaShanghaiDst?: boolean; aggregateOnly?: boolean; timingMode?: FortuneTimingMode;
    legacyFortuneScope?: LegacyFortuneScope;
  }) {
  const { baziResult, ziweiResult, astrolabeResult, qizhengResult, qimenLifetimeResult } = computed;
  const retarget = <T extends { data: unknown; prompt: { text: string } }>(method: Method, result: T | null) => result && ({
    ...result, prompt: { text: retargetMingluPrompt(result.prompt.text, method, result.data, question) },
  });
  const { subsystemSources } = computed;
  const withQuestion = <T extends { question: string }>(source: T | undefined) => source && ({ ...source, question });
  // Ziwei carries the overrides explicitly. The remaining captions render synchronously.
  const withScope = <T>(render: () => T) =>
    withMingluTimingMode(timingMode, () => withLegacyFortuneScope(legacyFortuneScope, render));
  const baziTiming = withScope(() => retimeMingluBazi(computed, question));
  const ziwei = ziweiResult && (timingMode === undefined && legacyFortuneScope === undefined
    ? await renderMingluZiwei(ziweiResult, question, currentTime, legacyAsiaShanghaiDst)
    : { ...ziweiResult, prompt: { text: await renderMingluZiweiCaption(ziweiResult, question, currentTime, legacyAsiaShanghaiDst, timingMode, legacyFortuneScope) } });
  const followup = withScope(() => ({
    ...computed,
    baziQuestion: question,
    baziResult: { ...baziResult, prompt: { text: aggregateOnly ? baziTiming : retargetMingluPrompt(baziTiming, 'bazi', baziResult.data, question) } },
    ziweiResult: ziwei,
    astrolabeResult: astrolabeResult && { ...astrolabeResult, prompt: mingluAstrolabeCaption(astrolabeResult, question, legacyAsiaShanghaiDst, legacyFortuneScope) },
    qizhengResult: qizhengResult && { ...qizhengResult, prompt: mingluQizhengCaption(qizhengResult, question, currentTime, legacyAsiaShanghaiDst, legacyFortuneScope) },
    qimenLifetimeResult: qimenLifetimeResult && { ...qimenLifetimeResult, prompt: renderQimenLifetime(qimenLifetimeResult.data, question, undefined, computed.baziResult.data.input.referenceTime ?? currentTime) },
  } satisfies MingluComputed));
  // Minglu discards subsystem digests and question tails. Only a full computed
  // result needs them updated for systems whose sections stay the same.
  if (aggregateOnly) return followup;
  return {
    ...followup,
    bazhaiResult: retarget('bazhai', computed.bazhaiResult),
    vedicResult: retarget('vedic', computed.vedicResult),
    suyaoResult: retarget('suyao', computed.suyaoResult),
    humanDesignResult: retarget('human-design', computed.humanDesignResult),
    mayaResult: retarget('maya', computed.mayaResult),
    subsystemSources: {
      ...subsystemSources,
      astrolabeSource: withQuestion(subsystemSources.astrolabeSource), vedicSource: withQuestion(subsystemSources.vedicSource),
      suyaoSource: withQuestion(subsystemSources.suyaoSource), legacySuyaoSource: withQuestion(subsystemSources.legacySuyaoSource),
      humanDesignSource: withQuestion(subsystemSources.humanDesignSource), mayaSource: withQuestion(subsystemSources.mayaSource),
    },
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

export function buildCrossSynthesis(
  computed: MingluComputed,
  topic: NonNullable<NonNullable<Input['prompt']>['topic']>,
  depth: ReturnType<typeof extractMingluDepth>,
  compat?: { legacyEastern?: boolean; legacyDimensions?: boolean },
) {
  const legacyEastern = compat?.legacyEastern;
  const legacyDimensions = compat?.legacyDimensions;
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

  const charts = [
    ['bazi', computed.baziResult],
    ['ziwei', computed.ziweiResult],
    ['astrolabe', computed.astrolabeResult],
    ['qizheng', computed.qizhengResult],
    ['qimen-lifetime', computed.qimenLifetimeResult],
    ['vedic', computed.vedicResult],
    ['suyao', computed.suyaoResult],
    ['human-design', computed.humanDesignResult],
  ] as const;
  const computedSystems: HecanSystemId[] = [];
  const computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {};
  for (const [id, result] of charts) {
    if (!result) continue;
    computedSystems.push(id);
    computedMap[id] = { systemId: id, payload: { ...result.data.input }, result };
  }
  const corroborations = evaluateHecanCorroborations({ computedSystems, computedMap, legacyEastern });
  const timingFor = (id: HecanSystemId) => {
    const entry = computedMap[id];
    return entry ? extractCompactTimingLine(id, entry) : null;
  };
  const qizhengPalaces = (names: readonly string[]) => qizhengData ? names.flatMap((name) => {
    const palace = qizhengData.twelvePalaces.find((p) => p.palace === name);
    if (!palace) return [];
    const ruler = QIZHENG_PALACE_RULERS[palace.signBranch];
    const rulerStar = qizhengData.stars.find((star) => qizhengStarName(star.name) === qizhengStarName(ruler));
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
  const timing = {
    id: 'timing',
    label: '流年大运与阶段节奏',
    baziFocus: legacyDimensions ? baziTiming?.replace(/(流年..（)[^）]+）$/, '$1）') ?? '参见八字运限资料' : baziTiming,
    ziweiFocus: timingFor('ziwei'),
    astrolabeFocus: joinHecanAnchors(
      annual && `年小限第${annual.house}宫${annual.signZh}·年主${annual.lordZh}`,
      solarReturn && `当前太阳返照 ${solarReturn}`,
      transit && `${transit.movingName}${transit.label}本命${transit.natalName}`,
    ) || null,
    qizhengFocus: depth.qizheng.limit || null,
    qimenFocus: qimenData && !legacyEastern ? describeQimenLifetimeTiming(qimenData, Date.parse(computed.subsystemSources.timingReference ?? '')) : null,
    bazhaiFocus: null,
    vedicFocus: depth.vedic.transit ? timingFor('vedic') : null,
    suyaoFocus: depth.suyao.timing || null,
    humanDesignFocus: joinHecanAnchors(depth.humanDesign.returns, depth.humanDesign.transit) || null,
    mayaFocus: joinHecanAnchors(depth.maya.annual, depth.maya.castle) || null,
  };

  const topicDimension = topic === 'family' || topic === 'health' ? (() => {
    const theme = topic === 'family' ? baziZiweiThemes.find(({ id }) => id === 'family')! : baziZiweiThemes.find(({ id }) => id === 'wellbeing')!;
    const labels = { year: '年', month: '月', day: '日', hour: '时' };
    const pillars = baziChart && theme.pillars.map((position) => {
      const { ganZhi, tenGod, hiddenStems } = baziChart.pillars[position];
      return `${labels[position]}柱${ganZhi}（${tenGod}；藏${hiddenStems.map(({ stem, tenGod }) => stem + tenGod).join('、')}）`;
    }).join('、');
    const ziweiFocus = ziweiExact && theme.palaces.map((name) => {
      const palace = ziweiExact.natal.palaces.find((item) => item.name === name);
      if (!palace) return '';
      const stars = palace.majorStars.map(({ name, brightness }) => name + (brightness ?? '')).join('、');
      return `${name}宫${palace.earthlyBranch}（${stars || '借对宫'}）`;
    }).filter(Boolean).join('、');
    return {
      id: topic,
      label: topicLabels[topic],
      baziFocus: baziChart && joinHecanAnchors(
        pillars,
        topic === 'health' ? `月令${baziChart.pillars.month.zhi}、日主${baziChart.strength.status}；调候取向${baziChart.climateDecision.referenceOrder.join('、') || '未列'}` : null,
      ),
      ziweiFocus,
      astrolabeFocus: null,
      qizhengFocus: qizhengPalaces(topic === 'family' ? ['父母', '兄弟', '男女', '田宅'] : ['疾厄', '福德']),
      qimenFocus: null,
      bazhaiFocus: null,
      vedicFocus: null,
      suyaoFocus: null,
      humanDesignFocus: null,
      mayaFocus: null,
    };
  })() : null;
  const timingAnchors = [timing.astrolabeFocus, timing.qizhengFocus, timing.qimenFocus, timing.vedicFocus, timing.suyaoFocus, timing.humanDesignFocus, timing.mayaFocus];
  const hasTiming = legacyDimensions
    ? topic === 'timing' || timingAnchors.some(Boolean)
    : [timing.baziFocus, timing.ziweiFocus, ...timingAnchors].some(Boolean);
  const dimensions = [
    {
      id: 'temperament',
      label: '本命心性与能量分布',
      baziFocus: baziChart
        ? `日主${baziChart.pillars.day.gan}${baziChart.pillars.day.stemElement}（旺衰${baziChart.strength.status}，格局${baziChart.patternOverview.pattern}，主用${baziChart.usefulGod.useful}）`
        : '出生时段未定（见各候选四柱与用神方向）',
      ziweiFocus: ziweiExact
        ? `命宫${ziweiExact.natal.soulBranch}（${ziweiExact.natal.palaces.find((p) => p.name === '命宫')?.majorStars.map((s) => s.name).join('、') || '无主星'}）、身宫${ziweiExact.natal.bodyBranch}、${ziweiExact.natal.fiveElementsClass}`
        : null,
      astrolabeFocus: astroData
        ? `太阳${astroData.points.find((p) => p.id === 'sun')?.sign ?? ''}、月亮${astroData.points.find((p) => p.id === 'moon')?.sign ?? ''}、上升${astroData.angles.find((a) => a.id === 'asc')?.sign ?? ''}；四元素分布${astroData.distributions.elements.map((e) => `${e.label}${e.members.length}`).join('/')}`
        : null,
      qizhengFocus: qizhengData
        ? `命宫${qizhengData.twelvePalaces.find((p) => p.palace === '命宫')?.signBranch ?? ''}宫（命主${qizhengData.mingZhu}，度主${qizhengData.mingDu.duZhu}）`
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
    },
    {
      id: 'career-wealth',
      label: '事业与财富通道',
      baziFocus: baziChart
        ? `月柱${baziChart.pillars.month.ganZhi}（${baziChart.pillars.month.tenGod}）、时柱${baziChart.pillars.hour.ganZhi}（${baziChart.pillars.hour.tenGod}）；喜用五行${baziChart.usefulGod.favorableWuxing.join('、') || '待定'}`
        : '需先确定出生时辰以核对时柱与最终用神落位',
      ziweiFocus: ziweiExact
        ? `官禄宫（${ziweiExact.natal.palaces.find((p) => p.name === '官禄')?.majorStars.map((s) => s.name).join('、') || '借对宫'}）、财帛宫（${ziweiExact.natal.palaces.find((p) => p.name === '财帛')?.majorStars.map((s) => s.name).join('、') || '借对宫'}）`
        : null,
      astrolabeFocus: astroData
        ? `天顶${astroData.angles.find((a) => a.id === 'mc')?.sign ?? ''}；第10宫星体：${astroData.points.filter((p) => p.house === 10).map((p) => p.name).join('、') || '无'}；第2宫星体：${astroData.points.filter((p) => p.house === 2).map((p) => p.name).join('、') || '无'}`
        : null,
      qizhengFocus: qizhengData ? joinHecanAnchors(legacyEastern ? '参考七政官禄宫/财帛宫星曜躔度与恩难' : qizhengPalaces(['官禄', '财帛']), depth.qizheng.patterns) : null,
      qimenFocus: qimenData?.stages ? `终身局分 ${qimenData.stages.length} 个阶段（详见奇门终身局分节）` : null,
      bazhaiFocus: bazhaiData
        ? `生气方：${bazhaiData.mingPalaces.map((m) => m.palaces.find((p) => p.label === '生气')?.direction ?? '').join('/')}；延年方：${bazhaiData.mingPalaces.map((m) => m.palaces.find((p) => p.label === '延年')?.direction ?? '').join('/')}`
        : null,
      vedicFocus: vedicData
        ? joinHecanAnchors(`灵魂星${vedicData.atmakaraka.zhName}（D1 第${vedicData.atmakaraka.houseD1}宫），参考达莎大运`, depth.vedic.career)
        : null,
      suyaoFocus: null,
      humanDesignFocus: null,
      mayaFocus: mayaData ? `${mayaData.wavespell.nameZh}波符第${mayaData.wavespell.day}天` : null,
    },
    {
      id: 'relationships',
      label: '情感与合作结构',
      baziFocus: baziChart
        ? `日支夫妻宫${baziChart.pillars.day.zhi}（藏${baziChart.pillars.day.hiddenStems.map((h) => `${h.stem}${h.tenGod}`).join('、')}）`
        : `日支候选：${computed.baziResult.data.unknown?.possible.day.map((gz) => gz[1]).join('、') ?? '跨日界多候选'}`,
      ziweiFocus: ziweiExact
        ? `夫妻宫（${ziweiExact.natal.palaces.find((p) => p.name === '夫妻')?.majorStars.map((s) => s.name).join('、') || '借对宫'}）、福德宫（${ziweiExact.natal.palaces.find((p) => p.name === '福德')?.majorStars.map((s) => s.name).join('、') || '借对宫'}）`
        : null,
      astrolabeFocus: astroData
        ? `下降点${astroData.angles.find((a) => a.id === 'desc')?.sign ?? ''}；金星${astroData.points.find((p) => p.id === 'venus')?.sign ?? ''}（第${astroData.points.find((p) => p.id === 'venus')?.house ?? ''}宫）、第7宫星体：${astroData.points.filter((p) => p.house === 7).map((p) => p.name).join('、') || '无'}`
        : null,
      qizhengFocus: legacyEastern && qizhengData ? '参考七政夫妻宫主星与难星照临' : qizhengPalaces(['妻妾']),
      qimenFocus: null,
      bazhaiFocus: null,
      vedicFocus: vedicData ? joinHecanAnchors(`D9 上升${vedicData.lagna.d9SignZh}、金星${vedicData.grahas.venus.d9SignZh}`, depth.vedic.relationship, depth.vedic.dosha) : null,
      suyaoFocus: depth.suyao.natal || null,
      humanDesignFocus: humanDesignData
        ? `人生角色${humanDesignData.profile.code}、${humanDesignData.definition.nameZh}、${humanDesignData.definedChannels.length} 条通道`
        : null,
      mayaFocus: null,
    },
    ...(topicDimension && !legacyDimensions ? [topicDimension] : []),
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
    note: '跨体系对照整理各盘的同题观察点；同源互证按出生瞬时对齐，并保留各自计算口径。',
  };
}

export const depthGlossary = {
  qizhengPatterns: { term: '七政古典格局', category: '七政四余', pinyin: 'gǔ diǎn gé jú', shortDesc: '按十一曜躔度、宫位、照会与制化条件检验的传统格局。', fullDesc: '以盘面实际命中的格局及证据为准，结合星曜状态和成立条件解读。', relatedTerms: ['恩用仇难', '命度'] },
  measuredLimit: { term: '实测洞微限度', category: '七政四余', pinyin: 'dòng wēi xiàn dù', shortDesc: '按本命命度、年分和宿界定位当前限宫、宫主与限度主星。', fullDesc: '限主由限宫地支定，限度主星由行限所躔星宿定。', relatedTerms: ['洞微大限', '命度'] },
  sav: { term: '八分盘（Ashtakavarga）', category: '印度占星', pinyin: 'bā fēn pán', shortDesc: '按七曜与上升的相对落点累加吉点，再按本命宫序列出各宫点数。', fullDesc: '总吉点为 Sarvashtakavarga，比较本命宫位强弱时仍需合看宫主与达莎。', relatedTerms: ['恒星黄道', '达莎大运'] },
  gochara: { term: 'Gochara 行运', category: '印度占星', pinyin: 'Gochara', shortDesc: '按参考瞬时定位恒星黄道过境，并以本命月亮或命宫起算相对宫位。', fullDesc: '土星按月亮起宫区分 Sade Sati 和 Dhaiya。木星结合所在宫位、受阻状态与吉点评估。', relatedTerms: ['恒星黄道', '八分盘（Ashtakavarga）'] },
  dosha: { term: 'Dosha 煞格', category: '印度占星', pinyin: 'Dosha', shortDesc: '按传统规则检验火星煞与时蛇煞，并列出豁免或成局状态。', fullDesc: '火星煞以命宫、月亮与金星为参照。时蛇煞检验七曜与交点轴的相对位置。', relatedTerms: ['D9九分盘'] },
  suyaoNatal: { term: '二十八宿演禽', category: '宿曜', pinyin: 'èr shí bā xiù yǎn qín', shortDesc: '按出生公历日期查黄历值日宿，使用中国传统二十八宿全表。', fullDesc: '演禽值日宿与宿曜农历查表宿、Lahiri 恒星月亮真宿各有独立口径。', relatedTerms: ['本命二十七宿', '农历宿与天文真宿'] },
  suyaoTiming: { term: '流年宿与凌犯', category: '宿曜', pinyin: 'liú nián xiù yǔ líng fàn', shortDesc: '流年宿按农历年查取，凌犯期间按当月朔日查表。', fullDesc: '参考日落入凌犯期间时，按流日三九关系检查六害宿及极性变化。', relatedTerms: ['本命二十七宿'] },
  hdReturns: { term: '四大生命回归', category: '人类图', pinyin: 'sì dà shēng mìng huí guī', shortDesc: '以太阳、土星、凯龙回归和天王星对分的精确交会标记阶段。', fullDesc: '交会发生在具体星历时刻，逆行可能造成多次交会。', relatedTerms: ['定义与通道'] },
  hdTransit: { term: '每日过境叠盘', category: '人类图', pinyin: 'měi rì guò jìng dié pán', shortDesc: '将过境闸门与本命闸门叠加，观察临时接通与中心定义变化。', fullDesc: '过境星体须以所列参考瞬时为准，临时变化与本命结构分别解读。', relatedTerms: ['定义与通道', '内在权威'] },
  mayaAnnual: { term: '个人流年 Kin', category: '玛雅历', pinyin: 'gè rén liú nián Kin', shortDesc: 'Dreamspell 中按生日换年推算的个人年度印记。', fullDesc: '二月二十九日出生按二月二十八日换年，个人印记与十三月亮历公共流年印记各自计算。', relatedTerms: ['卓尔金Kin', '波符'] },
  mayaCastle: { term: '52年四城堡', category: '玛雅历', pinyin: 'sì chéng bǎo', shortDesc: '个人 52 年周期内依序经历的四个 13 年阶段。', fullDesc: '以生日换年后的年龄确定城堡及阶段内年序。', relatedTerms: ['个人流年 Kin', '波符'] },
} satisfies Record<string, MingluGlossaryEntry>;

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
  const additionalTerms = [
    ...(baziData.chart?.extraPalaces ? ['三垣'] : []),
    ...(hasExternalPattern ? ['外格'] : []),
    ...(baziData.input.birth?.clock.kind === 'unknown' && baziData.unknown ? ['三柱降级'] : []),
    ...(qizheng ? ['命度', '恩用仇难', '四余'] : []),
    ...(qizheng?.timeLords ? ['洞微大限'] : []),
    ...(qimen?.baseChart ? ['值符值使', '奇门空亡'] : []),
    ...(qimen?.personalMarkers.some((marker) => marker.markerType === 'yearStem') ? ['年命落宫'] : []),
    ...(computed.vedicResult ? ['恒星黄道', '纳沙特拉', '达莎大运', 'D9九分盘', '灵魂星'] : []),
    ...(computed.suyaoResult ? ['本命二十七宿', '农历宿与天文真宿'] : []),
    ...(computed.humanDesignResult ? ['能量类型与策略', '内在权威', '人生角色', '定义与通道'] : []),
    ...(computed.mayaResult ? ['卓尔金Kin', '银河音调', '波符'] : []),
  ];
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
    const hasOtherSystems = Boolean(
      computed.astrolabeResult
        || computed.qizhengResult
        || computed.qimenLifetimeResult
        || computed.vedicResult
        || computed.suyaoResult
        || computed.humanDesignResult
        || computed.mayaResult
        || computed.bazhaiResult,
    );
    const boundaryNotes: string[] = [];
    if (!crossSynthesis.baziZiweiCorroboration && computed.ziweiResult) {
      const alignmentReason = crossSynthesis.baziZiweiAlignment?.kind === 'incompatible'
        ? `${crossSynthesis.baziZiweiAlignment.reason}（不可强行并盘互证）`
        : '当前出生时刻未锁定单一确切瞬时或双盘资料不完整（无法比较/依据不足），不作单盘跨盘互证裁定。';
      boundaryNotes.push(`- 八字×紫微互证边界：${alignmentReason}`);
    }
    if (hasOtherSystems) {
      boundaryNotes.push(
        '- 多体系独立边界：西洋星盘、七政四余、奇门终身局、八宅命卦等与八字/紫微口径不同、无共同量纲（无法比较/依据不足），不生成跨术数投票、共振分数或合并结论，请仅按各体系独立盘面事实分别参考。',
      );
    }
    if (computed.bazhaiResult && !source.house) {
      boundaryNotes.push(
        '- 八宅资料边界：当前未提供住宅坐山或宅内方位测量，仅列出个人命卦与八方吉凶对照，不构成完整阳宅勘测结论。',
      );
    }
    if (crossSynthesis.directionConflicts.length) {
      for (const conflict of crossSynthesis.directionConflicts.slice(0, 3)) {
        boundaryNotes.push(`- 跨体系方位权衡提示：${conflict}。`);
      }
    }
    const timingCorroboration = crossSynthesis.baziZiweiCorroboration?.timing;
    const synthesisText = [
      `【跨体系同题合参对照（${crossSynthesis.topicLabel}）】`,
      ...(timingCorroboration ? [formatBaziZiweiTiming(timingCorroboration)] : []),
      ...crossSynthesis.dimensions.map((dim) => [
        `- **${dim.label}**：`,
        `  - 八字：${dim.baziFocus}`,
        ...(dim.ziweiFocus ? [`  - 紫微：${dim.ziweiFocus}`] : []),
        ...(dim.astrolabeFocus ? [`  - 西洋星盘：${dim.astrolabeFocus}`] : []),
        ...(dim.qizhengFocus ? [`  - 七政四余：${dim.qizhengFocus}`] : []),
        ...(dim.qimenFocus ? [`  - 奇门终身局：${dim.qimenFocus}`] : []),
        ...(dim.bazhaiFocus ? [`  - 八宅命卦：${dim.bazhaiFocus}`] : []),
        ...(dim.vedicFocus ? [`  - 印度占星：${dim.vedicFocus}`] : []),
        ...(dim.suyaoFocus ? [`  - 宿曜占星：${dim.suyaoFocus}`] : []),
        ...(dim.humanDesignFocus ? [`  - 人类图：${dim.humanDesignFocus}`] : []),
        ...(dim.mayaFocus ? [`  - 玛雅历：${dim.mayaFocus}`] : []),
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
          const baziExcerpts = baziData.chart
            ? selectBaziClassics(
                baziData.chart.pillars.day.gan,
                baziData.chart.patternOverview.pattern || baziData.chart.ordinaryPattern.candidate,
                baziData.chart.pillars.month.zhi,
                {
                  climateApplicability: baziData.chart.climate.applicability,
                  climateMissingInputs: [...new Set(baziData.chart.climate.candidates.flatMap((c) => c.missingInputs))],
                  climateConflicts: baziData.chart.climateDecision.conflicts.map(
                    (id) => baziData.chart!.climate.candidates.find((c) => c.id === id)?.label ?? '调候候选存在冲突',
                  ),
                  patternStatus: baziData.chart.patternEvidence.decision?.status,
                  patternReason: baziData.chart.patternEvidence.decision?.reason,
                },
              )
            : baziData.unknown?.segments.flatMap((s) =>
                selectBaziClassics(
                  s.pillars.day.gan,
                  s.patternOverview.pattern || s.ordinaryPattern.candidate,
                  s.pillars.month.zhi,
                  {
                    climateApplicability: s.climate.applicability,
                    climateMissingInputs: [...new Set(s.climate.candidates.flatMap((c) => c.missingInputs))],
                    climateConflicts: s.climateDecision.conflicts.map(
                      (id) => s.climate.candidates.find((c) => c.id === id)?.label ?? '调候候选存在冲突',
                    ),
                    patternStatus: s.patternEvidence.decision?.status,
                    patternReason: s.patternEvidence.decision?.reason,
                    isUnknownTime: true,
                  },
                ),
              ) ?? [];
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
    const promptText = [
      `【命录综合资料（V2 聚合）】\n${source.gender === 'male' ? '性别：乾造（男）；' : source.gender === 'female' ? '性别：坤造（女）；' : ''}主题：${topicLabels[topic]}；详略：${detailMode === 'full' ? '完整' : '精简'}。`,
      digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
      ...(southernHemisphereNote ? [`【南半球节令对照说明】\n${southernHemisphereNote}`] : []),
      ...(computed.chinaDstBasis ? [`【出生时间校正】\n统一按中国历史夏令时回拨一小时，排盘钟表 ${computed.chinaDstBasis.localDateTime}。`] : []),
      synthesisText,
      ...sections.map((section) => `【${section.title}】\n${section.markdown}`),
      omittedText ? `【未计算项目与原因】\n${omittedText}` : '',
      glossaryText,
      classics,
      `【任务】\n围绕「${topicLabels[topic]}」分开陈述各已计算体系的盘面依据、成立条件与资料缺口；未计算项目不得凭空补造。\n\n【问题】\n${question}`,
    ].filter(Boolean).join('\n\n');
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
  const followup = await withMingluQuestion(computed, question, currentTime, { aggregateOnly: true, timingMode });
  return withMingluTimingMode(timingMode, () => prepareMingluRender(source, followup, question, options).renderPrompt());
}

const recentMingluReplays = new WeakMap<MingluComputed, {
  key: string;
  saved: ReturnType<typeof prepareMingluRender>;
  savedOptions: Input['prompt'];
  prompt?: { key: string; text: string };
}>();

export async function prepareMingluReplay(source: MingluSource, {
  originalQuestion, savedOptions, question, options, currentTime, issuanceMode, legacyFortuneScope,
}: {
  originalQuestion: string; savedOptions: Input['prompt']; question: string; options: Input['prompt'];
  currentTime: string; issuanceMode: FortuneTimingMode; legacyFortuneScope?: LegacyFortuneScope;
}, context?: RuntimeContext) {
  const calculationMode = mingluTimingMode();
  const computed = await readMingluComputed(source, originalQuestion, context, currentTime);
  const key = JSON.stringify([originalQuestion, savedOptions, currentTime, issuanceMode, legacyFortuneScope]);
  let entry = recentMingluReplays.get(computed);
  if (entry?.key !== key) {
    const savedComputed = !legacyFortuneScope && issuanceMode === calculationMode && issuanceMode === mingluTimingMode() ? computed
      : await withMingluQuestion(computed, originalQuestion, currentTime, { aggregateOnly: true, timingMode: issuanceMode, legacyFortuneScope });
    const stableOptions = savedOptions && { ...savedOptions };
    const saved = withMingluTimingMode(issuanceMode, () =>
      withLegacyFortuneScope(legacyFortuneScope, () =>
        prepareMingluRender(copyMingluComputed(source), savedComputed, originalQuestion, stableOptions)));
    entry = { key, saved, savedOptions: stableOptions };
    recentMingluReplays.set(computed, entry);
  }
  const replay = entry;
  // prepareReprompt returns decoded data to its callers. The verified renderer
  // keeps its own snapshot, so edits to the returned data cannot reach the cache.
  return { data: copyMingluComputed(replay.saved.data), render: async () => {
    const timingMode = mingluTimingMode();
    const key = JSON.stringify([question, options, timingMode]);
    if (replay.prompt?.key === key) return { text: replay.prompt.text };
    let prompt: { text: string };
    if (legacyFortuneScope || timingMode !== issuanceMode || timingMode !== calculationMode || question !== originalQuestion) {
      const mode = timingMode === calculationMode ? undefined : timingMode;
      prompt = await renderMingluFollowup(replay.saved.data.input, computed, question, options, currentTime, mode);
    } else if (sameJsonValue(options, replay.savedOptions)) {
      prompt = replay.saved.renderPrompt();
    } else {
      const sameDetailMode = (options?.detailMode ?? 'compact') === (replay.savedOptions?.detailMode ?? 'compact');
      prompt = prepareMingluRender(replay.saved.data.input, computed, question, options, sameDetailMode ? replay.saved.data.sections : undefined).renderPrompt();
    }
    if (mingluTimingMode() === timingMode) replay.prompt = { key, text: prompt.text };
    return prompt;
  } };
}

export async function minglu(input: Input, context?: RuntimeContext) {
  const { question, currentTime, prompt: options, ...source } = input;
  const computed = await readMingluComputed(source, question, context, currentTime);
  const rendered = renderMingluPrompt(source, computed, question, options);
  const included = [
    '八字',
    ...(computed.ziweiResult ? ['紫微'] : []),
    ...(computed.astrolabeResult ? ['西洋星盘'] : []),
    ...(computed.bazhaiResult ? ['八宅'] : []),
    ...(computed.qizhengResult ? ['七政四余'] : []),
    ...(computed.qimenLifetimeResult ? ['奇门终身局'] : []),
    ...(computed.vedicResult ? ['印度占星'] : []),
    ...(computed.suyaoResult ? ['宿曜占星'] : []),
    ...(computed.humanDesignResult ? ['人类图'] : []),
    ...(computed.mayaResult ? ['玛雅历'] : []),
  ];
  return {
    data: copyMingluComputed(rendered.data),
    summary: {
      title: '命录综合资料',
      tags: included,
      lines: [
        `已聚合：${included.join('、')}`,
        ...(computed.omitted.length ? [`未计算：${computed.omitted.map((item) => item.system).join('、')}`] : []),
      ],
    },
    prompt: rendered.prompt,
  };
}

export function matchesSavedMingluSections(
  saved: Record<string, unknown>,
  computed: MingluComputed,
  compat?: { legacy?: boolean; legacyAdvisory?: boolean; archivedBaziTimingQuestion?: string },
  rendered?: Pick<MingluRendered['data'], 'sections' | 'markdown' | 'baziTimingQuestion'>,
) {
  const legacy = compat?.legacy;
  if (!Array.isArray(saved.sections)) return false;
  if (rendered && saved.markdown === rendered.markdown && saved.baziTimingQuestion === rendered.baziTimingQuestion
      && sameJsonValue(saved.sections, rendered.sections)) return true;
  const omittedMarkdown = computed.omitted.map(({ system, reason }) => `- **${system}**：${reason}`).join('\n');
  const sections = saved.sections;
  const archivedOmitted = legacy && sections.at(-1)?.id === 'omitted';
  const actual = archivedOmitted ? sections.slice(0, -1) : sections;
  if (archivedOmitted && !sameJsonValue(sections.at(-1), {
    id: 'omitted', title: '未计算项目与原因', markdown: omittedMarkdown,
  })) return false;
  const mainMarkdown = ['# 命录综合资料', ...sections.map((section) =>
    `## ${section?.title}\n\n${section?.markdown}`)].join('\n\n');
  const markdown = !archivedOmitted && omittedMarkdown
    ? `${mainMarkdown}\n\n## 未计算项目与原因\n\n${omittedMarkdown}` : mainMarkdown;
  if (saved.markdown !== markdown && !(legacy && saved.markdown === mainMarkdown)) return false;
  // These systems have their own question-sensitive captions. BaZi is
  // regenerated below with the question used to write the saved section.
  const dynamicTimingHeadingBySection: Record<string, string> = {
    ziwei: '【运限动态与流年四化（压平精要）】',
    astrolabe: '【小限与年运窗口（压平精要）】',
    qizheng: '【行限与流年小限（压平精要）】',
    'qimen-lifetime': '【阶段运限与流年落宫（压平精要）】',
  };
  const stableBlocks = (sectionId: string, markdown: string) => {
    const heading = dynamicTimingHeadingBySection[sectionId];
    const text = compat?.legacyAdvisory ? markdown.replaceAll(legacyChinaDstAdvisoryText, chinaDstAdvisoryText) : markdown;
    // Each generated timing block is a single paragraph. Verify any following prose verbatim.
    const blocks = text.split('\n\n');
    if (!heading) return blocks;
    return blocks.map((block) =>
      block.startsWith(`${heading}\n`) && block.slice(heading.length).trim() ? heading : block);
  };
  const matchesSections = (expected: ReturnType<typeof buildSections>) => {
    return actual.length === expected.length && expected.every((section, index) => {
      const value = actual[index];
      if (!value || typeof value.markdown !== 'string' || !value.markdown.trim() ||
        !sameJsonValue(value, { id: section.id, title: section.title, markdown: value.markdown })) return false;
      if (value.markdown === section.markdown) return true;
      if (sameJsonValue(stableBlocks(section.id, value.markdown), stableBlocks(section.id, section.markdown))) return true;
      // Old seven-governor captions included version-specific dignity and timing prose.
      return legacy && section.id === 'qizheng' &&
        value.markdown.split('\n\n')[0] === section.markdown.split('\n\n')[0];
    });
  };
  const savedQuestion = saved.baziTimingQuestion;
  if (savedQuestion !== undefined) {
    return typeof savedQuestion === 'string' && matchesSections(buildSections(computed, 'full', savedQuestion));
  }
  const archivedQuestion = compat?.archivedBaziTimingQuestion;
  return matchesSections(buildSections(computed, 'compact'))
    || matchesSections(buildSections(computed, 'full', ''))
    || matchesSections(buildSections(computed, 'full'))
    || (archivedQuestion !== undefined && matchesSections(buildSections(computed, 'full', archivedQuestion)));
}

export type MingluPromptOptions = Input['prompt'];
export type MingluRendered = ReturnType<typeof renderMingluPrompt>;

export async function promptForSavedMinglu(
  data: unknown,
  source: MingluSource,
  question: string,
  options?: MingluPromptOptions,
  context?: RuntimeContext,
  currentTime?: string,
) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('命录结果格式无效。');
  const saved = data as Record<string, unknown>;
  if (!sameJsonValue(saved.input, source)) throw new Error('命录结果与保存的出生资料不一致。');
  const savedSynthesis = saved.crossSynthesis as { topic?: unknown } | null | undefined;
  const savedTopic = savedSynthesis?.topic;
  if (typeof savedTopic !== 'string' || !Object.hasOwn(topicLabels, savedTopic)) {
    throw new Error('命录结果与保存的出生资料不一致。');
  }
  const computed = await readMingluComputed(source, question, context, currentTime);
  const rendered = renderMingluPrompt(source, computed, question, options);
  const matches = (calculation: MingluComputed, expected: MingluRendered['data']) => {
    // A new question, topic, or detail mode can change the presentation of the same charts.
    if (sameJsonValue(saved.bazi, expected.bazi)
        && sameJsonValue(saved.ziwei, expected.ziwei)
        && sameJsonValue(saved.astrolabe, expected.astrolabe, 1e-9)
        && sameJsonValue(saved.bazhai, expected.bazhai)
        && sameJsonValue(saved.qizheng, expected.qizheng, 1e-9)
        && sameJsonValue(saved.qimenLifetime, expected.qimenLifetime)
        && sameJsonValue(saved.vedic, expected.vedic, 1e-9)
        && sameJsonValue(saved.suyao, expected.suyao, 1e-9)
        && sameJsonValue(saved.humanDesign, expected.humanDesign, 1e-9)
        && sameJsonValue(saved.maya, expected.maya, 1e-9)
        && sameJsonValue(saved.omitted, expected.omitted)
        && sameJsonValue(saved.matchedGlossary, expected.matchedGlossary)
        && matchesSavedMingluSections(saved, calculation, undefined, expected)) {
      const synthesis = savedTopic === expected.crossSynthesis.topic
        ? expected.crossSynthesis : buildCrossSynthesis(calculation, savedTopic as keyof typeof topicLabels, extractMingluDepth(calculation));
      return sameJsonValue(savedSynthesis, synthesis, 1e-9);
    }
    return false;
  };
  if (matches(computed, rendered.data)) return rendered.prompt;
  const savedQizheng = saved.qizheng as { basis?: { timeZoneId?: unknown } } | undefined;
  if ((source.birth?.applyChinaDst || computed.chinaDstBasis)
      && computed.qizhengResult?.data.basis.timeZoneId && savedQizheng?.basis?.timeZoneId === null) {
    const archived = await readMingluComputed(source, question, context, currentTime, { legacyQizhengBirth: true });
    if (matches(archived, renderMingluPrompt(source, archived, question, options).data)) return rendered.prompt;
  }
  const historical = copyMingluComputed({ computed, rendered });
  return (await import('./minglu-compat')).verifyHistoricalMinglu(
    saved, source, question, historical.computed, historical.rendered, options, context, currentTime,
  );
}
