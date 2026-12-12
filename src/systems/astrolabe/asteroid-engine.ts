import { Engine, type EngineData } from 'caelus';
import { serviceUnavailableError } from '../../core/domain-error-base';
import type { RuntimeContext } from '../../core/runtime-context';
import { browserAsteroidData } from '../../data/loaders/asteroid-data';
import { isFrozenDataset } from '../../lib/frozen';
import { WESTERN_PLANET_NAMES_ZH, WESTERN_PLANETS } from '../astrology/constants';
import { embeddedEphemeris, refineStationMotion } from '../astrology/ephemeris';
import { normalizeLongitude as normalize, zodiacSignIndex } from '../astronomy/circle-math';
import { WESTERN_SIGNS_ZH as signs } from '../astrology/constants';

export const baseEngine = embeddedEphemeris;
let extendedEngine: Promise<Engine> | undefined;
const enginesByPacks = new WeakMap<object, { packs: unknown[]; engine: Engine }>();
const frozenAsteroidPacks = new WeakSet<object>();
export const mutableAsteroidEngines = new WeakSet<Engine>();
const asteroidNames = ['ceres', 'pallas', 'juno', 'vesta'] as const;

class AsteroidEngine extends Engine {
  override ecliptic(body: string, jde: number) {
    return asteroidNames.some((name) => name === body) ? super.ecliptic(body, jde) : baseEngine.ecliptic(body, jde);
  }
}

function engineFromPacks([ceres, pallas, juno, vesta]: unknown[]) {
  return new AsteroidEngine({ ...baseEngine.data, chebPacks: { ceres, pallas, juno, vesta } as EngineData['chebPacks'] });
}

function isFrozenAsteroidPack(pack: unknown): pack is object {
  if (pack === null || typeof pack !== 'object') return false;
  if (frozenAsteroidPacks.has(pack)) return true;
  if (!isFrozenDataset(pack)) return false;
  frozenAsteroidPacks.add(pack);
  return true;
}

function cacheExtendedEngine(load: () => Promise<Engine>) {
  if (!extendedEngine) {
    const pending = load();
    extendedEngine = pending;
    void pending.catch(() => { if (extendedEngine === pending) extendedEngine = undefined; });
  }
  return extendedEngine;
}

export async function engineWithAsteroids(context?: RuntimeContext) {
  if (context?.asteroidData) {
    const load = context.asteroidData;
    const packs = await Promise.all(asteroidNames.map((name) => load(name)));
    if (!packs.every(isFrozenAsteroidPack)) {
      const engine = engineFromPacks(packs);
      mutableAsteroidEngines.add(engine);
      return engine;
    }
    const first = packs[0];
    const cached = enginesByPacks.get(first);
    if (cached && packs.every((pack, index) => pack === cached.packs[index])) return cached.engine;
    const engine = engineFromPacks(packs);
    enginesByPacks.set(first, { packs, engine });
    return engine;
  }
  if (typeof __MINGYU_WORKER_ASSETS__ !== 'undefined' && __MINGYU_WORKER_ASSETS__) {
    throw serviceUnavailableError('小行星星历资源加载器未配置。');
  } else if (typeof __MINGYU_BROWSER_ASSETS__ !== 'undefined' && __MINGYU_BROWSER_ASSETS__) {
    return cacheExtendedEngine(async () => engineFromPacks(await Promise.all(asteroidNames.map(browserAsteroidData))));
  } else {
    return cacheExtendedEngine(() => Promise.all([
      import('../astrology/data/ceres_cheb.js'), import('../astrology/data/pallas_cheb.js'),
      import('../astrology/data/juno_cheb.js'), import('../astrology/data/vesta_cheb.js'),
    ]).then((modules) => engineFromPacks(modules.map((module) => module.default))));
  }
}

export const astrolabeBodies = [...WESTERN_PLANETS, 'chiron', 'ceres', 'pallas', 'juno', 'vesta', 'true_node', 'true_lilith']
  .map((id) => [id, WESTERN_PLANET_NAMES_ZH[id]] as const);

export function zodiacPointPosition(longitude: number) {
  const lon = normalize(longitude), signIndex = zodiacSignIndex(lon);
  return { longitude: lon, sign: signs[signIndex], signIndex, degreeInSign: lon - signIndex * 30 };
}

/** Geocentric moving points in the same order and longitude convention as the natal result. */
export function movingPositionsAt(jd: number, bodyIds: ReadonlySet<string>, engine: Engine = baseEngine) {
  return astrolabeBodies.filter(([id]) => bodyIds.has(id)).map(([id, name]) => {
    const value = refineStationMotion(engine.position(id, jd), engine, id, jd);
    return { id, name, ...zodiacPointPosition(value.lon), retrograde: value.retrograde };
  });
}
