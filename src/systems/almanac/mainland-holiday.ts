import type { SolarDay } from 'tyme4ts';

/** 仅附加依赖中实际存在的中国大陆放假或调休记录。普通日期不能据缺记录推定上班。 */
export function mainlandHoliday(day: SolarDay) {
  const record = day.getLegalHoliday();
  if (!record) return undefined;
  return {
    region: '中国大陆' as const,
    name: record.getName(),
    status: record.isWork() ? '调休上班' as const : '放假' as const,
    source: 'tyme4ts LegalHoliday' as const,
  };
}
