import { isOverseasZone } from './global-time';
import {
  buildSelectionFromDistrict,
  findNearestCascadeDistrict,
  type BirthPlaceSelection,
  type CascadeDistrictOption,
} from './workspace/birth-place-index';

export interface GeolocationPlaceResult {
  displayName: string;
  longitude: number;
  latitude: number;
  district?: CascadeDistrictOption;
  distanceKm?: number;
  timezone?: number;
  timeZoneId?: string;
  isOverseas?: boolean;
}

function roundCoord(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** Format longitude as e.g. `116.42°E` or `74.01°W`. */
export function formatLongitude(longitude: number, digits = 2): string {
  if (!Number.isFinite(longitude)) return '—';
  return `${Math.abs(longitude).toFixed(digits)}°${longitude >= 0 ? 'E' : 'W'}`;
}

/** Format latitude as e.g. `39.90°N` or `33.87°S`. */
export function formatLatitude(latitude: number, digits = 2): string {
  if (!Number.isFinite(latitude)) return '—';
  return `${Math.abs(latitude).toFixed(digits)}°${latitude >= 0 ? 'N' : 'S'}`;
}

/** Format coordinates in Chinese prose (`东经 ... · 北纬 ...`). */
export function formatCoordPair(longitude: number, latitude?: number, digits = 2): string {
  const lonText = Number.isFinite(longitude)
    ? `${longitude >= 0 ? '东经' : '西经'} ${Math.abs(longitude).toFixed(digits)}°`
    : '经度未知';
  if (typeof latitude !== 'number' || !Number.isFinite(latitude)) return lonText;
  const latText = `${latitude >= 0 ? '北纬' : '南纬'} ${Math.abs(latitude).toFixed(digits)}°`;
  return `${lonText} · ${latText}`;
}

const NEAREST_DISTRICT_MAX_KM = 80;
const NEAREST_OVERSEAS_MAX_KM = 150;

/**
 * Resolve raw GPS coordinates against the offline city/district catalog (falling back to formatted coordinates).
 */
export function resolvePlaceFromCoordinates(
  latitude: number,
  longitude: number,
  browserTimeZoneId?: string,
): GeolocationPlaceResult {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    throw new Error('定位返回的经纬度无效，请手动选择地区。');
  }
  const roundedLat = roundCoord(latitude);
  const roundedLon = roundCoord(longitude);
  const nearest = findNearestCascadeDistrict(roundedLat, roundedLon);
  const maxKm = nearest?.district.isOverseas ? NEAREST_OVERSEAS_MAX_KM : NEAREST_DISTRICT_MAX_KM;
  if (nearest && nearest.distanceKm <= maxKm) {
    const { district, distanceKm } = nearest;
    return {
      displayName: district.displayName,
      longitude: roundedLon,
      latitude: roundedLat,
      district,
      distanceKm,
      ...(district.timezone !== undefined ? { timezone: district.timezone } : {}),
      ...(district.timeZoneId ? { timeZoneId: district.timeZoneId } : {}),
      ...(district.isOverseas ? { isOverseas: true } : {}),
    };
  }
  const zoneId = browserTimeZoneId?.trim();
  const overseas = zoneId ? isOverseasZone({ timeZoneId: zoneId }) : false;
  return {
    displayName: `当前定位（${formatLongitude(roundedLon, 1)}, ${formatLatitude(roundedLat, 1)}）`,
    longitude: roundedLon,
    latitude: roundedLat,
    ...(zoneId ? { timeZoneId: zoneId } : {}),
    ...(overseas ? { isOverseas: true } : {}),
  };
}

function mapGeolocationErrorMessage(code?: number): string {
  switch (code) {
    case 1:
      return '定位权限被拒绝，请在浏览器地址栏允许定位，或手动选择地区。';
    case 2:
      return '暂时无法获取当前位置，请检查系统定位服务或手动选择地区。';
    case 3:
      return '获取定位超时，请稍后重试或手动选择地区。';
    default:
      return '获取定位失败，请手动选择地区。';
  }
}

function readBrowserTimeZoneId(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/**
 * Request current position via the Browser Geolocation API and map it to a nearby district or coordinates.
 */
export function locateCurrentPlace(options?: { timeoutMs?: number }): Promise<GeolocationPlaceResult> {
  if (
    typeof navigator === 'undefined' ||
    !('geolocation' in navigator) ||
    (typeof window !== 'undefined' && window.isSecureContext === false)
  ) {
    return Promise.reject(new Error('当前环境不支持浏览器定位（需在 HTTPS 或本地环境下使用），请手动选择地区。'));
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        try {
          resolve(
            resolvePlaceFromCoordinates(
              position.coords.latitude,
              position.coords.longitude,
              readBrowserTimeZoneId(),
            ),
          );
        } catch (error) {
          reject(error instanceof Error ? error : new Error('获取定位失败，请手动选择地区。'));
        }
      },
      (error) => {
        reject(new Error(mapGeolocationErrorMessage(error?.code)));
      },
      {
        enableHighAccuracy: false,
        timeout: options?.timeoutMs ?? 10000,
        maximumAge: 5 * 60 * 1000,
      },
    );
  });
}

/**
 * Convert a GeolocationPlaceResult into a BirthPlaceSelection consumable by BirthPlaceModal callers.
 */
export function buildBirthPlaceSelectionFromGeo(result: GeolocationPlaceResult): BirthPlaceSelection {
  if (result.district) {
    return {
      ...buildSelectionFromDistrict(result.district),
      longitude: result.longitude,
      latitude: result.latitude,
    };
  }
  return {
    displayName: result.displayName,
    provinceId: 'geo',
    provinceName: '当前定位',
    cityId: 'geo',
    cityName: '当前定位',
    districtId: 'geo',
    districtName: result.displayName,
    longitude: result.longitude,
    latitude: result.latitude,
    ...(result.timezone !== undefined ? { timezone: result.timezone } : {}),
    ...(result.timeZoneId ? { timeZoneId: result.timeZoneId } : {}),
    ...(result.isOverseas ? { isOverseas: true } : {}),
  };
}
