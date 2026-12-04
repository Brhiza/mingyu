import { asRecord as object } from '../lib/record-coerce';
import { maxMetricFields } from './remote-json';
export { checkRemoteJsonPrefix, checkRemoteRequestStructure, RemoteInputStructureError } from './remote-json';
import type { Method } from '../method-meta';
import type { RuntimeContext } from './runtime-context';
import { qizhengPeriodShardName } from '../data/loaders/qizheng-period-data';
import { WESTERN_PLANETS } from '../systems/astrology/constants';
import { lunarToCivilDate } from '../systems/birth-time';
import { HOUR_MS, resolveCivilDayWindow } from '../systems/shared/civil-time';

const localHelp = '请缩小本页范围、分批请求，或在浏览器及本地 CLI 计算完整结果。';

export class RemoteBudgetError extends Error {
  constructor(reason: string) {
    super(`远端计算超出 Worker 预算。${reason}${localHelp}`);
  }
}

export const REMOTE_COMPACT_BYTES = 512 * 1024;
export const DEFAULT_ASTROLABE_PERIOD_BODIES = [...WESTERN_PLANETS, 'true_node'] as const;
type AstrolabePeriodBody = typeof DEFAULT_ASTROLABE_PERIOD_BODIES[number];

// Weights for unique cold apparent-position samples. Mars-heavy pages get
// extra headroom for root searches observed in the minified Worker.
const periodSampleCost: Record<AstrolabePeriodBody, number> = {
  sun: 12, moon: 15, mercury: 30, venus: 19, mars: 80, jupiter: 43,
  saturn: 67, uranus: 70, neptune: 40, pluto: 20, true_node: 19,
};
const periodBudgetMessage = '西洋星盘周期事件请缩小 flow.period.pageDays 或减少星体。';

export function createRemoteAstrolabePeriodBudget(needsCivilTimeConversion: boolean, includesAsteroids: boolean, aspects?: 'lunar' | 'planetary') {
  // Civil time conversion and cold asteroid pack loading consume CPU before
  // the period scan starts. Leave room for both when they are combined.
  const limit = needsCivilTimeConversion && includesAsteroids ? 2_600
    : needsCivilTimeConversion || includesAsteroids ? 4_200 : aspects === 'lunar' ? 6_200 : aspects === 'planetary' ? 7_000 : 7_600;
  return createPeriodBudget(limit);
}

export function createRemoteLegacyAstrolabePeriodBudget() {
  // An archived snapshot has already run the modern scan before trying the
  // historical algorithm. Leave most of the request's CPU for that first pass.
  return createPeriodBudget(2_200);
}

function createPeriodBudget(limit: number) {
  let used = 0;
  return {
    get used() { return used; },
    charge(cost: number) {
      used += cost;
      if (used > limit) throw new RemoteBudgetError(periodBudgetMessage);
    },
  };
}

export function countAstrolabePeriodSamples(budget: ReturnType<typeof createRemoteAstrolabePeriodBudget>, scale = 1) {
  const seen = new Map<string, Set<number>>();
  return (body: string, jd: number) => {
    let dates = seen.get(body);
    if (!dates) seen.set(body, dates = new Set());
    if (dates.has(jd)) return;
    dates.add(jd);
    budget.charge((periodSampleCost[body as AstrolabePeriodBody] ?? 70) * scale);
  };
}

export function createAssetSubrequestBudget() {
  let remaining = 42;
  return () => {
    if (remaining === 0) throw new RemoteBudgetError('单次 HTTP 请求最多读取 42 项未缓存的静态资源。');
    remaining--;
  };
}

function checkCandidatePairs(first: number, second: number) {
  checkLimit(first > 1 && second > 1 && first * second > 52, '双方出生时间均有多个候选时最多比较 52 组。');
}

type MingluSystem = 'ziwei' | 'astrolabe' | 'bazhai' | 'qizheng' | 'qimenLifetime' | 'vedic' | 'suyao' | 'humanDesign' | 'maya';

export function includesMingluSystem(include: unknown, system: MingluSystem) {
  const flags = object(include);
  const defaultEnabled = system === 'ziwei' || system === 'astrolabe' || system === 'bazhai';
  return flags?.[system] === undefined
    ? defaultEnabled || flags?.all === true
    : flags[system] === true;
}

