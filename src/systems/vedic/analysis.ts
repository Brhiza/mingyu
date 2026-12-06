import chartTables from './chart-tables.json';
import { julianDayToTimestamp } from '../astronomy/ephemeris';
import { normalizeLongitude as normalizeDeg, shortestArcDegrees as angularDistanceDeg, zodiacSignIndex as getSignIndex } from '../astronomy/circle-math';
import { lunarEclipses, solarEclipses, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, YOGINI_LORDS, YOGINIS } from 'caelus';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { ASHTAKAVARGA_PLANETS, type AshtakavargaPlanet } from './ashtakavarga';
import { ASHTOTTARI_ORDER, ASHTOTTARI_YEARS } from './ashtottari';
import type { evaluateVedicDoshas } from './dosha';
import { GRAHA_DIGNITY_RULES, GRAHA_NAMES, RASHIS, isMoolatrikona, type GrahaKey } from './constants';

export const DAY_PER_DASHA_YEAR = 365.25;

export function dashamshaSignIndex(longitude: number): number {
  const lon = normalizeDeg(longitude);
  const sign = getSignIndex(lon);
  // 奇数星座从本座起，偶数星座从该座的第九座起。
  return (sign + (sign % 2) * 8 + Math.floor((lon % 30) / 3)) % 12;
}

export function wholeSignHouse(signIndex: number, lagnaSignIndex: number): number {
  return ((signIndex - lagnaSignIndex + 12) % 12) + 1;
}

export function normalizeGrahaName(raw: unknown): GrahaKey {
  const s = String(raw ?? '').toLowerCase().trim();
  if (s === 'true_node' || s === 'mean_node' || s === 'rahu') return 'rahu';
  if (s === 'south_node' || s === 'ketu') return 'ketu';
  if (s in GRAHA_NAMES) return s as GrahaKey;
  return 'sun';
}

export interface VedicPlacement {
  key: GrahaKey | 'lagna';
  zhName: string;
  sanskritName: string;
  lon: number;
  signIndex: number;
  signZh: string;
  signSanskrit: string;
  signDeg: number;
  houseD1: number;
  retrograde: boolean;
  speed: number;
  nakshatra: {
    index: number;
    sanskrit: string;
    zhCN: string;
    suyaoZh: string;
    pada: number;
    lord: GrahaKey;
    lordZh: string;
  };
  dignityState: 'exalted' | 'moolatrikona' | 'own' | 'debilitated' | 'neutral';
  dignityZh: string;
  isCombust: boolean;
  isVargottama: boolean;
  d9SignIndex: number;
  d9SignZh: string;
  d9House: number;
  d10SignIndex: number;
  d10SignZh: string;
  d10House: number;
}

export interface GrahaDrishtiEdge {
  from: GrahaKey;
  fromZh: string;
  fromHouse: number;
  toHouse: number;
  aspectOrder: number;
  targetsInHouse: GrahaKey[];
  note: string;
}

export interface VimshottariMahaPeriod {
  lord: GrahaKey;
  lordZh: string;
  years: number;
  startJd: number;
  endJd: number;
  startIso: string;
  endIso: string;
  startYearMonth: string;
  endYearMonth: string;
  isActive: boolean;
}

export function evaluateDignity(
  key: GrahaKey,
  signIndex: number,
  signDeg: number,
): { state: VedicPlacement['dignityState']; zh: string } {
  const rule = GRAHA_DIGNITY_RULES[key];
  if (isMoolatrikona(key, signIndex, signDeg)) return { state: 'moolatrikona', zh: '根本三方' };
  if (signIndex === rule.exaltation.sign && (rule.exaltation.maxDeg === undefined || signDeg < rule.exaltation.maxDeg)) {
    const peak = rule.exaltation.peakDeg;
    const peakHint = peak !== undefined && Math.abs(signDeg - peak) <= 1.5 ? '（近旺极点）' : '';
    return { state: 'exalted', zh: `曜升入旺${peakHint}` };
  }
  if (signIndex === rule.debilitation.sign) {
    const deep = rule.debilitation.deepDeg;
    const deepHint = deep !== undefined && Math.abs(signDeg - deep) <= 1.5 ? '（近深陷点）' : '';
    return { state: 'debilitated', zh: `落陷${deepHint}` };
  }
  if (rule.ownSigns.includes(signIndex)) {
    return { state: 'own', zh: '入庙本垣' };
  }
  return { state: 'neutral', zh: '平常落座' };
}

