import { formatCivilDateTime, getCivilDateTimeAtFixedOffset } from '../shared/fixed-offset-time';

export function formatZiweiWindow(startTs: number, endTs: number, timezone: number | ((ts: number) => number)): string {
  const startOffset = typeof timezone === 'number' ? timezone : timezone(startTs);
  const endOffset = typeof timezone === 'number' ? timezone : timezone(endTs);
  const start = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(startTs), startOffset)).replace('T', ' ');
  const end = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(endTs), endOffset)).replace('T', ' ');
  const zone = (offset: number) => `UTC${offset >= 0 ? '+' : ''}${offset}`;
  if (startOffset !== endOffset) return `${start} ${zone(startOffset)} 至 ${end} ${zone(endOffset)}（终点不含）`;
  const span = start.endsWith(':00') && end.endsWith(':00')
    ? (start.slice(0, 10) === end.slice(0, 10) ? `${start.slice(0, 16)}–${end.slice(11, 16)}` : `${start.slice(0, 16)}–${end.slice(0, 16)}`)
    : `${start} 至 ${end}`;
  return `${span}（${zone(startOffset)}，终点不含）`;
}
