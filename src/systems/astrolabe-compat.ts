import { zrAt, zrRelease, type Engine, type Zodiac } from 'caelus';
import { sameJsonValue } from '../json-value';
import { matchesChinaHistoricalDstOffset } from '../reprompt/compat-runner';
import type { RuntimeContext } from '../runtime-context';
import { buildClassicalDignities, calculateStandaloneNatal, type AstrolabeSource, type renderAstrolabeIndependentData, type CompatOptions } from './astrolabe';
import { astrolabeRangeFingerprint, type AstrolabeRangeData, type AstrolabeRangeInput } from './astrolabe-range';
import { calculateAstrocartographySummary, computeLoosingOfBondTimeline, isAngularRelativeTo } from './astrology/advanced';
import { embeddedEphemeris } from './astrology/ephemeris';
import { WESTERN_SIGNS_ZH, WESTERN_PLANET_NAMES_ZH as PLANET_NAMES_ZH, TRADITIONAL_RULER_BY_SIGN } from './astrology/constants';
import { jdToUtcIso as jdToIsoUtc } from './astronomy/ephemeris';
import { DEFAULT_FIRDARIA_SCHOOL, legacyFirdariaProjection } from './astrology/firdaria';
import { wholeSignCusps } from './astrology/geometry';
import { createTimezoneOffsetReader } from './huangji/civil-time';

const SIGN_INDEX_BY_EN: Record<string, number> = {
  aries: 0, taurus: 1, gemini: 2, cancer: 3, leo: 4, virgo: 5,
  libra: 6, scorpio: 7, sagittarius: 8, capricorn: 9, aquarius: 10, pisces: 11,
};

function signIndexFromName(raw: string | undefined): number {
  if (!raw) return 0;
  return SIGN_INDEX_BY_EN[raw.toLowerCase().trim()] ?? 0;
}

export function calculateLegacyAstroZodiacalReleasing(
  natalJd: number,
  targetJd: number,
  latitude: number,
  longitude: number,
  zodiac: Zodiac = 'tropical',
  engine: Engine = embeddedEphemeris,
) {
  const spiritAt = zrAt(engine, natalJd, targetJd, latitude, longitude, 'spirit', zodiac);
  const fortuneAt = zrAt(engine, natalJd, targetJd, latitude, longitude, 'fortune', zodiac);
  const spiritSignIndex = signIndexFromName(spiritAt.lot_sign);
  const fortuneSignIndex = signIndexFromName(fortuneAt.lot_sign);

  const buildLot = (
    lot: 'spirit' | 'fortune',
    raw: typeof spiritAt,
    lotSignIndex: number,
  ) => {
    const timelineL1 = zrRelease(lotSignIndex, natalJd, 1, 90);
    const activeL1Timeline = timelineL1.find((p) => p.start <= targetJd && targetJd < p.end);

    const levelEntries = [
      { level: 1 as const, sign: raw.l1 },
      { level: 2 as const, sign: raw.l2 },
      { level: 3 as const, sign: raw.l3 },
      { level: 4 as const, sign: raw.l4 },
    ]
      .filter((item): item is { level: 1 | 2 | 3 | 4; sign: string } => Boolean(item.sign))
      .map((item) => {
        const signIndex = signIndexFromName(item.sign);
        const rulerKey = TRADITIONAL_RULER_BY_SIGN[signIndex];
        return {
          level: item.level,
          signIndex,
          signZh: WESTERN_SIGNS_ZH[signIndex],
          rulerZh: PLANET_NAMES_ZH[rulerKey] ?? rulerKey,
          isPeakFromFortune: isAngularRelativeTo(signIndex, fortuneSignIndex),
          isPeakFromSpirit: isAngularRelativeTo(signIndex, spiritSignIndex),
          ...(item.level === 1 && activeL1Timeline
            ? {
                startDate: jdToIsoUtc(activeL1Timeline.start).slice(0, 10),
                endDate: jdToIsoUtc(activeL1Timeline.end).slice(0, 10),
                isLoosingOfBond: activeL1Timeline.lb,
              }
            : {}),
        };
      });

    const loosingOfBondEvents = computeLoosingOfBondTimeline(lotSignIndex, natalJd, 90);
    const peakSummary = levelEntries
      .filter((lv) => lv.isPeakFromFortune || lv.isPeakFromSpirit)
      .map(
        (lv) =>
          `L${lv.level} ${lv.signZh}（${[
            lv.isPeakFromFortune ? '福点四正巅峰' : '',
            lv.isPeakFromSpirit ? '精神点四正活跃' : '',
          ]
            .filter(Boolean)
            .join('+')}）`,
      );

    return {
      lot,
      lotZh: lot === 'spirit' ? '精神点（Lot of Spirit · 事业行动力）' : '福点（Lot of Fortune · 境遇财帛）',
      lotSignIndex,
      lotSignZh: WESTERN_SIGNS_ZH[lotSignIndex],
      activeLevels: levelEntries,
      loosingOfBondEvents,
      peakSummary,
    };
  };

  const spirit = buildLot('spirit', spiritAt, spiritSignIndex);
  const fortune = buildLot('fortune', fortuneAt, fortuneSignIndex);

  return {
    isDayChart: spiritAt.day,
    sectZh: spiritAt.day ? ('日生盘' as const) : ('夜生盘' as const),
    spirit,
    fortune,
    summaryText:
      `${spiritAt.day ? '日生盘' : '夜生盘'}｜精神点（${spirit.lotSignZh}）当前：${spirit.activeLevels.map((l) => `L${l.level}:${l.signZh}`).join(' > ') || '超出周期'}；` +
      `福点（${fortune.lotSignZh}）当前：${fortune.activeLevels.map((l) => `L${l.level}:${l.signZh}`).join(' > ') || '超出周期'}。`,
  };
}

