import { jdTT, lunarEclipses, solarEclipses } from 'caelus';
import { fnv1a32 } from '../shared/hash';
import { julianDayToTimestamp, timestampToJulianDay } from '../shared/julian-day';
import { embeddedEphemeris as engine, getEmbeddedEphemerisEpoch } from '../astrology/ephemeris';
import { eclipseBytes, eclipseKinds, eclipseModel, stationEnd, stationStart } from './station-format';
import table from './eclipse-index-tables.json';

type Maximum = { at: number; eclipse: string };
let data: DataView | undefined;

/** 历表只查全球食甚类别与 UT 时刻，不用于接触时刻、观测地点可见性或日月相位。 */
export function indexedEclipses(start: number, end: number) {
  if (getEmbeddedEphemerisEpoch() || start < stationStart || end >= stationEnd || table.model !== eclipseModel) return;
  if (!data) {
    if (!table.data || fnv1a32(table.data) !== table.hash) return;
    const bytes = Uint8Array.from(atob(table.data), c => c.charCodeAt(0));
    if (bytes.length % eclipseBytes) return;
    data = new DataView(bytes.buffer);
  }
  const count = data.byteLength / eclipseBytes;
  const instant = (i: number) => julianDayToTimestamp(data!.getFloat64(i * eclipseBytes, true));
  let lo = 0, hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (instant(mid) < start) lo = mid + 1;
    else hi = mid;
  }
  const events: Maximum[] = [];
  for (let i = lo; i < count; i++) {
    const at = instant(i);
    if (at > end) break;
    const eclipse = eclipseKinds[data.getUint8(i * eclipseBytes + 8)];
    if (!eclipse) return;
    events.push({ at, eclipse });
  }
  return events;
}

/** 非内置星历或未覆盖时间实时重算；同时核算朔望搜索的 UT 黄经和食相几何的 TT 坐标。 */
export function realtimeEclipses(start: number, end: number, charge?: (body: string, jd: number) => void): Maximum[] {
  const ephemeris: typeof engine = charge ? Object.assign(Object.create(engine), {
    longitude(body: string, jd: number) {
      charge(body, jdTT(jd, engine.data));
      return engine.longitude(body, jd);
    },
    ecliptic(body: string, jde: number) {
      charge(body, jde);
      return engine.ecliptic(body, jde);
    },
  }) : engine;
  const left = timestampToJulianDay(start) - 0.75, right = timestampToJulianDay(end) + 0.75;
  return [
    ...solarEclipses(ephemeris, left, right).map(event => ({ at: julianDayToTimestamp(event.tMax), eclipse: 'solar_' + event.type })),
    ...lunarEclipses(ephemeris, left, right).map(event => ({ at: julianDayToTimestamp(event.tMax), eclipse: 'lunar_' + event.type })),
  ];
}
