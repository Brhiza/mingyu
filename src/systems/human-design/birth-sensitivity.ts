import { embeddedEphemeris as engine } from '../astrology/ephemeris';
import { timestampToJulianDay } from '../shared/julian-day';
import { analyzeBodyGraphFromActivations, longitudeToGateSubstructure, solveDesignJulianDay, type PlanetaryActivation } from './bodygraph';
import { PLANET_ORDER, RAVE_MANDALA_START_DEG, TONE_WIDTH_DEG, type HdBodyKey } from './constants';
import { designSunTarget, mod360 } from './cycles';
import { signedDegreesDifference } from '../astronomy/circle-math';
import motion from '../astrolabe/astrolabe-period-tables.json';

type NodeType = 'mean_node' | 'true_node';
type Chart = ReturnType<typeof analyzeBodyGraphFromActivations> & {
  personality: PlanetaryActivation[];
  design: PlanetaryActivation[];
};

// Both the natal chart and the samples use the same axes. Samples need no speed/retrograde calculation.
export function axisSource(body: HdBodyKey, nodeType: NodeType) {
  if (body === 'earth') return 'sun';
  if (body === 'north_node' || body === 'south_node') return nodeType;
  return body;
}

export function axisLongitude(body: HdBodyKey, longitude: number) {
  return body === 'earth' || body === 'south_node' ? mod360(longitude + 180) : longitude;
}

function sampleActivations(jd: number, node: NodeType, designSun?: number) {
  return PLANET_ORDER.map(body => {
    const source = axisSource(body, node);
    const lon = axisLongitude(body, source === 'sun' && designSun !== undefined ? designSun : engine.longitude(source, jd));
    return { body, ...longitudeToGateSubstructure(lon) };
  });
}

/** 在出生和设计各自的物理时间轴上，曲线相对弦的最大偏移为 A·Δt²/8。
 * 设计时刻随太阳单调推进；只细分可能跨爻或四箭头色调的窗口，末级按输入整秒核对。 */
function sensitivityIntervals(birthMs: number, designJd: number, node: NodeType, direction: number) {
  const designAt = new Map([[0, designJd]]);
  const time = (seconds: number, design: boolean) => {
    const jd = timestampToJulianDay(birthMs + direction * seconds * 1000);
    if (!design) return jd;
    const cached = designAt.get(seconds);
    if (cached !== undefined) return cached;
    const solved = solveDesignJulianDay(jd, engine.longitude('sun', jd), engine).designJdUt;
    designAt.set(seconds, solved);
    return solved;
  };
  const cuts = new Set([1, 301]);
  for (const design of [false, true]) for (const body of PLANET_ORDER) {
    const source = axisSource(body, node);
    const acceleration = source === 'mean_node' ? 0 : motion.maxAcceleration[source];
    const watchTone = body === 'sun' || body === 'north_node';
    const width = TONE_WIDTH_DEG * (watchTone ? 1 : 36);
    const solarAxis = design && source === 'sun';
    const at = (jd: number) => axisLongitude(body, solarAxis
      ? designSunTarget(engine.longitude('sun', jd)) : engine.longitude(source, jd));
    function visit(a: number, b: number, jdA: number, jdB: number, x: number, y: number) {
      if (b - a === 1) {
        const left = longitudeToGateSubstructure(x), right = longitudeToGateSubstructure(y);
        if (left.gateLine !== right.gateLine || (watchTone && (left.color !== right.color || left.tone !== right.tone))) cuts.add(b);
        return;
      }
      // 必要余量覆盖太阳求根角残差折算至月亮等较快星体后的黄经误差。
      const margin = acceleration * (jdB - jdA) ** 2 / 8 + (design ? 5e-7 : 1e-10);
      const first = mod360(x - RAVE_MANDALA_START_DEG) % width;
      const last = first + signedDegreesDifference(y, x);
      if (Math.min(first, last) > margin && Math.max(first, last) < width - margin) return;
      const mid = Math.floor((a + b) / 2), jd = time(mid, design && !solarAxis), value = at(jd);
      visit(a, mid, jdA, jd, x, value);
      visit(mid, b, jd, jdB, value, y);
    }
    const start = time(0, design && !solarAxis), end = time(300, design && !solarAxis);
    visit(0, 300, start, end, at(start), at(end));
  }
  const ordered = [...cuts].sort((a, b) => a - b);
  return ordered.slice(1).map((until, i) => ({
    firstSecond: direction * ordered[i], lastSecond: direction * (until - 1), designJdUt: time(until - 1, true),
  }));
}

