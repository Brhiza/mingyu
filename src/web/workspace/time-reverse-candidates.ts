import { EARTHLY_BRANCHES } from '../../systems/shared/ganzhi-constants';
import { BIRTH_TIME_OPTIONS, type PersonalCase, type TimeReverseBirthRange } from './case-codec';
import { candidateMidpointTimestamp, resolveTimeReverseMidpoint } from './case-birth-validation';
import { LunarDay } from 'tyme4ts';
import { validateCivilDate } from '../../systems/shared/fixed-offset-time';
import type { calculateUnknownBaziTime } from '../../systems/bazi/unknown-time';
import type { calculateZiweiCandidateData } from '../../systems/ziwei';
import { applyGlobalRulesToPayload, loadGlobalRules } from '../web-settings';
import { runCalculateInBackground } from '../../workers/calc-runner';
import { type TimeReverseTarget } from './time-reverse-target';
import { resolveTimeReverseKnownPlace, type TimeReverseKnownInfo } from './time-reverse-draft';

export interface TimeReverseCandidateItem extends TimeReverseTarget {
  birthRange: TimeReverseBirthRange;
  civilOffset: number;
  shichenIndex: number;
  shichenLabel: string;
  timeWindow: string;
  pillarsText: string;
  hourPillar: string;
  baziNote: string;
  ziweiNote: string;
}

export function buildTimeReverseCandidatePatch(candidate: TimeReverseCandidateItem): Partial<PersonalCase> {
  const { birthRange, shichenIndex } = candidate;
  const local = resolveTimeReverseMidpoint(birthRange);
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    calendar: 'solar',
    isLeapMonth: false,
    year: String(local.year),
    month: String(local.month),
    day: String(local.day),
    birthHour: pad(local.hour),
    birthMinute: pad(local.minute),
    birthSecond: pad(local.second),
    birthTimeKind: 'candidate-midpoint',
    timeIndex: shichenIndex,
    timezone: local.timezone,
    timeZoneId: birthRange.timeZoneId,
    useTrueSolarTime: birthRange.timeStandard === 'true-solar',
    timeReverseBirthRange: birthRange,
  };
}

export interface TimeReverseCandidatesResult extends TimeReverseTarget {
  solarDate: string;
  calendarNote: string;
  candidates: TimeReverseCandidateItem[];
  known?: TimeReverseKnownInfo;
  error?: string;
}

function readKnownDate({ year, month, day }: TimeReverseKnownInfo) {
  return { year: Number(year.trim()), month: Number(month.trim()), day: Number(day.trim()) };
}

export function hasValidBirthDateForCandidates(known: TimeReverseKnownInfo): boolean {
  const { year, month, day } = readKnownDate(known);
  if (![year, month, day].every(Number.isInteger) || year < 1900 || year > 2100 ||
      month < 1 || month > 12 || day < 1 || day > 31) return false;
  try {
    if (known.calendar === 'lunar') LunarDay.fromYmd(year, known.isLeapMonth ? -month : month, day).getSolarDay();
    else validateCivilDate({ year, month, day });
    return true;
  } catch {
    return false;
  }
}

type BaziCandidates = Awaited<ReturnType<typeof calculateUnknownBaziTime>>;
type ZiweiCandidate = Pick<BaziCandidates['segments'][number], 'startTimestamp' | 'endTimestamp'> & {
  chart: Awaited<ReturnType<typeof calculateZiweiCandidateData>>;
};

