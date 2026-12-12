import {
  ARCSEC, ChebSeries, DEG, Engine, J2000, LIGHT_TIME_AU, SIGNS, ayanamsa, earthHeliocentric, equatorial, jdTT,
  meanObliquity, mod, moonGeometric, plutoHeliocentric, precessEcliptic,
  type CalcOptions, type Position, type XyzSource,
} from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { Astronomy } from '../astronomy/engine';
import { signedDegreesDifference } from '../astronomy/circle-math';

let embeddedEphemerisEpoch = 0;

export function getEmbeddedEphemerisEpoch(): number {
  return embeddedEphemerisEpoch;
}

const PLUTO_MEEUS_START_JDE = 2409542.5; // 1885-01-01 00:00 TT
const PLUTO_MEEUS_END_JDE = 2488435.5;   // 2101-01-02 00:00 TT (retains full 2100 Caelus parity)
const EPS0_J2000_FRAME = 84381.448 * ARCSEC;
const SIN_EPS0 = Math.sin(EPS0_J2000_FRAME);
const COS_EPS0 = Math.cos(EPS0_J2000_FRAME);

function plutoHelioJ2000Ecliptic(jde: number): [x: number, y: number, z: number] {
  const targetTt = jde - J2000;
  let ut = targetTt;
  for (let i = 0; i < 2; i++) ut -= new Astronomy.AstroTime(ut).tt - targetTt;
  const v = Astronomy.HelioVector(Astronomy.Body.Pluto, new Astronomy.AstroTime(ut));
  return [v.x, v.y * COS_EPS0 + v.z * SIN_EPS0, -v.y * SIN_EPS0 + v.z * COS_EPS0];
}

type Ecliptic = ReturnType<Engine['ecliptic']>;
type Cartesian = [x: number, y: number, z: number];
type LunarState = { xyz: Cartesian; velocity: Cartesian };
type Frame = {
  points: Map<string, Ecliptic>;
  earth?: Cartesian;
  moon?: Cartesian;
  lunarState?: LunarState;
  nutation?: [longitude: number, obliquity?: number];
  lahiriShift?: number;
};
type PositionFrames = Partial<Record<'tropical' | 'sidereal:lahiri', Map<string, Position>>>;
const tau = 2 * Math.PI;
const kmPerAu = 149597870.7;
const earthMoonGm = 403503.2356 * 86400 ** 2;
const analyticPlanets = new Set(['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']);

type VsopAxis = { coefficients: Float64Array; orderLengths: Uint32Array };

function compileVsopAxis(orders: number[][][]): VsopAxis {
  return {
    coefficients: Float64Array.from(orders.flat(2)),
    orderLengths: Uint32Array.from(orders, (order) => order.length * 3),
  };
}

function evaluateVsopAxis({ coefficients, orderLengths }: VsopAxis, t: number) {
  let total = 0;
  let power = 1;
  let offset = 0;
  for (let order = 0; order < orderLengths.length; order++) {
    const end = offset + orderLengths[order];
    let sum = 0;
    for (; offset < end; offset += 3) {
      sum += coefficients[offset] * Math.cos(coefficients[offset + 1] + coefficients[offset + 2] * t);
    }
    total += sum * power;
    power *= t;
  }
  return total;
}

function eclipticToCartesian([lon, lat, distance]: Cartesian): Cartesian {
  const projected = distance * Math.cos(lat);
  return [projected * Math.cos(lon), projected * Math.sin(lon), distance * Math.sin(lat)];
}

function meanNodeLongitude(t: number) {
  return (125.0445479 - 1934.1362891 * t + 0.0020754 * t * t + t ** 3 / 467441 - t ** 4 / 60616000) * DEG;
}

export function refineStationMotion<T extends Position>(position: T, engine: Engine, body: string, jd: number, options?: CalcOptions): T {
  if (typeof engine.longitude !== 'function' || Math.abs(position.speed) >= 0.002) return position;
  // The half-day average can lag a station. Match the period scanner's ±1 minute stencil.
  const step = 1 / 1440;
  const before = engine.longitude(body, jd - step, options);
  const after = engine.longitude(body, jd + step, options);
  const speed = signedDegreesDifference(after, before) / (2 * step);
  return { ...position, speed, retrograde: speed < 0 };
}

