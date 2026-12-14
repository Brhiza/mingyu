import { inputError } from '../../core/domain-error-base';
import catalog from './data/seasonality-catalog.json';
import { SolarDay } from 'tyme4ts';
import { findCivilSolarTermEvidence, type SolarTermName } from '../astronomy/solar-term-evidence';
import { calculateCivilMoonPhaseEvidence, civilEightMoonPhaseAt } from '../astronomy/moon-phase-evidence';
import { EIGHT_MOON_PHASES } from '../astronomy/moon-phase-constants';
import type { QimenData } from './types';
import { getBranchIndex, getSolarTermBoundaries, getStemWuxing, isKe, isSheng } from '../calendar';
import { getQimenLunarPhase, qimenTermPhaseIndex } from './calendar-cache';
import { analyzeGanzhiInteractions } from './interactions';
import { lunarDateDiscrepancy } from '../birth-time';

const seasonalElements: Record<string, string> = Object.fromEntries([
  ['立春,雨水,惊蛰,春分', '木'], ['清明,谷雨,小暑,大暑,寒露,霜降,小寒,大寒', '土'],
  ['立夏,小满,芒种,夏至', '火'], ['立秋,处暑,白露,秋分', '金'], ['立冬,小雪,大雪,冬至', '水'],
].flatMap(([terms, element]) => terms.split(',').map((term) => [term, element])));
const officers: Record<string, { fortune: '吉' | '凶' | '平'; meaning: string }> = catalog.officers as Record<string, { fortune: '吉' | '凶' | '平'; meaning: string }>;

const moonPhaseLimit = 256;
const moonPhaseCache = new Map<number, ReturnType<typeof calculateCivilMoonPhaseEvidence>>();

function getMoonPhaseEvidence(timestamp: number) {
  let evidence = moonPhaseCache.get(timestamp);
  if (!evidence) {
    evidence = calculateCivilMoonPhaseEvidence(timestamp);
    if (moonPhaseCache.size >= moonPhaseLimit) moonPhaseCache.delete(moonPhaseCache.keys().next().value!);
    moonPhaseCache.set(timestamp, evidence);
  }
  // Results and saved charts may be edited by callers. Keep cached nested facts isolated.
  return structuredClone(evidence);
}

/** 两小时内地心日月黄经差单调递增，跨不过两个相隔 45° 的八相边界。
 * 四正执行星历发布秒，单列该秒，盈亏、前后事件和月龄都可按原时刻复核。 */
export function qimenMoonCuts(start: number, end: number): number[] {
  const moon = getMoonPhaseEvidence(start);
  const cuts: number[] = [];
  const event = moon.currentPrincipalPhase ?? moon.nextPrincipalPhase;
  if (event.utcTimestamp < end) cuts.push(event.utcTimestamp, event.utcTimestamp + 1000);
  let lo = start, hi = end - 1000;
  if (lo < hi && civilEightMoonPhaseAt(hi) !== moon.eightPhaseName) {
    while (hi - lo > 1000) {
      const mid = lo + Math.floor((hi - lo) / 2000) * 1000;
      if (civilEightMoonPhaseAt(mid) === moon.eightPhaseName) lo = mid;
      else hi = mid;
    }
    cuts.push(hi);
  }
  return cuts;
}

