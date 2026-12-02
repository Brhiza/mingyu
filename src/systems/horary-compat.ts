import type { Engine } from 'caelus';
import { sameJsonValue } from '../json-value';
import { CLASSICAL_PLANETS, WESTERN_PLANET_NAMES_ZH as PLANET_ZH, WESTERN_SIGNS as SIGNS, type ClassicalPlanet } from './astrology/constants';
import { legacySolarPlanetaryHour } from './astrology/planetary-hour';
import { normalizeDegrees, normalizeLongitude as normDeg } from './astronomy/circle-math';
import {
  aspectTargets, ASPECT_NAME_ZH, calculateHoraryChart, calculateHoraryData, PTOLEMAIC_ASPECTS, queryPairAspect,
  type HoraryCalculationSource, type HoraryData, type LightTransferRecord, type MoonAspectScanItem,
  type PlanetHoraryStatus, type PlanetPositions, type RenderableHoraryData,
} from './horary';

// Replay the original sign scan and linear moon-flow estimate only when verifying a791a181.
type HistoricalMoonAspect = Omit<MoonAspectScanItem, 'julianDay'>;

function scanHistoricalVoidOfCourse(engine: Engine, jdUt: number, planets: Record<ClassicalPlanet, PlanetHoraryStatus>, raw: PlanetPositions) {
  const samples = new Map(CLASSICAL_PLANETS.map((body) => [body, new Map([[jdUt, raw[body].lon]])]));
  const longitudeAt = (body: ClassicalPlanet, time: number) => {
    let byTime = samples.get(body);
    if (!byTime) samples.set(body, byTime = new Map());
    let lon = byTime.get(time);
    if (lon === undefined) { lon = engine.longitude(body, time); byTime.set(time, lon); }
    return lon;
  };
  const wrap = (angle: number) => normalizeDegrees(angle + 180, 360) - 180;
  const crosses = (a: number, b: number) => a * b < 0 && Math.abs(b - a) < 180;
  const root = (left: number, right: number, evaluate: (time: number) => number) => {
    let value = evaluate(left);
    for (let i = 0; i < 45; i++) {
      const middle = (left + right) / 2;
      if (middle === left || middle === right) break;
      const next = evaluate(middle);
      if (value * next <= 0) right = middle;
      else { left = middle; value = next; }
    }
    return (left + right) / 2;
  };
  const sign = normalizeDegrees(Math.floor(longitudeAt('moon', jdUt) / 30), 12), boundary = normalizeDegrees((sign + 1) * 30, 360);
  const edge = (time: number) => wrap(longitudeAt('moon', time) - boundary);
  const step = 0.125, frames = [jdUt];
  let signExit = jdUt + 14, last = edge(jdUt);
  for (let time = jdUt + step; time <= signExit; time += step) {
    const value = edge(time);
    if (crosses(last, value)) { signExit = root(time - step, time, edge); break; }
    frames.push(time);
    last = value;
  }
  if (frames.at(-1)! < signExit) frames.push(signExit);

  let nextAspect: number | null = null;
  const finalIntervalAspects: Array<HistoricalMoonAspect & { julianDay: number }> = [];
  for (let i = 1; i < frames.length; i++) {
    const left = frames[i - 1], right = frames[i], finalInterval = right - left < step;
    if (nextAspect !== null && !finalInterval) continue;
    for (const body of CLASSICAL_PLANETS) {
      if (body === 'moon') continue;
      const separation = (time: number) => longitudeAt('moon', time) - longitudeAt(body, time);
      const before = separation(left), after = separation(right);
      for (const { name: aspect, deg: angle, target } of aspectTargets) {
        if (!crosses(wrap(before - target), wrap(after - target))) continue;
        const hit = root(left, right, (time) => wrap(separation(time) - target));
        if (hit <= jdUt || hit >= signExit) continue;
        if (nextAspect === null || hit < nextAspect) nextAspect = hit;
        if (finalInterval) finalIntervalAspects.push({
          other: body, aspect, aspectDeg: angle, phase: 'applying', julianDay: hit,
          orbDeg: Number(Math.abs(wrap(planets.moon.lon - planets[body].lon - target)).toFixed(3)),
        });
      }
    }
  }
  finalIntervalAspects.sort((a, b) => a.julianDay - b.julianDay);
  return { isVoid: nextAspect === null, sign: SIGNS[sign], signExit, nextAspect, finalIntervalAspects };
}

