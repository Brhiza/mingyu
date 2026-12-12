import { findCascadeDistrictByPlace, getBirthPlaceCascadeIndex } from '../birth-place-index';
import { listCaseBirthRepeatedOffsets } from '../case-birth';
import {
  ACTIVE_CASE_ID_STORAGE_KEY,
  createDefaultPersonalCase,
  decodePersonalCase,
  normalizeTimeIndex,
  type PersonalCase,
} from '../case-codec';
import { CASES_STORE_EVENT, readStoredPersonalCaseRows } from '../cases-store';
import { readLocalValueStrict, writeLocalValue } from '../history-tx';
import {
  LEGACY_SYDF_ACTIVE_CASE_KEY,
  LEGACY_SYDF_CASES_KEY,
  LEGACY_SYDF_GUANGXING_BIRTH_KEY,
  LEGACY_V1_ACTIVE_CASE_KEY,
  LEGACY_V1_PERSONAL_CASES_KEY,
  asLegacyObject,
  parseLegacyJson,
} from '../legacy-sydf-keys';
import { validateCanonicalPersonalCase } from '../workspace-migrations';
import {
  parseDateSegments,
  parseLegacyTimezone,
  parseOptionalFiniteNumber,
  parseTimeSegments,
  safeGet,
  sanitizeV1TimeZoneFields,
  toIsoTimestamp,
} from './storage-helpers';

export function finalizeLegacyPersonalCase(person: PersonalCase, label = '出生资料'): PersonalCase | null {
  let resolved = person;
  if (resolved.timezone === undefined) {
    const offsets = listCaseBirthRepeatedOffsets(resolved);
    if (offsets.length > 0) {
      resolved = { ...resolved, timezone: offsets[0] };
    }
  }
  return validateCanonicalPersonalCase(resolved, { label, maxYear: 2199, checkCivilClock: true }).ok
    ? resolved
    : null;
}

