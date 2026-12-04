import { applyGlobalRulesToPayload, loadGlobalRules } from '../../../web/web-settings';
import { listRepeatedCivilTimeOffsets, selectRepeatedCivilTimeOffset, toV2BirthPayload, validatePersonalCase } from '../../../web/workspace/case-birth';
import { resolveCivilTime, type CivilTimeZoneInput } from '../../../systems/shared/civil-time';
import { enrichPlaceCoordinates, ensureCaseLocationResolverLoaded, type PersonalCase } from '../../../web/workspace/cases-store';
import { hasInvalidCaseTimeZone } from '../../../web/workspace/history-codec';

export function scanLocation(person?: Partial<PersonalCase>) {
  if (hasInvalidCaseTimeZone(person)) return null;
  if (!person?.birthPlace?.trim()) {
    return { longitude: person?.longitude ?? 116.4074, latitude: person?.latitude ?? 39.9042,
      zone: person?.timeZoneId ? { timeZoneId: person.timeZoneId } : { timezone: person?.timezone ?? 8 } };
  }
  const { longitude, latitude, timezone, timeZoneId } = enrichPlaceCoordinates(person);
  return longitude !== undefined && latitude !== undefined && (timeZoneId || timezone !== undefined)
    ? { longitude, latitude, zone: timeZoneId ? { timeZoneId } : { timezone } }
    : null;
}

export async function resolveRangeScanLocation(person?: Partial<PersonalCase>) {
  const location = scanLocation(person);
  if (location) return location;
  await ensureCaseLocationResolverLoaded();
  return scanLocation(person);
}

const buildRangeBirth = (person: Partial<PersonalCase>) => toV2BirthPayload(person, { method: 'astrolabe-range' });

export function buildInitialRangeSeed(person?: Partial<PersonalCase>) {
  const defaults = { year: '1990', month: '05', day: '15' };
  const seed = { ...defaults, ...person, useTrueSolarTime: false };
  let birth: ReturnType<typeof buildRangeBirth>;
  let dateError: string | undefined;
  try {
    const validation = validatePersonalCase(seed);
    if (!validation.ok) throw new Error(validation.message);
    birth = buildRangeBirth(seed);
  } catch (err) {
    birth = buildRangeBirth({ ...seed, ...defaults, calendar: 'solar', dateType: 'solar', isLeapMonth: false, timeReverseBirthRange: undefined, timeZoneId: undefined });
    dateError = err instanceof Error ? err.message : '请重新选择出生日期。';
  }
  const { year, month, day, hour: hhNum, minute: mmNum } = birth;
  const preferredOffset = birth.timeZoneId ? birth.timezone : undefined;
  const location = scanLocation(person);
  if (location && preferredOffset !== undefined) location.zone.timezone = preferredOffset;
  const endTotalMinutes = Math.min(23 * 60 + 59, hhNum * 60 + mmNum + 5);
  const endH = Math.floor(endTotalMinutes / 60);
  const endM = endTotalMinutes % 60;
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return {
    dateError,
    birthDate: dateError ? '' : `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`,
    startTime: `${pad2(hhNum)}:${pad2(mmNum)}:${pad2(birth.second)}`,
    endTime: `${pad2(endH)}:${pad2(endM)}:${pad2(endTotalMinutes === 1439 ? 59 : birth.second)}`,
    preferredOffset,
    placeDisplay: person?.birthPlace?.trim() || '北京市 东城区',
    location,
  };
}

function scanCivilParts(birthDate: string, time: string) {
  const [year, month, day] = birthDate.split('-').map(Number);
  const [hour, minute, second = 0] = time.split(':').map(Number);
  return { year, month, day, hour, minute, second };
}

export function scanOffsetOptions(birthDate: string, time: string, timeZoneId?: string): number[] {
  return birthDate && timeZoneId ? listRepeatedCivilTimeOffsets(scanCivilParts(birthDate, time), timeZoneId) : [];
}

export function resolveScanEndpoints(
  birthDate: string, startTime: string, endTime: string, zone: CivilTimeZoneInput,
  offsets: { start?: number | null; end?: number | null } = {},
) {
  const resolveEndpoint = (time: string, choice?: number | null) => {
    const parts = scanCivilParts(birthDate, time);
    if (!zone.timeZoneId) return resolveCivilTime({ ...parts, ...zone });
    const preferred = choice === undefined ? zone.timezone : choice;
    const timezone = selectRepeatedCivilTimeOffset(scanOffsetOptions(birthDate, time, zone.timeZoneId), preferred);
    return resolveCivilTime({ ...parts, timeZoneId: zone.timeZoneId, timezone });
  };
  return { start: resolveEndpoint(startTime, offsets.start), end: resolveEndpoint(endTime, offsets.end) };
}

export function prepareRangeScanPayload(
  method: 'astrolabe-range' | 'qizheng-range',
  payload: Record<string, unknown>,
  rules = loadGlobalRules(),
): Record<string, unknown> {
  return applyGlobalRulesToPayload(method, payload, true, rules) as Record<string, unknown>;
}

export function buildRangeScanRequest(
  method: 'astrolabe-range' | 'qizheng-range', birthDate: string, question: string,
  { latitude, longitude, zone }: { latitude: number; longitude: number; zone: CivilTimeZoneInput },
  { start: from, end: to }: Record<'start' | 'end', { time: string; offset?: number }>,
) {
  const { start, end } = resolveScanEndpoints(birthDate, from.time, to.time, zone, { start: from.offset ?? null, end: to.offset ?? null });
  const totalSec = (end.utcTimestamp - start.utcTimestamp) / 1000;
  if (!Number.isFinite(totalSec) || totalSec <= 0) throw new Error('结束时间必须晚于开始时间。');
  if (totalSec > 7200) throw new Error('单次逐秒范围扫描最多支持 2 小时（7200 秒），建议先缩小至 5～30 分钟区间。');
  return { totalSec, payload: prepareRangeScanPayload(method, {
    question: question.trim() || '请比较出生时间段内不同分支的盘面变化。',
    birth: { ...start.localTime, latitude, longitude, timezone: start.timezone, ...(zone.timeZoneId && { timeZoneId: zone.timeZoneId }) },
    range: { start: start.utcDateTime, end: end.utcDateTime, pageSize: method === 'astrolabe-range' ? 20 : 30 },
  }) };
}
