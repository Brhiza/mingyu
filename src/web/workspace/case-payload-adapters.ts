import { mountains } from '../../systems/compass';
import { isSynastryRelationship, type SynastryRelationship } from '../../systems/focus-presets';
import { lunarBirthToCivilDate } from '../../systems/lunar-birth-date';
import { hasExactBirthTime, readCaseBirthDate, resolveCaseBirthClock, resolveCaseTimeZoneFields, toV2BirthPayload } from './case-birth';
import { enrichPlaceCoordinates, timeReverseRangePayload, type PersonalCase } from './case-codec';
import {
  calendarChartPerson,
  chartReferenceTime,
  hasValidPersonCoordinates,
  hasValidReferenceTime,
  inferCompatibilityFlowFromQuestion,
  midyearDate,
  parseTargetDateObject,
  resolveCaseLocation,
  resolveSyncYearsRange,
  toIsoBeijingRangeEndpoint,
  type BaziReverseRangeRules,
  type CompatibilityPayloadOptions,
  type PersonalPayloadOptions,
  type SyncYearsPreset,
} from './case-payload-helpers';
import {
  isCompatibilityChartMethod,
  isPersonalChartMethod,
  type CompatibilityChartTabId,
  type PersonalChartTabId,
} from './chart-tabs';

export {
  chartReferenceTime,
  hasValidPersonCoordinates,
  inferCompatibilityFlowFromQuestion,
  resolveCaseLocation,
  resolveSyncYearsRange,
  type BaziReverseRangeRules,
  type CompatibilityPayloadOptions,
  type PersonalPayloadOptions,
  type SyncYearsPreset,
};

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
  return ({ person, question, exact, flowRefIso, options }) => ({
    question,
    birth: toV2BirthPayload(person, { method: tabId }),
    ...(tabId === 'vedic' ? {} : { gender: person.gender }),
    ...(exact ? { referenceTime: flowRefIso } : {}),
    ...(tabId === 'ziwei' && exact && options?.dailyRange ? { dailyRange: options.dailyRange } : {}),
  });
}

function calendarAdapter(tabId: 'maya' | 'suyao'): PersonalAdapter {
  return ({ person, question, exact, flowYear, options }) => {
    const explicitDate = parseTargetDateObject(options?.referenceTime);
    const targetDate = explicitDate ?? (flowYear ? midyearDate(flowYear) : undefined);
    const currentTime = hasValidReferenceTime(options?.referenceTime)
      ? options.referenceTime
      : hasValidReferenceTime(options?.fallbackReferenceTime)
        ? options.fallbackReferenceTime
        : undefined;
    return {
      question,
      person1: calendarChartPerson(person, tabId, 'astrolabe', exact),
      ...(targetDate ? { targetDate } :
        tabId === 'suyao' && currentTime ? { currentTime } : {}),
    };
  };
}