export function isCombustToSun(
  key: GrahaKey,
  lon: number,
  sunLon: number,
  retrograde: boolean,
): boolean {
  if (key === 'sun' || key === 'rahu' || key === 'ketu') return false;
  const orb = chartTables.combustionOrbs[key];
  return angularDistanceDeg(lon, sunLon) <= (retrograde ? orb.retrograde : orb.direct);
}

export function buildGrahaDrishtiNetwork(grahas: Record<GrahaKey, VedicPlacement>): GrahaDrishtiEdge[] {
  const edges: GrahaDrishtiEdge[] = [];
  const allKeys = Object.keys(grahas) as GrahaKey[];
  const occupants: GrahaKey[][] = Array.from({ length: 13 }, () => []);
  for (const key of allKeys) occupants[grahas[key].houseD1].push(key);
  for (const from of allKeys) {
    const g = grahas[from];
    const aspects = [7, ...GRAHA_DIGNITY_RULES[from].specialAspects];
    for (const asp of aspects) {
      const toHouse = ((g.houseD1 + asp - 2) % 12) + 1;
      const targets = occupants[toHouse].filter((key) => key !== from);
      edges.push({
        from,
        fromZh: g.zhName,
        fromHouse: g.houseD1,
        toHouse,
        aspectOrder: asp,
        targetsInHouse: targets,
        note: `${g.zhName}(第${g.houseD1}宫)以第${asp}宫相位照第${toHouse}宫${
          targets.length > 0 ? `（宫内星：${targets.map((t) => GRAHA_NAMES[t].zh).join('、')}）` : ''
        }`,
      });
    }
  }
  return edges;
}

export type DashaPeriod<Lord extends string> = { lord: Lord; start: number; end: number };

export const dashaBoundaryMs = (jd: number) => Math.round(julianDayToTimestamp(jd));

export function dashaTime(jd: number, targetMs: number | undefined) {
  return targetMs === undefined ? jd : dashaBoundaryMs(jd);
}

export function activePeriodIndex<Lord extends string>(periods: readonly DashaPeriod<Lord>[], jd: number, targetMs?: number) {
  const target = targetMs ?? jd;
  let low = 0;
  let high = periods.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (dashaTime(periods[mid].end, targetMs) <= target) low = mid + 1;
    else high = mid;
  }
  return low < periods.length && dashaTime(periods[low].start, targetMs) <= target ? low : -1;
}

export function dashaPeriodIso(period: DashaPeriod<string>) {
  return { startIso: new Date(dashaBoundaryMs(period.start)).toISOString(), endIso: new Date(dashaBoundaryMs(period.end)).toISOString() };
}

export function dashaTimeline<Lord extends string>(
  order: readonly Lord[], years: Record<Lord, number>, first: Lord,
  natalJd: number, balanceYears: number,
) {
  const firstIndex = order.indexOf(first);
  const periods: DashaPeriod<Lord>[] = [];
  let start = natalJd - (years[first] - balanceYears) * DAY_PER_DASHA_YEAR;
  for (let i = 0; i < order.length; i++) {
    const lord = order[(firstIndex + i) % order.length];
    const end = start + years[lord] * DAY_PER_DASHA_YEAR;
    periods.push({ lord, start, end });
    start = end;
  }
  return periods;
}

export function activeSubdivision<Lord extends string>(
  parent: DashaPeriod<Lord>, order: readonly Lord[], years: Record<Lord, number>, targetJd: number, targetMs?: number,
) {
  const first = order.indexOf(parent.lord);
  const total = order.reduce((sum, lord) => sum + years[lord], 0);
  const target = targetMs ?? targetJd;
  let start = parent.start;
  let weight = 0;
  for (let i = 0; i < order.length; i++) {
    const lord = order[(first + i) % order.length];
    weight += years[lord];
    const end = i === order.length - 1 ? parent.end : parent.start + (parent.end - parent.start) * weight / total;
    if (dashaTime(start, targetMs) <= target && target < dashaTime(end, targetMs)) return { lord, start, end };
    start = end;
  }
  return undefined;
}

export function extendDashaTimeline<Lord extends string>(
  periods: DashaPeriod<Lord>[], order: readonly Lord[], years: Record<Lord, number>,
  targetJd: number, targetMs?: number,
) {
  const last = periods.at(-1)!;
  const startsByTarget = (start: number) => targetMs === undefined ? start <= targetJd : dashaBoundaryMs(start) <= targetMs;
  if (!startsByTarget(last.end)) return periods;

  const extended = periods.slice();
  let index = order.indexOf(last.lord) + 1;
  for (let start = last.end; startsByTarget(start); index++) {
    const lord = order[index % order.length];
    const end = start + years[lord] * DAY_PER_DASHA_YEAR;
    extended.push({ lord, start, end });
    start = end;
  }
  return extended;
}