function scanHistoricalMoonSignFlow(
  planets: Record<ClassicalPlanet, PlanetHoraryStatus>,
): { lastAspect: HistoricalMoonAspect | null; nextAspectBeforeSignExit: HistoricalMoonAspect | null } {
  const moon = planets.moon;
  const signStart = Math.floor(normDeg(moon.lon) / 30) * 30;
  const moonSignDeg = normDeg(moon.lon) - signStart;
  const moonSpeed = moon.speed || 13.176;

  let bestPast: (HistoricalMoonAspect & { dist: number }) | null = null;
  let bestNext: (HistoricalMoonAspect & { dist: number }) | null = null;

  for (const p of CLASSICAL_PLANETS) {
    if (p === 'moon') continue;
    const other = planets[p];
    const relSpeed = moonSpeed - other.speed;

    for (const asp of PTOLEMAIC_ASPECTS) {
      const candidateOffsets = asp.deg === 0 || asp.deg === 180 ? [asp.deg] : [asp.deg, 360 - asp.deg];
      for (const offset of candidateOffsets) {
        const baseTargetLon = normDeg(other.lon + offset);
        const approxDegInSign = normDeg(baseTargetLon - signStart);
        if (approxDegInSign >= 30) continue;

        const approxDt = (approxDegInSign - moonSignDeg) / (relSpeed || 13);
        const refinedTargetLon = normDeg(other.lon + other.speed * approxDt + offset);
        const degInSign = refinedTargetLon - signStart;
        if (degInSign < 0 || degInSign >= 30) continue;

        const diff = degInSign - moonSignDeg;
        const absOrb = Math.abs(diff);
        if (diff < -1e-4) {
          if (!bestPast || absOrb < bestPast.dist) {
            bestPast = { other: p, aspect: asp.name, aspectDeg: asp.deg, orbDeg: Number(absOrb.toFixed(3)), phase: 'separating', dist: absOrb };
          }
        } else if (!bestNext || absOrb < bestNext.dist) {
          bestNext = { other: p, aspect: asp.name, aspectDeg: asp.deg, orbDeg: Number(absOrb.toFixed(3)), phase: 'applying', dist: absOrb };
        }
      }
    }
  }

  return {
    lastAspect: bestPast
      ? { other: bestPast.other, aspect: bestPast.aspect, aspectDeg: bestPast.aspectDeg, orbDeg: bestPast.orbDeg, phase: 'separating' }
      : null,
    nextAspectBeforeSignExit: bestNext
      ? { other: bestNext.other, aspect: bestNext.aspect, aspectDeg: bestNext.aspectDeg, orbDeg: bestNext.orbDeg, phase: 'applying' }
      : null,
  };
}

// Caelus chartAt assigns left-closed arcs without snapping.
function historicalHouse(longitude: number, cusps: number[]) {
  for (let i = 0; i < 12; i++) {
    if (normalizeDegrees(longitude - cusps[i], 360) < normalizeDegrees(cusps[(i + 1) % 12] - cusps[i], 360)) return i + 1;
  }
  return 12;
}

function detectHistoricalLightTransfers(
  raw: PlanetPositions,
  querent: ClassicalPlanet,
  quesited: ClassicalPlanet,
  planets: Record<ClassicalPlanet, PlanetHoraryStatus>,
  orbs: Record<string, number>,
): LightTransferRecord[] {
  if (querent === quesited) return [];
  const results: LightTransferRecord[] = [];
  const speedA = Math.abs(planets[querent].speed);
  const speedB = Math.abs(planets[quesited].speed);

  for (const c of CLASSICAL_PLANETS) {
    if (c === querent || c === quesited) continue;
    const speedC = Math.abs(planets[c].speed);
    const aspCA = queryPairAspect(c, querent, raw, orbs, planets);
    const aspCB = queryPairAspect(c, quesited, raw, orbs, planets);
    if (!aspCA || !aspCB) continue;

    if (speedC > speedA && speedC > speedB) {
      if (aspCA.phase === 'separating' && aspCB.phase === 'applying') {
        results.push({
          kind: 'translation',
          carrier: c,
          planetA: querent,
          planetB: quesited,
          aspectA: aspCA.aspect,
          aspectB: aspCB.aspect,
          descriptionZh: `光线传递：${PLANET_ZH[c]} 刚出离 ${PLANET_ZH[querent]}（${ASPECT_NAME_ZH[aspCA.aspect] ?? aspCA.aspect}），正入相 ${PLANET_ZH[quesited]}（${ASPECT_NAME_ZH[aspCB.aspect] ?? aspCB.aspect}）`,
        });
      } else if (aspCB.phase === 'separating' && aspCA.phase === 'applying') {
        results.push({
          kind: 'translation',
          carrier: c,
          planetA: quesited,
          planetB: querent,
          aspectA: aspCB.aspect,
          aspectB: aspCA.aspect,
          descriptionZh: `光线传递：${PLANET_ZH[c]} 刚出离 ${PLANET_ZH[quesited]}（${ASPECT_NAME_ZH[aspCB.aspect] ?? aspCB.aspect}），正入相 ${PLANET_ZH[querent]}（${ASPECT_NAME_ZH[aspCA.aspect] ?? aspCA.aspect}）`,
        });
      }
    }

    if (speedC < speedA && speedC < speedB && aspCA.phase === 'applying' && aspCB.phase === 'applying') {
      results.push({
        kind: 'collection',
        carrier: c,
        planetA: querent,
        planetB: quesited,
        aspectA: aspCA.aspect,
        aspectB: aspCB.aspect,
        descriptionZh: `光线收集：${PLANET_ZH[querent]}（${ASPECT_NAME_ZH[aspCA.aspect] ?? aspCA.aspect}）与 ${PLANET_ZH[quesited]}（${ASPECT_NAME_ZH[aspCB.aspect] ?? aspCB.aspect}）均入相重星 ${PLANET_ZH[c]}`,
      });
    }
  }
  return results;
}

