import { axes, canonicalAxisId, retainAxisMatch } from './astrolabe/synastry-axes';
import { matchTransitPoints, simultaneousTransits } from './astrolabe/annual-sky';
import { indexBy } from './shared/declarative';
import { synastryAspectRules as rules } from './astrology/natal-aspects';
import { selectAnnualSyncAspects } from './astrolabe/annual-sync';
import { antipodalMidpoint, areAntipodal, shortestArcDegrees } from './astronomy/circle-math';
import { findMatchingAspectRule, toZodiacSignPosition } from './astrology/aspects';
import { normalizeLongitude as norm, timestampToJulianDay } from './astronomy/ephemeris';
import { WESTERN_SIGNS_ZH as signs, WESTERN_PLANETS, CLASSICAL_PLANETS,
  TRADITIONAL_RULER_BY_SIGN as rulers, CLASSICAL_EXALTATION_BY_SIGN as exaltations } from './astrology/constants';
import { parseIsoTimestamp } from './shared/fixed-offset-time';
import type { z } from 'zod';
import type { astrolabeSynastryIndependentInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { inputError } from '../core/domain-error-base';
import type { PromptMeta } from '../prompt/prompt-meta';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import { calculateAstrolabeIndependentData, movingPositionsAt } from './astrolabe';
import { houseAt } from './astrology/geometry';
import { calculateDavisonChart, calculateMarksCharts, DERIVED_ASPECT_LIMIT } from './astrology/derived-charts';
import { renderAstrolabeSynastryPrompt } from './astrolabe/synastry-prompt';

type Input = z.infer<typeof astrolabeSynastryIndependentInput>;
type Source = Pick<Input, 'person1' | 'person2' | 'referenceTime' | 'syncYears' | 'options' | 'prompt'>;
type PointId = NonNullable<NonNullable<Input['options']>['points']>[number];
const receptionNote = '古典七政互容按入庙、曜升或庙旺混合判定；单向接纳另须命中相位。接纳、评分和组合盘格局使用全部命中相位，明细条数上限只影响展示。';
const defaults: PointId[] = [...WESTERN_PLANETS, 'chiron', 'juno', 'true_node', 'south_node', 'asc', 'mc', 'desc', 'ic'];
const seven = new Set<PointId>(CLASSICAL_PLANETS);
type AspectOrbs = Partial<Record<(typeof rules)[number]['id'], number>>;

const circularMidpoint = (lon1: number, lon2: number) => antipodalMidpoint(lon1, lon2, 1e-9);
const signPosition = (longitude: number) => toZodiacSignPosition(longitude, signs);
export type AstrolabeChart = Awaited<ReturnType<typeof calculateAstrolabeIndependentData>>;
export function getSynastrySelectedPoints(chart: AstrolabeChart, ids: PointId[]) {
  const all = [...chart.points, ...chart.derived, ...chart.angles];
  // Use chart order for deterministic cross-chart comparisons, irrespective of input selection order.
  return all.filter((item) => ids.includes(item.id as PointId));
}
type Chart = AstrolabeChart;
const selectedPoints = getSynastrySelectedPoints;
type Point = ReturnType<typeof selectedPoints>[number];
function overlay(owner: Chart, ownerId: 'person1' | 'person2', visitor: Point[]) {
  return visitor.map((point) => {
    const index = houseAt(point.longitude, owner.houses.map((house) => house.longitude)) - 1;
    return { owner: ownerId, visitor: ownerId === 'person1' ? 'person2' as const : 'person1' as const, point: point.id, pointName: point.name,
      longitude: point.longitude, house: index + 1, houseStart: owner.houses[index].longitude, houseEnd: owner.houses[(index + 1) % 12].longitude };
  });
}

const compareOrbs = (a: { orbRatio: number; deviation: number }, b: typeof a) =>
  a.orbRatio - b.orbRatio || a.deviation - b.deviation;

const transitBodies = new Set<string>([...WESTERN_PLANETS, 'true_node']);

function buildCompositeChart(person1: Chart, person2: Chart, p1: Point[], p2: Point[], aspectOrbs: AspectOrbs) {
  const axisLongitudes = new Map<string, number>();
  const ambiguousAxes = [];
  const primaryIds = axes.map(([id]) => id);
  const all1 = indexBy(selectedPoints(person1, primaryIds), ({ id }) => id);
  const all2 = indexBy(selectedPoints(person2, primaryIds), ({ id }) => id);
  for (const [primary, opposite] of axes) {
    const first = all1.get(primary)!.longitude;
    const second = all2.get(primary)!.longitude;
    const longitude = circularMidpoint(first, second);
    axisLongitudes.set(primary, longitude);
    axisLongitudes.set(opposite, norm(longitude + 180));
    if (areAntipodal(first, second)) {
      ambiguousAxes.push({
        primary, opposite, longitude, alternateLongitude: norm(longitude + 180),
        note: '两人主端精确对冲，有两个相距180°的中点。取归一化黄经较小端加90°，对端由主端加180°派生。',
      });
    }
  }
  const compositeAsc = axisLongitudes.get('asc')!;
  const cusps = Array.from({ length: 12 }, (_, index) => norm(compositeAsc + index * 30));
  const houses = cusps.map((lon, index) => ({ house: index + 1, ...signPosition(lon) }));
  const sun1 = person1.points.find((p) => p.id === 'sun')?.longitude;
  const sun2 = person2.points.find((p) => p.id === 'sun')?.longitude;
  const compositeSunLon = sun1 !== undefined && sun2 !== undefined ? circularMidpoint(sun1, sun2) : undefined;
  const p2ById = indexBy(p2, ({ id }) => id);
  const points = p1.map((first) => {
    const second = p2ById.get(first.id);
    if (!second) throw new Error(`组合盘缺少对应点位：${first.id}`);
    let midLon = axisLongitudes.get(first.id) ?? circularMidpoint(first.longitude, second.longitude);
    if ((first.id === 'mercury' || first.id === 'venus') && compositeSunLon !== undefined && shortestArcDegrees(midLon, compositeSunLon) > 90) {
      midLon = norm(midLon + 180);
    }
    const house = houseAt(midLon, cusps);
    return { id: first.id, name: first.name, ...signPosition(midLon), house };
  });
  const compositeByCanonical = new Map<string, {
    penalty: number;
    mirror: number;
    entry: { point1: string; point2: string; point1Name: string; point2Name: string; label: string; angle: number; actualAngle: number; deviation: number; allowedOrb: number; orbRatio: number; type: string };
  }>();
  for (let i = 0; i < points.length; i++) {
    const first = points[i]!;
    for (let j = i + 1; j < points.length; j++) {
      const second = points[j]!;
      const canonA = canonicalAxisId(first.id), canonB = canonicalAxisId(second.id);
      if (canonA === canonB) continue;
      const aspect = findMatchingAspectRule(first.longitude, second.longitude, rules, (rule) => aspectOrbs[rule.id] ?? rule.orb);
      if (!aspect) continue;
      const key = canonA < canonB ? `${canonA}:${canonB}` : `${canonB}:${canonA}`;
      const entry = { point1: first.id, point2: second.id, point1Name: first.name, point2Name: second.name,
        ...aspect, orbRatio: aspect.deviation / aspect.allowedOrb };
      retainAxisMatch(compositeByCanonical, key, first, second, entry);
    }
  }
  const matched = [...compositeByCanonical.values()].map(({ entry }) => entry).sort(compareOrbs);
  return {
    model: '最短圆弧中点组合盘（等宫制宫位）' as const,
    houseSystem: 'equal' as const,
    ascendant: signPosition(compositeAsc),
    ambiguousAxes,
    houses,
    points,
    aspects: matched,
    totalAspects: matched.length,
    patterns: detectCompositePatterns(matched),
  };
}
async function calculateData(source: Source, context?: RuntimeContext) {
  const input = { person1: source.person1, person2: source.person2, ...(source.referenceTime ? { referenceTime: source.referenceTime } : {}), ...(source.syncYears ? { syncYears: source.syncYears } : {}), ...(source.options ? { options: source.options } : {}), ...(source.prompt ? { prompt: source.prompt } : {}) };
  const ids = input.options?.points ?? defaults;
  const includeAsteroids = ids.some((id) => ['ceres', 'pallas', 'juno', 'vesta'].includes(id));
  const chartOptions = {
    includeAsteroids,
    ...(input.options?.houseSystem ? { houseSystem: input.options.houseSystem } : {}),
    ...(input.options?.termsMode ? { termsMode: input.options.termsMode } : {}),
    ...(input.options?.lotOfFortuneMode ? { lotOfFortuneMode: input.options.lotOfFortuneMode } : {}),
  };
  const [person1, person2] = await Promise.all([
    calculateAstrolabeIndependentData({ birth: input.person1, options: chartOptions }, context),
    calculateAstrolabeIndependentData({ birth: input.person2, options: chartOptions }, context),
  ]);
  const p1 = selectedPoints(person1, ids), p2 = selectedPoints(person2, ids);
  if (p1.length !== ids.length || p2.length !== ids.length) throw new Error('合盘计算点不完整。');
  const aspectOrbsMap = Object.fromEntries(rules.map(({ id, orb }) => [id, input.options?.aspectOrbs?.[id] ?? orb]));
  const matchedByCanonical = new Map<string, {
    penalty: number;
    mirror: number;
    entry: { person1Point: string; person2Point: string; person1Name: string; person2Name: string; label: string; angle: number; actualAngle: number; deviation: number; allowedOrb: number; orbRatio: number; type: string };
  }>();
  for (const first of p1) {
    for (const second of p2) {
      const aspect = findMatchingAspectRule(first.longitude, second.longitude, rules, (rule) => aspectOrbsMap[rule.id]);
      if (!aspect) continue;
      const key = `${canonicalAxisId(first.id)}:${canonicalAxisId(second.id)}`;
      const entry = { person1Point: first.id, person2Point: second.id, person1Name: first.name, person2Name: second.name,
        ...aspect, orbRatio: aspect.deviation / aspect.allowedOrb };
      retainAxisMatch(matchedByCanonical, key, first, second, entry);
    }
  }
  const matched = [...matchedByCanonical.values()].map(({ entry }) => entry).sort(compareOrbs);
  const limit = input.options?.maxAspects ?? 40, aspects = matched.slice(0, limit);
  const overlays = input.options?.includeHouseOverlays === false ? [] : [...overlay(person1, 'person1', p2), ...overlay(person2, 'person2', p1)];
  const classical1 = p1.filter((p) => seven.has(p.id as PointId)), classical2 = p2.filter((p) => seven.has(p.id as PointId));
  const mutualPairs = new Set<string>();
  const receptions: Array<{ type: 'mutual' | 'reception'; mutualType?: 'domicile' | 'exaltation' | 'mixed'; person1Point: string; person2Point: string; person1Name: string; person2Name: string; sign1: string; sign2: string; receiver?: 'person1' | 'person2'; dignity?: string[]; aspect?: string }> = [];
  for (const a of classical1) for (const b of classical2) {
    if (a.id === b.id) continue;
    const aHostsB = rulers[a.signIndex] === b.id ? 'domicile' : exaltations[a.signIndex] === b.id ? 'exaltation' : null;
    const bHostsA = rulers[b.signIndex] === a.id ? 'domicile' : exaltations[b.signIndex] === a.id ? 'exaltation' : null;
    if (aHostsB && bHostsA) {
      const mutualType = aHostsB === 'domicile' && bHostsA === 'domicile'
        ? 'domicile'
        : aHostsB === 'exaltation' && bHostsA === 'exaltation'
          ? 'exaltation'
          : 'mixed';
      mutualPairs.add(`${a.id}:${b.id}`);
      receptions.push({ type: 'mutual', mutualType, person1Point: a.id, person2Point: b.id, person1Name: a.name, person2Name: b.name, sign1: a.sign, sign2: b.sign });
    }
  }
  for (const aspect of matched) {
    const a = classical1.find((point) => point.id === aspect.person1Point), b = classical2.find((point) => point.id === aspect.person2Point);
    if (!a || !b || a.id === b.id || mutualPairs.has(`${a.id}:${b.id}`)) continue;
    const dignity1 = [rulers[b.signIndex] === a.id ? '入庙' : '', exaltations[b.signIndex] === a.id ? '曜升' : ''].filter(Boolean);
    const dignity2 = [rulers[a.signIndex] === b.id ? '入庙' : '', exaltations[a.signIndex] === b.id ? '曜升' : ''].filter(Boolean);
    const base = { type: 'reception' as const, person1Point: a.id, person2Point: b.id, person1Name: a.name, person2Name: b.name, sign1: a.sign, sign2: b.sign, aspect: aspect.label };
    if (dignity2.length) receptions.push({ ...base, receiver: 'person2', dignity: dignity2 });
    if (dignity1.length) receptions.push({ ...base, receiver: 'person1', dignity: dignity1 });
  }
  const includeComposite = input.options?.includeComposite !== false;
  const includeDavison = input.options?.includeDavison !== false;
  const includeMarks = input.options?.includeMarks !== false;
  const houseSystem = input.options?.houseSystem ?? 'placidus';
  const composite = includeComposite ? buildCompositeChart(person1, person2, p1, p2, aspectOrbsMap) : null;
  const site = ({ basis }: Chart, label: string) => ({ label, julianDay: basis.julianDay,
    latitude: basis.coordinates.latitude, longitude: basis.coordinates.longitude });
  const first = site(person1, input.person1.name?.trim() || '甲方');
  const second = site(person2, input.person2.name?.trim() || '乙方');
  // 时空盘和双马盘独立于跨盘上限。保留原快照的 15 条明细，另传全量供提示词说明取样范围。
  const allDavison = includeDavison ? calculateDavisonChart(first, second, houseSystem, 'tropical', undefined, Infinity) : null;
  const allMarks = includeMarks ? calculateMarksCharts(first, second, houseSystem, 'tropical', undefined, Infinity) : null;
  const displayed = (chart: ReturnType<typeof calculateDavisonChart>) => ({ ...chart, tightAspects: chart.tightAspects.slice(0, DERIVED_ASPECT_LIMIT) });
  const davison = allDavison && displayed(allDavison);
  const marks = allMarks && {
    person1ToPerson2: displayed(allMarks.person1ToPerson2),
    person2ToPerson1: displayed(allMarks.person2ToPerson1),
  };
  const allTransits = input.referenceTime ? (() => {
    const timestamp = parseIsoTimestamp(input.referenceTime!);
    const year = new Date(timestamp).getUTCFullYear();
    if (year < 1900 || year > 2100) throw inputError('推运参考时刻年份须在 1900 至 2100 年之间。', 'referenceTime');
    const moving = movingPositionsAt(timestampToJulianDay(timestamp), transitBodies);
    const transitOrb = 3;
    const toPerson1 = matchTransitPoints(moving, p1, transitOrb);
    const toPerson2 = matchTransitPoints(moving, p2, transitOrb);
    return {
      referenceTime: input.referenceTime!,
      transitOrb,
      skyPoints: moving.map((pt) => ({
        id: pt.id,
        name: pt.name,
        longitude: pt.longitude,
        sign: pt.sign,
        degreeInSign: pt.degreeInSign,
        retrograde: pt.retrograde,
      })),
      toPerson1, toPerson2,
    };
  })() : undefined;
  const transits = allTransits && {
    ...allTransits, toPerson1: allTransits.toPerson1.slice(0, 20), toPerson2: allTransits.toPerson2.slice(0, 20),
  };
  const allAnnual = input.syncYears ? (() => {
    const transitOrb = 3;
    const bothBornAt = Math.max(parseIsoTimestamp(person1.basis.utcDateTime), parseIsoTimestamp(person2.basis.utcDateTime));
    const years = Array.from({ length: input.syncYears!.endYear - input.syncYears!.startYear + 1 }, (_, i) => {
      const year = input.syncYears!.startYear + i;
      return simultaneousTransits(year, bothBornAt, p1, p2, transitOrb);
    });
    return {
      startYear: input.syncYears!.startYear,
      endYear: input.syncYears!.endYear,
      transitOrb,
      years,
      limitation: '按北京公历年与双方出生后时段的交集计算。木土天海冥及北交同时引动双方（各≤3°）的同星窗口合并，过中指穿越任一对相位中心的等偏差点。双方明细各星列同刻最大偏差最小的一刻；无重叠则分别列单方最紧时点，不算同引动。时刻由星历数值求根，极近的连续折返可能未分开。',
    };
  })() : undefined;
  const annualSync = allAnnual && {
    ...allAnnual,
    years: allAnnual.years.map(item => ({
      ...item,
      toPerson1: selectAnnualSyncAspects(item.toPerson1, item.sharedBodies, 8),
      toPerson2: selectAnnualSyncAspects(item.toPerson2, item.sharedBodies, 8),
    })),
  };
  const data = { input, charts: { person1, person2 }, settings: { points: [...ids], houseSystem, includeAsteroids,
    aspectOrbs: aspectOrbsMap, maxAspects: limit, includeHouseOverlays: input.options?.includeHouseOverlays !== false, includeComposite, includeDavison, includeMarks },
    scores: scoreAstrolabeSynastry(matched, receptions),
    aspects, overlays, receptions, ...(composite ? { composite: { ...composite, aspects: composite.aspects.slice(0, limit) } } : {}), ...(davison ? { davison } : {}), ...(marks ? { marks } : {}), ...(transits ? { transits } : {}), ...(annualSync ? { annualSync } : {}), counts: { selectedPoints1: p1.length, selectedPoints2: p2.length, evaluatedPairs: p1.length * p2.length,
      matchedAspects: matched.length, returnedAspects: aspects.length, omittedAspects: matched.length - aspects.length, overlays: overlays.length },
    limitations: [
      transits ? '双人行运仅比较参考时刻流年星体对双方本命点的几何相位（容许度 3°），不直接断言事件结果。' : annualSync ? '已计算双人年度同步运限。未提供参考时刻，未计算双人行运快照。' : '未提供参考时刻时仅比较静态本命与组合中点盘，不计算动态行运。',
      '跨盘相位使用黄经最小夹角；落宫使用宫主十二宫头区间；组合中点盘采用最短圆弧黄经中点与中点上升等宫制。',
      receptionNote,
      ...(matched.length > limit ? [`跨盘相位共 ${matched.length} 条，仅返回前 ${limit} 条（当前相位上限为 ${limit}，最高可设 200）。`] : []),
      ...new Set([...person1.limitations, ...person2.limitations])] };
  // Keep the complete matches for topic selection and balancing evidence, without inflating the snapshot.
  const evidence = { ...data, aspects: matched, ...(composite ? { composite } : {}),
    ...(allDavison ? { davison: allDavison } : {}), ...(allMarks ? { marks: allMarks } : {}),
    ...(allTransits ? { transits: allTransits } : {}), ...(allAnnual ? { annualSync: allAnnual } : {}) };
  return { data, evidence };
}
export type AstrolabeSynastryData = Awaited<ReturnType<typeof calculateData>>['data'];
type Data = AstrolabeSynastryData;
const render = renderAstrolabeSynastryPrompt;
export function buildAstrolabeSynastryPromptMeta(data: Data): PromptMeta {
  return {
    uncertainTime: false,
    hasExactCrossBalance: false,
    isPaginated: false,
    hasTiming: Boolean(data.annualSync || data.transits || data.input.referenceTime || data.input.syncYears),
  };
}
export async function astrolabeSynastryIndependent(input: Input, context?: RuntimeContext, now?: string) {
  const { data, evidence } = await calculateData(input, context);
  return {
    data,
    summary: { title: '西洋星盘双人合盘', lines: [`跨盘相位 ${data.counts.returnedAspects}/${data.counts.matchedAspects}`, `双向落宫 ${data.counts.overlays} 条`, `传统接纳与互容 ${data.receptions.length} 条`] },
    prompt: render(data, input.question, input.prompt, evidence, now ?? input.currentTime),
    promptMeta: buildAstrolabeSynastryPromptMeta(data),
  };
}
export async function promptForSavedAstrolabeSynastryIndependent(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext, now?: string) {
  const { data: expected, evidence } = await calculateData(source, context);
  assertSavedSnapshotMatch(data, expected, '西洋星盘双人合盘与保存资料或当前合盘口径不一致，请重新排盘。', 1e-9);
  return { ...render(expected, question, options ?? source.prompt, evidence, now), promptMeta: buildAstrolabeSynastryPromptMeta(expected) };
}

const SCORE_PERSONAL_SET = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'asc', 'desc', 'mc', 'ic']);

