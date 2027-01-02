import type { Zodiac } from 'caelus';
import { longitudeArc } from '../astronomy/longitude-arc';
import tables from '../astrolabe/astrolabe-period-tables.json';
import { timestampToJulianDay } from '../shared/julian-day';
import { signedDegreesDifference } from '../astronomy/circle-math';
import { solarArcAcceleration } from './solar-deflection';
import { westernStations } from '../astrolabe/station-index';
import { embeddedEphemeris, getEmbeddedEphemerisEpoch, sampledPlanetRate, usesAnalyticNodeRate } from './ephemeris';

type SlowBody = 'jupiter' | 'saturn' | 'uranus' | 'neptune' | 'pluto' | 'true_node' | 'mean_node';
const tracks = new Map<string, ReturnType<typeof longitudeArc>>();

/** 热带黄道和恒星黄道分别按本派星历取值。缓存恒星位置轨迹，不含本命目标和问句。 */
export function transitArc(body: SlowBody, start: number, end: number, zodiac: Zodiac = 'tropical') {
  const key = [getEmbeddedEphemerisEpoch(), body, start, end, zodiac].join(':');
  const cached = tracks.get(key);
  if (cached) {
    tracks.delete(key);
    tracks.set(key, cached);
    return cached;
  }
  const lon = (jd: number) => embeddedEphemeris.longitude(body, jd, { zodiac });
  const indexed = zodiac === 'tropical' ? westernStations(body, start, end) : undefined;
  const track = longitudeArc(start, end, ts => lon(timestampToJulianDay(ts)),
    body === 'mean_node' ? 0 : (at, lon, days) => solarArcAcceleration(body, tables.maxAcceleration[body], days,
      () => signedDegreesDifference(lon, embeddedEphemeris.longitude('sun', timestampToJulianDay(at), { zodiac }))),
    body === 'true_node',
    usesAnalyticNodeRate(body,zodiac)
      ? ts => embeddedEphemeris.position(body,timestampToJulianDay(ts),{zodiac}).speed
      : ts => sampledPlanetRate(embeddedEphemeris, body, lon, timestampToJulianDay(ts)),
    indexed?.map((s) => s.at));
  if (tracks.size >= 96) tracks.delete(tracks.keys().next().value!);
  tracks.set(key, track);
  return track;
}