export class EmbeddedEphemeris extends Engine {
  private readonly ttByUt = new Map<number, number>();
  private readonly samples = new Map<number, Frame>();
  private readonly positionsByUt = new Map<number, PositionFrames>();
  private readonly registeredSources = new Set<string>();
  private readonly vsopTables = new Map<string, readonly [VsopAxis, VsopAxis, VsopAxis]>();
  private nutationTable?: Float64Array;
  private chironSeries?: ChebSeries;

  private terrestrialTime(jdUt: number) {
    const cached = this.ttByUt.get(jdUt);
    if (cached !== undefined) return cached;
    const jde = jdTT(jdUt);
    if (this.ttByUt.size >= 256) this.ttByUt.delete(this.ttByUt.keys().next().value!);
    this.ttByUt.set(jdUt, jde);
    return jde;
  }

  private frame(jde: number): Frame {
    let frame = this.samples.get(jde);
    if (!frame) {
      if (this.samples.size >= 4096) this.samples.delete(this.samples.keys().next().value!);
      this.samples.set(jde, frame = { points: new Map() });
    }
    return frame;
  }

  private vsopAt(body: string, jde: number): Cartesian {
    let table = this.vsopTables.get(body);
    if (!table) {
      const series = this.data.vsop[body];
      table = [compileVsopAxis(series.L), compileVsopAxis(series.B), compileVsopAxis(series.R)];
      this.vsopTables.set(body, table);
    }
    const t = (jde - J2000) / 365250;
    return [mod(evaluateVsopAxis(table[0], t), tau), evaluateVsopAxis(table[1], t), evaluateVsopAxis(table[2], t)];
  }

  private earthAt(jde: number): Cartesian {
    return this.data.earthPack ? earthHeliocentric(this.data, jde) : this.vsopAt('earth', jde);
  }

  private geocentricVector(body: string, jde: number, earth: Cartesian): Cartesian {
    const [earthLon, earthLat, radius] = earth;
    const [lon, lat, distance] = this.vsopAt(body, jde);
    return [
      distance * Math.cos(lat) * Math.cos(lon) - radius * Math.cos(earthLat) * Math.cos(earthLon),
      distance * Math.cos(lat) * Math.sin(lon) - radius * Math.cos(earthLat) * Math.sin(earthLon),
      distance * Math.sin(lat) - radius * Math.sin(earthLat),
    ];
  }

  private frameNutation(jde: number, frame: Frame, withObliquity = false) {
    if (frame.nutation && (!withObliquity || frame.nutation[1] !== undefined)) return frame.nutation;
    // IAU 1980 arguments and reverse summation order from Caelus.
    const t = (jde - J2000) / 36525;
    const d = (297.85036 + 445267.11148 * t - 0.0019142 * t * t + t ** 3 / 189474) * DEG;
    const m = (357.52772 + 35999.05034 * t - 0.0001603 * t * t - t ** 3 / 300000) * DEG;
    const n = (134.96298 + 477198.867398 * t + 0.0086972 * t * t + t ** 3 / 5620) * DEG;
    const f = (93.27191 + 483202.017538 * t - 0.0036825 * t * t + t ** 3 / 327270) * DEG;
    const om = (125.04452 - 1934.136261 * t + 0.0020708 * t * t + t ** 3 / 450000) * DEG;
    const table = this.nutationTable ??= Float64Array.from(this.data.nutation.flat());
    const knownLongitude = frame.nutation?.[0];
    let dpsi = 0;
    let deps = 0;
    for (let i = table.length - 9; i >= 0; i -= 9) {
      const arg = table[i] * d + table[i + 1] * m + table[i + 2] * n + table[i + 3] * f + table[i + 4] * om;
      if (knownLongitude === undefined) dpsi += Math.sin(arg) * (table[i + 5] + table[i + 6] * t);
      if (withObliquity) deps += Math.cos(arg) * (table[i + 7] + table[i + 8] * t);
    }
    return frame.nutation = [knownLongitude ?? dpsi * 1e-4 * ARCSEC, withObliquity ? deps * 1e-4 * ARCSEC : undefined];
  }

