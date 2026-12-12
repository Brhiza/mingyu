import { SUYAO_27_MANSIONS, type SuyaoOxMergeRule } from '../../../../systems/suyao';
import { TRADITIONAL_MANSIONS_28 } from '../../../../systems/suyao/mansions28';
import type { MethodData } from '../shared/method-types';
import { asRecord, asString, strings, type BoardComponentProps } from '../shared/types';
import { readTypedAstroBoardData } from './board-utils';

export type SuyaoData = MethodData<'suyao'>;
export type SuyaoPerson = SuyaoData['person1'];
export type SuyaoSynastry = NonNullable<SuyaoData['synastry']>;
export type SuyaoTargetDay = NonNullable<SuyaoData['targetDay']>;
type SuyaoChartCompat = SuyaoData & { options?: { oxMergeRule?: SuyaoOxMergeRule }; input?: { options?: { oxMergeRule?: SuyaoOxMergeRule } } };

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

export function decodeSuyaoBoard(props: BoardComponentProps) {
  const chart = readTypedAstroBoardData<'suyao'>(props) as SuyaoChartCompat | undefined;
  if (!chart?.person1) return undefined;
  const { person1, person2, synastry, targetDay, timing, mansions28 } = chart;
  const natalIndex = person1.lunarMansion?.index27;
  const oxMergeRule = timing?.year?.oxMergeRule ?? chart.options?.oxMergeRule ?? chart.input?.options?.oxMergeRule;
  const cycles = timing && typeof natalIndex === 'number' && SUYAO_27_MANSIONS[natalIndex] && isValidTiming(timing)
    ? { timing, natalIndex, oxMergeRule: oxMergeRule === 'nv' ? 'nv' as const : 'dou' as const } : undefined;
  const traditional = mansions28 && hasTraditionalWheel(mansions28, Boolean(person2)) ? mansions28 : undefined;
  return {
    person1, person2, synastry, targetDay, cycles, traditional,
    targetDetails: targetDay ? readTargetDayDetails(targetDay) : undefined,
    referenceDate: timing?.referenceDate,
  };
}