type IndependentData = Awaited<ReturnType<typeof calculateStandaloneNatal>>;
type Chart = AstrolabeRangeData['branches'][number]['first'];

function legacyChartFlags(chart: Partial<Chart>): CompatOptions {
  const { solarArc, solarReturn: returnFlow, profection } = chart.flow ?? {};
  const solarReturn = returnFlow?.status === 'calculated' ? returnFlow : undefined;
  const returns = Array.isArray(solarReturn?.charts) ? solarReturn.charts : [];
  const legacyTiming = (profection?.status === 'calculated' && typeof profection.summaryText === 'string' && profection.summaryText.startsWith('按回归年'))
    || (solarArc?.status === 'calculated' && Array.isArray(solarArc.points) && solarArc.points.some((point) => point && !Object.hasOwn(point, 'natalHouse')))
    || returns.some((item) => item?.utcDateTime !== solarReturn?.previousUtcDateTime && item?.utcDateTime !== solarReturn?.nextUtcDateTime);
  const legacyPolarSolarReturn = Math.abs(solarReturn?.location?.latitude ?? 0) === 90
    && returns.some((item) => item && !Object.hasOwn(item, 'axisStatus') && Array.isArray(item.houses) && item.houses.length > 0);
  const unsnapped = (cusps: unknown, angles: Array<{ id: string; longitude: number }> | undefined) => {
    const asc = Array.isArray(angles) ? angles.find((angle) => angle?.id === 'asc')?.longitude : undefined;
    // The old radian round trip can move a cusp by an ULP and into the previous sign.
    return asc !== undefined && Number.isFinite(asc) && !sameJsonValue(cusps, wholeSignCusps(asc));
  };
  const legacyWholeSign = (chart.basis?.houseSystem === 'whole_sign' && Array.isArray(chart.houses)
    && unsnapped(chart.houses.map((house) => house?.longitude), chart.angles))
    || returns.some((item) => item?.houseSystem === 'whole_sign' && unsnapped(item.houses, item.angles));
  return { legacyTiming, legacyPolarSolarReturn, legacyWholeSign };
}

