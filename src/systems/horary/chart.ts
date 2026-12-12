import horaryDataTables from '../astrology/horary-tables.json';
import { DEG, housesRegiomontanus, housesAlcabitius, housesWholeSign, angularity, azAlt, equatorial, jdTT, trueObliquity } from 'caelus';
import { embeddedEphemeris, refineStationMotion } from '../astrology/ephemeris';
import { chartAxesAt, houseAt, meridianAxes, resolveHouseCusps, wholeSignCusps } from '../astrology/geometry';
import { normalizeDegrees, signedDegreesDifference } from '../astronomy/circle-math';
import { timestampToJulianDay } from '../astronomy/ephemeris';
import { CLASSICAL_PLANETS, type ClassicalPlanet, WESTERN_PLANET_NAMES_ZH as PLANET_ZH } from '../astrology/constants';
import { classicalRulersAt, evaluateClassicalSolarAndSectState, type TermsMode } from '../astrology/dignities';
import { calculateArabicParts } from '../astrology/lots-and-stars';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import type { CivilTimeZoneInput } from '../shared/civil-time';
import { inputError } from '../../core/domain-error-base';
import { DEFAULT_HORARY_ORBS, HOUSE_TOPIC_ZH, SIGN_ZH, detectLightTransfers, evaluateRadicality, evaluateSignificatorPerfection, formatSignDeg, getClassicalSignRulerByIndex, horaryDignityScore, isViaCombusta, planetaryHourAt, queryPairAspect, samplePlanetLongitudes, scanHoraryMoonEvents, signFromLon, translationsFromEvents, type HoraryAspectRecord, type HoraryHouseSystem, type PlanetHoraryStatus, type RulersByPlanet, type StrictureItem } from './ephemeris-events';
import { buildHorarySignificatorRelations } from './significator-relations';

export interface HoraryCalculationSource {
  divinationTime: string;
  horary: CivilTimeZoneInput & {
    latitude: number;
    longitude: number;
    quesitedHouse: number;
    houseSystem: HoraryHouseSystem;
    termsMode?: TermsMode;
    aspectOrbs?: Partial<Record<keyof typeof DEFAULT_HORARY_ORBS, number>>;
  };
}

export function calculateHoraryData(input: HoraryCalculationSource) {
  return calculateHoraryChart(input).chart;
}