  private lahiriShift(jde: number, frame: Frame) {
    return frame.lahiriShift ??= mod(this.frameNutation(jde, frame)[0] / DEG + ayanamsa(jde, 'lahiri'), 360);
  }

  private lunarState(jde: number, frame: Frame): LunarState {
    if (frame.lunarState) return frame.lunarState;
    // Caelus' series node and apogee use the same three geometric Moon samples.
    const h = 0.01;
    const [x0, y0, z0] = eclipticToCartesian(moonGeometric(this.data, jde - h));
    const [x1, y1, z1] = eclipticToCartesian(moonGeometric(this.data, jde + h));
    return frame.lunarState = {
      xyz: eclipticToCartesian(frame.moon ??= moonGeometric(this.data, jde)),
      velocity: [(x1 - x0) / (2 * h), (y1 - y0) / (2 * h), (z1 - z0) / (2 * h)],
    };
  }

  private apparentMoonPoint(body: string, jde: number, frame: Frame): Ecliptic {
    const nutationLon = this.frameNutation(jde, frame)[0];
    if (body === 'moon') {
      const [lon, lat, distance] = frame.moon ??= moonGeometric(this.data, jde);
      return [mod(lon + nutationLon, tau), lat, distance / kmPerAu];
    }
    if (body === 'mean_node' || body === 'mean_lilith') {
      const t = (jde - J2000) / 36525;
      const node = meanNodeLongitude(t);
      if (body === 'mean_node') return [mod(node + nutationLon, tau), 0, null];
      const meanMoon = (218.3164477 + 481267.88123421 * t - 0.0015786 * t * t + t ** 3 / 538841 - t ** 4 / 65194000) * DEG;
      const anomaly = (134.9633964 + 477198.8675055 * t + 0.0087414 * t * t + t ** 3 / 69699 - t ** 4 / 14712000) * DEG;
      const u = meanMoon - anomaly + Math.PI - node;
      const inclination = 5.145396374 * DEG;
      const lon = node + Math.atan2(Math.cos(inclination) * Math.sin(u), Math.cos(u));
      return [mod(lon + nutationLon, tau), Math.asin(Math.sin(inclination) * Math.sin(u)), null];
    }
    const { xyz: [x, y, z], velocity: [vx, vy, vz] } = this.lunarState(jde, frame);
    if (body === 'true_node') {
      const hx = y * vz - z * vy, hy = z * vx - x * vz;
      const node = mod(Math.atan2(hx, -hy), tau);
      return [mod(node + nutationLon, tau), 0, null];
    }
    const r = Math.sqrt(x * x + y * y + z * z);
    const v2 = vx * vx + vy * vy + vz * vz;
    const rv = x * vx + y * vy + z * vz;
    const ex = (v2 * x - rv * vx) / earthMoonGm - x / r;
    const ey = (v2 * y - rv * vy) / earthMoonGm - y / r;
    const ez = (v2 * z - rv * vz) / earthMoonGm - z / r;
    const e = Math.sqrt(ex * ex + ey * ey + ez * ez);
    const a = 1 / (2 / r - v2 / earthMoonGm);
    const scale = (a * (1 + e)) / e;
    const px = -ex * scale, py = -ey * scale, pz = -ez * scale;
    return [
      mod(Math.atan2(py, px) + nutationLon, tau),
      Math.atan2(pz, Math.hypot(px, py)),
      Math.sqrt(px * px + py * py + pz * pz) / kmPerAu,
    ];
  }

