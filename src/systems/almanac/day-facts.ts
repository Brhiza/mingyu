import { SolarDay } from 'tyme4ts';
import type { createActiveJieReader } from '../calendar';
import type { createLunarDateReader } from '../lunar-calendar';
import { beijingNoonForDate } from '../shared/fixed-offset-time';
import { classifyAlmanacGodSource, collectFolkTabooGods, readAlmanacReference } from './gods';
import { getDayDuty, getDayTwelveStar, getDayTwentyEightStar } from './rules';

/** 黄历、日运、月历逐日和七日节律共用同一正午月令、日柱及神煞来源。 */
export function almanacDayFacts(year: number, month: number, day: number, batch?: {
  lunarAt: ReturnType<typeof createLunarDateReader>;
  jieAt: ReturnType<typeof createActiveJieReader>;
}) {
  const solarDay = SolarDay.fromYmd(year, month, day);
  const { pillars, gods: solarGods } = readAlmanacReference(solarDay, undefined, batch?.jieAt);
  const lunar = batch ? batch.lunarAt(solarDay) : solarDay.getLunarDay();
  const { signedMonth, day: lunarDay, label: lunarDate } = 'signedMonth' in lunar ? lunar
    : { signedMonth: lunar.getMonth(), day: lunar.getDay(), label: lunar.toString() };
  const gods = solarGods.map(g => ({ ...g, source: g.source ?? classifyAlmanacGodSource(g.name) }));
  const godNames = new Set(gods.map(g => g.name));
  for (const g of collectFolkTabooGods(signedMonth, lunarDay, pillars.day)) {
    if (!godNames.has(g.name)) {
      godNames.add(g.name);
      gods.push({ ...g, source: g.source ?? classifyAlmanacGodSource(g.name) });
    }
  }
  const noonTimestamp = beijingNoonForDate({ year, month, day });
  const weekdayIndex = new Date(noonTimestamp).getUTCDay();
  const monthBranch = pillars.month[1], dayBranch = pillars.day[1];
  return {
    solarDay, lunarDate, noonTimestamp, weekdayIndex, pillars, gods,
    dayOfficer: getDayDuty(monthBranch, dayBranch),
    twelveStar: getDayTwelveStar(monthBranch, dayBranch),
    twentyEightStar: getDayTwentyEightStar(weekdayIndex, dayBranch),
  };
}
