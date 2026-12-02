import { DAY_MS as MS_PER_DAY } from '../astronomy/ephemeris';
import { normalizeDegrees as mod360, signedDegreesDifference as signedAngleDiff } from '../astronomy/circle-math';
import {
  AUTHORITY_META,
  CENTERS_META,
  CHANNELS,
  TYPE_META,
  copyChannelMeta,
  type CenterId,
  type DefinitionId,
  type ChannelMeta,
  type CrossAngleId,
  type HumanDesignTypeId,
  type InnerAuthorityId,
} from './constants';
import type { PlanetaryActivation } from '../human-design';
import {
  OUTER_START_MS, OUTER_END_MS, findOuterPlanetWindows,
} from '../astronomy/outer-planet-index';


const TROPICAL_YEAR_DAYS = 365.24219;
// Observed longitude roundoff near embedded-ephemeris stations, in degrees.
// A sampled extremum inside this noise floor does not establish a sign.
const STATION_ROUNDOFF = { saturn: 2e-13, uranus: 1.5e-12, chiron: 4e-12 };
const CAELUS_MIN_MS = OUTER_START_MS;
const CAELUS_MAX_MS = OUTER_END_MS;

export { mod360, signedAngleDiff };

function inEphemerisRange(ms: number): boolean {
  return ms >= CAELUS_MIN_MS && ms <= CAELUS_MAX_MS;
}

export function classifyChannelMembership(
  channel: ChannelMeta, firstGates: ReadonlySet<number>, secondGates: ReadonlySet<number>,
) {
  const first = channel.gates.filter((gate) => firstGates.has(gate));
  const second = channel.gates.filter((gate) => secondGates.has(gate));
  if (!channel.gates.every((gate) => firstGates.has(gate) || secondGates.has(gate))) return null;
  const fullFirst = first.length === 2, fullSecond = second.length === 2;
  const kind: 'companionship' | 'electromagnetic' | 'compromise' | 'dominance' = fullFirst && fullSecond ? 'companionship' : !fullFirst && !fullSecond ? 'electromagnetic'
    : first.length && second.length ? 'compromise' : 'dominance';
  return { first, second, kind, fullFirst };
}

export interface TransitChannelResult extends ChannelMeta {
  kind: NonNullable<ReturnType<typeof classifyChannelMembership>>['kind'] | 'pureTransit';
  natalGatesPresent: number[];
  transitGatesPresent: number[];
}

function legacyBridgedChannels(natalGates: ReadonlySet<number>, movingGates: ReadonlySet<number>) {
  return CHANNELS.flatMap((channel) => {
    const members = classifyChannelMembership(channel, natalGates, movingGates);
    if (!members || members.fullFirst) return [];
    return [{ ...copyChannelMeta(channel), kind: members.first.length ? 'electromagnetic' as const : 'pureTransit' as const,
      natalGatesPresent: members.first, transitGatesPresent: members.second }];
  });
}

type TransitDefinition = { definedCenters: CenterId[]; typeId: HumanDesignTypeId; authorityId: InnerAuthorityId };
type ActivationsAt = (utcMs: number) => PlanetaryActivation[];

const channelsForGates = (gates: ReadonlySet<number>) =>
  CHANNELS.filter((channel) => channel.gates.every((gate) => gates.has(gate)));

