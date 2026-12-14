import { inputError } from '../../../core/domain-error-base';
import annualDoors from '../data/lifetime-annual-doors.json';
import { resolveBirthCivilDay } from '../../birth-time';
import { lifetimeCivilOffsetAt as offsetAt, lifetimeLocalTime, type LifetimeZone } from './civil-clock';
import { getSolarTermBoundary, getSolarYmdDaySixtyCycle } from '../../calendar';
import { createUtcTimestamp, getCivilDateTimeAtFixedOffset, getUtcDateParts, pad2, resolveCivilDateThreshold, shiftUtcTimestampByTimezone } from '../../shared/civil-time';
import { getBranchIndex, getSixtyCycleIndex, getSixtyCycleName, getYearSixtyCycle, LIUCHONG_MAP, type EarthlyBranch } from '../../ganzhi-foundation';
import { branchPalaces } from '../palace';
import { annualQimenPatterns } from '../chart';
import type { QimenData } from '../types';
import { isQimenLifetimeStageActive, type LifetimeStage } from './stages';

type Stage = LifetimeStage;
export interface DynamicRange { startDate: string; endDate: string }
export const lifetimeYearRange = { minYear: 1900, maxYear: 2200 } as const;
export const lifetimeScanYears = 31;
export interface DynamicContext extends LifetimeZone { timezone: number }
export interface DynamicFact {
  kind: 'annual' | 'month-clash' | 'daily' | 'calendar-note';
  label: string;
  stageIndices: number[];
  interval?: { startTimestamp: number; endTimestamp: number; endExclusive: true; startDateTime: string; endDateTimeExclusive: string };
  timestamp?: number;
  dateTime?: string;
  dates?: Array<{ date: string; ganzhi: string; relation: string; stageIndices: number[] }>;
  flowYear?: string;
  branch?: string;
  palace?: number;
  details: string[];
  supports: string[];
  constraints: string[];
  topics?: string[];
}

