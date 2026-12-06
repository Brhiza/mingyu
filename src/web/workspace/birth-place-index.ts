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
  longitude: number;
  latitude: number;
  districts: readonly CascadeDistrictOption[];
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
    const districts = entries.map(({ name, longitude, latitude, timeZoneId, aliases }) => {
      const displayName = `${country} ${name}`;
      return indexDistrict({
        ...overseas, cityId: id, cityLabel: country, id: `${id}__${name}`,
        label: name, displayName, longitude, latitude, timeZoneId, isOverseas: true,
        searchTerms: [overseas.provinceLabel, country, name, displayName, ...aliases].join('|').toLowerCase(),
      });
    });
    const { longitude, latitude } = entries[0];
    return { ...overseas, id, label: country, longitude, latitude, districts };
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
