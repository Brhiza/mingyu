import firdariaData from './firdaria-tables.json';
import { TROPICAL_YEAR_MS } from '../astronomy/ephemeris';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
/**
 * A4 · 古典西洋占星法达星限（Firdaria）计算引擎
 *
 * 严格遵循波斯/中世纪古典法达星限（75 年循环）：
 * - 昼盘顺次：太阳(10年) → 金星(8年) → 水星(13年) → 月亮(9年) → 土星(11年) → 木星(12年) → 火星(7年) → 北交点(3年) → 南交点(2年)
 * - 夜盘顺次：月亮(9年) → 土星(11年) → 木星(12年) → 火星(7年) → 太阳(10年) → 金星(8年) → 水星(13年) → 北交点(3年) → 南交点(2年)
 * - 七大传统行星主限各均分为 7 段副限（自本星起按迦勒底星序轮转）；南北交点主限无副限。
 */

const CHALDEAN_ORDER = ['土星', '木星', '火星', '太阳', '金星', '水星', '月亮'] as const;

interface FirdariaMajorDef {
  ruler: string;
  years: number;
  hasSubPeriods: boolean;
}

const DAY_SEQUENCE: readonly FirdariaMajorDef[] = firdariaData.DAY_SEQUENCE as readonly FirdariaMajorDef[];

const NIGHT_SEQUENCE: readonly FirdariaMajorDef[] = firdariaData.NIGHT_SEQUENCE as readonly FirdariaMajorDef[];

const BONATTI_NIGHT_SEQUENCE: readonly FirdariaMajorDef[] = firdariaData.BONATTI_NIGHT_SEQUENCE as readonly FirdariaMajorDef[];

export type FirdariaSchool = 'al-biruni' | 'bonatti';
export const DEFAULT_FIRDARIA_SCHOOL: FirdariaSchool = 'al-biruni';
const SCHOOL_NOTE: Record<FirdariaSchool, string> = firdariaData.SCHOOL_NOTE as Record<FirdariaSchool, string>;

export interface FirdariaSnapshot {
  school: FirdariaSchool;
  dayChart: boolean;
  ageYears: number;
  majorRuler: string;
  majorStartAge: number;
  majorEndAge: number;
  subRuler: string | null;
  subIndex: number | null;
  subStartAge: number | null;
  subEndAge: number | null;
  summaryText: string;
}


export function calculateFirdaria(
  birthUtcIso: string,
  referenceUtcIso: string,
  dayChart: boolean,
  school: FirdariaSchool = DEFAULT_FIRDARIA_SCHOOL,
): FirdariaSnapshot | null {
  const birthMs = parseIsoTimestamp(birthUtcIso);
  const refMs = parseIsoTimestamp(referenceUtcIso);
  if (!Number.isFinite(birthMs) || !Number.isFinite(refMs) || refMs < birthMs) return null;

  const exactAge = (refMs - birthMs) / TROPICAL_YEAR_MS;
  const cycleAge = exactAge % 75;
  const cycleBase = Math.floor(exactAge / 75) * 75;
  const seq = dayChart
    ? DAY_SEQUENCE
    : school === 'bonatti'
      ? BONATTI_NIGHT_SEQUENCE
      : NIGHT_SEQUENCE;

  let cursor = 0;
  for (const major of seq) {
    const end = cursor + major.years;
    if (cycleAge < end || major === seq[seq.length - 1]) {
      const majorStartAge = cycleBase + cursor;
      const majorEndAge = cycleBase + end;
      let subRuler: string | null = null;
      let subIndex: number | null = null;
      let subStartAge: number | null = null;
      let subEndAge: number | null = null;
      if (major.hasSubPeriods) {
        const subLen = major.years / 7;
        const offset = Math.min(6, Math.max(0, Math.floor(((cycleAge - cursor) * 7) / major.years + 1e-12)));
        const startIdx = CHALDEAN_ORDER.indexOf(major.ruler as (typeof CHALDEAN_ORDER)[number]);
        if (startIdx >= 0) {
          subRuler = CHALDEAN_ORDER[(startIdx + offset) % 7]!;
          subIndex = offset + 1;
          subStartAge = Number((majorStartAge + offset * subLen).toFixed(2));
          subEndAge = Number((majorStartAge + (offset + 1) * subLen).toFixed(2));
        }
      }
      const subDesc = subRuler
        ? ` · 副限${subRuler}（第${subIndex}/7段，${subStartAge}–${subEndAge} 岁）`
        : '（交点限不分副限）';
      const schoolNote = SCHOOL_NOTE[school];
      return {
        school,
        dayChart,
        ageYears: Number(exactAge.toFixed(2)),
        majorRuler: major.ruler,
        majorStartAge,
        majorEndAge,
        subRuler,
        subIndex,
        subStartAge,
        subEndAge,
        summaryText: `${dayChart ? '昼盘' : '夜盘'}法达星限［${schoolNote}］（实龄约 ${exactAge.toFixed(1)} 岁）：主限${major.ruler}（${majorStartAge}–${majorEndAge} 岁）${subDesc}`,
      };
    }
    cursor = end;
  }
  return null;
}

