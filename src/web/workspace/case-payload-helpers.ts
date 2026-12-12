import type { z } from 'zod';
import { inferFortuneScope } from '../../router-model/fortune-scope';
import type { baziIndependentInput } from '../../schemas/birth';
import type { SynastryRelationship } from '../../systems/focus-presets';
import { loadGlobalRules } from '../web-settings';
import { resolveCaseBirthClock, toV2BirthPayload } from './case-birth';
import { enrichPlaceCoordinates, type PersonalCase } from './case-codec';

export type BaziReverseRangeRules = NonNullable<z.input<typeof baziIndependentInput>['birthRange']>['rules'];
export type SyncYearsPreset = 'none' | 'next3' | 'next5' | 'around5' | 'next10';

export type DailyRangeOption =
  | { preset: 'week'; anchorDate?: string }
  | { preset: 'month'; year?: number; month?: number; anchorDate?: string }
  | { startDate: string; endDate: string };

export interface AstrolabeAdvancedOptions {
  includeAstrocartography?: boolean;
  solarReturnLocation?: { latitude: number; longitude: number };
  period?: { start: string; end: string; pageDays?: number };
}

export type QimenLifetimeTopicId = 'career' | 'wealth' | 'marriage' | 'health' | 'academic' | 'relocation' | 'family' | 'children' | 'partnership';
export type QimenStageModel = 'pillarFourLimits' | 'palaceWalk' | 'fushiAlternating' | 'decadalGanzhi';
export type QimenStageAnchorRule = 'birthInstant' | 'solarTermBoundary' | 'lunarNewYear';
export type QimenStageAgeSystem = 'fullYears' | 'nominalAge';

export interface QimenLifetimeAdvancedOptions {
  topics?: QimenLifetimeTopicId[];
  periodRange?: { startDate: string; endDate: string };
  stagePolicy?: {
    model: QimenStageModel;
    anchorRule?: QimenStageAnchorRule;
    ageSystem?: QimenStageAgeSystem;
  };
}

export interface PersonalPayloadOptions {
  bazhaiSitMountain?: string;
  flowYear?: number | null;
  referenceTime?: string;
  fallbackReferenceTime?: string;
  locationPolicy?: 'skip-coord-systems' | 'default-beijing';
  dailyRange?: DailyRangeOption;
  astrolabeOptions?: AstrolabeAdvancedOptions;
  qizhengPeriodEvents?: boolean;
  qimenLifetimeOptions?: QimenLifetimeAdvancedOptions;
}

export interface CompatibilityPayloadOptions {
  relationship?: SynastryRelationship;
  flowYear?: number | null;
  referenceTime?: string;
  fallbackReferenceTime?: string;
  syncYears?: { startYear: number; endYear: number } | null;
}

export function hasValidReferenceTime(value?: string): value is string {
  return typeof value === 'string' && value.trim().length > 0 && Number.isFinite(Date.parse(value));
}

export function parseTargetDateObject(value?: string): { year: number; month: number; day: number } | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(value.trim());
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return { year, month, day };
}

export function chartReferenceTime(year?: number | null, referenceTime?: string, fallbackTime?: string): string {
  const validRef = hasValidReferenceTime(referenceTime) ? referenceTime : undefined;
  if (year) {
    return validRef && Number(validRef.slice(0, 4)) === year
      ? validRef
      : `${year}-06-15T12:00:00+08:00`;
  }
  const validFallback = hasValidReferenceTime(fallbackTime) ? fallbackTime : undefined;
  return validRef ?? validFallback ?? new Date(Math.floor(Date.now() / 1000) * 1000).toISOString().replace('.000Z', 'Z');
}

export function toIsoBeijingRangeEndpoint(value: string): string {
  const trimmed = value.trim();
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(trimmed);
  return match ? `${match[1]}T${match[2]}+08:00` : trimmed;
}