export function calculateTransitOverlay(
  referenceMs: number,
  gates: readonly number[],
  activationsAt: ActivationsAt,
  deriveDefinition: (channels: readonly ChannelMeta[]) => TransitDefinition,
) {
  const referenceTimeUtc = new Date(referenceMs).toISOString();
  if (!inEphemerisRange(referenceMs)) return { status: 'out_of_range' as const, referenceTimeUtc };

  const transitActivations = activationsAt(referenceMs);
  const natalGates = new Set(gates);
  const transitGates = new Set(transitActivations.map(({ gate }) => gate));
  const mergedGates = new Set([...natalGates, ...transitGates]);
  const natal = deriveDefinition(channelsForGates(natalGates));
  const merged = deriveDefinition(channelsForGates(mergedGates));
  const transitingDefinedCenters = merged.definedCenters.filter((center) => !natal.definedCenters.includes(center));
  const typeChanged = natal.typeId !== merged.typeId;
  const authorityChanged = natal.authorityId !== merged.authorityId;
  const channels = CHANNELS.flatMap((channel): TransitChannelResult[] => {
    const members = classifyChannelMembership(channel, natalGates, transitGates);
    return members ? [{ ...copyChannelMeta(channel), kind: members.kind, natalGatesPresent: members.first, transitGatesPresent: members.second }] : [];
  });
  const natalNewChannels = channels.filter(({ natalGatesPresent }) => natalGatesPresent.length < 2);

  return {
    status: 'ok' as const,
    referenceTimeUtc,
    transitActivations,
    transitGates: [...transitGates].sort((a, b) => a - b),
    mergedGates: [...mergedGates].sort((a, b) => a - b),
    electromagneticChannels: channels.filter(({ kind }) => kind === 'electromagnetic'),
    companionshipChannels: channels.filter(({ kind }) => kind === 'companionship'),
    dominanceChannels: channels.filter(({ kind }) => kind === 'dominance'),
    compromiseChannels: channels.filter(({ kind }) => kind === 'compromise'),
    pureTransitChannels: natalNewChannels.filter(({ natalGatesPresent }) => natalGatesPresent.length === 0)
      .map((channel) => ({ ...copyChannelMeta(channel), kind: 'pureTransit' as const })),
    natalNewChannels,
    natalDefinedCenters: natal.definedCenters,
    mergedDefinedCenters: merged.definedCenters,
    transitingDefinedCenters,
    natalType: natal.typeId,
    mergedType: merged.typeId,
    typeChanged,
    natalAuthority: natal.authorityId,
    mergedAuthority: merged.authorityId,
    authorityChanged,
    shiftSummary: [
      typeChanged ? `临时类型由${TYPE_META[natal.typeId].nameZh}变为${TYPE_META[merged.typeId].nameZh}` : '',
      authorityChanged ? `临时权威由${AUTHORITY_META[natal.authorityId].nameZh}变为${AUTHORITY_META[merged.authorityId].nameZh}` : '',
      transitingDefinedCenters.length ? `临时定义${transitingDefinedCenters.map((center) => CENTERS_META[center].nameZh).join('、')}` : '',
    ].filter(Boolean).join('；') || '类型、权威与中心定义保持一致',
  };
}

export type ReturnBody = 'sun' | 'saturn' | 'uranus' | 'chiron';
export type ReturnComputeStatus = 'ok' | 'partial_range' | 'out_of_range' | 'not_found';

export interface ReturnPass {
  exactTimeUtc: string;
  exactTimeMs: number;
  longitude: number;
  direction: 'direct' | 'retrograde' | 'stationary';
}

export interface PlanetaryReturnResult {
  status: ReturnComputeStatus;
  body: ReturnBody;
  targetLongitude: number | null;
  windowStartUtc: string;
  windowEndUtc: string;
  passes: ReturnPass[];
  primaryPass: ReturnPass | null;
}

type LongitudeAt = (body: ReturnBody, utcMs: number) => number;

type Sample = { time: number; difference: number };

function refineCrossing(first: Sample, last: Sample, at: (time: number) => Sample) {
  let left = first, right = last;
  let previous = left, current = right;
  for (let i = 0; right.time - left.time > 1; i++) {
    const estimate = Math.round(current.time - current.difference * (current.time - previous.time) / (current.difference - previous.difference));
    const next = estimate === current.time && i % 8 !== 7
      ? current.time + (current.time === left.time ? 1 : -1)
      : estimate > left.time && estimate < right.time && i % 8 !== 7
        ? estimate
        : Math.floor((left.time + right.time) / 2);
    const sample = at(next);
    if (sample.difference === 0) return sample;
    if (Math.sign(sample.difference) === Math.sign(left.difference)) left = sample;
    else right = sample;
    previous = current;
    current = sample;
  }
  return Math.abs(left.difference) <= Math.abs(right.difference) ? left : right;
}

