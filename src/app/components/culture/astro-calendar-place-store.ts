import { normalizeCoordinate } from '../../../core/date-coord-normalize';
import { isOverseasZone } from '../../../web/global-time';
import { loadGlobalRules, patchGlobalTimeRules } from '../../../web/web-settings';
import type { ObservationPlace } from './astro-calendar-payload';

export function initialCalendarPlace(): ObservationPlace {
  const t = loadGlobalRules().time;
  return {
    displayName: t.defaultPlaceDisplayName || '北京市 东城区',
    longitude: normalizeCoordinate(t.defaultPlaceLongitude, 'longitude') ?? 116.416,
    latitude: normalizeCoordinate(t.defaultPlaceLatitude, 'latitude') ?? 39.928,
    timezone: t.defaultPlaceTimezone ?? 8,
    ...(t.defaultPlaceTimeZoneId ? { timeZoneId: t.defaultPlaceTimeZoneId } : {}),
  };
}

export function saveCalendarPlaceMemory(place: ObservationPlace) {
  if (typeof localStorage === 'undefined') return;
  const overseas = isOverseasZone({ timezone: place.timezone, timeZoneId: place.timeZoneId });
  void patchGlobalTimeRules({
    defaultTimeRegion: overseas ? 'overseas' : 'domestic',
    defaultPlaceDisplayName: place.displayName,
    defaultPlaceLongitude: place.longitude,
    defaultPlaceLatitude: place.latitude,
    defaultPlaceTimezone: place.timezone ?? 8,
    defaultPlaceTimeZoneId: place.timeZoneId ?? '',
  });
}
