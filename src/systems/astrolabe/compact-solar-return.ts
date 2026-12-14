import { formatOrb } from '../astronomy/circle-math';
import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { formatZodiacDegree, normalizeDegrees, shortestArcDegrees, zodiacSignIndex } from '../astronomy/circle-math';
import { resolveAstroTimingWindow } from './annual-window';
import { solarReturnAscBoundary, solarReturnYearBoundary } from './solar-return-boundaries';
import { solarReturnsNearReference, solarReturnTimestamp } from './solar-return-flow';
import { jdToUtcIso, timestampToJulianDay } from '../astronomy/ephemeris';
import { formatAstroHouseSystem } from '../prompt-format';
import { evaluateAspectContact } from '../astrology/aspects';
import { WESTERN_SIGNS_ZH as signs, WESTERN_PLANET_NAMES_ZH, WESTERN_PLANETS } from '../astrology/constants';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { majorAspectRules } from '../astrology/natal-aspects';
import { chartAxesAt, houseAt, westernChartAt } from '../astrology/geometry';
import { formatSkyInstant } from '../shared/sky-clock';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import type { AstrolabeIndependentData } from '../astrolabe';
import { classicalRulers, findNatalHouseByCusps, formatPointDignityAndSolar } from './compact-basics';

export function buildExtendedSolarReturnAnchors(
  data: AstrolabeIndependentData,
  question: string,
  referenceTime?: string,
  timingMode?: FortuneTimingMode,
): string {
  const sr = data.flow?.solarReturn;
  if (sr?.status !== 'calculated') return '';
  const timing = resolveAstroTimingWindow(data, question, referenceTime, timingMode);
  if (!timing) return '';
  const { civil, refYear, requested } = timing;
  if (!requested.some(year => year > refYear)) return '';
  const maxYear = Math.max(...requested);
  const covered = sr.charts.map(c => parseIsoTimestamp(c.utcDateTime));
  const coveredYears = new Set(covered.map(ts => new Date(civil.toWall(ts)).getUTCFullYear()));
  const years = requested.filter(year => year >= refYear && year <= 2099).slice(0, 3);
  const omitted = requested.filter(year => year >= refYear && !coveredYears.has(year) && !years.includes(year));
  const loc = sr.location;
  const tzOpts = { timezone: data.basis.timezone, timeZoneId: data.input.birth.timeZoneId };
  const natalHouseOf = (lon: number) => findNatalHouseByCusps(data.houses, lon);
  // 与主盘共用返照求根及毫秒取整。生日靠近元旦时需按实际当地年筛选，不按生日标签认年。
  const lines = years.flatMap((year) => {
    const centerJd = timestampToJulianDay(civil.fromWall(Date.UTC(year, 6, 1)));
    const hits = solarReturnsNearReference(data.basis.julianDay, centerJd)
      .filter(jd => new Date(civil.toWall(solarReturnTimestamp(jd))).getUTCFullYear() === year);
    if (!hits.length && !coveredYears.has(year)) return [`${year}年未取得当地年内的太阳返照，不借用相邻年盘。`];
    // 闰年首尾可能各有一次返照，只去掉主盘已列出的同一瞬间。
    return hits.filter(jd => !covered.includes(solarReturnTimestamp(jd))).map(renderReturn);
  });
  function renderReturn(hitJd: number): string {
    const hitIso = jdToUtcIso(hitJd);
    const { degeneracyReason } = chartAxesAt(embeddedEphemeris, hitJd, loc.latitude, loc.longitude);
    if (degeneracyReason) return `未来返照 ${formatSkyInstant(hitIso, tzOpts)}：${degeneracyReason}不据此断四轴与宫位。`;
    const chart = westernChartAt(embeddedEphemeris, hitJd, loc.latitude, loc.longitude, { houseSystem: data.basis.requestedHouseSystem ?? data.basis.houseSystem });
    const houseNote = chart.fallbackReason ? `（返照采用${formatAstroHouseSystem(chart.houseSystem)}制，${chart.fallbackReason}）` : '';
    const ascLon = normalizeDegrees(chart.angles.asc, 360);
    const mcLon = normalizeDegrees(chart.angles.mc, 360);
    const ascSign = zodiacSignIndex(ascLon);
    const mcSign = zodiacSignIndex(mcLon);
    const srHouseOf = (lon: number) => houseAt(lon, chart.cusps);
    const sunPt = chart.bodies.sun;
    const sunLon = normalizeDegrees(sunPt.lon, 360);
    const moonLon = normalizeDegrees(chart.bodies.moon.lon, 360);
    const nhAsc = natalHouseOf(ascLon);
    const nhMc = natalHouseOf(mcLon);
    const srSunH = srHouseOf(sunLon);
    const srMoonH = srHouseOf(moonLon);
    const nhMoon = natalHouseOf(moonLon);
    const dscLon = normalizeDegrees(ascLon + 180, 360);
    const icLon = normalizeDegrees(chart.angles.ic);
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
        const digTag = formatPointDignityAndSolar({ id, longitude: lon, retrograde: pt.retrograde || pt.speed < 0 }, sunLon);
        return [{ id, name: WESTERN_PLANET_NAMES_ZH[id] ?? id, lon, signZh, digTag }];
      });
    const srBodyPlacement = srBodyPlanets
      .filter((b) => b.id !== 'sun' && b.id !== 'moon')
      .map((b) => `${b.name}${b.signZh}${b.digTag}第${srHouseOf(b.lon)}宫`)
      .join('·');
    const srToNatalTargets = [
      ...data.angles.filter((a) => a.id === 'asc' || a.id === 'mc').map((a) => ({ id: a.id, name: a.name, lon: a.longitude })),
      ...data.points.filter((p) => (WESTERN_PLANETS as readonly string[]).includes(p.id))
        .map((p) => ({ id: p.id, name: p.name, lon: p.longitude })),
    ];
    const srSources = [
      { id: 'asc', name: 'ASC', lon: ascLon, isAxis: true },
      { id: 'mc', name: 'MC', lon: mcLon, isAxis: true },
      ...srBodyPlanets.filter((b) => b.id !== 'sun').map((b) => ({ ...b, isAxis: false })),
    ];
    const srTightHits: Array<{ text: string; dev: number; score: number }> = [];
    for (const mb of srSources) {
      for (const nt of srToNatalTargets) {
        if (mb.isAxis && (nt.id === 'asc' || nt.id === 'mc')) continue;
        for (const { label, angle: ang } of majorAspectRules) {
          const c = evaluateAspectContact(mb.lon, nt.lon, ang, 2.0);
          if (c.deviation <= 2.0) {
            const score = c.deviation - (mb.isAxis ? 0.35 : 0);
            srTightHits.push({ text: `返照${mb.name}${label}本命${nt.name}(${formatOrb(c.deviation, 1)}°)`, dev: c.deviation, score });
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
        for (const { label, angle: ang } of majorAspectRules) {
          const c = evaluateAspectContact(a.lon, b.lon, ang, 2.5);
          if (c.deviation <= 2.5) {
            srInternalHits.push({ text: `${a.name}${label}${b.name}(${formatOrb(c.deviation, 1)}°)`, dev: c.deviation });
          }
        }
      }
    }
    const srTopInternal = srInternalHits.sort((a, b) => a.dev - b.dev).slice(0, 5).map((h) => h.text);
    const { degreeInSign, nearSign: isNearAscBoundary, tag: srAscEdge } = solarReturnAscBoundary(ascLon, natalHouseOf);
    const { beyondMaxTail, note: partialYearNote } = solarReturnYearBoundary(civil.toWall(solarReturnTimestamp(hitJd)), maxYear);
    const ascPosition = `${signs[ascSign]}${formatZodiacDegree(degreeInSign, 1)}°`;
    const mcPosition = `${signs[mcSign]}${formatZodiacDegree(mcLon % 30, 1)}°`;
    if (beyondMaxTail) {
      return `未来返照 ${formatSkyInstant(hitIso, tzOpts)}${partialYearNote}${houseNote}：ASC ${ascPosition}(落本命${nhAsc ?? '?'}宫·命主${classicalRulers[ascSign].name}${srAscEdge})，MC ${mcPosition}(落本命${nhMc ?? '?'}宫)`;
    }
    const moonSr = srBodyPlanets.find((b) => b.id === 'moon');
    const srBodySummary = isNearAscBoundary
      ? `  ↳ 返照ASC距换座边界不超过1°，需核对时刻再判断命主与分宫｜月亮${signs[zodiacSignIndex(moonLon)]}${moonSr?.digTag ?? ''}(落本命${nhMoon ?? '?'}宫)${srTopNatal.length ? `｜返照紧对本命：${srTopNatal.join('、')}` : ''}`
      : `  ↳ 返照太阳第${srSunH}宫(${signs[zodiacSignIndex(sunLon)]})·月亮${signs[zodiacSignIndex(moonLon)]}${moonSr?.digTag ?? ''}第${srMoonH}宫(落本命${nhMoon ?? '?'}宫)${srBodyPlacement ? `；余星 ${srBodyPlacement}` : ''}${angularHits.length ? `｜合轴星：${angularHits.slice(0, 3).join('、')}` : ''}${srTopInternal.length ? `｜返照盘内紧相：${srTopInternal.join('、')}` : ''}${srTopNatal.length ? `｜返照紧对本命：${srTopNatal.join('、')}` : ''}`;
    return [
      `未来返照 ${formatSkyInstant(hitIso, tzOpts)}${partialYearNote}${houseNote}：返照ASC ${ascPosition}(落本命${nhAsc ?? '?'}宫·返照命主${classicalRulers[ascSign].name}${srAscEdge})，MC ${mcPosition}(落本命${nhMc ?? '?'}宫·MC主${classicalRulers[mcSign].name})`,
      srBodySummary,
    ].join('\n');
  }
  if (omitted.length) lines.push(`返照补排最多三个年份，限至2099年。${omitted.join('、')}年未补排。`);
  return lines.length ? `${lines.join('\n')}\n（注：返照四轴与宫位依计算地经纬度而定，移居/异地年须按实际所在城市重算）` : '';
}
