import {
  ARCSEC, AYANAMSA_J2000, ChebSeries, DEG, Engine, J2000, LIGHT_TIME_AU, SIGNS, ayanamsa, deltaT, earthHeliocentric, equatorial, jdTT,
  meanObliquity, mod, plutoHeliocentric, precessEcliptic,
  type CalcOptions, type Position, type XyzSource,
} from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { chironSeries as jplChiron, minorObserver, minorApparent, minorFrame } from './minor-bodies';
import { Astronomy } from '../astronomy/engine';
import { angularVelocity, MOTION_HALF_STEP_DAYS } from '../astronomy/root-finder';
import { signedDegreesDifference } from '../astronomy/circle-math';
import { earthMoonGm, kmPerAu, lunarStateAt } from './lunar-state';
import { westernDeltaT } from './western-clock';
import { lunarPlaneCorrection } from './lunar-plane';
import { solarDeflectedRay, type SolarFrame } from './solar-deflection';
import { WESTERN_PLANET_NAMES_ZH } from './constants';
import { planetStationRate, requiresStationRate } from './planet-motion';

let embeddedEphemerisEpoch = 0;

export function getEmbeddedEphemerisEpoch(): number {
  return embeddedEphemerisEpoch;
}

const PLUTO_MEEUS_START_JDE = 2409542.5; // 1885-01-01 00:00 TT
const PLUTO_MEEUS_END_JDE = 2488435.5;   // 2101-01-02 00:00 TT (retains full 2100 Caelus parity)
const PLUTO_BLEND_DAYS = 180;
const EPS0_J2000_FRAME = 84381.448 * ARCSEC;
const SIN_EPS0 = Math.sin(EPS0_J2000_FRAME);
const COS_EPS0 = Math.cos(EPS0_J2000_FRAME);

function quinticSmoothstep(u: number): number {
  return u * u * u * (10 + u * (-15 + 6 * u));
}

function plutoBlendWeight(jde: number): number {
  if (jde <= PLUTO_MEEUS_START_JDE - PLUTO_BLEND_DAYS || jde >= PLUTO_MEEUS_END_JDE + PLUTO_BLEND_DAYS) return 0;
  if (jde >= PLUTO_MEEUS_START_JDE && jde <= PLUTO_MEEUS_END_JDE) return 1;
  const u = jde < PLUTO_MEEUS_START_JDE
    ? (jde - (PLUTO_MEEUS_START_JDE - PLUTO_BLEND_DAYS)) / PLUTO_BLEND_DAYS
    : (PLUTO_MEEUS_END_JDE + PLUTO_BLEND_DAYS - jde) / PLUTO_BLEND_DAYS;
  return quinticSmoothstep(u);
}

function plutoHelioJ2000Ecliptic(jde: number): [x: number, y: number, z: number] {
  const targetTt = jde - J2000;
  let ut = targetTt;
  for (let i = 0; i < 2; i++) ut -= new Astronomy.AstroTime(ut).tt - targetTt;
  const v = Astronomy.HelioVector(Astronomy.Body.Pluto, new Astronomy.AstroTime(ut));
  return [v.x, v.y * COS_EPS0 + v.z * SIN_EPS0, -v.y * SIN_EPS0 + v.z * COS_EPS0];
}

