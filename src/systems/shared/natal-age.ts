import { chinaDstCivilOffsetAt } from '../birth-time';
import { civilYmdFromIso, computeExactAge, resolveIsMinor, type PartialBirthYmd } from '../minor-guard';
import { civilDateAtReference, formatCivilDate, parseIsoTimestamp, type CivilDateParts, type CivilTimeZoneInput } from './civil-time';

export { ageToSolarYearSpan, normalizeAgeSystem, type AgeCountingSystem, type AgeSolarYearSpan } from './age-normalize';

type BirthZone = CivilTimeZoneInput & { applyChinaDst?: boolean };

/** 周岁始终取出生地民用日期。排盘日、交节年和出生时偏移不能替代当地生日或参考日。 */
export function natalCivilDay(instant: string | number, zone: BirthZone): CivilDateParts {
  const timestamp = typeof instant === 'number' ? instant : parseIsoTimestamp(instant);
  const timezone = zone.applyChinaDst ? chinaDstCivilOffsetAt(timestamp) : zone.timezone;
  return civilDateAtReference(new Date(timestamp), { timeZoneId: zone.timeZoneId, timezone }, 8);
}

// A single instant can fall on opposite sides of the two participants' birthdays.
// Use each civil clock separately, keeping date-only references as supplied.
export function resolveNatalMinor(
  births: readonly ((PartialBirthYmd & BirthZone) | undefined)[],
  instant: string | undefined,
  question?: string,
) {
  const known = births.filter((b): b is PartialBirthYmd & BirthZone => !!b && Number.isFinite(b.year));
  if (!known.length) return resolveIsMinor({ question });
  const timestamp = instant && /[T ]/.test(instant) ? parseIsoTimestamp(instant) : NaN;
  return known.some(birth => {
    const ref = Number.isFinite(timestamp) ? natalCivilDay(timestamp, birth) : civilYmdFromIso(instant, true);
    return resolveIsMinor({ birth, ref, question });
  });
}

type CandidateSpan = { startTimestamp: number; endTimestamp: number };

export function candidateAge(segments: readonly CandidateSpan[], zone: BirthZone, ref: CivilDateParts | undefined, question = '') {
  // 跨午夜回拨可能使整个区间的首尾同日，中间一段属于次日。候选已按偏移切段。
  const dates = new Map<string, CivilDateParts>();
  const spans = zone.timeZoneId || zone.applyChinaDst ? segments
    : segments.length ? [{ startTimestamp: segments[0]!.startTimestamp, endTimestamp: segments.at(-1)!.endTimestamp }] : [];
  for (const segment of spans) {
    for (const ts of [segment.startTimestamp, segment.endTimestamp - 1000]) {
      const day = natalCivilDay(ts, zone);
      dates.set(formatCivilDate(day), day);
    }
  }
  const candidates = [...dates.values()].map(day => natalAge(day, ref, question));
  const ages = candidates.flatMap(c => c.age === null ? [] : [c.age]);
  const first = candidates[0];
  return {
    age: first && candidates.every(c => c.age === first.age) ? first.age : null,
    youngest: ages.length ? Math.min(...ages) : null,
    isMinor: candidates.some(c => c.isMinor), date: first?.date ?? '', first,
  };
}

export function natalPromptFacts(instant: string | number | undefined, zone: BirthZone | undefined, birthInstant?: string | number, candidates?: readonly CandidateSpan[]) {
  const timestamp = typeof instant === 'number' ? instant : parseIsoTimestamp(instant ?? '');
  if (!Number.isFinite(timestamp) || !zone) return {};
  const referenceDay = natalCivilDay(timestamp, zone);
  // 提示模板按年龄分层保护，以候选中最小周岁取档。正文只在各候选年龄一致时显示周岁。
  if (candidates?.length) return { referenceDay, subjectAge: candidateAge(candidates, zone, referenceDay).youngest };
  if (birthInstant === undefined) return { referenceDay };
  const age = computeExactAge(natalCivilDay(birthInstant, zone), referenceDay);
  return { referenceDay, subjectAge: age >= 0 ? age : null };
}

export function natalAge(birth: CivilDateParts, ref: CivilDateParts | undefined, question = '') {
  const elapsed = ref && computeExactAge(birth, ref);
  const age = elapsed !== undefined && elapsed >= 0 ? elapsed : null;
  const isMinor = resolveIsMinor({ birth, ref, question });
  const date = ref ? formatCivilDate(ref) : '';
  // 只有实际计算了运限的引擎才提供虚岁。禁止用周岁加一或公历年份差猜测。
  const anchor = (nominalAge?: number, rule?: string) => {
    if (!date) return '';
    const ageText = age !== null && nominalAge !== undefined
      ? `（${age}周岁/虚岁${nominalAge}岁）${rule ? `·${rule}换岁` : ''}`
      : isMinor ? '（未成年）' : '';
    return `；基准${date}${ageText}`;
  };
  return { age, isMinor, date, anchor };
}

/** 同一基准日合并相同虚岁。若流派年界不同或只计算了一盘，标出具体来源。 */
export function pairedAgeAnchor(date: string, isMinor: boolean, age: number | null, bazi?: number, ziwei?: number) {
  if (!date) return '';
  const nominal = bazi !== undefined && bazi === ziwei ? `虚岁${bazi}岁`
    : [bazi !== undefined && `八字虚岁${bazi}岁`, ziwei !== undefined && `紫微虚岁${ziwei}岁`].filter(Boolean).join('/');
  const ages = age !== null && nominal ? `（${age}周岁/${nominal}）` : '';
  return `；基准${date}${ages}${isMinor ? '·未成年' : ''}`;
}
