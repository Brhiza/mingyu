import { oppositeSiderealLongitude } from './nakshatra';
import { embeddedEphemeris, getEmbeddedEphemerisEpoch } from '../astrology/ephemeris';
import { timestampToJulianDay } from '../shared/julian-day';
import { transitArc } from '../astrology/transit-arc';
import { normalizeDegrees, shortestArcDegrees, zodiacSignIndex } from '../astronomy/circle-math';
import { GRAHA_NAMES } from './constants';
import { vedicDoubleTransit } from './dosha';
import type { VedicChartData } from './gochara-adjudication';

type Track = ReturnType<typeof transitArc>;
type AnnualSky = {
  start: number;
  end: number;
  rahu: Track;
  ingresses: Array<ReturnType<Track['ingresses']>[number] & { key: 'saturn' | 'jupiter' | 'rahu' }>;
  nodeEdges: number[];
  doubleTransit: Array<{ from: number; until: number; satSign: number; jupSign: number; shared: number[] }>;
  reference: { saturn: number; jupiter: number; rahu: number };
};
const annualSkyCache = new Map<string, AnnualSky>();
const saturnYearIngressCache = new Map<string, Array<{ at: number; sign: number; previousSign: number }>>();

function saturnMayCrossSignInYear(start: number, end: number, zodiac: VedicChartData['basis']['zodiacId']): boolean {
  // 土星地心最大视日速约 0.125°/日；按 30 日采样，若全程同座且距 0°/30° 边界 > 4.5°（> 30×0.125=3.75°），不可能发生换座或逆行穿界。
  const stepMs = 30 * 86_400_000;
  let firstSign: number | null = null;
  for (let t = start; ; t = Math.min(end, t + stepMs)) {
    const lon = normalizeDegrees(embeddedEphemeris.longitude('saturn', timestampToJulianDay(t), { zodiac }));
    const sign = zodiacSignIndex(lon);
    const degInSign = lon - sign * 30;
    if (degInSign <= 4.5 || degInSign >= 25.5) return true;
    if (firstSign === null) firstSign = sign;
    else if (sign !== firstSign) return true;
    if (t === end) break;
  }
  return false;
}

function loadSaturnYearIngresses(year: number, zodiac: VedicChartData['basis']['zodiacId']) {
  const key = `${getEmbeddedEphemerisEpoch()}|${year}|${zodiac}`;
  const cached = saturnYearIngressCache.get(key);
  if (cached) {
    saturnYearIngressCache.delete(key);
    saturnYearIngressCache.set(key, cached);
    return cached;
  }
  const start = Date.UTC(year, 0, 1), end = Date.UTC(year + 1, 0, 1);
  const ingresses = saturnMayCrossSignInYear(start, end, zodiac)
    ? transitArc('saturn', start, end, zodiac).ingresses()
        .map(({ at, sign, direction }) => ({ at, sign, previousSign: (sign + (direction > 0 ? 11 : 1)) % 12 }))
    : [];
  if (saturnYearIngressCache.size >= 128) saturnYearIngressCache.delete(saturnYearIngressCache.keys().next().value!);
  saturnYearIngressCache.set(key, ingresses);
  return ingresses;
}

const RETROGRADE_GAP_MS = 365 * 86_400_000;
const THREE_YEARS_MS = 3 * 365.25 * 86_400_000;