/** 计算西占双人合盘三维量化得分（情感共鸣 / 沟通默契 / 长期稳定）及综合契合度。 */
export function scoreAstrolabeSynastry(
  aspects: readonly { person1Point: string; person2Point: string; type: string; orbRatio: number }[],
  receptions: readonly { type: 'mutual' | 'reception'; mutualType?: 'domicile' | 'exaltation' | 'mixed' }[],
) {
  let emotion = 60;
  let communication = 60;
  let stability = 60;
  for (const a of aspects) {
    const decay = Math.max(0.25, 1 - a.orbRatio * 0.6);
    const bothPersonal = SCORE_PERSONAL_SET.has(a.person1Point) && SCORE_PERSONAL_SET.has(a.person2Point);
    const weight = bothPersonal ? 5 : 2.5;
    const isSoft = a.type === 'conjunction' || a.type === 'trine' || a.type === 'sextile';
    const delta = (isSoft ? 1 : -0.85) * weight * decay;
    const pair = `${a.person1Point}:${a.person2Point}`;
    if (/moon|venus/.test(pair)) emotion += delta;
    if (/mercury|asc|mc/.test(pair)) communication += delta;
    if (/saturn|sun|jupiter|juno/.test(pair)) stability += delta;
  }
  const mutualBonus = receptions.reduce(
    (sum, r) => sum + (r.type !== 'mutual' ? 0 : r.mutualType === 'domicile' || !r.mutualType ? 4 : 2.5),
    0,
  );
  const clamp = (n: number) => Math.max(25, Math.min(98, Math.round(n + mutualBonus)));
  const e = clamp(emotion);
  const c = clamp(communication);
  const s = clamp(stability);
  const overall = Math.round((e + c + s) / 3);
  return { emotion: e, communication: c, stability: s, overall };
}

