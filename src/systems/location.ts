import tables from './data/location.json';
import chinaLocationsData from '../data/locations-cn.json' with { type: 'json' };

export type LocationLevel = 'province' | 'city' | 'district' | 'overseas';

export interface ChinaDistrictNode {
  name: string;
  longitude: number;
  latitude?: number;
}

export interface ChinaCityNode {
  name: string;
  longitude: number;
  latitude?: number;
  districts: readonly ChinaDistrictNode[];
}

export interface ChinaProvinceNode {
  name: string;
  longitude: number;
  latitude?: number;
  cities: readonly ChinaCityNode[];
}

interface ChinaLocationDataset {
  timezone: 8;
  provinces: readonly ChinaProvinceNode[];
}

export interface OverseasCityInput {
  name: string;
  country: string;
  continent?: string;
  aliases: readonly string[];
  timeZoneId: string;
  longitude: number;
  latitude: number;
}

export interface LocationEntry {
  name: string;
  displayName: string;
  level: LocationLevel;
  country: string;
  province?: string;
  city?: string;
  district?: string;
  longitude: number;
  latitude?: number;
  timezone?: number;
  timeZoneId?: string;
}

const CHINA_DATA = chinaLocationsData as ChinaLocationDataset;

/** 常见海外主要城市与华人聚居地列表（含 IANA 时区与经纬度）。 */
export const OVERSEAS_CITIES: readonly OverseasCityInput[] = tables.OVERSEAS_CITIES;

interface IndexedLocation {
  entry: LocationEntry;
  terms: readonly string[];
}

function normalizeText(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/[\s·,，/]+/g, '');
}

const REGION_SUFFIX_RE = /(特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|自治州|地区|盟|林区|省|市|区|县)$/;

function stripRegionSuffix(value: string): string {
  return value.trim().replace(REGION_SUFFIX_RE, '');
}

function matchRegionName<T extends { name: string }>(items: readonly T[], target: string): T | undefined {
  const trimmed = target.trim();
  if (!trimmed) return undefined;
  const exact = items.find((item) => item.name === trimmed);
  if (exact) return exact;
  const strippedTarget = stripRegionSuffix(trimmed);
  if (!strippedTarget) return undefined;
  const matches = items.filter((item) => stripRegionSuffix(item.name) === strippedTarget);
  return matches.length === 1 ? matches[0] : undefined;
}

function buildChinaDisplayName(province: string, city?: string, district?: string): string {
  const parts = [province];
  if (city && city !== province) parts.push(city);
  if (district && district !== city) parts.push(district);
  return parts.join(' ');
}

function toChinaEntry(
  province: ChinaProvinceNode,
  city?: ChinaCityNode,
  district?: ChinaDistrictNode,
): LocationEntry {
  const node = district ?? city ?? province;
  const level: LocationLevel = district ? 'district' : city ? 'city' : 'province';
  const latitude = node.latitude ?? city?.latitude ?? province.latitude;
  return {
    name: node.name,
    displayName: buildChinaDisplayName(province.name, city?.name, district?.name),
    level,
    country: '中国',
    province: province.name,
    ...(city ? { city: city.name } : {}),
    ...(district ? { district: district.name } : {}),
    longitude: node.longitude,
    ...(latitude !== undefined ? { latitude } : {}),
    timezone: CHINA_DATA.timezone,
  };
}

function toOverseasEntry(item: OverseasCityInput): LocationEntry {
  return {
    name: item.name,
    displayName: `${item.country} ${item.name}`,
    level: 'overseas',
    country: item.country,
    city: item.name,
    longitude: item.longitude,
    latitude: item.latitude,
    timeZoneId: item.timeZoneId,
  };
}

const SEARCH_INDEX: readonly IndexedLocation[] = (() => {
  const list: IndexedLocation[] = [];
  const index = (entry: LocationEntry, ...aliases: string[]) => {
    list.push({ entry, terms: [entry.name, entry.displayName, ...aliases].map(normalizeText) });
  };
  for (const province of CHINA_DATA.provinces) {
    index(toChinaEntry(province));
    for (const city of province.cities) {
      const prefix = province.name + city.name;
      index(toChinaEntry(province, city), prefix);
      for (const district of city.districts) {
        index(toChinaEntry(province, city, district), prefix + district.name, city.name + district.name);
      }
    }
  }
  for (const overseas of OVERSEAS_CITIES) {
    index(toOverseasEntry(overseas), overseas.country, ...(overseas.continent ? [overseas.continent] : []), ...overseas.aliases);
  }
  return list;
})();

