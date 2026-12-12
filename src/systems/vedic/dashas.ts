import { julianDayToTimestamp, TROPICAL_YEAR_DAYS } from '../astronomy/ephemeris';
import { VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, YOGINI_LORDS, YOGINIS } from 'caelus';
import { ASHTOTTARI_ORDER, ASHTOTTARI_YEARS } from './ashtottari';
import { GRAHA_NAMES, type GrahaKey } from './constants';

export const DAY_PER_DASHA_YEAR = 365.25;
export const SAVANA_DASHA_YEAR_DAYS = 360;
export const TROPICAL_DASHA_YEAR_DAYS = TROPICAL_YEAR_DAYS;

export type DashaYearBasis = 'julian_365_25' | 'savana_360' | 'tropical_365_2422';

export function daysPerDashaYear(basis: DashaYearBasis = 'julian_365_25'): number {
  if (basis === 'savana_360') return SAVANA_DASHA_YEAR_DAYS;
  if (basis === 'tropical_365_2422') return TROPICAL_DASHA_YEAR_DAYS;
  return DAY_PER_DASHA_YEAR;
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
  natalJd: number, balanceYears: number, dayPerYear = DAY_PER_DASHA_YEAR,
) {
  const firstIndex = order.indexOf(first);
  const periods: DashaPeriod<Lord>[] = [];
  let start = natalJd - (years[first] - balanceYears) * dayPerYear;
  for (let i = 0; i < order.length; i++) {
    const lord = order[(firstIndex + i) % order.length];
    const end = start + years[lord] * dayPerYear;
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

/** 计算 Vimshottari 五级运（Maha / Antar / Pratyantar / Sookshma / Prana）。 */
export function computeVimshottariDrilldown(
  maha: DashaPeriod<GrahaKey>,
  targetJdUt: number,
  targetMs?: number,
  natalJdUt?: number,
) {
  const antar = activeSubdivision(maha, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, targetMs);
  const pratyantar = antar && activeSubdivision(antar, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, targetMs);
  const sookshma = pratyantar && activeSubdivision(pratyantar, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, targetMs);
  const prana = sookshma && activeSubdivision(sookshma, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, targetMs);
  const clamp = (period: DashaPeriod<GrahaKey> | undefined) =>
    period ? {
      lord: period.lord,
      lordZh: GRAHA_NAMES[period.lord].zh,
      startJd: natalJdUt === undefined ? period.start : Math.max(period.start, natalJdUt),
      endJd: period.end,
      ...dashaPeriodIso({
        ...period,
        start: natalJdUt === undefined ? period.start : Math.max(period.start, natalJdUt),
      }),
    } : null;
  return {
    maha: clamp(maha)!,
    antar: clamp(antar),
    pratyantar: clamp(pratyantar),
    sookshma: clamp(sookshma),
    prana: clamp(prana),
  };
}

export function extendDashaTimeline<Lord extends string>(
  periods: DashaPeriod<Lord>[], order: readonly Lord[], years: Record<Lord, number>,
  targetJd: number, targetMs?: number, dayPerYear = DAY_PER_DASHA_YEAR,
) {
  const last = periods.at(-1)!;
  const startsByTarget = (start: number) => targetMs === undefined ? start <= targetJd : dashaBoundaryMs(start) <= targetMs;
  if (!startsByTarget(last.end)) return periods;

  const extended = periods.slice();
  let index = order.indexOf(last.lord) + 1;
  for (let start = last.end; startsByTarget(start); index++) {
    const lord = order[index % order.length];
    const end = start + years[lord] * dayPerYear;
    extended.push({ lord, start, end });
    start = end;
  }
  return extended;
}

export const yoginiYears = Object.fromEntries(YOGINIS.map((lord, i) => [lord, i + 1])) as Record<(typeof YOGINIS)[number], number>;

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

export function computeAuxDashasAtJd(input: {
  natalJdUt: number;
  targetJdUt: number;
  afterBirth: boolean;
  firstYogini: (typeof YOGINIS)[number];
  yoginiTimeline: ReadonlyArray<{ yogini: (typeof YOGINIS)[number]; startJd: number; endJd: number }>;
  ashtApplicable: boolean;
  ashtStartLord: (typeof ASHTOTTARI_ORDER)[number];
  ashtBalanceYears: number | null;
}) {
  if (!input.afterBirth) return null;
  const baseYogini = input.yoginiTimeline.map((p, idx) => ({
    lord: p.yogini,
    start: idx === 0 ? p.endJd - yoginiYears[p.yogini] * DAY_PER_DASHA_YEAR : p.startJd,
    end: p.endJd,
  }));
  const targetMs = Math.round(julianDayToTimestamp(input.targetJdUt));
  const yPeriods = baseYogini.length
    ? extendDashaTimeline(baseYogini, YOGINIS, yoginiYears, input.targetJdUt, targetMs)
    : [];
  const yIdx = yPeriods.length ? activePeriodIndex(yPeriods, input.targetJdUt, targetMs) : -1;
  const yMaha = yIdx >= 0 ? yPeriods[yIdx] : undefined;
  const yAntar = yMaha && activeSubdivision(yMaha, YOGINIS, yoginiYears, input.targetJdUt, targetMs);
  let aMahaZh: string | null = null;
  let aAntarZh: string | null = null;
  let aMahaPeriod: { startIso: string; endIso: string } | null = null;
  let aAntarPeriod: { startIso: string; endIso: string } | null = null;
  if (input.ashtApplicable && input.ashtBalanceYears !== null) {
    const baseAsht = dashaTimeline(ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, input.ashtStartLord, input.natalJdUt, input.ashtBalanceYears);
    const aPeriods = extendDashaTimeline(baseAsht, ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, input.targetJdUt, targetMs);
    const aIdx = activePeriodIndex(aPeriods, input.targetJdUt, targetMs);
    const aMaha = aIdx >= 0 ? aPeriods[aIdx] : undefined;
    const aAntar = aMaha && activeSubdivision(aMaha, ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, input.targetJdUt, targetMs);
    if (aMaha) {
      aMahaZh = GRAHA_NAMES[aMaha.lord].zh;
      aMahaPeriod = dashaPeriodIso({ ...aMaha, start: Math.max(aMaha.start, input.natalJdUt) });
    }
    if (aAntar) {
      aAntarZh = GRAHA_NAMES[aAntar.lord].zh;
      aAntarPeriod = dashaPeriodIso({ ...aAntar, start: Math.max(aAntar.start, input.natalJdUt) });
    }
  }
  return {
    yogini: {
      maha: yMaha?.lord ?? null,
      antar: yAntar?.lord ?? null,
      mahaPeriod: yMaha ? dashaPeriodIso({ ...yMaha, start: Math.max(yMaha.start, input.natalJdUt) }) : null,
      antarPeriod: yAntar ? dashaPeriodIso({ ...yAntar, start: Math.max(yAntar.start, input.natalJdUt) }) : null,
    },
    ashtottari: {
      applicable: input.ashtApplicable,
      maha: aMahaZh,
      antar: aAntarZh,
      mahaPeriod: aMahaPeriod,
      antarPeriod: aAntarPeriod,
    },
  };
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
  const yoginiPeriods = extendDashaTimeline(input.yoginiPeriods, YOGINIS, yoginiYears, targetJdUt, targetMs);
  const ashtPeriods = ashtBirth
    ? extendDashaTimeline(input.ashtPeriods, ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, targetJdUt, targetMs) : input.ashtPeriods;
  const vimIndex = afterBirth ? activePeriodIndex(vimPeriods, targetJdUt, targetMs) : -1;
  const yoginiIndex = afterBirth ? activePeriodIndex(yoginiPeriods, targetJdUt, targetMs) : -1;
  const vimMaha = vimIndex >= 0 ? vimPeriods[vimIndex] : undefined;
  const yoginiMaha = yoginiIndex >= 0 ? yoginiPeriods[yoginiIndex] : undefined;
  const ashtMaha = afterBirth ? ashtPeriods[activePeriodIndex(ashtPeriods, targetJdUt, targetMs)] : undefined;
  const vimAntar = vimMaha && activeSubdivision(vimMaha, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, targetMs);
  const vimPratyantar = vimAntar && activeSubdivision(vimAntar, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, targetMs);
  const vimSookshma = vimPratyantar && activeSubdivision(vimPratyantar, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, targetJdUt, targetMs);
  const yoginiAntar = yoginiMaha && activeSubdivision(yoginiMaha, YOGINIS, yoginiYears, targetJdUt, targetMs);
  const ashtAntar = ashtMaha && activeSubdivision(ashtMaha, ASHTOTTARI_ORDER, ASHTOTTARI_YEARS, targetJdUt, targetMs);
  const activeSnapshot = vimMaha && vimAntar ? {
    targetUtcDateTime: new Date(targetMs).toISOString(),
    targetJdUt,
    vimshottari: {
      maha: GRAHA_NAMES[vimMaha.lord].zh, mahaKey: vimMaha.lord,
      antar: GRAHA_NAMES[vimAntar.lord].zh, antarKey: vimAntar.lord,
      pratyantar: vimPratyantar ? GRAHA_NAMES[vimPratyantar.lord].zh : '未知', pratyantarKey: vimPratyantar?.lord ?? null,
      sookshma: vimSookshma ? GRAHA_NAMES[vimSookshma.lord].zh : '未知', sookshmaKey: vimSookshma?.lord ?? null,
      mahaPeriod: dashaPeriodIso({ ...vimMaha, start: Math.max(vimMaha.start, natalJdUt) }),
      antarPeriod: dashaPeriodIso({ ...vimAntar, start: Math.max(vimAntar.start, natalJdUt) }),
      pratyantarPeriod: vimPratyantar ? dashaPeriodIso({ ...vimPratyantar, start: Math.max(vimPratyantar.start, natalJdUt) }) : null,
      sookshmaPeriod: vimSookshma ? dashaPeriodIso({ ...vimSookshma, start: Math.max(vimSookshma.start, natalJdUt) }) : null,
    },
    yogini: {
      startYogini: firstYogini,
      maha: yoginiMaha?.lord ?? null,
      antar: yoginiAntar?.lord ?? null,
      mahaPeriod: yoginiMaha ? dashaPeriodIso({ ...yoginiMaha, start: Math.max(yoginiMaha.start, natalJdUt) }) : null,
      antarPeriod: yoginiAntar ? dashaPeriodIso({ ...yoginiAntar, start: Math.max(yoginiAntar.start, natalJdUt) }) : null,
    },
    ashtottari: {
      applicable: ashtApplicable, startLord: ashtMansion.lord, birthMansion: ashtMansion.name,
      balanceYears: ashtBirth?.balanceYears ?? null,
      maha: ashtMaha ? GRAHA_NAMES[ashtMaha.lord].zh : null,
      antar: ashtAntar ? GRAHA_NAMES[ashtAntar.lord].zh : null,
      mahaPeriod: ashtMaha ? dashaPeriodIso({ ...ashtMaha, start: Math.max(ashtMaha.start, natalJdUt) }) : null,
      antarPeriod: ashtAntar ? dashaPeriodIso({ ...ashtAntar, start: Math.max(ashtAntar.start, natalJdUt) }) : null,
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
