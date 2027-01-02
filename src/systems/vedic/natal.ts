import { nearestLagnaChange } from './lagna-boundary';
import copy from './data/vedic-interpretation.json';
import chartTables from './chart-tables.json';
import { fillTemplate } from '../shared/declarative';
import { timestampToJulianDay } from '../astronomy/ephemeris';
import { canonicalMeridian, normalizeDegrees, normalizeLongitude as normalizeDeg, zodiacSignIndex as getSignIndex } from '../astronomy/circle-math';
import {
  DEG,
  gast,
  YOGINIS,
  startingYogini,
  dhanaYogas,
  kemadruma,
  rajaYogas,
  yogakarakas,
  detectYogas,
  YOGA_PLANETS,
  type Zodiac,
} from 'caelus';
import { embeddedEphemeris, embeddedEphemerisLabel, getEmbeddedEphemerisEpoch } from '../astrology/ephemeris';
import { westernChartAt } from '../astrology/geometry';
import { solarDayNightArc } from '../astrology/planetary-hour';
import type { z } from 'zod';
import { inputError } from '../../core/domain-error-base';
import type { vedicInput } from '../../schemas/index';
import { correctBirthClock, resolveBirthClock } from '../birth-time';
import { ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, calculateAshtottariBirth, isAshtottariApplicable, locateAshtottariMansion } from './ashtottari';
import { ASHTAKAVARGA_PLANETS, calculateAshtakavarga, type AshtakavargaPlanet } from './ashtakavarga';
import { calculateShadbala } from './shadbala';
import { evaluateClassicalYogas, type YogaPlacement } from './yogas';
import { oppositeSiderealLongitude, locateNakshatraPada } from './nakshatra';
import { ASHTAKOOTA_PERSPECTIVE_LABELS, calculateAshtakoota } from './ashtakoota';
import { isVedicEphemerisYear, VEDIC_EPHEMERIS_RANGE } from './ephemeris-range';
import { evaluateManglik, evaluateVedicDoshas } from './dosha';
import {
  GRAHA_NAMES,
  NAKSHATRAS_27,
  RASHIS,
  VEDIC_AYANAMSA_LABELS,
  VIMSHOTTARI_ORDER,
  VIMSHOTTARI_YEARS,
  YOGAKARAKA_BY_LAGNA,
  type AyanamsaSchool,
  type GrahaKey,
  type NodeModel,
} from './constants';
import {
  buildGrahaDrishtiNetwork,
  buildVedicHouses,
  dashaTimeline,
  dashamshaSignIndex,
  detectBirthEclipse,
  evaluateDignity,
  evaluateLagnaFunctionalRoles,
  formatVimTimeline,
  formatYoginiTimeline,
  isCombustToSun,
  solveSankrantiLords,
  toAshtakootaPerson,
  wholeSignHouse,
  yoginiYears,
  type VedicPlacement,
} from './analysis';
import { computeVedicPanchanga, isPushkaraNavamsha } from './panchanga';
import { buildShodashvargaCharts } from './vargas';
import { buildJaiminiProfile } from './jaimini';
import { buildKpChartProfile, locateKpSubLord } from './kp';

type Input = z.infer<typeof vedicInput>;
export type VedicSource = Pick<Input, 'birth' | 'birth2' | 'referenceTime' | 'options' | 'prompt'>;

