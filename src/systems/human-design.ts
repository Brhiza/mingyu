import reference from './human-design/data/human-design-reference.json';
import copy from './human-design/data/human-design-interpretation.json';
import { mod, type Engine } from 'caelus';
import { remember } from './fortune/cache';

import { embeddedEphemeris } from './astrology/ephemeris';
import { julianDayToUtcIso, julianDayToLocalIso, timestampToJulianDay } from './shared/julian-day';
import type { z } from 'zod';
import { bulletList, kvLine, kvLines, formatSections, fillTemplate } from './shared/declarative';
import { sameJsonValue } from '../core/json-value';
import { formatSchoolGuidance } from '../prompt/prompt-selection';
import type { humanDesignInput } from '../schemas/index';
import { createTimezoneOffsetReader, formatFixedTimezoneOffset, shiftUtcTimestampByTimezone } from './shared/civil-time';
import { correctBirthClock, resolveBirthClock } from './birth-time';
import { buildMethodSituationDigest } from './situation-digest';
import {
  calculateLifeReturns,
  calculateTransitOverlay,
  findExactLongitudePasses,
  mod360,
  classifyChannelMembership,
  signedAngleDiff,
  type PlanetaryReturnResult,
  type ReturnBody,
  type TransitChannelResult,
} from './human-design/cycles';
import { calculateCircuitryBalance, CIRCUIT_GROUP_LABELS, SUBCIRCUIT_LABELS } from './human-design/circuitry';
import {
  AUTHORITY_META,
  CENTERS_META,
  CHANNELS,
  CROSSES_BY_SUN_GATE,
  DEFINITION_META,
  GATES_META,
  MOTOR_CENTERS,
  PHS_COLORS,
  PLANET_META,
  PLANET_ORDER,
  PROFILES_META,
  QUARTER_META,
  RAVE_MANDALA_ORDER,
  RAVE_MANDALA_START_DEG,
  TYPE_META,
  copyChannelMeta,
  type CenterId,
  type ChannelMeta,
  type DefinitionId,
  type HdBodyKey,
  type HumanDesignTypeId,
  type InnerAuthorityId,
  type ProfileCode,
} from './human-design/constants';

type PhysicalBody = Exclude<HdBodyKey, 'earth' | 'north_node' | 'south_node'>;
export type CaelusBody = PhysicalBody | 'chiron' | 'mean_node' | 'true_node';

export interface GateSubstructure {
  gate: number;
  line: number;
  color: number;
  tone: number;
  base: number;
  gateLine: string;
  fullCode: string;
}

export interface PlanetaryActivation extends GateSubstructure {
  body: HdBodyKey;
  symbol: string;
  nameZh: string;
  nameEn: string;
  lon: number;
  retrograde: boolean;
  center: CenterId;
}

export interface GateActivationSummary {
  gate: number;
  center: CenterId;
  nameZh: string;
  nameEn: string;
  hexagramZh: string;
  personalityBodies: HdBodyKey[];
  designBodies: HdBodyKey[];
  activationColor: 'personality' | 'design' | 'both';
}

export interface DefinedChannelInfo extends ChannelMeta {
  personalityGates: number[];
  designGates: number[];
}

export interface VariableArrow {
  direction: 'L' | 'R';
  color: number;
  colorNameZh: string;
  tone: number;
  base: number;
}

type ArrowDirection = VariableArrow['direction'];
type VariableCode = `P${ArrowDirection}${ArrowDirection} D${ArrowDirection}${ArrowDirection}`;

export interface HumanDesignVariables {
  code: VariableCode;
  determination: VariableArrow;
  environment: VariableArrow;
  motivation: VariableArrow;
  perspective: VariableArrow;
}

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

// All mandala boundaries are rational multiples of 1/192° (one Base).
// Compare against the rounded rational boundary before decoding its integer index.
const BASES_PER_DEGREE = 192;
const BASES_PER_TURN = 360 * BASES_PER_DEGREE;
const BASES_PER_GATE = 6 * 6 * 6 * 5;
const MANDALA_START_INDEX = RAVE_MANDALA_START_DEG * BASES_PER_DEGREE;