export const yoginiYears = Object.fromEntries(YOGINIS.map((lord, i) => [lord, i + 1])) as Record<(typeof YOGINIS)[number], number>;

export function toAshtakootaPerson(
  moon: VedicPlacement,
  longitude: number,
  manglik: ReturnType<typeof evaluateVedicDoshas>['manglik'],
) {
  return {
    rashiIndex: moon.signIndex,
    degreeInSign: longitude % 30,
    nakshatraIndex: moon.nakshatra.index,
    pada: moon.nakshatra.pada,
    d9RashiIndex: moon.d9SignIndex,
    manglik,
  };
}

export function formatVimTimeline(periods: DashaPeriod<GrahaKey>[], natalJdUt: number): VimshottariMahaPeriod[] {
  return periods.map(({ lord, start, end }, idx) => {
    const startJd = idx === 0 ? natalJdUt : start;
    const { startIso, endIso } = dashaPeriodIso({ lord, start: startJd, end });
    return {
      lord,
      lordZh: GRAHA_NAMES[lord].zh,
      years: Number(((end - startJd) / DAY_PER_DASHA_YEAR).toFixed(2)),
      startJd,
      endJd: end,
      startIso, endIso,
      startYearMonth: startIso.slice(0, 7),
      endYearMonth: endIso.slice(0, 7),
      isActive: false,
    };
  });
}

export function formatYoginiTimeline(periods: DashaPeriod<(typeof YOGINIS)[number]>[], natalJdUt: number) {
  return periods.map(({ lord, start, end }, idx) => ({
    yogini: lord, lord: YOGINI_LORDS[lord], startJd: idx === 0 ? natalJdUt : start, endJd: end,
    isActive: false,
  }));
}

export function detectBirthEclipse(natalJdUt: number, moonLon: number, sunLon: number): 'solar' | 'lunar' | null {
  const elongation = normalizeDeg(moonLon - sunLon);
  const nearNewMoon = angularDistanceDeg(elongation, 0) <= 4;
  const nearFullMoon = Math.abs(elongation - 180) <= 4;
  // Contact windows are global. Local visibility is independent of this indicator.
  if (nearNewMoon && solarEclipses(embeddedEphemeris, natalJdUt - 1, natalJdUt + 1)
    .some(({ begin, end }) => begin <= natalJdUt && natalJdUt <= end)) {
    return 'solar';
  }
  if (nearFullMoon && lunarEclipses(embeddedEphemeris, natalJdUt - 1, natalJdUt + 1)
    .some(({ penumbralBegin, penumbralEnd }) =>
      penumbralBegin !== null && penumbralEnd !== null && penumbralBegin <= natalJdUt && natalJdUt <= penumbralEnd)) {
    return 'lunar';
  }
  return null;
}

export function buildVedicHouses(lagnaSignIndex: number, grahas: Record<GrahaKey, VedicPlacement>) {
  return Array.from({ length: 12 }, (_, idx) => {
    const signIndex = (lagnaSignIndex + idx) % 12;
    const lord = RASHIS[signIndex].lord;
    return {
      house: idx + 1,
      signIndex,
      signZh: RASHIS[signIndex].zhCN,
      signSanskrit: RASHIS[signIndex].sanskrit,
      lord,
      lordZh: GRAHA_NAMES[lord].zh,
      lordHouseD1: grahas[lord].houseD1,
    };
  });
}

export function buildCharakarakas(
  grahas: Record<GrahaKey, VedicPlacement>,
  rawGrahas: Record<GrahaKey, { lon: number }>,
) {
  const karakaRoles = ['AK', 'AmK', 'BK', 'MK', 'PK', 'GK', 'DK'] as const;
  const karakaDegree = (key: AshtakavargaPlanet) => rawGrahas[key].lon % 30;
  const rankedKarakas = [...ASHTAKAVARGA_PLANETS].sort((a, b) => karakaDegree(b) - karakaDegree(a))
    .map((key) => grahas[key]);
  const atmakaraka = rankedKarakas[0];
  const charakarakas = rankedKarakas.map(({ key, zhName, signDeg, signIndex, d9SignIndex }, index) =>
    ({ role: karakaRoles[index], key, zhName, signDeg, signIndex, d9SignIndex }));
  const karakamshaLagna = { signIndex: atmakaraka.d9SignIndex, signZh: atmakaraka.d9SignZh };
  return { atmakaraka, charakarakas, karakamshaLagna };
}