export const PERSONAL_CASE_ADAPTERS: Readonly<Record<PersonalChartTabId | 'bazhai', PersonalAdapter>> = {
  bazi: ({ person, question, flowYear, flowRefIso, options }) => {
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
    const timing = birth.clock.kind === 'exact'
      ? {
          referenceTime: flowRefIso,
          ...(flowYear ? { timelineYear: flowYear } : {}),
          ...(options?.dailyRange ? { dailyRange: options.dailyRange } : {}),
        }
      : {};
    return { question, birth, gender, ...timing };
  },
  ziwei: baziLikeAdapter('ziwei'),
  'bazi-ziwei': baziLikeAdapter('bazi-ziwei'),
  vedic: baziLikeAdapter('vedic'),
  'qimen-lifetime': ({ person, question, options }) => {
    const qOpts = options?.qimenLifetimeOptions;
    const requestedPolicy = qOpts?.stagePolicy;
    const stagePolicy = requestedPolicy
      ? requestedPolicy.model === 'decadalGanzhi'
        ? { model: 'decadalGanzhi' as const, ...(requestedPolicy.ageSystem ? { ageSystem: requestedPolicy.ageSystem } : {}) }
        : {
            model: requestedPolicy.model,
            ...(requestedPolicy.anchorRule ? { anchorRule: requestedPolicy.anchorRule } : {}),
            ...(requestedPolicy.ageSystem ? { ageSystem: requestedPolicy.ageSystem } : {}),
          }
      : { model: 'decadalGanzhi' as const };
    return {
      question,
      birth: toV2BirthPayload(person, { method: 'qimen-lifetime' }),
      gender: person.gender,
      stagePolicy,
      ...(qOpts?.topics?.length ? { topics: qOpts.topics } : {}),
      ...(qOpts?.periodRange ? { periodRange: qOpts.periodRange } : {}),
    };
  },
  astrolabe: ({ person, question, exact, flowYear, options }) => {
    const astroOpts = options?.astrolabeOptions;
    const hasAstroExtras = Boolean(astroOpts?.includeAstrocartography || astroOpts?.solarReturnLocation || astroOpts?.period);
    const explicitDate = parseTargetDateObject(options?.referenceTime);
    const reference = explicitDate
      ? { kind: 'day' as const, ...explicitDate }
      : flowYear
        ? { kind: 'year' as const, year: flowYear }
        : hasAstroExtras
          ? { kind: 'year' as const, year: new Date().getFullYear() }
          : undefined;
    const techniques = [
      'transit', 'solar-return', 'secondary', 'solar-arc', 'firdaria', 'profection', 'zodiacal-releasing',
      ...(astroOpts?.includeAstrocartography ? ['astrocartography'] : []),
    ];
    return {
      question,
      birth: toV2BirthPayload(person, { method: 'astrolabe' }),
      ...(exact && reference
        ? {
            flow: {
              reference,
              techniques,
              ...(astroOpts?.solarReturnLocation ? { solarReturnLocation: astroOpts.solarReturnLocation } : {}),
              ...(astroOpts?.period ? { period: astroOpts.period } : {}),
            },
          }
        : {}),
    };
  },
  'human-design': ({ person, question, flowYear, flowRefIso, options }) => ({
    question,
    birth: toV2BirthPayload(person, { method: 'human-design' }),
    ...(flowYear || hasValidReferenceTime(options?.referenceTime) ? { referenceTime: new Date(flowRefIso).toISOString() } : {}),
  }),
  maya: calendarAdapter('maya'),
  suyao: calendarAdapter('suyao'),
  qizheng: ({ person, question, exact, flowYear, options }) => {
    const explicitDate = parseTargetDateObject(options?.referenceTime);
    const wantPeriod = Boolean(options?.qizhengPeriodEvents);
    const flow = explicitDate
      ? { kind: 'day' as const, ...explicitDate }
      : flowYear
        ? { kind: 'year' as const, year: flowYear }
        : wantPeriod
          ? { kind: 'year' as const, year: new Date().getFullYear() }
          : undefined;
    return {
      question,
      birth: toV2BirthPayload(person, { method: 'qizheng' }),
      ...(exact && flow ? { gender: person.gender, flow, ...(wantPeriod ? { periodEvents: true } : {}) } : {}),
    };
  },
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
  minglu: ({ person, question, exact, flowRefIso, options }) => {
    const location = resolveCaseLocation(person, options?.locationPolicy);
    if (exact && person.useTrueSolarTime && !location) {
      throw new Error('真太阳时需要出生地经度。');
    }
    return {
      question,
      birth: toV2BirthPayload(person, { method: 'minglu' }),
      gender: person.gender,
      ...(exact ? { referenceTime: flowRefIso } : {}),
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
  const refIso = chartReferenceTime(null, options?.referenceTime, options?.fallbackReferenceTime);
  const flowYear = Number.isInteger(options?.flowYear) ? options?.flowYear ?? null : null;
  return PERSONAL_CASE_ADAPTERS[tabId]({
    person,
    question,
    exact: hasExactBirthTime(person),
    refIso,
    flowYear,
    flowRefIso: chartReferenceTime(flowYear, options?.referenceTime, options?.fallbackReferenceTime),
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
  hasExplicitReferenceTime?: boolean;
  syncYears: { startYear: number; endYear: number } | null;
}

type CompatibilityAdapter = (ctx: CompatibilityAdapterContext) => Record<string, unknown>;

function astroPairAdapter(tabId: 'vedic' | 'human-design'): CompatibilityAdapter {
  return ({ person1, person2, question, bothExact, flowYear, flowRefIso, hasExplicitReferenceTime }) => {
    const [birth, birth2] = [person1, person2].map((person) => toV2BirthPayload(person, { method: tabId }));
    const referenceTime = tabId === 'human-design'
      ? (flowYear || hasExplicitReferenceTime ? new Date(flowRefIso).toISOString() : undefined)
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
  return ({ person1, person2, question, flowYear, flowRefIso, hasExplicitReferenceTime }) => {
    const [left, right] = [person1, person2].map((person) =>
      calendarChartPerson(person, tabId, 'astrolabe-synastry', tabId === 'suyao' && hasExactBirthTime(person)));
    const targetDate = (hasExplicitReferenceTime ? parseTargetDateObject(flowRefIso) : undefined)
      ?? (flowYear ? midyearDate(flowYear) : undefined);
    return { question, person1: left, person2: right, ...(targetDate && { targetDate }) };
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
    flowRefIso: chartReferenceTime(flowYear, options?.referenceTime, options?.fallbackReferenceTime),
    hasExplicitReferenceTime: hasValidReferenceTime(options?.referenceTime),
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
