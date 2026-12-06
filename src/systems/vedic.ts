import copy from './vedic/data/vedic-interpretation.json';

import { fillTemplate, repromptFallbackOptions } from './shared/declarative';
import { cloneJsonValue } from './shared/clone';
import chartTables from './vedic/chart-tables.json';
import { timestampToJulianDay } from './astronomy/ephemeris';
import { parseIsoTimestamp } from './shared/fixed-offset-time';
import { normalizeDegrees, normalizeLongitude as normalizeDeg, zodiacSignIndex as getSignIndex } from './astronomy/circle-math';
import {
  DEG,
  gast,
  YOGINIS,
  startingYogini,
  VIMSHOTTARI_ORDER,
  VIMSHOTTARI_YEARS,
  dhanaYogas,
  kemadruma,
  rajaYogas,
  yogakarakas,
  detectYogas,
  YOGA_PLANETS,
  type Zodiac,
} from 'caelus';
import { embeddedEphemeris } from './astrology/ephemeris';
import { chartAxesAt } from './astrology/geometry';
import { solarDayNightArc } from './astrology/planetary-hour';
import type { z } from 'zod';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import type { vedicInput } from '../schemas/index';
import { correctBirthClock, resolveBirthClock } from './birth-time';
import { ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, calculateAshtottariBirth, isAshtottariApplicable, locateAshtottariMansion } from './vedic/ashtottari';
import { ASHTAKAVARGA_PLANETS, calculateAshtakavarga, type AshtakavargaPlanet } from './vedic/ashtakavarga';
import { calculateShadbala } from './vedic/shadbala';
import { evaluateClassicalYogas, type YogaPlacement } from './vedic/yogas';
import { locateNakshatraPada } from './vedic/nakshatra';
export type { VedicYogaItem } from './vedic/yogas';
import { ASHTAKOOTA_PERSPECTIVE_LABELS, calculateAshtakoota } from './vedic/ashtakoota';
import { isVedicEphemerisYear, normalizeVedicReferenceTime, VEDIC_EPHEMERIS_RANGE } from './vedic/ephemeris-range';
import { evaluateGochara, evaluateVedicDoshas } from './vedic/dosha';
import {
  GRAHA_NAMES,
  NAKSHATRAS_27,
  RASHIS,
  VEDIC_AYANAMSA_LABELS,
  YOGAKARAKA_BY_LAGNA,
  type AyanamsaSchool,
  type GrahaKey,
  type NodeModel,
} from './vedic/constants';
import {
  DAY_PER_DASHA_YEAR,
  buildCharakarakas,
  buildGrahaDrishtiNetwork,
  buildVedicHouses,
  dashaTimeline,
  dashamshaSignIndex,
  detectBirthEclipse,
  evaluateDignity,
  formatVimTimeline,
  formatYoginiTimeline,
  isCombustToSun,
  normalizeGrahaName,
  resolveActiveDashas,
  toAshtakootaPerson,
  wholeSignHouse,
  yoginiYears,
  type GrahaDrishtiEdge,
  type VedicPlacement,
  type VimshottariMahaPeriod,
} from './vedic/analysis';
import { formatVedicClassics, renderVedicData } from './vedic/prompt';

export {
  DAY_PER_DASHA_YEAR,
  dashamshaSignIndex,
  formatVedicClassics,
  normalizeGrahaName,
  type GrahaDrishtiEdge,
  type VedicPlacement,
  type VimshottariMahaPeriod,
};

type Input = z.infer<typeof vedicInput>;
export type VedicSource = Pick<Input, 'birth' | 'birth2' | 'referenceTime' | 'options' | 'prompt'>;

