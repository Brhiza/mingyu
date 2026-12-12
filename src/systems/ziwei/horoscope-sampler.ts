import { inputError } from '../../core/domain-error-base';
import { correctBirthClock, normalizeChinaHistoricalDstOffset, resolveChinaDstCandidateClock, type BirthClock } from '../birth-time';
import { createTimezoneOffsetReader, getCivilDateTimeAtFixedOffset } from '../shared/civil-time';
import { formatSolarDate as dateString } from './calendar';
import { buildZiweiAstrolabe } from './chart';
import { buildZiweiHoroscope } from './horoscope';
import type { ZiweiEngineRules } from './types';

export const BEIJING_OFFSET_MS = 8 * 3_600_000;
export const timeIndex = (hour: number) => (hour === 23 ? 12 : Math.floor((hour + 1) / 2));
export const wallTimestamp = (parts: Parameters<typeof dateString>[0] & { hour: number; minute: number; second: number }) => {
  const clock = [parts.hour, parts.minute, parts.second].map((value) => String(value).padStart(2, '0')).join(':');
  return `${dateString(parts)}T${clock}`;
};

export function createZiweiFlowClock(birth: BirthClock, timezone: number) {
  const zone = birth.timeZoneId?.trim();
  const usesChinaDst = birth.applyChinaDst;
  const readCivilOffset = zone
    ? createTimezoneOffsetReader(zone)
    : usesChinaDst
      ? (timestamp: number) => (resolveChinaDstCandidateClock(timestamp).usedChinaDstCorrection ? 9 : 8)
      : () => timezone;
  const read = async (utcTimestamp: number, chartClock: boolean) => {
    const civilOffset = readCivilOffset(utcTimestamp);
    const offset = chartClock
      ? (birth.applyChinaDst ? 8 : normalizeChinaHistoricalDstOffset(zone, civilOffset, utcTimestamp))
      : civilOffset;
    const corrected = chartClock
      ? await correctBirthClock(birth, { utcTimestamp, timezone: offset })
      : { timestamp: utcTimestamp };
    return { offset, timestamp: corrected.timestamp, wall: getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), offset) };
  };
  const boundary = async (wallMs: number, chartClock: boolean) => {
    if (!zone && !usesChinaDst && (!chartClock || birth.timeStandard !== 'true-solar')) {
      const offset = chartClock && birth.applyChinaDst ? 8 : timezone;
      return (Math.ceil(wallMs / 1000) - Math.round(offset * 3600)) * 1000;
    }
    const center = wallMs / 1000;
    let low = center - 172_800;
    let high = center + 172_800;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      const { offset, timestamp } = await read(mid * 1000, chartClock);
      if (timestamp + offset * 3_600_000 < wallMs) low = mid;
      else high = mid;
    }
    return high * 1000;
  };
  return { read, boundary, readCivilOffset };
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