export function midyearDate(year: number) {
  return { year, month: 6, day: 15 };
}

export function clampYear(year: number): number {
  return Math.min(2100, Math.max(1900, Math.trunc(year)));
}

const SYNC_YEAR_OFFSETS = {
  next3: [0, 2],
  next5: [0, 4],
  around5: [-2, 2],
  next10: [0, 9],
} satisfies Record<Exclude<SyncYearsPreset, 'none'>, readonly [number, number]>;

export function resolveSyncYearsRange(
  preset: SyncYearsPreset,
  baseYear: number,
): { startYear: number; endYear: number } | null {
  if (preset === 'none') return null;
  const [startOffset, endOffset] = SYNC_YEAR_OFFSETS[preset] ?? [0, 0];
  return { startYear: clampYear(baseYear + startOffset), endYear: clampYear(baseYear + endOffset) };
}

export function inferCompatibilityFlowFromQuestion(
  question: string,
  baseYear = new Date().getFullYear(),
): { flowYear: number | null; syncYears: { startYear: number; endYear: number } | null } {
  const scope = inferFortuneScope(question, baseYear);
  const normalizeSpan = (years: number[]): { startYear: number; endYear: number } | null => {
    const sorted = [...new Set(years.map(clampYear))].sort((a, b) => a - b);
    if (sorted.length === 0) return null;
    const startYear = sorted[0]!;
    const endYear = Math.min(sorted[sorted.length - 1]!, startYear + 9);
    return { startYear, endYear };
  };

  if (scope.explicitYears.length === 1) {
    return { flowYear: clampYear(scope.explicitYears[0]!), syncYears: null };
  }
  if (scope.explicitYears.length >= 2) {
    const span = normalizeSpan(scope.explicitYears);
    return { flowYear: span?.startYear ?? null, syncYears: span };
  }
  if ((scope.focus === 'medium-term' || scope.focus === 'lifetime') && scope.years.length >= 2) {
    const span = normalizeSpan(scope.years);
    return { flowYear: null, syncYears: span };
  }
  return { flowYear: null, syncYears: null };
}

/** 唯一坐标有效性与可选参考地解析原语。 */
export function hasValidPersonCoordinates(person: Partial<PersonalCase>): boolean {
  const { latitude, longitude } = enrichPlaceCoordinates(person);
  return latitude !== undefined && Math.abs(latitude) <= 90 &&
    longitude !== undefined && Math.abs(longitude) <= 180;
}

export function resolveCaseLocation(
  person: Partial<PersonalCase>,
  policy: 'skip-coord-systems' | 'default-beijing' = loadGlobalRules().hecan.missingLocationPolicy,
) {
  const { latitude, longitude } = enrichPlaceCoordinates(person);
  if (latitude !== undefined && longitude !== undefined) {
    return {
      latitude,
      longitude,
      ...(person.birthPlace?.trim() ? { locationName: person.birthPlace.trim() } : {}),
    };
  }
  if (policy === 'default-beijing') {
    return {
      latitude: 39.9042,
      longitude: 116.4074,
      locationName: '默认参考地（北京估算）',
    };
  }
  return undefined;
}

export function calendarChartPerson(
  person: PersonalCase,
  chart: 'maya' | 'suyao',
  method: 'astrolabe' | 'astrolabe-synastry',
  withClock: boolean,
) {
  const birth = toV2BirthPayload(person, { method });
  const { name, year, month, day, hour, minute, second, timeZoneId, timezone } = birth;
  const date = { ...(name ? { name } : {}), year, month, day };
  const includeClock = chart === 'maya'
    ? resolveCaseBirthClock(person).kind === 'exact'
    : withClock || Boolean(person.timeReverseBirthRange);
  return {
    ...date,
    ...(includeClock ? { hour, minute, second } : {}),
    ...(timeZoneId ? { timeZoneId } : {}),
    ...(timezone !== undefined ? { timezone } : {}),
  };
}
