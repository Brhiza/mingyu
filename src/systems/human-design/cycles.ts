import {
  AUTHORITY_META,
  CENTERS_META,
  CHANNELS,
  TYPE_META,
  type CenterId,
  type ChannelMeta,
  type CrossAngleId,
  type HumanDesignTypeId,
  type InnerAuthorityId,
} from './constants';
import type { PlanetaryActivation } from '../human-design';

const MS_PER_DAY = 86_400_000;
const TROPICAL_YEAR_DAYS = 365.24219;
const CAELUS_MIN_MS = Date.UTC(1900, 0, 1);
const CAELUS_MAX_MS = Date.UTC(2101, 0, 1) - 1;

export function mod360(deg: number): number {
  const remainder = deg % 360;
  return remainder < 0 ? remainder + 360 : remainder;
}

export function signedAngleDiff(longitude: number, target: number): number {
  return mod360(longitude - target + 180) - 180;
}

function inEphemerisRange(ms: number): boolean {
  return ms >= CAELUS_MIN_MS && ms <= CAELUS_MAX_MS;
}

export interface TransitChannelResult extends ChannelMeta {
  kind: 'electromagnetic' | 'pureTransit';
  natalGatesPresent: number[];
  transitGatesPresent: number[];
}

function findNewChannels(natalGates: ReadonlySet<number>, transitGates: ReadonlySet<number>) {
  const newlyBridgedChannels: TransitChannelResult[] = [];
  for (const channel of CHANNELS) {
    const natalGatesPresent = channel.gates.filter((gate) => natalGates.has(gate));
    if (natalGatesPresent.length === 2) continue;
    if (!channel.gates.every((gate) => natalGates.has(gate) || transitGates.has(gate))) continue;
    newlyBridgedChannels.push({
      ...channel,
      kind: natalGatesPresent.length ? 'electromagnetic' : 'pureTransit',
      natalGatesPresent,
      transitGatesPresent: channel.gates.filter((gate) => transitGates.has(gate)),
    });
  }
  return newlyBridgedChannels;
}

type TransitDefinition = { definedCenters: CenterId[]; typeId: HumanDesignTypeId; authorityId: InnerAuthorityId };
type ActivationsAt = (utcMs: number) => PlanetaryActivation[];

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
  const activeChannels = (gates: ReadonlySet<number>) => CHANNELS.filter((channel) => channel.gates.every((gate) => gates.has(gate)));
  const natal = deriveDefinition(activeChannels(natalGates));
  const merged = deriveDefinition(activeChannels(mergedGates));
  const transitingDefinedCenters = merged.definedCenters.filter((center) => !natal.definedCenters.includes(center));
  const typeChanged = natal.typeId !== merged.typeId;
  const authorityChanged = natal.authorityId !== merged.authorityId;
  const newChannels = findNewChannels(natalGates, transitGates);

  return {
    status: 'ok' as const,
    referenceTimeUtc,
    transitActivations,
    transitGates: [...transitGates].sort((a, b) => a - b),
    mergedGates: [...mergedGates].sort((a, b) => a - b),
    electromagneticChannels: newChannels.filter(({ kind }) => kind === 'electromagnetic'),
    pureTransitChannels: newChannels.filter(({ kind }) => kind === 'pureTransit'),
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
  direction: 'direct' | 'retrograde';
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

export function findExactLongitudePasses(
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
  ephemeris: { longitudeAt: LongitudeAt; activationsAt: ActivationsAt },
  natalCross: { angle: CrossAngleId; angleZh: string; personality: PlanetaryActivation[]; design: PlanetaryActivation[] },
) {
  const { longitudeAt, activationsAt } = ephemeris;
  const natal = new Date(natalMs);
  const year = new Date(referenceMs).getUTCFullYear();
  const canReadNatal = inEphemerisRange(natalMs);
  const natalBodyLon = (body: 'sun' | 'saturn' | 'uranus' | 'chiron') =>
    canReadNatal
      ? longitudeAt(body, natalMs)
      : natalCross.personality.find((item) => item.body === body)?.lon ?? null;
  const sunLongitude = natalBodyLon('sun');
  const yearStart = Date.UTC(2000, 0, 1);
  const january = new Date(yearStart);
  january.setUTCFullYear(year);
  const nextJanuary = new Date(yearStart);
  nextJanuary.setUTCFullYear(year + 1);
  const anniversary = new Date(natalMs);
  anniversary.setUTCFullYear(year);
  const solarCenter = anniversary.getTime();
  const solarStart = solarCenter - 4 * MS_PER_DAY;
  const solarEnd = solarCenter + 4 * MS_PER_DAY;
  const spansNewYear = solarStart < january.getTime() || solarEnd >= nextJanuary.getTime();
  const personalityReturn = findExactLongitudePasses(
    'sun', sunLongitude,
    spansNewYear ? january.getTime() : solarStart,
    spansNewYear ? nextJanuary.getTime() - 1 : solarEnd,
    longitudeAt,
  );
  const solarPass = personalityReturn.passes.reduce<ReturnPass | null>((closest, pass) =>
    !closest || Math.abs(pass.exactTimeMs - solarCenter) < Math.abs(closest.exactTimeMs - solarCenter) ? pass : closest, null);
  const designReturn = solarPass && sunLongitude !== null ? findExactLongitudePasses(
    'sun', sunLongitude - 88, solarPass.exactTimeMs - 95 * MS_PER_DAY, solarPass.exactTimeMs - 82 * MS_PER_DAY, longitudeAt,
  ) : null;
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
  const saturnLongitude = natalBodyLon('saturn');
  const uranusRaw = natalBodyLon('uranus');
  const uranusLongitude = uranusRaw === null ? null : mod360(uranusRaw + 180);
  const chironLongitude = natalBodyLon('chiron');
  const atAge = (age: number) => Math.round(natal.getTime() + age * TROPICAL_YEAR_DAYS * MS_PER_DAY);
  const scan = (body: ReturnBody, target: number | null, minAge: number, maxAge: number) =>
    findExactLongitudePasses(body, target, atAge(minAge), atAge(maxAge), longitudeAt);

  return {
    solarReturn: {
      year,
      personalityReturn: { ...personalityReturn, primaryPass: solarPass },
      designReturn,
      personality,
      design,
      coreGates,
      newlyBridgedChannels: findNewChannels(new Set(gates), solarGates),
      incarnationCrossAngle: solarPass ? natalCross.angle : null,
      incarnationCrossAngleZh: solarPass ? natalCross.angleZh : null,
      annualThemeKey: coreGates ? `${coreGates.sunGate}-${coreGates.earthGate}` : null,
    },
    saturnReturns: [scan('saturn', saturnLongitude, 27.5, 31.5), scan('saturn', saturnLongitude, 57, 61)],
    uranusOpposition: scan('uranus', uranusLongitude, 38, 46),
    chironReturn: scan('chiron', chironLongitude, 48, 53),
  };
}