function formatHm(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export async function computeTimeReverseCandidates(
  input: TimeReverseKnownInfo,
  signal?: AbortSignal,
): Promise<TimeReverseCandidatesResult | null> {
  signal?.throwIfAborted();
  if (!hasValidBirthDateForCandidates(input)) return null;
  const known = await resolveTimeReverseKnownPlace(input);
  signal?.throwIfAborted();
  const { targetCaseId, targetCaseUpdatedAt } = known;
  const target = { targetCaseId, targetCaseUpdatedAt };

  const { year, month, day } = readKnownDate(known);
  const hasPlaceCoords = typeof known.longitude === 'number' && Number.isFinite(known.longitude);
  const zone = known.timeZoneId ? { timeZoneId: known.timeZoneId } : { timezone: known.timezone ?? 8 };
  const timeBasis = known.useTrueSolarTime !== false && hasPlaceCoords
    ? { timeStandard: 'true-solar' as const, longitude: known.longitude }
    : { timeStandard: 'civil' as const };
  const rules = loadGlobalRules();
  const baseBirth: Record<string, unknown> = {
    year,
    month,
    day,
    calendar: known.calendar,
    ...(known.calendar === 'lunar' ? { leapMonth: known.isLeapMonth } : {}),
    clock: { kind: 'unknown' },
    ...zone,
    ...timeBasis,
  };

  const calculate = (method: 'bazi' | 'ziwei', gender: TimeReverseKnownInfo['gender']) => {
    const payload = applyGlobalRulesToPayload(method, {
      birth: baseBirth,
      ...(gender ? { gender } : {}),
      question: '未知时辰候选对照',
    }, false, rules);
    return runCalculateInBackground(method, payload, { promptGuidance: rules.prompt, signal });
  };

  try {
    const baziRes = await calculate('bazi', known.gender) as { data?: { unknown?: BaziCandidates } };
    const { segments = [], source } = baziRes.data?.unknown ?? {};
    signal?.throwIfAborted();
    if (!segments.length) return null;

    let ziweiCandidates: ZiweiCandidate[] = [];
    try {
      const ziweiRes = await calculate('ziwei', known.gender || 'male') as {
        data?: { unknown?: { candidates?: ZiweiCandidate[] } };
      };
      ziweiCandidates = ziweiRes.data?.unknown?.candidates ?? [];
    } catch {
      // A failed 紫微 calculation still leaves the 八字 candidates available.
    }
    signal?.throwIfAborted();

    const candidates: TimeReverseCandidateItem[] = segments.map((seg) => {
      const branchIndex = EARTHLY_BRANCHES.findIndex((branch) => branch === seg.pillars.hour.ganZhi[1]);
      const shichenIdx = branchIndex === 0 && seg.localStart.hour >= 12 ? 12 : Math.max(0, branchIndex);
      const optionMeta = BIRTH_TIME_OPTIONS[shichenIdx];
      const offsetHours = typeof seg.timezone === 'number' ? seg.timezone : 8;
      const endLocal = new Date(seg.endTimestamp - 1000 + offsetHours * 3600_000);
      const start = formatHm(seg.localStart.hour, seg.localStart.minute);
      const timeWindow = optionMeta ? `${start}–${formatHm(endLocal.getUTCHours(), endLocal.getUTCMinutes())}` : start;
      const { pillars } = seg;
      const pillarsText = [pillars.year, pillars.month, pillars.day, pillars.hour].map(({ ganZhi }) => ganZhi).join(' ');
      const fav = seg.usefulGod?.favorableWuxing?.join('、') || '待判';
      const unfav = seg.usefulGod?.unfavorableWuxing?.join('、') || '待判';
      const baziNote = `旺衰${seg.strength?.status ?? '待核'} · ${seg.ordinaryPattern?.candidate ?? '格局待核'} · 喜${fav}/忌${unfav}`;

      const middle = candidateMidpointTimestamp(seg.startTimestamp, seg.endTimestamp);
      const matchedZw = ziweiCandidates.find((z) => z.startTimestamp <= middle && middle < z.endTimestamp);
      let ziweiNote = '';
      if (matchedZw) {
        const natal = matchedZw.chart.natal;
        const ming = natal.palaces.find((p) => p.name === '命宫');
        const opposite = ming ? natal.palaces[(ming.index + 6) % 12] : undefined;
        const formatStars = (stars: Array<{ name: string; mutagen?: string }>) =>
          stars.map((s) => `${s.name}${s.mutagen ? `化${s.mutagen}` : ''}`).join('、');
        const mingStars = ming?.majorStars.length
          ? formatStars(ming.majorStars)
          : opposite?.majorStars.length
            ? `空宫(借${formatStars(opposite.majorStars)})`
            : '无主星';
        ziweiNote = `命宫${natal.soulBranch}[${mingStars}] · 身宫${natal.bodyBranch} · ${natal.fiveElementsClass}`;
      }

      return {
        ...target,
        birthRange: {
          startTimestamp: seg.startTimestamp,
          endTimestamp: seg.endTimestamp,
          endExclusive: true,
          ...zone,
          ...timeBasis,
        },
        civilOffset: offsetHours,
        shichenIndex: shichenIdx,
        shichenLabel: branchIndex === 0 && timeBasis.timeStandard === 'true-solar' ? '子时' : optionMeta?.label ?? `时辰${shichenIdx}`,
        timeWindow,
        pillarsText,
        hourPillar: seg.pillars.hour.ganZhi,
        baziNote,
        ziweiNote,
      };
    });

    const dateLabel = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const calendarLabel = known.calendar === 'lunar' ? `农历${known.isLeapMonth ? '闰' : ''}${month}月${day}日` : `公历 ${dateLabel}`;
    const basisLabel = hasPlaceCoords ? `（按出生地 ${known.birthPlace || ''} 经度校正真太阳时）` : '（按民用钟表时间）';
    return { ...target, solarDate: source?.solarDate ?? dateLabel, calendarNote: calendarLabel + basisLabel, candidates, known };
  } catch (err) {
    signal?.throwIfAborted();
    return {
      ...target, solarDate: '', calendarNote: '', candidates: [],
      error: err instanceof Error ? err.message : '未能生成候选对照表',
    };
  }
}