function compareSample(chart: Chart, birthMs: number, node: NodeType, interval: ReturnType<typeof sensitivityIntervals>[number]) {
  const { firstSecond, lastSecond, designJdUt } = interval;
  const at = birthMs + lastSecond * 1000;
  const jd = timestampToJulianDay(at);
  const personality = sampleActivations(jd, node);
  const design = sampleActivations(designJdUt, node, designSunTarget(engine.longitude('sun', jd)));
  const sample = analyzeBodyGraphFromActivations({ personalityActivations: personality, designActivations: design });

  const changedLines = (['personality', 'design'] as const).flatMap(side =>
    (side === 'personality' ? personality : design).flatMap(({ body, gateLine }, i) => {
      const from = chart[side][i].gateLine;
      return from === gateLine ? [] : [{ side, body, from, to: gateLine }];
    }));
  const channels = sample.definedChannels.map(c => c.id);
  const natalChannels = chart.definedChannels.map(c => c.id);
  const addedChannels = channels.filter(id => !natalChannels.includes(id));
  const removedChannels = natalChannels.filter(id => !channels.includes(id));
  const addedCenters = sample.definedCenters.filter(id => !chart.definedCenters.includes(id));
  const removedCenters = chart.definedCenters.filter(id => !sample.definedCenters.includes(id));
  const changedVariables = (['motivation', 'perspective', 'determination', 'environment'] as const).flatMap(key => {
    const { color, tone } = sample.variables[key];
    const before = chart.variables[key];
    if (before.color === color && before.tone === tone) return [];
    return [{ key, color, tone }];
  });
  return {
    firstSecond, lastSecond, natalUtcIso: new Date(at).toISOString(), changedLines, changedVariables,
    type: sample.type.id, authority: sample.authority.id, profile: sample.profile.code, definition: sample.definition.id,
    variablesCode: sample.variables.code, addedChannels, removedChannels, addedCenters, removedCenters,
  };
}

// Measure on the unrounded ephemeris. A displayed longitude at four decimals can be across the boundary.
function boundaryDistances(jd: number, node: NodeType) {
  return (['sun', 'north_node', 'moon'] as const).map(body => {
    const position = mod360(engine.longitude(axisSource(body, node), jd) - RAVE_MANDALA_START_DEG);
    const colorWidth = 6 * TONE_WIDTH_DEG;
    const lineWidth = 6 * colorWidth;
    const inLine = position % lineWidth;
    const inColor = position % colorWidth;
    const lineDistance = Math.min(inLine, lineWidth - inLine);
    const mid = Math.abs(inColor - colorWidth / 2);
    const edge = Math.min(inColor, colorWidth - inColor);
    const arrow = body === 'moon' || Math.min(mid, edge) > TONE_WIDTH_DEG / 2 ? null : {
      distance: Math.min(mid, edge),
      colorStep: mid <= edge ? 0 : inColor < colorWidth / 2 ? -1 : 1,
    };
    return { body, lineDistance, arrow };
  }).filter(({ lineDistance, arrow }) => lineDistance <= 0.15 || arrow);
}

export function analyzeBirthSensitivity(chart: Chart, birthMs: number, designJd: number, node: NodeType) {
  return {
    natalVariablesCode: chart.variables.code,
    personality: boundaryDistances(timestampToJulianDay(birthMs), node),
    design: boundaryDistances(designJd, node),
    samples: [-1, 1].flatMap(direction => sensitivityIntervals(birthMs, designJd, node, direction)
      .map(interval => compareSample(chart, birthMs, node, interval))),
  };
}
