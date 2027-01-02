import { defaultLongitudeForOffset, formatUtcOffsetTag, resolveGlobalZoneOffset } from '../../web/global-time';
import { findCascadeDistrictByPlace, getBirthPlaceCascadeIndex, type CascadeDistrictOption } from '../../web/workspace/birth-place-index';
import { type PlaceModalSession } from '../contexts/WorkspaceModalContext';

export type PlaceTabMode = 'domestic' | 'overseas' | 'timezone';

export function findInitialBirthPlace(index: ReturnType<typeof getBirthPlaceCascadeIndex>, options: PlaceModalSession['options']) {
  return (options.initialDistrictId ? index.districtById.get(options.initialDistrictId) : undefined) ??
    findCascadeDistrictByPlace(options.initialDistrictId) ??
    findCascadeDistrictByPlace(options.initialPlace);
}

export function searchBirthPlaceDistricts(districts: readonly CascadeDistrictOption[], searchQuery: string) {
  const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return { domestic: [] as CascadeDistrictOption[], overseas: [] as CascadeDistrictOption[] };
  const domestic: CascadeDistrictOption[] = [];
  const overseas: CascadeDistrictOption[] = [];
  for (const item of districts) {
    if (!tokens.every((token) => item.searchTerms.includes(token))) continue;
    if (item.isOverseas) {
      if (overseas.length < 40) overseas.push(item);
    } else if (domestic.length < 40) {
      domestic.push(item);
    }
  }
  return { domestic, overseas };
}

export function districtOffsetTag(district: CascadeDistrictOption, date: string) {
  return formatUtcOffsetTag(resolveGlobalZoneOffset(date, '12:00', {
    timeZoneId: district.timeZoneId,
    timezone: district.timezone,
  }).offsetHours);
}

export function customBirthPlaceSelection(customOffset: number, customName: string, customLongitude: string, customLatitude: string) {
  const lonRaw = customLongitude.trim();
  const latRaw = customLatitude.trim();
  const parsedLon = lonRaw === '' ? Number.NaN : Number(lonRaw);
  const parsedLat = latRaw === '' ? Number.NaN : Number(latRaw);
  const lon = Math.max(-180, Math.min(180, Number.isFinite(parsedLon) ? parsedLon : defaultLongitudeForOffset(customOffset)));
  const lat = Math.max(-90, Math.min(90, Number.isFinite(parsedLat) ? parsedLat : 35));
  const label = customName.trim() || `${formatUtcOffsetTag(customOffset)} 地方时`;
  return {
    displayName: label,
    provinceId: 'custom-tz',
    provinceName: formatUtcOffsetTag(customOffset),
    cityId: 'custom-tz',
    cityName: label,
    districtId: `tz_${customOffset}`,
    districtName: label,
    longitude: lon,
    latitude: lat,
    timezone: customOffset,
    isOverseas: Math.abs(customOffset - 8) > 1e-6,
  };
}