export async function verifyHistoricalAstrolabe(data: unknown, source: AstrolabeSource, expected: IndependentData, context?: RuntimeContext,
  birthClock?: Pick<CompatOptions, 'legacyAsiaShanghaiDst' | 'legacyUnwrappedClock'>) {
  const saved = data as Partial<IndependentData> | null;
  if (!saved || !sameJsonValue(saved.flow?.reference, expected.flow?.reference)
    || saved.basis?.dayChart !== expected.basis.dayChart || !sameJsonValue(saved.aspects, expected.aspects, 1e-9)) return;
  const savedAcg = saved.flow?.astrocartography;
  const savedBodyLines = savedAcg?.status === 'calculated' ? savedAcg.bodyLines : undefined;
  if (Array.isArray(savedBodyLines) && savedBodyLines.some((line) => !line || typeof line !== 'object' || Array.isArray(line))) return;
  const hasClassicalDignities = Boolean(saved && Object.hasOwn(saved, 'classicalDignities'));
  const periodInput = (candidate: IndependentData) => ({
    cusps: candidate.houses.map(({ longitude }) => longitude),
    points: [...candidate.points, ...candidate.derived, ...candidate.angles].map(({ id, longitude }) => [id, longitude]),
  });
  const matchesSnapshot = async (candidate: IndependentData, deferredPeriod = false) => {
    const savedFirdaria = saved?.flow?.firdaria;
    const firdaria = candidate.flow?.firdaria;
    const legacyFirdaria = savedFirdaria && !Object.hasOwn(savedFirdaria, 'school') &&
      firdaria?.school === DEFAULT_FIRDARIA_SCHOOL
      ? legacyFirdariaProjection(firdaria, savedFirdaria) : firdaria;
    const expectedZr = candidate.flow?.zodiacalReleasing;
    const savedZr = saved?.flow?.zodiacalReleasing as { status?: string; spirit?: { activeLevels?: Array<Record<string, unknown>> } } | null | undefined;
    const usesLegacyZr = !hasClassicalDignities
      && savedZr?.status === 'calculated'
      && expectedZr?.status === 'calculated'
      && Array.isArray(savedZr.spirit?.activeLevels)
      && savedZr.spirit.activeLevels.every((level) => level && typeof level === 'object' && !Object.hasOwn(level, 'startJd'));
    const referenceJd = candidate.flow ? Date.parse(candidate.flow.reference.utcDateTime) / 86_400_000 + 2_440_587.5 : undefined;
    const legacyZodiacalReleasing = usesLegacyZr && referenceJd !== undefined
      ? {
          status: 'calculated' as const,
          ...calculateLegacyAstroZodiacalReleasing(
            candidate.basis.julianDay,
            referenceJd,
            source.birth.latitude,
            source.birth.longitude,
            'tropical',
            embeddedEphemeris,
          ),
        }
      : expectedZr;
    const expectedAcg = candidate.flow?.astrocartography;
    const usesLegacyAcg = !hasClassicalDignities
      && expectedAcg?.status === 'calculated'
      && Array.isArray(savedBodyLines)
      && savedBodyLines.some((line) =>
        (line.ascBandLonRange && !Object.hasOwn(line.ascBandLonRange, 'crossesAntimeridian'))
        || (line.dscBandLonRange && !Object.hasOwn(line.dscBandLonRange, 'crossesAntimeridian')));
    const legacyAstrocartography = usesLegacyAcg
      ? {
          status: 'calculated' as const,
          ...calculateAstrocartographySummary(candidate.basis.julianDay, undefined, embeddedEphemeris, true),
        }
      : expectedAcg;
    const allowsLegacyMissingFirdaria = Boolean(
      !hasClassicalDignities
      && saved?.flow
      && !Object.hasOwn(saved.flow, 'firdaria')
      && !source.flow?.techniques?.includes('firdaria')
      && !source.flow?.firdariaSchool,
    );
    const legacyDefaultFlowSelected =
      allowsLegacyMissingFirdaria && !source.flow?.techniques
        ? [...(await import('./astrolabe-flow')).LEGACY_DEFAULT_FLOW_TECHNIQUES]
        : undefined;
    const comparable = {
      ...candidate,
      classicalDignities: hasClassicalDignities ? candidate.classicalDignities : undefined,
      flow: candidate.flow && {
        ...candidate.flow,
        ...(legacyDefaultFlowSelected ? { selected: legacyDefaultFlowSelected } : {}),
        firdaria: allowsLegacyMissingFirdaria ? undefined : legacyFirdaria,
        zodiacalReleasing: legacyZodiacalReleasing,
        astrocartography: legacyAstrocartography,
      },
    };
    const matches = (value: typeof comparable) => sameJsonValue(data, value, 1e-9)
      || (hasClassicalDignities && sameJsonValue(data, { ...value, classicalDignities: buildClassicalDignities(candidate, true) }, 1e-9));
    const period = source.flow?.period;
    if (!matches(comparable) || deferredPeriod) {
      // Verify all other facts before running either period scanner for a replay.
      if (!period || !comparable.flow || !saved.flow?.period
        || !matches({ ...comparable, flow: { ...comparable.flow, period: saved.flow.period } })) return null;
      if (deferredPeriod) {
        comparable.flow.period = sameJsonValue(periodInput(candidate), periodInput(expected))
          ? expected.flow!.period
          : (await import('./astrolabe-period')).scanAstrolabePeriod(period, source.birth, candidate);
      }
      if (!matches(comparable)) {
        if (hasClassicalDignities) return null;
        comparable.flow.period = (await import('./astrolabe-period')).scanLegacyAstrolabePeriod(period, source.birth, candidate);
        if (!matches(comparable)) return null;
      }
    }
    // Restore canonical classicalDignities and firdaria formatting when only metadata fields were absent in older snapshots.
    return {
      ...comparable,
      classicalDignities: candidate.classicalDignities,
      flow: comparable.flow && {
        ...comparable.flow,
        firdaria: allowsLegacyMissingFirdaria ? undefined : firdaria,
      },
    } as Parameters<typeof renderAstrolabeIndependentData>[0];
  };
  const projected = await matchesSnapshot(expected);
  if (projected) return projected;
  const flags = legacyChartFlags(saved);
  const variants: CompatOptions[] = Object.values(flags).some(Boolean) ? [flags] : [];
  if (!hasClassicalDignities && !Object.hasOwn(saved, 'rawMeridian') && (
    // The axes may already coincide with the house cusps even if the old chart lacks meridian metadata.
    expected.rawMeridian !== undefined
    || !sameJsonValue(saved.angles, expected.angles, 1e-9) || !sameJsonValue(saved.houses, expected.houses, 1e-9)
    || !sameJsonValue(saved.points, expected.points, 1e-9) || !sameJsonValue(saved.derived, expected.derived, 1e-9)
    || !sameJsonValue(saved.flow?.transit, expected.flow?.transit, 1e-9)
    || (!flags.legacyPolarSolarReturn && !sameJsonValue(saved.flow?.solarReturn, expected.flow?.solarReturn, 1e-9))
  )) {
    variants.push({ ...flags, legacyWholeSign: false, legacyGeometry: true });
  }
  const deferredPeriod = Boolean(source.flow?.period);
  const replaySource = deferredPeriod ? { ...source, flow: { ...source.flow!, period: undefined } } : source;
  for (const compat of variants) {
    const candidate = await calculateStandaloneNatal(replaySource, context, { ...compat, ...birthClock });
    const match = await matchesSnapshot(deferredPeriod && candidate.flow && expected.flow
      ? { ...candidate, input: expected.input, flow: { ...candidate.flow, limitations: expected.flow.limitations } }
      : candidate, deferredPeriod);
    if (match) return compat.legacyPolarSolarReturn ? expected : match;
  }
}

