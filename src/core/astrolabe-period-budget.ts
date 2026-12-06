import { asRecord as object } from '../lib/record-coerce';
import { WESTERN_PLANETS } from '../systems/astrology/constants';

const localHelp = '请缩小本页范围、分批请求，或在浏览器及本地 CLI 计算完整结果。';

export class RemoteBudgetError extends Error {
  constructor(reason: string) {
    super(`远端计算超出 Worker 预算。${reason}${localHelp}`);
  }
}

export function budgetCount(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function checkBudgetLimit(exceeded: unknown, reason: string) {
  if (exceeded) throw new RemoteBudgetError(reason);
}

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

export function checkAstrolabePeriodBudget(input: Record<string, unknown>) {
  const birth = object(input.birth);
  const flow = object(input.flow);
  const period = object(flow?.period);
  if (!period || typeof period.end !== 'string' || typeof period.start !== 'string') return;
  const cursor = typeof period.cursor === 'string' ? period.cursor : period.start;
  const days = Math.min(budgetCount(period.pageDays, 7), (Date.parse(period.end) - Date.parse(cursor)) / 86_400_000);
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
  const cap = aspects ? aspectCap : 44;
  checkBudgetLimit(bodyDays > cap || (lunarAspects && days > 5), periodBudgetMessage);
  const techniques = Array.isArray(flow?.techniques) ? flow.techniques : undefined;
  const solarReturn = !techniques || techniques.includes('solar-return');
  checkBudgetLimit(techniques?.includes('astrocartography'), '西洋星盘周期事件与迁移占星请分开计算。');
  checkBudgetLimit(solarReturn && (days > 1 || bodyDays > 3 || needsChartHeadroom), '西洋星盘周期事件与返照合算时限固定时区、1 日和 3 个星体，请关闭小行星。');
  checkBudgetLimit(solarReturn && (!kinds || kinds.includes('eclipse')), '西洋星盘交食与返照请分开计算。');
}
