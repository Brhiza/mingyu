import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { zodiacSignIndex } from '../astronomy/circle-math';
import { timestampToJulianDay } from '../astronomy/ephemeris';
import { evaluateAspectContact } from '../astrology/aspects';
import { WESTERN_SIGNS_ZH as signs, WESTERN_PLANET_NAMES_ZH } from '../astrology/constants';
import { embeddedEphemeris, getEmbeddedEphemerisEpoch, refineStationMotion } from '../astrology/ephemeris';
import { natalAspectRules } from '../astrology/natal-aspects';
import { calendarProfectionAge, profectionCivilClock } from '../astrology/advanced';
import { inferFortuneScope } from '../../router-model/fortune-scope';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS, parseIsoTimestamp } from '../shared/fixed-offset-time';
import type { AstrolabeIndependentData } from '../astrolabe';
import { classicalRulers } from './compact-basics';

const OUTER_TRANSIT_BODIES = ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const;
const NATAL_TRANSIT_BODIES = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', ...OUTER_TRANSIT_BODIES]);
const MAJOR_TRANSIT_RULES = natalAspectRules.filter(([type]) =>
  type === 'conjunction' || type === 'sextile' || type === 'square' || type === 'trine' || type === 'opposition');
const DAY_MS = 86_400_000;

type TransitContact = { offsetDays: number; deviation: number; isExact: boolean; exactTs?: number };
type TransitFacts = { signLine: string; transitLine: string };

let transitCacheEpoch = -1;
const OUTER_DAY_GRID_CACHE = new Map<number, readonly number[]>();
const OUTER_CROSSING_CACHE = new Map<string, { midTs: number; refinedLon: number }>();
const stableGridContacts = new Map<string, TransitContact[][]>();
const recentTransitFacts = new Map<string, TransitFacts>();
const OUTER_DAY_GRID_MAX = 512;
const OUTER_CROSSING_MAX = 1024;

function ensureTransitCacheEpoch() {
  const epoch = getEmbeddedEphemerisEpoch();
  if (transitCacheEpoch !== epoch) {
    OUTER_DAY_GRID_CACHE.clear();
    OUTER_CROSSING_CACHE.clear();
    stableGridContacts.clear();
    recentTransitFacts.clear();
    transitCacheEpoch = epoch;
  }
}

function rememberTransit<K, V>(cache: Map<K, V>, key: K, value: V, limit: number) {
  if (cache.size >= limit) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
  return value;
}

/** 推运提问未显式传 flow 时，纯渲染期补充轻量木土天海冥行运落座与本命紧密过境，不动序列化 data。 */
export function buildLightweightOuterTransitSection(
  data: AstrolabeIndependentData,
  question: string,
  referenceTime?: string,
  timingMode?: FortuneTimingMode,
  hasExistingFlow = false,
): string {
  const facts = readOuterTransitFacts(data, question, referenceTime, timingMode, hasExistingFlow);
  return facts ? [
    hasExistingFlow ? '【多年度外行星过境扫描】' : '【推运参考】',
    facts.signLine,
    facts.transitLine,
  ].join('\n') : '';
}