export async function verifyHistoricalAstrolabeRange(
  data: unknown,
  input: AstrolabeRangeInput,
  expected: AstrolabeRangeData,
  buildExpected: (compat: Omit<CompatOptions, 'legacyGeometry'>) => Promise<AstrolabeRangeData>,
) {
  const saved = data as Partial<AstrolabeRangeData> | undefined;
  if (!Array.isArray(saved?.branches) || !saved.branches.length) return;
  const { startUtc, startIndex, endIndex } = expected.range;
  const start = Date.parse(startUtc);
  const offsetAt = input.birth.timeZoneId ? createTimezoneOffsetReader(input.birth.timeZoneId) : () => input.birth.timezone!;
  let nextIndex = startIndex, legacyAsiaShanghaiDst = false, legacyFlow: boolean | undefined;
  const flags: CompatOptions = {};
  for (const branch of saved.branches) {
    if (!branch || branch.startIndex !== nextIndex || !Number.isSafeInteger(branch.endIndex)
      || branch.endIndex <= nextIndex || branch.endIndex > endIndex) return;
    for (const [chart, index] of [[branch.first, branch.startIndex], [branch.last, branch.endIndex - 1]] as const) {
      const timestamp = start + index * 1000;
      if (chart?.basis?.utcDateTime !== new Date(timestamp).toISOString()
        || !sameJsonValue(chart.basis.julianDay, timestamp / 86_400_000 + 2_440_587.5, 1e-9)
        || !sameJsonValue(chart.basis.coordinates, expected.branches[0].first.basis.coordinates, 1e-9)
        || !sameJsonValue(chart.flow?.reference, expected.branches[0].first.flow?.reference)) return;
      const offset = offsetAt(timestamp);
      const historicalDst = matchesChinaHistoricalDstOffset(input.birth.timeZoneId, 8, offset);
      if (chart.basis.timezone !== offset && !(historicalDst && chart.basis.timezone === 8)) return;
      legacyAsiaShanghaiDst ||= historicalDst && chart.basis.timezone === 9;
      const chartFlags = legacyChartFlags(chart);
      flags.legacyTiming ||= chartFlags.legacyTiming;
      flags.legacyWholeSign ||= chartFlags.legacyWholeSign;
      flags.legacyPolarSolarReturn ||= chartFlags.legacyPolarSolarReturn;
    }
    // The archived fingerprint omits the Firdaria slot even for an explicit technique list.
    try {
      const fingerprint = JSON.parse(branch.fingerprint);
      const usesLegacyFlow = Boolean(fingerprint?.flow && !Object.hasOwn(fingerprint.flow, 'firdaria'));
      if ((legacyFlow !== undefined && usesLegacyFlow !== legacyFlow)
        || !sameJsonValue(fingerprint, JSON.parse(astrolabeRangeFingerprint(branch.first, usesLegacyFlow)), 1e-9)) return;
      legacyFlow = usesLegacyFlow;
    } catch {
      return;
    }
    nextIndex = branch.endIndex;
  }
  if (nextIndex !== endIndex) return;
  if (!legacyAsiaShanghaiDst && !legacyFlow && !Object.values(flags).some(Boolean)) return;
  const candidate = await buildExpected({ ...flags, legacyFlow, legacyAsiaShanghaiDst });
  if (sameJsonValue(data, candidate, 1e-9)) return flags.legacyPolarSolarReturn ? expected : candidate;
}
