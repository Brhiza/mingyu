import { includesMingluSystem } from '../systems/shared/minglu-systems';
import { asRecord as object } from '../lib/record-coerce';
import { defaultAstrolabeRangePageSize, defaultQizhengRangePageSize } from './range-page';
import { maxMetricFields } from './remote-json';
import { budgetCount as count, checkAstrolabePeriodBudget, checkBudgetLimit as checkLimit, RemoteBudgetError, } from './astrolabe-period-budget';
import type { Method } from '../method-meta';
import type { RuntimeContext } from './runtime-context';
import { qizhengPeriodShardName } from '../data/loaders/qizheng-period-data';
import { civilShichenHours, isChinaDstApplicable, lunarToCivilDate } from '../systems/birth-time';
import { HOUR_MS, resolveCivilDayWindow } from '../systems/shared/civil-time';
export {
  checkRemoteJsonPrefix, checkRemoteJsonStructure, checkRemoteRequestStructure, RemoteInputStructureError,
} from './remote-json';
export {
  countAstrolabePeriodSamples, createRemoteAstrolabePeriodBudget,
  DEFAULT_ASTROLABE_PERIOD_BODIES, RemoteBudgetError,
} from './astrolabe-period-budget';

export const REMOTE_COMPACT_BYTES = 512 * 1024;

export function createAssetSubrequestBudget() {
  let remaining = 42;
  return () => {
    if (remaining === 0) throw new RemoteBudgetError('单次 HTTP 请求最多读取 42 项未缓存的静态资源。');
    remaining--;
  };
}

function checkCandidatePairs(first: number, second: number) {
  checkLimit(first > 1 && second > 1 && first * second > 28, '双方出生时间均有多个候选时最多比较 28 组。');
}

function checkSynastrySyncYears(input: Record<string, unknown>) {
  const years = object(input.syncYears);
  checkLimit(count(years?.endYear, 0) - count(years?.startYear, 1) + 1 > 3, '双盘远端每次最多同步 3 年，请缩小 syncYears 范围。');
}

const MINGLU_EXPENSIVE_SYSTEMS = ['astrolabe', 'qizheng', 'qimenLifetime', 'vedic', 'humanDesign', 'ziwei'] as const;
const MINGLU_MULTI_SCHOOL_SYSTEMS = ['ziwei', 'qizheng', 'suyao', 'maya', 'bazhai', 'vedic', 'humanDesign'] as const;

function countMingluSystems(include: unknown, systems: readonly Parameters<typeof includesMingluSystem>[1][]) {
  return systems.filter((system) => includesMingluSystem(include, system)).length;
}

export { includesMingluSystem };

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

type FollowupBudgetContext = { prompt: unknown };
type BudgetCheckContext = {
  input: Record<string, unknown>;
  mergedRange: boolean;
  followup?: FollowupBudgetContext;
};
type BudgetRule = (ctx: BudgetCheckContext) => void;

function checkUnknownBirthObject(
  birth: Record<string, unknown> | undefined,
  options?: { rejectIana?: boolean; rejectIanaMessage?: string },
) {
  if (!birth || object(birth.clock)?.kind !== 'unknown') return;
  checkLimit(birth.timeStandard === 'true-solar',
    `${birth.timeZoneId ? 'IANA 时区与真太阳时并用' : '真太阳时'}的全天候选，请指定出生时辰或精确时刻。`);
  // Over 26 hours can span a date-line rollback and nearly double the charts.
  checkLimit(unknownCivilWindowHours(birth) > 26, '出生地该民用日期跨越大幅时区回拨，全天候选过多，请指定出生时辰或精确时刻。');
  if (options?.rejectIana) {
    checkLimit(Boolean(birth.timeZoneId), options.rejectIanaMessage ?? '全天候选使用 IANA 时区时，请选定出生时辰或精确时刻。');
  }
}

