import type { ComputedFortune } from '../fortune';

/** 基准日与时间线采样的历表差异统一去重，供提示词和前台共用。 */
export function fortuneCalendarWarnings({ calendar, timeline }: Pick<ComputedFortune, 'calendar' | 'timeline'>) {
  return [...new Set([
    calendar.lunarDateWarning,
    ...(timeline?.days ?? []).map(day => day.lunarDateWarning),
    ...(timeline?.months ?? []).map(month => month.lunarDateWarning),
  ].filter((warning): warning is string => !!warning))];
}
