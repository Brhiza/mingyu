import {
  getChinaProvinceOptions,
  OVERSEAS_CITIES,
  type OverseasCityInput,
} from '../../systems/location';

export interface BirthPlaceSelection {
  displayName: string;
  provinceId: string;
  provinceName: string;
  cityId: string;
  cityName: string;
  districtId: string;
  districtName: string;
  longitude: number;
  latitude: number;
  timezone?: number;
  timeZoneId?: string;
  isOverseas?: boolean;
}

export interface CascadeDistrictOption {
  id: string;
  label: string;
  displayName: string;
  provinceId: string;
  provinceLabel: string;
  cityId: string;
  cityLabel: string;
  continentId?: string;
  continentLabel?: string;
  longitude: number;
  latitude: number;
  timezone?: number;
  timeZoneId?: string;
  isOverseas?: boolean;
  searchTerms: string;
}

export interface CascadeCityOption {
  id: string;
  label: string;
  provinceId: string;
  provinceLabel: string;
  continentId?: string;
  continentLabel?: string;
  longitude: number;
  latitude: number;
  districts: readonly CascadeDistrictOption[];
}

export interface OverseasContinentGroup {
  id: string;
  label: string;
  countries: readonly CascadeCityOption[];
}

export interface CascadeProvinceOption {
  id: string;
  label: string;
  longitude: number;
  latitude: number;
  isOverseas?: boolean;
  cities: readonly CascadeCityOption[];
}

function buildChinaDisplayName(province: string, city: string, district: string): string {
  const parts = [province];
  if (city && city !== province) parts.push(city);
  if (district && district !== city) parts.push(district);
  return parts.join(' ');
}

interface CascadeIndex {
  provinces: readonly CascadeProvinceOption[];
  districtById: ReadonlyMap<string, CascadeDistrictOption>;
  districtByDisplayName: ReadonlyMap<string, CascadeDistrictOption>;
  allDistricts: readonly CascadeDistrictOption[];
}

let cachedCascadeIndex: CascadeIndex | null = null;

export function getBirthPlaceCascadeIndex(): CascadeIndex {
  if (cachedCascadeIndex) return cachedCascadeIndex;

  const districtById = new Map<string, CascadeDistrictOption>();
  const districtByDisplayName = new Map<string, CascadeDistrictOption>();
  const allDistricts: CascadeDistrictOption[] = [];
  const indexDistrict = (district: CascadeDistrictOption) => {
    const { id, label, displayName, isOverseas } = district;
    districtById.set(id, district);
    const lower = displayName.toLowerCase();
    districtByDisplayName.set(lower, district);
    districtByDisplayName.set(lower.replace(/\s+/g, ''), district);
    if (isOverseas || !districtByDisplayName.has(label.toLowerCase())) {
      districtByDisplayName.set(label.toLowerCase(), district);
    }
    allDistricts.push(district);
    return district;
  };

  const provinces = getChinaProvinceOptions().map((province): CascadeProvinceOption => {
    const provinceId = province.name;
    const latitude = province.latitude ?? 35;
    const cities = province.cities.map((city): CascadeCityOption => {
      const id = `${provinceId}__${city.name}`;
      const cityLatitude = city.latitude ?? latitude;
      const parent = { provinceId, provinceLabel: province.name };
      const rows = city.districts.length ? city.districts : [city];
      const districts = rows.map((district) => {
        const displayName = buildChinaDisplayName(province.name, city.name, district.name);
        return indexDistrict({
          ...parent, cityId: id, cityLabel: city.name, id: `${id}__${district.name}`,
          label: district.name, displayName, longitude: district.longitude, latitude: district.latitude ?? cityLatitude,
          timezone: 8,
          searchTerms: [province.name, city.name, district.name, displayName, province.name + city.name + district.name]
            .join('|').toLowerCase(),
        });
      });
      return { ...parent, id, label: city.name, longitude: city.longitude, latitude: cityLatitude, districts };
    });
    return { id: provinceId, label: province.name, longitude: province.longitude, latitude, cities };
  });

  const byCountry = new Map<string, OverseasCityInput[]>();
  for (const item of OVERSEAS_CITIES) {
    const group = byCountry.get(item.country);
    if (group) group.push(item);
    else byCountry.set(item.country, [item]);
  }
  const overseas = { provinceId: 'overseas', provinceLabel: '海外城市' };
  const cities = Array.from(byCountry, ([country, entries]): CascadeCityOption => {
    const id = `overseas__${country}`;
    const continentLabel = entries[0]?.continent || '其他地区';
    const continentId = `continent__${continentLabel}`;
    const districts = entries.map(({ name, longitude, latitude, timeZoneId, aliases, continent }) => {
      const displayName = `${country} ${name}`;
      const cLabel = continent || continentLabel;
      return indexDistrict({
        ...overseas, cityId: id, cityLabel: country, id: `${id}__${name}`,
        continentId: `continent__${cLabel}`, continentLabel: cLabel,
        label: name, displayName, longitude, latitude, timeZoneId, isOverseas: true,
        searchTerms: [overseas.provinceLabel, cLabel, country, name, displayName, ...aliases].join('|').toLowerCase(),
      });
    });
    const { longitude, latitude } = entries[0];
    return { ...overseas, continentId, continentLabel, id, label: country, longitude, latitude, districts };
  });
  provinces.push({ id: overseas.provinceId, label: overseas.provinceLabel, longitude: 139.6917, latitude: 35.6895, isOverseas: true, cities });
  return cachedCascadeIndex = { provinces, districtById, districtByDisplayName, allDistricts };
}