function refineStation(start: number, end: number, at: (time: number) => Sample, isMaximum: boolean, seed?: number) {
  // Parabolic interpolation of the exact longitude near a station. Fall back to a
  // bracketed extremum search if the stationary point is close to a range endpoint.
  if (seed !== undefined) {
    let center = Math.round(seed);
    let refined: Sample | undefined;
    for (const radius of [7_200_000, 600_000, 30_000]) {
      if (center - radius < start || center + radius > end) break;
      const middle = at(center);
      const before = at(center - radius).difference - middle.difference;
      const after = at(center + radius).difference - middle.difference;
      const curvature = before + after;
      const shift = radius * (before - after) / (2 * curvature);
      if (!Number.isFinite(shift) || Math.abs(shift) > radius || (curvature < 0) !== isMaximum) break;
      center += Math.round(shift);
      refined = at(center);
    }
    if (refined) return refined;
  }
  let left = start, right = end;
  while (right - left > 1000) {
    const a = Math.floor((2 * left + right) / 3), b = Math.ceil((left + 2 * right) / 3);
    if ((at(a).difference < at(b).difference) === isMaximum) left = a;
    else right = b;
  }
  return at(Math.round((left + right) / 2));
}

export function findExactLongitudePasses(
  body: ReturnBody,
  targetLon: number | null,
  rawStartMs: number,
  rawEndMs: number,
  longitudeAt: LongitudeAt,
  stepDays = body === 'sun' ? 0.5 : 1,
  useOuterIndex = false,
): PlanetaryReturnResult {
  // The public return window is bounded by the generated 1900–2100 coverage.
  // The embedded VSOP and Chiron packs both cover this whole window.
  const start = Math.max(Math.ceil(rawStartMs), CAELUS_MIN_MS);
  const end = Math.min(Math.floor(rawEndMs), CAELUS_MAX_MS);
  const target = targetLon !== null && Number.isFinite(targetLon) ? mod360(targetLon) : null;
  const result: PlanetaryReturnResult = {
    body,
    targetLongitude: target,
    status: 'out_of_range',
    windowStartUtc: new Date(start <= end ? start : rawStartMs).toISOString(),
    windowEndUtc: new Date(start <= end ? end : rawEndMs).toISOString(),
    passes: [],
    primaryPass: null,
  };
  if (target === null || start > end) return result;

  const at = (time: number): Sample => ({ time, difference: signedAngleDiff(longitudeAt(body, time), target) });
  const addPass = ({ time, difference }: Sample, direction: ReturnPass['direction']) => {
    if (result.passes.at(-1)?.exactTimeMs === time) return;
    result.passes.push({ exactTimeUtc: new Date(time).toISOString(), exactTimeMs: time, longitude: mod360(target + difference), direction });
  };
  const crosses = (left: Sample, right: Sample) =>
    left.difference * right.difference < 0 && Math.abs(left.difference - right.difference) < 180;
  const scanMonotone = (left: Sample, right: Sample) => {
    const direction = right.difference >= left.difference ? 'direct' : 'retrograde';
    if (left.difference === 0) addPass(left, direction);
    if (crosses(left, right)) {
      addPass(refineCrossing(left, right, at), direction);
    }
    if (right.difference === 0) addPass(right, direction);
  };
  const scanSplit = (left: Sample, right: Sample, station: Sample) => {
    const roundoff = useOuterIndex && body !== 'sun' ? STATION_ROUNDOFF[body] : 0;
    const resolvedStationSign = Math.abs(station.difference) > roundoff;
    const hasCrossing = resolvedStationSign && (crosses(left, station) || crosses(station, right));
    if (!hasCrossing && Math.abs(station.difference) <= 2e-11) {
      addPass(station, 'stationary');
      return;
    }
    scanMonotone(left, station);
    scanMonotone(station, right);
  };

  const scanWindow = (from: number, to: number) => {
    const step = Math.max(1, Math.round(stepDays * MS_PER_DAY));
    const slope = (time: number) => signedAngleDiff(
      longitudeAt(body, Math.min(CAELUS_MAX_MS, time + 1000)),
      longitudeAt(body, Math.max(CAELUS_MIN_MS, time - 1000)),
    );
    let left = at(from);
    let leftSlope = body === 'sun' ? 1 : slope(from);
    while (left.time < to) {
      const right = at(Math.min(left.time + step, to));
      const rightSlope = body === 'sun' ? 1 : slope(right.time);
      if (leftSlope * rightSlope < 0 && Math.min(Math.abs(left.difference), Math.abs(right.difference)) < 10) {
        scanSplit(left, right, refineStation(left.time, right.time, at, leftSlope > 0));
      } else {
        scanMonotone(left, right);
      }
      left = right;
      leftSlope = rightSlope;
    }
    if (from === to) scanMonotone(left, left);
  };

  if (useOuterIndex && body !== 'sun') {
    for (const { startMs, endMs, stationSeedMs: seed, scanRequired } of findOuterPlanetWindows(body, start, end, target)) {
      if (scanRequired) {
        scanWindow(startMs, endMs);
        continue;
      }
      const left = at(startMs), right = at(endMs);
      if (seed === null) {
        scanMonotone(left, right);
        continue;
      }
      const stationStart = Math.max(CAELUS_MIN_MS, Math.floor(seed - 7_200_000));
      const stationEnd = Math.min(CAELUS_MAX_MS, Math.ceil(seed + 7_200_000));
      const isMaximum = at(stationStart).difference < at(Math.round(seed)).difference;
      const station = refineStation(Math.max(CAELUS_MIN_MS, stationStart - 7_200_000),
        Math.min(CAELUS_MAX_MS, stationEnd + 7_200_000), at, isMaximum, seed);
      if (station.time >= left.time && station.time <= right.time) scanSplit(left, right, station);
      else scanMonotone(left, right);
    }
  } else {
    scanWindow(start, end);
  }

  result.primaryPass = result.passes[0] ?? null;
  result.status = start !== Math.ceil(rawStartMs) || end !== Math.floor(rawEndMs) ? 'partial_range' : result.primaryPass ? 'ok' : 'not_found';
  return result;
}

