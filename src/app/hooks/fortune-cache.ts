import { timeReverseRangePayload } from '../../v2-ui/history-codec';
import { applyGlobalRulesToPayload, GLOBAL_RULES_STORAGE_KEY, loadGlobalRules } from '../../web-settings';
import { runCalculateInBackground } from '../../workers/calc-runner';
import type { FortuneScope } from '../../systems/fortune/types';
import type { PersonalCase } from '../../v2-ui/cases-store';

export interface HomeFortunePreview {
  dateKey: string;
  label: string;
  lunarDate: string;
  solarTerm: string;
  score: number;
  tier: string;
  headline: string;
  luckyColorName: string;
  luckyColorHex: string;
}

export interface FortuneCalculatedData {
  scope: FortuneScope;
  scopeLabel: string;
  targetLabel: string;
  mode: 'personalized' | 'general';
  caseName: string | null;
  calendar: {
    targetDate: string;
    year: number;
    month: number;
    day: number;
    weekday: string;
    lunarDate: string;
    solarTerm: string;
    ganzhi: { year: string; month: string; day: string };
    nayin: { year: string; month: string; day: string };
    dayOfficer: string;
    twelveStar: string;
    twentyEightStar: string;
    twentyEightStarLuck?: '吉' | '凶';
    nineStar: string;
    clash: string;
    recommends: string[];
    avoids: string[];
    goodGods?: string[];
    dailyDirections: {
      joy: string;
      wealth: string;
      mascot: string;
      yangGui: string;
      yinGui: string;
    };
  };
  wuyunSummary: string | null;
  qimenSummary?: {
    juLabel: string;
    zhiFu: string;
    zhiShi: string;
    zhiShiPalace: string;
    zhiShiDirection: string;
    zhiShiGod: string;
    zhiShiVoid: boolean;
    goodPalaceCount: number;
    riskPalaceCount: number;
    topGoodPattern?: string;
    topBadPattern?: string;
    goodDirection?: string;
    avoidDirection?: string;
    horseDirection?: string;
    lunarPhase?: string;
    seasonRelation?: string;
  } | null;
  baziSummary: {
    dayMaster: string;
    dayMasterElement: string;
    strengthStatus: string;
    pattern: string;
    useful: string;
    favorableWuxing: string[];
    unfavorableWuxing: string[];
    natalPillars: { year: string; month: string; day: string; hour: string };
    dayunGanZhi: string | null;
    flowYearGanZhi: string;
    flowMonthGanZhi: string;
    flowDayGanZhi: string;
    flowTenGods: { dayun?: string; year: string; month: string; day: string };
    interactions: string[];
    shenshaHits: string[];
    activeChangSheng?: string;
    isKongWang?: boolean;
    dayunElementMatch?: 'fav' | 'unfav' | 'neutral';
    flowMonthElementMatch?: 'fav' | 'unfav' | 'neutral';
    pillarHits?: Array<{
      layer: 'year' | 'month' | 'day' | 'hour';
      pillarLabel: string;
      kind: 'clash' | 'harmony' | 'punish' | 'harm' | 'stem-he' | 'stem-chong' | 'fuyin';
      detail: string;
    }>;
    precisionNote?: string;
  } | null;
  ziweiSummary: {
    yearlyPalace?: string;
    yearlyMutagens: Array<{ mutagen: string; star: string; targetPalace: string }>;
    monthlyPalace?: string;
    monthlyMutagens: Array<{ mutagen: string; star: string; targetPalace: string }>;
    dailyPalace?: string;
    dailyMutagens: Array<{ mutagen: string; star: string; targetPalace: string }>;
  } | null;
  astrolabeSummary: {
    sunSign: string;
    moonSign: string;
    ascSign: string;
    topAspects: Array<{
      movingName: string;
      aspectLabel: string;
      natalName: string;
      strength: number;
    }>;
  } | null;
  omitted: Array<{ system: string; reason: string }>;
  markdown?: string;
  overview: {
    overallScore: number;
    overallTier: string;
    archetype?: string;
    headline: string;
    keywords: string[];
    scoreFactors: Array<{
      label: string;
      category: string;
      impact: number;
      sentiment: 'positive' | 'neutral' | 'caution';
      detail: string;
    }>;
    dimensions: Array<{
      id: string;
      label: string;
      score: number;
      trend: '旺' | '平' | '谨';
      highlight?: 'best' | 'watch';
      actionTip?: string;
      summary: string;
    }>;
    actionGuide: {
      suitable: string[];
      caution: string[];
      luckyElements: {
        wuxing: string[];
        colors: string[];
        directions: string[];
        numbers: number[];
        hours?: string[];
        focusTip: string;
      };
    };
  };
  timeline: {
    hours?: Array<{
      name: string;
      range: string;
      ganzhi: string;
      twelveStar: string;
      tenGod?: string;
      score?: number;
      rating: '吉' | '平' | '慎';
      note: string;
    }>;
    solarTerms?: Array<{ name: string; date: string; time: string }>;
    days?: Array<{
      date: string;
      day: number;
      weekday: string;
      weekdayIndex?: number;
      lunarDate: string;
      dayGanZhi: string;
      dayOfficer: string;
      twelveStar: string;
      tenGod?: string;
      score: number;
      rating: '优选' | '平稳' | '慎用';
      tag: string;
    }>;
    months?: Array<{
      monthIndex: number;
      jieName: string;
      startDate: string;
      endDate: string;
      monthGanZhi: string;
      tenGod?: string;
      ziweiPalace?: string;
      ziweiMutagens?: string[];
      score: number;
      trend: '旺' | '平' | '谨';
      note: string;
    }>;
  };
}

