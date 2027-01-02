import firdariaData from './firdaria-tables.json';
import { TROPICAL_YEAR_MS } from '../astronomy/ephemeris';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import { CHALDEAN_PLANET_ORDER, WESTERN_PLANET_NAMES_ZH } from './constants';
/**
 * A4 · 古典西洋占星法达星限（Firdaria）计算引擎
 *
 * 本项目法达表（75 年循环）：
 * - 昼盘顺次：太阳(10年) → 金星(8年) → 水星(13年) → 月亮(9年) → 土星(11年) → 木星(12年) → 火星(7年) → 北交点(3年) → 南交点(2年)
 * - 夜盘均自月亮起。本站 Al-Biruni 表将交点排在水星后，Bonatti 表将交点排在火星后。
 * - 七大传统行星主限各均分为 7 段副限（自本星起按迦勒底星序轮转）；南北交点主限无副限。
 */

const CHALDEAN_ORDER = CHALDEAN_PLANET_ORDER.map(id => WESTERN_PLANET_NAMES_ZH[id]);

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

function firdariaSequence(dayChart: boolean, school: FirdariaSchool) {
  return dayChart ? DAY_SEQUENCE : school === 'bonatti' ? BONATTI_NIGHT_SEQUENCE : NIGHT_SEQUENCE;
}

export function firdariaOrderNote({ dayChart, school }: Pick<FirdariaSnapshot, 'dayChart' | 'school'>) {
  const sequence = firdariaSequence(dayChart, school);
  const nodes = sequence.findIndex(item => !item.hasSubPeriods);
  return `${dayChart ? '本站两表昼盘同序' : '本站夜盘表'}：${sequence[0]!.ruler}起，${sequence[nodes - 1]!.ruler}后接北交、南交`;
}

/** 主限、副限均取首个不早于分界的整毫秒，快照与历表共享左闭右开边界。 */
const boundary = (birth: number, age: number) => Math.ceil(birth + age * TROPICAL_YEAR_MS);

