import { createTimezoneOffsetReader, formatFixedTimezoneOffset, formatCivilDateTime, getCivilDateTimeAtFixedOffset } from '../shared/civil-time';

/** 分支起止分别求偏移，回拨的两个同名钟点仍可凭偏移区分。 */
export function qimenRangeClock(settings: { timeStandard?: string; timezone?: number; timeZoneId?: string }) {
  const civil = settings.timeStandard === 'civil';
  const zone = civil ? settings.timeZoneId : undefined;
  const readOffset = zone ? createTimezoneOffsetReader(zone) : undefined;
  const fixedOffset = civil ? settings.timezone ?? 8 : 8;
  return (timestamp: number) => {
    const offset = readOffset?.(timestamp) ?? fixedOffset;
    const wall = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(timestamp), offset)).replace('T', ' ');
    return `${wall}（${civil ? `UTC${formatFixedTimezoneOffset(offset)}${zone ? `，${zone}` : ''}` : '北京时间'}）`;
  };
}
