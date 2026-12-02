import { mod, type Engine } from 'caelus';
import { embeddedEphemeris } from './astrology/ephemeris';
import { timestampToJulianDay } from './astronomy/ephemeris';
import type { z } from 'zod';
import { sameJsonValue } from '../json-value';
import { formatSchoolGuidance } from '../prompt-selection';
import type { humanDesignInput } from '../schema';
import { createTimezoneOffsetReader } from './huangji/civil-time';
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
  type CrossAngleId,
  type DefinitionId,
  type HdBodyKey,
  type HumanDesignTypeId,
  type InnerAuthorityId,
  type ProfileCode,
  type QuarterId,
} from './human-design/constants';

export type CaelusBody =
  | 'sun'
  | 'moon'
  | 'mercury'
  | 'venus'
  | 'mars'
  | 'jupiter'
  | 'saturn'
  | 'uranus'
  | 'neptune'
  | 'pluto'
  | 'chiron'
  | 'mean_node'
  | 'true_node';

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
function returnLongitudeAt(body: ReturnBody, utcMs: number) {
  const cache = returnLongitudeCache[body];
  const cached = cache.get(utcMs);
  if (cached !== undefined) return cached;
  const longitude = embeddedEphemeris.longitude(body, timestampToJulianDay(utcMs));
  if (cache.size >= 2048) cache.delete(cache.keys().next().value!);
  cache.set(utcMs, longitude);
  return longitude;
}

const exactReturnCache = new Map<string, PlanetaryReturnResult>();
function findExactReturns(
  body: ReturnBody, target: number | null, start: number, end: number, stepDays: number, useOuterIndex = false,
): PlanetaryReturnResult {
  // Reference-time comparisons still run on each request. The same target and
  // search bounds yield the same exact passes even as the reference clock moves.
  const key = JSON.stringify([body, target, start, end, stepDays, useOuterIndex]);
  let result = exactReturnCache.get(key);
  if (!result) {
    result = findExactLongitudePasses(body, target, start, end, returnLongitudeAt, stepDays, useOuterIndex);
    if (exactReturnCache.size >= 512) exactReturnCache.delete(exactReturnCache.keys().next().value!);
    exactReturnCache.set(key, result);
  }
  const passes = result.passes.map((pass) => ({ ...pass }));
  return { ...result, passes, primaryPass: passes[0] ?? null };
}

export const HUMAN_DESIGN_SCHOOL_LABELS = {
  rave: {
    label: '经典机械图谱派',
    task: '以类型、人生策略与内在权威为核心执行指令，辅以已定义通道、悬空闸门与非我中心陷阱给出实操建议。',
    basis: '经典人类图机械结构（9 中心、36 通道、12 人生角色与 192 轮回交叉）',
  },
  'gene-keys': {
    label: '基因天命转化派（阴影→天赋→悉地）',
    task: '重点围绕个性/设计太阳地球四核心闸门及主要通道，剖析限制性阴影习惯向建设性天赋潜能转化的路径。',
    basis: '64 闸门对应的阴影-天赋转化脉络（严格围绕实算闸门号展开）',
  },
  phs: {
    label: '初级健康与环境变量派',
    task: '聚焦四箭头变量（消化/环境/视角/动机），说明饮食吸收节奏、最适物理环境、专注习惯与原生心理动因。',
    basis: '太阳/地球与南北交点的 色阶（1–6）与音阶（1–6，区分左箭头和右箭头）',
  },
} as const;

export { mod360, signedAngleDiff } from './human-design/cycles';

function pad2(n: number): string {
  return String(Math.trunc(n)).padStart(2, '0');
}

function pad3(n: number): string {
  return String(Math.trunc(n)).padStart(3, '0');
}

export function julianDayToUtcIso(jdUt: number): string {
  const jdPlusHalf = jdUt + 0.5;
  const z = Math.floor(jdPlusHalf);
  const f = jdPlusHalf - z;

  let a = z;
  if (z >= 2299161) {
    const alpha = Math.floor((z - 1867216.25) / 36524.25);
    a = z + 1 + alpha - Math.floor(alpha / 4);
  }

  const b = a + 1524;
  const c = Math.floor((b - 122.1) / 365.25);
  const d = Math.floor(365.25 * c);
  const e = Math.floor((b - d) / 30.6001);

  const day = b - d - Math.floor(30.6001 * e);
  const month = e < 14 ? e - 1 : e - 13;
  const year = month > 2 ? c - 4716 : c - 4715;

  const totalMs = Math.round(f * 86_400_000);
  const clampedMs = Math.min(86_399_999, Math.max(0, totalMs));
  const hour = Math.floor(clampedMs / 3_600_000);
  const minute = Math.floor((clampedMs % 3_600_000) / 60_000);
  const second = Math.floor((clampedMs % 60_000) / 1_000);
  const ms = clampedMs % 1_000;

  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}.${pad3(ms)}Z`;
}

export function julianDayToLocalIso(jdUt: number, tzOffsetMinutes: number): string {
  const localJd = jdUt + tzOffsetMinutes / 1440;
  const utcPart = julianDayToUtcIso(localJd).slice(0, -1);
  const sign = tzOffsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(Math.trunc(tzOffsetMinutes));
  return `${utcPart}${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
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

  return {
    gate,
    line,
    color,
    tone,
    base,
    gateLine: `${gate}.${line}`,
    fullCode: `${gate}.${line}.${color}.${tone}.${base}`,
  };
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

  return {
    designJdUt: jd,
    targetSunLon,
    actualSunLon,
    errorDeg: err,
  };
}