/** 按年缓存土星换座扫描，返回当前七年半期或小土星的精确起讫窗口（含逆行三穿合并与未来 3 年内即将入期节点）。 */
export function resolveSaturnCycleWindow(
  refMs: number,
  moonSignIndex: number,
  saturnSignIndex: number,
  zodiac: VedicChartData['basis']['zodiacId'],
  isActiveSadeSati: boolean,
  isActiveDhaiya: boolean,
): { label: string; startDate: string | null; endDate: string | null; hasRetrogradeDip?: boolean } | null {
  const refYear = new Date(refMs).getUTCFullYear();
  const minYear = 1900, maxYear = 2100;
  const sadeSigns = new Set([(moonSignIndex + 11) % 12, moonSignIndex, (moonSignIndex + 1) % 12]);
  const fmt = (ms: number) => new Date(Math.floor(ms)).toISOString().slice(0, 10);

  if (isActiveSadeSati || isActiveDhaiya) {
    const targetSigns = isActiveSadeSati ? sadeSigns : new Set([saturnSignIndex]);
    const label = isActiveSadeSati ? '土星七年半期' : '小土星期';
    const maxSpanYears = isActiveSadeSati ? 10 : 5;
    let hasRetrogradeDip = false;
    let startMs: number | null = null;
    let candidateStart: number | null = null;
    for (let y = refYear; y >= Math.max(minYear, refYear - maxSpanYears); y--) {
      const hits = loadSaturnYearIngresses(y, zodiac).filter((h) => h.at <= refMs).sort((a, b) => b.at - a.at);
      for (const h of hits) {
        if (candidateStart === null) {
          if (targetSigns.has(h.sign) && !targetSigns.has(h.previousSign)) candidateStart = h.at;
        } else if (candidateStart - h.at > RETROGRADE_GAP_MS) {
          startMs = candidateStart;
          break;
        } else if (targetSigns.has(h.previousSign) && !targetSigns.has(h.sign)) {
          hasRetrogradeDip = true;
          candidateStart = null;
        }
      }
      if (startMs !== null) break;
      if (candidateStart !== null && candidateStart - Date.UTC(y, 0, 1) > RETROGRADE_GAP_MS) {
        startMs = candidateStart;
        break;
      }
    }
    if (startMs === null && candidateStart !== null) startMs = candidateStart;

    let endMs: number | null = null;
    let candidateEnd: number | null = null;
    for (let y = refYear; y <= Math.min(maxYear, refYear + maxSpanYears); y++) {
      const hits = loadSaturnYearIngresses(y, zodiac).filter((h) => h.at > refMs).sort((a, b) => a.at - b.at);
      for (const h of hits) {
        if (candidateEnd === null) {
          if (targetSigns.has(h.previousSign) && !targetSigns.has(h.sign)) candidateEnd = h.at;
        } else if (h.at - candidateEnd > RETROGRADE_GAP_MS) {
          endMs = candidateEnd;
          break;
        } else if (targetSigns.has(h.sign) && !targetSigns.has(h.previousSign)) {
          hasRetrogradeDip = true;
          candidateEnd = null;
        }
      }
      if (endMs !== null) break;
      if (candidateEnd !== null && Date.UTC(y + 1, 0, 1) - candidateEnd > RETROGRADE_GAP_MS) {
        endMs = candidateEnd;
        break;
      }
    }
    if (endMs === null && candidateEnd !== null) endMs = candidateEnd;
    return {
      label,
      startDate: startMs === null ? null : fmt(startMs),
      endDate: endMs === null ? null : fmt(endMs),
      ...(hasRetrogradeDip ? { hasRetrogradeDip: true } : {}),
    };
  }

  // 非在期前瞻完整 3 年（至 refMs + 3×365.25d），严守 Worker CPU < 10ms 预算。
  const horizonMs = refMs + THREE_YEARS_MS;
  const dhaiyaSigns = new Set([(moonSignIndex + 3) % 12, (moonSignIndex + 7) % 12]);
  for (let y = refYear; y <= Math.min(maxYear, refYear + 3); y++) {
    if (Date.UTC(y, 0, 1) > horizonMs) break;
    const hits = loadSaturnYearIngresses(y, zodiac).filter((h) => h.at > refMs && h.at <= horizonMs).sort((a, b) => a.at - b.at);
    for (const h of hits) {
      if (sadeSigns.has(h.sign)) return { label: '下次入七年半期', startDate: fmt(h.at), endDate: null };
      if (dhaiyaSigns.has(h.sign)) return { label: '下次入小土星期', startDate: fmt(h.at), endDate: null };
    }
  }
  return null;
}

