import type { Method } from './method-meta';
import type { RuntimeContext } from './runtime-context';

const localHelp = '请缩小本页范围、分批请求，或在浏览器及本地 CLI 计算完整结果。';

export class RemoteBudgetError extends Error {
  constructor(reason: string) {
    super(`远端计算超出 Worker 预算。${reason}${localHelp}`);
  }
}

export const REMOTE_COMPACT_BYTES = 512 * 1024;

export function createAssetSubrequestBudget() {
  let remaining = 42;
  return () => {
    if (remaining === 0) throw new RemoteBudgetError('单次 HTTP 请求最多读取 42 项未缓存的静态资源。');
    remaining--;
  };
}

function checkCandidatePairs(first: number, second: number) {
  if (first > 1 && second > 1 && first * second > 52) {
    throw new RemoteBudgetError('双方出生时间均有多个候选时最多比较 52 组。');
  }
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function count(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function checkRemoteBudget(method: Method, source: unknown, mergedRange = false, followupPrompt?: unknown) {
  const input = object(source);
  if (!input) return;
  if (method === 'almanac') {
    if (typeof input.startDate !== 'string' || typeof input.endDate !== 'string') return;
    const total = (Date.parse(input.endDate) - Date.parse(input.startDate)) / 86_400_000 + 1;
    const page = object(input.page);
    const days = page ? Math.min(total - count(page.offset, 0), count(page.limit, 7)) : total;
    const participants = Array.isArray(input.participants) ? input.participants.length : 0;
    const moonPhase = input.includeMoonPhase === true;
    const full = object(input.prompt)?.detailMode === 'full' || object(followupPrompt)?.detailMode === 'full';
    // Saved eight-day unpaginated compact results already support a full follow-up.
    const fullLimit = followupPrompt && !page && object(input.prompt)?.detailMode !== 'full' ? 8 : 7;
    const cost = participants * (1 + days + (input.includeBaziMatch === true ? 3 : 0));
    if (days > (moonPhase ? 7 : full ? fullLimit : 21) || cost > 48) {
      throw new RemoteBudgetError('黄历请使用 page.offset 与 page.limit 分页，开启月相、完整详情或加入多人时请减小每页天数。');
    }
  }
  if (method === 'astrolabe-synastry') {
    const years = object(input.syncYears);
    const options = object(input.options);
    const countYears = count(years?.endYear, 0) - count(years?.startYear, 1) + 1;
    const derived = ['includeComposite', 'includeDavison', 'includeMarks'].filter((key) => options?.[key] !== false).length;
    if (countYears > 2 || (countYears > 1 && derived === 3)) {
      throw new RemoteBudgetError('西洋双盘每次最多同步两年；两年同步请关闭至少一种派生盘。');
    }
  }
  if (method === 'qimen-lifetime') {
    const range = object(input.periodRange);
    if (typeof range?.startDate === 'string' && typeof range.endDate === 'string'
        && (Date.parse(range.endDate) - Date.parse(range.startDate)) / 86_400_000 + 1 > 366) {
      throw new RemoteBudgetError('奇门终身局动态范围每次最多扫描 366 天。');
    }
  }
  if (method === 'bazi-reverse' && count(input.endYear, 0) - count(input.startYear, 1) + 1 > (input.longitude === undefined ? 600 : 300)) {
    throw new RemoteBudgetError('四柱反推每次最多查询 600 年；真太阳时最多 300 年。');
  }
  if (method === 'character-query') {
    const query = object(input.query);
    if (query?.kind !== 'search') return;
    const limited = ['strokes', 'strokesMin', 'strokesMax', 'wuxing', 'radical', 'pinyin'].some((key) => query[key] !== undefined)
      || query.commonOnly === true;
    if (!limited && count(query.limit, 50) > 32) {
      throw new RemoteBudgetError('无筛选条件的汉字搜索每页最多 32 项，请指定 query.limit 或增加筛选条件。');
    }
  }
  if (method === 'astrolabe' || method === 'astrolabe-range') {
    const period = object(object(input.flow)?.period);
    if (period && typeof period.end === 'string' && typeof period.start === 'string') {
      const cursor = typeof period.cursor === 'string' ? period.cursor : period.start;
      const days = Math.min(count(period.pageDays, 7), (Date.parse(period.end) - Date.parse(cursor)) / 86_400_000);
      const bodies = Array.isArray(period.bodies) ? period.bodies.length : 10;
      const kinds = Array.isArray(period.kinds) ? period.kinds : undefined;
      if ((!kinds || kinds.includes('sky_aspect') || kinds.includes('transit_aspect')) && days * bodies > 56) {
        throw new RemoteBudgetError('西洋星盘周期事件请缩小 flow.period.pageDays 或减少星体。');
      }
    }
  }
  if (method === 'qizheng-range' && input.periodEvents === true && object(input.flow)?.kind === 'year') {
    const range = object(input.range);
    const start = typeof range?.start === 'string' ? Date.parse(range.start) : NaN;
    const end = typeof range?.end === 'string' ? Date.parse(range.end) : NaN;
    const seconds = Math.min(count(range?.pageSize, 1), (end - start) / 1000 - count(range?.cursor, 0));
    if (seconds > 2) throw new RemoteBudgetError('七政全年周期事件请将出生范围每页设为 1 至 2 秒。');
  }
  if (mergedRange && (method === 'astrolabe-range' || method === 'qizheng-range')) {
    const range = object(input.range);
    if (typeof range?.start !== 'string' || typeof range.end !== 'string') return;
    const seconds = (Date.parse(range.end) - Date.parse(range.start)) / 1000;
    const flow = object(input.flow);
    const limit = method === 'astrolabe-range' ? (flow?.period ? 2 : flow ? 4 : 20) : (input.periodEvents ? 4 : 30);
    if (seconds > limit) throw new RemoteBudgetError('完整出生范围结果的追问需要重新校验全部采样。');
  }
}

export function remoteCalculationContext(method: Method, context: RuntimeContext): RuntimeContext {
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

export function checkRemoteRepromptBudget(method: Method, data: Record<string, unknown>, prompt?: unknown) {
  const range = object(data.range);
  checkRemoteBudget(method, method === 'character-query' ? { query: data.query } : data.input, range?.merged === true, prompt);
}