export function resolveActiveDashas(input: {
  natalJdUt: number;
  targetMs: number;
  targetJdUt: number;
  afterBirth: boolean;
  firstYogini: (typeof YOGINIS)[number];
  vimPeriods: DashaPeriod<GrahaKey>[];
  yoginiPeriods: DashaPeriod<(typeof YOGINIS)[number]>[];
  ashtPeriods: DashaPeriod<(typeof ASHTOTTARI_ORDER)[number]>[];
  ashtApplicable: boolean;
  ashtMansion: { lord: (typeof ASHTOTTARI_ORDER)[number]; name: string };
  ashtBirth: { balanceYears: number } | null;
  vimshottariTimeline: VimshottariMahaPeriod[];
  yoginiTimeline: ReturnType<typeof formatYoginiTimeline>;
}) {
  const { natalJdUt, targetMs, targetJdUt, afterBirth, firstYogini, ashtApplicable, ashtMansion, ashtBirth } = input;
  const vimPeriods = extendDashaTimeline(input.vimPeriods, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, targetMs);
  const yoginiPeriods = extendDashaTimeline(input.yoginiPeriods, YOGINIS, yoginiYears, targetJdUt);
  const ashtPeriods = ashtBirth
    ? extendDashaTimeline(input.ashtPeriods, ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, targetJdUt) : input.ashtPeriods;
  const vimIndex = afterBirth ? activePeriodIndex(vimPeriods, targetJdUt, targetMs) : -1;
  const yoginiIndex = afterBirth ? activePeriodIndex(yoginiPeriods, targetJdUt) : -1;
  const vimMaha = vimIndex >= 0 ? vimPeriods[vimIndex] : undefined;
  const yoginiMaha = yoginiIndex >= 0 ? yoginiPeriods[yoginiIndex] : undefined;
  const ashtMaha = afterBirth ? ashtPeriods[activePeriodIndex(ashtPeriods, targetJdUt)] : undefined;
  const vimAntar = vimMaha && activeSubdivision(vimMaha, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, targetMs);
  const vimPratyantar = vimAntar && activeSubdivision(vimAntar, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, targetMs);
  const yoginiAntar = yoginiMaha && activeSubdivision(yoginiMaha, YOGINIS, yoginiYears, targetJdUt);
  const ashtAntar = ashtMaha && activeSubdivision(ashtMaha, ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, targetJdUt);
  const activeSnapshot = vimMaha && vimAntar ? {
    targetUtcDateTime: new Date(targetMs).toISOString(),
    targetJdUt,
    vimshottari: {
      maha: GRAHA_NAMES[vimMaha.lord].zh, mahaKey: vimMaha.lord,
      antar: GRAHA_NAMES[vimAntar.lord].zh, antarKey: vimAntar.lord,
      pratyantar: vimPratyantar ? GRAHA_NAMES[vimPratyantar.lord].zh : '未知', pratyantarKey: vimPratyantar?.lord ?? null,
      mahaPeriod: dashaPeriodIso({ ...vimMaha, start: Math.max(vimMaha.start, natalJdUt) }),
      antarPeriod: dashaPeriodIso({ ...vimAntar, start: Math.max(vimAntar.start, natalJdUt) }),
      pratyantarPeriod: vimPratyantar ? dashaPeriodIso({ ...vimPratyantar, start: Math.max(vimPratyantar.start, natalJdUt) }) : null,
    },
    yogini: { startYogini: firstYogini, maha: yoginiMaha?.lord ?? null, antar: yoginiAntar?.lord ?? null },
    ashtottari: {
      applicable: ashtApplicable, startLord: ashtMansion.lord, birthMansion: ashtMansion.name,
      balanceYears: ashtBirth?.balanceYears ?? null,
      maha: ashtMaha ? GRAHA_NAMES[ashtMaha.lord].zh : null,
      antar: ashtAntar ? GRAHA_NAMES[ashtAntar.lord].zh : null,
    },
  } : null;

  const vimTimeline = vimPeriods === input.vimPeriods
    ? input.vimshottariTimeline.map((period) => ({ ...period })) : formatVimTimeline(vimPeriods, natalJdUt);
  const yogini = yoginiPeriods === input.yoginiPeriods
    ? input.yoginiTimeline.map((period) => ({ ...period })) : formatYoginiTimeline(yoginiPeriods, natalJdUt);
  if (vimIndex >= 0) vimTimeline[vimIndex].isActive = true;
  if (yoginiIndex >= 0) yogini[yoginiIndex].isActive = true;
  return { activeSnapshot, vimTimeline, yogini };
}
