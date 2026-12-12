import reference from './human-design/data/human-design-reference.json';
import type { Engine } from 'caelus';
import { remember } from './fortune/cache';
import { cloneJsonValue } from './shared/clone';

import { embeddedEphemeris } from './astrology/ephemeris';
import { julianDayToUtcIso, julianDayToLocalIso, timestampToJulianDay } from './shared/julian-day';
import type { z } from 'zod';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import type { humanDesignInput } from '../schemas/index';
import { createTimezoneOffsetReader, formatFixedTimezoneOffset, parseIsoTimestamp, shiftUtcTimestampByTimezone } from './shared/civil-time';
import { correctBirthClock, resolveBirthClock } from './birth-time';
import {
  calculateLifeReturns,
  calculateTransitOverlay,
  findExactLongitudePasses,
  mod360,
  classifyChannelMembership,
  type PlanetaryReturnResult,
  type ReturnBody,
} from './human-design/cycles';
import { renderHumanDesignPrompt } from './human-design/prompt';
import {
  CHANNELS,
  GATES_META,
  PLANET_META,
  PLANET_ORDER,
  copyChannelMeta,
  type CenterId,
  type HdBodyKey,
} from './human-design/constants';
import {
  analyzeBodyGraphFromActivations,
  centerIds,
  deriveBodyGraphDefinition,
  longitudeToGateSubstructure,
  solveDesignJulianDay,
  type BodyGraphAnalysisInput,
  type DefinedChannelInfo,
  type GateActivationSummary,
  type GateSubstructure,
  type HumanDesignVariables,
  type PlanetaryActivation,
  type VariableArrow,
} from './human-design/bodygraph';

export {
  analyzeBodyGraphFromActivations,
  longitudeToGateSubstructure,
  solveDesignJulianDay,
  type BodyGraphAnalysisInput,
  type DefinedChannelInfo,
  type GateActivationSummary,
  type GateSubstructure,
  type HumanDesignVariables,
  type PlanetaryActivation,
  type VariableArrow,
};

type PhysicalBody = Exclude<HdBodyKey, 'earth' | 'north_node' | 'south_node'>;

// Ephemeris values are shared by natal charts, yearly returns and repeated transits.
const returnLongitudeCache: Record<ReturnBody, Map<number, number>> = {
  sun: new Map(), saturn: new Map(), uranus: new Map(), chiron: new Map(),
};
const returnLongitudeAt = (body: ReturnBody, utcMs: number) =>
  remember(returnLongitudeCache[body], utcMs, 2048, () => embeddedEphemeris.longitude(body, timestampToJulianDay(utcMs)));

const exactReturnCache = new Map<string, PlanetaryReturnResult>();
function findExactReturns(
  body: ReturnBody, target: number | null, start: number, end: number, stepDays: number, useOuterIndex = false,
): PlanetaryReturnResult {
  // Reference-time comparisons still run on each request. The same target and
  // search bounds yield the same exact passes even as the reference clock moves.
  const key = JSON.stringify([body, target, start, end, stepDays, useOuterIndex]);
  const result = remember(exactReturnCache, key, 512, () =>
    findExactLongitudePasses(body, target, start, end, returnLongitudeAt, stepDays, useOuterIndex));
  const passes = result.passes.map((pass) => ({ ...pass }));
  return { ...result, passes, primaryPass: passes[0] ?? null };
}

export const HUMAN_DESIGN_SCHOOL_LABELS = reference.HUMAN_DESIGN_SCHOOL_LABELS;

export { mod360, signedAngleDiff } from './human-design/cycles';

export { julianDayToUtcIso, julianDayToLocalIso } from './shared/julian-day';

function humanDesignLocalIso(jdUt: number, timestamp: number, timezone: number) {
  const seconds = Math.round(timezone * 3600);
  if (seconds % 60 === 0) return julianDayToLocalIso(jdUt, seconds / 60);
  const wallClock = new Date(shiftUtcTimestampByTimezone(timestamp, timezone)).toISOString();
  return wallClock.slice(0, -1) + formatFixedTimezoneOffset(timezone);
}

