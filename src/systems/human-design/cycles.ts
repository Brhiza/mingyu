import { indexBy } from '../shared/declarative';
import reference from './data/cycles.json';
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
import { OUTER_START_MS, OUTER_END_MS, findOuterPlanetWindows } from '../astronomy/outer-planet-index';

const TROPICAL_YEAR_DAYS = 365.24219;
// Observed longitude roundoff near embedded-ephemeris stations, in degrees.
// A sampled extremum inside this noise floor does not establish a sign.
const STATION_ROUNDOFF = reference.stationRoundoff;

export { mod360, signedAngleDiff };

function inEphemerisRange(ms: number): boolean {
  return ms >= OUTER_START_MS && ms <= OUTER_END_MS;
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

function bridgedChannels(natalGates: ReadonlySet<number>, movingGates: ReadonlySet<number>) {
  return CHANNELS.flatMap((channel) => {
    const members = classifyChannelMembership(channel, natalGates, movingGates);
    if (!members || members.fullFirst) return [];
    return [{ ...copyChannelMeta(channel), kind: members.first.length ? members.kind : 'pureTransit' as const,
      natalGatesPresent: members.first, transitGatesPresent: members.second }];
  });
}

type TransitDefinition = { definedCenters: CenterId[]; typeId: HumanDesignTypeId; authorityId: InnerAuthorityId };
type ActivationsAt = (utcMs: number) => PlanetaryActivation[];
const channelsForGates = (gates: ReadonlySet<number>) =>
  CHANNELS.filter((channel) => channel.gates.every((gate) => gates.has(gate)));

function compareDefinitions<T extends TransitDefinition>(natalGates: ReadonlySet<number>, mergedGates: ReadonlySet<number>,
  derive: (channels: readonly ChannelMeta[]) => T) {
  const natal = derive(channelsForGates(natalGates)), merged = derive(channelsForGates(mergedGates));
  return {
    natal, merged, typeChanged: natal.typeId !== merged.typeId, authorityChanged: natal.authorityId !== merged.authorityId,
    newlyDefinedCenters: merged.definedCenters.filter((center) => !natal.definedCenters.includes(center)),
  };
}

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
  const { natal, merged, typeChanged, authorityChanged, newlyDefinedCenters: transitingDefinedCenters } =
    compareDefinitions(natalGates, mergedGates, deriveDefinition);
  const channels = CHANNELS.flatMap((channel): TransitChannelResult[] => {
    const members = classifyChannelMembership(channel, natalGates, transitGates);
    return members ? [{ ...copyChannelMeta(channel), kind: members.kind, natalGatesPresent: members.first, transitGatesPresent: members.second }] : [];
  });
  const natalNewChannels = channels.filter(({ natalGatesPresent }) => natalGatesPresent.length < 2);
  const byKind = (expected: TransitChannelResult['kind']) => channels.filter(({ kind }) => kind === expected);

  return {
    status: 'ok' as const,
    referenceTimeUtc,
    transitActivations,
    transitGates: [...transitGates].sort((a, b) => a - b),
    mergedGates: [...mergedGates].sort((a, b) => a - b),
    electromagneticChannels: byKind('electromagnetic'),
    companionshipChannels: byKind('companionship'),
    dominanceChannels: byKind('dominance'),
    compromiseChannels: byKind('compromise'),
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
  const start = Math.max(Math.ceil(rawStartMs), OUTER_START_MS);
  const end = Math.min(Math.floor(rawEndMs), OUTER_END_MS);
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
      longitudeAt(body, Math.min(OUTER_END_MS, time + 1000)),
      longitudeAt(body, Math.max(OUTER_START_MS, time - 1000)),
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
      const stationStart = Math.max(OUTER_START_MS, Math.floor(seed - 7_200_000));
      const stationEnd = Math.min(OUTER_END_MS, Math.ceil(seed + 7_200_000));
      const isMaximum = at(stationStart).difference < at(Math.round(seed)).difference;
      const station = refineStation(Math.max(OUTER_START_MS, stationStart - 7_200_000),
        Math.min(OUTER_END_MS, stationEnd + 7_200_000), at, isMaximum, seed);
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
    try {
      const longitude = longitudeAt(body, natalMs);
      return Number.isFinite(longitude) ? longitude : null;
    } catch (error) {
      if (error instanceof RangeError) return null;
      throw error;
    }
  };
  const sunLongitude = natalBodyLon('sun'), beforeBirth = referenceMs < natalMs;
  const anniversaryAt = (year: number) => new Date(natalMs).setUTCFullYear(year);
  const searchBirthday = (year: number) => {
    const center = anniversaryAt(year);
    const end = center + 4 * MS_PER_DAY, start = Math.max(center - 4 * MS_PER_DAY, natalMs + 1);
    const result: PlanetaryReturnResult = beforeBirth || start > end ? {
      body: 'sun', targetLongitude: sunLongitude, status: 'not_found',
      windowStartUtc: new Date(start).toISOString(), windowEndUtc: new Date(Math.max(start, end)).toISOString(),
      passes: [], primaryPass: null,
    } : findExact('sun', sunLongitude, start, end, 8);
    return { year, result, pass: result.primaryPass };
  };
  const designFor = (pass: ReturnPass | null) => pass && sunLongitude !== null ? findExact(
    'sun', sunLongitude - 88, pass.exactTimeMs - 95 * MS_PER_DAY, pass.exactTimeMs - 82 * MS_PER_DAY, 13,
  ) : null;

  const natalYear = natal.getUTCFullYear();
  let active = searchBirthday(Math.max(year, natalYear + 1));
  let beforeFirstReturn = false;
  let upcomingDesignReturn: { year: number; designReturn: PlanetaryReturnResult; personalityPass: ReturnPass } | null = null;
  if (!beforeBirth && inEphemerisRange(referenceMs)) {
    // Birthday windows can straddle January 1. Test the adjacent year only when
    // it can affect the active return or the upcoming design window, and never
    // step back to or before natalYear (the 0th birthday is birth itself).
    if (year <= natalYear) {
      beforeFirstReturn = !active.pass || active.pass.exactTimeMs > referenceMs;
      const upcoming = beforeFirstReturn ? active : null;
      if (beforeFirstReturn) {
        active = {
          year: natalYear + 1,
          result: {
            body: 'sun', targetLongitude: sunLongitude, status: 'not_found',
            windowStartUtc: active.result.windowStartUtc, windowEndUtc: active.result.windowEndUtc,
            passes: [], primaryPass: null,
          },
          pass: null,
        };
      }
      if (upcoming?.pass && upcoming.pass.exactTimeMs - referenceMs <= 95 * MS_PER_DAY) {
        const designReturn = designFor(upcoming.pass);
        if (designReturn?.primaryPass && designReturn.primaryPass.exactTimeMs <= referenceMs) {
          upcomingDesignReturn = { year: upcoming.year, designReturn, personalityPass: upcoming.pass };
        }
      }
    } else {
      let upcoming = active.pass && active.pass.exactTimeMs > referenceMs ? active : null;
      if (!active.pass || upcoming) {
        if (year - 1 > natalYear) {
          active = searchBirthday(year - 1);
          if (active.pass && active.pass.exactTimeMs > referenceMs) {
            upcoming = active;
            if (year - 2 > natalYear) {
              active = searchBirthday(year - 2);
            } else {
              beforeFirstReturn = true;
              active = {
                year: natalYear + 1,
                result: {
                  body: 'sun', targetLongitude: sunLongitude, status: 'not_found',
                  windowStartUtc: active.result.windowStartUtc, windowEndUtc: active.result.windowEndUtc,
                  passes: [], primaryPass: null,
                },
                pass: null,
              };
            }
          }
        } else {
          beforeFirstReturn = true;
          active = {
            year: natalYear + 1,
            result: {
              body: 'sun', targetLongitude: sunLongitude, status: 'not_found',
              windowStartUtc: active.result.windowStartUtc, windowEndUtc: active.result.windowEndUtc,
              passes: [], primaryPass: null,
            },
            pass: null,
          };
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
  const activations = indexBy([...personality].reverse(), ({ body }) => body);
  const sun = activations.get('sun'), earth = activations.get('earth');
  const coreGates = solarPass ? {
    sunGate: sun!.gate, sunLine: sun!.line, earthGate: earth!.gate, earthLine: earth!.line,
    northNodeGate: activations.get('north_node')!.gate, southNodeGate: activations.get('south_node')!.gate,
  } : null;
  const solarGates = new Set([...personality, ...design].map(({ gate }) => gate)), natalGates = new Set(gates);
  const composite = solarPass && deriveDefinition ? (() => {
    const { natal, merged, newlyDefinedCenters, typeChanged, authorityChanged } =
      compareDefinitions(natalGates, new Set([...natalGates, ...solarGates]), deriveDefinition);
    return {
      definedCenters: merged.definedCenters, newlyDefinedCenters, type: merged.typeId, typeChanged,
      authority: merged.authorityId, authorityChanged, definition: merged.definitionId, definitionChanged: merged.definitionId !== natal.definitionId,
    };
  })() : null;
  const lunarNodesTheme = (['south_node', 'north_node'] as const).flatMap((node) => {
    const activation = activations.get(node);
    return activation ? [{ node, gate: activation.gate, line: activation.line }] : [];
  });
  const atAge = (age: number) => Math.round(natal.getTime() + age * TROPICAL_YEAR_DAYS * MS_PER_DAY);
  const scan = (body: ReturnBody, target: number | null, [min, max]: number[]) =>
    findExact(body, target, atAge(min), atAge(max), 1, ephemeris.useOuterIndex);
  const saturnLongitude = natalBodyLon('saturn'), uranusLongitude = natalBodyLon('uranus');
  const windows = reference.outerReturns;

  const solarStatus: 'before_birth' | 'before_first_return' | undefined = beforeBirth
    ? 'before_birth'
    : beforeFirstReturn
      ? 'before_first_return'
      : undefined;

  return {
    solarReturn: {
      year: active.year,
      composite, lunarNodesTheme, upcomingDesignReturn,
      ...(solarStatus ? { status: solarStatus } : {}),
      personalityReturn: { ...personalityReturn, primaryPass: solarPass },
      designReturn,
      personality,
      design,
      coreGates,
      newlyBridgedChannels: bridgedChannels(natalGates, solarGates),
      incarnationCrossAngle: solarPass ? natalCross.angle : null,
      incarnationCrossAngleZh: solarPass ? natalCross.angleZh : null,
      annualThemeKey: coreGates ? `${coreGates.sunGate}-${coreGates.earthGate}` : null,
    },
    saturnReturns: windows.saturnReturns.map((ages) => scan('saturn', saturnLongitude, ages)),
    // The first direct crossing can precede age 38, followed by retrograde and direct crossings.
    uranusOpposition: scan('uranus', uranusLongitude === null ? null : mod360(uranusLongitude + 180), windows.uranusOpposition),
    chironReturn: scan('chiron', natalBodyLon('chiron'), windows.chironReturn),
  };
}
