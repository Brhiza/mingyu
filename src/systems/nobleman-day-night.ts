import { createSolarIlluminationCalculator, solarIllumination } from './astronomy/solar-illumination';
import { assertBranch } from './ganzhi-foundation';
import { getCivilDateTimeAtFixedOffset } from './shared/civil-time';

export const DAYTIME_BRANCHES = new Set(['卯', '辰', '巳', '午', '未', '申']);

export type NoblemanDayNightSettings = {
  dayNightMode?: 'mao-you' | 'sunrise-sunset';
  latitude?: number;
  longitude?: number;
};
export type NoblemanDayNightBasis = {
  dayNightMode: 'sunrise-sunset';
  dayNightLocation: Pick<NoblemanDayNightSettings, 'latitude' | 'longitude'>;
};

const beijing = { longitude: 116.4074, latitude: 39.9042 };
export type SunlightAt = (timestamp: number) => ReturnType<typeof solarIllumination>;

export function createNoblemanSunlight(settings: NoblemanDayNightSettings, illuminate = solarIllumination): SunlightAt {
  const { longitude = beijing.longitude, latitude = beijing.latitude } = settings;
  const dayWindowTimezone = settings.longitude === undefined ? 8 : Math.max(-12, Math.min(14, Math.round(settings.longitude / 15)));
  return (timestamp) => illuminate({
    ...getCivilDateTimeAtFixedOffset(new Date(timestamp), dayWindowTimezone),
    timestamp, latitude, longitude, timezone: dayWindowTimezone,
  });
}

export function resolveNoblemanDayNight(timestamp: number, hourBranch: string, settings?: NoblemanDayNightSettings, sunlight?: SunlightAt) {
  if (settings?.dayNightMode !== 'sunrise-sunset') {
    assertBranch(hourBranch, '时辰地支');
    return { dayNight: DAYTIME_BRANCHES.has(hourBranch) ? '昼占' as const : '夜占' as const };
  }
  const { longitude, latitude } = settings;
  if (!Number.isFinite(timestamp)) throw new Error('贵人昼夜分界参考时间无效。');
  if (latitude !== undefined && (!Number.isFinite(latitude) || Math.abs(latitude) > 90)) {
    throw new Error('贵人昼夜分界纬度必须在 -90 至 90 度之间。');
  }
  if (longitude !== undefined && (!Number.isFinite(longitude) || Math.abs(longitude) > 180)) {
    throw new Error('贵人昼夜分界经度必须在 -180 至 180 度之间。');
  }
  const illumination = (sunlight ?? createNoblemanSunlight(settings))(timestamp);
  const basis: NoblemanDayNightBasis = {
    dayNightMode: 'sunrise-sunset',
    dayNightLocation: { ...(longitude !== undefined ? { longitude } : {}), ...(latitude !== undefined ? { latitude } : {}) },
  };
  const coordinates = `经度 ${longitude ?? beijing.longitude}°、纬度 ${latitude ?? beijing.latitude}°`;
  const reference = longitude === undefined && latitude === undefined
    ? `北京参考点${coordinates}`
    : longitude === undefined || latitude === undefined ? `${coordinates}，缺省值采用北京参考坐标` : coordinates;
  return {
    dayNight: illumination.daylight ? '昼占' as const : '夜占' as const,
    basis,
    rule: `按实际占时与当地日出日落分贵人昼夜（${reference}）。`,
  };
}

export function noblemanDayNightRange(start: number, end: number, settings: NoblemanDayNightSettings) {
  if (settings.dayNightMode !== 'sunrise-sunset') return {};
  const sunlight = createNoblemanSunlight(settings, createSolarIlluminationCalculator());
  const days = [];
  for (let cursor = start; cursor < end; ) {
    const day = sunlight(cursor);
    days.push(day);
    cursor = day.window.endUtcMs;
  }
  // 范围契约以整秒采样。亚秒交点归到第一个采用新贵人昼夜的秒。
  const extraCuts = days.flatMap((day) => day.sunriseSunset.crossings.map(({ utcTimestamp }) => Math.ceil(utcTimestamp / 1000) * 1000));
  return { sunlight, extraCuts };
}

export function readNoblemanDayNightBasis(data: Partial<NoblemanDayNightBasis>): NoblemanDayNightSettings {
  if (data.dayNightMode === undefined && data.dayNightLocation === undefined) return {};
  const location = data.dayNightLocation;
  if (data.dayNightMode !== 'sunrise-sunset' || !location || typeof location !== 'object' || Array.isArray(location)
      || (location.latitude !== undefined && (!Number.isFinite(location.latitude) || Math.abs(location.latitude) > 90))
      || (location.longitude !== undefined && (!Number.isFinite(location.longitude) || Math.abs(location.longitude) > 180))) {
    throw new Error('贵人昼夜分界缺少有效口径或经纬度。');
  }
  return { ...location, dayNightMode: data.dayNightMode };
}