async function calculateVedicNatal(birth: Input['birth'], options: Input['options']) {
  if (!isVedicEphemerisYear(birth.year)) throw inputError(`印度占星出生年须在 ${VEDIC_EPHEMERIS_RANGE}。`, 'birth.year');
  if (Math.abs(birth.latitude) === 90) throw inputError('地理极点无法确定完整印占命宫。', 'birth.latitude');

  const ayanamsa: AyanamsaSchool = options?.ayanamsa ?? 'lahiri';
  const zodiacId: Zodiac = `sidereal:${ayanamsa}`;
  const nodeModel: NodeModel = options?.nodeModel ?? 'true';

  const clock = {
    year: birth.year,
    month: birth.month,
    day: birth.day,
    hour: birth.hour,
    minute: birth.minute,
    second: birth.second ?? 0,
    timezone: birth.timezone,
    timeZoneId: birth.timeZoneId,
    ...(birth.useTrueSolarTime ? { timeStandard: 'true-solar' as const, longitude: birth.longitude } : {}),
  };
  const resolved = resolveBirthClock(clock);
  const corrected = await correctBirthClock(clock, resolved);
  const natalJdUt = timestampToJulianDay(resolved.utcTimestamp);
  const natal = placementsAt(natalJdUt, birth, zodiacId, nodeModel);
  const { signDeg, signIndex } = natal.lagna;
  const nearEdge = signDeg < 1 || signDeg > 29;
  const crossing = nearEdge ? nearestLagnaChange(resolved.utcTimestamp, birth.latitude, birth.longitude,
    ayanamsa, signIndex) : undefined;
  const neighbor = crossing && placementsAt(timestampToJulianDay(crossing.time), birth, zodiacId, nodeModel);
  const sandhi = nearEdge ? {
    boundary: signDeg < 1 ? 'start' as const : 'end' as const,
    marginDeg: Math.min(signDeg, 30 - signDeg),
    neighbor: crossing && neighbor && neighbor.lagna.signIndex === crossing.nextSign ? {
      instant: new Date(crossing.time).toISOString(),
      deltaSeconds: crossing.delta,
      axisFlip: crossing.axisFlip,
      signZh: neighbor.lagna.signZh,
      d9SignZh: neighbor.lagna.d9SignZh,
      manglik: evaluateManglik(neighbor.rawGrahas, crossing.nextSign, true),
      previousFirstHouse: Object.values(natal.grahas).filter(g => g.houseD1 === 1)
        .map(g => ({ planet: g.zhName, house: neighbor.grahas[g.key as GrahaKey].houseD1 })),
    } : null,
  } : undefined;
  return {
    ...natal, natalJdUt, ...(sandhi ? { sandhi } : {}),
    basis: {
      utcDateTime: new Date(resolved.utcTimestamp).toISOString(),
      timezone: resolved.timezone,
      julianDay: natalJdUt,
      coordinates: {
        latitude: birth.latitude,
        longitude: birth.longitude,
        accuracy: birth.coordinateAccuracy ?? 'unspecified',
      },
      ayanamsa,
      ayanamsaLabel: VEDIC_AYANAMSA_LABELS[ayanamsa],
      zodiacId,
      nodeModel,
      houseSystem: 'whole_sign' as const,
      trueSolarTimeCorrection: corrected.correction ?? null,
      engine: embeddedEphemerisLabel,
    },
  };
}

