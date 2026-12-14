import {
  formatFixedTimezoneOffset, formatPromptInstant, getCivilDateTimeAtFixedOffset, getHistoricalTimezoneOffsetAt,
  listCivilTimeCandidates, parseIsoTimestamp, type CivilTimeZoneInput,
} from './civil-time';

/** 回拨时在 IANA 地名后附实际偏移，避免把两次同名钟点写成同一瞬时。 */
export function formatSkyInstant(value: string | Date, zone: CivilTimeZoneInput = {}, alwaysOffset = false) {
  const display = formatPromptInstant(value, zone);
  const timeZoneId = zone.timeZoneId?.trim();
  if (!timeZoneId) return display;
  const date = value instanceof Date ? value : new Date(parseIsoTimestamp(value));
  if (!Number.isFinite(date.getTime())) return display;
  const offset = getHistoricalTimezoneOffsetAt(date, timeZoneId);
  const local = getCivilDateTimeAtFixedOffset(date, offset);
  if (!alwaysOffset && listCivilTimeCandidates({ ...local, timeZoneId }).length === 1) return display;
  return display + (offset >= -12 && offset <= 14 ? ' UTC' + formatFixedTimezoneOffset(offset) : ' ' + date.toISOString());
}

export function jointSkyInstant(iso: string, first: CivilTimeZoneInput, second: CivilTimeZoneInput, names: [string, string]) {
  const a = formatSkyInstant(iso, first), b = formatSkyInstant(iso, second);
  return a === b ? a : `${names[0]}出生地 ${a}；同一瞬时在${names[1]}出生地 ${b}`;
}

/** 取两次时间中点时可落在半秒或四分之一秒，不能将其截成整秒。 */
export function formatDerivedInstant(iso: string) {
  const millis = new Date(iso).getUTCMilliseconds();
  return formatSkyInstant(iso) + (millis ? '.' + String(millis).padStart(3, '0') : '');
}

/** 未给定民用时区时，按经度折算日出的地方平太阳日。 */
export function sunriseWeekdayBasis(zone: CivilTimeZoneInput = {}) {
  return zone.timeZoneId || zone.timezone !== undefined ? 'civil-sunrise' : 'longitude-sunrise';
}