type NodeType = 'true_node' | 'mean_node';
const activationCache: Record<NodeType, Map<number, PlanetaryActivation[]>> = {
  true_node: new Map(), mean_node: new Map(),
};
function computeThirteenActivations(engine: Engine, jdUt: number, nodeType: NodeType): PlanetaryActivation[] {
  const cache = activationCache[nodeType];
  const cached = cache.get(jdUt);
  if (cached) return cached.map((activation) => ({ ...activation }));
  const sunPos = engine.position('sun', jdUt, { zodiac: 'tropical' });
  const nodePos = engine.position(nodeType, jdUt, { zodiac: 'tropical' });

  const sampleMap: Record<HdBodyKey, { lon: number; retrograde: boolean }> = {
    sun: { lon: sunPos.lon, retrograde: sunPos.retrograde },
    earth: { lon: mod360(sunPos.lon + 180), retrograde: sunPos.retrograde },
    north_node: { lon: nodePos.lon, retrograde: nodePos.retrograde },
    south_node: { lon: mod360(nodePos.lon + 180), retrograde: nodePos.retrograde },
    moon: engine.position('moon', jdUt, { zodiac: 'tropical' }),
    mercury: engine.position('mercury', jdUt, { zodiac: 'tropical' }),
    venus: engine.position('venus', jdUt, { zodiac: 'tropical' }),
    mars: engine.position('mars', jdUt, { zodiac: 'tropical' }),
    jupiter: engine.position('jupiter', jdUt, { zodiac: 'tropical' }),
    saturn: engine.position('saturn', jdUt, { zodiac: 'tropical' }),
    uranus: engine.position('uranus', jdUt, { zodiac: 'tropical' }),
    neptune: engine.position('neptune', jdUt, { zodiac: 'tropical' }),
    pluto: engine.position('pluto', jdUt, { zodiac: 'tropical' }),
  };

  const activations = PLANET_ORDER.map((body) => {
    const meta = PLANET_META[body];
    const { lon, retrograde } = sampleMap[body];
    const sub = longitudeToGateSubstructure(lon);
    return {
      body,
      symbol: meta.symbol,
      nameZh: meta.nameZh,
      nameEn: meta.nameEn,
      lon: Number(mod360(lon).toFixed(4)),
      retrograde,
      center: GATES_META[sub.gate].center,
      ...sub,
    };
  });
  if (cache.size >= 256) cache.delete(cache.keys().next().value!);
  cache.set(jdUt, activations);
  return activations.map((activation) => ({ ...activation }));
}

export interface BodyGraphAnalysisInput {
  personalityActivations: ReadonlyArray<{ body: HdBodyKey; gate: number; line: number; color: number; tone: number; base: number }>;
  designActivations: ReadonlyArray<{ body: HdBodyKey; gate: number; line: number; color: number; tone: number; base: number }>;
}

