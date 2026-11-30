import { DEG, DIAMETER_KM, equatorial, gast, jdTT, mod, topocentricEcl, trueObliquity, type Engine } from 'caelus';

const dayRulers = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn'];
const chaldean = ['saturn', 'jupiter', 'mars', 'sun', 'venus', 'mercury', 'moon'];
const tau = 2 * Math.PI;

// Use the same disc limb, standard refraction, search grid and root as Caelus riseSet.
export function solarPlanetaryHour(engine: Engine, jd: number, latitude: number, longitude: number) {
  const phi = latitude * DEG, sinPhi = Math.sin(phi), cosPhi = Math.cos(phi);
  const refraction = (34.076 / 60) * ((1013.25 / 1010) * (283 / (273 + 15))) * DEG;
  const altitudeCache = new Map<number, number>();
  function horizon(t: number) {
    const previous = altitudeCache.get(t);
    if (previous !== undefined) return previous;
    const jde = jdTT(t), eps = trueObliquity(engine.data, jde);
    const [lon, lat, distance] = engine.ecliptic('sun', jde);
    const lst = mod(gast(engine.data, t) + longitude * DEG, tau);
    const [topoLon, topoLat, dist] = topocentricEcl(lon, lat, distance!, lst, phi, 0, eps);
    const [ra, dec] = equatorial(topoLon, topoLat, eps);
    const ha = mod(lst - ra + Math.PI, tau) - Math.PI;
    const altitude = Math.asin(sinPhi * Math.sin(dec) + cosPhi * Math.cos(dec) * Math.cos(ha));
    const radius = Math.asin(DIAMETER_KM.sun / (2 * dist * 149597870.7));
    const value = altitude + (refraction + radius);
    altitudeCache.set(t, value);
    return value;
  }
  function crossing(start: number, rise: boolean) {
    const step = 1 / 48;
    let previous = horizon(start);
    for (let t = start + step; t <= start + 2; t += step) {
      const current = horizon(t);
      if (rise ? previous < 0 && current >= 0 : previous > 0 && current <= 0) {
        let lo = t - step, hi = t, value = horizon(lo);
        for (let i = 0; i < 45; i++) {
          const mid = (lo + hi) / 2;
          if (mid === lo || mid === hi) break;
          const next = horizon(mid);
          if (value * next <= 0) hi = mid;
          else { lo = mid; value = next; }
        }
        return (lo + hi) / 2;
      }
      previous = current;
    }
    return null;
  }
  let sunrise = crossing(jd - 1, true);
  if (sunrise === null || sunrise > jd) return null;
  for (;;) {
    const next = crossing(sunrise + 0.01, true);
    if (next === null || next > jd) break;
    sunrise = next;
  }
  const sunset = crossing(sunrise + 0.01, false);
  if (sunset === null) return null;
  const nextRise = crossing(sunset + 0.01, true);
  if (nextRise === null) return null;
  const isDay = jd < sunset;
  const anchor = isDay ? sunrise : sunset;
  const span = ((isDay ? sunset : nextRise) - anchor) / 12;
  const index = Math.min(Math.floor((jd - anchor) / span), 11);
  const hour = index + (isDay ? 0 : 12);
  const dayRuler = dayRulers[Math.floor(sunrise + 1.5) % 7];
  const start = anchor + index * span;
  return { ruler: chaldean[(chaldean.indexOf(dayRuler) + hour) % 7], kind: isDay ? 'day' as const : 'night' as const,
    hour: hour + 1, dayRuler, start, end: start + span };
}
