import { indexBy, kvLines } from './shared/declarative';
import astrolabeSynastryData from './astrolabe/astrolabe-synastry-tables.json';
import { selectAnnualSyncAspects } from './astrolabe/annual-sync';
import { antipodalMidpoint, areAntipodal } from './astronomy/circle-math';
import { findMatchingAspectRule, toZodiacSignPosition } from './astrology/aspects';
import { normalizeLongitude as norm, timestampToJulianDay } from './astronomy/ephemeris';
import { WESTERN_SIGNS_ZH as signs, WESTERN_PLANETS, CLASSICAL_PLANETS,
  TRADITIONAL_RULER_BY_SIGN as rulers, CLASSICAL_EXALTATION_BY_SIGN as exaltations } from './astrology/constants';
import { formatPromptInstant, parseIsoTimestamp } from './shared/fixed-offset-time';
import type { z } from 'zod';
import type { astrolabeSynastryIndependentInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { inputError } from '../core/domain-error-base';
import type { PromptMeta } from '../prompt/prompt-meta';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import { calculateAstrolabeIndependentData, formatAstrolabeClassics, movingPositionsAt } from './astrolabe';
import { houseAt } from './astrology/geometry';
import { calculateDavisonChart, calculateMarksCharts } from './astrology/advanced';
import { parseQuestionContext } from './question-context';
import { buildMethodSituationDigest } from './situation-digest';
import type { SynastryRelationship } from './focus-presets';
import { formatAstroChartWarnings, formatAstroHouseSystem } from './prompt-format';

type Input = z.infer<typeof astrolabeSynastryIndependentInput>;
type Source = Pick<Input, 'person1' | 'person2' | 'referenceTime' | 'syncYears' | 'options' | 'prompt'>;
type PointId = NonNullable<NonNullable<Input['options']>['points']>[number];
const defaults: PointId[] = [...WESTERN_PLANETS, 'chiron', 'juno', 'true_node', 'south_node', 'asc', 'mc', 'desc', 'ic'];
const rules = astrolabeSynastryData.rules as ReadonlyArray<{
  id: keyof NonNullable<NonNullable<Input['options']>['aspectOrbs']>;
  label: string; angle: number; orb: number;
}>;
const seven = new Set<PointId>(CLASSICAL_PLANETS);
const axes = [['asc', 'desc'], ['mc', 'ic'], ['true_node', 'south_node']] as const;
const mirrorToPrimary = new Map<string, string>(axes.map(([primary, opposite]) => [opposite, primary]));
const canonicalAxisId = (id: string) => mirrorToPrimary.get(id) ?? id;
const mirrorPenalty = (firstId: string, secondId: string) =>
  Number(mirrorToPrimary.has(firstId)) + Number(mirrorToPrimary.has(secondId));
type AspectOrbs = Partial<Record<(typeof rules)[number]['id'], number>>;

const circularMidpoint = (lon1: number, lon2: number) => antipodalMidpoint(lon1, lon2, 1e-9);
const signPosition = (longitude: number) => toZodiacSignPosition(longitude, signs);
type Chart = Awaited<ReturnType<typeof calculateAstrolabeIndependentData>>;
function selectedPoints(chart: Chart, ids: PointId[]) {
  const all = [...chart.points, ...chart.derived, ...chart.angles];
  // Use chart order for deterministic cross-chart comparisons, irrespective of input selection order.
  return all.filter((item) => ids.includes(item.id as PointId));
}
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
const outerTransitBodies = new Set<string>(['jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'true_node']);
function matchTransitPoints(moving: Array<Pick<Point, 'id' | 'name' | 'longitude'>>, natalPoints: Point[], transitOrb: number) {
  return moving.flatMap((tr) => natalPoints.flatMap((nat) => {
    const aspect = findMatchingAspectRule(tr.longitude, nat.longitude, rules, () => transitOrb);
    return aspect ? [{ transitBody: tr.id, transitName: tr.name, natalPoint: nat.id, natalName: nat.name, ...aspect }] : [];
  })).sort((a, b) => a.deviation - b.deviation);
}

function buildCompositeChart(person1: Chart, person2: Chart, p1: Point[], p2: Point[], aspectOrbs: AspectOrbs, maxAspects: number) {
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
  const p2ById = indexBy(p2, ({ id }) => id);
  const points = p1.map((first) => {
    const second = p2ById.get(first.id);
    if (!second) throw new Error(`组合盘缺少对应点位：${first.id}`);
    const midLon = (axisLongitudes.get(first.id)) ?? circularMidpoint(first.longitude, second.longitude);
    const house = houseAt(midLon, cusps);
    return { id: first.id, name: first.name, ...signPosition(midLon), house };
  });
  const compositeByCanonical = new Map<string, {
    penalty: number;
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
      const penalty = mirrorPenalty(first.id, second.id);
      const entry = { point1: first.id, point2: second.id, point1Name: first.name, point2Name: second.name,
        ...aspect, orbRatio: aspect.deviation / aspect.allowedOrb };
      const existing = compositeByCanonical.get(key);
      if (!existing || penalty < existing.penalty || (penalty === existing.penalty && compareOrbs(entry, existing.entry) < 0)) {
        compositeByCanonical.set(key, { penalty, entry });
      }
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
    aspects: matched.slice(0, maxAspects),
    totalAspects: matched.length,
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
    entry: { person1Point: string; person2Point: string; person1Name: string; person2Name: string; label: string; angle: number; actualAngle: number; deviation: number; allowedOrb: number; orbRatio: number; type: string };
  }>();
  for (const first of p1) {
    for (const second of p2) {
      const aspect = findMatchingAspectRule(first.longitude, second.longitude, rules, (rule) => aspectOrbsMap[rule.id]);
      if (!aspect) continue;
      const key = `${canonicalAxisId(first.id)}:${canonicalAxisId(second.id)}`;
      const penalty = mirrorPenalty(first.id, second.id);
      const entry = { person1Point: first.id, person2Point: second.id, person1Name: first.name, person2Name: second.name,
        ...aspect, orbRatio: aspect.deviation / aspect.allowedOrb };
      const existing = matchedByCanonical.get(key);
      if (!existing || penalty < existing.penalty || (penalty === existing.penalty && compareOrbs(entry, existing.entry) < 0)) {
        matchedByCanonical.set(key, { penalty, entry });
      }
    }
  }
  const matched = [...matchedByCanonical.values()].map(({ entry }) => entry).sort(compareOrbs);
  const limit = input.options?.maxAspects ?? 40, aspects = matched.slice(0, limit);
  const overlays = input.options?.includeHouseOverlays === false ? [] : [...overlay(person1, 'person1', p2), ...overlay(person2, 'person2', p1)];
  const classical1 = p1.filter((p) => seven.has(p.id as PointId)), classical2 = p2.filter((p) => seven.has(p.id as PointId));
  const mutualPairs = new Set<string>();
  const receptions: Array<{ type: 'mutual' | 'reception'; person1Point: string; person2Point: string; person1Name: string; person2Name: string; sign1: string; sign2: string; receiver?: 'person1' | 'person2'; dignity?: string[]; aspect?: string }> = [];
  for (const a of classical1) for (const b of classical2) {
    if (a.id !== b.id && rulers[a.signIndex] === b.id && rulers[b.signIndex] === a.id) {
      mutualPairs.add(`${a.id}:${b.id}`);
      receptions.push({ type: 'mutual', person1Point: a.id, person2Point: b.id, person1Name: a.name, person2Name: b.name, sign1: a.sign, sign2: b.sign });
    }
  }
  for (const aspect of matched) {
    const a = classical1.find((point) => point.id === aspect.person1Point), b = classical2.find((point) => point.id === aspect.person2Point);
    if (!a || !b || mutualPairs.has(`${a.id}:${b.id}`)) continue;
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
  const composite = includeComposite ? buildCompositeChart(person1, person2, p1, p2, aspectOrbsMap, limit) : null;
  const site = ({ basis }: Chart, label: string) => ({ label, julianDay: basis.julianDay,
    latitude: basis.coordinates.latitude, longitude: basis.coordinates.longitude });
  const first = site(person1, input.person1.name?.trim() || '甲方');
  const second = site(person2, input.person2.name?.trim() || '乙方');
  const davison = includeDavison ? calculateDavisonChart(first, second, houseSystem, 'tropical') : null;
  const marks = includeMarks ? calculateMarksCharts(first, second, houseSystem, 'tropical') : null;
  const transits = input.referenceTime ? (() => {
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
      toPerson1: toPerson1.slice(0, 20),
      toPerson2: toPerson2.slice(0, 20),
    };
  })() : undefined;
  const annualSync = input.syncYears ? (() => {
    const transitOrb = 3;
    const years = Array.from({ length: input.syncYears!.endYear - input.syncYears!.startYear + 1 }, (_, i) => {
      const year = input.syncYears!.startYear + i;
      const jd = timestampToJulianDay(Date.UTC(year, 5, 15, 4));
      const moving = movingPositionsAt(jd, outerTransitBodies);
      const all1 = matchTransitPoints(moving, p1, transitOrb);
      const all2 = matchTransitPoints(moving, p2, transitOrb);
      const person2Bodies = new Set(all2.map((hit) => hit.transitBody));
      const sharedIds = new Set(all1.map((hit) => hit.transitBody).filter((id) => person2Bodies.has(id)));
      const sharedBodies = [...sharedIds].map((id) => moving.find((point) => point.id === id)!.name);
      return { year, sharedBodies, toPerson1: selectAnnualSyncAspects(all1, sharedBodies, 8), toPerson2: selectAnnualSyncAspects(all2, sharedBodies, 8) };
    });
    return {
      startYear: input.syncYears!.startYear,
      endYear: input.syncYears!.endYear,
      transitOrb,
      years,
      limitation: '多年行运同步按每年公历6月15日外行星（木土天海冥及北交）对双方本命点的几何相位（容许度 3°）采样，不代表具体日度事件。',
    };
  })() : undefined;
  return { input, charts: { person1, person2 }, settings: { points: ids, houseSystem, includeAsteroids,
    aspectOrbs: aspectOrbsMap, maxAspects: limit, includeHouseOverlays: input.options?.includeHouseOverlays !== false, includeComposite, includeDavison, includeMarks },
    aspects, overlays, receptions, ...(composite ? { composite } : {}), ...(davison ? { davison } : {}), ...(marks ? { marks } : {}), ...(transits ? { transits } : {}), ...(annualSync ? { annualSync } : {}), counts: { selectedPoints1: p1.length, selectedPoints2: p2.length, evaluatedPairs: p1.length * p2.length,
      matchedAspects: matched.length, returnedAspects: aspects.length, omittedAspects: matched.length - aspects.length, overlays: overlays.length },
    limitations: [
      transits ? '双人行运仅比较参考时刻流年星体对双方本命点的几何相位（容许度 3°），不直接断言事件结果。' : annualSync ? '已计算双人年度同步运限。未提供参考时刻，未计算双人行运快照。' : '未提供参考时刻时仅比较静态本命与组合中点盘，不计算动态行运。',
      '跨盘相位使用黄经最小夹角；落宫使用宫主十二宫头区间；组合中点盘采用最短圆弧黄经中点与中点上升等宫制。',
      '守护互溶只判定不同古典七政交换入庙；单向接纳须伴随已命中相位，按入庙或曜升判断，基于全部命中相位而非截断列表。',
      ...(matched.length > limit ? [`跨盘相位共 ${matched.length} 条，仅返回前 ${limit} 条（当前相位上限为 ${limit}，最高可设 200）。`] : []),
      ...new Set([...person1.limitations, ...person2.limitations])] };
}
type Data = Awaited<ReturnType<typeof calculateData>>;

function formatAnnualAspects(aspects: ReturnType<typeof matchTransitPoints>, sharedBodies: string[]) {
  return selectAnnualSyncAspects(aspects, sharedBodies, 4)
    .map((aspect) => `${aspect.transitName}${aspect.label}${aspect.natalName}`).join('、') || '无紧密相位';
}

function buildSynastryPatternRelations(data: Data, label1: string, label2: string): string {
  const coreIds = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'asc', 'desc', 'mc', 'ic']);
  const pressureIds = new Set(['saturn', 'mars', 'pluto', 'uranus', 'neptune']);
  const conjunctions = data.aspects.filter((a) => a.type === 'conjunction');
  const softAspects = data.aspects.filter((a) => a.type === 'trine' || a.type === 'sextile');
  const hardAspects = data.aspects.filter((a) => a.type === 'square' || a.type === 'opposition');
  const lines: string[] = [];

  lines.push(
    `跨盘相位总览：当前返回 ${data.aspects.length} 条相位中，合相（能量聚焦）${conjunctions.length} 条、和谐相位（拱/六合吸引力）${softAspects.length} 条、困难相位（刑/冲磨合点）${hardAspects.length} 条。`,
  );

  // 1. 和谐吸引力与核心合相
  const attractive = [...conjunctions, ...softAspects]
    .filter((a) => coreIds.has(a.person1Point) || coreIds.has(a.person2Point))
    .sort((a, b) => {
      const aBoth = (coreIds.has(a.person1Point) && coreIds.has(a.person2Point)) ? 1 : 0;
      const bBoth = (coreIds.has(b.person1Point) && coreIds.has(b.person2Point)) ? 1 : 0;
      return bBoth - aBoth || a.orbRatio - b.orbRatio;
    })
    .slice(0, 6);
  lines.push(
    `和谐相位吸引力与共振轴：${attractive.map((a) => `${label1}${a.person1Name}${a.label}${label2}${a.person2Name}（偏差${a.deviation.toFixed(2)}°）`).join('；') || '所选点位中未见核心星体/四轴的和谐或合相共振'}。`,
  );

  // 2. 困难相位磨合点与缓冲制衡
  const receptionMap = new Set<string>();
  for (const r of data.receptions) {
    receptionMap.add(`${r.person1Point}:${r.person2Point}`);
  }
  const frictions = hardAspects
    .filter((a) => coreIds.has(a.person1Point) || coreIds.has(a.person2Point))
    .sort((a, b) => {
      const aPress = (pressureIds.has(a.person1Point) || pressureIds.has(a.person2Point)) ? 1 : 0;
      const bPress = (pressureIds.has(b.person1Point) || pressureIds.has(b.person2Point)) ? 1 : 0;
      return bPress - aPress || a.orbRatio - b.orbRatio;
    })
    .slice(0, 6);
  const outletBodies = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn']);
  if (frictions.length) {
    const frictionNotes = frictions.map((a) => {
      const hasRec = receptionMap.has(`${a.person1Point}:${a.person2Point}`);
      const p1Soft = softAspects.find(
        (s) => s.person1Point === a.person1Point && s.person2Point !== a.person2Point && outletBodies.has(s.person2Point),
      );
      const p2Soft = softAspects.find(
        (s) => s.person2Point === a.person2Point && s.person1Point !== a.person1Point && outletBodies.has(s.person1Point),
      );
      const buffers = [
        hasRec ? '有传统接纳/互溶缓和' : '',
        p1Soft ? `${label1}${a.person1Name}另与${label2}${p1Soft.person2Name}成${p1Soft.label}出口` : '',
        p2Soft ? `${label2}${a.person2Name}另与${label1}${p2Soft.person1Name}成${p2Soft.label}出口` : '',
      ].filter(Boolean);
      return `${label1}${a.person1Name}${a.label}${label2}${a.person2Name}（偏差${a.deviation.toFixed(2)}°${buffers.length ? `；缓冲：${buffers.join('，')}` : '；无直接跨盘和谐出口或接纳缓冲'}）`;
    });
    lines.push(`困难相位磨合点与缓冲：${frictionNotes.join('；')}。`);
  } else {
    lines.push('困难相位磨合点与缓冲：当前返回相位中未见核心星体/四轴的刑相或冲相。');
  }

  // 3. 双方十大星体元素互补与同频制衡
  const e1 = data.charts.person1.distributions.elements;
  const e2 = data.charts.person2.distributions.elements;
  const complements: string[] = [];
  const resonances: string[] = [];
  for (let i = 0; i < e1.length; i++) {
    const c1 = e1[i].members.length, c2 = e2[i].members.length, elem = e1[i].label;
    if (c1 >= 3 && c2 >= 3) resonances.push(`${elem}象同频（${label1} ${c1}星 / ${label2} ${c2}星）`);
    else if (c1 <= 1 && c2 >= 3) complements.push(`${label1}${elem}象薄弱（${c1}星）由${label2}${elem}象（${c2}星）互补`);
    else if (c2 <= 1 && c1 >= 3) complements.push(`${label2}${elem}象薄弱（${c2}星）由${label1}${elem}象（${c1}星）互补`);
  }
  lines.push(
    `双方元素制衡：${[...resonances, ...complements].join('；') || '双方四元素分布均较平缓，无极端同频或单边互补'}。`,
  );

  return lines.join('\n');
}

function render(data: Data, question: string, options?: Input['prompt']) {
  const name1 = data.input.person1.name?.trim() || '第一人', name2 = data.input.person2.name?.trim() || '第二人';
  const label1 = name1 === name2 ? `第一人${name1}` : name1, label2 = name1 === name2 ? `第二人${name2}` : name2;
  const aspects = data.aspects.map((a) => `${label1}${a.person1Name}与${label2}${a.person2Name}${a.label}（偏差${a.deviation.toFixed(2)}°）`).join('；');

  const fallsIn = (visitor: 'person1' | 'person2') =>
    data.overlays.filter((o) => o.visitor === visitor).map(({ pointName, house }) => `${pointName}落第${house}宫`).join('、');
  const overlays = kvLines([[`${label1}落${label2}宫位`, fallsIn('person1')], [`${label2}落${label1}宫位`, fallsIn('person2')]]).join('\n');
  const receptions = data.receptions.map((r) => r.type === 'mutual'
    ? `${label1}${r.person1Name}落${r.sign1}，${label2}${r.person2Name}落${r.sign2}：守护互容`
    : `${r.receiver === 'person1' ? label1 + r.person1Name : label2 + r.person2Name}以${r.dignity?.join('、')}接纳${r.receiver === 'person1' ? label2 + r.person2Name : label1 + r.person1Name}，伴随${r.aspect}`).join('\n');
  const compositeText = data.composite
    ? `【组合中点盘】\n中点上升：${data.composite.ascendant.sign}${data.composite.ascendant.degreeInSign.toFixed(2)}°（${data.composite.model}）\n中点星位：${data.composite.points.map((pt) => `${pt.name}${pt.sign}${pt.degreeInSign.toFixed(2)}°（第${pt.house}宫）`).join('；')}\n组合盘内部相位（前 ${data.composite.aspects.length}/${data.composite.totalAspects} 条）：\n${data.composite.aspects.map((a) => `${a.point1Name}与${a.point2Name}${a.label}（偏差${a.deviation.toFixed(3)}°）`).join('；') || '无命中相位'}`
    : '';
  const formatDerivedBlock = (heading: string, chart: NonNullable<Data['davison']>) =>
    `【${heading}】\n时空点：${formatPromptInstant(chart.utcDateTime)}，坐标(${Number(chart.coordinates.latitude).toFixed(2)}°, ${Number(chart.coordinates.longitude).toFixed(2)}°)${chart.coordinates.warning ? `（${chart.coordinates.warning}）` : ''}${chart.ascendant && chart.mc && chart.houseSystem ? `；${formatAstroHouseSystem(chart.houseSystem)}宫位${chart.houseSystemFallbackReason ? `（${chart.houseSystemFallbackReason}）` : ''}，ASC ${chart.ascendant.sign}${chart.ascendant.degreeInSign}°｜MC ${chart.mc.sign}${chart.mc.degreeInSign}°` : `；${chart.axisDegeneracyReason}`}\n落座与宫位：${chart.points.map((pt) => `${pt.name}${pt.sign}${pt.degreeInSign}°${pt.house === undefined ? '' : `(第${pt.house}宫)`}${pt.retrograde ? '逆' : ''}`).join('；')}\n紧密相位：${chart.tightAspects.slice(0, 8).map((a) => `${a.point1Name}与${a.point2Name}${a.label}(${a.deviation}°)`).join('；') || '无'}`;
  const davisonText = data.davison ? formatDerivedBlock('时空盘（Davison）', data.davison) : '';
  const marksText = data.marks
    ? `${formatDerivedBlock(`马克思盘（${label1}对${label2}）`, data.marks.person1ToPerson2)}\n\n${formatDerivedBlock(`马克思盘（${label2}对${label1}）`, data.marks.person2ToPerson1)}`
    : '';
  const transitText = data.transits
    ? `【双人行运合参（Transit）】\n参考时刻：${formatPromptInstant(data.transits.referenceTime, { timezone: data.charts.person1.basis.timezone, timeZoneId: data.input.person1.timeZoneId })}（容许度 ${data.transits.transitOrb}°）\n流年对${label1}本命：${data.transits.toPerson1.map((t) => `流年${t.transitName}${t.label}本命${t.natalName}（偏差${t.deviation.toFixed(2)}°）`).join('；') || '无紧密相位'}\n流年对${label2}本命：${data.transits.toPerson2.map((t) => `流年${t.transitName}${t.label}本命${t.natalName}（偏差${t.deviation.toFixed(2)}°）`).join('；') || '无紧密相位'}`
    : '';
  const schools = options?.schools?.map((school) => ({ modern: '现代占星：结合双方本命位置、组合中点盘和跨盘相位讨论互动。', traditional: '传统占星：核对已列守护互容及伴随相位的接纳。', hellenistic: '希腊古典：兼顾双方昼夜盘阵营与本命定位星互容互动。', timing: data.transits ? '时机：结合已列双人流年行运相位讨论阶段议题。' : '时机：本次未提供参考时刻计算动态运限，不推断具体应期。' })[school]).join('\n');
  const natal = (chart: Chart) => selectedPoints(chart, data.settings.points).map((point) => `${point.name}${point.sign}${point.degreeInSign.toFixed(2)}°，第${point.house}宫`).join('；');
  const astroScenarioMap: Record<SynastryRelationship, { label: string; focus: string }> = {
    general: {
      label: '通用综合',
      focus: '不限具体关系标签，综合考察双方太阳、月亮、水星、金星、火星及上升/中天轴线的跨盘相位、互容与落宫，全面呈现性格吸引力、思维沟通与日常摩擦重点。',
    },
    marriage: {
      label: '恋爱合婚',
      focus: '优先考察双方金星、火星、月亮、太阳与第七宫/第五宫的互容落点与合拱刑冲，评估情感吸引力、情绪共振与长久磨合点。',
    },
    career: {
      label: '事业合伙',
      focus: '优先考察双方水星、木星、土星、中天（MC）与第十宫/第二宫/第十一宫的相位与落宫，分析沟通协作、信用稳固度与资源分工边界。',
    },
    workplace: {
      label: '上下级/同事',
      focus: '优先考察双方水星、火星、土星与第六宫/第十宫/第十一宫互动，分析工作节奏、职责配合、权威压力与汇报默契。',
    },
    friendship: {
      label: '友人知己',
      focus: '优先考察水星、金星、木星与第十一宫/第三宫互动，评估三观交流频率与互相支持感。',
    },
    children: {
      label: '亲子育儿',
      focus: '优先考察月亮、太阳、水星与第五宫/第四宫互动及土星课题，理解情绪安全感表达与教养沟通节奏。',
    },
    parents: {
      label: '父母长辈',
      focus: '优先考察月亮、土星与第四宫/第十宫落点，区分代际习惯、界限尊重与照顾沟通方式。',
    },
    siblings: {
      label: '同胞手足',
      focus: '优先考察水星、月亮与第三宫/第四宫互动，评估日常沟通风格与协作默契。',
    },
    mentor: {
      label: '师生导学',
      focus: '优先考察木星、土星、水星与第九宫/第十宫互动，评估知识传承契合度、指引吸收与严松尺度。',
    },
    inlaws: {
      label: '姻亲长辈',
      focus: '优先考察月亮、土星、金星与第四宫/第七宫/第十宫互动，识别家庭观念差异与长幼边界感。',
    },
  };
  const rel = parseQuestionContext(question).synastryRelationship ?? 'general';
  const scenario = astroScenarioMap[rel];
  const syncText = data.annualSync
    ? [
        `【多年外行星行运同步（${data.annualSync.startYear}–${data.annualSync.endYear}）】`,
        ...data.annualSync.years.map((item) =>
          `${item.year}年（同引动：${item.sharedBodies.join('、') || '无'}）：对${label1}[${formatAnnualAspects(item.toPerson1, item.sharedBodies)}]；对${label2}[${formatAnnualAspects(item.toPerson2, item.sharedBodies)}]。`,
        ),
        data.annualSync.limitation,
      ].join('\n')
    : '';
  const situationLines = buildMethodSituationDigest('astrolabe-synastry', data, question);
  const g1 = data.input.person1.gender === 'male' ? '（男）' : data.input.person1.gender === 'female' ? '（女）' : '';
  const g2 = data.input.person2.gender === 'male' ? '（男）' : data.input.person2.gender === 'female' ? '（女）' : '';
  const w1 = formatAstroChartWarnings(data.charts.person1.warnings);
  const w2 = formatAstroChartWarnings(data.charts.person2.warnings);
  const modeSuffix = [
    data.input.options?.termsMode === 'ptolemaic' ? '托勒密界' : '',
    data.input.options?.lotOfFortuneMode === 'ptolemy-constant' ? '恒定昼式福点' : '',
  ].filter(Boolean).join('；');
  const text = [`【西洋星盘双人合盘】\n${label1}${g1} ${formatPromptInstant(data.charts.person1.basis.utcDateTime, { timezone: data.charts.person1.basis.timezone, timeZoneId: data.input.person1.timeZoneId })}，${formatAstroHouseSystem(data.charts.person1.basis.houseSystem)}宫位；${label2}${g2} ${formatPromptInstant(data.charts.person2.basis.utcDateTime, { timezone: data.charts.person2.basis.timezone, timeZoneId: data.input.person2.timeZoneId })}，${formatAstroHouseSystem(data.charts.person2.basis.houseSystem)}宫位${modeSuffix ? `（${modeSuffix}）` : ''}。`,
    situationLines.length ? `【局势要点】\n${situationLines.join('\n')}` : '',
    `【双方本命计算点】\n${label1}：${natal(data.charts.person1)}\n${label2}：${natal(data.charts.person2)}`,
    `【跨盘相位】\n${aspects || '未命中所选主要相位。'}\n共命中 ${data.counts.matchedAspects} 条，返回 ${data.counts.returnedAspects} 条。`,
    `【双向落宫】\n${data.settings.includeHouseOverlays ? overlays || '没有可用落宫。' : '未启用。'}`,
    `【传统接纳与互容】\n${receptions || '所选计算点未见守护互容或伴随相位的入庙、曜升接纳。'}`,
    `【相位格局与能量制衡关系】\n${buildSynastryPatternRelations(data, label1, label2)}`,
    compositeText,
    davisonText,
    marksText,
    transitText,
    syncText,
    schools ? `【流派】\n${schools}` : '', formatAstrolabeClassics(options?.includeClassics),
    rel !== 'general' ? `【${scenario.label}重点】\n${scenario.focus}` : '',
    w1.length || w2.length ? `【星历提醒】\n${label1}：${w1.length ? w1.join('；') : '无'}；${label2}：${w2.length ? w2.join('；') : '无'}` : '',
    `【问题】\n${question}`].filter(Boolean).join('\n\n');
  return { text };
}
export function buildAstrolabeSynastryPromptMeta(data: Data): PromptMeta {
  return {
    uncertainTime: false,
    hasExactCrossBalance: false,
    isPaginated: false,
    hasTiming: Boolean(data.annualSync || data.transits || data.input.referenceTime || data.input.syncYears),
  };
}
export async function astrolabeSynastryIndependent(input: Input, context?: RuntimeContext) {
  const data = await calculateData(input, context);
  return {
    data,
    summary: { title: '西洋星盘双人合盘', lines: [`跨盘相位 ${data.counts.returnedAspects}/${data.counts.matchedAspects}`, `双向落宫 ${data.counts.overlays} 条`, `传统接纳与互溶 ${data.receptions.length} 条`] },
    prompt: render(data, input.question, input.prompt),
    promptMeta: buildAstrolabeSynastryPromptMeta(data),
  };
}
export async function promptForSavedAstrolabeSynastryIndependent(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext) {
  const expected = await calculateData(source, context);
  assertSavedSnapshotMatch(data, expected, '西洋星盘双人合盘与保存的出生资料不一致。', 1e-9);
  return { ...render(expected, question, options), promptMeta: buildAstrolabeSynastryPromptMeta(expected) };
}