function scoreMatch(terms: readonly string[], query: string): number | null {
  for (let i = 0; i < terms.length; i++) {
    if (terms[i] === query) return i === 0 ? 0 : 1;
  }
  for (let i = 0; i < terms.length; i++) {
    if (terms[i].startsWith(query)) return i === 0 ? 2 : 3;
  }
  for (let i = 0; i < terms.length; i++) {
    if (terms[i].includes(query)) return i === 0 ? 4 : 5;
  }
  return null;
}

const LEVEL_RANK: Record<LocationLevel, number> = tables.LEVEL_RANK;

/** 返回中国省级行政区列表。 */
export function getChinaProvinceOptions(): readonly ChinaProvinceNode[] {
  return CHINA_DATA.provinces;
}

/** 返回指定省级行政区下的地级市/区列表。 */
export function getChinaCityOptions(provinceName: string): readonly ChinaCityNode[] {
  return matchRegionName(CHINA_DATA.provinces, provinceName)?.cities ?? [];
}

/** 返回指定省、市下的区县列表。 */
export function getChinaDistrictOptions(provinceName: string, cityName: string): readonly ChinaDistrictNode[] {
  const province = matchRegionName(CHINA_DATA.provinces, provinceName);
  if (!province) return [];
  return matchRegionName(province.cities, cityName)?.districts ?? [];
}

/** 返回内置的常见海外城市列表。 */
export function getOverseasLocations(): LocationEntry[] {
  return OVERSEAS_CITIES.map(toOverseasEntry);
}

/** 按中文名、英文名、别名或省市区路径模糊搜索地点，返回经纬度与时区信息。 */
export function searchLocations(query: string, limit = 20): LocationEntry[] {
  const normalized = normalizeText(query);
  if (!normalized) return [];
  const normalizedLimit = Number.isFinite(limit) ? Math.trunc(limit) : 20;
  const safeLimit = Math.min(Math.max(normalizedLimit, 1), 100);
  const matches: Array<{ entry: LocationEntry; score: number }> = [];
  for (const item of SEARCH_INDEX) {
    const score = scoreMatch(item.terms, normalized);
    if (score !== null) matches.push({ entry: item.entry, score });
  }
  matches.sort(
    (a, b) =>
      a.score - b.score ||
      LEVEL_RANK[a.entry.level] - LEVEL_RANK[b.entry.level] ||
      a.entry.displayName.localeCompare(b.entry.displayName, 'zh-CN'),
  );
  return matches.slice(0, safeLimit).map((item) => ({ ...item.entry }));
}

function matchOverseas(query: string, country?: string): LocationEntry | null {
  const normalized = normalizeText(query);
  if (!normalized) return null;
  const normalizedCountry = country ? normalizeText(country) : undefined;
  const found = OVERSEAS_CITIES.find(
    (item) =>
      (!normalizedCountry || normalizeText(item.country) === normalizedCountry) &&
      (normalizeText(item.name) === normalized ||
        item.aliases.some((alias) => normalizeText(alias) === normalized)),
  );
  return found ? toOverseasEntry(found) : null;
}

/** 根据省、市、区县（或海外城市名）精确反查经纬度与时区。 */
export function resolveLocationCoordinates(
  provinceOrCity: string,
  city?: string,
  district?: string,
): LocationEntry | null {
  const first = provinceOrCity?.trim();
  if (!first) return null;

  const province = matchRegionName(CHINA_DATA.provinces, first);
  if (province) {
    const second = city?.trim();
    const third = district?.trim();
    if (!second && !third) return toChinaEntry(province);

    if (second) {
      const matchedCity = matchRegionName(province.cities, second);
      if (matchedCity) {
        if (!third) return toChinaEntry(province, matchedCity);
        const matchedDistrict = matchRegionName(matchedCity.districts, third);
        return matchedDistrict ? toChinaEntry(province, matchedCity, matchedDistrict) : null;
      }
      // 兼容直辖市或无市辖重名直写 (province, district) 的简写，例如 ('北京市', '朝阳区')；重名区县保留歧义
      if (!third) {
        const matches: LocationEntry[] = [];
        for (const c of province.cities) {
          const matchedDistrict = matchRegionName(c.districts, second);
          if (matchedDistrict) matches.push(toChinaEntry(province, c, matchedDistrict));
        }
        return matches.length === 1 ? matches[0] : null;
      }
      return null;
    }

    if (third) {
      const matches: LocationEntry[] = [];
      for (const c of province.cities) {
        const matchedDistrict = matchRegionName(c.districts, third);
        if (matchedDistrict) matches.push(toChinaEntry(province, c, matchedDistrict));
      }
      return matches.length === 1 ? matches[0] : null;
    }
    return null;
  }

  // 未传省名时，支持直接按海外城市名（或 国家 + 城市）查找
  if (!district) {
    if (!city) return matchOverseas(first);
    return matchOverseas(city, first);
  }
  return null;
}