export interface FortuneCacheResult {
  data: FortuneCalculatedData;
  promptText: string;
  preview: HomeFortunePreview;
}

export interface FortuneQueryParams {
  scope: FortuneScope;
  year: number;
  month: number;
  day: number;
  selectedCase: PersonalCase | null;
}

const HOME_FORTUNE_PREVIEW_PREFIX = 'mingyu.home.fortune.v6:';
const MAX_FORTUNE_CACHE_ENTRIES = 20;

type FortuneCacheEntry = { result: FortuneCacheResult; hasPrompt: boolean };
const resultCache = new Map<string, FortuneCacheEntry>();
const inFlightRequests = new Map<string, Promise<FortuneCacheResult>>();

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoRangeEndpoint(value: string): string {
  const trimmed = value.trim();
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(trimmed);
  return match ? `${match[1]}T${match[2]}+08:00` : trimmed;
}

export function resolveLuckySwatchHex(colorName?: string, wuxing?: string): string {
  const sample = `${colorName ?? ''}${wuxing ?? ''}`;
  if (!sample) return '#c29347';
  if (/[青绿翠碧竹松]/u.test(sample) && !/烟青|藏青/u.test(sample)) return '#3d8b6c';
  if (/[橙橘珊瑚]/u.test(sample)) return '#d96b38';
  if (/[红朱紫绯粉赤霞火]/u.test(sample)) return '#c44d3b';
  if (/浅金|香槟/u.test(sample)) return '#c9a959';
  if (/珍珠白|银白|月光银|米白/u.test(sample)) return '#b8b2a6';
  if (/[黄棕米驼杏咖焦糖麦土]/u.test(sample)) return '#c29347';
  if (/[白银金]/u.test(sample)) return '#b8b2a6';
  if (/[黑蓝灰青玄藏雾墨水]/u.test(sample)) return '#466c96';
  return '#8b62a8';
}

function readGlobalRulesSignature(): string {
  if (typeof window === 'undefined') return 'default';
  try {
    return window.localStorage.getItem(GLOBAL_RULES_STORAGE_KEY) || 'default';
  } catch {
    return 'default';
  }
}

