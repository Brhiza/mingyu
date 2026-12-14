import { formatCivilDateTime, formatFixedTimezoneOffset, getCivilDateTimeAtFixedOffset } from './shared/fixed-offset-time';

export function formatBaziZiweiCandidateWindow(item: { startTimestamp: number; endTimestamp: number; timezone: number }) {
  const start = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(item.startTimestamp), item.timezone)).replace('T', ' ');
  const end = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(item.endTimestamp), item.timezone)).replace('T', ' ');
  return `[${start}, ${end}) UTC${formatFixedTimezoneOffset(item.timezone)}`;
}
