import {
  ashtottariAt as legacyAshtottariAt, vimshottariActive as legacyVimshottariActive,
  vimshottariAt as legacyVimshottariAt, vimshottariDashas as legacyVimshottariDashas, yoginiAt as legacyYoginiAt,
} from 'caelus';
import { sameJsonValue } from '../json-value';
import { embeddedEphemeris } from './astrology/ephemeris';
import { jdToUtcIso as jdToIsoUtc, timestampToJulianDay } from './astronomy/ephemeris';
import { calculateVedicData, DAY_PER_DASHA_YEAR, normalizeGrahaName, type VedicSource } from './vedic';
import { evaluateLegacyYogas } from './vedic/legacy-yogas';
import { GRAHA_NAMES } from './vedic/constants';
import type { ASHTAKAVARGA_PLANETS } from './vedic/ashtakavarga';
import { ashtakootaGrade } from './vedic/ashtakoota';
import { evaluateGochara, evaluateKalaSarpa, evaluateManglikMatch, legacyGocharaProjection, relativeHouse } from './vedic/dosha';

type Data = Awaited<ReturnType<typeof calculateVedicData>>;
const LEGACY_NO_REFERENCE_NOTE = '未指定 referenceTime，当前大运时间线仅列九段起止，未锁定单一参考时刻的三限明细。';

function legacyDashaSnapshot(expected: Pick<Data, 'basis'>, referenceTime: string) {
  const engine = embeddedEphemeris;
  const { julianDay, zodiacId } = expected.basis;
  const moonLon = engine.longitude('moon', julianDay, { zodiac: zodiacId });
  const targetMs = Date.parse(referenceTime), targetJdUt = timestampToJulianDay(targetMs);
  const vim = legacyVimshottariActive(moonLon, julianDay, targetJdUt, DAY_PER_DASHA_YEAR);
  const yog = legacyYoginiAt(engine, julianDay, targetJdUt, zodiacId);
  const asht = legacyAshtottariAt(engine, julianDay, targetJdUt, zodiacId);
  const mahaKey = normalizeGrahaName(vim?.maha ?? legacyVimshottariAt(engine, julianDay, targetJdUt, zodiacId).maha);
  const antarKey = vim?.antar ? normalizeGrahaName(vim.antar) : null;
  const pratyantarKey = vim?.pratyantar ? normalizeGrahaName(vim.pratyantar) : null;
  return {
    targetUtcDateTime: new Date(targetMs).toISOString(), targetJdUt,
    vimshottari: {
      mahaKey, maha: GRAHA_NAMES[mahaKey].zh,
      antarKey, antar: antarKey ? GRAHA_NAMES[antarKey].zh : '未知',
      pratyantarKey, pratyantar: pratyantarKey ? GRAHA_NAMES[pratyantarKey].zh : '未知',
    },
    yogini: { startYogini: yog.start_yogini, maha: yog.maha ?? null, antar: yog.antar ?? null },
    ashtottari: { startLord: asht.start_lord,
      maha: asht.maha ? GRAHA_NAMES[normalizeGrahaName(asht.maha)].zh : null,
      antar: asht.antar ? GRAHA_NAMES[normalizeGrahaName(asht.antar)].zh : null },
  };
}

function previousVedicDashas(expected: Data) {
  const { julianDay, zodiacId, utcDateTime } = expected.basis;
  const referenceTime = expected.gochara.referenceTime;
  const prior = Date.parse(referenceTime) >= Date.parse(utcDateTime) ? legacyDashaSnapshot(expected, referenceTime) : null;
  const active = prior?.vimshottari.antarKey ? prior : null;
  const moonLon = embeddedEphemeris.longitude('moon', julianDay, { zodiac: zodiacId });
  const { dashas } = legacyVimshottariDashas(moonLon, julianDay, 1, DAY_PER_DASHA_YEAR, 9);
  const { yoginiTimeline, ...base } = expected.dashas;
  return {
    ...base,
    firstMahaStartJd: dashas[0].start,
    active,
    vimshottariTimeline: dashas.map(({ start, end }, i) => {
      const clipped = i === 0 ? julianDay : start;
      const startIso = jdToIsoUtc(clipped), endIso = jdToIsoUtc(end);
      return {
        ...base.vimshottariTimeline[i], startIso, endIso,
        startYearMonth: startIso.slice(0, 7), endYearMonth: endIso.slice(0, 7),
        startJd: Number(clipped.toFixed(6)), endJd: Number(end.toFixed(6)),
        years: Number(((end - clipped) / DAY_PER_DASHA_YEAR).toFixed(2)),
        isActive: !!active && active.targetJdUt >= clipped && active.targetJdUt < end,
      };
    }),
  };
}

