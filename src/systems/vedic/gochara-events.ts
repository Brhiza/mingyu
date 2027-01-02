import { oppositeSiderealLongitude } from './nakshatra';
import { getEmbeddedEphemerisEpoch } from '../astrology/ephemeris';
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