type NodeType = 'true_node' | 'mean_node';
const activationCache: Record<NodeType, Map<number, PlanetaryActivation[]>> = {
  true_node: new Map(), mean_node: new Map(),
};
function computeThirteenActivations(engine: Engine, jdUt: number, nodeType: NodeType): PlanetaryActivation[] {
  const cache = activationCache[nodeType];
  const activations = remember(cache, jdUt, 256, () => {
    const sunPos = engine.position('sun', jdUt, { zodiac: 'tropical' });
    const nodePos = engine.position(nodeType, jdUt, { zodiac: 'tropical' });

    const opposite = ({ lon, retrograde }: typeof sunPos) => ({ lon: mod360(lon + 180), retrograde });
    const axes = { sun: sunPos, earth: opposite(sunPos), north_node: nodePos, south_node: opposite(nodePos) };
    return PLANET_ORDER.map((body) => {
      const axis = axes[body as keyof typeof axes];
      const { lon, retrograde } = axis ?? engine.position(body as PhysicalBody, jdUt, { zodiac: 'tropical' });
      const substructure = longitudeToGateSubstructure(lon);
      return {
        body, ...PLANET_META[body], lon: Number(mod360(lon).toFixed(4)), retrograde,
        center: GATES_META[substructure.gate].center, ...substructure,
      };
    });
  });
  return activations.map((activation) => ({ ...activation }));
}

export { renderHumanDesignPrompt };

type Input = z.infer<typeof humanDesignInput>;
type Source = Pick<Input, 'birth' | 'birth2' | 'referenceTime' | 'options' | 'prompt'>;

export interface CompositeChannelItem {
  id: string;
  nameZh: string;
  nameEn: string;
  gates: readonly [number, number];
  centers: readonly [CenterId, CenterId];
  kind: 'electromagnetic' | 'companionship' | 'dominance' | 'compromise';
  person1Gates: number[];
  person2Gates: number[];
  dominantSide?: 'person1' | 'person2';
  compromisedSide?: 'person1' | 'person2';
}

const singleHumanDesignCache = new Map<string, {
  basis: {
    natalJdUt: number;
    natalUtcIso: string;
    natalLocalIso: string;
    designJdUt: number;
    designUtcIso: string;
    designLocalIso: string;
    rollbackDays: number;
    targetDesignSunLon: number;
    actualDesignSunLon: number;
    sunRootErrorDeg: number;
    nodeModel: 'true' | 'mean';
    trueSolarTimeCorrection: Awaited<ReturnType<typeof correctBirthClock>>['correction'] | null;
    engine: string;
  };
  personality: ReturnType<typeof computeThirteenActivations>;
  design: ReturnType<typeof computeThirteenActivations>;
} & ReturnType<typeof analyzeBodyGraphFromActivations>>();

async function computeSingleHumanDesign(birth: Input['birth'], nodeModel: 'true' | 'mean') {
  const { year, month, day, hour, minute, second = 0, timezone, timeZoneId, longitude, useTrueSolarTime } = birth;
  const clock = { year, month, day, hour, minute, second, timezone, timeZoneId,
    ...(useTrueSolarTime ? { timeStandard: 'true-solar' as const, longitude } : {}) };

  const resolved = resolveBirthClock(clock);
  const cacheKey = JSON.stringify([
    resolved.utcTimestamp,
    resolved.timezone,
    timeZoneId ?? null,
    useTrueSolarTime ? longitude ?? null : null,
    Boolean(useTrueSolarTime),
    nodeModel,
  ]);
  const cached = singleHumanDesignCache.get(cacheKey);
  if (cached) {
    singleHumanDesignCache.delete(cacheKey);
    singleHumanDesignCache.set(cacheKey, cached);
    return cloneJsonValue(cached);
  }

  const corrected = await correctBirthClock(clock, resolved);
  const natalJdUt = timestampToJulianDay(resolved.utcTimestamp);
  const offsetAt = birth.timeZoneId ? createTimezoneOffsetReader(birth.timeZoneId) : () => resolved.timezone;
  const nodeType = nodeModel === 'mean' ? 'mean_node' : 'true_node';

  const engine = embeddedEphemeris;
  const natalSunLon = returnLongitudeAt('sun', resolved.utcTimestamp);
  const designRoot = solveDesignJulianDay(natalJdUt, natalSunLon, engine);

  const designUtcIso = julianDayToUtcIso(designRoot.designJdUt);
  const designTimestamp = parseIsoTimestamp(designUtcIso);
  const personality = computeThirteenActivations(engine, natalJdUt, nodeType);
  const design = computeThirteenActivations(engine, designRoot.designJdUt, nodeType);

  const analysis = analyzeBodyGraphFromActivations({
    personalityActivations: personality,
    designActivations: design,
  });

  const computed = {
    basis: {
      natalJdUt: Number(natalJdUt.toFixed(8)),
      natalUtcIso: new Date(resolved.utcTimestamp).toISOString(),
      natalLocalIso: humanDesignLocalIso(natalJdUt, resolved.utcTimestamp, offsetAt(resolved.utcTimestamp)),
      designJdUt: Number(designRoot.designJdUt.toFixed(8)),
      designUtcIso,
      designLocalIso: humanDesignLocalIso(designRoot.designJdUt, designTimestamp, offsetAt(designTimestamp)),
      rollbackDays: Number((natalJdUt - designRoot.designJdUt).toFixed(4)),
      targetDesignSunLon: Number(designRoot.targetSunLon.toFixed(6)),
      actualDesignSunLon: Number(designRoot.actualSunLon.toFixed(6)),
      sunRootErrorDeg: designRoot.errorDeg,
      nodeModel,
      trueSolarTimeCorrection: birth.useTrueSolarTime ? corrected.correction ?? null : null,
      engine: 'caelus 0.24.1',
    },
    personality,
    design,
    ...analysis,
  };
  if (singleHumanDesignCache.size >= 32) singleHumanDesignCache.delete(singleHumanDesignCache.keys().next().value!);
  singleHumanDesignCache.set(cacheKey, computed);
  return cloneJsonValue(computed);
}