type ArchivedGocharaData<T> = Omit<T, 'gochara' | 'charakarakas' | 'karakamshaLagna'> & {
  gochara: ReturnType<typeof legacyGocharaProjection>;
};
type UnversionedDepthData = Omit<Data, 'shadbala'> & {
  shadbala: Pick<Data['shadbala'], 'coverage' | 'lords' | 'ranking' | 'strongest' | 'weakest'> & {
    phase: Omit<Data['shadbala']['phase'], 'nodeProximity' | 'eclipseBasis'>;
  };
};
type LegacyDepthData = Omit<Data, 'shadbala' | 'vargottama' | 'yogas'> & {
  yogas: Omit<Data['yogas'], 'verifiedList'> & { verifiedList: ReturnType<typeof evaluateLegacyYogas> };
};

function matchesPreviousVedicData(saved: unknown, expected: ArchivedGocharaData<Data | UnversionedDepthData | LegacyDepthData>, dashas: Data['dashas'] | ReturnType<typeof previousVedicDashas>): boolean {
  if (!saved || typeof saved !== 'object' || Object.hasOwn(saved, 'dashamsha')) return false;
  const { dashamsha, doshas, gochara, partner, synastry, ...previous } = { ...expected, dashas };
  const previousDoshas = (chart: Pick<Data, 'basis' | 'grahas' | 'lagna' | 'doshas'>) => {
    const { manglik } = chart.doshas;
    const { grahas, lagna } = chart;
    const exemptions = manglik.exemptions.map(({ id, label }) => ({ id, label }));
    const beneficsId = 'strong_benefics_in_kendra_or_moon';
    const beneficsIndex = exemptions.findIndex(({ id }) => id === beneficsId);
    const oldSaturnRule = manglik.rawManglik && [1, 4, 7, 8, 12].includes(relativeHouse(grahas.saturn.signIndex, lagna.signIndex));
    if (oldSaturnRule && beneficsIndex < 0) {
      const saturnIndex = exemptions.findIndex(({ id }) => id === 'saturn_aspect_on_mars');
      exemptions.splice(saturnIndex < 0 ? exemptions.length : saturnIndex, 0, { id: beneficsId, label: '' });
    }
    const benefics = exemptions.find(({ id }) => id === beneficsId);
    if (benefics) benefics.label = '月木成四正关系，或土星落入制衡宫位';
    const effectiveSeverity = exemptions.length ? 'cancelled' as const : manglik.rawSeverity;
    const { julianDay, zodiacId: zodiac, nodeModel } = chart.basis;
    const longitude = (body: (typeof ASHTAKAVARGA_PLANETS)[number] | 'true_node' | 'mean_node') =>
      embeddedEphemeris.longitude(body, julianDay, { zodiac });
    const kalaSarpa = evaluateKalaSarpa({
      sun: longitude('sun'), moon: longitude('moon'), mars: longitude('mars'), mercury: longitude('mercury'),
      jupiter: longitude('jupiter'), venus: longitude('venus'), saturn: longitude('saturn'),
      rahu: longitude(nodeModel === 'mean' ? 'mean_node' : 'true_node'),
    }, lagna.signIndex, 1, 0);
    return { manglik: { ...manglik, exemptions, effectiveSeverity }, kalaSarpa };
  };
  const oldDoshas = previousDoshas(expected);
  const { effectiveOutlook, ...jupiter } = gochara.jupiter;
  const dashaTransitSynergy = gochara.dasha.natalActivation && jupiter.outlook === 'benefic' && jupiter.bavBindus >= 4
    ? 'strong_auspicious' : gochara.dasha.natalActivation || gochara.dasha.doubleTransit ? 'activated' : 'none';
  const oldGochara = { ...gochara, jupiter, dasha: { ...gochara.dasha, dashaTransitSynergy } };
  if (!partner || !synastry) return sameJsonValue(saved, { ...previous, doshas: oldDoshas, gochara: oldGochara }, 1e-9);

  const oldPartner = { ...partner, doshas: previousDoshas(partner) };
  const match = evaluateManglikMatch(
    { ...doshas.manglik, effectiveSeverity: oldDoshas.manglik.effectiveSeverity },
    { ...partner.doshas.manglik, effectiveSeverity: oldPartner.doshas.manglik.effectiveSeverity },
  );
  const { yoni, perspectiveLabel, perspectiveScores, genderBasedPerspective, genderBasedPerspectiveLabel, ...oldSynastry } = synastry;
  const adjustment = yoni.p1.animalIdx === yoni.p2.animalIdx && yoni.p1.gender === yoni.p2.gender ? 1 : 0;
  oldSynastry.kootas = oldSynastry.kootas.map((item) => item.id === 'yoni' ? { ...item, score: item.score + adjustment } : item);
  oldSynastry.totalScore += adjustment;
  oldSynastry.grade = ashtakootaGrade(oldSynastry.totalScore);
  oldSynastry.p1AsGroomTotalScore += adjustment;
  oldSynastry.p2AsGroomTotalScore += adjustment;
  oldSynastry.cancellationReasons = oldSynastry.cancellationReasons.filter((reason) => reason !== oldSynastry.manglikSummary);
  oldSynastry.warnings = oldSynastry.warnings.filter((warning) => warning !== oldSynastry.manglikSummary);
  if (match.mutual_manglik_cancellation) oldSynastry.cancellationReasons.push(match.manglikSummary);
  else if (match.hasUnresolvedManglik) oldSynastry.warnings.push(match.manglikSummary);
  oldSynastry.mutual_manglik_cancellation = match.mutual_manglik_cancellation;
  oldSynastry.manglikSummary = match.manglikSummary;
  return sameJsonValue(saved, {
    ...previous, gochara: oldGochara, doshas: { ...oldDoshas, manglikMatch: match }, partner: oldPartner, synastry: oldSynastry,
  }, 1e-9);
}