export function convertLegacyCaseToPersonalCase(raw: unknown, index: number): PersonalCase | null {
  const obj = asLegacyObject(raw);
  if (!obj) return null;
  const dateParts = parseDateSegments(obj.date, obj);
  if (!dateParts) return null;

  const rawId = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `legacy-case-${index + 1}`;
  const calendar = obj.dateType === 'lunar' || obj.calendar === 'lunar' ? 'lunar' : 'solar';
  let timeParts = parseTimeSegments(obj.time);
  if (!timeParts.hour) {
    const fallbackHour = parseOptionalFiniteNumber(obj.birthHour ?? obj.hour);
    const fallbackMinute = parseOptionalFiniteNumber(obj.birthMinute ?? obj.minute);
    const fallbackSecond = parseOptionalFiniteNumber(obj.birthSecond ?? obj.second);
    if (fallbackHour !== undefined && fallbackMinute !== undefined) {
      timeParts = parseTimeSegments(
        `${Math.trunc(fallbackHour)}:${Math.trunc(fallbackMinute)}${fallbackSecond !== undefined ? `:${Math.trunc(fallbackSecond)}` : ''}`,
      );
    }
  }
  if (!timeParts.hour && timeParts.timeIndex === 'unknown') {
    const explicitIndex = normalizeTimeIndex(obj.timeIndex);
    if (typeof explicitIndex === 'number') {
      timeParts = { ...timeParts, timeIndex: explicitIndex };
    }
  }
  const rawName =
    (typeof obj.name === 'string' && obj.name.trim()) ||
    (typeof obj.label === 'string' && obj.label.trim()) ||
    '案例';
  const birthPlace =
    (typeof obj.locationName === 'string' && obj.locationName.trim()) ||
    (typeof obj.birthPlace === 'string' && obj.birthPlace.trim()) ||
    '';
  const matchedDistrict = birthPlace ? findCascadeDistrictByPlace(birthPlace) : null;
  const { districtById } = getBirthPlaceCascadeIndex();

  const longitude = parseOptionalFiniteNumber(obj.longitude) ?? matchedDistrict?.longitude;
  const latitude = parseOptionalFiniteNumber(obj.latitude) ?? matchedDistrict?.latitude;
  const parsedZone = parseLegacyTimezone(obj.timeZoneId ?? obj.timezone);
  const timezone = parsedZone.timezone ?? (parsedZone.timeZoneId ? undefined : matchedDistrict?.timezone);
  const timeZoneId = parsedZone.timeZoneId ?? (timezone === undefined ? matchedDistrict?.timeZoneId : undefined);

  const legacyRegionId = typeof obj.regionId === 'string' ? obj.regionId.trim() : '';
  const hasCanonicalRegionId = Boolean(legacyRegionId && districtById.has(legacyRegionId));
  const provinceId = matchedDistrict?.provinceId ?? (hasCanonicalRegionId && typeof obj.provinceId === 'string' ? obj.provinceId.trim() : '');
  const cityId = matchedDistrict?.cityId ?? (hasCanonicalRegionId && typeof obj.cityId === 'string' ? obj.cityId.trim() : '');
  const districtId = matchedDistrict?.id ?? (hasCanonicalRegionId ? legacyRegionId : '');
  const createdAt = toIsoTimestamp(obj.createdAt);
  const updatedAt = toIsoTimestamp(obj.updatedAt);

  const candidate = createDefaultPersonalCase({
    id: rawId,
    name: rawName,
    gender: obj.gender === 'female' || obj.gender === '女' ? 'female' : 'male',
    calendar,
    isLeapMonth: calendar === 'lunar' && Boolean(obj.isLeapMonth),
    year: dateParts.year,
    month: dateParts.month,
    day: dateParts.day,
    useTrueSolarTime: obj.timeBasis === 'trueSolar' || Boolean(obj.useTrueSolarTime),
    timeIndex: timeParts.timeIndex,
    birthHour: timeParts.hour,
    birthMinute: timeParts.minute,
    birthSecond: timeParts.second,
    birthPlace: birthPlace || matchedDistrict?.displayName || '',
    ...(provinceId ? { provinceId } : {}),
    ...(matchedDistrict?.provinceLabel ? { provinceName: matchedDistrict.provinceLabel } : {}),
    ...(cityId ? { cityId } : {}),
    ...(matchedDistrict?.cityLabel ? { cityName: matchedDistrict.cityLabel } : {}),
    ...(districtId ? { districtId } : {}),
    ...(matchedDistrict?.label ? { districtName: matchedDistrict.label } : {}),
    ...(longitude !== undefined ? { longitude } : {}),
    ...(latitude !== undefined ? { latitude } : {}),
    ...(timezone !== undefined ? { timezone } : {}),
    ...(timeZoneId ? { timeZoneId } : {}),
    pinned: Boolean(obj.isDefault || obj.pinned),
    ...(createdAt ? { createdAt } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  });

  return finalizeLegacyPersonalCase(candidate);
}

export function convertV1PersonalCase(raw: unknown): PersonalCase | null {
  const obj = asLegacyObject(raw);
  if (!obj) return null;
  const sanitized = sanitizeV1TimeZoneFields(obj);
  const inputObj = asLegacyObject(sanitized.input);
  if (inputObj) sanitized.input = sanitizeV1TimeZoneFields(inputObj);
  const decoded = decodePersonalCase(sanitized, true);
  if (!decoded) return null;
  return finalizeLegacyPersonalCase(decoded);
}

export function collectCasesFromSource(
  items: readonly unknown[],
  convert: (row: unknown, index: number) => PersonalCase | null,
  seenIds: Set<string>,
): { cases: PersonalCase[]; invalidCount: number } {
  const cases: PersonalCase[] = [];
  let invalidCount = 0;
  for (let i = 0; i < items.length; i++) {
    const converted = convert(items[i], i);
    if (!converted) {
      invalidCount += 1;
      continue;
    }
    if (seenIds.has(converted.id)) continue;
    seenIds.add(converted.id);
    cases.push(converted);
  }
  return { cases, invalidCount };
}

export function collectLegacyCases(storage: Storage): {
  cases: PersonalCase[];
  invalidCount: number;
  vueInvalidCount: number;
  v1InvalidCount: number;
} {
  const rawList = parseLegacyJson<unknown>(safeGet(storage, LEGACY_SYDF_CASES_KEY));
  let vueItems: unknown[] = Array.isArray(rawList) ? rawList : [];
  if (vueItems.length === 0) {
    const oldBirth = asLegacyObject(parseLegacyJson<unknown>(safeGet(storage, LEGACY_SYDF_GUANGXING_BIRTH_KEY)));
    if (oldBirth) vueItems = [{ ...oldBirth, id: 'legacy-guangxing-birth', isDefault: true }];
  }

  const seenIds = new Set<string>();
  const vueResult = collectCasesFromSource(vueItems, convertLegacyCaseToPersonalCase, seenIds);

  const rawV1List = parseLegacyJson<unknown>(safeGet(storage, LEGACY_V1_PERSONAL_CASES_KEY));
  const v1Items: unknown[] = Array.isArray(rawV1List) ? rawV1List : [];
  const v1Result = collectCasesFromSource(v1Items, (row) => convertV1PersonalCase(row), seenIds);

  return {
    cases: [...vueResult.cases, ...v1Result.cases],
    invalidCount: vueResult.invalidCount + v1Result.invalidCount,
    vueInvalidCount: vueResult.invalidCount,
    v1InvalidCount: v1Result.invalidCount,
  };
}

export function restoreLegacyActiveCaseId(
  storage: Storage,
  cases: readonly PersonalCase[],
): void {
  if (!cases.length) return;
  try {
    if (readLocalValueStrict(ACTIVE_CASE_ID_STORAGE_KEY, storage)?.trim()) return;
  } catch {
    return;
  }
  const legacyActiveId =
    safeGet(storage, LEGACY_SYDF_ACTIVE_CASE_KEY)?.trim() ||
    safeGet(storage, LEGACY_V1_ACTIVE_CASE_KEY)?.trim() ||
    '';
  const pinnedCaseId = cases.find((item) => item.pinned)?.id ?? '';
  const storedIds = new Set(readStoredPersonalCaseRows(storage).map((row) => decodePersonalCase(row)?.id).filter(Boolean));
  const candidateId = [legacyActiveId, pinnedCaseId, cases[0]?.id ?? ''].find((id) => Boolean(id && storedIds.has(id)));
  if (!candidateId) return;

  if (writeLocalValue(ACTIVE_CASE_ID_STORAGE_KEY, candidateId, storage) && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(CASES_STORE_EVENT));
  }
}