type SingleHdChart = Awaited<ReturnType<typeof computeSingleHumanDesign>>;

function buildCompositeHumanDesign(
  person1Name: string,
  p1: SingleHdChart,
  person2Name: string,
  p2: SingleHdChart,
) {
  const gates1 = new Set(p1.activatedGates.map((g) => g.gate));
  const gates2 = new Set(p2.activatedGates.map((g) => g.gate));

  const categories: Record<CompositeChannelItem['kind'], CompositeChannelItem[]> = {
    electromagnetic: [], companionship: [], dominance: [], compromise: [],
  };
  const combinedDefinedCenterSet = new Set<CenterId>();
  const combinedChannels: (typeof CHANNELS)[number][] = [];

  for (const ch of CHANNELS) {
    const members = classifyChannelMembership(ch, gates1, gates2);
    if (!members) continue;
    const { first: person1Gates, second: person2Gates, kind, fullFirst } = members;
    combinedChannels.push(ch);
    for (const center of ch.centers) combinedDefinedCenterSet.add(center);
    const { id, nameZh, nameEn, gates, centers } = copyChannelMeta(ch);
    categories[kind].push({
      id, nameZh, nameEn, gates, centers,
      kind, person1Gates, person2Gates,
      ...(kind === 'dominance' || kind === 'compromise' ? { dominantSide: fullFirst ? 'person1' : 'person2' } : {}),
      ...(kind === 'compromise' ? { compromisedSide: fullFirst ? 'person2' : 'person1' } : {}),
    });
  }

  const def1 = new Set(p1.definedCenters);
  const def2 = new Set(p2.definedCenters);
  const combinedDefinedCenters = centerIds.filter((c) => combinedDefinedCenterSet.has(c));
  const combinedOpenCenters = centerIds.filter((c) => !combinedDefinedCenterSet.has(c));
  const newlyDefinedCenters = combinedDefinedCenters.filter((c) => !def1.has(c) && !def2.has(c));
  const sharedDefinedCenters = combinedDefinedCenters.filter((c) => def1.has(c) && def2.has(c));
  const singleDefinedCenters = combinedDefinedCenters.filter((center) => def1.has(center) !== def2.has(center));
  const centerRatio = `${combinedDefinedCenters.length}-${combinedOpenCenters.length}`;
  const ratioLabels: Record<string, string> = reference.ratioLabels;

  const COMPOSITE_TYPE_LABELS = {
    reflector: '合图反映型',
    manifestingGenerator: '合图显示生产型',
    generator: '合图生产型',
    manifestor: '合图显示型',
    projector: '合图投射型',
  } as const;
  const compositeType = COMPOSITE_TYPE_LABELS[deriveBodyGraphDefinition(combinedChannels).typeId];
  const profileHarmony = p1.profile.code === p2.profile.code
    ? '同频人生角色'
    : p1.profile.personalitySunLine === p2.profile.personalitySunLine
      ? '同意识视角角色'
      : '互补角色张力';

  return {
    person1Name,
    person2Name,
    person2: {
      basis: p2.basis,
      type: p2.type,
      authority: p2.authority,
      definition: p2.definition,
      profile: p2.profile,
      incarnationCross: p2.incarnationCross,
      definedCenters: p2.definedCenters,
      undefinedCenters: p2.undefinedCenters,
      definedChannels: p2.definedChannels,
      personality: p2.personality,
      design: p2.design,
    },
    centerRatio,
    centerRatioLabelZh: `${centerRatio} ${ratioLabels[centerRatio] ?? '各自自由'}（${compositeType}·${profileHarmony}）`,
    combinedDefinedCenters,
    combinedOpenCenters,
    newlyDefinedCenters,
    sharedDefinedCenters,
    singleDefinedCenters,
    channels: categories,
  };
}