  private apparentOuterBody(jde: number, frame: Frame, xyz: (jd: number) => Cartesian): Ecliptic {
    // Caelus' Pluto series and Chiron pack both yield heliocentric J2000
    // positions. Apply the shared light-time and of-date aberration pipeline.
    const [earthLon, earthLat, radius] = frame.earth ??= this.earthAt(jde);
    const [earthJ2000Lon, earthJ2000Lat] = precessEcliptic(earthLon, earthLat, jde, J2000);
    const [ex, ey, ez] = eclipticToCartesian([earthJ2000Lon, earthJ2000Lat, radius]);
    const geocentric = (at: number): Cartesian => {
      const [x, y, z] = xyz(at);
      return [x - ex, y - ey, z - ez];
    };
    let [x, y, z] = geocentric(jde);
    let distance = Math.sqrt(x * x + y * y + z * z);
    for (let i = 0; i < 2; i++) {
      [x, y, z] = geocentric(jde - LIGHT_TIME_AU * distance);
      distance = Math.sqrt(x * x + y * y + z * z);
    }
    let [lon, lat] = precessEcliptic(mod(Math.atan2(y, x), tau), Math.atan2(z, Math.sqrt(x * x + y * y)), J2000, jde);
    const t = (jde - J2000) / 36525;
    const sunLon = mod(earthLon + Math.PI, tau);
    const k = 20.4898 * ARCSEC;
    const e = 0.016708634 - 0.000042037 * t;
    const perihelion = (102.93735 + 1.71946 * t) * DEG;
    lon += (-k * Math.cos(sunLon - lon) + e * k * Math.cos(perihelion - lon)) / Math.cos(lat);
    lat += -k * Math.sin(lat) * (Math.sin(sunLon - lon) - e * Math.sin(perihelion - lon));
    return [mod(lon + this.frameNutation(jde, frame)[0], tau), lat, distance];
  }

  private apparent(body: string, jde: number, frame: Frame): Ecliptic {
    let lon: number, lat: number, distance: number;
    const sun = body === 'sun';
    if (sun) {
      const [earthLon, earthLat, radius] = frame.earth ??= this.earthAt(jde);
      lon = mod(earthLon + Math.PI, tau);
      lat = -earthLat;
      distance = radius;
    } else {
      let [x, y, z] = this.geocentricVector(body, jde, frame.earth ??= this.earthAt(jde));
      distance = Math.sqrt(x * x + y * y + z * z);
      for (let i = 0; i < 2; i++) {
        const lightTime = LIGHT_TIME_AU * distance;
        const emission = jde - lightTime;
        // Emission times are body-specific. Keep observation times in the shared frame cache.
        [x, y, z] = this.geocentricVector(body, emission, this.earthAt(emission));
        distance = Math.sqrt(x * x + y * y + z * z);
      }
      lon = mod(Math.atan2(y, x), tau);
      lat = Math.atan2(z, Math.sqrt(x * x + y * y));
    }

    // Same FK5 and apparent-equinox corrections as Caelus planetApparent/sunApparent.
    const centuries = (jde - J2000) / 36525;
    const reference = lon - (1.397 + 0.00031 * centuries) * centuries * DEG;
    lon += -0.09033 * ARCSEC + 0.03916 * ARCSEC * (Math.cos(reference) + Math.sin(reference)) * Math.tan(lat);
    lat += 0.03916 * ARCSEC * (Math.cos(reference) - Math.sin(reference));
    if (sun) lon -= (20.4898 * ARCSEC) / distance;
    return [mod(lon + this.frameNutation(jde, frame)[0], tau), lat, distance];
  }

  private cachedEcliptic(body: string, jde: number, frame = this.frame(jde)): Ecliptic {
    let point = frame.points.get(body);
    if (!point) {
      if (this.registeredSources.has(body)) {
        point = super.ecliptic(body, jde);
      } else if (body === 'sun' || (analyticPlanets.has(body) && !this.data.chebPacks?.[body] && !this.data.keplerPack?.bodies[body])) {
        point = this.apparent(body, jde, frame);
      } else if (body === 'mean_node' || body === 'mean_lilith' ||
        (!this.data.moonCheb && (body === 'moon' || body === 'true_node' || body === 'true_lilith'))) {
        point = this.apparentMoonPoint(body, jde, frame);
      } else if (body === 'pluto' && !this.data.chebPacks?.pluto) {
        const useCaelusPluto = jde >= PLUTO_MEEUS_START_JDE && jde < PLUTO_MEEUS_END_JDE;
        point = this.apparentOuterBody(
          jde,
          frame,
          useCaelusPluto ? (at) => eclipticToCartesian(plutoHeliocentric(this.data, at)) : plutoHelioJ2000Ecliptic,
        );
      } else if (body === 'chiron' && this.data.chiron) {
        const series = this.chironSeries ??= new ChebSeries(this.data.chiron);
        point = this.apparentOuterBody(jde, frame, (at) => series.xyz(at));
      } else {
        point = super.ecliptic(body, jde);
      }
      frame.points.set(body, point);
    }
    return point;
  }