type Ecliptic = ReturnType<Engine['ecliptic']>;
type Cartesian = [x: number, y: number, z: number];
type Frame = SolarFrame & {
  points: Map<string, Ecliptic>;
  earth?: Cartesian;
  earthVector?: Cartesian;
  lunarState?: ReturnType<typeof lunarStateAt>;
  minorObserver?: ReturnType<typeof minorObserver>;
  nodeRate?: number;
  nutation?: [longitude: number, obliquity?: number];
  nutationRate?: number;
  lahiriShift?: number;
};
type PositionFrames = Partial<Record<'tropical' | 'sidereal:lahiri', Map<string, Position>>>;
const tau = 2 * Math.PI;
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
  if (typeof engine.longitude !== 'function') return position;
  // 外部星历与其它黄道也沿用同样的中心差分。两星各自远离停驻仍可能同速。
  if (engine instanceof SupplementalEphemeris && !engine.isSupplement(body)) engine = embedded;
  if (engine instanceof EmbeddedEphemeris && !options?.topocentric &&
    (!options?.zodiac || options.zodiac === 'tropical' || options.zodiac === 'sidereal:lahiri' ||
      engine.usesNodeRate(body,options.zodiac))) return position;
  const speed = angularVelocity(t => engine.longitude(body, t, options), jd);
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
  private readonly minorSeries = new Map<string, ChebSeries>();

  private terrestrialTime(jdUt: number) {
    if (!Number.isFinite(jdUt)) return Number.NaN;
    const cached = this.ttByUt.get(jdUt);
    if (cached !== undefined) return cached;
    const jde = jdTT(jdUt, this.data);
    if (this.ttByUt.size >= 256) this.ttByUt.delete(this.ttByUt.keys().next().value!);
    this.ttByUt.set(jdUt, jde);
    return jde;
  }

  private frame(jde: number): Frame {
    if (!Number.isFinite(jde)) return { points: new Map() };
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

  private frameNutation(jde: number, frame: Frame, withObliquity = false, withRate = false) {
    if (frame.nutation && (!withObliquity || frame.nutation[1] !== undefined) &&
        (!withRate || frame.nutationRate !== undefined)) return frame.nutation;
    // IAU 1980 arguments and reverse summation order from Caelus.
    const t = (jde - J2000) / 36525;
    const d = (297.85036 + 445267.11148 * t - 0.0019142 * t * t + t ** 3 / 189474) * DEG;
    const m = (357.52772 + 35999.05034 * t - 0.0001603 * t * t - t ** 3 / 300000) * DEG;
    const n = (134.96298 + 477198.867398 * t + 0.0086972 * t * t + t ** 3 / 5620) * DEG;
    const f = (93.27191 + 483202.017538 * t - 0.0036825 * t * t + t ** 3 / 327270) * DEG;
    const om = (125.04452 - 1934.136261 * t + 0.0020708 * t * t + t ** 3 / 450000) * DEG;
    const dr = (445267.11148 - 0.0038284*t + 3*t*t/189474)*DEG;
    const mr = (35999.05034 - 0.0003206*t - 3*t*t/300000)*DEG;
    const nr = (477198.867398 + 0.0173944*t + 3*t*t/5620)*DEG;
    const fr = (483202.017538 - 0.007365*t + 3*t*t/327270)*DEG;
    const omr = (-1934.136261 + 0.0041416*t + 3*t*t/450000)*DEG;
    const table = this.nutationTable ??= Float64Array.from(this.data.nutation.flat());
    const knownLongitude = frame.nutation?.[0];
    let dpsi = 0;
    let deps = 0;
    let dpsiRate = 0;
    for (let i = table.length - 9; i >= 0; i -= 9) {
      const arg = table[i] * d + table[i + 1] * m + table[i + 2] * n + table[i + 3] * f + table[i + 4] * om;
      if (knownLongitude === undefined) dpsi += Math.sin(arg) * (table[i + 5] + table[i + 6] * t);
      if (withObliquity) deps += Math.cos(arg) * (table[i + 7] + table[i + 8] * t);
      if (withRate) {
        const argRate = table[i]*dr + table[i+1]*mr + table[i+2]*nr + table[i+3]*fr + table[i+4]*omr;
        dpsiRate += Math.sin(arg)*table[i+6] + Math.cos(arg)*argRate*(table[i+5]+table[i+6]*t);
      }
    }
    if (withRate) frame.nutationRate = dpsiRate * 1e-4 * ARCSEC / 36525;
    return frame.nutation = [knownLongitude ?? dpsi * 1e-4 * ARCSEC, withObliquity ? deps * 1e-4 * ARCSEC : undefined];
  }

  private lahiriShift(jde: number, frame: Frame) {
    return frame.lahiriShift ??= mod(this.frameNutation(jde, frame)[0] / DEG + ayanamsa(jde, 'lahiri'), 360);
  }

  private apparentMoonPoint(body: string, jde: number, frame: Frame): Ecliptic {
    const nutationLon = this.frameNutation(jde, frame)[0];
    if (body === 'moon') {
      const [lon, lat, distance] = (frame.lunarState ??= lunarStateAt(jde)).apparent;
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
    const { xyz: [x, y, z], velocity: [vx, vy, vz] } = frame.lunarState ??= lunarStateAt(jde);
    if (body === 'true_node') {
      const hx = y * vz - z * vy, hy = z * vx - x * vz;
      const correction = lunarPlaneCorrection(jde);
      const node = mod(Math.atan2(hx, -hy)+correction.angle, tau);
      frame.nodeRate = frame.lunarState!.nodeRate + correction.rate;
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

  private apparentOuterBody(body: string, jde: number, frame: Frame, xyz: (jd: number) => Cartesian): Ecliptic {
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
    if (this === embedded) [x, y, z] = solarDeflectedRay([x, y, z], [ex, ey, ez], undefined, false, frame, body);
    const [lon, lat] = precessEcliptic(mod(Math.atan2(y, x), tau), Math.atan2(z, Math.sqrt(x * x + y * y)), J2000, jde);
    return this.apparentDirection(jde, frame, lon, lat, distance);
  }

  /** J2000 平黄道星表方向。未提供恒星自行、距离和径向速度，不套用行星的有限光程。 */
  fixedStarAt(longitude: number, latitude: number, jdUt: number) {
    const jde = this.terrestrialTime(jdUt);
    const [lon, lat] = precessEcliptic(longitude * DEG, latitude * DEG, J2000, jde);
    const [apparent] = this.apparentDirection(jde, this.frame(jde), lon, lat, null);
    return { longitude: apparent / DEG, precessionCorrectionDeg: signedDegreesDifference(lon / DEG, longitude) };
  }

  private apparentDirection(jde: number, frame: Frame, lon: number, lat: number, distance: Ecliptic[2]): Ecliptic {
    const [earthLon] = frame.earth ??= this.earthAt(jde);
    if (distance === null && this === embedded) {
      const earth = frame.earthVector ??= eclipticToCartesian(frame.earth);
      const [x,y,z] = solarDeflectedRay(eclipticToCartesian([lon,lat,1]), earth, earth, true);
      lon = Math.atan2(y,x);
      lat = Math.atan2(z, Math.hypot(x,y));
    }
    const t = (jde - J2000) / 36525;
    const sunLon = mod(earthLon + Math.PI, tau);
    const k = 20.4898 * ARCSEC;
    const e = 0.016708634 - 0.000042037 * t;
    const perihelion = (102.93735 + 1.71946 * t) * DEG;
    const cosLat = Math.cos(lat);
    if (Math.abs(cosLat) > 1e-12) {
      lon += (-k * Math.cos(sunLon - lon) + e * k * Math.cos(perihelion - lon)) / cosLat;
    }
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
      const earth = frame.earth ??= this.earthAt(jde);
      let origin = earth;
      let [x, y, z] = this.geocentricVector(body, jde, earth);
      distance = Math.sqrt(x * x + y * y + z * z);
      for (let i = 0; i < 2; i++) {
        const lightTime = LIGHT_TIME_AU * distance;
        const emission = jde - lightTime;
        // Emission times are body-specific. Keep observation times in the shared frame cache.
        origin = this.earthAt(emission);
        [x, y, z] = this.geocentricVector(body, emission, origin);
        distance = Math.sqrt(x * x + y * y + z * z);
      }
      if (this === embedded) {
        // VSOP 在发射时刻同时移动地球，已含光行差。偏折只取抵达时的地心光束。
        const observer = frame.earthVector ??= eclipticToCartesian(earth);
        [x, y, z] = solarDeflectedRay([x,y,z], observer, eclipticToCartesian(origin), false, frame, body);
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

  private minor(body: string, object: ChebSeries, jde: number, frame: Frame): Ecliptic {
    const base = embedded.frame(jde);
    const observer = base.minorObserver ??= minorObserver(jde, base.lunarState ??= lunarStateAt(jde),
      base.earthVector ??= eclipticToCartesian(base.earth ??= embedded.earthAt(jde)));
    return minorApparent(body, object, jde, observer, embedded.frameNutation(jde,base)[0], frame);
  }

  private cachedEcliptic(body: string, jde: number, frame = this.frame(jde)): Ecliptic {
    let point = frame.points.get(body);
    if (!point) {
      if (this.registeredSources.has(body)) {
        point = super.ecliptic(body, jde);
      } else if (this instanceof SupplementalEphemeris && this.isSupplement(body) &&
        (this.data.chebPacks?.[body] as { frame?: string })?.frame === minorFrame) {
        // Four optional barycentric J2000 packs. Keep mutable or user-provided
        // coefficients and occultation flags out of the shared primary cache.
        let series = this.minorSeries.get(body);
        if (!series) {
          series = new ChebSeries(this.data.chebPacks![body]!);
          this.minorSeries.set(body, series);
        }
        point = this.minor(body, series, jde, frame);
      } else if (this === embedded && body === 'chiron' && jde >= jplChiron.jd0+1 && jde <= jplChiron.jd1) {
        point = this.minor(body, jplChiron, jde, frame);
      } else if (body === 'sun' || (analyticPlanets.has(body) && !this.data.chebPacks?.[body] && !this.data.keplerPack?.bodies[body])) {
        point = this.apparent(body, jde, frame);
      } else if (body === 'mean_node' || body === 'mean_lilith' ||
        (this === embedded && !this.data.moonCheb && (body === 'moon' || body === 'true_node' || body === 'true_lilith'))) {
        point = this.apparentMoonPoint(body, jde, frame);
      } else if (body === 'pluto' && !this.data.chebPacks?.pluto) {
        // C² 五次 Hermite 过渡窗置于 [1885-01-01, 2101-01-02] 外侧，兼顾 1900–2100 Caelus 逐位一致与接缝无阶跃、无速度尖峰。
        const plutoXyz = (at: number): Cartesian => {
          const w = plutoBlendWeight(at);
          if (w === 1) return eclipticToCartesian(plutoHeliocentric(this.data, at));
          if (w === 0) return plutoHelioJ2000Ecliptic(at);
          const [cx, cy, cz] = eclipticToCartesian(plutoHeliocentric(this.data, at));
          const [ax, ay, az] = plutoHelioJ2000Ecliptic(at);
          return [ax + w * (cx - ax), ay + w * (cy - ay), az + w * (cz - az)];
        };
        point = this.apparentOuterBody(body, jde, frame, plutoXyz);
      } else if (body === 'chiron' && this.data.chiron) {
        const series = this.chironSeries ??= new ChebSeries(this.data.chiron);
        point = this.apparentOuterBody(body, jde, frame, (at) => series.xyz(at));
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

  /** 只读本次盘面实际计算的天体。自定义星历不借用内置遮掩判据。 */
  solarDiskNotices(jdUt: number, bodies: readonly string[]) {
    if (!Number.isFinite(jdUt) || (this !== embedded && !(this instanceof SupplementalEphemeris))) return [];
    const jde = this.terrestrialTime(jdUt);
    const frame = this.frame(jde);
    for (const body of bodies) {
      if (this instanceof SupplementalEphemeris ? this.isSupplement(body) :
        analyticPlanets.has(body) || body === 'pluto' || body === 'chiron') this.cachedEcliptic(body, jde, frame);
    }
    if (!frame.disk) return [];
    return bodies.flatMap(body => {
      const hit = frame.disk?.get(body);
      if (!hit) return [];
      const name = WESTERN_PLANET_NAMES_ZH[body] ?? body;
      return [hit === 'foreground'
        ? `${name}地心投影在日面内，位于太阳前方，非太阳遮掩。`
        : `${name}地心投影在日面内，位于太阳背后。排盘用连续延拓位置，不代表可见或实测。`];
    });
  }

  override longitude(body: string, jdUt: number, options?: CalcOptions): number {
    if (!Number.isFinite(jdUt)) return Number.NaN;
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

  usesNodeRate(body: string, zodiac: string) {
    return body === 'true_node' && this === embedded && !this.registeredSources.has(body) && !this.data.moonCheb &&
      (zodiac === 'tropical' || (zodiac.startsWith('sidereal:') && Object.hasOwn(AYANAMSA_J2000,zodiac.slice(9))));
  }

  private geocentricPosition(body: string, jdUt: number, zodiac: string): Position {
    const jde = this.terrestrialTime(jdUt);
    const frame = this.frame(jde);
    const sidereal = zodiac !== 'tropical';
    const mode = zodiac.slice(9);
    const analyticNode = this.usesNodeRate(body,zodiac);
    const obliquity = meanObliquity(jde) + this.frameNutation(jde, frame, true, analyticNode && !sidereal)[1]!;
    const [lonR, latR, dist] = this.cachedEcliptic(body, jde, frame);
    const [ra, dec] = equatorial(lonR, latR, obliquity);
    const longitude = (lon: number, tt: number, sample: Frame) =>
      sidereal ? mod(lon / DEG - this.lahiriShift(tt, sample), 360) : lon / DEG;
    const lon = analyticNode && sidereal && mode !== 'lahiri'
      ? this.longitude(body,jdUt,{zodiac:`sidereal:${mode}`})
      : longitude(lonR, jde, frame);
    if (analyticNode) {
      // 黄经与章动取同一时刻解析导数。恒星黄道中章动抵消，只扣平岁差。
      // ΔT 与所选岁差是 Caelus 的独立慢变量，分别在 UT 和 TT 上取速率。
      const h = MOTION_HALF_STEP_DAYS;
      const clock = this.data.deltaTSeconds ?? deltaT;
      const ttRate = 1 + (clock(jdUt+h) - clock(jdUt-h)) / (2*h*86400);
      const axesRate = sidereal
        ? (ayanamsa(jde-1,mode) - ayanamsa(jde+1,mode)) / 2
        : frame.nutationRate! / DEG;
      const speed = (frame.nodeRate! / DEG + axesRate) * ttRate;
      return {lon, speed, retrograde: speed<0, sign: SIGNS[Math.floor(lon / 30) % 12], signDeg: mod(lon,30),
        lat: 0, latSpeed: 0, dist, ra: ra / DEG, dec: dec / DEG};
    }
    // Caelus samples the two clocks in UT and applies the zodiac shift at each
    // sample before differencing, including at the 0° wrap.
    const h = MOTION_HALF_STEP_DAYS;
    const tt0 = this.terrestrialTime(jdUt - h), tt1 = this.terrestrialTime(jdUt + h);
    const frame0 = this.frame(tt0), frame1 = this.frame(tt1);
    const [lon0, lat0] = this.cachedEcliptic(body, tt0, frame0);
    const [lon1, lat1] = this.cachedEcliptic(body, tt1, frame1);
    let speed = signedDegreesDifference(longitude(lon1, tt1, frame1), longitude(lon0, tt0, frame0)) / (2 * h);
    if ((this === embedded || this instanceof SupplementalEphemeris) && !this.registeredSources.has(body) && requiresStationRate(body, speed)) {
      speed = planetStationRate(t => this.longitude(body, t, sidereal ? { zodiac: 'sidereal:lahiri' } : undefined), jdUt);
    }
    return {
      lon, speed, retrograde: speed < 0,
      sign: SIGNS[Math.floor(lon / 30) % 12], signDeg: mod(lon, 30),
      lat: latR / DEG, latSpeed: (lat1 / DEG - lat0 / DEG) / (2 * h), dist,
      ra: ra / DEG, dec: dec / DEG,
    };
  }

  override position(body: string, jdUt: number, options?: CalcOptions): Position {
    const zodiac = options?.zodiac ?? 'tropical';
    if (options?.topocentric || (zodiac !== 'tropical' && zodiac !== 'sidereal:lahiri')) {
      if (!options?.topocentric && this.usesNodeRate(body,zodiac)) return this.geocentricPosition(body,jdUt,zodiac);
      return super.position(body, jdUt, options);
    }
    if (!Number.isFinite(jdUt)) return this.geocentricPosition(body, jdUt, zodiac);
    // Full positions also use UT for the two speed samples.
    let frame = this.positionsByUt.get(jdUt);
    if (!frame) {
      if (this.positionsByUt.size >= 256) this.positionsByUt.delete(this.positionsByUt.keys().next().value!);
      this.positionsByUt.set(jdUt, frame = {});
    }
    const positions = frame[zodiac] ??= new Map();
    let point = positions.get(body);
    if (!point) {
      point = this.geocentricPosition(body, jdUt, zodiac);
      positions.set(body, point);
    }
    // Position fields are scalar. Chart builders can extend or edit this copy.
    return { ...point };
  }

  override registerSource(id: string, source: XyzSource): this {
    this.registeredSources.add(id);
    this.samples.clear();
    this.positionsByUt.clear();
    // 独立引擎只清空自己的缓存，不能让共享星历误以为默认模型也被覆盖。
    if (this === embedded) embeddedEphemerisEpoch += 1;
    return super.registerSource(id, source);
  }
}

// Only the built-in ephemeris uses this cache. Injected asteroid packs have their own engines.
const embedded = new EmbeddedEphemeris({ ...embeddedData, deltaTSeconds: westernDeltaT });
export const embeddedEphemerisLabel = 'caelus 0.29.0 · 月球 DE440s 谐波校准 · 主要行星计太阳引力偏折';
export const embeddedEphemeris: Engine = embedded;

// 附加小行星不能改变原有天体的时标、真交点解析速度与近停驻方向。
// 单独转发 ecliptic 仍会让 Engine.position 以另一种差分重算主星速度。
export class SupplementalEphemeris extends EmbeddedEphemeris {
  isSupplement(body: string) {
    return Object.hasOwn(this.data.chebPacks ?? {}, body);
  }
  override ecliptic(body: string, jde: number) {
    return this.isSupplement(body) ? super.ecliptic(body, jde) : embedded.ecliptic(body, jde);
  }
  override longitude(body: string, jd: number, options?: CalcOptions) {
    return this.isSupplement(body) ? super.longitude(body, jd, options) : embedded.longitude(body, jd, options);
  }
  override position(body: string, jd: number, options?: CalcOptions) {
    return this.isSupplement(body) ? super.position(body, jd, options) : embedded.position(body, jd, options);
  }
}
/** 仅绝对行星停驻使用日速高阶复算。相对角速度、外部采样器各按原有方式测算。 */
export function sampledPlanetRate(engine: Pick<Engine,'longitude'>, body: string, sample: (jd: number) => number, jd: number) {
  const rate = angularVelocity(sample,jd);
  return engine === embedded && !getEmbeddedEphemerisEpoch() && requiresStationRate(body,rate)
    ? planetStationRate(sample,jd) : rate;
}
export const usesAnalyticNodeRate = (body: string, zodiac: string) => embedded.usesNodeRate(body,zodiac);
export const fixedStarAt = embedded.fixedStarAt.bind(embedded);
export function solarDiskNotices(jd: number, bodies: readonly string[], engine?: Engine) {
  const main = embedded.solarDiskNotices(jd, bodies);
  return engine instanceof SupplementalEphemeris ? main.concat(engine.solarDiskNotices(jd, bodies)) : main;
}