async function calculateVedicNatal(birth: Input['birth'], options: Input['options']) {
  if (!isVedicEphemerisYear(birth.year)) throw inputError(`印度占星出生年须在 ${VEDIC_EPHEMERIS_RANGE}。`, 'birth.year');
  if (Math.abs(birth.latitude) === 90) throw inputError('地理极点无法确定完整印占命宫。', 'birth.latitude');

  const ayanamsa: AyanamsaSchool = options?.ayanamsa ?? 'lahiri';
  const zodiacId: Zodiac = `sidereal:${ayanamsa}`;
  const nodeModel: NodeModel = options?.nodeModel ?? 'true';
  const nodeBodyKey = nodeModel === 'true' ? 'true_node' : 'mean_node';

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

  const engine = embeddedEphemeris;
  const { degeneracyReason } = chartAxesAt(engine, natalJdUt, birth.latitude, birth.longitude);
  if (degeneracyReason) throw new Error(degeneracyReason);
  const d1Chart = engine.chartAt(natalJdUt, birth.latitude, birth.longitude, {
    houseSystem: 'whole_sign',
    zodiac: zodiacId,
    aspects: {}, // 印占使用 Graha Drishti。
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
    const placement: VedicPlacement = {
      key, zhName: name.zh, sanskritName: name.sanskrit,
      lon: Number(lon.toFixed(4)), signIndex, signZh, signSanskrit, signDeg: Number((lon % 30).toFixed(4)),
      houseD1: wholeSignHouse(signIndex, lagnaSign), retrograde, speed: Number(speed.toFixed(4)),
      nakshatra: { index, sanskrit, zhCN, suyaoZh, pada, lord, lordZh: GRAHA_NAMES[lord].zh },
      dignityState: dignity.state, dignityZh: dignity.zh,
      isCombust: key !== 'lagna' && isCombustToSun(key, lon, sunLon, retrograde),
      isVargottama: signIndex === d9SignIndex,
      d9SignIndex, d9SignZh: RASHIS[d9SignIndex].zhCN, d9House: wholeSignHouse(d9SignIndex, lagnaD9),
      d10SignIndex, d10SignZh: RASHIS[d10SignIndex].zhCN, d10House: wholeSignHouse(d10SignIndex, lagnaD10),
    };
    return { placement, raw: { lon, signIndex, d9SignIndex, isCombust: placement.isCombust } };
  }
  const lagna = place('lagna', lagnaLon, 0, false).placement;
  const grahas = {} as Record<GrahaKey, VedicPlacement>;
  const rawGrahas = {} as Record<GrahaKey, YogaPlacement>;
  for (const key of [...ASHTAKAVARGA_PLANETS, 'rahu', 'ketu'] as const) {
    const isNode = key === 'rahu' || key === 'ketu';
    const body = d1Chart.bodies[isNode ? nodeBodyKey : key];
    if (isNode && !body) throw new Error(`印占盘面缺少交点：${nodeBodyKey}`);
    const lon = key === 'ketu' ? normalizeDegrees(body.lon + 180) : body.lon;
    const { placement, raw } = place(key, lon, body.speed, body.retrograde);
    grahas[key] = placement;
    rawGrahas[key] = raw;
  }

  return {
    lagna, grahas, rawGrahas, d1Chart, natalJdUt,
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
      engine: 'caelus 0.24.1',
    },
  };
}

// 入宿、出宿时刻只取决于出生瞬时及恒星黄道岁差，可在同一命盘追问时复用。
const ashtottariBirthCache = new Map<string, ReturnType<typeof calculateAshtottariBirth>>();
function natalAshtottari(julianDay: number, moonLongitude: number, zodiac: Zodiac) {
  const key = `${zodiac}:${julianDay}`;
  const cached = ashtottariBirthCache.get(key);
  if (cached) return cached;
  const result = calculateAshtottariBirth(julianDay, moonLongitude, (jd) =>
    embeddedEphemeris.longitude('moon', jd, { zodiac }));
  if (ashtottariBirthCache.size >= 128) ashtottariBirthCache.delete(ashtottariBirthCache.keys().next().value!);
  ashtottariBirthCache.set(key, result);
  return result;
}

export function calculateVedicData(source: VedicSource, currentTime?: string) {
  return calculateVedicChart(source, currentTime);
}

