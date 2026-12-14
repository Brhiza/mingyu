import { inputError } from '../../core/domain-error-base';
import { civilShichenIndex as timeIndex } from '../shared/shichen';
import { chinaDstCivilOffsetAt, correctBirthClock, normalizeChinaHistoricalDstOffset, type BirthClock } from '../birth-time';
import { civilOffsetSegments, createTimezoneOffsetReader, getCivilDateTimeAtFixedOffset, parseIsoTimestamp, shiftUtcTimestampByTimezone } from '../shared/civil-time';
export { formatCivilDateTime as wallTimestamp } from '../shared/fixed-offset-time';
import type { ZiweiExactData } from '../ziwei';
import { formatSolarDate as dateString } from './calendar';
import { buildZiweiAstrolabe } from './chart';
import { buildZiweiHoroscope } from './horoscope';
import type { ZiweiEngineRules } from './types';

export const BEIJING_OFFSET_MS = 8 * 3_600_000;
export { timeIndex };

export function createZiweiFlowClock(birth: BirthClock, timezone: number) {
  const zone = birth.timeZoneId?.trim();
  const usesChinaDst = birth.applyChinaDst;
  const readCivilOffset = zone
    ? createTimezoneOffsetReader(zone)
    : usesChinaDst
      ? chinaDstCivilOffsetAt
      : () => timezone;
  const chartOffset = (ts: number) => usesChinaDst ? 8 : normalizeChinaHistoricalDstOffset(zone, readCivilOffset(ts), ts);
  const read = async (utcTimestamp: number, chartClock: boolean) => {
    const offset = chartClock ? chartOffset(utcTimestamp) : readCivilOffset(utcTimestamp);
    const corrected = chartClock
      ? await correctBirthClock(birth, { utcTimestamp, timezone: offset })
      : { timestamp: utcTimestamp };
    return { offset, timestamp: corrected.timestamp, wall: getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), offset) };
  };
  // UTC 单调递增，钟表却可能越过同一阈值三次（跨午夜回拨）。
  // 只在偏移固定的区间内反求整秒交界，保留进入、退回、再次进入的全部切点。
  const findThresholds = async (wallMs: number, chartClock: boolean) => {
    const solar = chartClock && birth.timeStandard === 'true-solar';
    const readOffset = chartClock ? chartOffset : readCivilOffset;
    const lower = wallMs - 172_800_000, upper = wallMs + 172_800_000;
    const parts: Array<{ start: number; end: number; offset: number }> = [];
    if (zone || (!chartClock && usesChinaDst)) {
      for (const part of civilOffsetSegments(lower, upper, readOffset)) {
        const last = parts.at(-1);
        if (last && last.offset === part.offset) last.end = part.end;
        else parts.push(part);
      }
    } else parts.push({ start: lower, end: upper, offset: readOffset(wallMs) });

    const cuts: number[] = [];
    let after = false;
    for (const { start, end, offset } of parts) {
      const cutoff = shiftUtcTimestampByTimezone(wallMs, -offset);
      let first = Math.max(start, Math.min(end, cutoff));
      if (solar) {
        let low = start / 1000 - 1, high = end / 1000;
        while (high - low > 1) {
          const mid = Math.floor((low + high) / 2);
          const { timestamp } = await correctBirthClock(birth, { utcTimestamp: mid * 1000, timezone: offset });
          if (timestamp < cutoff) low = mid;
          else high = mid;
        }
        first = high * 1000;
      }
      if (after !== (first === start)) cuts.push(start);
      if (first > start && first < end) cuts.push(first);
      after = first < end;
    }
    return cuts;
  };
  const civilCuts = new Map<number, Promise<number[]>>();
  const chartCuts = new Map<number, Promise<number[]>>();
  const thresholds = (wallMs: number, chartClock: boolean) => {
    const cache = chartClock ? chartCuts : civilCuts;
    const cached = cache.get(wallMs);
    if (cached) return cached;
    const result = findThresholds(wallMs, chartClock);
    cache.set(wallMs, result);
    return result;
  };
  const boundary = async (wallMs: number, chartClock: boolean) => (await thresholds(wallMs, chartClock))[0]!;
  return { read, boundary, thresholds, readCivilOffset };
}

