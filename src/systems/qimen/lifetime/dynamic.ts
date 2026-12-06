import { inputError } from '../../../core/domain-error-base';
import annualDoors from '../data/lifetime-annual-doors.json';
import { birthTimezoneMinutes } from '../../birth-time';
import { getSolarTermBoundary, getSolarYmdDaySixtyCycle } from '../../calendar';
import { createTimezoneOffsetReader, createUtcTimestamp, formatCivilDateTime, getCivilDateTimeAtFixedOffset, getUtcDateParts, resolveCivilDateThreshold, resolveCivilDayStart, resolveCivilDayWindow, shiftUtcTimestampByTimezone } from '../../shared/civil-time';
import { getBranchIndex, getSixtyCycleIndex, getSixtyCycleName, getYearSixtyCycle, LIUCHONG_MAP, type EarthlyBranch } from '../../ganzhi-foundation';
import { branchPalaces } from '../palace';
import { generateQimen } from '../chart';
import type { QimenData } from '../types';
import { getQimenLifetimeStageInterval, isQimenLifetimeStageActive, type LifetimeStage } from './stages';
import type { DecadalStage } from './decadal';

type Stage = LifetimeStage | DecadalStage;
export interface DynamicRange { startDate: string; endDate: string }
export interface DynamicContext { timezone: number; timeZoneId?: string }
export interface DynamicFact {
  kind: 'annual' | 'month-clash' | 'daily' | 'calendar-note';
  label: string;
  stageIndices: number[];
  interval?: { startTimestamp: number; endTimestamp: number; endExclusive: true };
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
const pad = (n: number) => String(n).padStart(2, '0');
const dateText = (year: number, month: number, day: number) => `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;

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
  if (year < 1900 || year > 2200 || check.year !== year || check.month !== month || check.day !== day) throw inputError('动态日期须为 1900 至 2200 年的有效公历日。', 'periodRange');
  return { year, month, day, stamp };
}
function termInstant(year: number, index: number) {
  return getSolarTermBoundary(year, index).utcTimestamp;
}
const offsetReaders = new WeakMap<DynamicContext, (instant: number) => number>();
function offsetAt(timestamp: number, context: DynamicContext) {
  if (context.timeZoneId) {
    let reader = offsetReaders.get(context);
    if (!reader) {
      reader = createTimezoneOffsetReader(context.timeZoneId);
      offsetReaders.set(context, reader);
    }
    return reader(timestamp);
  }
  return birthTimezoneMinutes(context.timezone) / 60;
}
function local(timestamp: number, context: DynamicContext) { return getCivilDateTimeAtFixedOffset(new Date(timestamp), offsetAt(timestamp, context)); }
function localDate(timestamp: number, context: DynamicContext) { const p = local(timestamp, context); return dateText(p.year, p.month, p.day); }
function dayStart(parts: { year: number; month: number; day: number }, context: DynamicContext) {
  if (context.timeZoneId) {
    // 跳日的零点阈值落在跳变瞬时，与下一有效日期共用边界。
    return resolveCivilDateThreshold({ ...parts, timeZoneId: context.timeZoneId }).firstStartUtcMs;
  }
  return resolveCivilDayStart({ ...parts, timezone: context.timezone }).utcTimestamp;
}
function shiftedDay(stamp: number, amount: number) { return getUtcDateParts(new Date(stamp + amount * DAY)); }
function stageAtInstant(stages: readonly Stage[], instant: number, date: string) {
  return stages.filter((stage) => isQimenLifetimeStageActive(stage, instant, date)).map((stage) => stage.stageIndex);
}
function stageAtDate(stages: readonly Stage[], date: string) { return stages.filter((s) => s.calendarStart <= date && date <= s.calendarEnd).map((s) => s.stageIndex); }
function stagesInInterval(stages: readonly Stage[], start: number, end: number, context: DynamicContext) {
  const first = localDate(start, context), last = localDate(end - 1, context);
  return stages.filter((stage) => {
    const interval = getQimenLifetimeStageInterval(stage);
    return interval ? interval.start < end && interval.end > start
      : stage.calendarStart <= last && stage.calendarEnd >= first;
  }).map((stage) => stage.stageIndex);
}

export function resolveLifetimeFlowYear(timestamp: number, civilYear: number) {
  const beforeSpring = timestamp < termInstant(civilYear, 3);
  const flowYear = beforeSpring ? civilYear - 1 : civilYear;
  return { flowYear, ganzhi: getYearSixtyCycle(flowYear), phase: beforeSpring ? '立春前' : '立春后' };
}

export function splitLifetimeFlowYears(range: DynamicRange, context: DynamicContext) {
  const start = parseDate(range.startDate), end = parseDate(range.endDate);
  if (start.stamp > end.stamp) throw inputError('动态结束日期不能早于起始日期。', 'periodRange');
  if (end.year > start.year + 30) throw inputError('动态范围最多支持连续 31 个年份。', 'periodRange');
  const rangeStart = dayStart(start, context), rangeEnd = dayStart(shiftedDay(end.stamp, 1), context);
  const intervals = [];
  for (let year = start.year; year <= end.year; year++) {
    const yearStart = dayStart({ year, month: 1, day: 1 }, context);
    const yearEnd = dayStart({ year: year + 1, month: 1, day: 1 }, context);
    const lichun = termInstant(year, 3);
    for (const [lower, upper] of [[yearStart, lichun], [lichun, yearEnd]]) {
      const startTimestamp = Math.max(lower, rangeStart), endTimestamp = Math.min(upper, rangeEnd);
      if (startTimestamp >= endTimestamp) continue;
      intervals.push({ year, ...resolveLifetimeFlowYear(startTimestamp, year), startTimestamp, endTimestamp });
    }
  }
  return intervals;
}

const yearFacts = new Map<string, Readonly<Pick<QimenData, 'classicPatterns'>>>();

function lifetimeYearFacts(method: QimenData['method'], year: number, context: DynamicContext) {
  const key = JSON.stringify([method, year, context.timeZoneId ?? context.timezone]);
  let facts = yearFacts.get(key);
  if (!facts) {
    const sample = createUtcTimestamp(year, 5, 15, 12);
    const minutes = Math.round(offsetAt(sample, context) * 3600) / 60;
    const chart = generateQimen(new Date(sample), method, 'year', 'chaibu',
      undefined, minutes, context.timeZoneId, { evidence: false, seasonality: false });
    facts = Object.freeze({ classicPatterns: chart.classicPatterns });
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
    const yearChart = lifetimeYearFacts(chart.method, flowYear, context);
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
    facts.push({ kind: 'annual', label: `${year}年${phase}（${ganzhi}）`, stageIndices: stagesInInterval(stages, a, b, context), interval: { startTimestamp: a, endTimestamp: b, endExclusive: true }, flowYear: ganzhi, branch, palace, details, supports, constraints, topics: [...topics] });
    const clash = LIUCHONG_MAP[branch as EarthlyBranch], index = (getBranchIndex(clash) * 2 + 23) % 24;
    const instant = termInstant(clash === '丑' ? flowYear + 1 : flowYear, index);
    if (instant >= a && instant < b) {
      const date = localDate(instant, context), localTime = formatCivilDateTime(local(instant, context));
      facts.push({ kind: 'month-clash', label: `${clash}月建交节与${ganzhi}年支相冲`, timestamp: instant, dateTime: localTime, stageIndices: stageAtInstant(stages, instant, date), flowYear: ganzhi, branch: clash, palace: branchPalaces[clash], details: [`${clash}月建与${branch}年支相冲，落${palaceName(branchPalaces[clash])}；交节以实际瞬时定位。`], supports: [], constraints: [] });
    }
  }
  const groups = new Map<string, NonNullable<DynamicFact['dates']>>();
  const firstDayIndex = getSixtyCycleIndex(getSolarYmdDaySixtyCycle(start.year, start.month, start.day));
  const date = new Date(start.stamp);
  for (let stamp = start.stamp, dayIndex = firstDayIndex; stamp <= end.stamp; stamp += DAY, dayIndex++) {
    date.setTime(stamp);
    const { year, month, day } = getUtcDateParts(date);
    const text = dateText(year, month, day);
    if (context.timeZoneId) {
      // 当地正午有效即可确认该日存在；遇跳时再核对完整日期窗口。
      const noon = stamp + 12 * HOUR, offsets = new Set([-36, 0, 36].map((hours) => offsetAt(noon + hours * HOUR, context)));
      const candidates = [...offsets].filter((offset) => {
        const p = local(shiftUtcTimestampByTimezone(noon, -offset), context);
        return p.year === year && p.month === month && p.day === day && p.hour === 12 && p.minute === 0 && p.second === 0;
      });
      if (!candidates.length) {
        try {
          resolveCivilDayWindow({ year, month, day, timeZoneId: context.timeZoneId });
        } catch (error) {
          if (!(error instanceof Error) || !error.message.endsWith('整日不存在。')) throw error;
          facts.push({ kind: 'calendar-note', label: `${text} 当地公历日缺失`, stageIndices: stageAtDate(stages, text),
            details: [`${context.timeZoneId} 的 ${text} 整日不存在，已跳过该日的日支扫描。`], supports: [], constraints: [] });
          continue;
        }
      }
    }
    const ganzhi = getSixtyCycleName(dayIndex), branch = ganzhi[1];
    const relations = [chart.voidBranches?.includes(branch) ? '本命空亡填实' : '', chart.horseStar?.branch === branch ? '日支同本命驿马' : '', chart.horseStar && LIUCHONG_MAP[chart.horseStar.branch as EarthlyBranch] === branch ? '日支冲本命驿马' : ''].filter(Boolean);
    for (const relation of relations) {
      const key = `${year}:${relation}`, list = groups.get(key) ?? [];
      list.push({ date: text, ganzhi, relation, stageIndices: stageAtDate(stages, text) }); groups.set(key, list);
    }
  }
  for (const [key, dates] of groups) facts.push({ kind: 'daily', label: key.replace(':', '年'), stageIndices: [...new Set(dates.flatMap((d) => d.stageIndices))], dates, details: ['仅计算当地日支与本命盘的空亡或驿马关系；日期级事实不指定具体时辰。'], supports: [], constraints: [] });
  return facts;
}
