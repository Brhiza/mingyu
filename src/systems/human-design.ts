import { Engine } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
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
  mod360,
  signedAngleDiff,
  type PlanetaryReturnResult,
  type TransitChannelResult,
} from './human-design/cycles';
import {
  AUTHORITY_META,
  BASE_WIDTH_DEG,
  CENTERS_META,
  CHANNELS,
  COLOR_WIDTH_DEG,
  CROSSES_BY_SUN_GATE,
  DEFINITION_META,
  GATE_WIDTH_DEG,
  GATES_META,
  LINE_WIDTH_DEG,
  MOTOR_CENTERS,
  PHS_COLORS,
  PLANET_META,
  PLANET_ORDER,
  PROFILES_META,
  QUARTER_META,
  RAVE_MANDALA_ORDER,
  RAVE_MANDALA_START_DEG,
  TONE_WIDTH_DEG,
  TYPE_META,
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

export interface HumanDesignVariables {
  code: string;
  determination: VariableArrow;
  environment: VariableArrow;
  motivation: VariableArrow;
  perspective: VariableArrow;
}

const UNIX_EPOCH_JD = 2_440_587.5;
const MS_PER_DAY = 86_400_000;

let sharedEngine: Engine | null = null;
function getEngine(): Engine {
  if (!sharedEngine) {
    sharedEngine = new Engine(embeddedData);
  }
  return sharedEngine;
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

export function longitudeToGateSubstructure(lonDeg: number): GateSubstructure {
  const offset = mod360(lonDeg - RAVE_MANDALA_START_DEG);

  const gateIdx = Math.min(63, Math.floor(offset / GATE_WIDTH_DEG));
  const gate = RAVE_MANDALA_ORDER[gateIdx];

  const remGate = offset - gateIdx * GATE_WIDTH_DEG;
  const lineIdx = Math.min(5, Math.max(0, Math.floor(remGate / LINE_WIDTH_DEG)));
  const line = lineIdx + 1;

  const remLine = remGate - lineIdx * LINE_WIDTH_DEG;
  const colorIdx = Math.min(5, Math.max(0, Math.floor(remLine / COLOR_WIDTH_DEG)));
  const color = colorIdx + 1;

  const remColor = remLine - colorIdx * COLOR_WIDTH_DEG;
  const toneIdx = Math.min(5, Math.max(0, Math.floor(remColor / TONE_WIDTH_DEG)));
  const tone = toneIdx + 1;

  const remTone = remColor - toneIdx * TONE_WIDTH_DEG;
  const baseIdx = Math.min(4, Math.max(0, Math.floor(remTone / BASE_WIDTH_DEG)));
  const base = baseIdx + 1;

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
  engine: Engine = getEngine(),
): { designJdUt: number; targetSunLon: number; actualSunLon: number; errorDeg: number } {
  const targetSunLon = mod360(natalSunLon - 88.0);
  let lo = natalJdUt - 95.0;
  let hi = natalJdUt - 82.0;

  let jd = natalJdUt - 88.0 / 0.98564736;
  if (jd <= lo || jd >= hi) jd = 0.5 * (lo + hi);

  let actualSunLon = natalSunLon;
  let err = 0;

  for (let iter = 0; iter < 40; iter++) {
    const pos = engine.position('sun', jd, { zodiac: 'tropical' });
    actualSunLon = pos.lon;
    err = signedAngleDiff(actualSunLon, targetSunLon);

    if (err < 0) lo = jd;
    else hi = jd;

    if (Math.abs(err) < 1e-8 || hi - lo < 1e-10) break;

    const speed = pos.speed > 0.5 && pos.speed < 1.5 ? pos.speed : 0.98564736;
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

function computeThirteenActivations(
  engine: Engine,
  jdUt: number,
  nodeType: 'true_node' | 'mean_node',
): PlanetaryActivation[] {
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

  return PLANET_ORDER.map((body) => {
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
        ...ch,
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

  const dir = (tone: number): 'L' | 'R' => (tone <= 3 ? 'L' : 'R');
  const determination: VariableArrow = {
    direction: dir(dSun.tone),
    color: dSun.color,
    colorNameZh: PHS_COLORS.determination[dSun.color],
    tone: dSun.tone,
    base: dSun.base,
  };
  const environment: VariableArrow = {
    direction: dir(dNode.tone),
    color: dNode.color,
    colorNameZh: PHS_COLORS.environment[dNode.color],
    tone: dNode.tone,
    base: dNode.base,
  };
  const motivation: VariableArrow = {
    direction: dir(pSun.tone),
    color: pSun.color,
    colorNameZh: PHS_COLORS.motivation[pSun.color],
    tone: pSun.tone,
    base: pSun.base,
  };
  const perspective: VariableArrow = {
    direction: dir(pNode.tone),
    color: pNode.color,
    colorNameZh: PHS_COLORS.perspective[pNode.color],
    tone: pNode.tone,
    base: pNode.base,
  };
  const variablesCode = `P${motivation.direction}${perspective.direction} D${determination.direction}${environment.direction}`;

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
  const natalJdUt = resolved.utcTimestamp / MS_PER_DAY + UNIX_EPOCH_JD;
  const tzOffsetMinutes = Math.round(resolved.timezone * 60);
  const nodeType = nodeModel === 'mean' ? 'mean_node' : 'true_node';

  const engine = getEngine();
  const natalSunLon = engine.longitude('sun', natalJdUt, { zodiac: 'tropical' });
  const designRoot = solveDesignJulianDay(natalJdUt, natalSunLon, engine);

  const designUtcIso = julianDayToUtcIso(designRoot.designJdUt);
  const designOffsetMinutes = birth.timeZoneId
    ? Math.round(createTimezoneOffsetReader(birth.timeZoneId)(Date.parse(designUtcIso)) * 60)
    : tzOffsetMinutes;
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

  for (const ch of CHANNELS) {
    const [g1, g2] = ch.gates;
    const p1Has1 = gates1.has(g1);
    const p1Has2 = gates1.has(g2);
    const p2Has1 = gates2.has(g1);
    const p2Has2 = gates2.has(g2);
    if (!((p1Has1 || p2Has1) && (p1Has2 || p2Has2))) continue;

    combinedDefinedCenterSet.add(ch.centers[0]);
    combinedDefinedCenterSet.add(ch.centers[1]);

    const p1Gates = [p1Has1 ? g1 : 0, p1Has2 ? g2 : 0].filter((x) => x > 0);
    const p2Gates = [p2Has1 ? g1 : 0, p2Has2 ? g2 : 0].filter((x) => x > 0);
    const p1Full = p1Gates.length === 2;
    const p2Full = p2Gates.length === 2;

    if (!p1Full && !p2Full) {
      electromagnetic.push({
        id: ch.id,
        nameZh: ch.nameZh,
        nameEn: ch.nameEn,
        gates: ch.gates,
        centers: ch.centers,
        kind: 'electromagnetic',
        person1Gates: p1Gates,
        person2Gates: p2Gates,
      });
    } else if (p1Full && p2Full) {
      companionship.push({
        id: ch.id,
        nameZh: ch.nameZh,
        nameEn: ch.nameEn,
        gates: ch.gates,
        centers: ch.centers,
        kind: 'companionship',
        person1Gates: p1Gates,
        person2Gates: p2Gates,
      });
    } else if ((p1Full && p2Gates.length === 0) || (p2Full && p1Gates.length === 0)) {
      dominance.push({
        id: ch.id,
        nameZh: ch.nameZh,
        nameEn: ch.nameEn,
        gates: ch.gates,
        centers: ch.centers,
        kind: 'dominance',
        person1Gates: p1Gates,
        person2Gates: p2Gates,
        dominantSide: p1Full ? 'person1' : 'person2',
      });
    } else {
      compromise.push({
        id: ch.id,
        nameZh: ch.nameZh,
        nameEn: ch.nameEn,
        gates: ch.gates,
        centers: ch.centers,
        kind: 'compromise',
        person1Gates: p1Gates,
        person2Gates: p2Gates,
        dominantSide: p1Full ? 'person1' : 'person2',
        compromisedSide: p1Full ? 'person2' : 'person1',
      });
    }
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
  const birth = source.birth;
  const nodeModel = source.options?.nodeModel ?? 'true';
  const p1 = await computeSingleHumanDesign(birth, nodeModel);
  const p2 = source.birth2 ? await computeSingleHumanDesign(source.birth2, nodeModel) : null;

  const p1Name = birth.name?.trim() || '命主一';
  const p2Name = source.birth2?.name?.trim() || '命主二';
  const composite = p2 ? buildCompositeHumanDesign(p1Name, p1, p2Name, p2) : undefined;

  const referenceMs = Date.parse(source.referenceTime ?? defaultReferenceTime);
  const natalMs = Date.parse(p1.basis.natalUtcIso);
  const engine = getEngine();
  const nodeType = nodeModel === 'mean' ? 'mean_node' : 'true_node';
  const ephemeris = {
    longitudeAt: (body: CaelusBody, utcMs: number) =>
      engine.longitude(body, utcMs / MS_PER_DAY + UNIX_EPOCH_JD, { zodiac: 'tropical' }),
    activationsAt: (utcMs: number) => computeThirteenActivations(engine, utcMs / MS_PER_DAY + UNIX_EPOCH_JD, nodeType),
  };
  const natalGates = p1.activatedGates.map(({ gate }) => gate);
  const transitOverlay = calculateTransitOverlay(referenceMs, natalGates, ephemeris.activationsAt, deriveBodyGraphDefinition);
  const lifeReturns = calculateLifeReturns(natalMs, referenceMs, natalGates, ephemeris, {
    angle: p1.incarnationCross.angle,
    angleZh: p1.incarnationCross.angleZh,
    personality: p1.personality,
    design: p1.design,
  });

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

function renderHumanDesignPrompt(data: HumanDesignData, question: string, options?: Input['prompt']) {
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

  const arrow = (value: VariableArrow) => `${value.direction === 'L' ? '左' : '右'}／${zhOnly(value.colorNameZh)}`;
  const fmtChannels = (channels: TransitChannelResult[]) =>
    channels.map((channel) => `${channel.id} ${channel.nameZh}`).join('、') || '无';
  const fmtReturn = (label: string, result: PlanetaryReturnResult) => {
    const status = {
      ok: '',
      partial_range: '部分搜寻窗口超出星历范围',
      out_of_range: '超出星历范围（1900–2100 年）',
      not_found: '窗口内未找到精确交会',
    }[result.status];
    const passes = result.passes.map((pass) => `${formatHdUtc(pass.exactTimeUtc)} ${pass.direction === 'direct' ? '顺行' : '逆行'}`);
    return `- ${label}：${[...passes, status].filter(Boolean).join('；')}`;
  };
  const transit = data.transitOverlay;
  const transitBlock = [
    `【每日过境叠加】\n参考时刻：${formatHdUtc(transit.referenceTimeUtc)}`,
    ...(transit.status === 'ok' ? [
      `- 十三星体：${transit.transitActivations.map(fmtAct).join(' ｜ ')}`,
      `- 电磁接通：${fmtChannels(transit.electromagneticChannels)}｜纯过境通道：${fmtChannels(transit.pureTransitChannels)}`,
      `- ${transit.shiftSummary.replace(CENTERS_META.g.nameZh, centerName('g'))}。`,
    ] : ['- 超出星历范围（1900–2100 年）。']),
  ].join('\n');

  const { solarReturn, saturnReturns, uranusOpposition, chironReturn } = data.lifeReturns;
  const core = solarReturn.coreGates;
  const returnsBlock = [
    '【四大生命回归】',
    fmtReturn(`${solarReturn.year} 年太阳回归`, solarReturn.personalityReturn),
    ...(solarReturn.designReturn ? [fmtReturn('设计太阳回归', solarReturn.designReturn)] : []),
    ...(core ? [
      `- 回归核心：太阳 ${core.sunGate}.${core.sunLine}、地球 ${core.earthGate}.${core.earthLine}、北交点 ${core.northNodeGate}、南交点 ${core.southNodeGate}｜轮回交叉 ${solarReturn.incarnationCrossAngleZh}`,
      `- 回归新增通道：${fmtChannels(solarReturn.newlyBridgedChannels)}`,
    ] : []),
    fmtReturn('第一次土星回归', saturnReturns[0]),
    fmtReturn('第二次土星回归', saturnReturns[1]),
    fmtReturn('天王星对分', uranusOpposition),
    fmtReturn('凯龙星回归', chironReturn),
  ].join('\n');

  const text = [
    `【人类图机械图谱】\n${meta.length ? `${meta.join('；')}；` : ''}出生 ${formatHdUtc(data.basis.natalUtcIso)}；设计时间 ${formatHdUtc(data.basis.designUtcIso)}（太阳 -88.0° 回溯 ${data.basis.rollbackDays} 天）；交点：${data.basis.nodeModel === 'true' ? '真交点' : '平交点'}。`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【核心机械架构】\n- 类型：${data.type.nameZh}｜策略：${zhOnly(data.type.strategyZh)}\n- 正念标志 / 非我主题：${zhOnly(data.type.signatureZh)} / ${zhOnly(data.type.notSelfZh)}\n- 内在权威：${data.authority.nameZh} —— ${zhOnly(data.authority.guidanceZh)}\n- 定义：${data.definition.nameZh}（连通区 ${data.definition.componentCount} 块）｜人生角色：${data.profile.code} ${zhOnly(data.profile.nameZh)}\n- 轮回交叉：${data.incarnationCross.summary} · ${data.incarnationCross.quarterZh}\n- 变量四箭头：消化 ${arrow(data.variables.determination)}｜环境 ${arrow(data.variables.environment)}｜动机 ${arrow(data.variables.motivation)}｜视角 ${arrow(data.variables.perspective)}`,
    `【能量中心与通道分布】\n- 已定义中心（${data.definedCenters.length}/9）：${centerListZh(data.definedCenters)}\n- 开放中心（${data.undefinedCenters.length}/9）：${centerListZh(data.undefinedCenters)}\n- 已定义通道（${data.definedChannels.length}/36）：\n${channelLines}\n- 黑红双色闸门：${dualGates}\n- 悬空闸门：${hangingStr}`,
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
  const saved = data as Partial<HumanDesignData> | null;
  const referenceTime = typeof savedCurrentTime === 'string' && Number.isFinite(Date.parse(savedCurrentTime)) ? savedCurrentTime : undefined;
  const expected = await calculateHumanDesignData(source, referenceTime);
  const legacy = !source.referenceTime && !saved?.transitOverlay && !saved?.lifeReturns;
  const comparable = legacy ? { ...expected, transitOverlay: undefined, lifeReturns: undefined } : expected;
  if (!sameJsonValue(data, comparable, 1e-9)) throw new Error('人类图盘面与保存的出生资料不一致。');
  const fallback = source.prompt ? { ...source.prompt } : undefined;
  return renderHumanDesignPrompt(expected, question, options ?? fallback);
}