function readOuterTransitFacts(
  data: AstrolabeIndependentData,
  question: string,
  referenceTime: string | undefined,
  timingMode: FortuneTimingMode | undefined,
  hasExistingFlow: boolean,
): TransitFacts | undefined {
  const effectiveRef = referenceTime ?? data.flow?.reference.utcDateTime;
  if (data.flow?.period || !effectiveRef) return;
  const parsedRefTs = parseIsoTimestamp(effectiveRef);
  if (!Number.isFinite(parsedRefTs)) return;
  const civil = profectionCivilClock(data.input.birth);
  const refWall = civil.toWall(parsedRefTs);
  const refOffsetMs = refWall - parsedRefTs;
  const refYear = new Date(refWall).getUTCFullYear();
  const scope = inferFortuneScope(
    question,
    refYear,
    refWall - BEIJING_TIMEZONE_HOURS * HOUR_MS,
    data.input.birth.year,
    timingMode,
  );
  if (scope.granularity === 'natal') return;

  const isThreeYearQuery = scope.explicitYears.some((y) => y >= refYear + 2)
    || /(?:未来|近|今后)[3三]年|三年内/u.test(question);
  if (hasExistingFlow && !isThreeYearQuery) return;

  const natalTargets = [
    ...data.angles.filter((a) => a.id === 'asc' || a.id === 'mc').map((a) => ({ id: a.id, name: a.name, longitude: a.longitude })),
    ...data.points.filter((p) => NATAL_TRANSIT_BODIES.has(p.id))
      .map((p) => ({ id: p.id, name: p.name, longitude: p.longitude })),
  ];
  const explicitYearsFiltered = scope.explicitYears.filter((y) => y >= refYear);
  const allowedYears = new Set<number>(
    explicitYearsFiltered.length
      ? explicitYearsFiltered
      : isThreeYearQuery
        ? [refYear, refYear + 1, refYear + 2]
        : scope.years.length
          ? scope.years
          : [refYear],
  );
  const maxAllowedYear = Math.max(refYear, ...allowedYears);
  const maxFutureDelta = isThreeYearQuery ? Math.max(2, maxAllowedYear - refYear) : maxAllowedYear > refYear ? maxAllowedYear - refYear : 0;
  const endOfMaxYearDays = Math.max(0, Math.ceil((Date.UTC(maxAllowedYear, 11, 31, 23, 59, 59) - parsedRefTs) / DAY_MS) + 2);
  const maxDays = Math.min(1500, Math.max(maxFutureDelta > 0 ? Math.round((maxFutureDelta + 0.35) * 365) : 0, endOfMaxYearDays));
  const { birth } = data.input;
  const windowLabel = isThreeYearQuery ? '近三年' : explicitYearsFiltered.length === 1 && explicitYearsFiltered[0] === refYear ? `${refYear}年内` : '近两年';
  ensureTransitCacheEpoch();
  const key = JSON.stringify([parsedRefTs, birth.year, birth.timeZoneId, birth.timezone, data.basis.utcDateTime,
    natalTargets, [...allowedYears].sort((a, b) => a - b), maxDays, windowLabel]);
  const facts = recentTransitFacts.get(key);
  if (facts) return facts;

  const refYmd = new Date(refWall).toISOString().slice(0, 10);
  const refJd = timestampToJulianDay(parsedRefTs);
  const currentOuter = OUTER_TRANSIT_BODIES.map((id) => {
    const pos = refineStationMotion(embeddedEphemeris.position(id, refJd), embeddedEphemeris, id, refJd);
    return {
      id,
      name: WESTERN_PLANET_NAMES_ZH[id] ?? id,
      longitude: pos.lon,
      sign: signs[zodiacSignIndex(pos.lon)],
      retrograde: pos.retrograde,
    };
  });
  const signLine = `当期外行星落座（${refYmd}）：${currentOuter.map((p) => `${p.name}${p.sign}${p.retrograde ? '逆' : ''}`).join('、')}`;
  const stepDays = maxDays >= 30 ? 10 : 1;
  const sampleOffsetsDays: number[] = [0];
  for (let d = stepDays; d <= maxDays; d += stepDays) sampleOffsetsDays.push(d);
  if (maxDays > 0 && sampleOffsetsDays.at(-1) !== maxDays) sampleOffsetsDays.push(maxDays);
  const ascLongitude = data.angles.find(({ id }) => id === 'asc')?.longitude ?? 0;
  const ascSignIdx = zodiacSignIndex(ascLongitude);
  const ascRulerName = classicalRulers[ascSignIdx]!.name;
  const currentProfAge = Math.max(0, calendarProfectionAge(parseIsoTimestamp(data.basis.utcDateTime), parsedRefTs, data.input.birth).years);
  const currentProfLordName = classicalRulers[(ascSignIdx + (currentProfAge % 12)) % 12]!.name;

  type TransitHit = { year: number; offsetDays: number; ymd: string; mid: string; nid: string; type: string; moving: string; label: string; target: string; deviation: number; isExact: boolean };
  const passMap = new Map<string, TransitHit[]>();
  const gridBaseTs = Math.floor(parsedRefTs / DAY_MS) * DAY_MS;
  const recordHit = (offsetDays: number, m: (typeof currentOuter)[number], nat: (typeof natalTargets)[number], type: string, label: string, deviation: number, isExact: boolean, exactTs?: number) => {
    const ts = exactTs ?? ((offsetDays === 0 ? parsedRefTs : gridBaseTs) + offsetDays * DAY_MS);
    const approxWall = new Date(ts + refOffsetMs);
    const approxDay = approxWall.getUTCDate();
    const approxHour = approxWall.getUTCHours();
    const nearMonthEdge = (approxDay === 1 && approxHour < 3) || (approxDay >= 28 && approxHour >= 21);
    const wall = nearMonthEdge ? new Date(civil.toWall(ts)) : approxWall;
    const year = wall.getUTCFullYear();
    if (!allowedYears.has(year)) return;
    const ymd = wall.toISOString().slice(0, 7);
    const key = `${year}:${m.id}:${nat.id}:${type}`;
    const list = passMap.get(key) ?? [];
    const hit: TransitHit = { year, offsetDays, ymd, mid: m.id, nid: nat.id, type, moving: m.name, label, target: nat.name, deviation, isExact };
    const existingIdx = list.findIndex((p) => Math.abs(p.offsetDays - offsetDays) <= 30 || p.ymd === ymd);
    if (existingIdx >= 0) {
      const prev = list[existingIdx]!;
      if ((isExact && !prev.isExact) || (isExact === prev.isExact && (deviation < prev.deviation || (deviation === prev.deviation && offsetDays < prev.offsetDays)))) {
        list[existingIdx] = hit;
      }
    } else {
      list.push(hit);
    }
    passMap.set(key, list);
  };
  const gridLons = sampleOffsetsDays.map((offsetDays, gIdx) => {
    if (gIdx === 0) return currentOuter.map((p) => p.longitude);
    const dayMs = gridBaseTs + offsetDays * DAY_MS;
    let cached = OUTER_DAY_GRID_CACHE.get(dayMs);
    if (!cached) {
      const jd = timestampToJulianDay(dayMs);
      cached = OUTER_TRANSIT_BODIES.map((id) => embeddedEphemeris.longitude(id, jd));
      if (OUTER_DAY_GRID_CACHE.size >= OUTER_DAY_GRID_MAX) OUTER_DAY_GRID_CACHE.clear();
      OUTER_DAY_GRID_CACHE.set(dayMs, cached);
    }
    return cached;
  });
  const signedOffset = (lon: number, target: number) => ((lon - target + 540) % 360) - 180;
  const gridKey = JSON.stringify([gridBaseTs, maxDays, natalTargets.map(({ longitude }) => longitude)]);
  const cachedContacts = stableGridContacts.get(gridKey);
  const gridContacts: TransitContact[][] = [];
  let ruleIndex = 0;
  for (let mIdx = 0; mIdx < currentOuter.length; mIdx++) {
    const m = currentOuter[mIdx]!;
    for (const nat of natalTargets) {
      for (const [type, label, angle] of MAJOR_TRANSIT_RULES) {
        const maxOrb = angle === 60 || angle === 120 ? 1.5 : 2.0;
        const c0 = evaluateAspectContact(gridLons[0]![mIdx]!, nat.longitude, angle, maxOrb);
        if (c0.deviation <= maxOrb) recordHit(0, m, nat, type, label, c0.deviation, c0.deviation <= 0.15, parsedRefTs);
        const targets = angle > 0 && angle < 180
          ? [(nat.longitude + angle) % 360, (nat.longitude - angle + 360) % 360]
          : [(nat.longitude + angle) % 360];
        // The first grid point is the exact reference instant. Only the first
        // two cells can depend on it, including the local-minimum neighbor check.
        const stableContacts = cachedContacts?.[ruleIndex++] ?? [];
        const firstStableCell = 2;
        const cellCount = sampleOffsetsDays.length - 1;
        const scanCount = cachedContacts ? Math.min(firstStableCell, cellCount) : cellCount;
        const addContact = (g: number, offsetDays: number, deviation: number, isExact: boolean, exactTs?: number) => {
          if (g >= firstStableCell) stableContacts.push({ offsetDays, deviation, isExact, exactTs });
          else recordHit(offsetDays, m, nat, type, label, deviation, isExact, exactTs);
        };
        for (let g = 0; g < scanCount; g++) {
          const d0 = sampleOffsetsDays[g]!;
          const d1 = sampleOffsetsDays[g + 1]!;
          const lon0 = gridLons[g]![mIdx]!;
          const lon1 = gridLons[g + 1]![mIdx]!;
          for (const tgt of targets) {
            const e0 = signedOffset(lon0, tgt);
            const e1 = signedOffset(lon1, tgt);
            if (e0 * e1 <= 0 && Math.abs(e0) + Math.abs(e1) < 60) {
              let lo = g === 0 ? parsedRefTs : gridBaseTs + d0 * DAY_MS;
              let hi = gridBaseTs + d1 * DAY_MS;
              let midTs: number;
              let refinedLon: number;
              const crossKey = g >= 1 ? `${m.id}|${lo}|${hi}|${tgt}` : '';
              const cachedCross = crossKey ? OUTER_CROSSING_CACHE.get(crossKey) : undefined;
              if (cachedCross) {
                midTs = cachedCross.midTs;
                refinedLon = cachedCross.refinedLon;
              } else {
                let elo = e0;
                for (let iter = 0; iter < 7; iter++) {
                  const mid = (lo + hi) / 2;
                  const emid = signedOffset(embeddedEphemeris.longitude(m.id, timestampToJulianDay(mid)), tgt);
                  if (elo * emid <= 0) {
                    hi = mid;
                  } else {
                    lo = mid;
                    elo = emid;
                  }
                }
                midTs = (lo + hi) / 2;
                refinedLon = embeddedEphemeris.longitude(m.id, timestampToJulianDay(midTs));
                if (crossKey) {
                  if (OUTER_CROSSING_CACHE.size >= OUTER_CROSSING_MAX) OUTER_CROSSING_CACHE.clear();
                  OUTER_CROSSING_CACHE.set(crossKey, { midTs, refinedLon });
                }
              }
              const estOff = (midTs - gridBaseTs) / DAY_MS;
              const c = evaluateAspectContact(refinedLon, nat.longitude, angle, maxOrb);
              if (c.deviation <= maxOrb) addContact(g, estOff, c.deviation, true, midTs);
            } else if (Math.min(Math.abs(e0), Math.abs(e1)) <= maxOrb + 1.5) {
              const nearEnd = Math.abs(e1) < Math.abs(e0);
              const k = nearEnd ? g + 1 : g;
              const absK = Math.abs(signedOffset(gridLons[k]![mIdx]!, tgt));
              const absPrev = k > 0 ? Math.abs(signedOffset(gridLons[k - 1]![mIdx]!, tgt)) : Infinity;
              const absNext = k < sampleOffsetsDays.length - 1 ? Math.abs(signedOffset(gridLons[k + 1]![mIdx]!, tgt)) : Infinity;
              const isLocalMin = k === 0 ? absK < absNext : k === sampleOffsetsDays.length - 1 ? absK < absPrev : (absK <= absPrev && absK <= absNext);
              if (isLocalMin) {
                const off = nearEnd ? d1 : d0;
                const c = evaluateAspectContact(nearEnd ? lon1 : lon0, nat.longitude, angle, maxOrb);
                if (c.deviation <= maxOrb) addContact(g, off, c.deviation, false);
              }
            }
          }
        }
        for (const { offsetDays, deviation, isExact, exactTs } of stableContacts) {
          recordHit(offsetDays, m, nat, type, label, deviation, isExact, exactTs);
        }
        if (!cachedContacts) gridContacts.push(stableContacts);
      }
    }
  }
  if (!cachedContacts) rememberTransit(stableGridContacts, gridKey, gridContacts, 64);
  const deduped: Array<TransitHit & { spanNote?: string }> = [...passMap.values()].map((passes) => {
    const chrono = [...passes].sort((a, b) => a.offsetDays - b.offsetDays);
    const exactPasses = chrono.filter((p) => p.isExact);
    const anchor = exactPasses.length
      ? exactPasses[0]!
      : [...chrono].sort((a, b) => a.deviation - b.deviation || a.offsetDays - b.offsetDays)[0]!;
    const tightestDev = exactPasses.length ? Math.min(...exactPasses.map((p) => p.deviation)) : anchor.deviation;
    const exactMonths = [...new Set(exactPasses.map((p) => p.ymd.slice(5)))];
    return exactMonths.length >= 2
      ? { ...anchor, deviation: tightestDev, spanNote: `${exactMonths.slice(0, 3).join('/')}多轮` }
      : anchor;
  });
  const byYear = new Map<number, Array<TransitHit & { spanNote?: string }>>();
  for (const hit of deduped) {
    const arr = byYear.get(hit.year) ?? [];
    arr.push(hit);
    byYear.set(hit.year, arr);
  }
  const yearsSorted = [...byYear.keys()].sort((a, b) => a - b).slice(0, isThreeYearQuery ? 3 : 2);
  const perYearCap = 22;
  const picked: Array<TransitHit & { spanNote?: string }> = [];
  for (const y of yearsSorted) {
    const preProfAge = Math.max(0, y - data.input.birth.year - 1);
    const postProfAge = Math.max(0, y - data.input.birth.year);
    const yearProfLords = new Set([
      classicalRulers[(ascSignIdx + (preProfAge % 12)) % 12]!.name,
      classicalRulers[(ascSignIdx + (postProfAge % 12)) % 12]!.name,
      currentProfLordName,
    ]);
    const priorityScore = (h: TransitHit) => {
      const isHard = h.type === 'conjunction' || h.type === 'square' || h.type === 'opposition';
      const isSlowTarget = h.nid === 'uranus' || h.nid === 'neptune' || h.nid === 'pluto';
      const isSlowMover = h.mid === 'uranus' || h.mid === 'neptune' || h.mid === 'pluto';
      return h.deviation
        + (!h.isExact ? 2.5 : 0)
        + (isHard ? -0.4 : 0.25)
        + (isHard && isSlowTarget ? -0.35 : 0)
        + (h.isExact && h.mid === 'jupiter' && isSlowTarget ? -0.35 : 0)
        + (h.deviation <= 1.5 && isSlowMover ? -0.3 : 0)
        + (['sun', 'moon', 'asc', 'mc'].includes(h.nid) ? -0.25 : 0)
        + (h.mid === 'jupiter' || h.mid === 'saturn' ? -0.25 : 0)
        + (h.target === ascRulerName || yearProfLords.has(h.target) ? -0.4 : 0)
        + (h.nid === 'mercury' || h.nid === 'venus' ? -0.15 : 0);
    };
    const items = (byYear.get(y) ?? []).sort((a, b) => priorityScore(a) - priorityScore(b) || a.offsetDays - b.offsetDays);
    const yearPicked = items.slice(0, perYearCap);
    const hasSlowOuter = yearPicked.some((h) => h.mid === 'pluto' || h.mid === 'uranus' || h.mid === 'neptune');
    if (!hasSlowOuter && yearPicked.length) {
      const slowFallback = items.slice(perYearCap).find((h) => h.mid === 'pluto' && h.deviation <= 1.5)
        ?? items.slice(perYearCap).find((h) => (h.mid === 'uranus' || h.mid === 'neptune' || h.mid === 'pluto') && h.deviation <= 1.5);
      if (slowFallback) yearPicked[yearPicked.length - 1] = slowFallback;
    }
    picked.push(...yearPicked);
  }
  if (!picked.some((h) => h.mid === 'pluto')) {
    const tightPluto = deduped
      .filter((h) => h.mid === 'pluto' && h.deviation <= 1.5)
      .sort((a, b) => a.deviation - b.deviation || a.offsetDays - b.offsetDays)[0];
    if (tightPluto && picked.length) {
      picked[picked.length - 1] = tightPluto;
    } else if (tightPluto) {
      picked.push(tightPluto);
    }
  }
  const cappedPicked = picked
    .slice(0, 66)
    .sort((a, b) => a.offsetDays - b.offsetDays || a.ymd.localeCompare(b.ymd));
  const topHits = cappedPicked.map((h) => {
    const devLabel = h.isExact && h.deviation <= 0.15 ? '精确成相' : !h.isExact ? `逼近${h.deviation.toFixed(1)}°` : `${h.deviation.toFixed(1)}°`;
    return `${h.ymd}${h.spanNote ? `(${h.spanNote})` : ''}行运${h.moving}${h.label}本命${h.target}(${devLabel})`;
  });
  let transitLine: string;
  if (!topHits.length) {
    transitLine = `${windowLabel}外行星对四轴与七政无紧密过境相位。`;
  } else if (topHits.length <= 4) {
    transitLine = `${windowLabel}重点过境触发：${topHits.join('；')}。`;
  } else {
    const chunks: string[] = [];
    for (let i = 0; i < topHits.length; i += 4) {
      const suffix = i + 4 >= topHits.length ? '。' : '';
      chunks.push(`${topHits.slice(i, i + 4).join('；')}${suffix}`);
    }
    transitLine = `${windowLabel}重点过境触发：\n${chunks.join('\n')}`;
  }
  return rememberTransit(recentTransitFacts, key, { signLine, transitLine }, 96);
}