function matchesLegacyVedicData(saved: unknown, expected: Data | UnversionedDepthData | LegacyDepthData, periods: Data['dashas'] | ReturnType<typeof previousVedicDashas>, referenceTime?: string): boolean {
  const { ashtakavarga, doshas, gochara, dashamsha, charakarakas, karakamshaLagna, ...legacy } = expected;
  const { firstMahaStartJd, ...dashas } = periods;
  if (!referenceTime) {
    dashas.active = null;
    dashas.vimshottariTimeline = dashas.vimshottariTimeline.map((period) => ({ ...period, isActive: false }));
    legacy.limitations = [LEGACY_NO_REFERENCE_NOTE, ...legacy.limitations];
  } else if (!dashas.active) {
    return sameJsonValue(saved, { ...legacy, dashas: { ...dashas, active: legacyDashaSnapshot(expected, referenceTime) } }, 1e-9);
  }
  return sameJsonValue(saved, { ...legacy, dashas }, 1e-9);
}

export async function matchesHistoricalVedicData(
  data: unknown,
  source: VedicSource,
  expected: Data,
  validationTime?: string,
  allowLegacyReferenceTime = false,
): Promise<boolean> {
  const saved = data as Partial<Data> | null;
  const dashas = saved?.dashas && !Object.hasOwn(saved.dashas, 'yoginiTimeline') ? previousVedicDashas(expected) : expected.dashas;
  const legacyDashaLord = dashas === expected.dashas ? expected.gochara.dasha.lord : (dashas.active?.vimshottari.mahaKey ?? null);
  const matchesSaved = (chart: Data | UnversionedDepthData | LegacyDepthData, legacyClassical = false) => {
    const gochara = legacyDashaLord === chart.gochara.dasha.lord && dashas === expected.dashas
      ? chart.gochara
      : evaluateGochara(chart.grahas, chart.lagna.signIndex, expected.ashtakavarga, {
          referenceTime: chart.gochara.referenceTime,
          zodiac: chart.basis.zodiacId,
          nodeModel: chart.basis.nodeModel,
          dashaLord: legacyDashaLord,
          antarKey: dashas.active?.vimshottari.antarKey,
          allowLegacyReferenceTime,
          legacyDoubleTransit: legacyClassical,
        });
    if (sameJsonValue(data, { ...chart, gochara, dashas }, 1e-9)) return true;
    const { charakarakas, karakamshaLagna, ...prior } = chart;
    const archived = { ...prior, gochara: legacyGocharaProjection(gochara) };
    return (legacyClassical && sameJsonValue(data, { ...archived, dashas }, 1e-9)) ||
      matchesPreviousVedicData(data, archived, dashas) ||
      (!source.birth2 && matchesLegacyVedicData(data, chart, dashas, source.referenceTime));
  };
  if (matchesSaved(expected)) return true;
  if (!saved || typeof saved !== 'object') return false;
  const hasShadbala = Object.hasOwn(saved, 'shadbala');
  const hasVargottama = Object.hasOwn(saved, 'vargottama');
  if (saved.shadbala?.shadbalaVersion === 'bphs-seven-grahas-v2') {
    return matchesSaved(await calculateVedicData(source, validationTime, { allowLegacyReferenceTime, legacyClassical: true }), true);
  }
  const matchesBeforeDepth = (chart: Data, legacyClassical = false) => {
    const { shadbala, vargottama, yogas, ...legacy } = chart;
    const verifiedList = evaluateLegacyYogas(legacy.lagna, legacy.grahas, legacy.yogakarakas.planets, legacy.drishtiNetwork);
    return matchesSaved({ ...legacy, yogas: { ...yogas, verifiedList } }, legacyClassical);
  };
  if (hasVargottama && saved.shadbala && !Object.hasOwn(saved.shadbala, 'shadbalaVersion')) {
    const previous = await calculateVedicData(source, validationTime, { legacyDepth: true, allowLegacyReferenceTime });
    const { shadbalaVersion, drekkanaVersion, tribhaga, phase, ...shadbala } = previous.shadbala;
    const { nodeProximity, eclipseBasis, ...legacyPhase } = phase;
    return matchesSaved({ ...previous, shadbala: { ...shadbala, phase: legacyPhase } }, true);
  }
  if (!hasShadbala && !hasVargottama) {
    return matchesBeforeDepth(expected)
      || matchesBeforeDepth(await calculateVedicData(source, validationTime, { allowLegacyReferenceTime, legacyClassical: true }), true)
      || matchesBeforeDepth(await calculateVedicData(source, validationTime, { legacyDepth: true, allowLegacyReferenceTime }), true);
  }
  return false;
}