// Saved V2 charts used the calendar-year window and this fixed sampling grid.
function findLegacyLongitudePasses(
  body: ReturnBody,
  targetLon: number | null,
  rawStartMs: number,
  rawEndMs: number,
  longitudeAt: LongitudeAt,
  stepDays = body === 'sun' ? 0.5 : 1,
): PlanetaryReturnResult {
  const start = Math.max(rawStartMs, CAELUS_MIN_MS);
  const end = Math.min(rawEndMs, CAELUS_MAX_MS);
  const target = targetLon === null ? null : mod360(targetLon);
  const result: PlanetaryReturnResult = {
    body,
    targetLongitude: target,
    status: 'out_of_range',
    windowStartUtc: new Date(start <= end ? start : rawStartMs).toISOString(),
    windowEndUtc: new Date(start <= end ? end : rawEndMs).toISOString(),
    passes: [],
    primaryPass: null,
  };
  if (target === null || start > end) return result;

  const differenceAt = (ms: number) => signedAngleDiff(longitudeAt(body, ms), target);
  const addPass = (ms: number) => {
    const exactTimeMs = Math.round(ms);
    if (result.passes.at(-1)?.exactTimeMs === exactTimeMs) return;
    const before = differenceAt(Math.max(CAELUS_MIN_MS, exactTimeMs - 3_600_000));
    const after = differenceAt(Math.min(CAELUS_MAX_MS, exactTimeMs + 3_600_000));
    result.passes.push({
      exactTimeUtc: new Date(exactTimeMs).toISOString(),
      exactTimeMs,
      longitude: mod360(longitudeAt(body, exactTimeMs)),
      direction: after >= before ? 'direct' : 'retrograde',
    });
  };

  const step = Math.max(1, Math.round(stepDays * MS_PER_DAY));
  const scanSegment = (segStart: number, segEnd: number, segStep: number) => {
    let left = segStart;
    let leftDiff = differenceAt(left);
    if (leftDiff === 0) addPass(left);
    while (left < segEnd) {
      const right = Math.min(left + segStep, segEnd);
      const rightDiff = differenceAt(right);
      const subStep = Math.round(6 * 3_600_000);
      if (segStep > subStep && Math.abs(leftDiff) < 12 && Math.abs(rightDiff) < 12 && leftDiff * rightDiff >= 0) {
        scanSegment(left, right, subStep);
      } else {
        if (rightDiff === 0) addPass(right);
        if (leftDiff * rightDiff < 0 && Math.abs(leftDiff) < 90 && Math.abs(rightDiff) < 90) {
          let low = left;
          let high = right;
          while (high - low > 1) {
            const mid = Math.floor((low + high) / 2);
            const midDiff = differenceAt(mid);
            if (midDiff === 0) {
              low = high = mid;
            } else if (Math.sign(midDiff) === Math.sign(leftDiff)) {
              low = mid;
            } else {
              high = mid;
            }
          }
          addPass(Math.abs(differenceAt(low)) <= Math.abs(differenceAt(high)) ? low : high);
        }
      }
      left = right;
      leftDiff = rightDiff;
    }
  };
  scanSegment(start, end, step);

  result.primaryPass = result.passes[0] ?? null;
  result.status = start !== rawStartMs || end !== rawEndMs ? 'partial_range' : result.primaryPass ? 'ok' : 'not_found';
  return result;
}