export interface FirdariaSubPeriod {
  ruler: string;
  index: number;
  startAge: number;
  endAge: number;
  startUtcIso: string;
  endUtcIso: string;
}

export interface FirdariaMajorPeriod {
  ruler: string;
  years: number;
  hasSubPeriods: boolean;
  startAge: number;
  endAge: number;
  startUtcIso: string;
  endUtcIso: string;
  subPeriods: FirdariaSubPeriod[];
}

/** 生成指定年限内完整法达大限与7段副限时间表（含夜盘 Al-Biruni / Bonatti 南北交点位置差异）。 */
export function calculateFirdariaTimeline(
  birthUtcIso: string,
  dayChart: boolean,
  school: FirdariaSchool = DEFAULT_FIRDARIA_SCHOOL,
  maxAge = 75,
): FirdariaMajorPeriod[] {
  const birthMs = parseIsoTimestamp(birthUtcIso);
  if (!Number.isFinite(birthMs) || maxAge <= 0) return [];
  const seq = dayChart
    ? DAY_SEQUENCE
    : school === 'bonatti'
      ? BONATTI_NIGHT_SEQUENCE
      : NIGHT_SEQUENCE;
  const periods: FirdariaMajorPeriod[] = [];
  let cursorAge = 0;
  let seqIdx = 0;
  while (cursorAge < maxAge - 1e-9) {
    const major = seq[seqIdx % seq.length]!;
    const startAge = cursorAge;
    const endAge = cursorAge + major.years;
    const startUtcIso = new Date(Math.ceil(birthMs + startAge * TROPICAL_YEAR_MS)).toISOString();
    const endUtcIso = new Date(Math.ceil(birthMs + endAge * TROPICAL_YEAR_MS)).toISOString();
    const subPeriods: FirdariaSubPeriod[] = [];
    if (major.hasSubPeriods) {
      const subStartIdx = CHALDEAN_ORDER.indexOf(major.ruler as (typeof CHALDEAN_ORDER)[number]);
      const subLen = major.years / 7;
      for (let i = 0; i < 7; i++) {
        const sAge = startAge + i * subLen;
        const eAge = startAge + (i + 1) * subLen;
        subPeriods.push({
          ruler: CHALDEAN_ORDER[(subStartIdx + i) % 7]!,
          index: i + 1,
          startAge: Number(sAge.toFixed(4)),
          endAge: Number(eAge.toFixed(4)),
          startUtcIso: new Date(Math.ceil(birthMs + sAge * TROPICAL_YEAR_MS)).toISOString(),
          endUtcIso: new Date(Math.ceil(birthMs + eAge * TROPICAL_YEAR_MS)).toISOString(),
        });
      }
    }
    periods.push({
      ruler: major.ruler,
      years: major.years,
      hasSubPeriods: major.hasSubPeriods,
      startAge,
      endAge,
      startUtcIso,
      endUtcIso,
      subPeriods,
    });
    cursorAge = endAge;
    seqIdx++;
  }
  return periods;
}