function placementsAt(natalJdUt: number, birth: Input['birth'], zodiacId: Zodiac, nodeModel: NodeModel) {
  const nodeBodyKey = nodeModel === 'true' ? 'true_node' : 'mean_node';
  const engine = embeddedEphemeris;
  // D1 与 KP 共用同一瞬时、同一岁差下的停逆精化，宫制各自保留。
  const d1Chart = westernChartAt(engine, natalJdUt, birth.latitude, birth.longitude, {
    houseSystem: 'whole_sign',
    zodiac: zodiacId,
    aspects: {},
  });

  const lagnaLon = normalizeDegrees(d1Chart.angles.asc);
  const lagnaD9 = locateNakshatraPada(lagnaLon).d9SignIndex;
  const lagnaD10 = dashamshaSignIndex(lagnaLon);
  const lagnaSign = getSignIndex(lagnaLon);
  const sunLon = normalizeDeg(d1Chart.bodies.sun.lon);

  function place(key: VedicPlacement['key'], lon: number, speed: number, retrograde: boolean) {
    const { index: mansionIndex, pada, d9SignIndex } = locateNakshatraPada(lon);
    const d10SignIndex = dashamshaSignIndex(lon);
    const signIndex = getSignIndex(lon);
    const { zhCN: signZh, sanskrit: signSanskrit } = RASHIS[signIndex];
    const { index, sanskrit, zhCN, suyaoZh, lord } = NAKSHATRAS_27[mansionIndex];
    const name = key === 'lagna' ? { zh: '上升点（命宫）', sanskrit: 'Lagna' } : GRAHA_NAMES[key];
    const dignity = key === 'lagna' ? { state: 'neutral' as const, zh: '命宫基准点' }
      : evaluateDignity(key, signIndex, lon % 30);
    const kp = locateKpSubLord(lon);
    const placement: VedicPlacement = {
      key, zhName: name.zh, sanskritName: name.sanskrit,
      // 分盘、KP、距日和过境共用原始黄经。只有展示层按需要取小数位。
      lon, signIndex, signZh, signSanskrit,
      signDeg: lon % 30,
      houseD1: wholeSignHouse(signIndex, lagnaSign), retrograde, speed,
      nakshatra: { index, sanskrit, zhCN, suyaoZh, pada, lord, lordZh: GRAHA_NAMES[lord].zh },
      dignityState: dignity.state, dignityZh: dignity.zh,
      isCombust: key !== 'lagna' && isCombustToSun(key, lon, sunLon, retrograde),
      isVargottama: signIndex === d9SignIndex,
      isPushkaraNavamsha: isPushkaraNavamsha(lon),
      d9SignIndex, d9SignZh: RASHIS[d9SignIndex].zhCN, d9House: wholeSignHouse(d9SignIndex, lagnaD9),
      d10SignIndex, d10SignZh: RASHIS[d10SignIndex].zhCN, d10House: wholeSignHouse(d10SignIndex, lagnaD10),
      kp,
    };
    return { placement, raw: { lon, signIndex, d9SignIndex, isCombust: placement.isCombust } };
  }
  const lagna = place('lagna', lagnaLon, 0, false).placement;
  const grahas = {} as Record<GrahaKey, VedicPlacement>;
  const rawGrahas = {} as Record<GrahaKey, YogaPlacement>;
  const grahaKeys = [...ASHTAKAVARGA_PLANETS, 'rahu', 'ketu'] as const;
  for (const key of grahaKeys) {
    const isNode = key === 'rahu' || key === 'ketu';
    const body = d1Chart.bodies[isNode ? nodeBodyKey : key];
    if (isNode && !body) throw new Error(`印占盘面缺少交点：${nodeBodyKey}`);
    const lon = key === 'ketu' ? oppositeSiderealLongitude(body.lon) : body.lon;
    const { placement, raw } = place(key, lon, body.speed, body.retrograde);
    grahas[key] = placement;
    rawGrahas[key] = raw;
  }

  return { lagna, grahas, rawGrahas, d1Chart };
}

const ashtottariBirthCache = new Map<string, ReturnType<typeof calculateAshtottariBirth>>();
function natalAshtottari(julianDay: number, moonLongitude: number, zodiac: Zodiac) {
  const key = `${getEmbeddedEphemerisEpoch()}:${zodiac}:${julianDay}`;
  const cached = ashtottariBirthCache.get(key);
  if (cached) return { ...cached, mansion: { ...cached.mansion } };
  const result = calculateAshtottariBirth(julianDay, moonLongitude, (jd) =>
    embeddedEphemeris.longitude('moon', jd, { zodiac }));
  if (ashtottariBirthCache.size >= 128) ashtottariBirthCache.delete(ashtottariBirthCache.keys().next().value!);
  ashtottariBirthCache.set(key, result);
  return { ...result, mansion: { ...result.mansion } };
}

