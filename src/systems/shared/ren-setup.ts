import { getDivinationTime, getMonthLeaderByZhongqi, getVoidBranches } from '../calendar';
import { resolveNoblemanDayNight, type NoblemanDayNightSettings, type SunlightAt } from '../nobleman-day-night';
import { TIANYI_STANDARD, type TianyiDayNightTableId } from './tianyi';
export { monthLeaderPlate } from '../nobleman-direction';

/** 大六壬与金口诀同取四柱、月将、昼夜和旬空。校正钟表定日时，真实瞬时定年月、中气与日照。 */
export function renSetup(date: Date, reference?: Date, settings?: NoblemanDayNightSettings & {
  guiRenTable?: TianyiDayNightTableId; sunlight?: SunlightAt;
}) {
  const clock = getDivinationTime(date);
  const actual = reference ? getDivinationTime(reference) : clock;
  const { timestamp, timezoneOffsetMinutes } = clock;
  const ganzhi = { ...clock.ganzhi, year: actual.ganzhi.year, month: actual.ganzhi.month };
  const termTimestamp = reference?.getTime() ?? timestamp;
  const hourBranch = ganzhi.hour.charAt(1);
  const { dayNight, basis, rule } = resolveNoblemanDayNight(termTimestamp, hourBranch, settings, settings?.sunlight);
  return {
    ganzhi, timestamp, timezoneOffsetMinutes, termTimestamp, dayNight, basis, rule, hourBranch,
    dayStem: ganzhi.day.charAt(0), xunKong: getVoidBranches(ganzhi.day),
    guiRenTable: settings?.guiRenTable ?? TIANYI_STANDARD, monthLeader: getMonthLeaderByZhongqi(termTimestamp),
  };
}