function checkUnknownBirthBudget(method: 'bazi' | 'ziwei' | 'bazi-ziwei' | 'minglu', input: Record<string, unknown>) {
  checkUnknownBirthObject(object(input.birth), {
    rejectIana: method === 'bazi-ziwei',
    rejectIanaMessage: '八字紫微合参的全天候选使用 IANA 时区时，请选定出生时辰或精确时刻。',
  });
}

function hasActiveChinaDst(birth: Record<string, unknown> | undefined): boolean {
  if (!birth?.applyChinaDst) return false;
  const year = typeof birth.year === 'number' ? birth.year : NaN;
  const month = typeof birth.month === 'number' ? birth.month : NaN;
  const day = typeof birth.day === 'number' ? birth.day : NaN;
  const clock = object(birth.clock);
  const hour = clock?.kind === 'exact' && typeof clock.hour === 'number' ? clock.hour : undefined;
  const minute = clock?.kind === 'exact' && typeof clock.minute === 'number' ? clock.minute : undefined;
  const shichen = clock?.kind === 'shichen' && typeof clock.index === 'number' && Number.isInteger(clock.index)
    ? civilShichenHours(clock.index)
    : undefined;
  return isChinaDstApplicable({
    year,
    month,
    day,
    calendar: birth.calendar === 'lunar' ? 'lunar' : 'solar',
    leapMonth: birth.leapMonth === true,
    timezone: typeof birth.timezone === 'number' ? birth.timezone : undefined,
    timeZoneId: typeof birth.timeZoneId === 'string' ? birth.timeZoneId : undefined,
    ...(hour !== undefined ? { hour, minute } : shichen ? { shichen } : {}),
  });
}

function checkZiweiBudget(input: Record<string, unknown>) {
  const birth = object(input.birth);
  const clock = object(birth?.clock)?.kind;
  const usesVariableClock = Boolean(birth?.timeZoneId || hasActiveChinaDst(birth) || birth?.timeStandard === 'true-solar');
  const dailyRange = object(input.dailyRange);
  if (clock === 'unknown' || clock === 'shichen') {
    checkLimit(input.includeTimeline === true && (clock === 'unknown' || (input.referenceTime && usesVariableClock)), '紫微出生时段候选的完整时间线请先选定精确出生时刻，或关闭 includeTimeline。');
    checkLimit(dailyRange && (usesVariableClock || dailyRange.preset || dateSpan(dailyRange) > 3), '紫微出生时段流日请先选定精确出生时刻，或使用固定偏移的民用时辰并指定最多 3 天的 dailyRange。');
  }
  checkLimit(clock === 'exact' && (dailyRange?.preset === 'month' || dateSpan(dailyRange) > 14), '紫微远端流日每次最多 14 天，请指定较短的 dailyRange。');
  checkUnknownBirthBudget('ziwei', input);
}

function checkMingluBudget(input: Record<string, unknown>, followup?: FollowupBudgetContext) {
  const birth = object(input.birth);
  const clock = object(birth?.clock)?.kind;
  const fullDetail = object(input.prompt)?.detailMode === 'full' || object(followup?.prompt)?.detailMode === 'full';
  checkLimit(clock === 'unknown' && (birth?.timeZoneId || birth?.timeStandard === 'true-solar'), '命录全天候选使用 IANA 时区或真太阳时时，请选定出生时辰或精确时刻。');
  checkLimit(clock === 'unknown' && hasActiveChinaDst(birth) && input.gender !== undefined
    && includesMingluSystem(input.include, 'ziwei'), '命录的全天八字和紫微候选使用历史夏令时时，请选定出生时辰，或设置 include.ziwei 为 false。');
  checkLimit(clock === 'unknown' && input.gender !== undefined
    && countMingluSystems(input.include, MINGLU_MULTI_SCHOOL_SYSTEMS) >= 3
    && fullDetail, '命录在出生时辰未知时，请使用精简提示词、关闭 include.all 或选定出生时辰。');
  const targetBirth = birth ?? object(input.birthRange);
  const usesVariableClock = Boolean(targetBirth?.timeZoneId || hasActiveChinaDst(targetBirth) || targetBirth?.timeStandard === 'true-solar');
  checkLimit(usesVariableClock && input.timelineYear !== undefined && fullDetail
    && countMingluSystems(input.include, MINGLU_EXPENSIVE_SYSTEMS) >= 4,
    '命录在变时钟且开启流月时间线（timelineYear）时，请使用精简提示词、关闭部分术数，或关闭 timelineYear。');
  checkUnknownBirthBudget('minglu', input);
}