export function longitudeToGateSubstructure(lonDeg: number): GateSubstructure {
  const lon = Math.abs(lonDeg) <= 720 ? lonDeg : lonDeg % 360;
  let index = Math.floor(lon * BASES_PER_DEGREE);
  if (lon < index / BASES_PER_DEGREE) index--;
  else if (lon >= (index + 1) / BASES_PER_DEGREE) index++;
  const offset = mod360(index - MANDALA_START_INDEX, BASES_PER_TURN);
  const gate = RAVE_MANDALA_ORDER[Math.floor(offset / BASES_PER_GATE)];
  const line = Math.floor(offset / (6 * 6 * 5)) % 6 + 1;
  const color = Math.floor(offset / (6 * 5)) % 6 + 1;
  const tone = Math.floor(offset / 5) % 6 + 1;
  const base = offset % 5 + 1;

  return { gate, line, color, tone, base, gateLine: `${gate}.${line}`, fullCode: `${gate}.${line}.${color}.${tone}.${base}` };
}

export function solveDesignJulianDay(
  natalJdUt: number,
  natalSunLon: number,
  engine: Engine = embeddedEphemeris,
): { designJdUt: number; targetSunLon: number; actualSunLon: number; errorDeg: number } {
  const targetSunLon = mod360(natalSunLon - 88.0);
  let lo = natalJdUt - 95.0;
  let hi = natalJdUt - 82.0;

  let jd = natalJdUt - 88.0 / 0.98564736;
  if (jd <= lo || jd >= hi) jd = 0.5 * (lo + hi);

  let actualSunLon = natalSunLon;
  let err = 0;

  for (let iter = 0; iter < 40; iter++) {
    const pos = engine === embeddedEphemeris ? undefined : engine.position('sun', jd, { zodiac: 'tropical' });
    actualSunLon = pos?.lon ?? engine.longitude('sun', jd);
    err = signedAngleDiff(actualSunLon, targetSunLon);

    if (err < 0) lo = jd;
    else hi = jd;

    if (Math.abs(err) < 1e-8 || hi - lo < 1e-10) break;

    // Use Caelus' same UT samples and wrap, once we know another step is needed.
    const sampledSpeed = pos?.speed ?? (mod(engine.longitude('sun', jd + 0.25) - engine.longitude('sun', jd - 0.25) + 540, 360) - 180) / 0.5;
    const speed = sampledSpeed > 0.5 && sampledSpeed < 1.5 ? sampledSpeed : 0.98564736;
    const candidate = jd - err / speed;
    jd = candidate > lo && candidate < hi ? candidate : 0.5 * (lo + hi);
  }

  return { designJdUt: jd, targetSunLon, actualSunLon, errorDeg: err };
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

type BodyGraphActivation = Pick<PlanetaryActivation, 'body' | 'gate' | 'line' | 'color' | 'tone' | 'base'>;
export interface BodyGraphAnalysisInput {
  personalityActivations: readonly BodyGraphActivation[];
  designActivations: readonly BodyGraphActivation[];
}

const centerIds = Object.keys(CENTERS_META) as CenterId[];
const definitions = copy.definitions as readonly DefinitionId[];

function deriveBodyGraphDefinition(definedChannels: readonly ChannelMeta[]) {
  const adjacency = new Map<CenterId, Set<CenterId>>();
  for (const { centers: [first, second] } of definedChannels) {
    for (const [from, to] of [[first, second], [second, first]]) {
      const neighbors = adjacency.get(from) ?? new Set<CenterId>();
      neighbors.add(to);
      adjacency.set(from, neighbors);
    }
  }
  const definedCenters = centerIds.filter((center) => adjacency.has(center));
  const undefinedCenters = centerIds.filter((center) => !adjacency.has(center));
  const components: CenterId[][] = [];
  const componentIndex = new Map<CenterId, number>();
  for (const center of definedCenters) {
    if (componentIndex.has(center)) continue;
    const component = [center];
    componentIndex.set(center, components.length);
    for (const member of component) {
      for (const next of adjacency.get(member) ?? []) {
        if (componentIndex.has(next)) continue;
        componentIndex.set(next, components.length);
        component.push(next);
      }
    }
    components.push(component);
  }
  const throat = componentIndex.get('throat');
  const motorToThroat = throat !== undefined && [...MOTOR_CENTERS].some((motor) => componentIndex.get(motor) === throat);
  const defined = (center: CenterId) => adjacency.has(center);
  const typeId: HumanDesignTypeId = !components.length ? 'reflector'
    : defined('sacral') ? (motorToThroat ? 'manifestingGenerator' : 'generator') : motorToThroat ? 'manifestor' : 'projector';
  const authorityId: InnerAuthorityId = !components.length ? 'lunar'
    : defined('solarPlexus') ? 'emotional' : defined('sacral') ? 'sacral' : defined('spleen') ? 'splenic'
    : defined('heart') ? (throat !== undefined && componentIndex.get('heart') === throat ? 'egoManifested' : 'egoProjected')
    : defined('g') ? 'selfProjected' : 'mental';
  return { definedCenters, undefinedCenters, components, typeId, authorityId, definitionId: definitions[Math.min(4, components.length)] };
}

export function analyzeBodyGraphFromActivations(input: BodyGraphAnalysisInput) {
  const indexActivations = (activations: BodyGraphAnalysisInput['personalityActivations']) => {
    const byGate = new Map<number, HdBodyKey[]>();
    const byBody = new Map<HdBodyKey, (typeof activations)[number]>();
    for (const activation of activations) {
      const { gate, body } = activation;
      const bodies = byGate.get(gate) ?? [];
      bodies.push(body);
      byGate.set(gate, bodies);
      if (!byBody.has(body)) byBody.set(body, activation);
    }
    return { byGate, byBody };
  };

  const { byGate: gatePMap, byBody: personality } = indexActivations(input.personalityActivations);
  const { byGate: gateDMap, byBody: design } = indexActivations(input.designActivations);
  const allActivatedGateSet = new Set<number>([...gatePMap.keys(), ...gateDMap.keys()]);

  const definedChannels = CHANNELS.filter(({ gates }) => gates.every((gate) => allActivatedGateSet.has(gate)))
    .map((channel): DefinedChannelInfo => ({
      ...copyChannelMeta(channel),
      personalityGates: channel.gates.filter((gate) => gatePMap.has(gate)),
      designGates: channel.gates.filter((gate) => gateDMap.has(gate)),
    }));
  const channelGateSet = new Set(definedChannels.flatMap(({ gates }) => gates));

  const { definedCenters, undefinedCenters, components, typeId, authorityId, definitionId } =
    deriveBodyGraphDefinition(definedChannels);

  const activatedGates = [...allActivatedGateSet].sort((a, b) => a - b).map((gate): GateActivationSummary => {
    const personalityBodies = gatePMap.get(gate) ?? [], designBodies = gateDMap.get(gate) ?? [];
    const { center, nameZh, nameEn, hexagramZh } = GATES_META[gate];
    const activationColor = personalityBodies.length ? (designBodies.length ? 'both' : 'personality') : 'design';
    return { gate, center, nameZh, nameEn, hexagramZh, personalityBodies, designBodies, activationColor };
  });

  const hangingGates = activatedGates.filter((g) => !channelGateSet.has(g.gate));

  const axes = ['sun', 'earth', 'north_node'] as const;
  const [pSun, pEarth, pNode] = axes.map((axis) => personality.get(axis));
  const [dSun, dEarth, dNode] = axes.map((axis) => design.get(axis));
  if (!pSun || !pEarth || !dSun || !dEarth || !pNode || !dNode) {
    throw new Error('人类图缺少必要的太阳/地球/交点星历数据。');
  }

  const profileCode = `${pSun.line}/${dSun.line}` as ProfileCode;
  const profileMeta = PROFILES_META[profileCode];
  if (!profileMeta) {
    throw new Error(`无效人类图人生角色组合：${profileCode}`);
  }

  const angle = profileMeta.angle;
  const crossNames = CROSSES_BY_SUN_GATE[pSun.gate][angle];
  const quarter = GATES_META[pSun.gate].quarter;
  const quarterMeta = QUARTER_META[quarter];
  const angleZh = copy.crossAngles[angle] as '右角度' | '并列' | '左角度';

  const variableArrow = (kind: keyof typeof PHS_COLORS, { color, tone, base }: typeof pSun): VariableArrow => ({
    direction: tone <= 3 ? 'L' : 'R',
    color,
    colorNameZh: PHS_COLORS[kind][color],
    tone,
    base,
  });
  // Opposite points are 32 whole gates apart, with the same Color and Tone.
  const determination = variableArrow('determination', dSun);
  const environment = variableArrow('environment', dNode);
  const motivation = variableArrow('motivation', pSun);
  const perspective = variableArrow('perspective', pNode);
  const variablesCode: VariableCode = `P${motivation.direction}${perspective.direction} D${determination.direction}${environment.direction}`;

  const tMeta = TYPE_META[typeId];
  const aMeta = AUTHORITY_META[authorityId];
  const dMeta = DEFINITION_META[definitionId];

  return {
    type: { id: typeId, nameZh: tMeta.nameZh, nameEn: tMeta.nameEn, strategyZh: tMeta.strategyZh,
      signatureZh: tMeta.signatureZh, notSelfZh: tMeta.notSelfZh },
    authority: { id: authorityId, ...aMeta },
    definition: { id: definitionId, nameZh: dMeta.nameZh, nameEn: dMeta.nameEn, componentCount: components.length, components },
    profile: { code: profileCode, nameZh: profileMeta.nameZh, nameEn: profileMeta.nameEn,
      personalitySunLine: pSun.line, designSunLine: dSun.line },
    incarnationCross: {
      angle,
      angleZh,
      nameEn: crossNames.en,
      nameZh: crossNames.zh,
      quarter,
      quarterZh: quarterMeta.nameZh,
      gates: {
        personalitySun: pSun.gate,
        personalityEarth: pEarth.gate,
        designSun: dSun.gate,
        designEarth: dEarth.gate,
      },
      summary: `${crossNames.zh} (${pSun.gate}/${pEarth.gate} | ${dSun.gate}/${dEarth.gate})`,
    },
    variables: { code: variablesCode, determination, environment, motivation, perspective },
    circuitryBalance: calculateCircuitryBalance(definedChannels),
    definedCenters,
    undefinedCenters,
    definedChannels,
    activatedGates,
    hangingGates,
  };
}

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

async function computeSingleHumanDesign(birth: Input['birth'], nodeModel: 'true' | 'mean') {
  const { year, month, day, hour, minute, second = 0, timezone, timeZoneId, longitude, useTrueSolarTime } = birth;
  const clock = { year, month, day, hour, minute, second, timezone, timeZoneId,
    ...(useTrueSolarTime ? { timeStandard: 'true-solar' as const, longitude } : {}) };

  const resolved = resolveBirthClock(clock);
  const corrected = await correctBirthClock(clock, resolved);
  const natalJdUt = timestampToJulianDay(resolved.utcTimestamp);
  const offsetAt = birth.timeZoneId ? createTimezoneOffsetReader(birth.timeZoneId) : () => resolved.timezone;
  const nodeType = nodeModel === 'mean' ? 'mean_node' : 'true_node';

  const engine = embeddedEphemeris;
  const natalSunLon = returnLongitudeAt('sun', resolved.utcTimestamp);
  const designRoot = solveDesignJulianDay(natalJdUt, natalSunLon, engine);

  const designUtcIso = julianDayToUtcIso(designRoot.designJdUt);
  const designTimestamp = Date.parse(designUtcIso);
  const personality = computeThirteenActivations(engine, natalJdUt, nodeType);
  const design = computeThirteenActivations(engine, designRoot.designJdUt, nodeType);

  const analysis = analyzeBodyGraphFromActivations({
    personalityActivations: personality,
    designActivations: design,
  });

  return {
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

  for (const ch of CHANNELS) {
    const members = classifyChannelMembership(ch, gates1, gates2);
    if (!members) continue;
    const { first: person1Gates, second: person2Gates, kind, fullFirst } = members;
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
    centerRatioLabelZh: `${centerRatio} ${ratioLabels[centerRatio] ?? '各自自由'}`,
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

  const referenceMs = Date.parse(source.referenceTime ?? defaultReferenceTime);
  const natalMs = Date.parse(p1.basis.natalUtcIso);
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

function formatHdUtc(iso: string): string {
  return `${iso.replace('T', ' ').replace(/Z$/, '')}（协调世界时）`;
}

const centerName = (id: CenterId) => id === 'g' ? '自我与方向中心' : CENTERS_META[id].nameZh;
const centerList = (ids: CenterId[]) => ids.map(centerName).join('、') || '无';
const zhOnly = (label: string) => label.replace(/（[A-Za-z][A-Za-z &/-]*）/g, '');
const fmtChannels = (channels: TransitChannelResult[]) => channels.map(({ id, nameZh }) => `${id} ${nameZh}`).join('、') || '无';
const fmtAct = ({ symbol, nameZh, gateLine, gate, retrograde }: PlanetaryActivation) =>
  `${symbol}${nameZh}： ${gateLine}（${GATES_META[gate].hexagramZh}${retrograde ? ' ℞' : ''}）`;
const fmtShare = <Key extends string>(labels: Record<Key, string>, shares: Record<Key, { count: number; ratio: number }>) =>
  (Object.keys(labels) as Key[]).map((key) => `${labels[key]} ${shares[key].count} 条（${(shares[key].ratio * 100).toFixed(1)}%）`).join('、');

function compositePrompt(data: HumanDesignData) {
  const c = data.composite;
  if (!c) return [];
  const chartLabel = (chart: Pick<SingleHdChart, 'type' | 'profile' | 'authority'>) =>
    `${chart.type.nameZh} · ${chart.profile.code} · ${chart.authority.nameZh}`;
  const formatChannel = (channel: CompositeChannelItem) => {
    const { id, nameZh, kind, person1Gates, person2Gates, dominantSide } = channel;
    const suffix = kind === 'electromagnetic'
      ? `（${c.person1Name}出${person1Gates.join(',')} + ${c.person2Name}出${person2Gates.join(',')}）`
      : kind === 'dominance' || kind === 'compromise' ? `（${c[dominantSide === 'person1' ? 'person1Name' : 'person2Name']}整条主导）` : '';
    return `${id} ${nameZh}${suffix}`;
  };
  return bulletList(kvLines([
    ['双方配置', `${c.person1Name}（${chartLabel(data)}）× ${c.person2Name}（${chartLabel(c.person2)}）`],
    ['合图中心格局', `${c.centerRatioLabelZh}（共定义 ${c.combinedDefinedCenters.length} / 开放 ${c.combinedOpenCenters.length}）`],
    ['合图新点亮中心', `${centerList(c.newlyDefinedCenters)} ｜ 共同定义中心：${centerList(c.sharedDefinedCenters)} ｜ 仍开放中心：${centerList(c.combinedOpenCenters)}`],
    ...Object.entries(reference.compositeKinds).map(([kind, [label, note]]) => {
      const channels = c.channels[kind as keyof typeof c.channels];
      return [`${label}（${channels.length} 条，${note}）`, channels.map(formatChannel).join('；') || '无'] as const;
    }),
  ]));
}

function formatReturn(label: string, result: PlanetaryReturnResult) {
  const passes = result.passes.map(({ direction, exactTimeUtc }) => `${formatHdUtc(exactTimeUtc)} ${reference.returnDirection[direction]}`);
  return `${label}：${[...passes, reference.returnStatus[result.status]].filter(Boolean).join('；')}`;
}

function returnPrompt(data: HumanDesignData) {
  const returns = data.lifeReturns, solar = returns?.solarReturn;
  if (!returns || !solar) return [];
  const { coreGates, composite, upcomingDesignReturn } = solar;
  const labels = copy.lifeReturns;
  return bulletList([
    solar.status === 'before_birth' ? labels.beforeBirth : formatReturn(fillTemplate(labels.solar, { year: solar.year }), solar.personalityReturn),
    solar.designReturn && formatReturn(labels.design, solar.designReturn),
    upcomingDesignReturn && formatReturn(fillTemplate(labels.upcoming, { year: upcomingDesignReturn.year }), upcomingDesignReturn.designReturn),
    coreGates && fillTemplate(reference.returnPrompt, { ...coreGates, angle: solar.incarnationCrossAngleZh ?? '' }),
    coreGates && kvLine('回归新增通道', fmtChannels(solar.newlyBridgedChannels)),
    coreGates && composite && kvLine('本命与回归合图', `${composite.definedCenters.map(centerName).join('、') || '无定义中心'}；${TYPE_META[composite.type].nameZh}／${AUTHORITY_META[composite.authority].nameZh}／${DEFINITION_META[composite.definition].nameZh}`),
    coreGates && composite && `交点主题：${solar.lunarNodesTheme!.map(({ node, gate, line }) => `${PLANET_META[node].nameZh} ${gate}.${line} ${GATES_META[gate].nameZh}`).join('；')}`,
    ...returns.saturnReturns.map((result, index) => formatReturn(labels.saturn[index], result)),
    formatReturn(labels.uranus, returns.uranusOpposition), formatReturn(labels.chiron, returns.chironReturn),
  ]);
}

function renderHumanDesignPrompt(data: HumanDesignData, question: string, options?: Input['prompt']) {
  const { type, authority, definition, profile, incarnationCross: cross, variables, circuitryBalance: circuit, basis, transitOverlay: transit } = data;
  const { name, gender, locationName } = data.input.birth;
  const meta = kvLines([['称谓', name], ['性别', gender === 'male' ? '男' : gender === 'female' ? '女' : ''], ['出生地', locationName]]);
  const arrows = Object.entries(reference.variables).map(([key, label]) => {
    const { direction, colorNameZh, color, tone } = variables[key as keyof typeof reference.variables];
    return `${label} ${direction === 'L' ? '左' : '右'}／${zhOnly(colorNameZh)}（Color ${color}，Tone ${tone}）`;
  }).join('｜');
  const coreValues = {
    type: type.nameZh, strategy: zhOnly(type.strategyZh), signature: zhOnly(type.signatureZh), notSelf: zhOnly(type.notSelfZh),
    authority: authority.nameZh, guidance: zhOnly(authority.guidanceZh), definition: definition.nameZh, components: definition.componentCount,
    profile: profile.code, profileName: zhOnly(profile.nameZh), cross: cross.summary, quarter: cross.quarterZh, variableCode: variables.code, arrows,
  };
  const channels = bulletList(data.definedChannels.map(({ id, nameZh, centers: [first, second] }) =>
    `${id} ${nameZh}（${centerName(first)}↔${centerName(second)}）`));
  const dual = data.activatedGates.filter(({ activationColor }) => activationColor === 'both').map(({ gate, nameZh }) => `${gate}（${nameZh}）`);
  const hanging = data.hangingGates.map(({ gate, nameZh, activationColor }) => `${gate}（${nameZh}／${reference.gateColors[activationColor]}）`);
  const school = formatSchoolGuidance(options?.schools, HUMAN_DESIGN_SCHOOL_LABELS, copy.school);
  return { text: formatSections([
    { title: '人类图机械图谱', lines: [fillTemplate(reference.basisPrompt, {
      meta: meta.length ? meta.join('；') + '；' : '', natal: formatHdUtc(basis.natalUtcIso),
      design: formatHdUtc(basis.designUtcIso), rollback: basis.rollbackDays, node: basis.nodeModel === 'true' ? '真交点' : '平交点',
    })] },
    { title: '局势要点', lines: buildMethodSituationDigest('human-design', data, question) },
    { title: '核心机械架构', lines: bulletList(reference.corePrompt.map((line) => fillTemplate(line, coreValues))) },
    { title: '能量中心与通道分布', lines: [
      ...bulletList(kvLines([
        [`已定义中心（${data.definedCenters.length}/9）`, centerList(data.definedCenters)],
        [`开放中心（${data.undefinedCenters.length}/9）`, centerList(data.undefinedCenters)],
      ])),
      `- 已定义通道（${channels.length}/36）：`, ...(channels.length ? channels : [copy.noChannels]),
      ...bulletList([
        circuit && (circuit.totalDefinedChannels
          ? kvLine('回路平衡（按已定义通道，整合计入个体）', fmtShare(CIRCUIT_GROUP_LABELS, circuit.groups)) : copy.noCircuit),
        circuit?.totalDefinedChannels ? kvLine('子回路', fmtShare(SUBCIRCUIT_LABELS, circuit.subcircuits)) : '',
        kvLine('黑红双色闸门', dual.join('、') || '无'), kvLine('悬空闸门', hanging.join('、') || '无'),
      ]),
    ] },
    { title: '双人人类图合图（通道与中心叠加）', lines: compositePrompt(data) },
    { title: '每日过境叠加', lines: [kvLine('参考时刻', formatHdUtc(transit.referenceTimeUtc)), ...bulletList(transit.status === 'ok' ? [
      kvLine('十三星体', transit.transitActivations.map(fmtAct).join(' ｜ ')),
      `电磁接通：${fmtChannels(transit.electromagneticChannels)}｜妥协：${fmtChannels(transit.compromiseChannels)}｜纯过境通道：${fmtChannels(transit.pureTransitChannels)}｜本命新增通道：${fmtChannels(transit.natalNewChannels)}`,
      `${transit.shiftSummary.replace(CENTERS_META.g.nameZh, centerName('g'))}。`,
    ] : [reference.returnStatus.out_of_range + '。'])] },
    { title: '四大生命回归', lines: returnPrompt(data) },
    { title: '黑/个性（意识）与红/设计（潜意识）13 星激活', lines: bulletList(kvLines([
      ['个性（黑）', data.personality.map(fmtAct).join(' ｜ ')], ['设计（红）', data.design.map(fmtAct).join(' ｜ ')],
    ])) },
    { lines: [school] }, { title: '任务', lines: [reference.tasks[data.mode]] },
    { title: '限制', lines: [data.limitations.join('\n').replace('Color/Tone', '色阶或音阶')] },
    { lines: [`【问题】\n${question}`] },
  ]) };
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
  };
}

export async function promptForSavedHumanDesign(
  data: unknown,
  source: Source,
  question: string,
  options?: Input['prompt'],
  savedCurrentTime?: string,
) {
  const referenceTime = typeof savedCurrentTime === 'string' && Number.isFinite(Date.parse(savedCurrentTime)) ? savedCurrentTime : undefined;
  const expected = await calculateHumanDesignData(source, referenceTime);
  if (!sameJsonValue(data, expected, 1e-9)) {
    throw new Error('人类图盘面与保存的出生资料不一致。');
  }
  const fallback = source.prompt ? { ...source.prompt } : undefined;
  return renderHumanDesignPrompt(expected, question, options ?? fallback);
}
