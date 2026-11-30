import { ARCSEC, DEG, Engine, J2000, LIGHT_TIME_AU, earthHeliocentric, mod, nutation, vsopHeliocentric } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';

type Ecliptic = ReturnType<Engine['ecliptic']>;
type Cartesian = [x: number, y: number, z: number];
type Frame = { points: Map<string, Ecliptic>; earth?: Cartesian; deltaPsi?: number };
const tau = 2 * Math.PI;
const analyticPlanets = new Set(['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']);

class EmbeddedEphemeris extends Engine {
  private readonly samples = new Map<number, Frame>();

  private frame(jde: number): Frame {
    let frame = this.samples.get(jde);
    if (!frame) {
      if (this.samples.size >= 2048) this.samples.delete(this.samples.keys().next().value!);
      this.samples.set(jde, frame = { points: new Map() });
    }
    return frame;
  }

  private geocentricVector(body: string, jde: number, frame: Frame): Cartesian {
    const [earthLon, earthLat, radius] = frame.earth ??= earthHeliocentric(this.data, jde);
    const [lon, lat, distance] = vsopHeliocentric(this.data.vsop[body], jde);
    return [
      distance * Math.cos(lat) * Math.cos(lon) - radius * Math.cos(earthLat) * Math.cos(earthLon),
      distance * Math.cos(lat) * Math.sin(lon) - radius * Math.cos(earthLat) * Math.sin(earthLon),
      distance * Math.sin(lat) - radius * Math.sin(earthLat),
    ];
  }

  private apparent(body: string, jde: number, frame: Frame): Ecliptic {
    let lon: number, lat: number, distance: number;
    const sun = body === 'sun';
    if (sun) {
      const [earthLon, earthLat, radius] = frame.earth ??= earthHeliocentric(this.data, jde);
      lon = mod(earthLon + Math.PI, tau);
      lat = -earthLat;
      distance = radius;
    } else {
      let [x, y, z] = this.geocentricVector(body, jde, frame);
      distance = Math.sqrt(x * x + y * y + z * z);
      for (let i = 0; i < 2; i++) {
        const lightTime = LIGHT_TIME_AU * distance;
        const emission = jde - lightTime;
        [x, y, z] = this.geocentricVector(body, emission, this.frame(emission));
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
    const deltaPsi = frame.deltaPsi ??= nutation(this.data, jde)[0];
    return [mod(lon + deltaPsi, tau), lat, distance];
  }

  override ecliptic(body: string, jde: number): Ecliptic {
    const frame = this.frame(jde);
    let point = frame.points.get(body);
    if (!point) {
      // A packed body must keep its native Caelus path.
      point = body === 'sun' || (analyticPlanets.has(body) && !this.data.chebPacks?.[body])
        ? this.apparent(body, jde, frame) : super.ecliptic(body, jde);
      frame.points.set(body, point);
    }
    return point;
  }
}

// Only the built-in ephemeris uses this cache. Injected asteroid packs have their own engines.
export const embeddedEphemeris: Engine = new EmbeddedEphemeris(embeddedData);