function checkAlmanacBudget({ input, followup }: BudgetCheckContext) {
  const start = calendarDayTimestamp(input.startDate);
  const end = calendarDayTimestamp(input.endDate);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return;
  const dayMs = 86_400_000;
  const total = (end - start) / dayMs + 1;
  const page = object(input.page);
  const offset = count(page?.offset, 0);
  const days = page ? Math.min(total - offset, count(page.limit, 7)) : total;
  const participants = Array.isArray(input.participants) ? input.participants : [];
  for (const participant of participants) {
    checkUnknownBirthObject(object(object(participant)?.birth));
  }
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
  const cost = participants.length * (1 + days + (input.includeBaziMatch === true ? 3 : 0));
  checkLimit(days > (moonPhase ? 7 : 21) || (prompt?.detailMode === 'full' && expandedDays > fullLimit) || cost > 36, '黄历请使用 page.offset 与 page.limit 分页，开启月相、完整详情或加入多人时请减小每页天数。');
}

function checkQizhengBudget(method: 'qizheng' | 'qizheng-range', input: Record<string, unknown>, merged: boolean) {
  const flow = object(input.flow);
  const period = input.periodEvents === true;
  if (period) checkRemoteQizhengPeriodWindow(flow);
  if (method !== 'qizheng-range') return;
  const baseLimit = remoteQizhengRangePageSize(input);
  const limit = merged && period && flow?.kind === 'year' ? Math.max(baseLimit, 2) : baseLimit;
  // Archived pages may omit pageSize and keep the local default.
  if (!period || flow?.kind === 'day' || flow?.kind === 'instant' || flow?.kind === 'year') {
    checkLimit(rangePageSeconds(input, defaultQizhengRangePageSize({ periodEvents: period }), merged) > limit,
      qizhengRangePageLimitMessage(input, limit, merged));
  }
}

function checkRemoteQizhengPeriodWindow(flow: Record<string, unknown> | undefined) {
  checkLimit(flow?.kind === 'year' && !qizhengPeriodShardName(count(flow.year, NaN)),
    '七政全年周期事件仅支持有预计算数据的 1900 至 2100 年；也可关闭 periodEvents。');
  checkLimit(flow?.kind === 'month', '七政月度周期事件需要实时扫描整月；请改用单日流曜或关闭 periodEvents。');
}

