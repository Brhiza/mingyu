import type { z } from 'zod';
import type { baziIndependentInput } from '../../schemas/birth';
import { lunarBirthToCivilDate } from '../../systems/lunar-birth-date';
import { mountains } from '../../systems/compass';
import { isSynastryRelationship, type SynastryRelationship } from '../../systems/focus-presets';
import { inferFortuneScope } from '../../router-model/fortune-scope';
import { loadGlobalRules } from '../web-settings';
import { hasExactBirthTime, readCaseBirthDate, resolveCaseBirthClock, resolveCaseTimeZoneFields, toV2BirthPayload } from './case-birth';
import { enrichPlaceCoordinates, timeReverseRangePayload, type PersonalCase } from './case-codec';
import {
  isCompatibilityChartMethod,
  isPersonalChartMethod,
  type CompatibilityChartTabId,
  type PersonalChartTabId,
} from './chart-tabs';

export type BaziReverseRangeRules = NonNullable<z.input<typeof baziIndependentInput>['birthRange']>['rules'];
export type SyncYearsPreset = 'none' | 'next3' | 'next5' | 'around5' | 'next10';

export interface PersonalPayloadOptions {
  bazhaiSitMountain?: string;
  flowYear?: number | null;
  referenceTime?: string;
  locationPolicy?: 'skip-coord-systems' | 'default-beijing';
}

export interface CompatibilityPayloadOptions {
  relationship?: SynastryRelationship;
  flowYear?: number | null;
  referenceTime?: string;
  syncYears?: { startYear: number; endYear: number } | null;
}

export function chartReferenceTime(year?: number | null, referenceTime?: string): string {
  return year
    ? `${year}-06-15T12:00:00+08:00`
    : referenceTime ?? new Date(Math.floor(Date.now() / 1000) * 1000).toISOString().replace('.000Z', 'Z');
}

function toIsoBeijingRangeEndpoint(value: string): string {
  const trimmed = value.trim();
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(trimmed);
  return match ? `${match[1]}T${match[2]}+08:00` : trimmed;
}

function midyearDate(year: number) {
  return { year, month: 6, day: 15 };
}