export function hashFortuneInput(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function formatTargetDateKey(scope: FortuneScope, year: number, month: number, day: number): string {
  if (scope === 'daily') return `${year}-${pad2(month)}-${pad2(day)}`;
  if (scope === 'monthly') return `${year}-${pad2(month)}`;
  return String(year);
}

export function buildFortuneCacheKey(params: FortuneQueryParams): string {
  const { scope, year, month, day, selectedCase } = params;
  const datePart = formatTargetDateKey(scope, year, month, day);
  const casePart = selectedCase
    ? `${selectedCase.id}:${hashFortuneInput(JSON.stringify([
        selectedCase.updatedAt, selectedCase.name, selectedCase.gender, selectedCase.calendar,
        selectedCase.isLeapMonth, selectedCase.year, selectedCase.month, selectedCase.day,
        selectedCase.birthTimeKind, selectedCase.timeIndex, selectedCase.birthHour, selectedCase.birthMinute,
        selectedCase.birthSecond, selectedCase.useTrueSolarTime, selectedCase.birthPlace, selectedCase.longitude,
        selectedCase.latitude, selectedCase.timeZoneId, selectedCase.timezone,
        selectedCase.reverseSource, selectedCase.timeReverseBirthRange,
      ]))}`
    : 'general';
  const rulesSig = hashFortuneInput(readGlobalRulesSignature());
  return `${scope}:${datePart}:${casePart}:${rulesSig}`;
}

export function deriveHomeFortunePreview(data: FortuneCalculatedData, dateKey: string): HomeFortunePreview {
  const ov = data.overview;
  const cal = data.calendar;
  const luckyColorName = ov.actionGuide?.luckyElements?.colors?.[0] ?? '';
  const luckyWuxing = ov.actionGuide?.luckyElements?.wuxing?.[0] ?? '';
  return {
    dateKey,
    label: data.mode === 'personalized' ? '个人日运' : '今日运势',
    lunarDate: cal?.lunarDate ?? '',
    solarTerm: cal?.solarTerm ?? '',
    score: ov.overallScore,
    tier: ov.overallTier ?? '平稳',
    headline: ov.headline ?? '',
    luckyColorName,
    luckyColorHex: resolveLuckySwatchHex(luckyColorName, luckyWuxing),
  };
}

function writePreviewToSession(cacheKey: string, preview: HomeFortunePreview): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(`${HOME_FORTUNE_PREVIEW_PREFIX}${cacheKey}`, JSON.stringify(preview));
  } catch {}
}

