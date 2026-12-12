import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { normalizeDegrees, shortestArcDegrees, zodiacSignIndex } from '../astronomy/circle-math';
import { julianDayToUtcIso, timestampToJulianDay } from '../astronomy/ephemeris';
import { evaluateAspectContact } from '../astrology/aspects';
import { WESTERN_SIGNS_ZH as signs, WESTERN_PLANET_NAMES_ZH, WESTERN_PLANETS } from '../astrology/constants';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { natalAspectRules } from '../astrology/natal-aspects';
import { chartAxesAt, houseAt, westernChartAt } from '../astrology/geometry';
import { anniversaryAt, profectionCivilClock } from '../astrology/advanced';
import { inferFortuneScope } from '../../router-model/fortune-scope';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS, formatPromptInstant, parseIsoTimestamp } from '../shared/fixed-offset-time';
import type { AstrolabeIndependentData } from '../astrolabe';
import { classicalRulers, findNatalHouseByCusps, formatPointDignityAndSolar } from './compact-basics';

export function buildExtendedSolarReturnAnchors(
  data: AstrolabeIndependentData,
  question: string,
  referenceTime?: string,
  timingMode?: FortuneTimingMode,
): string {
  const effectiveRef = referenceTime ?? data.flow?.reference.utcDateTime;
  if (!effectiveRef || (!/返照/u.test(question) && !data.flow?.solarReturn)) return '';
  const parsedRefTs = parseIsoTimestamp(effectiveRef);
  if (!Number.isFinite(parsedRefTs)) return '';
  const civil = profectionCivilClock(data.input.birth);
  const refWall = civil.toWall(parsedRefTs);
  const refYear = new Date(refWall).getUTCFullYear();
  const scope = inferFortuneScope(
    question,
    refYear,
    refWall - BEIJING_TIMEZONE_HOURS * HOUR_MS,
    data.input.birth.year,
    timingMode,
  );
  if (scope.granularity === 'natal') return '';
  const wantMulti = scope.explicitYears.some((y) => y >= refYear + 1) || /(?:未来|近|今后)[3三]年|三年内/u.test(question);
  if (!wantMulti) return '';

  const natalSun = data.points.find((p) => p.id === 'sun')?.longitude;
  if (natalSun === undefined) return '';
  const coveredYears = new Set<number>(
    (data.flow?.solarReturn?.status === 'calculated' ? data.flow.solarReturn.charts : []).map((c) => {
      const ts = parseIsoTimestamp(c.utcDateTime);
      return Number.isFinite(ts) ? new Date(civil.toWall(ts)).getUTCFullYear() : -1;
    }),
  );
  const maxYear = Math.min(2099, refYear + (/(?:[3三]年)/u.test(question) ? 2 : 1));
  const missingYears = scope.years.filter((y) => y >= refYear && y <= maxYear && !coveredYears.has(y));
  if (!missingYears.length) return '';

  const natalTs = parseIsoTimestamp(data.basis.utcDateTime);
  const natalWall = civil.toWall(natalTs);
  const loc = data.flow?.solarReturn?.status === 'calculated'
    ? data.flow.solarReturn.location
    : { latitude: data.basis.coordinates.latitude, longitude: data.basis.coordinates.longitude };
  const tzOpts = { timezone: data.basis.timezone, timeZoneId: data.input.birth.timeZoneId };
  const natalHouseOf = (lon: number) => findNatalHouseByCusps(data.houses, lon);
  const residual = (jd: number) => ((embeddedEphemeris.longitude('sun', jd) - natalSun + 540) % 360) - 180;
  const lines = missingYears.flatMap((year) => {
    const approxTs = civil.fromWall(anniversaryAt(natalWall, year));
    const centerJd = timestampToJulianDay(approxTs);
    let lo = centerJd - 4;
    let hi = centerJd + 4;
    let rLo = residual(lo);
    if (rLo * residual(hi) > 0) return [];
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const rMid = residual(mid);
      if (rLo * rMid <= 0) { hi = mid; }
      else { lo = mid; rLo = rMid; }
    }
    const hitJd = (lo + hi) / 2;
    const hitIso = julianDayToUtcIso(hitJd);
    const { degeneracyReason } = chartAxesAt(embeddedEphemeris, hitJd, loc.latitude, loc.longitude);
    if (degeneracyReason) return [];
    const chart = westernChartAt(embeddedEphemeris, hitJd, loc.latitude, loc.longitude, { houseSystem: data.basis.requestedHouseSystem ?? data.basis.houseSystem });
    const ascLon = normalizeDegrees(chart.angles.asc, 360);
    const mcLon = normalizeDegrees(chart.angles.mc, 360);
    const ascSign = zodiacSignIndex(ascLon);
    const mcSign = zodiacSignIndex(mcLon);
    const srHouseOf = (lon: number) => (chart.cusps.length === 12 ? houseAt(lon, chart.cusps) : natalHouseOf(lon));
    const sunPt = chart.bodies.sun;
    const sunLon = normalizeDegrees(sunPt.lon, 360);
    const moonLon = normalizeDegrees(chart.bodies.moon.lon, 360);
    const nhAsc = natalHouseOf(ascLon);
    const nhMc = natalHouseOf(mcLon);
    const srSunH = srHouseOf(sunLon);
    const srMoonH = srHouseOf(moonLon);
    const nhMoon = natalHouseOf(moonLon);
    const dscLon = normalizeDegrees(ascLon + 180, 360);
    const icLon = normalizeDegrees(mcLon + 180, 360);
    const axisAngles: ReadonlyArray<readonly [string, number]> = [
      ['ASC', ascLon],
      ['MC', mcLon],
      ['DSC', dscLon],
      ['IC', icLon],
    ];
    const angularHits = WESTERN_PLANETS.flatMap((id) => {
      const pt = chart.bodies[id];
      if (!pt) return [];
      const bLon = normalizeDegrees(pt.lon, 360);
      const nearest = axisAngles
        .map(([label, aLon]) => ({ label, dist: shortestArcDegrees(bLon, aLon) }))
        .sort((a, b) => a.dist - b.dist)[0];
      return nearest && nearest.dist <= 5 ? [`${WESTERN_PLANET_NAMES_ZH[id]}合${nearest.label}(${nearest.dist.toFixed(1)}°)`] : [];
    });
    const srBodyPlanets = WESTERN_PLANETS
      .flatMap((id) => {
        const pt = chart.bodies[id];
        if (!pt) return [];
        const lon = normalizeDegrees(pt.lon, 360);
        const signIdx = zodiacSignIndex(lon);
        const signZh = signs[signIdx] ?? '';
        const retro = Boolean((pt as { retrograde?: boolean; speed?: number }).retrograde || (typeof (pt as { speed?: number }).speed === 'number' && (pt as { speed?: number }).speed! < 0));
        const digTag = formatPointDignityAndSolar({
          id,
          name: WESTERN_PLANET_NAMES_ZH[id] ?? id,
          longitude: lon,
          sign: signZh,
          degreeInSign: lon % 30,
          house: srHouseOf(lon) ?? 1,
          retrograde: retro,
        } as AstrolabeIndependentData['points'][number], sunLon);
        return [{ id, name: WESTERN_PLANET_NAMES_ZH[id] ?? id, lon, signZh, digTag }];
      });
    const srBodyPlacement = srBodyPlanets
      .filter((b) => b.id !== 'sun' && b.id !== 'moon')
      .map((b) => `${b.name}${b.signZh}${b.digTag}第${srHouseOf(b.lon) ?? '?'}宫`)
      .join('·');
    const srToNatalTargets = [
      ...data.angles.filter((a) => a.id === 'asc' || a.id === 'mc').map((a) => ({ id: a.id, name: a.name, lon: a.longitude })),
      ...data.points.filter((p) => (WESTERN_PLANETS as readonly string[]).includes(p.id))
        .map((p) => ({ id: p.id, name: p.name, lon: p.longitude })),
    ];
    const srAspectRules = natalAspectRules.filter(([t]) => ['conjunction', 'opposition', 'square', 'trine', 'sextile'].includes(t));
    const srSources = [
      { id: 'asc', name: 'ASC', lon: ascLon, isAxis: true },
      { id: 'mc', name: 'MC', lon: mcLon, isAxis: true },
      ...srBodyPlanets.map((b) => ({ ...b, isAxis: false })),
    ];
    const srTightHits: Array<{ text: string; dev: number; score: number }> = [];
    for (const mb of srSources) {
      for (const nt of srToNatalTargets) {
        if (mb.id === 'sun' && nt.id === 'sun') continue;
        if (mb.isAxis && (nt.id === 'asc' || nt.id === 'mc')) continue;
        for (const [, label, ang] of srAspectRules) {
          const c = evaluateAspectContact(mb.lon, nt.lon, ang, 2.0);
          if (c.deviation <= 2.0) {
            const score = c.deviation - (mb.isAxis ? 0.35 : 0);
            srTightHits.push({ text: `返照${mb.name}${label}本命${nt.name}(${c.deviation.toFixed(1)}°)`, dev: c.deviation, score });
          }
        }
      }
    }
    const srTopNatal = srTightHits.sort((a, b) => a.score - b.score || a.dev - b.dev).slice(0, 8).map((h) => h.text);
    const srInternalHits: Array<{ text: string; dev: number }> = [];
    for (let i = 0; i < srBodyPlanets.length; i++) {
      for (let j = i + 1; j < srBodyPlanets.length; j++) {
        const a = srBodyPlanets[i]!;
        const b = srBodyPlanets[j]!;
        for (const [, label, ang] of srAspectRules) {
          const c = evaluateAspectContact(a.lon, b.lon, ang, 2.5);
          if (c.deviation <= 2.5) {
            srInternalHits.push({ text: `${a.name}${label}${b.name}(${c.deviation.toFixed(1)}°)`, dev: c.deviation });
          }
        }
      }
    }
    const srTopInternal = srInternalHits.sort((a, b) => a.dev - b.dev).slice(0, 5).map((h) => h.text);
    const ascDegInSign = ascLon % 30;
    const isNearAscBoundary = ascDegInSign >= 29 || ascDegInSign <= 1;
    const ascMinus1House = natalHouseOf(normalizeDegrees(ascLon - 1, 360));
    const ascPlus1House = natalHouseOf(normalizeDegrees(ascLon + 1, 360));
    const crossesNatalHouse = ascMinus1House !== undefined && ascPlus1House !== undefined && ascMinus1House !== ascPlus1House;
    const srAscEdge = isNearAscBoundary && crossesNatalHouse
      ? '·ASC临换座与跨宫边界'
      : crossesNatalHouse
        ? '·ASC临跨宫边界'
        : isNearAscBoundary
          ? '·ASC临换座边界(同本命宫内微差换主)'
          : '';
    const hitWallTs = civil.toWall(Date.parse(hitIso));
    const hitWallDate = new Date(hitWallTs);
    const hitYear = hitWallDate.getUTCFullYear();
    const yearEndTs = Date.UTC(hitYear + 1, 0, 1);
    const daysLeftInYear = Math.max(1, Math.round((yearEndTs - hitWallTs) / 86_400_000));
    const governsNextFull = daysLeftInYear < 45 && hitYear + 1 <= maxYear;
    const beyondMaxTail = daysLeftInYear < 45 && hitYear + 1 > maxYear;
    const partialYearNote = governsNextFull
      ? `（主辖${hitYear + 1}年全年主段，约占90%）`
      : beyondMaxTail
        ? `（仅涉${hitYear}年末${daysLeftInYear}天，次年超出本次查询范围）`
        : '';
    if (beyondMaxTail) {
      return [
        `未来返照 ${formatPromptInstant(hitIso, tzOpts)}${partialYearNote}：ASC ${signs[ascSign]}${ascDegInSign.toFixed(1)}°(落本命${nhAsc ?? '?'}宫·命主${classicalRulers[ascSign].name}${srAscEdge})，MC ${signs[mcSign]}${(mcLon % 30).toFixed(1)}°(落本命${nhMc ?? '?'}宫)`,
      ];
    }
    const moonSr = srBodyPlanets.find((b) => b.id === 'moon');
    const srBodySummary = isNearAscBoundary
      ? `  ↳ 返照ASC临换座临界（微小出生秒差即全盘移宫换主，暂不硬断返照分宫）｜月亮${signs[zodiacSignIndex(moonLon)]}${moonSr?.digTag ?? ''}(落本命${nhMoon ?? '?'}宫)${srTopNatal.length ? `｜返照紧对本命：${srTopNatal.join('、')}` : ''}`
      : `  ↳ 返照太阳第${srSunH ?? '?'}宫(${signs[zodiacSignIndex(sunLon)]})·月亮${signs[zodiacSignIndex(moonLon)]}${moonSr?.digTag ?? ''}第${srMoonH ?? '?'}宫(落本命${nhMoon ?? '?'}宫)${srBodyPlacement ? `；余星 ${srBodyPlacement}` : ''}${angularHits.length ? `｜合轴星：${angularHits.slice(0, 3).join('、')}` : ''}${srTopInternal.length ? `｜返照盘内紧相：${srTopInternal.join('、')}` : ''}${srTopNatal.length ? `｜返照紧对本命：${srTopNatal.join('、')}` : ''}`;
    return [
      `未来返照 ${formatPromptInstant(hitIso, tzOpts)}${partialYearNote}：返照ASC ${signs[ascSign]}${ascDegInSign.toFixed(1)}°(落本命${nhAsc ?? '?'}宫·返照命主${classicalRulers[ascSign].name}${srAscEdge})，MC ${signs[mcSign]}${(mcLon % 30).toFixed(1)}°(落本命${nhMc ?? '?'}宫·MC主${classicalRulers[mcSign].name})`,
      srBodySummary,
    ].join('\n');
  });
  return lines.length ? `${lines.join('\n')}\n（注：返照四轴与宫位依计算地经纬度而定，移居/异地年须按实际所在城市重算）` : '';
}