export function calculateLifeReturns(
  natalMs: number,
  referenceMs: number,
  gates: readonly number[],
  ephemeris: {
    longitudeAt: LongitudeAt;
    activationsAt: ActivationsAt;
    useOuterIndex?: boolean;
    findExactReturns?: (
      body: ReturnBody, target: number | null, start: number, end: number, stepDays: number, useOuterIndex?: boolean,
    ) => PlanetaryReturnResult;
  },
  natalCross: { angle: CrossAngleId; angleZh: string; personality: PlanetaryActivation[]; design: PlanetaryActivation[] },
  contract: 'current' | 'birthday-window' | 'unclipped' | 'calendar-year' = 'current',
  deriveDefinition?: (channels: readonly ChannelMeta[]) => TransitDefinition & { definitionId: DefinitionId },
) {
  const { longitudeAt, activationsAt } = ephemeris;
  const findExact = ephemeris.findExactReturns ??
    ((body, target, start, end, stepDays, useOuterIndex) =>
      findExactLongitudePasses(body, target, start, end, longitudeAt, stepDays, useOuterIndex));
  const natal = new Date(natalMs);
  const year = new Date(referenceMs).getUTCFullYear();
  // A local birth at either calendar boundary can fall outside the return
  // index in UTC. Read the unrounded natal longitude from the body's own ephemeris.
  const natalBodyLon = (body: ReturnBody) => {
    if (contract === 'calendar-year' && !inEphemerisRange(natalMs)) {
      return natalCross.personality.find((item) => item.body === body)?.lon ?? null;
    }
    try {
      const longitude = longitudeAt(body, natalMs);
      return Number.isFinite(longitude) ? longitude : null;
    } catch (error) {
      if (error instanceof RangeError) return null;
      throw error;
    }
  };
  const sunLongitude = natalBodyLon('sun');
  const calendarYear = contract === 'calendar-year';
  const clipped = contract === 'current' || contract === 'birthday-window';
  const beforeBirth = clipped && referenceMs < natalMs;
  const anniversaryAt = (birthdayYear: number) => {
    const anniversary = new Date(natalMs);
    anniversary.setUTCFullYear(birthdayYear);
    return anniversary.getTime();
  };
  const sampleReturn = (target: number | null, left: number, right: number, step: number) => calendarYear
    ? findLegacyLongitudePasses('sun', target, left, right, longitudeAt)
    : findExact('sun', target, left, right, step);
  const searchBirthday = (birthdayYear: number) => {
    const solarCenter = anniversaryAt(birthdayYear);
    const solarStart = solarCenter - 4 * MS_PER_DAY, solarEnd = solarCenter + 4 * MS_PER_DAY;
    const january = new Date(0), nextJanuary = new Date(0);
    january.setUTCFullYear(birthdayYear, 0, 1);
    nextJanuary.setUTCFullYear(birthdayYear + 1, 0, 1);
    const spansNewYear = solarStart < january.getTime() || solarEnd >= nextJanuary.getTime();
    const start = clipped ? Math.max(solarStart, natalMs + 1) : solarStart;
    const result: PlanetaryReturnResult = beforeBirth || start > solarEnd ? {
      body: 'sun', targetLongitude: sunLongitude, status: 'not_found',
      windowStartUtc: new Date(start).toISOString(),
      windowEndUtc: new Date(Math.max(start, solarEnd)).toISOString(),
      passes: [], primaryPass: null,
    } : sampleReturn(sunLongitude,
      calendarYear && spansNewYear ? january.getTime() : start,
      calendarYear && spansNewYear ? nextJanuary.getTime() - 1 : solarEnd, 8);
    const pass = calendarYear ? result.passes.reduce<ReturnPass | null>((closest, candidate) =>
      !closest || Math.abs(candidate.exactTimeMs - solarCenter) < Math.abs(closest.exactTimeMs - solarCenter) ? candidate : closest, null)
      : result.primaryPass;
    return { year: birthdayYear, result, pass };
  };
  const designFor = (pass: ReturnPass | null) => pass && sunLongitude !== null ? sampleReturn(
    sunLongitude - 88, pass.exactTimeMs - 95 * MS_PER_DAY, pass.exactTimeMs - 82 * MS_PER_DAY, 13,
  ) : null;

  let active = searchBirthday(year);
  let upcomingDesignReturn: { year: number; designReturn: PlanetaryReturnResult; personalityPass: ReturnPass } | null = null;
  if (contract === 'current' && !beforeBirth && inEphemerisRange(referenceMs)) {
    // Birthday windows can straddle January 1. Test the adjacent year only when
    // it can affect the active return or the upcoming design window.
    let upcoming = active.pass && active.pass.exactTimeMs > referenceMs ? active : null;
    if (!active.pass || upcoming) {
      active = searchBirthday(year - 1);
      if (active.pass && active.pass.exactTimeMs > referenceMs) {
        upcoming = active;
        active = searchBirthday(year - 2);
      }
    } else if (anniversaryAt(year + 1) - referenceMs <= 99 * MS_PER_DAY) {
      const candidate = searchBirthday(year + 1);
      if (candidate.pass && candidate.pass.exactTimeMs <= referenceMs) active = candidate;
      else upcoming = candidate;
    }
    if (upcoming?.pass && upcoming.pass.exactTimeMs - referenceMs <= 95 * MS_PER_DAY) {
      const designReturn = designFor(upcoming.pass);
      if (designReturn?.primaryPass && designReturn.primaryPass.exactTimeMs <= referenceMs) {
        upcomingDesignReturn = { year: upcoming.year, designReturn, personalityPass: upcoming.pass };
      }
    }
  }
  const solarPass = active.pass;
  const personalityReturn = active.result;
  const designReturn = designFor(solarPass);
  // 太阳及对冲地球的回归目标黄经恒等于本命，沿用精确闸门与爻以消除边界舍入差异。
  const returnActivations = (pass: ReturnPass | null, natalActivations: PlanetaryActivation[]) => pass
    ? activationsAt(pass.exactTimeMs).map((activation) => activation.body === 'sun' || activation.body === 'earth'
      ? natalActivations.find(({ body }) => body === activation.body)!
      : activation)
    : [];
  const personality = returnActivations(solarPass, natalCross.personality);
  const design = returnActivations(designReturn?.primaryPass ?? null, natalCross.design);
  const coreGates = solarPass ? {
    sunGate: personality.find(({ body }) => body === 'sun')!.gate,
    sunLine: personality.find(({ body }) => body === 'sun')!.line,
    earthGate: personality.find(({ body }) => body === 'earth')!.gate,
    earthLine: personality.find(({ body }) => body === 'earth')!.line,
    northNodeGate: personality.find(({ body }) => body === 'north_node')!.gate,
    southNodeGate: personality.find(({ body }) => body === 'south_node')!.gate,
  } : null;
  const solarGates = new Set([...personality, ...design].map(({ gate }) => gate));
  const natalGates = new Set(gates);
  const composite = contract === 'current' && solarPass && deriveDefinition ? (() => {
    const natal = deriveDefinition(channelsForGates(natalGates));
    const merged = deriveDefinition(channelsForGates(new Set([...natalGates, ...solarGates])));
    return {
      definedCenters: merged.definedCenters,
      newlyDefinedCenters: merged.definedCenters.filter((center) => !natal.definedCenters.includes(center)),
      type: merged.typeId, typeChanged: merged.typeId !== natal.typeId,
      authority: merged.authorityId, authorityChanged: merged.authorityId !== natal.authorityId,
      definition: merged.definitionId, definitionChanged: merged.definitionId !== natal.definitionId,
    };
  })() : null;
  const lunarNodesTheme = (['south_node', 'north_node'] as const).flatMap((node) => {
    const activation = personality.find(({ body }) => body === node);
    return activation ? [{ node, gate: activation.gate, line: activation.line }] : [];
  });
  const saturnLongitude = natalBodyLon('saturn');
  const uranusRaw = natalBodyLon('uranus');
  const uranusLongitude = uranusRaw === null ? null : mod360(uranusRaw + 180);
  const chironLongitude = natalBodyLon('chiron');
  const atAge = (age: number) => Math.round(natal.getTime() + age * TROPICAL_YEAR_DAYS * MS_PER_DAY);
  const scan = (body: ReturnBody, target: number | null, minAge: number, maxAge: number) =>
    calendarYear ? findLegacyLongitudePasses(body, target, atAge(minAge), atAge(maxAge), longitudeAt)
      : findExact(body, target, atAge(minAge), atAge(maxAge), 1, ephemeris.useOuterIndex);

  return {
    solarReturn: {
      year: active.year,
      ...(contract === 'current' ? { composite, lunarNodesTheme, upcomingDesignReturn } : {}),
      ...(beforeBirth ? { status: 'before_birth' as const } : {}),
      personalityReturn: { ...personalityReturn, primaryPass: solarPass },
      designReturn,
      personality,
      design,
      coreGates,
      newlyBridgedChannels: legacyBridgedChannels(natalGates, solarGates),
      incarnationCrossAngle: solarPass ? natalCross.angle : null,
      incarnationCrossAngleZh: solarPass ? natalCross.angleZh : null,
      annualThemeKey: coreGates ? `${coreGates.sunGate}-${coreGates.earthGate}` : null,
    },
    saturnReturns: [scan('saturn', saturnLongitude, 27.5, 31.5), scan('saturn', saturnLongitude, 57, 61)],
    uranusOpposition: scan('uranus', uranusLongitude, 38, 46),
    chironReturn: scan('chiron', chironLongitude, 48, 53),
  };
}