/** 北京时间的节气、日干、月相、建除与四柱背景。 */
export function buildSeasonality(ganzhi: { year: string; month: string; day: string; hour: string }, date: Date, referenceDate: Date = date, offsetMinutes = 480): NonNullable<QimenData['seasonality']> {
  const offsetMs = Math.round(offsetMinutes * 60_000);
  const local = new Date(date.getTime() + offsetMs);
  const year = local.getUTCFullYear(), month = local.getUTCMonth() + 1, day = local.getUTCDate();
  const civilYear = new Date(referenceDate.getTime() + offsetMs).getUTCFullYear();
  if (civilYear < 1900 || civilYear > 2200) throw inputError('奇门月相证据当前支持 1900-2200 年的当地钟表。', 'divinationTime');
  const { active } = getSolarTermBoundaries(referenceDate.getTime());
  if (!active) throw new Error('历表无法定位占时之前已交的节气。');
  const currentJieQi = active.term.getName();
  const phaseIndex = qimenTermPhaseIndex(referenceDate.getTime(), active.utcTimestamp);
  const phase = (['上元', '中元', '下元'] as const)[phaseIndex];
  const termYear = active.term.getYear();
  const jieQiPhase = { jieQi: currentJieQi, phase, phaseIndex, solarTermEvidence: findCivilSolarTermEvidence(currentJieQi as SolarTermName, termYear) };
  const seasonalElement = seasonalElements[currentJieQi];
  if (!seasonalElement) throw new Error(`无法识别节气 "${currentJieQi}" 的五行属性。`);
  const dayStem = ganzhi.day[0], dayElement = getStemWuxing(dayStem);
  let seasonRelation: '得时' | '受生' | '受克' | '被耗' | '囚', seasonRelationDescription: string;
  if (dayElement === seasonalElement) { seasonRelation = '得时'; seasonRelationDescription = `${dayStem}属${dayElement}，与节令${seasonalElement}比和，当令而旺。`; }
  else if (isSheng(seasonalElement, dayElement)) { seasonRelation = '受生'; seasonRelationDescription = `节令${seasonalElement}生${dayStem}之${dayElement}，得令相助。`; }
  else if (isSheng(dayElement, seasonalElement)) { seasonRelation = '被耗'; seasonRelationDescription = `${dayStem}之${dayElement}生节令${seasonalElement}，泄气被耗。`; }
  else if (isKe(seasonalElement, dayElement)) { seasonRelation = '受克'; seasonRelationDescription = `节令${seasonalElement}克${dayStem}之${dayElement}，受制不吉。`; }
  else { seasonRelation = '囚'; seasonRelationDescription = `${dayStem}之${dayElement}克节令${seasonalElement}，虽能克令实为囚气（耗力而不失主权）。`; }
  const { index: lunarIndex, name: lunarPhaseDetail } = getQimenLunarPhase(SolarDay.fromYmd(year, month, day));
  const moonPhaseEvidence = getMoonPhaseEvidence(referenceDate.getTime());
  const { eightPhaseName, previousNewMoonUtcDateTime, utcTimestamp, currentPrincipalPhase, waxing } = moonPhaseEvidence;
  const elapsed = (utcTimestamp - Date.parse(previousNewMoonUtcDateTime!)) / 1000;
  const moonPhaseText = `历日月相${lunarPhaseDetail}，实际时刻地心八相${eightPhaseName}（${waxing ? '盈' : '亏'}）`
    + (currentPrincipalPhase ? `，正逢${currentPrincipalPhase.name}交界秒` : '')
    + `，距朔${previousNewMoonUtcDateTime}已过${elapsed}秒`;
  const lunarDateWarning = lunarDateDiscrepancy({ year, month, day });
  const dayBranchIndex = getBranchIndex(ganzhi.day[1]);
  const monthBranchIndex = getBranchIndex(ganzhi.month[1]);
  const dayOfficer = '建除满平定执破危成收开闭'[(dayBranchIndex - monthBranchIndex + 12) % 12];
  const officer = officers[dayOfficer];
  return {
    currentJieQi, seasonalElement, jieQiPhase, dayStem, dayElement, seasonRelation, seasonRelationDescription,
    lunarPhase: eightPhaseName, lunarPhaseDetail, moonPhaseEvidence, moonPhaseText,
    lunarPhaseConsistency: EIGHT_MOON_PHASES[lunarIndex] === eightPhaseName,
    ...(lunarDateWarning ? { lunarDateWarning } : {}),
    dayOfficer, dayOfficerFortuneLabel: officer.fortune, dayOfficerAdvice: officer.meaning,
    ganzhiInteractions: analyzeGanzhiInteractions(ganzhi),
  };
}