export function readCachedHomeFortunePreview(cacheKey: string): HomeFortunePreview | null {
  const cached = readMemoryCache(cacheKey);
  if (cached) return cached.result.preview;
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`${HOME_FORTUNE_PREVIEW_PREFIX}${cacheKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HomeFortunePreview;
    if (
      typeof parsed?.score === 'number' &&
      typeof parsed?.headline === 'string' &&
      typeof parsed?.luckyColorHex === 'string'
    ) {
      return parsed;
    }
  } catch {}
  return null;
}

export function getCachedFortuneResult(cacheKey: string): FortuneCacheResult | null {
  const cached = readMemoryCache(cacheKey);
  return cached?.hasPrompt ? cached.result : null;
}

function readMemoryCache(cacheKey: string): FortuneCacheEntry | undefined {
  const cached = resultCache.get(cacheKey);
  if (cached) setMemoryCache(cacheKey, cached);
  return cached;
}

function setMemoryCache(cacheKey: string, entry: FortuneCacheEntry): void {
  if (resultCache.has(cacheKey)) {
    resultCache.delete(cacheKey);
  } else if (resultCache.size >= MAX_FORTUNE_CACHE_ENTRIES) {
    const oldestKey = resultCache.keys().next().value;
    if (oldestKey !== undefined) {
      resultCache.delete(oldestKey);
    }
  }
  resultCache.set(cacheKey, entry);
}

function cacheDailyPreviewIfToday(cacheKey: string, params: FortuneQueryParams, dateKey: string, preview: HomeFortunePreview) {
  if (params.scope !== 'daily') return;
  const now = new Date();
  const todayKey = formatTargetDateKey('daily', now.getFullYear(), now.getMonth() + 1, now.getDate());
  if (dateKey === todayKey) {
    writePreviewToSession(cacheKey, preview);
  }
}

export async function buildFortunePayload(params: FortuneQueryParams, rules = loadGlobalRules()): Promise<Record<string, unknown>> {
  const { scope, year, month, day, selectedCase } = params;
  const target =
    scope === 'daily'
      ? { year, month, day }
      : scope === 'monthly'
        ? { year, month }
        : { year };

  const raw: Record<string, unknown> = {
    question: '请综合梳理这段时间的整体运势基调、重点机遇与注意事项。',
    scope,
    target,
    prompt: {
      topic: 'general',
      detailMode: 'compact',
      includeClassics: false,
    },
  };

  if (selectedCase) {
    if (selectedCase.timeReverseBirthRange) {
      raw.birthRange = timeReverseRangePayload(selectedCase.timeReverseBirthRange);
    } else if (selectedCase.reverseSource) {
      raw.birthRange = {
        start: toIsoRangeEndpoint(selectedCase.reverseSource.intervalStart),
        end: toIsoRangeEndpoint(selectedCase.reverseSource.intervalEnd),
        timezone: 8,
        pillars: selectedCase.reverseSource.pillars,
      };
    } else {
      const { toV2BirthPayload } = await import('../../v2-ui/case-birth');
      const hasKnownTime = selectedCase.timeIndex !== 'unknown';
      raw.birth = toV2BirthPayload(selectedCase, {
        method: 'bazi',
        forcePreciseBirthPlace: hasKnownTime,
      });
    }
    raw.gender = selectedCase.gender;
    if (selectedCase.name?.trim()) {
      raw.caseName = selectedCase.name.trim();
    }
    if (selectedCase.latitude !== undefined && selectedCase.longitude !== undefined) {
      raw.location = {
        latitude: selectedCase.latitude,
        longitude: selectedCase.longitude,
        ...(selectedCase.birthPlace?.trim()
          ? { locationName: selectedCase.birthPlace.trim() }
          : {}),
      };
    }
  }

  return applyGlobalRulesToPayload('fortune', raw, true, rules) as Record<string, unknown>;
}

export function loadFortuneDataOnly(
  params: FortuneQueryParams,
  { previewOnly = false }: { previewOnly?: boolean } = {},
): Promise<FortuneCacheResult> {
  const cacheKey = buildFortuneCacheKey(params);
  const cached = readMemoryCache(cacheKey);
  if (cached && (cached.hasPrompt || previewOnly)) return Promise.resolve(cached.result);

  const requestKey = previewOnly ? `${cacheKey}:preview` : cacheKey;
  const existing = inFlightRequests.get(cacheKey) ?? inFlightRequests.get(requestKey);
  if (existing) return existing;

  const rules = loadGlobalRules();
  const task = (async () => {
    const payload = await buildFortunePayload(params, rules);
    let data: FortuneCalculatedData;
    let promptText = '';
    if (previewOnly) {
      const [{ fortuneDataOnly }, { fortuneInput }] = await Promise.all([
        import('../../systems/fortune'),
        import('../../schemas/birth'),
      ]);
      const { question, currentTime, prompt: _prompt, ...source } = fortuneInput.parse(payload);
      data = await fortuneDataOnly(source, question, currentTime);
    } else {
      const [res, { distillPromptForUser }] = await Promise.all([
        runCalculateInBackground<{ data: FortuneCalculatedData; prompt?: { text: string } }>(
          'fortune', payload, { promptGuidance: rules.prompt },
        ),
        import('../../prompt-profile'),
      ]);
      data = res.data;
      const rawPrompt = res.prompt?.text ?? '';
      promptText = distillPromptForUser(rawPrompt, { includeClassics: rules.prompt.includeClassics }) || rawPrompt;
    }
    const dateKey = formatTargetDateKey(params.scope, params.year, params.month, params.day);
    const result = { data, promptText, preview: deriveHomeFortunePreview(data, dateKey) };
    const fullResult = previewOnly ? getCachedFortuneResult(cacheKey) : null;
    if (fullResult) return fullResult;
    setMemoryCache(cacheKey, { result, hasPrompt: !previewOnly });
    cacheDailyPreviewIfToday(cacheKey, params, dateKey, result.preview);
    return result;
  })().finally(() => inFlightRequests.delete(requestKey));

  inFlightRequests.set(requestKey, task);
  return task;
}

export const ensureFortunePrompt = loadFortuneDataOnly;