function clampYear(year: number): number {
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

function calendarChartPerson(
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

interface PersonalAdapterContext {
  person: PersonalCase;
  question: string;
  exact: boolean;
  refIso: string;
  flowYear: number | null;
  flowRefIso: string;
  options?: PersonalPayloadOptions;
}

type PersonalAdapter = (ctx: PersonalAdapterContext) => Record<string, unknown>;

function baziLikeAdapter(tabId: 'ziwei' | 'bazi-ziwei' | 'vedic'): PersonalAdapter {
  return ({ person, question, exact, flowRefIso }) => ({
    question,
    birth: toV2BirthPayload(person, { method: tabId }),
    ...(tabId === 'vedic' ? {} : { gender: person.gender }),
    ...(exact ? { referenceTime: flowRefIso } : {}),
  });
}

function calendarAdapter(tabId: 'maya' | 'suyao'): PersonalAdapter {
  return ({ person, question, exact, flowYear, options }) => ({
    question,
    person1: calendarChartPerson(person, tabId, 'astrolabe', exact),
    ...(flowYear ? { targetDate: midyearDate(flowYear) } :
      tabId === 'suyao' && options?.referenceTime ? { currentTime: chartReferenceTime(null, options.referenceTime) } : {}),
  });
}

export const PERSONAL_CASE_ADAPTERS: Readonly<Record<PersonalChartTabId | 'bazhai', PersonalAdapter>> = {
  bazi: ({ person, question, flowYear, flowRefIso }) => {
    const { timeReverseBirthRange, reverseSource, gender } = person;
    if (timeReverseBirthRange) return { question, birthRange: timeReverseRangePayload(timeReverseBirthRange), gender };
    if (reverseSource) {
      const { intervalStart, intervalEnd, pillars } = reverseSource;
      const rules = (reverseSource as typeof reverseSource & { rules?: BaziReverseRangeRules }).rules;
      return {
        question,
        birthRange: {
          start: toIsoBeijingRangeEndpoint(intervalStart),
          end: toIsoBeijingRangeEndpoint(intervalEnd),
          timezone: 8,
          pillars,
          ...(rules ? { rules } : {}),
        },
        gender,
      };
    }
    const birth = toV2BirthPayload(person, { method: 'bazi' });
    const timing = birth.clock.kind === 'exact' ? { referenceTime: flowRefIso, ...(flowYear ? { timelineYear: flowYear } : {}) } : {};
    return { question, birth, gender, ...timing };
  },
  ziwei: baziLikeAdapter('ziwei'),
  'bazi-ziwei': baziLikeAdapter('bazi-ziwei'),
  vedic: baziLikeAdapter('vedic'),
  'qimen-lifetime': ({ person, question }) => ({
    question,
    birth: toV2BirthPayload(person, { method: 'qimen-lifetime' }),
    gender: person.gender,
    stagePolicy: { model: 'decadalGanzhi' },
  }),
  astrolabe: ({ person, question, exact, flowYear }) => ({
    question,
    birth: toV2BirthPayload(person, { method: 'astrolabe' }),
    ...(exact && flowYear
      ? {
          flow: {
            reference: { kind: 'year', year: flowYear },
            techniques: ['transit', 'solar-return', 'secondary', 'solar-arc', 'firdaria', 'profection', 'zodiacal-releasing'],
          },
        }
      : {}),
  }),
  'human-design': ({ person, question, flowYear, flowRefIso, options }) => ({
    question,
    birth: toV2BirthPayload(person, { method: 'human-design' }),
    ...(flowYear || options?.referenceTime ? { referenceTime: new Date(flowRefIso).toISOString() } : {}),
  }),
  maya: calendarAdapter('maya'),
  suyao: calendarAdapter('suyao'),
  qizheng: ({ person, question, exact, flowYear }) => ({
    question,
    birth: toV2BirthPayload(person, { method: 'qizheng' }),
    ...(exact && flowYear ? { gender: person.gender, flow: { kind: 'year', year: flowYear } } : {}),
  }),
  bazhai: ({ person, question, options }) => {
    const configuredMountain = options?.bazhaiSitMountain;
    const sitMountain = configuredMountain && mountains.includes(configuredMountain) ? configuredMountain : '子';
    const date = readCaseBirthDate(person);
    const isLunar = person.calendar === 'lunar';
    const civil = isLunar ? lunarBirthToCivilDate(date.year, date.month, date.day, Boolean(person.isLeapMonth)) : date;
    const clock = resolveCaseBirthClock(person);
    const placeInfo = enrichPlaceCoordinates(person);
    return {
      question,
      person: {
        kind: 'birth',
        ...civil,
        gender: person.gender,
        ...(clock.kind === 'exact'
          ? { clock: { hour: clock.hour, minute: clock.minute, second: clock.second } }
          : clock.kind === 'shichen'
            ? { clock }
            : {}),
        ...resolveCaseTimeZoneFields(person, placeInfo),
      },
      house: { kind: 'mountain', sitMountain },
    };
  },
  minglu: ({ person, question, exact, refIso, options }) => {
    const location = resolveCaseLocation(person, options?.locationPolicy);
    if (exact && person.useTrueSolarTime && !location) {
      throw new Error('真太阳时需要出生地经度。');
    }
    return {
      question,
      birth: toV2BirthPayload(person, { method: 'minglu' }),
      gender: person.gender,
      ...(exact ? { referenceTime: refIso } : {}),
      include: { all: true },
      ...(location ? { location } : {}),
    };
  },
};

export function buildPersonalChartPayload(
  person: PersonalCase,
  tabId: PersonalChartTabId | 'bazhai',
  questionText?: string,
  options?: PersonalPayloadOptions,
): Record<string, unknown> {
  const question = questionText?.trim() || '请综合分析此命盘的核心结构、优势短板与阶段运势。';
  const refIso = chartReferenceTime(null, options?.referenceTime);
  const flowYear = Number.isInteger(options?.flowYear) ? options?.flowYear ?? null : null;
  return PERSONAL_CASE_ADAPTERS[tabId]({
    person,
    question,
    exact: hasExactBirthTime(person),
    refIso,
    flowYear,
    flowRefIso: chartReferenceTime(flowYear, refIso),
    options,
  });
}

export function buildCaseFortunePayload(
  person: PersonalCase,
  questionText?: string,
  options?: {
    scope?: 'daily' | 'monthly' | 'yearly';
    target?: { year: number; month?: number; day?: number };
    prompt?: Record<string, unknown>;
  },
): Record<string, unknown> {
  const { name, gender } = person;
  const location = resolveCaseLocation(person, 'skip-coord-systems');
  const { question, birthRange } = buildPersonalChartPayload(
    person,
    'bazi',
    questionText ?? '请结合个人命局推演运势重点。',
  );
  const birth = birthRange
    ? undefined
    : toV2BirthPayload(person, {
        method: 'bazi',
        forcePreciseBirthPlace: person.timeIndex !== 'unknown',
      });
  return {
    question,
    scope: options?.scope ?? 'daily',
    ...(options?.target ? { target: options.target } : {}),
    ...(options?.prompt ? { prompt: options.prompt } : {}),
    ...(birthRange ? { birthRange } : { birth }),
    gender,
    ...(name ? { caseName: name } : {}),
    ...(location ? { location } : {}),
  };
}

interface CompatibilityAdapterContext {
  person1: PersonalCase;
  person2: PersonalCase;
  question: string;
  relationship: SynastryRelationship;
  bothExact: boolean;
  flowYear: number | null;
  flowRefIso: string;
  syncYears: { startYear: number; endYear: number } | null;
}

type CompatibilityAdapter = (ctx: CompatibilityAdapterContext) => Record<string, unknown>;

function astroPairAdapter(tabId: 'vedic' | 'human-design'): CompatibilityAdapter {
  return ({ person1, person2, question, bothExact, flowYear, flowRefIso }) => {
    const [birth, birth2] = [person1, person2].map((person) => toV2BirthPayload(person, { method: tabId }));
    const referenceTime = tabId === 'human-design'
      ? (flowYear ? new Date(flowRefIso).toISOString() : undefined)
      : (bothExact ? flowRefIso : undefined);
    return { question, birth, birth2, ...(referenceTime !== undefined && { referenceTime }) };
  };
}

function easternSynastryAdapter(tabId: 'ziwei-synastry' | 'bazi-synastry'): CompatibilityAdapter {
  const isZiwei = tabId === 'ziwei-synastry';
  return ({ person1, person2, question, relationship, bothExact, flowRefIso, syncYears }) => {
    const [left, right] = [person1, person2].map((person, index) => {
      const birth = toV2BirthPayload(person, { method: tabId });
      const identity = { name: person.name || (index ? '命主二' : '命主一'), gender: person.gender };
      return isZiwei ? { ...identity, birth } : { ...birth, ...identity };
    });
    const withFortune = bothExact && (isZiwei || Boolean(person1.gender && person2.gender));
    return {
      question,
      person1: left,
      person2: right,
      relationship,
      ...(withFortune ? { referenceTime: flowRefIso, ...(syncYears ? { syncYears } : {}) } : {}),
    };
  };
}

function calendarPairAdapter(tabId: 'maya' | 'suyao'): CompatibilityAdapter {
  return ({ person1, person2, question, flowYear }) => {
    const [left, right] = [person1, person2].map((person) =>
      calendarChartPerson(person, tabId, 'astrolabe-synastry', tabId === 'suyao' && hasExactBirthTime(person)));
    return { question, person1: left, person2: right, ...(flowYear && { targetDate: midyearDate(flowYear) }) };
  };
}

export const COMPATIBILITY_CASE_ADAPTERS: Readonly<Record<CompatibilityChartTabId, CompatibilityAdapter>> = {
  vedic: astroPairAdapter('vedic'),
  'human-design': astroPairAdapter('human-design'),
  maya: calendarPairAdapter('maya'),
  suyao: calendarPairAdapter('suyao'),
  'astrolabe-synastry': ({ person1, person2, question, bothExact, flowYear, flowRefIso, syncYears }) => {
    const [left, right] = [person1, person2].map((person) => toV2BirthPayload(person, { method: 'astrolabe-synastry' }));
    return {
      question,
      person1: left,
      person2: right,
      ...(bothExact && flowYear && { referenceTime: flowRefIso }),
      ...(bothExact && syncYears && { syncYears }),
    };
  },
  'ziwei-synastry': easternSynastryAdapter('ziwei-synastry'),
  'bazi-synastry': easternSynastryAdapter('bazi-synastry'),
};

export function buildCompatibilityChartPayload(
  person1: PersonalCase,
  person2: PersonalCase,
  tabId: CompatibilityChartTabId,
  questionText?: string,
  options?: CompatibilityPayloadOptions,
): Record<string, unknown> {
  const question = questionText?.trim() || '请合参双方命盘的契合度、相处模式与磨合建议。';
  const inferred = inferCompatibilityFlowFromQuestion(question);
  const flowYear = options?.flowYear === undefined ? inferred.flowYear : options.flowYear;
  return COMPATIBILITY_CASE_ADAPTERS[tabId]({
    person1,
    person2,
    question,
    relationship: options?.relationship ?? 'general',
    bothExact: hasExactBirthTime(person1) && hasExactBirthTime(person2),
    flowYear,
    flowRefIso: chartReferenceTime(flowYear, options?.referenceTime),
    syncYears: options?.syncYears === undefined ? inferred.syncYears : options.syncYears,
  });
}

/** Agent 建议入参与实际执行共用唯一入口：支持合盘、个人盘及运势档案自动代填。 */
export function buildCaseMethodPayload(params: {
  method: string;
  person: PersonalCase;
  partner?: PersonalCase;
  question?: string;
  relationship?: string;
}): Record<string, unknown> {
  const { method, person, partner, question, relationship } = params;
  if (partner && isCompatibilityChartMethod(method)) {
    return buildCompatibilityChartPayload(person, partner, method, question, {
      relationship: relationship && isSynastryRelationship(relationship) ? relationship : 'general',
    });
  }
  if (method === 'fortune') {
    return buildCaseFortunePayload(person, question);
  }
  if (method === 'bazhai' || isPersonalChartMethod(method)) {
    return buildPersonalChartPayload(person, method as PersonalChartTabId | 'bazhai', question);
  }
  return {};
}