async function buildVedicNatal(
  birth: Input['birth'], secondBirth: Input['birth2'], options: Input['options']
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
  const ashtMansion = locateAshtottariMansion(moonLon);
  const ashtApplicable = isAshtottariApplicable(lagnaSignIndex, grahas[RASHIS[lagnaSignIndex].lord].signIndex, grahas.rahu.signIndex);
  const ashtBirth = ashtApplicable ? natalAshtottari(natalJdUt, moonLon, basis.zodiacId) : null;
  const ashtPeriods = ashtBirth ? dashaTimeline(ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, ashtBirth.startLord, natalJdUt, ashtBirth.balanceYears) : [];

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
    basis.coordinates.longitude - d1Chart.bodies.sun.ra + 180) / 15;
  const eclipseAtBirth = detectBirthEclipse(natalJdUt, d1Chart.bodies.moon.lon, d1Chart.bodies.sun.lon);
  const shadbala = calculateShadbala({
    zone: { timezone: birth.timezone, timeZoneId: birth.timeZoneId },
    planets: d1Chart.bodies, navamshaSigns, ascendant: d1Chart.angles.asc, midheaven: d1Chart.angles.mc,
    julianDay: natalJdUt, longitude: basis.coordinates.longitude, apparentSolarHour,
    nodes: { rahu: rawGrahas.rahu.lon, ketu: rawGrahas.ketu.lon }, moonLatitude: d1Chart.bodies.moon.lat,
    solarArc: solarDayNightArc(embeddedEphemeris, natalJdUt, basis.coordinates.latitude, basis.coordinates.longitude),
    eclipseAtBirth,
  });
  const verifiedYogas = evaluateClassicalYogas(lagnaSignIndex, rawGrahas, shadbala.phase);
  const vargottama = {
    lagna: lagna.isVargottama,
    matches: [lagna, ...Object.values(grahas)]
      .filter((placement) => placement.isVargottama)
      .map(({ key, zhName, signIndex, signZh, dignityState, houseD1, d9House }) => ({
        key, zhName, signIndex, signZh, dignityState, houseD1, d9House,
      })),
  };

  const { atmakaraka, charakarakas, karakamshaLagna } = buildCharakarakas(grahas, rawGrahas);
  const houses = buildVedicHouses(lagnaSignIndex, grahas);

  const limitations = [...chartTables.limitations];
  if (birth.coordinateAccuracy !== 'user-provided') limitations.push(chartTables.approximateCoordinates);

  const { sun, moon, mars, mercury, jupiter, venus, saturn } = yogaSigns;
  const ashtakavarga = calculateAshtakavarga({ lagna: lagnaSignIndex, sun, moon, mars, mercury, jupiter, venus, saturn });
  const partner = secondNatal && {
    basis: secondNatal.basis,
    lagna: secondNatal.lagna,
    grahas: secondNatal.grahas,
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
      lagna,
      grahas,
      houses,
      dashamsha: {
        lagna: { signIndex: lagna.d10SignIndex, signZh: lagna.d10SignZh },
        tenthLord: { key: tenthLord.key, nameZh: tenthLord.zhName, d10SignZh: tenthLord.d10SignZh, d10House: tenthLord.d10House },
      },
      charakarakas,
      karakamshaLagna,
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
      vargottama,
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

function readVedicNatal(source: VedicSource) {
  const { birth, birth2, options } = source;
  const key = JSON.stringify([birth, birth2, options]);
  const cached = recentVedicNatals.get(key);
  if (cached) {
    recentVedicNatals.delete(key);
    recentVedicNatals.set(key, cached);
    return cached;
  }
  // Birth correction can await the calendar. Retain only a private snapshot.
  const pending = buildVedicNatal({ ...birth }, birth2 && { ...birth2 }, options && { ...options });
  if (recentVedicNatals.size >= 32) recentVedicNatals.delete(recentVedicNatals.keys().next().value!);
  recentVedicNatals.set(key, pending);
  void pending.catch(() => {
    if (recentVedicNatals.get(key) === pending) recentVedicNatals.delete(key);
  });
  return pending;
}

async function calculateVedicChart(source: VedicSource, currentTime: string | undefined) {
  const input = {
    birth: source.birth,
    ...(source.birth2 ? { birth2: source.birth2 } : {}),
    ...(source.referenceTime ? { referenceTime: source.referenceTime } : {}),
    ...(source.options ? { options: source.options } : {}),
    ...(source.prompt ? { prompt: source.prompt } : {}),
  };
  const referenceTime = normalizeVedicReferenceTime(source.referenceTime ?? currentTime ?? Date.now());
  const natal = await readVedicNatal(input);
  const { rawGrahas, natalJdUt, firstYogini, ashtApplicable, ashtMansion, ashtBirth, partner, synastry } = natal;
  const { basis, lagna, ashtakavarga } = natal.data;
  const lagnaSignIndex = lagna.signIndex;
  const targetMs = parseIsoTimestamp(referenceTime);
  const targetJdUt = timestampToJulianDay(targetMs);
  const afterBirth = targetMs >= parseIsoTimestamp(basis.utcDateTime);
  const { vimshottariTimeline, yoginiTimeline, ...dashaFacts } = natal.data.dashas;
  const { activeSnapshot, vimTimeline, yogini } = resolveActiveDashas({
    natalJdUt, targetMs, targetJdUt, afterBirth, firstYogini,
    vimPeriods: natal.vimPeriods, yoginiPeriods: natal.yoginiPeriods, ashtPeriods: natal.ashtPeriods,
    ashtApplicable, ashtMansion, ashtBirth, vimshottariTimeline, yoginiTimeline,
  });

  // Copy cached natal facts before returning them. The transit and active periods
  // were computed for this request and do not share mutable data with the cache.
  const chart = cloneJsonValue({ ...natal.data, dashas: dashaFacts });
  const compatibility: { partner?: NonNullable<typeof partner>; synastry?: NonNullable<typeof synastry> } =
    partner && synastry ? cloneJsonValue({ partner, synastry }) : {};
  return {
    input,
    ...chart,
    dashas: {
      ...chart.dashas,
      vimshottariTimeline: vimTimeline,
      yoginiTimeline: yogini,
      active: activeSnapshot,
    },
    gochara: evaluateGochara(rawGrahas, lagnaSignIndex, ashtakavarga, {
      referenceTime, zodiac: basis.zodiacId, nodeModel: basis.nodeModel,
      dashaLord: activeSnapshot?.vimshottari.mahaKey, antarKey: activeSnapshot?.vimshottari.antarKey,
    }),
    ...compatibility,
  };
}

export type VedicData = Awaited<ReturnType<typeof calculateVedicChart>>;

export function buildVedicPromptMeta(data: VedicData): PromptMeta {
  return {
    uncertainTime: false,
    hasExactCrossBalance: false,
    isPaginated: false,
    hasTiming: Boolean(data.dashas || data.gochara),
  };
}

export async function vedic(input: Input, currentTime?: string) {
  const data = await calculateVedicData(input, currentTime ?? input.currentTime);
  const activeCount = data.yogas.verifiedList.filter((y) => y.present).length;
  const synastry = data.synastry;
  return {
    data,
    summary: {
      title: synastry ? '印度占星双盘' : '印度占星（Jyotish）',
      lines: synastry ? [
        `八部合婚 ${synastry.totalScore}/${synastry.maxScore} 分 · ${synastry.grade}`,
        synastry.manglikSummary,
      ] : [
        `上升 ${data.lagna.signZh} · 月宿 ${data.dashas.birthMoonNakshatra.suyaoZh}(${data.dashas.birthMoonNakshatra.sanskrit})`,
        `命格已命中 ${activeCount} 项古典格局 · ${data.basis.ayanamsaLabel.split('（')[0]}`,
      ],
    },
    prompt: renderVedicData(data, input.question, input.prompt, normalizeGrahaName),
    promptMeta: buildVedicPromptMeta(data),
  };
}

export async function promptForSavedVedic(
  data: unknown,
  source: VedicSource,
  question: string,
  options?: Input['prompt'],
  currentTime?: string,
  savedCurrentTime?: string,
) {
  const validationTime = typeof savedCurrentTime === 'string' && Number.isFinite(parseIsoTimestamp(savedCurrentTime))
    ? savedCurrentTime
    : currentTime;
  const expected = await calculateVedicData(source, validationTime);
  assertSavedSnapshotMatch(data, expected, '印占盘面与保存的出生资料不一致。', 1e-9);
  const promptData = !source.referenceTime && currentTime && parseIsoTimestamp(currentTime) !== parseIsoTimestamp(expected.gochara.referenceTime)
    ? await calculateVedicData(source, currentTime) : expected;
  return { ...renderVedicData(promptData, question, options ?? repromptFallbackOptions(source.prompt), normalizeGrahaName), promptMeta: buildVedicPromptMeta(promptData) };
}