const budgetRules: Partial<Record<Method, BudgetRule>> = {
  almanac: checkAlmanacBudget,
  'astrolabe-synastry': ({ input }) => {
    const years = object(input.syncYears);
    const options = object(input.options);
    const countYears = count(years?.endYear, 0) - count(years?.startYear, 1) + 1;
    const derived = ['includeComposite', 'includeDavison', 'includeMarks'].filter((key) => options?.[key] !== false).length;
    checkLimit(countYears > 2 || (countYears > 1 && derived === 3), '西洋双盘每次最多同步两年；两年同步请关闭至少一种派生盘。');
  },
  'qimen-lifetime': ({ input }) => {
    // Scanning civil dates in an IANA zone also resolves historical transitions.
    const limit = object(input.birth)?.timeZoneId ? 180 : 366;
    checkLimit(dateSpan(object(input.periodRange)) > limit, `奇门终身局动态范围每次最多扫描 ${limit} 天。`);
  },
  'bazi-reverse': ({ input }) => {
    checkLimit(count(input.endYear, 0) - count(input.startYear, 1) + 1 > (input.longitude === undefined ? 600 : 300), '四柱反推每次最多查询 600 年；真太阳时最多 300 年。');
  },
  bazi: ({ input }) => checkUnknownBirthBudget('bazi', input),
  'bazi-synastry': ({ input }) => {
    checkSynastrySyncYears(input);
    checkUnknownBirthObject(object(input.person1));
    checkUnknownBirthObject(object(input.person2));
  },
  ziwei: ({ input }) => checkZiweiBudget(input),
  'ziwei-synastry': ({ input }) => {
    checkSynastrySyncYears(input);
    checkUnknownBirthObject(object(object(input.person1)?.birth));
    checkUnknownBirthObject(object(object(input.person2)?.birth));
  },
  fortune: ({ input }) => checkUnknownBirthObject(object(input.birth)),
  'bazi-ziwei': ({ input }) => checkUnknownBirthBudget('bazi-ziwei', input),
  minglu: ({ input, followup }) => checkMingluBudget(input, followup),
  'character-query': ({ input }) => {
    const query = object(input.query);
    if (query?.kind !== 'search') return;
    const limited = ['strokes', 'strokesMin', 'strokesMax', 'wuxing', 'radical', 'pinyin'].some((key) => query[key] !== undefined)
      || query.commonOnly === true;
    checkLimit(!limited && count(query.limit, 50) > 32, '无筛选条件的汉字搜索每页最多 32 项，请指定 query.limit 或增加筛选条件。');
  },
  astrolabe: ({ input }) => checkAstrolabePeriodBudget(input),
  'astrolabe-range': ({ input, mergedRange }) => {
    checkAstrolabePeriodBudget(input);
    const flow = object(input.flow);
    const limit = remoteAstrolabeRangePageSize(input);
    checkLimit(rangePageSeconds(input, defaultAstrolabeRangePageSize({ flow }), mergedRange) > limit, `西洋星盘${flow ? '推运' : '本命'}出生范围${mergedRange ? '合并后' : '每页'}最多 ${limit} 秒。${mergedRange ? '请缩短总范围或分别追问各页。' : '请减小 range.pageSize。'}`);
  },
  qizheng: ({ input, mergedRange }) => checkQizhengBudget('qizheng', input, mergedRange),
  'qizheng-range': ({ input, mergedRange }) => checkQizhengBudget('qizheng-range', input, mergedRange),
};

export function remoteQizhengRangePageSize(source: unknown): number {
  const input = object(source);
  const birth = object(input?.birth);
  const flow = object(input?.flow);
  if (input?.periodEvents === true) {
    return flow?.kind === 'year' && object(input.options)?.nodeModel === 'mean' ? 2 : 1;
  }
  if (flow) return 6;
  return birth?.timeZoneId || birth?.timeStandard === 'true-solar' ? 10 : 12;
}