function loadAnnualSky(year: number, zodiac: VedicChartData['basis']['zodiacId'], nodeModel: VedicChartData['basis']['nodeModel']): AnnualSky {
  const key = `${getEmbeddedEphemerisEpoch()}|${year}|${zodiac}|${nodeModel}`;
  const cached = annualSkyCache.get(key);
  if (cached) {
    annualSkyCache.delete(key);
    annualSkyCache.set(key, cached);
    return cached;
  }
  const start = Date.UTC(year, 0, 1), end = Date.UTC(year + 1, 0, 1);
  const saturn = transitArc('saturn', start, end, zodiac);
  const jupiter = transitArc('jupiter', start, end, zodiac);
  const rahu = transitArc(nodeModel === 'mean' ? 'mean_node' : 'true_node', start, end, zodiac);
  const ingresses = [
    ...saturn.ingresses().map(hit => ({ ...hit, key: 'saturn' as const })),
    ...jupiter.ingresses().map(hit => ({ ...hit, key: 'jupiter' as const })),
    ...rahu.ingresses().map(hit => ({ ...hit, key: 'rahu' as const })),
  ].sort((a, b) => a.at - b.at);
  const nodeEdges = ingresses.filter(e => e.key === 'rahu').map(e => e.at);
  const cuts = [...new Set([start, ...ingresses.filter(e => e.key !== 'rahu').map(e => e.at), end])];
  const doubleTransit = cuts.slice(1).map((until, i) => {
    const from = cuts[i];
    // 换座之间整座照临不变，用区间内点辨认换座后的一侧（含逆行）。
    const inside = (from + until) / 2;
    const satSign = zodiacSignIndex(saturn.sample(inside)), jupSign = zodiacSignIndex(jupiter.sample(inside));
    return { from, until, satSign, jupSign, shared: sharedSigns(satSign, jupSign) };
  });
  const mid = Date.UTC(year, 6, 15, 12);
  const reference = {
    saturn: zodiacSignIndex(saturn.sample(mid)), jupiter: zodiacSignIndex(jupiter.sample(mid)),
    rahu: zodiacSignIndex(rahu.sample(mid)),
  };
  const value: AnnualSky = { start, end, rahu, ingresses, nodeEdges, doubleTransit, reference };
  if (annualSkyCache.size >= 32) annualSkyCache.delete(annualSkyCache.keys().next().value!);
  annualSkyCache.set(key, value);
  return value;
}

/** 所有运限边界与目标年均用 UTC；同一批驻点和换座同时服务九曜、木土双照和分运叠加。 */
export function vedicTransitYear(data: VedicChartData, year: number) {
  const sky = loadAnnualSky(year, data.basis.zodiacId, data.basis.nodeModel);
  const nodeHits = nodeContacts(data, sky.rahu, sky.nodeEdges, sky.start, sky.end);
  return {
    year,
    ingresses: sky.ingresses.map(item => ({ ...item })),
    nodeHits,
    doubleTransit: sky.doubleTransit.map(item => ({ ...item, shared: [...item.shared] })),
    reference: { ...sky.reference },
  };
}

export function sharedSigns(satSign: number, jupSign: number) {
  return Array.from({ length: 12 }, (_, sign) => sign).filter(sign => vedicDoubleTransit(sign, satSign, jupSign).active);
}

function nodeContacts(data: VedicChartData, track: Track, edges: number[], start: number, end: number) {
  const tight: Array<{ at: number; label: string; deviation: number; exact: boolean }> = [];
  // 近合限同座。除停驻与年首尾，最近点也可能在刚入座或将出座的边界。
  const candidates = [...new Set([...track.extrema, ...edges.flatMap(t => [t - 1, t, t + 1])])]
    .filter(t => t >= start && t < end).sort((a, b) => a - b);
  for (const [node, offset] of [['罗', 0], ['计', 180]] as const) {
    for (const key of ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'] as const) {
      const natal = data.grahas[key];
      const target = offset ? oppositeSiderealLongitude(natal.lon) : natal.lon;
      const matches = track.crossings(target);
      if (matches.length) {
        for (const { at } of matches) tight.push({ at, label: `${node}合本命${GRAHA_NAMES[key].zh}`, deviation: 0, exact: true });
        continue;
      }
      let best: (typeof tight)[number] | undefined;
      for (const at of candidates) {
        const lon = offset ? oppositeSiderealLongitude(track.sample(at)) : normalizeDegrees(track.sample(at));
        if (zodiacSignIndex(lon) !== natal.signIndex) continue;
        const deviation = shortestArcDegrees(lon, natal.lon);
        if (deviation <= 1.5 && (!best || deviation < best.deviation)) {
          best = { at, label: `${node}近合本命${GRAHA_NAMES[key].zh}`, deviation, exact: false };
        }
      }
      if (best) tight.push(best);
    }
  }
  return tight.sort((a, b) => Number(b.exact) - Number(a.exact) || a.at - b.at);
}
