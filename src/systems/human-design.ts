import { nowWholeSecondIso } from '../core/whole-second-iso';
import reference from './human-design/data/human-design-reference.json';
import type { Engine } from 'caelus';
import { remember } from './fortune/cache';
import { cloneJsonValue } from './shared/clone';
import { MINGLU_PRIVATE_NATAL } from './minglu/cache-store';

import { embeddedEphemeris, embeddedEphemerisLabel, getEmbeddedEphemerisEpoch, refineStationMotion, solarDiskNotices } from './astrology/ephemeris';
import { jdToUtcIso, julianDayToLocalIso, timestampToJulianDay } from './shared/julian-day';
import type { z } from 'zod';
import { assertSavedSnapshotMatch, savedSnapshotClock } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import type { humanDesignInput } from '../schemas/index';
import { createTimezoneOffsetReader, formatFixedTimezoneOffset, parseIsoTimestamp, shiftUtcTimestampByTimezone } from './shared/civil-time';
import { correctBirthClock, resolveBirthClock } from './birth-time';
import {
  calculateLifeReturns,
  calculateTransitOverlay,
  findExactLongitudePasses,
  classifyChannelMembership,
  type PlanetaryReturnResult,
  type ReturnBody,
} from './human-design/cycles';
import { analyzeBirthSensitivity, axisLongitude, axisSource } from './human-design/birth-sensitivity';
import { renderHumanDesignPrompt } from './human-design/prompt';
import {
  CHANNELS,
  GATES_META,
  PLANET_META,
  PLANET_ORDER,
  copyChannelMeta,
  type CenterId,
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

export { jdToUtcIso as julianDayToUtcIso, julianDayToLocalIso } from './shared/julian-day';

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
function computeThirteenActivations(engine: Engine, jdUt: number, nodeType: NodeType, designSun?: number): PlanetaryActivation[] {
  const cache = activationCache[nodeType];
  const activations = remember(cache, jdUt, 256, () => {
    return PLANET_ORDER.map((body) => {
      const source = axisSource(body, nodeType);
      const position = refineStationMotion(engine.position(source, jdUt, { zodiac: 'tropical' }), engine, source, jdUt);
      const lon = axisLongitude(body, position.lon);
      const retrograde = position.retrograde;
      const substructure = longitudeToGateSubstructure(lon);
      return {
        body, ...PLANET_META[body], lon, retrograde,
        center: GATES_META[substructure.gate].center, ...substructure,
      };
    });
  });
  return activations.map((activation) => {
    const { body } = activation;
    if (designSun === undefined || (body !== 'sun' && body !== 'earth')) return { ...activation };
    // 设计日地轴由出生太阳精确回退 88° 定义，不能让 JD 的末位残差翻转边界闸门。
    const lon = axisLongitude(body, designSun);
    const parts = longitudeToGateSubstructure(lon);
    return { ...activation, lon, ...parts, center: GATES_META[parts.gate].center };
  });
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
  birthSensitivity: ReturnType<typeof analyzeBirthSensitivity>;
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
    solarProjection?: string[];
  };
  personality: ReturnType<typeof computeThirteenActivations>;
  design: ReturnType<typeof computeThirteenActivations>;
} & ReturnType<typeof analyzeBodyGraphFromActivations>>();