function count(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function calendarDayTimestamp(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value ? timestamp : NaN;
}

function dateSpan(range: Record<string, unknown> | undefined) {
  return (calendarDayTimestamp(range?.endDate) - calendarDayTimestamp(range?.startDate)) / 86_400_000 + 1;
}

function rangePageSeconds(input: Record<string, unknown>, defaultPageSize: number, merged: boolean) {
  const range = object(input.range);
  const start = typeof range?.start === 'string' ? Date.parse(range.start) : NaN;
  const end = typeof range?.end === 'string' ? Date.parse(range.end) : NaN;
  const duration = (end - start) / 1_000;
  return merged ? duration : Math.min(count(range?.pageSize, defaultPageSize), duration - count(range?.cursor, 0));
}

function unknownCivilWindowHours(birth: Record<string, unknown>) {
  const { year, month, day, timeZoneId, calendar, leapMonth } = birth;
  if (typeof year !== 'number' || year < 1900 || year > 2100 || !Number.isInteger(year)
      || typeof month !== 'number' || month < 1 || month > 12 || !Number.isInteger(month)
      || typeof day !== 'number' || day < 1 || day > 31 || !Number.isInteger(day) || typeof timeZoneId !== 'string') return 0;
  try {
    const date = calendar === 'lunar' ? lunarToCivilDate(year, month, day, leapMonth === true) : { year, month, day };
    const { startUtcMs, endUtcMs } = resolveCivilDayWindow({ ...date, timeZoneId });
    return (endUtcMs - startUtcMs) / HOUR_MS;
  } catch {
    // Leave invalid or nonexistent civil dates to the normal input validator.
    return 0;
  }
}

function checkLimit(exceeded: unknown, reason: string) {
  if (exceeded) throw new RemoteBudgetError(reason);
}

export function checkRemoteBudget(method: Method, source: unknown, mergedRange = false, followup?: { prompt: unknown; legacyAstrolabePeriod?: boolean }) {
  const input = object(source);
  if (!input) return;
  if (method === 'almanac') {
    const start = calendarDayTimestamp(input.startDate);
    const end = calendarDayTimestamp(input.endDate);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return;
    const dayMs = 86_400_000;
    const total = (end - start) / dayMs + 1;
    const page = object(input.page);
    const offset = count(page?.offset, 0);
    const days = page ? Math.min(total - offset, count(page.limit, 7)) : total;
    const participants = Array.isArray(input.participants) ? input.participants.length : 0;
    const moonPhase = input.includeMoonPhase === true;
    const originalPrompt = object(input.prompt);
    const prompt = followup?.prompt === undefined ? originalPrompt : object(followup.prompt);
    const dates = Array.isArray(prompt?.dates) ? new Set(prompt.dates) : undefined;
    const pageStart = start + offset * dayMs;
    const pageEnd = pageStart + days * dayMs;
    const expandedDays = dates ? [...dates].filter((date) => {
      const time = calendarDayTimestamp(date);
      return time >= pageStart && time < pageEnd;
    }).length : days;
    // Preserve the existing full follow-up allowance on an unpaginated compact result.
    const fullLimit = followup && !page && originalPrompt?.detailMode !== 'full' ? 8 : 7;
    const cost = participants * (1 + days + (input.includeBaziMatch === true ? 3 : 0));
    checkLimit(days > (moonPhase ? 7 : 21) || (prompt?.detailMode === 'full' && expandedDays > fullLimit) || cost > 48, '黄历请使用 page.offset 与 page.limit 分页，开启月相、完整详情或加入多人时请减小每页天数。');
  }
  if (method === 'astrolabe-synastry') {
    const years = object(input.syncYears);
    const options = object(input.options);
    const countYears = count(years?.endYear, 0) - count(years?.startYear, 1) + 1;
    const derived = ['includeComposite', 'includeDavison', 'includeMarks'].filter((key) => options?.[key] !== false).length;
    checkLimit(countYears > 2 || (countYears > 1 && derived === 3), '西洋双盘每次最多同步两年；两年同步请关闭至少一种派生盘。');
  }
  if (method === 'qimen-lifetime') {
    // Scanning civil dates in an IANA zone also resolves historical transitions.
    const limit = object(input.birth)?.timeZoneId ? 180 : 366;
    checkLimit(dateSpan(object(input.periodRange)) > limit, `奇门终身局动态范围每次最多扫描 ${limit} 天。`);
  }
  checkLimit(method === 'bazi-reverse' && count(input.endYear, 0) - count(input.startYear, 1) + 1 > (input.longitude === undefined ? 600 : 300), '四柱反推每次最多查询 600 年；真太阳时最多 300 年。');
  const birth = object(input.birth);
  const clock = object(birth?.clock)?.kind;
  if (method === 'ziwei' || method === 'minglu') {
    const usesVariableClock = Boolean(birth?.timeZoneId || birth?.applyChinaDst || birth?.timeStandard === 'true-solar');
    const dailyRange = object(input.dailyRange);
    if (method === 'ziwei' && (clock === 'unknown' || clock === 'shichen')) {
      checkLimit(input.includeTimeline === true && (clock === 'unknown' || (input.referenceTime && usesVariableClock)), '紫微出生时段候选的完整时间线请先选定精确出生时刻，或关闭 includeTimeline。');
      checkLimit(dailyRange && (usesVariableClock || dailyRange.preset || dateSpan(dailyRange) > 3), '紫微出生时段流日请先选定精确出生时刻，或使用固定偏移的民用时辰并指定最多 3 天的 dailyRange。');
    }
    checkLimit(method === 'ziwei' && clock === 'exact' && (dailyRange?.preset === 'month' || dateSpan(dailyRange) > 14), '紫微远端流日每次最多 14 天，请指定较短的 dailyRange。');
    checkLimit(method === 'minglu' && clock === 'unknown' && (birth?.timeZoneId || birth?.timeStandard === 'true-solar'), '命录全天候选使用 IANA 时区或真太阳时时，请选定出生时辰或精确时刻。');
    checkLimit(method === 'minglu' && clock === 'unknown' && birth?.applyChinaDst && input.gender !== undefined
        && includesMingluSystem(input.include, 'ziwei'), '命录的全天八字和紫微候选使用历史夏令时时，请选定出生时辰，或设置 include.ziwei 为 false。');
    checkLimit(method === 'minglu' && clock === 'unknown' && input.gender !== undefined && includesMingluSystem(input.include, 'ziwei')
        && includesMingluSystem(input.include, 'suyao') && includesMingluSystem(input.include, 'maya')
        && (object(input.prompt)?.detailMode === 'full' || object(followup?.prompt)?.detailMode === 'full'), '命录在出生时辰未知时，请使用精简提示词、关闭 include.all 或选定出生时辰。');
  }
  if (birth && clock === 'unknown' && (method === 'bazi' || method === 'ziwei' || method === 'bazi-ziwei' || method === 'minglu')) {
    checkLimit(birth.timeStandard === 'true-solar',
      `${birth.timeZoneId ? 'IANA 时区与真太阳时并用' : '真太阳时'}的全天候选，请指定出生时辰或精确时刻。`);
    // Over 26 hours can span a date-line rollback and nearly double the charts.
    checkLimit(unknownCivilWindowHours(birth) > 26, '出生地该民用日期跨越大幅时区回拨，全天候选过多，请指定出生时辰或精确时刻。');
    // The combined method runs both full-day candidate engines and aligns their results.
    checkLimit(method === 'bazi-ziwei' && birth.timeZoneId, '八字紫微合参的全天候选使用 IANA 时区时，请选定出生时辰或精确时刻。');
  }
  if (method === 'character-query') {
    const query = object(input.query);
    if (query?.kind !== 'search') return;
    const limited = ['strokes', 'strokesMin', 'strokesMax', 'wuxing', 'radical', 'pinyin'].some((key) => query[key] !== undefined)
      || query.commonOnly === true;
    checkLimit(!limited && count(query.limit, 50) > 32, '无筛选条件的汉字搜索每页最多 32 项，请指定 query.limit 或增加筛选条件。');
  }
  if (method === 'astrolabe' || method === 'astrolabe-range') {
    const flow = object(input.flow);
    const period = object(flow?.period);
    if (period && typeof period.end === 'string' && typeof period.start === 'string') {
      const cursor = typeof period.cursor === 'string' ? period.cursor : period.start;
      const days = Math.min(count(period.pageDays, 7), (Date.parse(period.end) - Date.parse(cursor)) / 86_400_000);
      const bodies = Array.isArray(period.bodies) ? period.bodies : DEFAULT_ASTROLABE_PERIOD_BODIES;
      const kinds = Array.isArray(period.kinds) ? period.kinds : undefined;
      const scansBodies = !kinds || kinds.some((kind) => kind !== 'moon_phase' && kind !== 'eclipse');
      const aspects = !kinds || kinds.includes('transit_aspect') || kinds.includes('sky_aspect');
      const bodyDays = scansBodies ? days * bodies.length : 0;
      const needsCivilTimeConversion = Boolean(birth?.timeZoneId || birth?.useTrueSolarTime);
      const includesAsteroids = object(input.options)?.includeAsteroids === true;
      const needsChartHeadroom = needsCivilTimeConversion || includesAsteroids;
      // A fast-moving Moon can trigger many natal and sky roots per day.
      // The cold-sample budget also covers unusually dense individual pages.
      const lunarAspects = aspects && bodies.includes('moon');
      const aspectCap = lunarAspects ? (needsChartHeadroom ? 12 : 24) : (needsChartHeadroom ? 24 : 50);
      const archivedPeriod = followup?.legacyAstrolabePeriod === true;
      const cap = archivedPeriod ? 3 : aspects ? aspectCap : 44;
      checkLimit(bodyDays > cap || (archivedPeriod && days > 1) || (lunarAspects && days > 5), periodBudgetMessage);
      const techniques = Array.isArray(flow?.techniques) ? flow.techniques : undefined;
      const solarReturn = !techniques || techniques.includes('solar-return');
      checkLimit(techniques?.includes('astrocartography'), '西洋星盘周期事件与迁移占星请分开计算。');
      checkLimit(solarReturn && (days > 1 || bodyDays > 3 || needsChartHeadroom), '西洋星盘周期事件与返照合算时限固定时区、1 日和 3 个星体，请关闭小行星。');
      checkLimit(solarReturn && (!kinds || kinds.includes('eclipse')), '西洋星盘交食与返照请分开计算。');
    }
  }
  if (method === 'astrolabe-range') {
    const variableClock = birth?.timeZoneId || birth?.useTrueSolarTime;
    const asteroids = object(input.options)?.includeAsteroids === true;
    const flow = object(input.flow);
    const limit = flow ? (flow.period ? 1 : 2) : variableClock ? (asteroids ? 4 : 10) : 12;
    checkLimit(rangePageSeconds(input, flow ? 1 : 10, mergedRange) > limit, `西洋星盘${flow ? '推运' : '本命'}出生范围${mergedRange ? '合并后' : '每页'}最多 ${limit} 秒。${mergedRange ? '请缩短总范围或分别追问各页。' : '请减小 range.pageSize。'}`);
  }
  if (method === 'qizheng' || method === 'qizheng-range') checkQizhengBudget(method, input, mergedRange);
}

function checkQizhengBudget(method: 'qizheng' | 'qizheng-range', input: Record<string, unknown>, merged: boolean) {
  const flow = object(input.flow);
  const period = input.periodEvents === true;
  if (period) checkRemoteQizhengPeriodWindow(flow);
  if (method !== 'qizheng-range') return;
  const limit = remoteQizhengRangePageSize(input);
  // Archived pages may omit pageSize and keep the local default.
  if (!period || flow?.kind === 'day' || flow?.kind === 'instant' || flow?.kind === 'year') {
    checkLimit(rangePageSeconds(input, period ? 1 : 30, merged) > limit,
      qizhengRangePageLimitMessage(input, limit, merged));
  }
}

function checkRemoteQizhengPeriodWindow(flow: Record<string, unknown> | undefined) {
  checkLimit(flow?.kind === 'year' && !qizhengPeriodShardName(count(flow.year, NaN)),
    '七政全年周期事件仅支持有预计算数据的 1900 至 2100 年；也可关闭 periodEvents。');
  checkLimit(flow?.kind === 'month', '七政月度周期事件需要实时扫描整月；请改用单日流曜或关闭 periodEvents。');
}

export function remoteQizhengRangePageSize(source: unknown): number {
  const input = object(source);
  const birth = object(input?.birth);
  const flow = object(input?.flow);
  if (input?.periodEvents === true) {
    return flow?.kind === 'year' && (!birth?.timeZoneId || object(input.options)?.nodeModel === 'mean') ? 2 : 1;
  }
  if (flow) return 6;
  return birth?.timeZoneId || birth?.timeStandard === 'true-solar' ? 10 : 12;
}

function qizhengRangePageLimitMessage(input: Record<string, unknown>, limit: number, merged = false) {
  if (input.periodEvents === true) {
    if (object(input.flow)?.kind === 'year') {
      return `七政全年周期事件请将出生范围${merged ? '合并总长' : '每页'}设为 ${limit === 1 ? '1' : '1 至 2'} 秒。`;
    }
    if (merged) return '七政周期事件出生范围合并总长最多 1 秒，请分别追问各页。';
  }
  const scope = input.periodEvents === true ? '七政周期事件出生范围'
    : input.flow ? '七政出生范围含流曜时' : '七政本命出生范围';
  return `${scope}每页最多 ${limit} 秒，请减小 range.pageSize。`;
}

export function prepareRemoteCalculationInput(
  method: Method, source: unknown, parse: (value: unknown) => unknown, responseMode?: 'full' | 'compact',
) {
  const raw = object(source);
  const requestedPageSize = object(raw?.range)?.pageSize;
  if (method === 'qizheng-range' && raw && Number.isSafeInteger(requestedPageSize)) {
    const limit = remoteQizhengRangePageSize(raw);
    if (count(requestedPageSize, limit) > limit) {
      if (raw.periodEvents === true) checkRemoteQizhengPeriodWindow(object(raw.flow));
      throw new RemoteBudgetError(qizhengRangePageLimitMessage(raw, limit));
    }
  }

  const parsed = parse(source);
  const input = object(parsed);
  const range = object(input?.range);
  const prepared = method === 'qizheng-range' && input && range && range.pageSize === undefined
    ? { ...input, range: { ...range, pageSize: remoteQizhengRangePageSize(input) } }
    : parsed;
  checkRemoteBudget(method, prepared);
  if (method === 'minglu' && responseMode === 'compact') checkRemoteMingluCompactBudget(prepared, input?.prompt);
  return prepared;
}

export function includesMingluAsteroids(source: unknown): boolean {
  const input = object(source);
  return includesMingluSystem(input?.include, 'astrolabe') && object(input?.astroOptions)?.includeAsteroids === true;
}

function includesFullMingluNatal(input: Record<string, unknown>) {
  const expensiveSystems = ['astrolabe', 'qizheng', 'qimenLifetime', 'vedic', 'humanDesign', 'ziwei'] as const;
  return Boolean(input.location && input.gender && object(object(input.birth)?.clock)?.kind === 'exact'
    && expensiveSystems.every((system) => includesMingluSystem(input.include, system)));
}

export function createRemoteRebuildBudget(method: Method, source: unknown) {
  const input = object(source);
  // Heavy natal bundles and asteroid calculations can consume the entire budget on the first pass.
  const cost = method === 'minglu' && input && (includesFullMingluNatal(input)
    || includesMingluAsteroids(input)) ? 3 : 1;
  let remaining = 3;
  return () => {
    if (remaining < cost) return false;
    remaining -= cost;
    return true;
  };
}

export function checkRemoteMingluCompactBudget(source: unknown, prompt: unknown) {
  const input = object(source);
  if (!input || !includesFullMingluNatal(input)) return;
  const birth = object(input.birth);
  const fullDetail = object(prompt)?.detailMode === 'full';
  // Full-detail compact responses are limited to an explicit reference time.
  if (!input.referenceTime && fullDetail) {
    throw new RemoteBudgetError('命录完整本命资料请使用完整结果、精简提示词，或指定 referenceTime。');
  }
  const variableClock = birth?.timeZoneId || birth?.applyChinaDst || birth?.timeStandard === 'true-solar';
  if (variableClock && includesMingluAsteroids(input)
      && (!input.referenceTime || fullDetail || input.timelineYear !== undefined)) {
    throw new RemoteBudgetError('命录同时计算出生时区和小行星时，请使用完整结果、关闭小行星，或指定 referenceTime、使用精简提示词并关闭流月时间线。');
  }
}

export function remoteCalculationContext(method: Method, context: RuntimeContext): RuntimeContext {
  if (method === 'bazi-ziwei' || method === 'minglu' || method === 'astrolabe-range' || method === 'qizheng-range') {
    remoteSnapshotContexts.add(context);
  }
  if (method === 'bazi-synastry' || method === 'ziwei-synastry') return { ...context, checkCandidatePairs };
  const load = context.characterShard;
  if (method !== 'character-query' || !load) return context;
  const requested = new Set<string>();
  return {
    ...context,
    characterShard(kind, shard) {
      const key = `${kind}:${shard}`;
      if (!requested.has(key) && requested.size >= 32) {
        throw new RemoteBudgetError('汉字查询涉及超过 32 个字库分片。');
      }
      requested.add(key);
      return load(kind, shard);
    },
  };
}

const remoteSnapshotContexts = new WeakSet<RuntimeContext>();

export function isRemoteSnapshotContext(context: RuntimeContext | undefined): context is RuntimeContext {
  return context !== undefined && remoteSnapshotContexts.has(context);
}

export function checkRemoteRangeMetricCount(branches: readonly { metrics: Record<string, unknown> }[], context?: RuntimeContext) {
  if (isRemoteSnapshotContext(context) && branches.some(({ metrics }) => Object.keys(metrics).length > maxMetricFields)) {
    throw new RemoteBudgetError('出生范围的连续指标过多，请缩小每页范围或减少推运项目。');
  }
}

export function checkRemoteRepromptBudget(method: Method, data: Record<string, unknown>, prompt?: unknown) {
  const range = object(data.range);
  const merged = range?.merged === true;
  checkRemoteBudget(method, method === 'character-query' ? { query: data.query } : data.input, merged, {
    prompt, legacyAstrolabePeriod: method === 'astrolabe' && !Object.hasOwn(data, 'classicalDignities'),
  });
}
