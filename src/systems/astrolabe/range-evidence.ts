import { extendRangeBranch, type RangeBranch } from '../../core/range-page';
import type { calculateAstrolabeIndependentData } from '../astrolabe';
import { normalizeLongitude, zodiacSignIndex } from '../astronomy/circle-math';
import { parseIsoTimestamp } from '../shared/resolved-instant';
import { buildClassicalDignities } from './classical-dignities';

type Chart = Awaited<ReturnType<typeof calculateAstrolabeIndependentData>>;
type PeriodEvent = NonNullable<NonNullable<Chart['flow']>['period']>['events'][number];

const sign = (longitude: number) => zodiacSignIndex(normalizeLongitude(longitude));
type ComparableCell = string | boolean | null;
function compareTuples(a: readonly ComparableCell[], b: readonly ComparableCell[]): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const av = a[i], bv = b[i];
    if (av === bv) continue;
    const as = av === null ? '' : String(av);
    const bs = bv === null ? '' : String(bv);
    const cmp = as.localeCompare(bs);
    if (cmp !== 0) return cmp;
    if (av === null) return -1;
    if (bv === null) return 1;
  }
  return a.length - b.length;
}
const cross = (items: Array<{ moving: string; natal: string; type: string; phase?: string | null }>) => items.map((item) => [item.moving, item.natal, item.type, item.phase ?? null] as const).sort(compareTuples);
const pointShape = (items: Array<{ id: string; longitude: number; house?: number; retrograde?: boolean }>) => items.map((item) => ({ id: item.id, sign: sign(item.longitude), house: item.house ?? null, retrograde: item.retrograde ?? null }));
type PeriodOccurrence = { identity: string; sequence: number; event: PeriodEvent };
const periodOccurrenceCache = new WeakMap<readonly PeriodEvent[], PeriodOccurrence[]>();
/** Repeated events keep an ordinal within each identical event type and page. */
export function astrolabePeriodOccurrences(events: readonly PeriodEvent[]): PeriodOccurrence[] {
  const cached = periodOccurrenceCache.get(events);
  if (cached) return cached;
  const counts = new Map<string, number>();
  const computed = [...events].sort((a, b) => a.utcTimestamp - b.utcTimestamp).map((event) => {
    const touches = (event.touches ?? []).map((touch) => [touch.point, touch.aspect] as const).sort(compareTuples);
    const base = JSON.stringify([event.kind, event.moving ?? null, event.target ?? null, event.aspect ?? null, event.direction ?? null, event.sign ?? null, event.house ?? null, event.phase ?? null, event.eclipse ?? null, event.timezone, touches]);
    const sequence = counts.get(base) ?? 0;
    counts.set(base, sequence + 1);
    return { identity: `${base}#${sequence}`, sequence, event };
  });
  periodOccurrenceCache.set(events, computed);
  return computed;
}
function dynamicShape(chart: Chart) {
  const flow = chart.flow;
  if (!flow) return null;
  const solar = flow.solarReturn;
  const { tertiary, profection, zodiacalReleasing, astrocartography } = flow;
  const profectionShape = ({ house, signIndex, lordKey, lordNatalState }: NonNullable<Extract<typeof profection, { status: 'calculated' }>>['annual']) =>
    [house, signIndex, lordKey, lordNatalState.natalSignIndex, lordNatalState.natalWholeSignHouse, lordNatalState.retrograde];
  const lotShape = ({ lotSignIndex, activeLevels, loosingOfBondEvents }: Extract<typeof zodiacalReleasing, { status: 'calculated' }>['spirit']) =>
    ({
      lotSignIndex,
      activeLevels: activeLevels.map(({ level, signIndex, signZh, rulerZh, isPeakFromFortune, isPeakFromSpirit, startDate, endDate, isLoosingOfBond }) =>
        ({ level, signIndex, signZh, rulerZh, isPeakFromFortune, isPeakFromSpirit, startDate, endDate, isLoosingOfBond })),
      loosingOfBondEvents,
    });
  return {
    selected: flow.selected,
    transit: flow.transit ? { points: pointShape(flow.transit.points.map((p) => ({ ...p, house: p.natalHouse }))), aspects: cross(flow.transit.aspects) } : null,
    secondary: flow.secondary?.status === 'calculated' ? { status: flow.secondary.status, points: pointShape(flow.secondary.points), angles: pointShape(flow.secondary.angles ?? []), aspects: cross(flow.secondary.aspects) } : flow.secondary,
    ...(tertiary ? { tertiary: tertiary.status === 'calculated' ? {
      status: tertiary.status, points: pointShape(tertiary.points), angles: pointShape(tertiary.angles), aspects: cross(tertiary.aspects),
    } : tertiary } : {}),
    solarArc: flow.solarArc?.status === 'calculated' ? { status: flow.solarArc.status, points: pointShape(flow.solarArc.points), aspects: cross(flow.solarArc.aspects) } : flow.solarArc,
    solarReturn: solar?.status === 'calculated' ? { status: solar.status, previousIndex: solar.charts.findIndex((c) => c.utcDateTime === solar.previousUtcDateTime), nextIndex: solar.charts.findIndex((c) => c.utcDateTime === solar.nextUtcDateTime),
      charts: solar.charts.map((c) => ({ date: c.utcDateTime.slice(0, 10), houseSystem: c.houseSystem, points: pointShape(c.points), angles: pointShape(c.angles), houses: c.houses.map(sign), internalAspects: cross(c.internalAspects), natalAspects: cross(c.natalAspects), warnings: c.warnings.map((w) => w.kind) })) } : solar,
    firdaria: flow.firdaria
      ? {
          school: flow.firdaria.school,
          dayChart: flow.firdaria.dayChart,
          majorRuler: flow.firdaria.majorRuler,
          majorStartAge: flow.firdaria.majorStartAge,
          majorEndAge: flow.firdaria.majorEndAge,
          subRuler: flow.firdaria.subRuler,
          subIndex: flow.firdaria.subIndex,
          subStartAge: flow.firdaria.subStartAge,
          subEndAge: flow.firdaria.subEndAge,
        }
      : null,
    profection: profection?.status === 'calculated' ? {
      status: profection.status, ageYears: profection.ageYears, monthIndex: profection.monthIndex,
      annual: profectionShape(profection.annual), monthly: profectionShape(profection.monthly),
    } : profection,
    zodiacalReleasing: zodiacalReleasing?.status === 'calculated' ? {
      status: zodiacalReleasing.status, isDayChart: zodiacalReleasing.isDayChart,
      spirit: lotShape(zodiacalReleasing.spirit), fortune: lotShape(zodiacalReleasing.fortune),
    } : zodiacalReleasing,
    astrocartography: astrocartography ? {
      status: astrocartography.status, latBand: astrocartography.latBand,
      bodyLines: astrocartography.bodyLines.map((line) => [line.body, !!line.ascBandLonRange, !!line.dscBandLonRange]),
      cityHits: astrocartography.cityHits.map(({ city, hits }) => [city, hits.map(({ body, angle }) => [body, angle]).sort()]),
    } : null,
    period: flow.period ? { page: flow.period.page, bodies: flow.period.bodies, kinds: flow.period.kinds, identities: astrolabePeriodOccurrences(flow.period.events).map((item) => item.identity).sort() } : null,
  };
}
/** Only categorical facts form branches; continuous quantities are tracked separately. */
export function astrolabeRangeFingerprint(chart: Chart) {
  const { receptions, minorReceptions } = buildClassicalDignities(chart);
  return JSON.stringify({ localDate: chart.input.birth.year + '-' + chart.input.birth.month + '-' + chart.input.birth.day,
    timezone: chart.basis.timezone, ...(chart.input.birth.timezone !== chart.basis.timezone ? { civilTimezone: chart.input.birth.timezone } : {}), dayChart: chart.basis.dayChart, houseSystem: chart.basis.houseSystem,
    points: pointShape(chart.points).map((p, i) => ({ ...p, dignities: chart.points[i].dignities })),
    derived: pointShape(chart.derived), angles: pointShape(chart.angles), houses: chart.houses.map((house) => house.signIndex),
    aspects: chart.aspects.map((a) => [a.first, a.second, a.type, a.applying] as const).sort(compareTuples),
    patterns: chart.patterns.map((p) => [p.type, p.members.map((m) => m.id), p.apex?.id ?? null, p.sign ?? null, p.house ?? null]),
    receptions,
    minorReceptions: minorReceptions ?? [],
    warnings: chart.warnings.map((w) => w.kind), flow: dynamicShape(chart) });
}
type Sample = [string, number, number?];
export function astrolabeRangeSamples(chart: Chart): Sample[] {
  const values: Sample[] = [];
  const add = (key: string, value: number | null | undefined, period?: number) => { if (value !== null && value !== undefined && Number.isFinite(value)) values.push([key, value, period]); };
  for (const point of chart.points) { add(`points.${point.id}.longitude`, point.longitude, 360); add(`points.${point.id}.latitude`, point.latitude); add(`points.${point.id}.distance`, point.distance); add(`points.${point.id}.speed`, point.speed); }
  for (const point of [...chart.derived, ...chart.angles]) add(`points.${point.id}.longitude`, point.longitude, 360);
  for (const house of chart.houses) add(`houses.${house.house}.longitude`, house.longitude, 360);
  for (const aspect of chart.aspects) { const key = `aspects.${aspect.first}.${aspect.second}.${aspect.type}`; add(`${key}.deviation`, aspect.deviation); add(`${key}.separation`, aspect.separation); add(`${key}.strength`, aspect.strength); }
  for (const pattern of chart.patterns) add(`patterns.${JSON.stringify([pattern.type, pattern.members.map((m) => m.id), pattern.apex?.id ?? null, pattern.sign ?? null, pattern.house ?? null])}.maxOrb`, pattern.maxOrb);
  const correction = chart.basis.trueSolarTimeCorrection;
  if (correction) { add('trueSolar.longitudeCorrectionMinutes', correction.longitudeCorrectionMinutes); add('trueSolar.equationOfTimeMinutes', correction.equationOfTimeMinutes); add('trueSolar.totalCorrectionMinutes', correction.totalCorrectionMinutes); }
  const flow = chart.flow;
  if (!flow) return values;
  const moving = (prefix: string, points: Array<{ id: string; longitude: number; speed?: number }>) => points.forEach((p) => { add(`${prefix}.points.${p.id}.longitude`, p.longitude, 360); add(`${prefix}.points.${p.id}.speed`, p.speed); });
  const aspectMetrics = (prefix: string, aspects: Array<{ moving: string; natal: string; type: string; deviation: number; actualAngle: number; strength: number }>) => aspects.forEach((a) => { const key = `${prefix}.aspects.${a.moving}.${a.natal}.${a.type}`; add(`${key}.deviation`, a.deviation); add(`${key}.angle`, a.actualAngle); add(`${key}.strength`, a.strength); });
  if (flow.transit) { moving('flow.transit', flow.transit.points); aspectMetrics('flow.transit', flow.transit.aspects); }
  if (flow.secondary?.status === 'calculated') { add('flow.secondary.ageYears', flow.secondary.ageYears); add('flow.secondary.progressedTimestamp', parseIsoTimestamp(flow.secondary.progressedUtcDateTime)); moving('flow.secondary', flow.secondary.points); moving('flow.secondary.angles', flow.secondary.angles ?? []); aspectMetrics('flow.secondary', flow.secondary.aspects); }
  if (flow.tertiary?.status === 'calculated') {
    const { lunarMonthsElapsed, progressedUtcDateTime, points, angles, aspects } = flow.tertiary;
    add('flow.tertiary.lunarMonthsElapsed', lunarMonthsElapsed);
    add('flow.tertiary.progressedTimestamp', parseIsoTimestamp(progressedUtcDateTime));
    moving('flow.tertiary', points);
    moving('flow.tertiary.angles', angles);
    aspectMetrics('flow.tertiary', aspects);
  }
  if (flow.solarArc?.status === 'calculated') { add('flow.solarArc.ageYears', flow.solarArc.ageYears); add('flow.solarArc.arcDegrees', flow.solarArc.arcDegrees, 360); moving('flow.solarArc', flow.solarArc.points); aspectMetrics('flow.solarArc', flow.solarArc.aspects); }
  if (flow.solarReturn?.status === 'calculated') for (const [i, item] of flow.solarReturn.charts.entries()) {
    const prefix = `flow.solarReturn.${i}`; add(`${prefix}.timestamp`, parseIsoTimestamp(item.utcDateTime)); moving(prefix, [...item.points, ...item.angles]);
    item.houses.forEach((longitude, index) => add(`${prefix}.houses.${index + 1}.longitude`, longitude, 360));
    aspectMetrics(`${prefix}.internal`, item.internalAspects); aspectMetrics(`${prefix}.natal`, item.natalAspects);
  }
  if (flow.profection?.status === 'calculated') {
    for (const kind of ['annual', 'monthly'] as const) {
      add(`flow.profection.${kind}.lordNatalState.natalDegreeInSign`, flow.profection[kind].lordNatalState.natalDegreeInSign);
    }
  }
  if (flow.astrocartography) {
    for (const line of flow.astrocartography.bodyLines) {
      const prefix = `flow.astrocartography.bodyLines.${line.body}`;
      add(`${prefix}.mcLonEast`, line.mcLonEast, 360);
      add(`${prefix}.icLonEast`, line.icLonEast, 360);
      for (const angle of ['ascBandLonRange', 'dscBandLonRange'] as const) {
        const band = line[angle];
        if (!band) continue;
        add(`${prefix}.${angle}.minLon`, band.minLon, 360);
        add(`${prefix}.${angle}.maxLon`, band.maxLon, 360);
        add(`${prefix}.${angle}.sampleMidLon`, band.sampleMidLon, 360);
      }
    }
    for (const { city, hits } of flow.astrocartography.cityHits) for (const hit of hits) {
      add(`flow.astrocartography.cityHits.${city}.${hit.body}.${hit.angle}.lonDeltaDeg`, hit.lonDeltaDeg);
    }
  }
  if (flow.period) for (const { identity, event } of astrolabePeriodOccurrences(flow.period.events)) {
    const prefix = `flow.period.events.${identity}`;
    add(`${prefix}.utcTimestamp`, event.utcTimestamp);
    for (const touch of event.touches ?? []) add(`${prefix}.touch.${touch.point}.${touch.aspect}.deviation`, touch.deviation);
  }
  return values;
}

/** Reconstruct the saved format that omitted tertiary evidence from the branch summary. */
export function legacyAstrolabeRangeSnapshot<D extends { branches: RangeBranch<Chart>[] }>(data: D): D | undefined {
  if (!data.branches[0]?.first.flow?.tertiary) return undefined;
  const branches: RangeBranch<Chart>[] = [];
  for (const branch of data.branches) {
    const shape = JSON.parse(branch.fingerprint) as { flow: { tertiary?: unknown } };
    delete shape.flow.tertiary;
    const fingerprint = JSON.stringify(shape);
    const metrics = Object.fromEntries(Object.entries(branch.metrics).filter(([key]) => !key.startsWith('flow.tertiary.')));
    const previous = branches.at(-1);
    if (previous?.fingerprint === fingerprint) {
      extendRangeBranch(previous, branch.endIndex, branch.last, metrics);
    } else {
      branches.push({ ...branch, fingerprint, metrics });
    }
  }
  return { ...data, branches };
}
