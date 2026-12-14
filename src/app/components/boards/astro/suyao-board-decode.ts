import { suyaoCalendarRules } from '../../../../systems/shared/sky-rule-labels';
import { siderealBirthEvidence, siderealRelationVariants } from '../../../../systems/suyao/sidereal';
import { SUYAO_27_MANSIONS } from '../../../../systems/suyao';
import { TRADITIONAL_MANSIONS_28 } from '../../../../systems/suyao/mansions28';
import type { MethodData } from '../shared/method-types';
import { asRecord, asString, strings, type BoardComponentProps } from '../shared/types';
import { readTypedAstroBoardData } from './board-utils';

export type SuyaoData = MethodData<'suyao'>;
export type SuyaoPerson = SuyaoData['person1'];
export type SuyaoSynastry = NonNullable<SuyaoData['synastry']>;
export type SuyaoTargetDay = NonNullable<SuyaoData['targetDay']>;

function isValidTiming(timing: SuyaoData['timing']) {
  return Number.isInteger(timing?.year?.lunarYear) && Number.isInteger(timing?.month?.lunarMonth) &&
    timing.month.lunarMonth >= 1 && timing.month.lunarMonth <= 12 &&
    typeof timing.month.mansion?.fullName === 'string' && typeof timing.month.relation?.relation === 'string' &&
    typeof timing.day?.mansion?.fullName === 'string' && typeof timing.day.relation?.polarity === 'string';
}

function hasTraditionalWheel(data: SuyaoData['mansions28'], paired: boolean) {
  if (typeof data.targetDuty?.fullName !== 'string' || !TRADITIONAL_MANSIONS_28[data.targetDuty.index28] ||
      (paired && !data.person2) || (data.pair && (!data.pair.person1 || !data.pair.person2))) return false;
  return [data.person1, ...(data.person2 ? [data.person2] : [])].every((person) =>
    person?.duty && TRADITIONAL_MANSIONS_28[person.duty.index28] &&
    [person.astronomical?.sun, person.astronomical?.moon].every((point) =>
      point?.mansion && TRADITIONAL_MANSIONS_28[point.mansion.index28] && Number.isFinite(point.degreeInMansion)));
}

function readTargetDayDetails(day: SuyaoTargetDay) {
  const raw = asRecord(day);
  const partner = asRecord(raw?.partner);
  const relationSummary = (value: unknown) => asString(asRecord(value)?.directionSummary);
  return {
    date: day.date,
    weekday: day.weekday?.yaoName,
    dutyMansion: day.dutyMansion?.name28,
    specialTags: strings(raw?.specialDayTags),
    lunarRelation: day.relationToLunarNatal?.directionSummary,
    siderealRelation: day.relationToSiderealNatal?.directionSummary,
    calendarRelation: relationSummary(raw?.calendarRelationToLunarNatal),
    partnerLunarRelation: relationSummary(partner?.relationToLunarNatal),
    partnerSiderealRelation: relationSummary(partner?.relationToSiderealNatal),
  };
}

// 只使用存档中的原出生资料。旧记录若缺有效日期或宿位，不根据浏览器时区补盘。
function readClockEvidence(person: SuyaoPerson | null, input?: SuyaoData['input']['person1']) {
  if (!person?.siderealMansion || person.clockProvided !== false || !input || input.hour !== undefined
    || ![input.year, input.month, input.day].every(Number.isInteger)) return undefined;
  try {
    return siderealBirthEvidence(person, input);
  } catch {
    return undefined;
  }
}

export function decodeSuyaoBoard(props: BoardComponentProps) {
  const chart = readTypedAstroBoardData<'suyao'>(props);
  if (!chart?.person1) return undefined;
  const { person1, person2, synastry, targetDay, timing, mansions28 } = chart;
  const natalIndex = person1.lunarMansion?.index27;
  const oxMergeRule = timing?.year?.oxMergeRule;
  const cycles = timing && (oxMergeRule === 'nv' || oxMergeRule === 'dou')
    && typeof natalIndex === 'number' && SUYAO_27_MANSIONS[natalIndex] && isValidTiming(timing)
    ? { timing, natalIndex, oxMergeRule } : undefined;
  const traditional = mansions28 && hasTraditionalWheel(mansions28, Boolean(person2)) ? mansions28 : undefined;
  const first = readClockEvidence(person1, chart.input?.person1);
  const second = readClockEvidence(person2, chart.input?.person2);
  const available = (p: SuyaoPerson | null) => p?.clockProvided && Number.isInteger(p.siderealMansion?.index27)
    ? { indices: [p.siderealMansion.index27], warning: '' } : undefined;
  const a = first ?? available(person1), b = second ?? available(person2);
  const variants = a && b ? siderealRelationVariants(a, b) : '';
  const brief = (note?: string) => note?.trim().replace(/^-\s*/u, '');
  return {
    person1, person2, synastry, targetDay, cycles, traditional,
    ruleSummary: suyaoCalendarRules(person1.lunarDate?.leapMonthPolicy, person1.dutyMansion?.oxMergeRule, timing?.year?.oxMergeRule),
    clockNotes: [
      first?.warning && (person1.name || '甲方') + ' · ' + brief(first.warning),
      second?.warning && (person2?.name || '乙方') + ' · ' + brief(second.warning),
      brief(variants),
      chart.siderealTimeNotice,
    ].filter((line): line is string => Boolean(line)),
    targetDetails: targetDay ? readTargetDayDetails(targetDay) : undefined,
    referenceDate: timing?.referenceDate,
  };
}
