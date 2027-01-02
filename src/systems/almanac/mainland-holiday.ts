import { LegalHoliday, type SolarDay } from 'tyme4ts';

type MainlandHolidayRecord = {
  region: '中国大陆';
  name: string;
  status: '放假' | '调休上班';
  source: 'tyme4ts LegalHoliday';
};

function detectMainlandHolidayMaxYear(): number {
  let year = 2026;
  while (LegalHoliday.fromYmd(year + 1, 1, 1) !== null || LegalHoliday.fromYmd(year + 1, 10, 1) !== null) {
    year++;
  }
  return year;
}

export const MAINLAND_HOLIDAY_MAX_YEAR = detectMainlandHolidayMaxYear();

/** 仅附加依赖中的中国大陆放假或调休记录。普通日期不能据缺记录推定上班。 */
export function mainlandHoliday(day: SolarDay): MainlandHolidayRecord | undefined {
  const record = day.getLegalHoliday();
  if (!record) return undefined;
  return {
    region: '中国大陆',
    name: record.getName(),
    status: record.isWork() ? '调休上班' : '放假',
    source: 'tyme4ts LegalHoliday',
  };
}
