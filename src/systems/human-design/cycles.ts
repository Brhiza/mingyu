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
import { OUTER_START_MS, OUTER_END_MS } from '../astronomy/outer-planet-index';
import { TROPICAL_YEAR_DAYS } from '../astronomy/ephemeris';
import {
  findExactLongitudePasses,
  type LongitudeAt,
  type PlanetaryReturnResult,
  type ReturnBody,
  type ReturnComputeStatus,
  type ReturnPass,
} from './return-passes';


export {
  findExactLongitudePasses,
  mod360,
  signedAngleDiff,
  type PlanetaryReturnResult,
  type ReturnBody,
  type ReturnComputeStatus,
  type ReturnPass,
};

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
  kind: NonNullable<ReturnType<typeof classifyChannelMembership>>['kind'] | 'pureTransit' | 'reinforcement';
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
    if (!members) return [];
    // 本命已完整拥有整条通道时，流日单星经过仅属本命通道触发/共振，绝非被流日「妥协」。
    const kind = members.fullFirst && members.second.length === 1 ? 'reinforcement' : members.kind;
    return [{ ...copyChannelMeta(channel), kind, natalGatesPresent: members.first, transitGatesPresent: members.second }];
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

export const designSunTarget = (sun: number) => mod360(sun - 88);

type OuterReturnCacheEntry = {
  saturnReturns: PlanetaryReturnResult[];
  uranusOpposition: PlanetaryReturnResult;
  chironReturn: PlanetaryReturnResult;
};
type BirthdayReturnCacheEntry = { year: number; result: PlanetaryReturnResult; pass: ReturnPass | null };
const outerReturnCaches = new WeakMap<LongitudeAt, Map<string, OuterReturnCacheEntry>>();
const birthdayReturnCaches = new WeakMap<LongitudeAt, Map<string, BirthdayReturnCacheEntry>>();

function cloneReturnPass(pass: ReturnPass | null): ReturnPass | null {
  return pass ? { ...pass } : null;
}

function cloneReturnResult(result: PlanetaryReturnResult): PlanetaryReturnResult {
  return {
    ...result,
    passes: result.passes.map((pass) => ({ ...pass })),
    primaryPass: cloneReturnPass(result.primaryPass),
  };
}

function cloneBirthdayEntry(entry: BirthdayReturnCacheEntry): BirthdayReturnCacheEntry {
  return {
    year: entry.year,
    result: cloneReturnResult(entry.result),
    pass: cloneReturnPass(entry.pass),
  };
}

function cloneOuterEntry(entry: OuterReturnCacheEntry): OuterReturnCacheEntry {
  return {
    saturnReturns: entry.saturnReturns.map(cloneReturnResult),
    uranusOpposition: cloneReturnResult(entry.uranusOpposition),
    chironReturn: cloneReturnResult(entry.chironReturn),
  };
}

function getScopedCache<T>(caches: WeakMap<LongitudeAt, Map<string, T>>, longitudeAt: LongitudeAt): Map<string, T> {
  let cache = caches.get(longitudeAt);
  if (!cache) {
    cache = new Map<string, T>();
    caches.set(longitudeAt, cache);
  }
  return cache;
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
  deriveDefinition?: (channels: readonly ChannelMeta[]) => TransitDefinition & { definitionId: DefinitionId },
  epoch = 0,
) {
  const { longitudeAt, activationsAt } = ephemeris;
  const useCache = !ephemeris.findExactReturns;
  const birthdayReturnCache = useCache ? getScopedCache(birthdayReturnCaches, longitudeAt) : null;
  const outerReturnCache = useCache ? getScopedCache(outerReturnCaches, longitudeAt) : null;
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
  const anniversaryAt = (y: number) => new Date(natalMs).setUTCFullYear(y);
  const searchBirthday = (y: number) => {
    const canCache = birthdayReturnCache !== null && !beforeBirth && sunLongitude !== null && inEphemerisRange(anniversaryAt(y));
    const cacheKey = canCache ? `${epoch}:${natalMs}:${y}` : '';
    if (cacheKey && birthdayReturnCache) {
      const hit = birthdayReturnCache.get(cacheKey);
      if (hit) {
        birthdayReturnCache.delete(cacheKey);
        birthdayReturnCache.set(cacheKey, hit);
        return cloneBirthdayEntry(hit);
      }
    }
    const center = anniversaryAt(y);
    const end = center + 4 * MS_PER_DAY, start = Math.max(center - 4 * MS_PER_DAY, natalMs + 1);
    const result: PlanetaryReturnResult = beforeBirth || start > end ? {
      body: 'sun', targetLongitude: sunLongitude, status: 'not_found',
      windowStartUtc: new Date(start).toISOString(), windowEndUtc: new Date(Math.max(start, end)).toISOString(),
      passes: [], primaryPass: null,
    } : findExact('sun', sunLongitude, start, end, 8);
    const entry: BirthdayReturnCacheEntry = { year: y, result, pass: result.primaryPass };
    if (cacheKey && birthdayReturnCache) {
      if (birthdayReturnCache.size >= 128) birthdayReturnCache.delete(birthdayReturnCache.keys().next().value!);
      birthdayReturnCache.set(cacheKey, cloneBirthdayEntry(entry));
    }
    return entry;
  };
  const designFor = (pass: ReturnPass | null) => pass && sunLongitude !== null ? findExact(
    'sun', designSunTarget(sunLongitude), pass.exactTimeMs - 95 * MS_PER_DAY, pass.exactTimeMs - 82 * MS_PER_DAY, 13,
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
    const { natal: natalDef, merged, newlyDefinedCenters, typeChanged, authorityChanged } =
      compareDefinitions(natalGates, new Set([...natalGates, ...solarGates]), deriveDefinition);
    return {
      definedCenters: merged.definedCenters, newlyDefinedCenters, type: merged.typeId, typeChanged,
      authority: merged.authorityId, authorityChanged, definition: merged.definitionId, definitionChanged: merged.definitionId !== natalDef.definitionId,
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

  const outerKey = `${epoch}:${natalMs}:${ephemeris.useOuterIndex ? 1 : 0}`;
  let outer: OuterReturnCacheEntry | undefined;
  if (outerReturnCache) {
    const hit = outerReturnCache.get(outerKey);
    if (hit) {
      outerReturnCache.delete(outerKey);
      outerReturnCache.set(outerKey, hit);
      outer = cloneOuterEntry(hit);
    }
  }
  if (!outer) {
    outer = {
      saturnReturns: windows.saturnReturns.map((ages) => scan('saturn', saturnLongitude, ages)),
      // The first direct crossing can precede age 38, followed by retrograde and direct crossings.
      uranusOpposition: scan('uranus', uranusLongitude === null ? null : mod360(uranusLongitude + 180), windows.uranusOpposition),
      chironReturn: scan('chiron', natalBodyLon('chiron'), windows.chironReturn),
    };
    if (outerReturnCache) {
      if (outerReturnCache.size >= 64) outerReturnCache.delete(outerReturnCache.keys().next().value!);
      outerReturnCache.set(outerKey, cloneOuterEntry(outer));
    }
  }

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
    saturnReturns: outer.saturnReturns,
    uranusOpposition: outer.uranusOpposition,
    chironReturn: outer.chironReturn,
  };
}
