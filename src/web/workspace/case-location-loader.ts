import { asNumber } from '../../lib/record-coerce';
import { retryableModule } from '../../lib/retryable-module';
import type { PersonalCase } from './case-codec';
import type { CaseLifeEvent } from './case-display';

type LocationResolverModule = Pick<typeof import('../../systems/location'),
  'resolveLocationCoordinates' | 'searchLocations'>;

const locationResolver = retryableModule(async () => {
  const module = await import('../../systems/location');
  if (!module?.resolveLocationCoordinates || !module.searchLocations) throw new Error('地点数据不可用。');
  return module;
});

let locationAttempt: Promise<LocationResolverModule | null> | undefined;

export function ensureCaseLocationResolverLoaded(): Promise<LocationResolverModule | null> {
  return locationAttempt ??= locationResolver.load().catch(() => {
    locationAttempt = undefined;
    return null;
  });
}

export function enrichPlaceCoordinates(draft: Partial<PersonalCase>): {
  longitude?: number;
  latitude?: number;
  lifeEvents?: CaseLifeEvent[];
  timezone?: number;
  timeZoneId?: string;
  provinceName: string;
  cityName: string;
  districtName: string;
} {
  let longitude = asNumber(draft.longitude);
  let latitude = asNumber(draft.latitude);
  let timezone = asNumber(draft.timezone);
  let timeZoneId = typeof draft.timeZoneId === 'string' && draft.timeZoneId.trim() ? draft.timeZoneId.trim() : undefined;
  let provinceName = draft.provinceName?.trim() ?? '';
  let cityName = draft.cityName?.trim() ?? '';
  let districtName = draft.districtName?.trim() ?? '';

  const placeText = draft.birthPlace?.trim() ?? '';
  if (placeText && (longitude === undefined || latitude === undefined || (timezone === undefined && !timeZoneId) || !provinceName)) {
    const loadedLocationModule = locationResolver.loaded;
    if (!loadedLocationModule) {
      void ensureCaseLocationResolverLoaded();
    } else {
      const parts = placeText.split(/[\s/]+/).filter(Boolean);
      const resolved =
        loadedLocationModule.resolveLocationCoordinates(parts[0] ?? '', parts[1], parts[2]) ??
        loadedLocationModule.searchLocations(placeText, 1)[0] ??
        null;
      if (resolved) {
        if (longitude === undefined) longitude = resolved.longitude;
        if (latitude === undefined && resolved.latitude !== undefined) latitude = resolved.latitude;
        if (timezone === undefined && resolved.timezone !== undefined) timezone = resolved.timezone;
        if (!timeZoneId && draft.timezone === undefined && resolved.timeZoneId) timeZoneId = resolved.timeZoneId;
        if (!provinceName) provinceName = resolved.province ?? (resolved.level === 'overseas' ? '海外城市' : '');
        if (!cityName) cityName = resolved.city ?? (resolved.level === 'overseas' ? resolved.country : '');
        if (!districtName) districtName = resolved.district ?? resolved.name;
      }
    }
  }

  return {
    ...(longitude !== undefined ? { longitude } : {}),
    ...(latitude !== undefined ? { latitude } : {}),
    ...(timezone !== undefined ? { timezone } : {}),
    ...(timeZoneId ? { timeZoneId } : {}),
    provinceName,
    cityName,
    districtName,
  };
}