/** 从组合中点盘相位列表识别大三角与T三角格局。 */
export function detectCompositePatterns(
  aspects: readonly { point1Name: string; point2Name: string; type: string }[],
): string[] {
  const byType = (t: string) => {
    const adj = new Map<string, Set<string>>();
    for (const a of aspects) {
      if (a.type !== t) continue;
      if (!adj.has(a.point1Name)) adj.set(a.point1Name, new Set());
      if (!adj.has(a.point2Name)) adj.set(a.point2Name, new Set());
      adj.get(a.point1Name)!.add(a.point2Name);
      adj.get(a.point2Name)!.add(a.point1Name);
    }
    return adj;
  };
  const trines = byType('trine');
  const squares = byType('square');
  const oppositions = byType('opposition');
  const patterns: string[] = [];
  const pts = [...new Set(aspects.flatMap((a) => [a.point1Name, a.point2Name]))];
  const seen = new Set<string>();
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      for (let k = j + 1; k < pts.length; k++) {
        const [a, b, c] = [pts[i]!, pts[j]!, pts[k]!];
        if (trines.get(a)?.has(b) && trines.get(b)?.has(c) && trines.get(a)?.has(c)) {
          const key = `GT:${[a, b, c].sort().join(',')}`;
          if (!seen.has(key)) { seen.add(key); patterns.push(`大三角(${a}/${b}/${c})`); }
        }
        const pairs = [[a, b, c], [b, c, a], [a, c, b]] as const;
        for (const [o1, o2, apex] of pairs) {
          if (oppositions.get(o1)?.has(o2) && squares.get(apex)?.has(o1) && squares.get(apex)?.has(o2)) {
            const key = `TS:${[o1, o2].sort().join(',')}:${apex}`;
            if (!seen.has(key)) { seen.add(key); patterns.push(`T三角(顶点${apex}刑冲${o1}-${o2})`); }
          }
        }
      }
    }
  }
  return patterns;
}