export async function readZiweiHoroscope(
  chart: ReturnType<typeof buildZiweiAstrolabe>,
  flowClock: ReturnType<typeof createZiweiFlowClock>,
  timestamp: number,
  birthCivilDate: { year: number; month: number; day: number },
) {
  const [{ offset, wall: local }, { wall: referenceWall }] = await Promise.all([
    flowClock.read(timestamp, false),
    flowClock.read(timestamp, true),
  ]);
  if (local.year < 1 || local.year > 2500) throw inputError('运限当地年份须在公元 1 至 2500 年。', 'referenceTime');
  const index = timeIndex(referenceWall.hour);
  const horoscope = buildZiweiHoroscope(chart, referenceWall, index, {
    solarTermTimestamp: timestamp,
    birthCivilDate,
    referenceCivilDate: local,
  });
  return { offset, local, referenceWall, index, horoscope };
}

const recentNatalAstrolabes = new Map<string, ReturnType<typeof buildZiweiAstrolabe>>();

export function readNatalAstrolabe(
  solarDate: Parameters<typeof buildZiweiAstrolabe>[0]['solarDate'],
  hourTimeIndex: number,
  gender: Parameters<typeof buildZiweiAstrolabe>[0]['gender'],
  rules: ZiweiEngineRules,
  solarTermTimestamp: number,
) {
  const date = typeof solarDate === 'string' ? solarDate : dateString(solarDate);
  const exactTerms = rules.yearDivide === 'exact' || rules.horoscopeDivide === 'exact';
  const key = JSON.stringify([date, hourTimeIndex, gender, rules, exactTerms ? solarTermTimestamp : null]);
  const cached = recentNatalAstrolabes.get(key);
  if (cached) return cached;
  const chart = buildZiweiAstrolabe({
    solarDate: date,
    timeIndex: hourTimeIndex,
    gender,
    rules,
    solarTermTimestamp,
  });
  if (recentNatalAstrolabes.size >= 32) recentNatalAstrolabes.delete(recentNatalAstrolabes.keys().next().value!);
  recentNatalAstrolabes.set(key, chart);
  return chart;
}

export function restoreZiweiFlowClock(data: ZiweiExactData) {
  const { birth } = data.input;
  return birth.clock.kind === 'exact'
    ? createZiweiFlowClock({ ...birth, ...birth.clock }, data.basis.timezone) : undefined;
}

/** 由原盘校正前后的钟表及原始时辰恢复运限。晚子换日只交给排盘引擎做一次。 */
export function restoreZiweiFlowChart(data: ZiweiExactData) {
  const clock = restoreZiweiFlowClock(data);
  if (!clock) return;
  const { correctedLocalDateTime, timeIndex, rules, utcDateTime } = data.basis;
  const birthTimestamp = parseIsoTimestamp(utcDateTime);
  const chart = readNatalAstrolabe(correctedLocalDateTime.slice(0, 10), timeIndex, data.input.gender, rules, birthTimestamp);
  return { chart, clock, birthTimestamp };
}

export function createZiweiHoroscopeSampler(params: {
  chart: ReturnType<typeof buildZiweiAstrolabe>;
  flowClock: ReturnType<typeof createZiweiFlowClock>;
  birthUtcTimestamp: number;
  birthCivilDate: { year: number; month: number; day: number };
}) {
  return async (timestamp: number) => {
    if (timestamp < params.birthUtcTimestamp) throw inputError('运限参考时刻不得早于出生瞬时。', 'referenceTime');
    return readZiweiHoroscope(params.chart, params.flowClock, timestamp, params.birthCivilDate);
  };
}