export function findCascadeDistrictByPlace(
  placeOrDistrictId: string | undefined,
): CascadeDistrictOption | null {
  const trimmed = placeOrDistrictId?.trim();
  if (!trimmed) return null;
  const { districtById, districtByDisplayName, allDistricts } = getBirthPlaceCascadeIndex();
  const lower = trimmed.toLowerCase();
  return districtById.get(trimmed) ?? districtByDisplayName.get(lower) ??
    districtByDisplayName.get(lower.replace(/[\s/·,，-]+/g, '')) ??
    allDistricts.find(({ displayName }) => displayName.includes(trimmed) || trimmed.includes(displayName)) ?? null;
}

const CONTINENT_ORDER = ['亚洲', '欧洲', '北美洲', '南美洲', '大洋洲', '非洲'] as const;

export function getOverseasContinentTree(): readonly OverseasContinentGroup[] {
  const countries = getOverseasCountryOptions();
  const byContinent = new Map<string, CascadeCityOption[]>();
  for (const country of countries) {
    const label = country.continentLabel || '其他地区';
    const list = byContinent.get(label);
    if (list) list.push(country);
    else byContinent.set(label, [country]);
  }
  const ordered = CONTINENT_ORDER.filter((name) => byContinent.has(name));
  const extra = Array.from(byContinent.keys()).filter((name) => !(CONTINENT_ORDER as readonly string[]).includes(name));
  return [...ordered, ...extra].map((label) => ({
    id: `continent__${label}`,
    label,
    countries: byContinent.get(label)!,
  }));
}

export function getOverseasCountryOptions(): readonly CascadeCityOption[] {
  const index = getBirthPlaceCascadeIndex();
  return index.provinces.find((p) => p.id === 'overseas')?.cities ?? [];
}

export function buildSelectionFromDistrict(district: CascadeDistrictOption): BirthPlaceSelection {
  return {
    displayName: district.displayName,
    provinceId: district.provinceId,
    provinceName: district.provinceLabel,
    cityId: district.cityId,
    cityName: district.cityLabel,
    districtId: district.id,
    districtName: district.label,
    longitude: district.longitude,
    latitude: district.latitude,
    ...(district.timezone !== undefined ? { timezone: district.timezone } : {}),
    ...(district.timeZoneId ? { timeZoneId: district.timeZoneId } : {}),
    ...(district.isOverseas ? { isOverseas: true } : {}),
  };
}

const EARTH_RADIUS_KM = 6371;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Find the closest district/city entry in the offline place cascade index for a given WGS-84 coordinate.
 */
export function findNearestCascadeDistrict(
  latitude: number,
  longitude: number,
): { district: CascadeDistrictOption; distanceKm: number } | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  const { allDistricts } = getBirthPlaceCascadeIndex();
  let best: CascadeDistrictOption | null = null;
  let bestDistance = Infinity;
  for (const district of allDistricts) {
    const distance = haversineDistanceKm(latitude, longitude, district.latitude, district.longitude);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = district;
    }
  }
  return best ? { district: best, distanceKm: bestDistance } : null;
}