export async function calculateHumanDesignData(source: Source, defaultReferenceTime = new Date().toISOString()) {
  const birth = source.birth;
  const nodeModel = source.options?.nodeModel ?? 'true';
  const p1 = await computeSingleHumanDesign(birth, nodeModel);
  const p2 = source.birth2 ? await computeSingleHumanDesign(source.birth2, nodeModel) : null;

  const p1Name = birth.name?.trim() || '命主一';
  const p2Name = source.birth2?.name?.trim() || '命主二';
  const composite = p2 ? buildCompositeHumanDesign(p1Name, p1, p2Name, p2) : undefined;

  const referenceMs = parseIsoTimestamp(source.referenceTime ?? defaultReferenceTime);
  const natalMs = parseIsoTimestamp(p1.basis.natalUtcIso);
  const engine = embeddedEphemeris;
  const nodeType = nodeModel === 'mean' ? 'mean_node' : 'true_node';
  const ephemeris = {
    useOuterIndex: true,
    longitudeAt: returnLongitudeAt,
    findExactReturns,
    activationsAt: (utcMs: number) => computeThirteenActivations(engine, timestampToJulianDay(utcMs), nodeType),
  };
  const natalGates = p1.activatedGates.map(({ gate }) => gate);
  const transitOverlay = calculateTransitOverlay(referenceMs, natalGates, ephemeris.activationsAt, deriveBodyGraphDefinition);
  const lifeReturns = calculateLifeReturns(natalMs, referenceMs, natalGates, ephemeris, {
    angle: p1.incarnationCross.angle,
    angleZh: p1.incarnationCross.angleZh,
    personality: p1.personality,
    design: p1.design,
  }, deriveBodyGraphDefinition);

  const limitations = reference.limitations.slice(0, birth.coordinateAccuracy === 'user-provided' ? 2 : 3);

  return {
    mode: composite ? ('synastry' as const) : ('single' as const),
    input: {
      birth,
      ...(source.birth2 ? { birth2: source.birth2 } : {}),
      ...(source.options ? { options: source.options } : {}),
      ...(source.referenceTime ? { referenceTime: source.referenceTime } : {}),
      ...(source.prompt ? { prompt: source.prompt } : {}),
    },
    ...p1,
    ...(composite ? { composite } : {}),
    transitOverlay,
    lifeReturns,
    limitations,
  };
}

export type HumanDesignData = Awaited<ReturnType<typeof calculateHumanDesignData>>;

export function buildHumanDesignPromptMeta(_data?: HumanDesignData): PromptMeta {
  return {
    uncertainTime: false,
    hasExactCrossBalance: false,
    isPaginated: false,
  };
}

export async function humanDesign(input: Input, now?: string) {
  const data = await calculateHumanDesignData(input, now ?? input.currentTime);
  return {
    data,
    summary: {
      title: data.composite ? '人类图双人合图' : '人类图（Human Design）',
      lines: data.composite
        ? [
            `${data.composite.person1Name}（${data.type.nameZh} ${data.profile.code}）× ${data.composite.person2Name}（${data.composite.person2.type.nameZh} ${data.composite.person2.profile.code}）`,
            `合图 ${data.composite.centerRatioLabelZh} · 电磁 ${data.composite.channels.electromagnetic.length} / 伴侣 ${data.composite.channels.companionship.length} / 妥协 ${data.composite.channels.compromise.length}`,
          ]
        : [
            `${data.type.nameZh} · ${data.profile.code} ${data.profile.nameZh}`,
            `${data.authority.nameZh} · ${data.definition.nameZh}（${data.definedChannels.length} 条通道）`,
          ],
    },
    prompt: renderHumanDesignPrompt(data, input.question, input.prompt),
    promptMeta: buildHumanDesignPromptMeta(data),
  };
}

export async function promptForSavedHumanDesign(
  data: unknown,
  source: Source,
  question: string,
  options?: Input['prompt'],
  savedCurrentTime?: string,
) {
  const referenceTime = typeof savedCurrentTime === 'string' && Number.isFinite(parseIsoTimestamp(savedCurrentTime)) ? savedCurrentTime : undefined;
  const expected = await calculateHumanDesignData(source, referenceTime);
  assertSavedSnapshotMatch(data, expected, '人类图盘面与保存的出生资料不一致。', 1e-9);
  const fallback = source.prompt ? { ...source.prompt } : undefined;
  return { ...renderHumanDesignPrompt(expected, question, options ?? fallback), promptMeta: buildHumanDesignPromptMeta(expected) };
}
