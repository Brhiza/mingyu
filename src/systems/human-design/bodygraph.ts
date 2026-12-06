import copy from './data/human-design-interpretation.json';
import type { Engine } from 'caelus';
import { normalizeLongitude } from '../astronomy/circle-math';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { mod360, signedAngleDiff } from './cycles';
import { calculateCircuitryBalance } from './circuitry';
import {
  AUTHORITY_META,
  CENTERS_META,
  CHANNELS,
  CROSSES_BY_SUN_GATE,
  DEFINITION_META,
  GATES_META,
  MOTOR_CENTERS,
  PHS_COLORS,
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
} from './constants';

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

export type BodyGraphActivation = Pick<PlanetaryActivation, 'body' | 'gate' | 'line' | 'color' | 'tone' | 'base'>;
export interface BodyGraphAnalysisInput {
  personalityActivations: readonly BodyGraphActivation[];
  designActivations: readonly BodyGraphActivation[];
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
    const sampledSpeed = pos?.speed ?? (normalizeLongitude(engine.longitude('sun', jd + 0.25) - engine.longitude('sun', jd - 0.25) + 540) - 180) / 0.5;
    const speed = sampledSpeed > 0.5 && sampledSpeed < 1.5 ? sampledSpeed : 0.98564736;
    const candidate = jd - err / speed;
    jd = candidate > lo && candidate < hi ? candidate : 0.5 * (lo + hi);
  }

  return { designJdUt: jd, targetSunLon, actualSunLon, errorDeg: err };
}

export const centerIds = Object.keys(CENTERS_META) as CenterId[];
const definitions = copy.definitions as readonly DefinitionId[];

export function deriveBodyGraphDefinition(definedChannels: readonly ChannelMeta[]) {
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