function deriveBodyGraphDefinition(definedChannels: readonly ChannelMeta[]) {
  const definedCenterSet = new Set<CenterId>();
  const adjacency = new Map<CenterId, Set<CenterId>>();
  for (const ch of definedChannels) {
    const [c1, c2] = ch.centers;
    definedCenterSet.add(c1);
    definedCenterSet.add(c2);
    if (!adjacency.has(c1)) adjacency.set(c1, new Set());
    if (!adjacency.has(c2)) adjacency.set(c2, new Set());
    adjacency.get(c1)!.add(c2);
    adjacency.get(c2)!.add(c1);
  }

  const allCenterIds = Object.keys(CENTERS_META) as CenterId[];
  const definedCenters = allCenterIds.filter((c) => definedCenterSet.has(c));
  const undefinedCenters = allCenterIds.filter((c) => !definedCenterSet.has(c));

  const visited = new Set<CenterId>();
  const components: CenterId[][] = [];
  const centerComponentIdx = new Map<CenterId, number>();

  for (const center of definedCenters) {
    if (visited.has(center)) continue;
    const queue: CenterId[] = [center];
    const comp: CenterId[] = [];
    visited.add(center);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      centerComponentIdx.set(curr, components.length);
      comp.push(curr);
      for (const next of adjacency.get(curr) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    components.push(comp);
  }

  const definitionId: DefinitionId =
    components.length === 0
      ? 'none'
      : components.length === 1
      ? 'single'
      : components.length === 2
      ? 'split'
      : components.length === 3
      ? 'tripleSplit'
      : 'quadrupleSplit';

  const throatComp = centerComponentIdx.get('throat');
  const motorConnectedToThroat =
    throatComp !== undefined &&
    Array.from(MOTOR_CENTERS).some((m) => centerComponentIdx.get(m) === throatComp);

  let typeId: HumanDesignTypeId;
  if (definedCenters.length === 0) {
    typeId = 'reflector';
  } else if (definedCenterSet.has('sacral')) {
    typeId = motorConnectedToThroat ? 'manifestingGenerator' : 'generator';
  } else if (motorConnectedToThroat) {
    typeId = 'manifestor';
  } else {
    typeId = 'projector';
  }

  let authorityId: InnerAuthorityId;
  if (definedCenters.length === 0) {
    authorityId = 'lunar';
  } else if (definedCenterSet.has('solarPlexus')) {
    authorityId = 'emotional';
  } else if (definedCenterSet.has('sacral')) {
    authorityId = 'sacral';
  } else if (definedCenterSet.has('spleen')) {
    authorityId = 'splenic';
  } else if (definedCenterSet.has('heart')) {
    const heartComp = centerComponentIdx.get('heart');
    authorityId = throatComp !== undefined && heartComp === throatComp
      ? 'egoManifested'
      : 'egoProjected';
  } else if (definedCenterSet.has('g')) {
    authorityId = 'selfProjected';
  } else {
    authorityId = 'mental';
  }

  return { definedCenters, undefinedCenters, components, typeId, authorityId, definitionId };
}

export function analyzeBodyGraphFromActivations(input: BodyGraphAnalysisInput) {
  const gatePMap = new Map<number, HdBodyKey[]>();
  const gateDMap = new Map<number, HdBodyKey[]>();

  for (const act of input.personalityActivations) {
    const list = gatePMap.get(act.gate) ?? [];
    list.push(act.body);
    gatePMap.set(act.gate, list);
  }
  for (const act of input.designActivations) {
    const list = gateDMap.get(act.gate) ?? [];
    list.push(act.body);
    gateDMap.set(act.gate, list);
  }

  const allActivatedGateSet = new Set<number>([...gatePMap.keys(), ...gateDMap.keys()]);

  const definedChannels: DefinedChannelInfo[] = [];
  const channelGateSet = new Set<number>();

  for (const ch of CHANNELS) {
    const [g1, g2] = ch.gates;
    if (allActivatedGateSet.has(g1) && allActivatedGateSet.has(g2)) {
      const pGates: number[] = [];
      const dGates: number[] = [];
      if (gatePMap.has(g1)) pGates.push(g1);
      if (gatePMap.has(g2)) pGates.push(g2);
      if (gateDMap.has(g1)) dGates.push(g1);
      if (gateDMap.has(g2)) dGates.push(g2);
      definedChannels.push({
        ...copyChannelMeta(ch),
        personalityGates: pGates,
        designGates: dGates,
      });
      channelGateSet.add(g1);
      channelGateSet.add(g2);
    }
  }

  const { definedCenters, undefinedCenters, components, typeId, authorityId, definitionId } =
    deriveBodyGraphDefinition(definedChannels);

  const activatedGates: GateActivationSummary[] = Array.from(allActivatedGateSet)
    .sort((a, b) => a - b)
    .map((gate) => {
      const pBodies = gatePMap.get(gate) ?? [];
      const dBodies = gateDMap.get(gate) ?? [];
      const meta = GATES_META[gate];
      return {
        gate,
        center: meta.center,
        nameZh: meta.nameZh,
        nameEn: meta.nameEn,
        hexagramZh: meta.hexagramZh,
        personalityBodies: pBodies,
        designBodies: dBodies,
        activationColor:
          pBodies.length > 0 && dBodies.length > 0
            ? 'both'
            : pBodies.length > 0
            ? 'personality'
            : 'design',
      };
    });

  const hangingGates = activatedGates.filter((g) => !channelGateSet.has(g.gate));

  const pSun = input.personalityActivations.find((a) => a.body === 'sun');
  const pEarth = input.personalityActivations.find((a) => a.body === 'earth');
  const dSun = input.designActivations.find((a) => a.body === 'sun');
  const dEarth = input.designActivations.find((a) => a.body === 'earth');
  const pNode = input.personalityActivations.find((a) => a.body === 'north_node');
  const dNode = input.designActivations.find((a) => a.body === 'north_node');

  if (!pSun || !pEarth || !dSun || !dEarth || !pNode || !dNode) {
    throw new Error('人类图缺少必要的太阳/地球/交点星历数据。');
  }

  const profileCode = `${pSun.line}/${dSun.line}` as ProfileCode;
  const profileMeta = PROFILES_META[profileCode];
  if (!profileMeta) {
    throw new Error(`无效人类图人生角色组合：${profileCode}`);
  }

  const angle: CrossAngleId = profileMeta.angle;
  const crossNames = CROSSES_BY_SUN_GATE[pSun.gate][angle];
  const quarter: QuarterId = GATES_META[pSun.gate].quarter;
  const quarterMeta = QUARTER_META[quarter];
  const angleZh = angle === 'rightAngle' ? '右角度' : angle === 'juxtaposition' ? '并列' : '左角度';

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
    type: {
      id: typeId,
      nameZh: tMeta.nameZh,
      nameEn: tMeta.nameEn,
      strategyZh: tMeta.strategyZh,
      signatureZh: tMeta.signatureZh,
      notSelfZh: tMeta.notSelfZh,
    },
    authority: {
      id: authorityId,
      nameZh: aMeta.nameZh,
      nameEn: aMeta.nameEn,
      guidanceZh: aMeta.guidanceZh,
    },
    definition: {
      id: definitionId,
      nameZh: dMeta.nameZh,
      nameEn: dMeta.nameEn,
      componentCount: components.length,
      components,
    },
    profile: {
      code: profileCode,
      nameZh: profileMeta.nameZh,
      nameEn: profileMeta.nameEn,
      personalitySunLine: pSun.line,
      designSunLine: dSun.line,
    },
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
    variables: {
      code: variablesCode,
      determination,
      environment,
      motivation,
      perspective,
    },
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
  const clock = {
    year: birth.year,
    month: birth.month,
    day: birth.day,
    hour: birth.hour,
    minute: birth.minute,
    second: birth.second ?? 0,
    timezone: birth.timezone,
    timeZoneId: birth.timeZoneId,
    ...(birth.useTrueSolarTime ? { timeStandard: 'true-solar' as const, longitude: birth.longitude } : {}),
  };
  const resolved = resolveBirthClock(clock);
  const corrected = await correctBirthClock(clock, resolved);
  const natalJdUt = timestampToJulianDay(resolved.utcTimestamp);
  const offsetAt = birth.timeZoneId ? createTimezoneOffsetReader(birth.timeZoneId) : () => resolved.timezone;
  const tzOffsetMinutes = Math.round(offsetAt(resolved.utcTimestamp) * 60);
  const nodeType = nodeModel === 'mean' ? 'mean_node' : 'true_node';

  const engine = embeddedEphemeris;
  const natalSunLon = returnLongitudeAt('sun', resolved.utcTimestamp);
  const designRoot = solveDesignJulianDay(natalJdUt, natalSunLon, engine);

  const designUtcIso = julianDayToUtcIso(designRoot.designJdUt);
  const designOffsetMinutes = Math.round(offsetAt(Date.parse(designUtcIso)) * 60);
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
      natalLocalIso: julianDayToLocalIso(natalJdUt, tzOffsetMinutes),
      designJdUt: Number(designRoot.designJdUt.toFixed(8)),
      designUtcIso,
      designLocalIso: julianDayToLocalIso(designRoot.designJdUt, designOffsetMinutes),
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

function getCenterRatioLabelZh(definedCount: number, openCount: number): string {
  if (definedCount === 9 && openCount === 0) return '9-0 完整闭合';
  if (definedCount === 8 && openCount === 1) return '8-1 协奏玩耍';
  if (definedCount === 7 && openCount === 2) return '7-2 留有呼吸';
  if (definedCount === 6 && openCount === 3) return '6-3 独立空间';
  return `${definedCount}-${openCount} 各自自由`;
}

function buildCompositeHumanDesign(
  person1Name: string,
  p1: SingleHdChart,
  person2Name: string,
  p2: SingleHdChart,
) {
  const gates1 = new Set(p1.activatedGates.map((g) => g.gate));
  const gates2 = new Set(p2.activatedGates.map((g) => g.gate));

  const electromagnetic: CompositeChannelItem[] = [];
  const companionship: CompositeChannelItem[] = [];
  const dominance: CompositeChannelItem[] = [];
  const compromise: CompositeChannelItem[] = [];
  const combinedDefinedCenterSet = new Set<CenterId>();

  const categories = { electromagnetic, companionship, dominance, compromise };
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

  const allCenters = Object.keys(CENTERS_META) as CenterId[];
  const def1 = new Set(p1.definedCenters);
  const def2 = new Set(p2.definedCenters);
  const combinedDefinedCenters = allCenters.filter((c) => combinedDefinedCenterSet.has(c));
  const combinedOpenCenters = allCenters.filter((c) => !combinedDefinedCenterSet.has(c));
  const newlyDefinedCenters = combinedDefinedCenters.filter((c) => !def1.has(c) && !def2.has(c));
  const sharedDefinedCenters = combinedDefinedCenters.filter((c) => def1.has(c) && def2.has(c));
  const singleDefinedCenters = combinedDefinedCenters.filter(
    (c) => (def1.has(c) && !def2.has(c)) || (!def1.has(c) && def2.has(c)),
  );
  const centerRatio = `${combinedDefinedCenters.length}-${combinedOpenCenters.length}`;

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
    centerRatioLabelZh: getCenterRatioLabelZh(
      combinedDefinedCenters.length,
      combinedOpenCenters.length,
    ),
    combinedDefinedCenters,
    combinedOpenCenters,
    newlyDefinedCenters,
    sharedDefinedCenters,
    singleDefinedCenters,
    channels: {
      electromagnetic,
      companionship,
      dominance,
      compromise,
    },
  };
}

export async function calculateHumanDesignData(source: Source, defaultReferenceTime = new Date().toISOString()) {
  return calculateHumanDesignContract(source, defaultReferenceTime);
}

export async function calculateHumanDesignContract(
  source: Source,
  defaultReferenceTime: string,
  contract?: Parameters<typeof calculateLifeReturns>[5],
) {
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
  }, contract, deriveBodyGraphDefinition);

  const limitations = [
    '设计时间（红字/潜意识）按太阳黄经精确回溯 -88.0°（非固定减 88 天）结合真实星历推算。',
    '闸门、中心与内在权威由 36 条通道无向连通性严格判定，悬空闸门不点亮能量中心。',
    ...(birth.coordinateAccuracy && birth.coordinateAccuracy === 'user-provided'
      ? []
      : ['若出生分钟处于闸门/爻或变量色阶或音阶 临界边缘，需以精确医院记录时间为准。']),
  ];

  return {
    mode: composite ? ('synastry' as const) : ('single' as const),
    input: {
      birth,
      ...(source.birth2 ? { birth2: source.birth2 } : {}),
      ...(source.options ? { options: source.options } : {}),
      ...(source.referenceTime ? { referenceTime: source.referenceTime } : {}),
      ...(source.prompt ? { prompt: source.prompt } : {}),
    },
    basis: p1.basis,
    personality: p1.personality,
    design: p1.design,
    type: p1.type,
    authority: p1.authority,
    definition: p1.definition,
    profile: p1.profile,
    incarnationCross: p1.incarnationCross,
    variables: p1.variables,
    circuitryBalance: p1.circuitryBalance,
    definedCenters: p1.definedCenters,
    undefinedCenters: p1.undefinedCenters,
    definedChannels: p1.definedChannels,
    activatedGates: p1.activatedGates,
    hangingGates: p1.hangingGates,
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

function formatHumanDesignPrompt(
  data: HumanDesignData,
  question: string,
  options?: Input['prompt'],
  shape?: Record<string, unknown>,
) {
  const hasCircuitry = shape ? Object.hasOwn(shape, 'circuitryBalance') : true;
  const hasTransit = shape ? Boolean(shape.transitOverlay) : true;
  const hasReturns = shape ? Boolean(shape.lifeReturns) : true;
  const transit = data.transitOverlay;
  const hasNatalNew = transit?.status === 'ok' ? Object.hasOwn(transit, 'natalNewChannels') : true;

  const birth = data.input.birth;
  const meta = [
    birth.name?.trim() ? `称谓：${birth.name.trim()}` : '',
    birth.gender === 'male' ? '性别：男' : birth.gender === 'female' ? '性别：女' : '',
    birth.locationName?.trim() ? `出生地：${birth.locationName.trim()}` : '',
  ].filter(Boolean);

  const centerName = (id: CenterId) => id === 'g' ? '自我与方向中心' : CENTERS_META[id].nameZh;
  const centerListZh = (ids: CenterId[]) =>
    ids.length > 0 ? ids.map(centerName).join('、') : '无';
  const zhOnly = (label: string) => label.replace(/（[A-Za-z][A-Za-z &/-]*）/g, '');

  const channelLines = data.definedChannels.length > 0
    ? data.definedChannels
        .map(
          (ch) =>
            `- ${ch.id} ${ch.nameZh}（${centerName(ch.centers[0])}↔${centerName(ch.centers[1])}）`,
        )
        .join('\n')
    : '- 无已定义通道（全开放反映者结构）';

  const fmtAct = (p: PlanetaryActivation) =>
    `${p.symbol}${p.nameZh}： ${p.gateLine}（${GATES_META[p.gate].hexagramZh}${p.retrograde ? ' ℞' : ''}）`;

  const dualGates = data.activatedGates
    .filter((g) => g.activationColor === 'both')
    .map((g) => `${g.gate}（${g.nameZh}）`)
    .join('、') || '无';

  const hangingStr = data.hangingGates
    .map((g) => `${g.gate}（${g.nameZh}／${g.activationColor === 'both' ? '双色' : g.activationColor === 'personality' ? '黑' : '红'}）`)
    .join('、') || '无';

  const schoolSection = formatSchoolGuidance(options?.schools, HUMAN_DESIGN_SCHOOL_LABELS, {
    heading: '解读流派',
    basisLabel: '体系依据',
  });
  const digestLines = buildMethodSituationDigest('human-design', data, question);

  const compositeBlock = data.composite
    ? (() => {
        const comp = data.composite;
        const fmtCh = (c: CompositeChannelItem) => {
          if (c.kind === 'electromagnetic') {
            return `${c.id} ${c.nameZh}（${comp.person1Name}出${c.person1Gates.join(',')} + ${comp.person2Name}出${c.person2Gates.join(',')}）`;
          }
          if (c.kind === 'dominance' || c.kind === 'compromise') {
            const leader = c.dominantSide === 'person1' ? comp.person1Name : comp.person2Name;
            return `${c.id} ${c.nameZh}（${leader}整条主导）`;
          }
          return `${c.id} ${c.nameZh}`;
        };
        return [
          `【双人人类图合图（通道与中心叠加）】`,
          `- 双方配置：${comp.person1Name}（${data.type.nameZh} · ${data.profile.code} · ${data.authority.nameZh}）× ${comp.person2Name}（${comp.person2.type.nameZh} · ${comp.person2.profile.code} · ${comp.person2.authority.nameZh}）`,
          `- 合图中心格局：${comp.centerRatioLabelZh}（共定义 ${comp.combinedDefinedCenters.length} / 开放 ${comp.combinedOpenCenters.length}）`,
          `- 合图新点亮中心：${centerListZh(comp.newlyDefinedCenters)} ｜ 共同定义中心：${centerListZh(comp.sharedDefinedCenters)} ｜ 仍开放中心：${centerListZh(comp.combinedOpenCenters)}`,
          `- 电磁吸引通道（${comp.channels.electromagnetic.length} 条，各自一端接通）：${comp.channels.electromagnetic.map(fmtCh).join('；') || '无'}`,
          `- 伴侣共鸣通道（${comp.channels.companionship.length} 条，双方皆整条拥有）：${comp.channels.companionship.map(fmtCh).join('；') || '无'}`,
          `- 主导牵引通道（${comp.channels.dominance.length} 条，单方整条覆盖空白）：${comp.channels.dominance.map(fmtCh).join('；') || '无'}`,
          `- 妥协磨合通道（${comp.channels.compromise.length} 条，完整通道覆半条）：${comp.channels.compromise.map(fmtCh).join('；') || '无'}`,
        ].join('\n');
      })()
    : '';

  const arrow = (value: VariableArrow) =>
    hasCircuitry
      ? `${value.direction === 'L' ? '左' : '右'}／${zhOnly(value.colorNameZh)}（Color ${value.color}，Tone ${value.tone}）`
      : `${value.direction === 'L' ? '左' : '右'}／${zhOnly(value.colorNameZh)}`;
  const fmtChannels = (channels: TransitChannelResult[]) =>
    channels.map((channel) => `${channel.id} ${channel.nameZh}`).join('、') || '无';
  const fmtReturn = (label: string, result: PlanetaryReturnResult) => {
    const status = {
      ok: '',
      partial_range: '部分搜寻窗口超出星历范围',
      out_of_range: '超出星历范围（1900–2100 年）',
      not_found: '窗口内未找到精确交会',
    }[result.status];
    const passes = result.passes.map((pass) =>
      `${formatHdUtc(pass.exactTimeUtc)} ${pass.direction === 'direct' ? '顺行' : hasCircuitry && pass.direction === 'stationary' ? '停驻' : '逆行'}`);
    return `- ${label}：${[...passes, status].filter(Boolean).join('；')}`;
  };
  const transitBlock = hasTransit ? [
    `【每日过境叠加】\n参考时刻：${formatHdUtc(transit.referenceTimeUtc)}`,
    ...(transit.status === 'ok' ? [
      `- 十三星体：${transit.transitActivations.map(fmtAct).join(' ｜ ')}`,
      hasNatalNew
        ? `- 电磁接通：${fmtChannels(transit.electromagneticChannels)}｜妥协：${fmtChannels(transit.compromiseChannels)}｜纯过境通道：${fmtChannels(transit.pureTransitChannels)}｜本命新增通道：${fmtChannels(transit.natalNewChannels)}`
        : `- 电磁接通：${fmtChannels(transit.electromagneticChannels)}｜纯过境通道：${fmtChannels(transit.pureTransitChannels)}`,
      `- ${transit.shiftSummary.replace(CENTERS_META.g.nameZh, centerName('g'))}。`,
    ] : ['- 超出星历范围（1900–2100 年）。']),
  ].join('\n') : '';

  const lifeReturns = data.lifeReturns;
  const solarReturn = lifeReturns?.solarReturn;
  const core = solarReturn?.coreGates;
  const returnsBlock = hasReturns && lifeReturns && solarReturn ? [
    '【四大生命回归】',
    solarReturn.status === 'before_birth'
      ? '- 太阳回归：参考时刻早于出生，尚无个人太阳回归。'
      : fmtReturn(`${solarReturn.year} 年太阳回归`, solarReturn.personalityReturn),
    ...(solarReturn.designReturn ? [fmtReturn('设计太阳回归', solarReturn.designReturn)] : []),
    ...(solarReturn.upcomingDesignReturn ? [
      fmtReturn(`${solarReturn.upcomingDesignReturn.year} 年回归前设计太阳入点`, solarReturn.upcomingDesignReturn.designReturn),
    ] : []),
    ...(core ? [
      `- 回归核心：太阳 ${core.sunGate}.${core.sunLine}、地球 ${core.earthGate}.${core.earthLine}、北交点 ${core.northNodeGate}、南交点 ${core.southNodeGate}｜轮回交叉 ${solarReturn.incarnationCrossAngleZh}`,
      `- 回归新增通道：${fmtChannels(solarReturn.newlyBridgedChannels)}`,
      ...(solarReturn.composite ? [
        `- 本命与回归合图：${solarReturn.composite.definedCenters.map(centerName).join('、') || '无定义中心'}；${TYPE_META[solarReturn.composite.type].nameZh}／${AUTHORITY_META[solarReturn.composite.authority].nameZh}／${DEFINITION_META[solarReturn.composite.definition].nameZh}`,
        `- 交点主题：${solarReturn.lunarNodesTheme!.map(({ node, gate, line }) => `${PLANET_META[node].nameZh} ${gate}.${line} ${GATES_META[gate].nameZh}`).join('；')}`,
      ] : []),
    ] : []),
    fmtReturn('第一次土星回归', lifeReturns.saturnReturns[0]),
    fmtReturn('第二次土星回归', lifeReturns.saturnReturns[1]),
    fmtReturn('天王星对分', lifeReturns.uranusOpposition),
    fmtReturn('凯龙星回归', lifeReturns.chironReturn),
  ].join('\n') : '';

  const formatCircuitShares = <Key extends string>(labels: Record<Key, string>, shares: Record<Key, { count: number; ratio: number }>) =>
    (Object.keys(labels) as Key[]).map((key) => `${labels[key]} ${shares[key].count} 条（${(shares[key].ratio * 100).toFixed(1)}%）`).join('、');
  const { circuitryBalance } = data;
  const circuitry = hasCircuitry && circuitryBalance
    ? (circuitryBalance.totalDefinedChannels
      ? `- 回路平衡（按已定义通道，整合计入个体）：${formatCircuitShares(CIRCUIT_GROUP_LABELS, circuitryBalance.groups)}\n- 子回路：${formatCircuitShares(SUBCIRCUIT_LABELS, circuitryBalance.subcircuits)}`
      : '- 回路平衡：无已定义通道。')
    : '';
  const variableHeading = hasCircuitry ? `- 变量四箭头 ${data.variables.code}` : '- 变量四箭头';

  const text = [
    `【人类图机械图谱】\n${meta.length ? `${meta.join('；')}；` : ''}出生 ${formatHdUtc(data.basis.natalUtcIso)}；设计时间 ${formatHdUtc(data.basis.designUtcIso)}（太阳 -88.0° 回溯 ${data.basis.rollbackDays} 天）；交点：${data.basis.nodeModel === 'true' ? '真交点' : '平交点'}。`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【核心机械架构】\n- 类型：${data.type.nameZh}｜策略：${zhOnly(data.type.strategyZh)}\n- 正念标志 / 非我主题：${zhOnly(data.type.signatureZh)} / ${zhOnly(data.type.notSelfZh)}\n- 内在权威：${data.authority.nameZh} —— ${zhOnly(data.authority.guidanceZh)}\n- 定义：${data.definition.nameZh}（连通区 ${data.definition.componentCount} 块）｜人生角色：${data.profile.code} ${zhOnly(data.profile.nameZh)}\n- 轮回交叉：${data.incarnationCross.summary} · ${data.incarnationCross.quarterZh}\n${variableHeading}：消化 ${arrow(data.variables.determination)}｜环境 ${arrow(data.variables.environment)}｜动机 ${arrow(data.variables.motivation)}｜视角 ${arrow(data.variables.perspective)}`,
    `【能量中心与通道分布】\n- 已定义中心（${data.definedCenters.length}/9）：${centerListZh(data.definedCenters)}\n- 开放中心（${data.undefinedCenters.length}/9）：${centerListZh(data.undefinedCenters)}\n- 已定义通道（${data.definedChannels.length}/36）：\n${channelLines}${circuitry ? `\n${circuitry}` : ''}\n- 黑红双色闸门：${dualGates}\n- 悬空闸门：${hangingStr}`,
    compositeBlock,
    transitBlock,
    returnsBlock,
    `【黑/个性（意识）与红/设计（潜意识）13 星激活】\n- 个性（黑）：${data.personality.map(fmtAct).join(' ｜ ')}\n- 设计（红）：${data.design.map(fmtAct).join(' ｜ ')}`,
    schoolSection,
    `【任务】\n${
      data.composite
        ? '结合双方的类型策略、内在权威差异，以及合图的中心定义格局与四类通道（电磁/伴侣/主导/妥协）说明相处吸引力、互补方式与摩擦调适建议；不混入八字或紫微术语。'
        : '严格依据实算的类型、策略、内在权威、已定义通道与开放中心制约机制解答问题；区分图谱事实与生活实践建议，不混入八字或紫微术语，不对医疗/投资做确定性断言。'
    }`,
    `【限制】\n${data.limitations.join('\n').replace('Color/Tone', '色阶或音阶')}`,
    `【问题】\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { text };
}

function renderHumanDesignPrompt(data: HumanDesignData, question: string, options?: Input['prompt']) {
  return formatHumanDesignPrompt(data, question, options);
}

export function renderHistoricalHumanDesignPrompt(
  savedData: Record<string, unknown>,
  fallback: HumanDesignData,
  question: string,
  options?: Input['prompt'],
) {
  return formatHumanDesignPrompt({ ...fallback, ...savedData } as HumanDesignData, question, options, savedData);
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

async function resolveMatchedHumanDesignData(
  data: unknown,
  source: Source,
  expected: HumanDesignData,
  referenceTime?: string,
): Promise<HumanDesignData | null> {
  const saved = data as Partial<HumanDesignData> | null;
  const legacy = !source.referenceTime && !saved?.transitOverlay && !saved?.lifeReturns;
  const withLegacyOverlay = (chart: HumanDesignData) => {
    const { transitOverlay: overlay } = chart;
    if (overlay.status !== 'ok') return chart;
    const { companionshipChannels, dominanceChannels, compromiseChannels, natalNewChannels, ...prior } = overlay;
    const electromagneticChannels = natalNewChannels.filter(({ natalGatesPresent }) => natalGatesPresent.length === 1)
      .map((channel) => ({ ...copyChannelMeta(channel), kind: 'electromagnetic' as const }));
    return { ...chart, transitOverlay: { ...prior, electromagneticChannels } };
  };
  const legacyOverlay = saved?.transitOverlay?.status === 'ok' && !Object.hasOwn(saved.transitOverlay, 'natalNewChannels');
  const hasCircuitry = saved && Object.hasOwn(saved, 'circuitryBalance');
  const compare = (chart: HumanDesignData) => ({
    ...(legacyOverlay ? withLegacyOverlay(chart) : chart),
    circuitryBalance: hasCircuitry ? chart.circuitryBalance : undefined,
    ...(legacy ? { transitOverlay: undefined, lifeReturns: undefined } : {}),
  });
  if (sameJsonValue(data, compare(expected), 1e-9)) return expected;
  const { lifeReturns: _old, ...staticData } = saved ?? {};
  const { lifeReturns: _new, ...expectedStatic } = compare(expected);
  const savedReference = source.referenceTime ?? referenceTime;
  const matchesStatic = saved?.lifeReturns && savedReference && sameJsonValue(staticData, expectedStatic, 1e-9);
  if (!matchesStatic) return null;
  const birthdayWindow = await calculateHumanDesignContract(source, savedReference, 'birthday-window');
  if (sameJsonValue(data, compare(birthdayWindow), 1e-9)) return birthdayWindow;
  if (
    expected.lifeReturns.solarReturn.status === 'before_birth' ||
    expected.lifeReturns.solarReturn.year === Number(expected.basis.natalUtcIso.slice(0, 4))
  ) {
    const unclipped = await calculateHumanDesignContract(source, savedReference, 'unclipped');
    if (sameJsonValue(data, compare(unclipped), 1e-9)) return unclipped;
  }
  const calendarYear = await calculateHumanDesignContract(source, savedReference, 'calendar-year');
  return sameJsonValue(data, compare(calendarYear), 1e-9) ? calendarYear : null;
}

export async function matchesSavedHumanDesignData(
  data: unknown,
  source: Source,
  expected: HumanDesignData,
  referenceTime?: string,
): Promise<boolean> {
  return Boolean(await resolveMatchedHumanDesignData(data, source, expected, referenceTime));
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
  const matched = await resolveMatchedHumanDesignData(data, source, expected, referenceTime);
  if (!matched) {
    throw new Error('人类图盘面与保存的出生资料不一致。');
  }
  const fallback = source.prompt ? { ...source.prompt } : undefined;
  return renderHumanDesignPrompt(matched, question, options ?? fallback);
}