export function calculateHoraryChart(input: HoraryCalculationSource) {
  const lat = input.horary.latitude;
  const lon = input.horary.longitude;
  const quesitedHouse = input.horary.quesitedHouse;
  const houseSystem = input.horary.houseSystem;

  const d = new Date(parseIsoTimestamp(input.divinationTime));
  if (Number.isNaN(d.getTime())) throw inputError('无效的卜卦时间。', 'divinationTime');
  const jdUt = timestampToJulianDay(d.getTime());
  const engine = embeddedEphemeris;
  const { axes, degeneracyReason } = chartAxesAt(engine, jdUt, lat, lon);
  const degrees = (rad: number) => normalizeDegrees(rad / DEG, 360);
  const ascLon = axes ? degrees(axes[0]) : null;
  const houses = axes && ascLon !== null ? (() => {
    const [asc, , armc, eps] = axes;
    const requestedCusps = houseSystem === 'whole_sign' ? wholeSignCusps(ascLon)
      : (houseSystem === 'regiomontanus' ? housesRegiomontanus(armc, lat * DEG, eps)
      : houseSystem === 'alcabitius' ? housesAlcabitius(armc, lat * DEG, eps) : housesWholeSign(asc)).map(degrees);
    return resolveHouseCusps(requestedCusps, ascLon, houseSystem);
  })() : null;
  const cusps = houses?.cusps ?? [];
  const rawMc = axes ? degrees(axes[1]) : null;
  const meridian = rawMc !== null && houses ? meridianAxes(rawMc, cusps, houses.houseSystem) : null;
  const mcLon = meridian?.mc ?? rawMc;
  const raw = {} as Record<ClassicalPlanet, { lon: number; lat: number; speed: number; retrograde: boolean }>;
  for (const body of CLASSICAL_PLANETS) {
    raw[body] = refineStationMotion(engine.position(body, jdUt), engine, body, jdUt);
  }
  const dayFlag = azAlt(engine.data, raw.sun.lon, raw.sun.lat, jdUt, lat, lon)[1] > 0;
  const sect: 'day' | 'night' = dayFlag ? 'day' : 'night';
  const mercuryElongation = signedDegreesDifference(raw.mercury.lon, raw.sun.lon);

  const axisPosition = (axisLon: number | null) => {
    if (axisLon === null) return null;
    const { sign, signDeg } = signFromLon(axisLon);
    const signZh = SIGN_ZH[sign] ?? sign;
    return { lon: Number(axisLon.toFixed(4)), sign, signZh, signDeg: Number(signDeg.toFixed(4)), formattedDeg: formatSignDeg(signZh, signDeg) };
  };
  const ascRaw = ascLon === null ? null : signFromLon(ascLon);
  const asc = axisPosition(ascLon);
  const ascLord = ascRaw ? getClassicalSignRulerByIndex(ascRaw.signIndex) : null;
  const quesitedSignIndex = houses && ascRaw
    ? houses.houseSystem === 'whole_sign'
      ? (cusps[0] / 30 + quesitedHouse - 1) % 12
      : signFromLon(cusps[quesitedHouse - 1]).signIndex
    : null;
  const quesitedLord = quesitedSignIndex === null ? null : getClassicalSignRulerByIndex(quesitedSignIndex);

  const sunSignIndex = signFromLon(raw.sun.lon).signIndex;
  const obliquityEps = trueObliquity(engine.data, jdTT(jdUt));
  const marsLon = raw.mars.lon;
  const saturnLon = raw.saturn.lon;
  const marsSign = signFromLon(marsLon).signIndex;
  const saturnSign = signFromLon(saturnLon).signIndex;
  const venusLon = raw.venus.lon;
  const jupiterLon = raw.jupiter.lon;
  const venusSign = signFromLon(venusLon).signIndex;
  const jupiterSign = signFromLon(jupiterLon).signIndex;
  const termsMode = input.horary.termsMode ?? 'egyptian';
  const planets = {} as Record<ClassicalPlanet, PlanetHoraryStatus>;
  const rulers = {} as RulersByPlanet;
  for (const p of CLASSICAL_PLANETS) {
    const body = raw[p];
    const house = houses ? houseAt(body.lon, cusps) : null;
    const sInfo = signFromLon(body.lon);
    const sZh = SIGN_ZH[sInfo.sign] ?? sInfo.sign;
    const baseRulers = classicalRulersAt(body.lon, dayFlag, termsMode);
    // Lilly 体系水象三分主（癌/蝎/鱼）日夜均取火星，与 Dorotheus 表协同校核
    rulers[p] = sInfo.signIndex % 4 === 3 ? { ...baseRulers, triplicity: 'mars' } : baseRulers;
    const dScore = horaryDignityScore(p, rulers[p]);
    const basicDignities = [
      dScore.rulership ? 'domicile' : null, dScore.exaltation ? 'exaltation' : null,
      dScore.detriment ? 'detriment' : null, dScore.fall ? 'fall' : null,
      dScore.peregrine ? 'peregrine' : null,
    ].filter((kind): kind is string => kind !== null);
    const [, declination] = equatorial(body.lon, body.lat, obliquityEps);
    const outOfBounds = Math.abs(declination) > 23.4393;
    let besieged = false;
    if (p !== 'mars' && p !== 'saturn' && marsSign === sInfo.signIndex && saturnSign === sInfo.signIndex) {
      const lo = Math.min(marsLon, saturnLon);
      const hi = Math.max(marsLon, saturnLon);
      if (hi - lo < 30 && body.lon > lo && body.lon < hi) {
        const hasBeneficBetween =
          (venusSign === sInfo.signIndex && venusLon > lo && venusLon < hi)
          || (jupiterSign === sInfo.signIndex && jupiterLon > lo && jupiterLon < hi);
        besieged = !hasBeneficBetween;
      }
    }
    const { solarCondition: solarCond, inSect: sectMatched } = evaluateClassicalSolarAndSectState(
      p,
      body.lon,
      raw.sun.lon,
      dayFlag,
      raw.mercury.lon,
    );

    planets[p] = {
      planet: p,
      nameZh: PLANET_ZH[p],
      lon: Number(body.lon.toFixed(4)),
      sign: sInfo.sign,
      signZh: sZh,
      signIndex: sInfo.signIndex,
      signDeg: Number(sInfo.signDeg.toFixed(4)),
      formattedDeg: formatSignDeg(sZh, sInfo.signDeg),
      house,
      angularity: house === null ? null : angularity(house),
      speed: Number(body.speed.toFixed(5)),
      retrograde: body.retrograde,
      solarCondition: p === 'sun' ? null : solarCond,
      inSect: sectMatched,
      viaCombusta: isViaCombusta(body.lon),
      outOfBounds,
      besieged,
      dignities: basicDignities,
      dignityBreakdown: dScore,
    };
  }

  const zone = { timeZoneId: input.horary.timeZoneId, timezone: input.horary.timezone };
  const pHour = degeneracyReason ? null : planetaryHourAt(engine, jdUt, lat, lon, zone);
  const radicality = ascLord && asc ? evaluateRadicality(
    pHour?.ruler ?? null,
    pHour?.dayRuler ?? null,
    pHour?.kind ?? null,
    ascLord,
    asc.sign,
    dayFlag ? 'day' : 'night',
  ) : { isRadical: false, hourRuler: null, dayRuler: null, hourKind: null, ascLord: null, reasonZh: degeneracyReason ?? '无法确定上升点及命主星。' };

  const lunar = scanHoraryMoonEvents(engine, jdUt, raw);
  const moonFlow = { lastAspect: lunar.lastAspect, nextAspectBeforeSignExit: lunar.nextAspectBeforeSignExit };
  const isVoid = !lunar.nextAspectBeforeSignExit;

  const degree = ascRaw?.signDeg;
  const viaCombusta = ascLon !== null && isViaCombusta(ascLon);
  const strictureInputs: Record<StrictureItem['code'], [boolean, StrictureItem['severity'], string]> = {
    degenerate_axes: [Boolean(degeneracyReason), 'warning', degeneracyReason ?? ''],
    asc_early: [degree !== undefined && degree < 3, 'warning', `上升点仅 ${degree?.toFixed(2)}°（< 3°）：问事时机过早、变数未熟`],
    asc_late: [degree !== undefined && degree > 27, 'warning', `上升点达 ${degree?.toFixed(2)}°（> 27°）：大局已定或错失最佳介入时机`],
    saturn_h1: [planets.saturn.house === 1, 'caution', horaryDataTables.strictures.saturn_h1],
    saturn_h7: [planets.saturn.house === 7, 'warning', horaryDataTables.strictures.saturn_h7],
    via_combusta_moon: [planets.moon.viaCombusta, 'warning', `月亮落燃烧之路（${planets.moon.formattedDeg}，天秤15°~天蝎15°）：情绪波动与局势动荡`],
    via_combusta_asc: [viaCombusta, 'caution', `上升点落燃烧之路（${asc?.formattedDeg}）`],
    moon_voc: [isVoid, 'warning', `月亮空亡（Void of Course，离开${planets.moon.signZh}前无正相位入相）：事态多维持现状`],
    not_radical: [!radicality.isRadical && Boolean(pHour), 'caution', radicality.reasonZh],
  };
  const strictures = (Object.keys(strictureInputs) as StrictureItem['code'][]).flatMap((code) => {
    const [applies, severity, messageZh] = strictureInputs[code];
    return applies ? [{ code, severity, messageZh }] : [];
  });

  const orbs = { ...DEFAULT_HORARY_ORBS, ...input.horary.aspectOrbs };
  const pairAspect = (first: ClassicalPlanet | null, second: ClassicalPlanet | null) =>
    first && second ? queryPairAspect(first, second, raw, orbs, raw) : null;
  const at = samplePlanetLongitudes(engine, raw, jdUt);
  const withPerfection = (aspect: HoraryAspectRecord | null) =>
    aspect?.phase === 'applying'
      ? { ...aspect, perfection: evaluateSignificatorPerfection(engine, raw, jdUt, aspect, undefined, at) } : aspect;
  const significatorAspects = {
    querentToQuesited: withPerfection(pairAspect(ascLord, quesitedLord)),
    moonToQuesited: withPerfection(pairAspect('moon', quesitedLord)),
    moonToQuerent: withPerfection(pairAspect('moon', ascLord)),
  };
  const transfers = (first: ClassicalPlanet, second: ClassicalPlanet) =>
    detectLightTransfers(engine, jdUt, raw, first, second, orbs, rulers, at);

  const lightTransfers = ascLord && quesitedLord ? [
    ...(ascLord !== quesitedLord && ascLord !== 'moon' && quesitedLord !== 'moon'
      ? translationsFromEvents('moon', lunar.events, jdUt, ascLord, quesitedLord, (body) => pairAspect('moon', body))
      : []),
    ...transfers(ascLord, quesitedLord),
    ...(ascLord !== 'moon' && quesitedLord !== 'moon'
      ? transfers('moon', quesitedLord)
      : []),
  ] : [];

  const { significatorAntiscia, receptions, mutualReceptions } = buildHorarySignificatorRelations(ascLord, quesitedLord, raw, rulers);
  const partOfFortune = ascLon !== null && mcLon !== null
    ? calculateArabicParts({
        asc: ascLon,
        mc: mcLon,
        sun: raw.sun.lon,
        moon: raw.moon.lon,
        venus: raw.venus.lon,
        saturn: raw.saturn.lon,
        dayChart: dayFlag,
        cusps,
      }).fortune
    : null;

  const chart = {
    input,
    planetaryHourWeekdayBasis: 'civil-sunrise' as const,
    utcIso: d.toISOString(),
    jdUt,
    location: { lat, lon },
    houseSystemRequested: houseSystem,
    houseSystem: houses?.houseSystem ?? null,
    ...(houses?.fallbackReason ? { houseSystemFallbackReason: houses.fallbackReason } : {}),
    ...(meridian?.rawMeridian ? { rawMeridian: meridian.rawMeridian, ic: { lon: Number(meridian.ic.toFixed(4)) } } : {}),
    ...(degeneracyReason ? { axisStatus: 'degenerate' as const, axisDegeneracyReason: degeneracyReason } : {}),
    sect,
    asc: asc && { ...asc, viaCombusta, lord: ascLord },
    mc: axisPosition(mcLon),
    cusps: cusps.map((c) => Number(c.toFixed(4))),
    quesitedHouse,
    quesitedHouseLabelZh: HOUSE_TOPIC_ZH[quesitedHouse] ?? `第${quesitedHouse}宫`,
    querentLord: ascLord,
    quesitedLord,
    sameSignificatorFallbackToMoon: ascLord !== null && ascLord === quesitedLord,
    planetaryHour: pHour
      ? { ruler: String(pHour.ruler), kind: String(pHour.kind), hour: Number(pHour.hour), dayRuler: String(pHour.dayRuler), start: pHour.start, end: pHour.end }
      : null,
    radicality,
    strictures,
    isChartFitForJudgment: !strictures.some((s) => s.severity === 'warning'),
    voidOfCourse: { isVoid, sign: lunar.sign, signExit: lunar.signExit, nextAspect: lunar.nextAspectBeforeSignExit?.julianDay ?? null,
      ...(lunar.finalIntervalAspects.length ? { finalIntervalAspects: lunar.finalIntervalAspects } : {}) },
    moonEvents: lunar.events,
    moonEventWindow: lunar.window,
    moonFlow,
    planets,
    significatorAspects,
    partOfFortune,
    ...(significatorAntiscia ? { significatorAntiscia } : {}),
    lightTransfers,
    receptions,
    mutualReceptions,
    limitations: [...horaryDataTables.limitations],
  };
  return { chart };
}

export type HoraryData = ReturnType<typeof calculateHoraryData>;
