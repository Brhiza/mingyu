import { Astronomy } from './engine';
import { createTimezoneOffsetReader, formatCivilDateTime, getCivilDateTimeAtFixedOffset, resolveCivilDayWindow, resolveLegacyCivilDayWindow } from '../huangji/civil-time';
type Input = { timestamp: number; year: number; month: number; day: number; latitude: number; longitude: number; timezone: number; timeZoneId?: string };
type Direction = '上行' | '下行';
type DaySpan = { startUtcMs: number; endUtcMs: number };
type ModernWindow = ReturnType<typeof resolveCivilDayWindow>;
type LegacyWindow = ReturnType<typeof resolveLegacyCivilDayWindow>;
type DayWindow = ModernWindow | LegacyWindow;
type CrossingStatus = '正常交点' | '全天高于阈值' | '全天低于阈值' | '交点位于回拨间隔';
type CrossingGroup = { name: string; threshold: number; status: CrossingStatus; crossings: Array<{ direction: Direction; utcTimestamp: number; localDateTime: string; timezone: number }> };
type SolarIlluminationResult<W extends DayWindow> = {
  window: W;
  sunriseSunset: CrossingGroup;
  civilTwilight: CrossingGroup;
  nauticalTwilight: CrossingGroup;
  astronomicalTwilight: CrossingGroup;
  daylight: boolean;
  sun: { geometricAltitudeDegrees: number; azimuthDegrees: number; declinationDegrees: number };
  limitation: string;
};

function inIntervals(timestamp: number, intervals: ReadonlyArray<DaySpan>) {
  return intervals.some((span) => timestamp >= span.startUtcMs && timestamp < span.endUtcMs);
}

/** 本地民用日的太阳高度阈值交点；支持极昼极夜及重历日期的多组交点。 */
function prepareWindowDay<W extends DayWindow>(input: Input, window: W, activeIntervals: ReadonlyArray<DaySpan>) {
  if (!inIntervals(input.timestamp, activeIntervals)) throw new Error('出生时刻不在指定当地民用日内。');
  const observer = new Astronomy.Observer(input.latitude, input.longitude, 0), offsetAt = input.timeZoneId ? createTimezoneOffsetReader(input.timeZoneId) : () => input.timezone;
  const toLocal = (timestamp: number) => { const timezone = offsetAt(timestamp); return { timezone, localDateTime: formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone)) }; };
  const horizontal = (timestamp: number) => {
    const date = new Date(timestamp), equator = Astronomy.Equator(Astronomy.Body.Sun, date, observer, true, true);
    const horizon = Astronomy.Horizon(date, observer, equator.ra, equator.dec, '');
    return { altitude: horizon.altitude, azimuth: horizon.azimuth, declination: equator.dec, distance: equator.dist };
  };
  const isAboveThreshold = (utcTimestamp: number, threshold: number) => {
    const sample = horizontal(utcTimestamp);
    const comparison = threshold === -0.833
      ? sample.altitude + Math.asin(695_700 / Astronomy.KM_PER_AU / sample.distance) * 180 / Math.PI
      : sample.altitude;
    return comparison >= (threshold === -0.833 ? -34 / 60 : threshold);
  };
  const crossingsFor = (name: string, threshold: number) => {
    const allCrossings: Array<{ direction: Direction; utcTimestamp: number; localDateTime: string; timezone: number }> = [];
    for (const [direction, label] of [[1, '上行'], [-1, '下行']] as const) {
      let current = window.startUtcMs;
      while (current < window.endUtcMs) {
        const days = (window.endUtcMs - current) / 86_400_000 + 1;
        const found = threshold === -0.833 ? Astronomy.SearchRiseSet(Astronomy.Body.Sun, observer, direction, new Date(current), days)
          : Astronomy.SearchAltitude(Astronomy.Body.Sun, observer, direction, new Date(current), days, threshold);
        if (!found) break;
        const utcTimestamp = found.date.getTime();
        if (utcTimestamp >= window.endUtcMs) break;
        if (utcTimestamp < current) throw new Error('太阳高度交点未按时间递增。');
        allCrossings.push({ direction: label, utcTimestamp, ...toLocal(utcTimestamp) });
        current = utcTimestamp + 1000;
        if (allCrossings.length > 16) throw new Error('太阳高度交点数量异常。');
      }
    }
    allCrossings.sort((a, b) => a.utcTimestamp - b.utcTimestamp);
    const crossings = allCrossings.filter((item) => inIntervals(item.utcTimestamp, activeIntervals));
    let status: CrossingStatus = '正常交点';
    if (!crossings.length) {
      const abovePerInterval = activeIntervals.map((span) => isAboveThreshold((span.startUtcMs + span.endUtcMs) / 2, threshold));
      status = abovePerInterval.every(Boolean)
        ? '全天高于阈值'
        : abovePerInterval.every((above) => !above)
          ? '全天低于阈值'
          : '交点位于回拨间隔';
    }
    return { fact: { name, threshold, status, crossings }, allCrossings };
  };
  const sunriseResult = crossingsFor('日出日落', -0.833);
  const sunriseSunset = sunriseResult.fact;
  const civilTwilight = crossingsFor('民用曙暮光', -6).fact;
  const nauticalTwilight = crossingsFor('航海曙暮光', -12).fact;
  const astronomicalTwilight = crossingsFor('天文曙暮光', -18).fact;
  return {
    facts: { window, sunriseSunset, civilTwilight, nauticalTwilight, astronomicalTwilight },
    activeIntervals,
    allSunriseCrossings: sunriseResult.allCrossings,
    horizontal,
    isAboveThreshold,
  };
}