async function buildVedicNatal(
  birth: Input['birth'], secondBirth: Input['birth2'], options: Input['options'],
) {
  const [natal, secondNatal] = await Promise.all([
    calculateVedicNatal(birth, options),
    secondBirth ? calculateVedicNatal(secondBirth, options) : null,
  ]);
  const { lagna, grahas, rawGrahas, basis, d1Chart, natalJdUt } = natal;
  const lagnaSignIndex = lagna.signIndex;

  const moonLon = rawGrahas.moon.lon;
  const natalMansion = locateNakshatraPada(moonLon);
  const firstVim = grahas.moon.nakshatra.lord;
  const firstYogini = YOGINIS[startingYogini(natalMansion.index)];
  const { remaining } = natalMansion;
  const vimBalanceYears = remaining * VIMSHOTTARI_YEARS[firstVim];
  const vimPeriods = dashaTimeline(VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, firstVim, natalJdUt, vimBalanceYears);
  const yoginiPeriods = dashaTimeline(YOGINIS, yoginiYears, firstYogini, natalJdUt, remaining * yoginiYears[firstYogini]);

  const drishtiNetwork = buildGrahaDrishtiNetwork(grahas);
  const ascSign = getSignIndex(d1Chart.angles.asc);
  const yogaSigns = Object.fromEntries(YOGA_PLANETS.map((body) => [body, getSignIndex(d1Chart.bodies[body].lon)])) as Parameters<typeof detectYogas>[0];
  const engineYogasRaw = detectYogas(yogaSigns, ascSign);
  const engineKemadrumaRaw = kemadruma(yogaSigns);
  const engineRajaYogasRaw = { raja: rajaYogas(yogaSigns, ascSign), yogakarakas: yogakarakas(ascSign) };
  const engineDhanaYogasRaw = dhanaYogas(yogaSigns, ascSign);

  const yogakarakaPlanets = YOGAKARAKA_BY_LAGNA[lagnaSignIndex] ?? [];
  const navamshaSigns = Object.fromEntries(ASHTAKAVARGA_PLANETS.map((key) => [key, grahas[key].d9SignIndex])) as Record<AshtakavargaPlanet, number>;
  const apparentSolarHour = normalizeDeg(gast(embeddedEphemeris.data, natalJdUt) / DEG +
    canonicalMeridian(basis.coordinates.longitude) - d1Chart.bodies.sun.ra + 180) / 15;
  const eclipseAtBirth = detectBirthEclipse(natalJdUt, d1Chart.bodies.moon.lon, d1Chart.bodies.sun.lon);
  const solarArc = solarDayNightArc(embeddedEphemeris, natalJdUt, basis.coordinates.latitude, basis.coordinates.longitude);
  const zone = { timezone: birth.timezone, timeZoneId: birth.timeZoneId };
  const sankrantiLords = solveSankrantiLords(
    natalJdUt, d1Chart.bodies.sun.lon, basis.zodiacId, basis.coordinates.latitude, basis.coordinates.longitude, zone,
  );
  const shadbala = calculateShadbala({
    zone,
    planets: d1Chart.bodies, navamshaSigns, ascendant: d1Chart.angles.asc, midheaven: d1Chart.angles.mc,
    julianDay: natalJdUt, latitude: basis.coordinates.latitude, longitude: basis.coordinates.longitude, apparentSolarHour,
    nodes: { rahu: rawGrahas.rahu.lon, ketu: rawGrahas.ketu.lon }, moonLatitude: d1Chart.bodies.moon.lat,
    solarArc,
    eclipseAtBirth,
    sankrantiLords,
  });
  const panchanga = computeVedicPanchanga(rawGrahas.sun.lon, moonLon, shadbala.lords.vara);
  const grahaYuddha = shadbala.yuddhaWars.map(({ transferVirupas: _, ...event }) => ({
    ...event, winnerZh: GRAHA_NAMES[event.winner].zh, loserZh: GRAHA_NAMES[event.loser].zh,
  }));
  const grahaLongitudes = Object.fromEntries(
    (Object.keys(rawGrahas) as GrahaKey[]).map((key) => [key, rawGrahas[key].lon]),
  ) as Record<GrahaKey, number>;
  const vargas = buildShodashvargaCharts(d1Chart.angles.asc, grahaLongitudes);
  const placidusChart = westernChartAt(embeddedEphemeris, natalJdUt, basis.coordinates.latitude, basis.coordinates.longitude, {
    houseSystem: 'placidus',
    zodiac: basis.zodiacId,
    aspects: {},
  });
  const kp = buildKpChartProfile(
    d1Chart.angles.asc,
    grahaLongitudes,
    placidusChart.houseSystem === 'placidus' ? placidusChart.cusps : undefined,
  );
  const jaimini = buildJaiminiProfile(lagnaSignIndex, grahas, rawGrahas);
  const lagnaFunctionalRoles = evaluateLagnaFunctionalRoles(lagnaSignIndex);
  const ashtMansion = locateAshtottariMansion(moonLon);
  const isDayAtBirth = solarArc
    ? solarArc.isDay
    : (d1Chart.bodies.sun.dec * basis.coordinates.latitude >= 0);
  const ashtApplicable = isAshtottariApplicable(
    lagnaSignIndex,
    grahas[RASHIS[lagnaSignIndex].lord].signIndex,
    grahas.rahu.signIndex,
    { isDay: isDayAtBirth, waxing: shadbala.phase.waxing },
  );
  const ashtBirth = ashtApplicable ? natalAshtottari(natalJdUt, moonLon, basis.zodiacId) : null;
  const ashtPeriods = ashtBirth ? dashaTimeline(ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, ashtBirth.startLord, natalJdUt, ashtBirth.balanceYears) : [];
  const verifiedYogas = evaluateClassicalYogas(lagnaSignIndex, rawGrahas, shadbala.phase);
  const allPlacements = [lagna, ...Object.values(grahas)];
  const vargottama = {
    lagna: lagna.isVargottama,
    matches: allPlacements
      .filter((placement) => placement.isVargottama)
      .map(({ key, zhName, signIndex, signZh, dignityState, houseD1, d9House }) => ({
        key, zhName, signIndex, signZh, dignityState, houseD1, d9House,
      })),
  };
  const pushkaraNavamsha = {
    lagna: lagna.isPushkaraNavamsha,
    matches: allPlacements
      .filter((placement) => placement.isPushkaraNavamsha)
      .map(({ key, zhName, signIndex, signZh, d9SignIndex, d9SignZh, houseD1 }) => ({
        key, zhName, signIndex, signZh, d9SignIndex, d9SignZh, houseD1,
      })),
  };

  const charakarakas = jaimini.charakarakas7.map(({ role, key, zhName, signDeg, signIndex, d9SignIndex }) =>
    ({ role, key, zhName, signDeg, signIndex, d9SignIndex }));
  const atmakaraka = jaimini.charakarakas7[0]!;
  const karakamshaLagna = { signIndex: jaimini.karakamsha.signIndex, signZh: jaimini.karakamsha.signZh };
  const houses = buildVedicHouses(lagnaSignIndex, grahas);

  const limitations = [...chartTables.limitations];
  if (birth.coordinateAccuracy !== 'user-provided') limitations.push(chartTables.approximateCoordinates);

  const { sun, moon, mars, mercury, jupiter, venus, saturn } = yogaSigns;
  const ashtakavarga = calculateAshtakavarga({ lagna: lagnaSignIndex, sun, moon, mars, mercury, jupiter, venus, saturn });
  const partner = secondNatal && {
    basis: secondNatal.basis,
    lagna: secondNatal.lagna,
    grahas: secondNatal.grahas,
    ...(secondNatal.sandhi ? { sandhi: secondNatal.sandhi } : {}),
    doshas: evaluateVedicDoshas(secondNatal.rawGrahas, secondNatal.lagna.signIndex),
    warnings: secondNatal.d1Chart.warnings,
  };
  const doshas = evaluateVedicDoshas(rawGrahas, lagnaSignIndex, true, partner?.doshas.manglik);
  const genderBasedPerspective = birth.gender === 'male' && secondBirth?.gender === 'female' ? 'p1_as_groom'
    : birth.gender === 'female' && secondBirth?.gender === 'male' ? 'p2_as_groom' : null;
  const compatibility = partner && secondNatal && calculateAshtakoota(
    toAshtakootaPerson(grahas.moon, moonLon, doshas.manglik),
    toAshtakootaPerson(partner.grahas.moon, secondNatal.rawGrahas.moon.lon, partner.doshas.manglik),
    options?.perspective,
  );
  const synastry = compatibility && {
    ...compatibility,
    genderBasedPerspective,
    genderBasedPerspectiveLabel: genderBasedPerspective ? ASHTAKOOTA_PERSPECTIVE_LABELS[genderBasedPerspective] : null,
  };
  const tenthLord = grahas[houses[9].lord];
  const yogakarakaNames = yogakarakaPlanets.map((p) => GRAHA_NAMES[p].zh);

  return {
    rawGrahas, natalJdUt, firstYogini, vimPeriods, yoginiPeriods, ashtPeriods,
    ashtApplicable, ashtMansion, ashtBirth, partner, synastry,
    data: {
      basis,
      panchanga,
      ...(natal.sandhi ? { sandhi: natal.sandhi } : {}),
      lagna,
      grahas,
      houses,
      dashamsha: {
        lagna: { signIndex: lagna.d10SignIndex, signZh: lagna.d10SignZh },
        tenthLord: { key: tenthLord.key, nameZh: tenthLord.zhName, d10SignZh: tenthLord.d10SignZh, d10House: tenthLord.d10House },
      },
      charakarakas,
      karakamshaLagna,
      jaimini,
      kp,
      lagnaFunctionalRoles,
      atmakaraka: {
        key: atmakaraka.key,
        zhName: atmakaraka.zhName,
        signZh: atmakaraka.signZh,
        signDeg: atmakaraka.signDeg,
        houseD1: atmakaraka.houseD1,
        d9SignZh: atmakaraka.d9SignZh,
      },
      yogakarakas: {
        planets: [...yogakarakaPlanets],
        planetsZh: yogakarakaNames,
        explanation: fillTemplate(yogakarakaNames.length ? copy.yogakaraka : copy.noYogakaraka, {
          sign: lagna.signZh, planets: yogakarakaNames.join('、'),
        }),
      },
      dashas: {
        firstMahaStartJd: vimPeriods[0].start,
        birthMoonNakshatra: {
          ...grahas.moon.nakshatra,
          balanceYears: Number(vimBalanceYears.toFixed(2)),
        },
        vimshottariTimeline: formatVimTimeline(vimPeriods, natalJdUt),
        yoginiTimeline: formatYoginiTimeline(yoginiPeriods, natalJdUt),
      },
      drishtiNetwork,
      shadbala,
      grahaYuddha,
      vargas,
      vargottama,
      pushkaraNavamsha,
      yogas: {
        verifiedList: verifiedYogas,
        engineRaw: {
          yogas: engineYogasRaw,
          kemadruma: engineKemadrumaRaw,
          rajaYogas: engineRajaYogasRaw,
          dhanaYogas: engineDhanaYogasRaw,
        },
      },
      warnings: d1Chart.warnings,
      limitations,
      ashtakavarga,
      doshas,
    },
  };
}

const recentVedicNatals = new Map<string, ReturnType<typeof buildVedicNatal>>();

export function readVedicNatal(source: VedicSource) {
  const { birth, birth2, options } = source;
  const key = JSON.stringify([birth, birth2, options]);
  const cached = recentVedicNatals.get(key);
  if (cached) {
    recentVedicNatals.delete(key);
    recentVedicNatals.set(key, cached);
    return cached;
  }
  const pending = buildVedicNatal({ ...birth }, birth2 && { ...birth2 }, options && { ...options });
  if (recentVedicNatals.size >= 32) recentVedicNatals.delete(recentVedicNatals.keys().next().value!);
  recentVedicNatals.set(key, pending);
  void pending.catch(() => {
    if (recentVedicNatals.get(key) === pending) recentVedicNatals.delete(key);
  });
  return pending;
}
