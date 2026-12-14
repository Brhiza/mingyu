import { getHistoricalTimezoneOffsetAt, getCivilDateTimeAtFixedOffset } from './civil-time';
import { formatCivilDateTime, formatCompactUtcOffset, parseIsoTimestamp } from './fixed-offset-time';

/** 半开区间内取中间整秒，回拨时偏移取该瞬间实际值。仅供明确采用中点估算的盘。 */
export function candidateMidpointTimestamp(start: number, end: number): number {
  return start + Math.floor((end - start) / 2000) * 1000;
}

export function resolveTimeReverseMidpoint(range: {
  startTimestamp: number; endTimestamp: number; timeZoneId?: string; timezone?: number;
}) {
  const timestamp = candidateMidpointTimestamp(range.startTimestamp, range.endTimestamp);
  const timezone = range.timeZoneId
    ? getHistoricalTimezoneOffsetAt(new Date(timestamp), range.timeZoneId)
    : range.timezone ?? 8;
  return { timestamp, timezone, ...getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone) };
}

type Range = { start: string; end: string; timezone?: number; timeZoneId?: string };

export function resolveRangeMidpoint(range: Range) {
  return resolveTimeReverseMidpoint({
    startTimestamp: parseIsoTimestamp(range.start), endTimestamp: parseIsoTimestamp(range.end),
    timeZoneId: range.timeZoneId, timezone: range.timezone,
  });
}

export function mingluRangeNotice(input: { birthRange?: Range; estimateAtMidpoint?: boolean }) {
  const range = input.birthRange;
  if (!range) return '';
  const prefix = `出生区间 [${range.start}, ${range.end})。八字保留全区间。`;
  if (!input.estimateAtMidpoint) return prefix + '未指定单一时刻，不推断其他体系的精确命盘。';
  const local = resolveRangeMidpoint(range);
  const zone = [range.timeZoneId, formatCompactUtcOffset(local.timezone)].filter(Boolean).join(' ');
  return prefix + `其余章节按区间中点 ${formatCivilDateTime(local).replace('T', ' ')}（${zone}）估算，跨日时日期也可能变化，不能视为定盘。`;
}