function prepareDay(input: Input) {
  const zone = input.timeZoneId ? { timeZoneId: input.timeZoneId } : { timezone: input.timezone };
  const window = resolveCivilDayWindow({ year: input.year, month: input.month, day: input.day, ...zone });
  return prepareWindowDay(input, window, window.intervals);
}

function prepareLegacyDay(input: Input) {
  const zone = input.timeZoneId ? { timeZoneId: input.timeZoneId } : { timezone: input.timezone };
  const window = resolveLegacyCivilDayWindow({ year: input.year, month: input.month, day: input.day, ...zone });
  return prepareWindowDay(input, window, [{ startUtcMs: window.startUtcMs, endUtcMs: window.endUtcMs }]);
}

function validate(input: Input) {
  if (!Number.isFinite(input.timestamp) || !Number.isFinite(input.latitude) || Math.abs(input.latitude) > 90 || !Number.isFinite(input.longitude) || Math.abs(input.longitude) > 180) throw new Error('太阳光照需要有效时刻及经纬度。');
}

function atTime<W extends DayWindow>(input: Input, day: ReturnType<typeof prepareWindowDay<W>>, copy: boolean): SolarIlluminationResult<W> {
  const { sunriseSunset } = day.facts;
  if (!inIntervals(input.timestamp, day.activeIntervals)) throw new Error('出生时刻不在指定当地民用日内。');
  let daylight: boolean;
  if (!day.allSunriseCrossings.length) {
    daylight = sunriseSunset.status === '全天高于阈值'
      ? true
      : sunriseSunset.status === '全天低于阈值'
        ? false
        : day.isAboveThreshold(input.timestamp, -0.833);
  } else {
    const last = day.allSunriseCrossings.filter((event) => event.utcTimestamp <= input.timestamp).at(-1);
    daylight = (last?.direction ?? (day.allSunriseCrossings[0].direction === '上行' ? '下行' : '上行')) === '上行';
  }
  const sun = day.horizontal(input.timestamp);
  return { ...(copy ? structuredClone(day.facts) : day.facts), daylight,
    sun: { geometricAltitudeDegrees: sun.altitude, azimuthDegrees: sun.azimuth, declinationDegrees: sun.declination },
    limitation: '日出日落按太阳上缘及标准近地平折射（太阳中心名义高度约 -0.833°）；其余交点按无折射太阳中心高度。结果不计天气、地形和遮挡。' };
}

export function solarIllumination(input: Input): SolarIlluminationResult<ModernWindow>;
export function solarIllumination(input: Input, options: { legacyWindow: true }): SolarIlluminationResult<LegacyWindow>;
export function solarIllumination(input: Input, options?: { legacyWindow?: boolean }): SolarIlluminationResult<DayWindow>;
export function solarIllumination(input: Input, options?: { legacyWindow?: boolean }) {
  validate(input);
  return options?.legacyWindow ? atTime(input, prepareLegacyDay(input), false) : atTime(input, prepareDay(input), false);
}

/** 每个范围请求单独创建；只复用同地点、同民用日的交点，不共享可变结果。 */
export function createSolarIlluminationCalculator() {
  const days = new Map<string, ReturnType<typeof prepareDay>>();
  return (input: Input) => {
    validate(input);
    const key = JSON.stringify([input.year, input.month, input.day, input.latitude, input.longitude, input.timeZoneId ?? null, input.timeZoneId ? null : input.timezone]);
    let day = days.get(key);
    if (!day) { day = prepareDay(input); days.set(key, day); }
    return atTime(input, day, true);
  };
}