async function computeSingleHumanDesign(birth: Input['birth'], nodeModel: 'true' | 'mean', privateNatal?: typeof MINGLU_PRIVATE_NATAL) {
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
    return privateNatal === MINGLU_PRIVATE_NATAL ? cached : cloneJsonValue(cached);
  }

  const corrected = await correctBirthClock(clock, resolved);
  const natalJdUt = timestampToJulianDay(resolved.utcTimestamp);
  const offsetAt = birth.timeZoneId ? createTimezoneOffsetReader(birth.timeZoneId) : () => resolved.timezone;
  const nodeType = nodeModel === 'mean' ? 'mean_node' : 'true_node';

  const engine = embeddedEphemeris;
  const natalSunLon = returnLongitudeAt('sun', resolved.utcTimestamp);
  const designRoot = solveDesignJulianDay(natalJdUt, natalSunLon, engine);

  const designUtcIso = jdToUtcIso(designRoot.designJdUt);
  const designTimestamp = parseIsoTimestamp(designUtcIso);
  const personality = computeThirteenActivations(engine, natalJdUt, nodeType);
  const design = computeThirteenActivations(engine, designRoot.designJdUt, nodeType, designRoot.targetSunLon);
  const solarProjection = [
    ...solarDiskNotices(natalJdUt, personality.map(p => p.body)).map(s => '个性盘' + s),
    ...solarDiskNotices(designRoot.designJdUt, design.map(p => p.body)).map(s => '设计盘' + s),
  ];

  const analysis = analyzeBodyGraphFromActivations({
    personalityActivations: personality,
    designActivations: design,
  });

  const computed = {
    basis: {
      natalJdUt,
      natalUtcIso: new Date(resolved.utcTimestamp).toISOString(),
      natalLocalIso: humanDesignLocalIso(natalJdUt, resolved.utcTimestamp, offsetAt(resolved.utcTimestamp)),
      designJdUt: designRoot.designJdUt,
      designUtcIso,
      designLocalIso: humanDesignLocalIso(designRoot.designJdUt, designTimestamp, offsetAt(designTimestamp)),
      rollbackDays: natalJdUt - designRoot.designJdUt,
      targetDesignSunLon: designRoot.targetSunLon,
      actualDesignSunLon: designRoot.actualSunLon,
      sunRootErrorDeg: designRoot.errorDeg,
      nodeModel,
      trueSolarTimeCorrection: birth.useTrueSolarTime ? corrected.correction ?? null : null,
      engine: embeddedEphemerisLabel,
      ...(solarProjection.length ? { solarProjection } : {}),
    },
    personality,
    design,
    ...analysis,
    birthSensitivity: analyzeBirthSensitivity({ personality, design, ...analysis }, resolved.utcTimestamp, designRoot.designJdUt, nodeType),
  };
  if (singleHumanDesignCache.size >= 32) singleHumanDesignCache.delete(singleHumanDesignCache.keys().next().value!);
  singleHumanDesignCache.set(cacheKey, computed);
  return privateNatal === MINGLU_PRIVATE_NATAL ? computed : cloneJsonValue(computed);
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
      birthSensitivity: p2.birthSensitivity,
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

let cacheEpoch = getEmbeddedEphemerisEpoch();

export async function calculateHumanDesignData(source: Source, defaultReferenceTime = nowWholeSecondIso(), privateNatal?: typeof MINGLU_PRIVATE_NATAL) {
  const epoch = getEmbeddedEphemerisEpoch();
  if (epoch !== cacheEpoch) {
    for (const cache of Object.values(returnLongitudeCache)) cache.clear();
    for (const cache of Object.values(activationCache)) cache.clear();
    exactReturnCache.clear();
    singleHumanDesignCache.clear();
    cacheEpoch = epoch;
  }
  const birth = source.birth;
  const nodeModel = source.options?.nodeModel ?? 'true';
  const p1 = await computeSingleHumanDesign(birth, nodeModel, privateNatal);
  const p2 = source.birth2 ? await computeSingleHumanDesign(source.birth2, nodeModel) : null;

  const p1Name = birth.name?.trim() || '命主一';
  const p2Name = source.birth2?.name?.trim() || '命主二';
  const composite = p2 ? buildCompositeHumanDesign(p1Name, p1, p2Name, p2) : undefined;

  const referenceMs = parseIsoTimestamp(source.referenceTime ?? defaultReferenceTime);
  const natalMs = parseIsoTimestamp(p1.basis.natalUtcIso);
  const engine = embeddedEphemeris;
  const nodeType = nodeModel === 'mean' ? 'mean_node' : 'true_node';
  const ephemeris = {
    useOuterIndex: epoch === 0,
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
  }, deriveBodyGraphDefinition, epoch);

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

export async function humanDesign(input: Input, now?: string, privateNatal?: typeof MINGLU_PRIVATE_NATAL) {
  const data = await calculateHumanDesignData(input, now ?? input.currentTime, privateNatal);
  return {
    data,
    summary: {
      title: data.composite ? '人类图双人合图' : '人类图（Human Design）',
      lines: data.composite
        ? [
            `${data.composite.person1Name}（${data.type.nameZh} ${data.profile.code}）× ${data.composite.person2Name}（${data.composite.person2.type.nameZh} ${data.composite.person2.profile.code}）`,
            `合图 ${data.composite.centerRatioLabelZh} · 电磁 ${data.composite.channels.electromagnetic.length} / 伴侣 ${data.composite.channels.companionship.length} / 主导 ${data.composite.channels.dominance.length} / 妥协 ${data.composite.channels.compromise.length}`,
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
  const expected = await calculateHumanDesignData(source, savedSnapshotClock(savedCurrentTime));
  assertSavedSnapshotMatch(data, expected, '人类图盘面与保存资料或当前时刻精度不一致，请重新排盘。', 1e-9);
  return { ...renderHumanDesignPrompt(expected, question, options ?? source.prompt), promptMeta: buildHumanDesignPromptMeta(expected) };
}