function historicalMoon(engine: Engine, jdUt: number, planets: Record<ClassicalPlanet, PlanetHoraryStatus>, raw: PlanetPositions) {
  const historicalVoc = scanHistoricalVoidOfCourse(engine, jdUt, planets, raw);
  const archivedMoonFlow = scanHistoricalMoonSignFlow(planets);
  const first = historicalVoc.finalIntervalAspects[0];
  if (historicalVoc.isVoid) archivedMoonFlow.nextAspectBeforeSignExit = null;
  else if (first && first.julianDay === historicalVoc.nextAspect) {
    const { julianDay: _jd, ...aspect } = first;
    archivedMoonFlow.nextAspectBeforeSignExit = aspect;
  }
  return { moonFlow: archivedMoonFlow, voidOfCourse: historicalVoc };
}

export const historicalAlgorithms = {
  house: historicalHouse,
  moon: historicalMoon,
  transfers: detectHistoricalLightTransfers,
};

export function calculateArchivedHorary(source: HoraryCalculationSource, legacyPlanetaryHour = true) {
  const { chart, archivedMoon } = calculateHoraryChart(source, {
    weekdayBasis: 'utc-sunrise',
    planetaryHour: legacyPlanetaryHour ? legacySolarPlanetaryHour : undefined,
    archive: historicalAlgorithms,
  });
  if (!archivedMoon) throw new Error('缺少历史卜卦月亮事件。');
  const { planetaryHourWeekdayBasis: _basis, houseSystemRequested: _requested, moonEvents: _events,
    moonEventWindow: _window, ...archived } = chart;
  const { finalIntervalAspects, ...voidOfCourse } = archivedMoon.voidOfCourse;
  return {
    ...archived, moonFlow: archivedMoon.moonFlow,
    voidOfCourse: { ...voidOfCourse, ...(finalIntervalAspects.length ? { finalIntervalAspects } : {}) },
    limitations: chart.limitations.slice(1),
  };
}

export function verifyHistoricalHorary(data: unknown, source: HoraryCalculationSource, expected: HoraryData, saved: Partial<HoraryData> | undefined): RenderableHoraryData | undefined {
  const archivedGeometry = saved && !Object.hasOwn(saved, 'significatorAntiscia');
  for (const previousHourSolver of [false, true]) {
    if (previousHourSolver || archivedGeometry) {
      const archived = calculateHoraryChart(source, { legacyGeometry: archivedGeometry, previousHourSolver }).chart;
      if (sameJsonValue(data, archived, 1e-9)) return expected;
    }
  }
  const previous = calculateHoraryData(source, { legacyClassical: true });
  if (sameJsonValue(data, previous, 1e-9)) return previous;
  if (saved && !Object.hasOwn(saved, 'planetaryHourWeekdayBasis')) {
    const { planetaryHourWeekdayBasis: _currentBasis, ...unversioned } = previous;
    if (sameJsonValue(data, unversioned, 1e-9)) return expected;
    const { planetaryHour: savedHour, ...savedChart } = saved;
    const matchesLegacy = (candidate: RenderableHoraryData & { planetaryHourWeekdayBasis?: unknown }) => {
      const { planetaryHourWeekdayBasis: _legacyBasis, planetaryHour, ...legacyChart } = candidate;
      return sameJsonValue(savedChart, legacyChart, 1e-9) && sameJsonValue(savedHour, planetaryHour, 1e-8);
    };
    // The former sunrise solver used a different search grid and returned null
    // near polar transitions; match both legacy and current solvers with UTC weekday.
    for (const legacyPlanetaryHour of [true, false]) {
      const legacy = calculateHoraryChart(source, {
        weekdayBasis: 'utc-sunrise', legacyClassical: true,
        planetaryHour: legacyPlanetaryHour ? legacySolarPlanetaryHour : undefined,
      }).chart;
      if (matchesLegacy(legacy)) {
        return legacy;
      }
    }
    if (!Object.hasOwn(saved, 'moonEvents') && !Object.hasOwn(saved, 'moonEventWindow')
      && !Object.hasOwn(saved, 'houseSystemRequested')) {
      for (const legacyPlanetaryHour of [true, false]) {
        const historical = calculateArchivedHorary(source, legacyPlanetaryHour);
        if (matchesLegacy(historical)) {
          return historical;
        }
      }
    }
  }
  return undefined;
}
