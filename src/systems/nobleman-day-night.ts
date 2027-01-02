import { createSolarAltitudeReader } from './astronomy/solar-illumination';
import { assertBranch } from './ganzhi-foundation';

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
export type SunlightAt = (timestamp: number) => number;

function createNoblemanSunlight(settings: NoblemanDayNightSettings): SunlightAt {
  const { longitude = beijing.longitude, latitude = beijing.latitude } = settings;
  return createSolarAltitudeReader(latitude, longitude).daylightMarginAt;
}

function validateNoblemanCoords(latitude: number | undefined, longitude: number | undefined) {
  if (latitude !== undefined && (!Number.isFinite(latitude) || Math.abs(latitude) > 90)) {
    throw new Error('贵人昼夜分界纬度必须在 -90 至 90 度之间。');
  }
  if (longitude !== undefined && (!Number.isFinite(longitude) || Math.abs(longitude) > 180)) {
    throw new Error('贵人昼夜分界经度必须在 -180 至 180 度之间。');
  }
}

export function resolveNoblemanDayNight(timestamp: number, hourBranch: string, settings?: NoblemanDayNightSettings, sunlight?: SunlightAt) {
  if (settings?.dayNightMode !== 'sunrise-sunset') {
    assertBranch(hourBranch, '时辰地支');
    return { dayNight: DAYTIME_BRANCHES.has(hourBranch) ? '昼占' as const : '夜占' as const };
  }
  const { longitude, latitude } = settings;
  if (!Number.isFinite(timestamp)) throw new Error('贵人昼夜分界参考时间无效。');
  validateNoblemanCoords(latitude, longitude);
  const altitude = (sunlight ?? createNoblemanSunlight(settings))(timestamp);
  const basis: NoblemanDayNightBasis = {
    dayNightMode: 'sunrise-sunset',
    dayNightLocation: { ...(longitude !== undefined ? { longitude } : {}), ...(latitude !== undefined ? { latitude } : {}) },
  };
  const coordinates = `经度 ${longitude ?? beijing.longitude}°、纬度 ${latitude ?? beijing.latitude}°`;
  const reference = longitude === undefined && latitude === undefined
    ? `北京参考点${coordinates}`
    : longitude === undefined || latitude === undefined ? `${coordinates}，缺省值采用北京参考坐标` : coordinates;
  return {
    dayNight: altitude >= 0 ? '昼占' as const : '夜占' as const,
    basis,
    rule: `按实际占时与当地日出日落分贵人昼夜（${reference}）。`,
  };
}

export function noblemanDayNightRange(start: number, end: number, settings: NoblemanDayNightSettings) {
  if (settings.dayNightMode !== 'sunrise-sunset') return {};
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('贵人昼夜分界时间区间无效。');
  validateNoblemanCoords(settings.latitude, settings.longitude);
  const sunlight = createNoblemanSunlight(settings);
  const extraCuts: number[] = [];
  // 高度差的变化不超过地平坐标系内太阳上缘的角位移。以四倍周日运动
  // （60°/小时，覆盖自转、公转、视差与视半径变化）给出最早可能触界的秒。
  // 只跳过按此界仍不可能变号的整秒，临界处逐秒判，不要求区间两端异号。
  const maxDegreesPerSecond = 4 * 360 / 86_400;
  let previous: boolean | undefined;
  for (let cursor = start; cursor < end;) {
    const margin = sunlight(cursor);
    if (!Number.isFinite(margin)) throw new Error('贵人昼夜分界太阳高度角计算无效。');
    const day = margin >= 0;
    if (previous !== undefined && previous !== day) extraCuts.push(cursor);
    previous = day;
    cursor += Math.max(1, Math.floor(Math.abs(margin) / maxDegreesPerSecond)) * 1000;
  }
  return { sunlight, extraCuts };
}

export function readNoblemanDayNightBasis(data: Partial<NoblemanDayNightBasis>): NoblemanDayNightSettings {
  if (data.dayNightMode === undefined && data.dayNightLocation === undefined) return {};
  const location = data.dayNightLocation;
  if (data.dayNightMode !== 'sunrise-sunset' || !location || typeof location !== 'object' || Array.isArray(location)
      || Object.keys(location).some(key => key !== 'longitude' && key !== 'latitude')
      || (location.latitude !== undefined && (!Number.isFinite(location.latitude) || Math.abs(location.latitude) > 90))
      || (location.longitude !== undefined && (!Number.isFinite(location.longitude) || Math.abs(location.longitude) > 180))) {
    throw new Error('贵人昼夜分界缺少有效口径或经纬度。');
  }
  return { ...location, dayNightMode: data.dayNightMode };
}