const doorFacts: Record<string, { topics: string[]; fact: string; constraint?: boolean }> = annualDoors;
const HOUR = 3_600_000, DAY = 24 * HOUR;
const dateText = (year: number, month: number, day: number) => `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;

export function lifetimeCivilMonthRange(year: number, month: number): DynamicRange {
  const last = getUtcDateParts(new Date(createUtcTimestamp(year, month, 0)));
  return { startDate: dateText(year, month, 1), endDate: dateText(year, month, last.day) };
}

function parseDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw inputError('动态日期须为 YYYY-MM-DD。', 'periodRange');
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const stamp = createUtcTimestamp(year, month - 1, day);
  const check = getUtcDateParts(new Date(stamp));
  if (year < lifetimeYearRange.minYear || year > lifetimeYearRange.maxYear || check.year !== year || check.month !== month || check.day !== day) throw inputError('动态日期须为 1900 至 2200 年的有效公历日。', 'periodRange');
  return { year, month, day, stamp };
}
function termInstant(year: number, index: number) {
  return getSolarTermBoundary(year, index).utcTimestamp;
}
function local(timestamp: number, context: DynamicContext) { return getCivilDateTimeAtFixedOffset(new Date(timestamp), offsetAt(timestamp, context)); }
function localDate(timestamp: number, context: DynamicContext) { const p = local(timestamp, context); return dateText(p.year, p.month, p.day); }
function civilCuts(stamp: number, context: DynamicContext) {
  const parts = getUtcDateParts(new Date(stamp));
  if (context.applyChinaDst) return [resolveBirthCivilDay(parts, context).startUtcMs];
  const { earlyIntervals, mainStartUtcMs } = resolveCivilDateThreshold({ ...parts, ...context });
  return [...earlyIntervals.flatMap(t => [t.startUtcMs, t.endUtcMs]), mainStartUtcMs];
}

export function resolveLifetimeFlowYear(timestamp: number, civilYear: number) {
  const beforeSpring = timestamp < termInstant(civilYear, 3);
  const flowYear = beforeSpring ? civilYear - 1 : civilYear;
  return { flowYear, ganzhi: getYearSixtyCycle(flowYear), phase: beforeSpring ? '立春前' : '立春后' };
}

export function splitLifetimeFlowYears(range: DynamicRange, context: DynamicContext) {
  const start = parseDate(range.startDate), end = parseDate(range.endDate);
  if (start.stamp > end.stamp) throw inputError('动态结束日期不能早于起始日期。', 'periodRange');
  if (end.year - start.year >= lifetimeScanYears) throw inputError(`动态范围最多支持连续 ${lifetimeScanYears} 个年份。`, 'periodRange');
  const intervals = [];
  for (let year = start.year; year <= end.year; year++) {
    // 日期跨午夜回拨可有不连续的 UTC 原像；两端均保留提前抵达、回退、再次抵达。
    const low = civilCuts(year === start.year ? start.stamp : createUtcTimestamp(year, 0, 1), context);
    const high = civilCuts(year === end.year ? end.stamp + DAY : createUtcTimestamp(year + 1, 0, 1), context);
    const cuts = [...new Set([...low, ...high, termInstant(year, 3)])].sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      const startTimestamp = cuts[i - 1], endTimestamp = cuts[i];
      const date = localDate(startTimestamp, context);
      if (!date.startsWith(String(year)) || date < range.startDate || date > range.endDate) continue;
      intervals.push({ year, ...resolveLifetimeFlowYear(startTimestamp, year), startTimestamp, endTimestamp });
    }
  }
  return intervals.sort((a, b) => a.startTimestamp - b.startTimestamp);
}

const yearFacts = new Map<string, Readonly<Pick<QimenData, 'classicPatterns'>>>();

function lifetimeYearFacts(chart: QimenData, year: number, ganzhi: string) {
  // 沿用本命盘的布宫方式，年家仍按三元定局，不能沿用时家拆补、置闰或茅山。
  const key = JSON.stringify([chart.method, chart.centerPalace, chart.feipanMode, year, ganzhi]);
  let facts = yearFacts.get(key);
  if (!facts) {
    facts = Object.freeze({ classicPatterns: annualQimenPatterns(year, ganzhi, chart) });
    if (yearFacts.size >= 128) yearFacts.delete(yearFacts.keys().next().value!);
    yearFacts.set(key, facts);
  }
  return facts;
}

/** 按请求区间生成流年、相冲月建交节和本命空马日支的可核验事实。 */
export function scanLifetimeDynamic(chart: QimenData, stages: readonly Stage[], range: DynamicRange, context: DynamicContext): DynamicFact[] {
  const start = parseDate(range.startDate), end = parseDate(range.endDate);
  const intervals = splitLifetimeFlowYears(range, context);
  const facts: DynamicFact[] = [];
  const palaceName = (n: number) => chart.jiuGongGe.find((p) => p.gong === n)?.name ?? `${n}宫`;
  for (const { year, flowYear, ganzhi, phase, startTimestamp: a, endTimestamp: b } of intervals) {
    // 公历 1900 年立春前仍使用 1899 年盘。
    const yearChart = lifetimeYearFacts(chart, flowYear, ganzhi);
    const branch = ganzhi[1], palace = branchPalaces[branch];
    const natal = chart.jiuGongGe.find((p) => p.gong === palace);
    if (!natal) throw new Error('流年太岁宫在本命盘中不存在。');
    const details = [`${ganzhi}太岁落${palaceName(palace)}；本命宫门${natal.renPan.door || '无'}、星${natal.tianPan.star || '无'}、神${natal.shenPan.god || '无'}。`];
    const supports: string[] = [], constraints: string[] = [];
    const door = doorFacts[natal.renPan.door];
    const topics = new Set(door?.topics ?? ['career']);
    if (door) (door.constraint ? constraints : supports).push(door.fact);
    if (natal.shenPan.god === '六合') { topics.add('marriage'); topics.add('partnership'); supports.push('太岁宫同见六合，传统神象关联合作与协调。'); }
    if (chart.voidBranches?.includes(branch)) supports.push(`流年支${branch}同本命旬空，形成填实条件。`);
    if (chart.horseStar?.branch === branch) { topics.add('relocation'); supports.push(`流年支${branch}同本命驿马，传统取象涉及迁动。`); }
    if (chart.horseStar && LIUCHONG_MAP[chart.horseStar.branch as EarthlyBranch] === branch) { topics.add('relocation'); supports.push(`流年支${branch}冲本命驿马${chart.horseStar.branch}，传统取象涉及迁动。`); }
    for (const pattern of yearChart.classicPatterns ?? []) if (pattern.palaces.includes(palace)) {
      if (pattern.type === 'good') supports.push(`年盘吉格「${pattern.name}」命中太岁宫。`);
      if (pattern.type === 'bad') constraints.push(`年盘凶格「${pattern.name}」命中太岁宫。`);
    }
    facts.push({ kind: 'annual', label: `${year}年${phase}（${ganzhi}）`,
      stageIndices: stages.filter(s => s.startTimestamp < b && s.endTimestamp > a).map(s => s.stageIndex),
      interval: { startTimestamp: a, endTimestamp: b, endExclusive: true, startDateTime: lifetimeLocalTime(a, context), endDateTimeExclusive: lifetimeLocalTime(b, context) },
      flowYear: ganzhi, branch, palace, details, supports, constraints, topics: [...topics] });
    const clash = LIUCHONG_MAP[branch as EarthlyBranch], index = (getBranchIndex(clash) * 2 + 23) % 24;
    const instant = termInstant(clash === '丑' ? flowYear + 1 : flowYear, index);
    if (instant >= a && instant < b) {
      facts.push({ kind: 'month-clash', label: `${clash}月建交节与${ganzhi}年支相冲`, timestamp: instant, dateTime: lifetimeLocalTime(instant, context),
        stageIndices: stages.filter(s => isQimenLifetimeStageActive(s, instant)).map(s => s.stageIndex),
        flowYear: ganzhi, branch: clash, palace: branchPalaces[clash], details: [`${clash}月建与${branch}年支相冲，落${palaceName(branchPalaces[clash])}；交节以实际瞬时定位。`], supports: [], constraints: [] });
    }
  }
  const groups = new Map<string, NonNullable<DynamicFact['dates']>>();
  const firstDayIndex = getSixtyCycleIndex(getSolarYmdDaySixtyCycle(start.year, start.month, start.day));
  const date = new Date(start.stamp);
  for (let stamp = start.stamp, dayIndex = firstDayIndex; stamp <= end.stamp; stamp += DAY, dayIndex++) {
    date.setTime(stamp);
    const { year, month, day } = getUtcDateParts(date);
    const text = dateText(year, month, day);
    const ganzhi = getSixtyCycleName(dayIndex), branch = ganzhi[1];
    const relations = [chart.voidBranches?.includes(branch) ? '本命空亡填实' : '', chart.horseStar?.branch === branch ? '日支同本命驿马' : '', chart.horseStar && LIUCHONG_MAP[chart.horseStar.branch as EarthlyBranch] === branch ? '日支冲本命驿马' : ''].filter(Boolean);
    // 逆投影只用于证实日期存在。凡可能跨限或无法证明存在，都取该日所有实际 UTC 区间。
    const witness = context.timeZoneId ? shiftUtcTimestampByTimezone(stamp + 12 * HOUR, -offsetAt(stamp, context)) : stamp;
    const exists = !context.timeZoneId || localDate(witness, context) === text;
    if (!relations.length && exists) continue;
    const a = stamp - 36 * HOUR, b = stamp + DAY + 36 * HOUR;
    let hits = stages.filter(s => s.startTimestamp < b && s.endTimestamp > a);
    if (!exists || hits.some(s => s.startTimestamp > a || s.endTimestamp < b)) {
      try {
        const { intervals: dayParts } = resolveBirthCivilDay({ year, month, day }, context);
        hits = hits.filter(s => dayParts.some(p => s.startTimestamp < p.endUtcMs && s.endTimestamp > p.startUtcMs));
      } catch (error) {
        if (!(error instanceof Error) || !error.message.endsWith('整日不存在。')) throw error;
        facts.push({ kind: 'calendar-note', label: `${text} 当地公历日缺失`, stageIndices: [],
          details: [`${context.timeZoneId} 的 ${text} 整日不存在，已跳过该日的日支扫描。`], supports: [], constraints: [] });
        continue;
      }
    }
    const stageIndices = hits.map(s => s.stageIndex);
    for (const relation of relations) {
      const key = `${year}:${relation}`, list = groups.get(key) ?? [];
      list.push({ date: text, ganzhi, relation, stageIndices }); groups.set(key, list);
    }
  }
  for (const [key, dates] of groups) facts.push({ kind: 'daily', label: key.replace(':', '年'), stageIndices: [...new Set(dates.flatMap((d) => d.stageIndices))], dates, details: ['仅计算当地日支与本命盘的空亡或驿马关系；日期级事实不指定具体时辰。'], supports: [], constraints: [] });
  return facts;
}