function subPeriod(major: FirdariaMajorDef, startAge: number, offset: number) {
  const base = CHALDEAN_ORDER.indexOf(major.ruler);
  const count = CHALDEAN_ORDER.length;
  const step = major.years / count;
  return {
    ruler: CHALDEAN_ORDER[(base + offset) % count]!,
    index: offset + 1,
    start: startAge + offset * step,
    end: offset + 1 === count ? startAge + major.years : startAge + (offset + 1) * step,
  };
}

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
  const seq = firdariaSequence(dayChart, school);
  const cycle = seq.reduce((total, item) => total + item.years, 0);
  let cursor = Math.floor(exactAge / cycle) * cycle;
  if (refMs < boundary(birthMs, cursor)) cursor -= cycle;
  if (refMs >= boundary(birthMs, cursor + cycle)) cursor += cycle;
  for (const major of seq) {
    const end = cursor + major.years;
    if (refMs < boundary(birthMs, end)) {
      const majorStartAge = cursor;
      const majorEndAge = end;
      let subRuler: string | null = null;
      let subIndex: number | null = null;
      let subStartAge: number | null = null;
      let subEndAge: number | null = null;
      if (major.hasSubPeriods) {
        for (let i = 0; i < CHALDEAN_ORDER.length; i++) {
          const sub = subPeriod(major, cursor, i);
          if (refMs >= boundary(birthMs, sub.end)) continue;
          subRuler = sub.ruler;
          subIndex = sub.index;
          subStartAge = Number(sub.start.toFixed(2));
          subEndAge = Number(sub.end.toFixed(2));
          break;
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

export interface FirdariaDates {
  majorStartDate: string;
  majorEndDate: string;
  subStartDate: string | null;
  subEndDate: string | null;
  nextSubRuler: string | null;
  nextSubStartDate: string | null;
}

/** 基于生日 UTC 与 FirdariaSnapshot 反算精确公历起讫日期（与 calculateFirdariaTimeline 同源边界）。 */
export function resolveFirdariaDates(birthUtcIso: string, snapshot: FirdariaSnapshot): FirdariaDates | null {
  const birthMs = parseIsoTimestamp(birthUtcIso);
  if (!Number.isFinite(birthMs)) return null;
  const fmtDate = (age: number) => new Date(boundary(birthMs, age)).toISOString().slice(0, 10);
  const majorStartDate = fmtDate(snapshot.majorStartAge);
  const majorEndDate = fmtDate(snapshot.majorEndAge);
  if (snapshot.subIndex === null || !snapshot.subRuler) {
    return { majorStartDate, majorEndDate, subStartDate: null, subEndDate: null, nextSubRuler: null, nextSubStartDate: null };
  }
  const seq = firdariaSequence(snapshot.dayChart, snapshot.school);
  const majorIdx = seq.findIndex((item) => item.ruler === snapshot.majorRuler);
  const majorDef = majorIdx >= 0 ? seq[majorIdx]! : { ruler: snapshot.majorRuler, years: snapshot.majorEndAge - snapshot.majorStartAge, hasSubPeriods: true };
  const curSub = subPeriod(majorDef, snapshot.majorStartAge, snapshot.subIndex - 1);
  let nextSubRuler: string | null = null;
  let nextSubStartDate: string | null = null;
  if (snapshot.subIndex < CHALDEAN_ORDER.length) {
    const nextSub = subPeriod(majorDef, snapshot.majorStartAge, snapshot.subIndex);
    nextSubRuler = nextSub.ruler;
    nextSubStartDate = fmtDate(nextSub.start);
  } else if (majorIdx >= 0) {
    const nextMajor = seq[(majorIdx + 1) % seq.length]!;
    nextSubRuler = nextMajor.hasSubPeriods ? `${nextMajor.ruler}(大限切换)` : `${nextMajor.ruler}(交点限)`;
    nextSubStartDate = majorEndDate;
  }
  return {
    majorStartDate,
    majorEndDate,
    subStartDate: fmtDate(curSub.start),
    subEndDate: fmtDate(curSub.end),
    nextSubRuler,
    nextSubStartDate,
  };
}

/** 生成指定年限内完整法达大限与7段副限时间表（含夜盘 Al-Biruni / Bonatti 南北交点位置差异）。 */
export function calculateFirdariaTimeline(
  birthUtcIso: string,
  dayChart: boolean,
  school: FirdariaSchool = DEFAULT_FIRDARIA_SCHOOL,
  maxAge = 75,
): FirdariaMajorPeriod[] {
  const birthMs = parseIsoTimestamp(birthUtcIso);
  if (!Number.isFinite(birthMs) || !Number.isFinite(maxAge) || maxAge <= 0) return [];
  const seq = firdariaSequence(dayChart, school);
  const isoAt = (age: number) => new Date(boundary(birthMs, age)).toISOString();
  const periods: FirdariaMajorPeriod[] = [];
  let cursorAge = 0;
  let seqIdx = 0;
  while (cursorAge < maxAge - 1e-9) {
    const major = seq[seqIdx % seq.length]!;
    const startAge = cursorAge;
    const endAge = cursorAge + major.years;
    const startUtcIso = isoAt(startAge);
    const endUtcIso = isoAt(endAge);
    const subPeriods: FirdariaSubPeriod[] = [];
    if (major.hasSubPeriods) {
      for (let i = 0; i < CHALDEAN_ORDER.length; i++) {
        const sub = subPeriod(major, startAge, i);
        subPeriods.push({
          ruler: sub.ruler,
          index: sub.index,
          startAge: Number(sub.start.toFixed(4)),
          endAge: Number(sub.end.toFixed(4)),
          startUtcIso: isoAt(sub.start),
          endUtcIso: isoAt(sub.end),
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