export function remoteAstrolabeRangePageSize(source: unknown): number {
  const input = object(source);
  const flow = object(input?.flow);
  if (flow) return flow.period ? 1 : 2;
  const birth = object(input?.birth);
  const variableClock = birth?.timeZoneId || birth?.useTrueSolarTime;
  return variableClock ? (object(input?.options)?.includeAsteroids === true ? 4 : 10) : 12;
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

export function prepareRemoteCalculationInput<T>(
  method: Method, source: unknown, parse: (value: unknown) => T, responseMode?: 'full' | 'compact',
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
  // These range schemas place pageSize last. The Worker defaults satisfy both schemas' refinements.
  if (input && range && range.pageSize === undefined) {
    if (method === 'qizheng-range') {
      range.pageSize = remoteQizhengRangePageSize(input);
    }
    if (method === 'astrolabe-range') {
      const limit = remoteAstrolabeRangePageSize(input);
      // Preserve the local page size and input echo when they already fit the Worker budget.
      if (limit < defaultAstrolabeRangePageSize(input)) range.pageSize = limit;
    }
  }
  checkRemoteBudget(method, parsed);
  if (method === 'minglu' && responseMode === 'compact') checkRemoteMingluCompactBudget(parsed, input?.prompt);
  return parsed;
}

export function includesMingluAsteroids(source: unknown): boolean {
  const input = object(source);
  return includesMingluSystem(input?.include, 'astrolabe') && object(input?.astroOptions)?.includeAsteroids === true;
}

function includesFullMingluNatal(input: Record<string, unknown>) {
  const enabledExpensiveCount = countMingluSystems(input.include, MINGLU_EXPENSIVE_SYSTEMS);
  const preciseOrEstimated = object(object(input.birth)?.clock)?.kind === 'exact'
    || (input.estimateAtMidpoint === true && Boolean(object(input.birthRange)));
  return Boolean(input.location && input.gender && preciseOrEstimated
    && includesMingluSystem(input.include, 'astrolabe') && enabledExpensiveCount >= 3);
}

export function checkRemoteMingluCompactBudget(source: unknown, prompt: unknown) {
  const input = object(source);
  if (!input || !includesFullMingluNatal(input)) return;
  const birth = object(input.birth) ?? object(input.birthRange);
  const fullDetail = object(prompt)?.detailMode === 'full';
  // Full-detail compact responses are limited to an explicit reference time.
  if (!input.referenceTime && fullDetail) {
    if (input.birthRange) throw new RemoteBudgetError('命录区间估算请使用完整结果或精简提示词。');
    throw new RemoteBudgetError('命录完整本命资料请使用完整结果、精简提示词，或指定 referenceTime。');
  }
  const variableClock = birth?.timeZoneId || hasActiveChinaDst(birth) || birth?.timeStandard === 'true-solar';
  if (variableClock && includesMingluAsteroids(input)
      && (!input.referenceTime || fullDetail || input.timelineYear !== undefined)) {
    if (input.birthRange) throw new RemoteBudgetError('命录区间估算同时计算出生时区和小行星时，请使用完整结果或关闭小行星。');
    throw new RemoteBudgetError('命录同时计算出生时区和小行星时，请使用完整结果、关闭小行星，或指定 referenceTime、使用精简提示词并关闭流月时间线。');
  }
}

export function remoteCalculationContext(method: Method, context: RuntimeContext): RuntimeContext {
  const isSnapshotMethod = method === 'bazi-ziwei' || method === 'minglu' || method === 'astrolabe-range' || method === 'qizheng-range';
  const base = isSnapshotMethod ? { ...context, remoteSnapshot: true } : context;
  if (method === 'bazi-synastry' || method === 'ziwei-synastry') return { ...base, checkCandidatePairs };
  const load = base.characterShard;
  if (method !== 'character-query' || !load) return base;
  const requested = new Set<string>();
  return {
    ...base,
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

export function isRemoteSnapshotContext(context: RuntimeContext | undefined): context is RuntimeContext {
  return context?.remoteSnapshot === true;
}

export function checkRemoteRangeMetricCount(branches: readonly { metrics: Record<string, unknown> }[], context?: RuntimeContext) {
  if (isRemoteSnapshotContext(context) && branches.some(({ metrics }) => Object.keys(metrics).length > maxMetricFields)) {
    throw new RemoteBudgetError('出生范围的连续指标过多，请缩小每页范围或减少推运项目。');
  }
}

export function checkRemoteBudget(method: Method, source: unknown, mergedRange = false, followup?: FollowupBudgetContext) {
  const input = object(source);
  if (!input) return;
  budgetRules[method]?.({ input, mergedRange, followup });
}

export function checkRemoteRepromptBudget(method: Method, data: Record<string, unknown>, prompt?: unknown) {
  const range = object(data.range);
  const merged = range?.merged === true;
  checkRemoteBudget(method, method === 'character-query' ? { query: data.query } : data.input, merged, {
    prompt,
  });
}