  override ecliptic(body: string, jde: number): Ecliptic {
    const [lon, lat, dist] = this.cachedEcliptic(body, jde);
    return [lon, lat, dist];
  }

  override longitude(body: string, jdUt: number, options?: CalcOptions): number {
    const zodiac = options?.zodiac ?? 'tropical';
    if (options?.topocentric || (zodiac !== 'tropical' && zodiac !== 'sidereal:lahiri')) {
      return super.longitude(body, jdUt, options);
    }
    const jde = this.terrestrialTime(jdUt);
    const frame = this.frame(jde);
    const [lon] = this.cachedEcliptic(body, jde, frame);
    // Match Caelus' geocentric longitude and mean ayanamsa correction order.
    return zodiac === 'tropical' ? lon / DEG : mod(lon / DEG - this.lahiriShift(jde, frame), 360);
  }

  private geocentricPosition(body: string, jdUt: number, sidereal: boolean): Position {
    const jde = this.terrestrialTime(jdUt);
    const frame = this.frame(jde);
    const obliquity = meanObliquity(jde) + this.frameNutation(jde, frame, true)[1]!;
    const [lonR, latR, dist] = this.cachedEcliptic(body, jde, frame);
    const [ra, dec] = equatorial(lonR, latR, obliquity);
    const longitude = (lon: number, tt: number, sample: Frame) =>
      sidereal ? mod(lon / DEG - this.lahiriShift(tt, sample), 360) : lon / DEG;
    const lon = longitude(lonR, jde, frame);
    // Caelus samples the two clocks in UT and applies the zodiac shift at each
    // sample before differencing, including at the 0° wrap.
    const h = 0.25;
    const tt0 = this.terrestrialTime(jdUt - h), tt1 = this.terrestrialTime(jdUt + h);
    const frame0 = this.frame(tt0), frame1 = this.frame(tt1);
    const [lon0, lat0] = this.cachedEcliptic(body, tt0, frame0);
    const [lon1, lat1] = this.cachedEcliptic(body, tt1, frame1);
    const speed = (mod(longitude(lon1, tt1, frame1) - longitude(lon0, tt0, frame0) + 540, 360) - 180) / (2 * h);
    return {
      lon, speed, retrograde: speed < 0,
      sign: SIGNS[Math.floor(lon / 30)], signDeg: mod(lon, 30),
      lat: latR / DEG, latSpeed: (lat1 / DEG - lat0 / DEG) / (2 * h), dist,
      ra: ra / DEG, dec: dec / DEG,
    };
  }

  override position(body: string, jdUt: number, options?: CalcOptions): Position {
    const zodiac = options?.zodiac ?? 'tropical';
    if (options?.topocentric || (zodiac !== 'tropical' && zodiac !== 'sidereal:lahiri')) {
      return super.position(body, jdUt, options);
    }
    // Full positions also use UT for the two speed samples.
    let frame = this.positionsByUt.get(jdUt);
    if (!frame) {
      if (this.positionsByUt.size >= 256) this.positionsByUt.delete(this.positionsByUt.keys().next().value!);
      this.positionsByUt.set(jdUt, frame = {});
    }
    const positions = frame[zodiac] ??= new Map();
    let point = positions.get(body);
    if (!point) {
      point = this.geocentricPosition(body, jdUt, zodiac === 'sidereal:lahiri');
      positions.set(body, point);
    }
    // Position fields are scalar. Chart builders can extend or edit this copy.
    return { ...point };
  }

  override registerSource(id: string, source: XyzSource): this {
    this.registeredSources.add(id);
    this.samples.clear();
    this.positionsByUt.clear();
    embeddedEphemerisEpoch += 1;
    return super.registerSource(id, source);
  }
}

// Only the built-in ephemeris uses this cache. Injected asteroid packs have their own engines.
export const embeddedEphemeris: Engine = new EmbeddedEphemeris(embeddedData);
