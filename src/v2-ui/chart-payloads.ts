import { lunarToCivilDate } from '../systems/birth-time';
import { mountains } from '../systems/compass';
import type { SynastryRelationship } from '../systems/focus-presets';
import { inferFortuneScope } from '../router-model/fortune-scope';
import { loadGlobalRules } from '../web-settings';
import { resolveCaseBirthClock, resolveCaseTimeZoneFields, toV2BirthPayload } from './case-birth';
import { enrichPlaceCoordinates, type PersonalCase } from './cases-store';
import { timeReverseRangePayload } from './history-codec';
import {
  COMPATIBILITY_CHART_TABS,
  DIVINATION_FORM_METHODS,
  PERSONAL_CHART_TABS,
  isCompatibilityChartMethod,
  isDivinationFormMethod,
  isPersonalChartMethod,
  type CompatibilityChartTabId,
  type DivinationFormMethod,
  type PersonalChartTabId,
} from './chart-tabs';

export {
  COMPATIBILITY_CHART_TABS,
  DIVINATION_FORM_METHODS,
  PERSONAL_CHART_TABS,
  isCompatibilityChartMethod,
  isDivinationFormMethod,
  isPersonalChartMethod,
  type CompatibilityChartTabId,
  type DivinationFormMethod,
  type PersonalChartTabId,
};

function wholeSecondIsoNow(): string {
  return new Date(Math.floor(Date.now() / 1000) * 1000).toISOString().replace('.000Z', 'Z');
}

function toIsoBeijingRangeEndpoint(value: string): string {
  const trimmed = value.trim();
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(trimmed);
  return match ? `${match[1]}T${match[2]}+08:00` : trimmed;
}

export function hasExactBirthTime(person: Partial<PersonalCase>): boolean {
  return !person.reverseSource && !person.timeReverseBirthRange && person.birthTimeKind !== 'candidate-midpoint' && resolveCaseBirthClock(person).kind === 'exact';
}

/**
 * 根据当前 PersonalCase 与目标盘面 Tab 构建 V2 calculate() 输入参数。
 */
export function buildPersonalChartPayload(
  person: PersonalCase,
  tabId: PersonalChartTabId | 'bazhai',
  questionText?: string,
  options?: {
    bazhaiSitMountain?: string;
    flowYear?: number | null;
    referenceTime?: string;
  },
): Record<string, unknown> {
  const question = questionText?.trim() || '请综合分析此命盘的核心结构、优势短板与阶段运势。';
  const exact = hasExactBirthTime(person);
  const refIso = options?.referenceTime ?? wholeSecondIsoNow();
  const flowYear =
    typeof options?.flowYear === 'number' && Number.isInteger(options.flowYear)
      ? options.flowYear
      : null;
  const flowRefIso = flowYear ? `${flowYear}-06-15T12:00:00+08:00` : refIso;
  const sitMountain =
    options?.bazhaiSitMountain && mountains.includes(options.bazhaiSitMountain)
      ? options.bazhaiSitMountain
      : '子';

  switch (tabId) {
    case 'bazi': {
      if (person.timeReverseBirthRange) {
        return { question, birthRange: timeReverseRangePayload(person.timeReverseBirthRange), gender: person.gender };
      }
      if (person.reverseSource) {
        return {
          question,
          birthRange: {
            start: toIsoBeijingRangeEndpoint(person.reverseSource.intervalStart),
            end: toIsoBeijingRangeEndpoint(person.reverseSource.intervalEnd),
            timezone: 8,
            pillars: person.reverseSource.pillars,
          },
          gender: person.gender,
        };
      }
      const birth = toV2BirthPayload(person, {
        method: 'bazi',
      });
      return {
        question,
        birth,
        gender: person.gender,
        ...(birth.clock.kind === 'exact'
          ? {
              referenceTime: flowRefIso,
              ...(flowYear ? { timelineYear: flowYear } : {}),
            }
          : {}),
      };
    }
    case 'ziwei': {
      const birth = toV2BirthPayload(person, {
        method: 'ziwei',
      });
      return {
        question,
        birth,
        gender: person.gender,
        ...(exact ? { referenceTime: flowRefIso } : {}),
      };
    }
    case 'bazi-ziwei': {
      const birth = toV2BirthPayload(person, {
        method: 'bazi-ziwei',
      });
      return {
        question,
        birth,
        gender: person.gender,
        ...(exact ? { referenceTime: flowRefIso } : {}),
      };
    }
    case 'qimen-lifetime': {
      const birth = toV2BirthPayload(person, { method: 'qimen-lifetime' });
      return {
        question,
        birth,
        gender: person.gender,
        stagePolicy: { model: 'decadalGanzhi' },
      };
    }
    case 'astrolabe': {
      const birth = toV2BirthPayload(person, { method: 'astrolabe' });
      return {
        question,
        birth,
        ...(exact && flowYear
          ? {
              flow: {
                reference: { kind: 'year', year: flowYear },
                techniques: ['transit', 'solar-return', 'secondary', 'solar-arc', 'firdaria', 'profection', 'zodiacal-releasing'],
              },
            }
          : {}),
      };
    }
    case 'vedic': {
      const birth = toV2BirthPayload(person, { method: 'vedic' });
      return {
        question,
        birth,
        ...(exact ? { referenceTime: flowRefIso } : {}),
      };
    }
    case 'human-design': {
      const birth = toV2BirthPayload(person, { method: 'human-design' });
      return {
        question,
        birth,
        ...(flowYear || options?.referenceTime ? { referenceTime: new Date(flowRefIso).toISOString() } : {}),
      };
    }
    case 'maya': {
      const astro = toV2BirthPayload(person, { method: 'astrolabe' });
      return {
        question,
        person1: {
          ...(astro.name ? { name: astro.name } : {}),
          year: astro.year,
          month: astro.month,
          day: astro.day,
        },
        ...(flowYear ? { targetDate: { year: flowYear, month: 6, day: 15 } } : {}),
      };
    }
    case 'suyao': {
      const astro = toV2BirthPayload(person, { method: 'astrolabe' });
      const withClock = hasExactBirthTime(person) || Boolean(person.timeReverseBirthRange);
      return {
        question,
        person1: {
          ...(astro.name ? { name: astro.name } : {}),
          year: astro.year,
          month: astro.month,
          day: astro.day,
          ...(withClock ? { hour: astro.hour, minute: astro.minute, second: astro.second } : {}),
          ...(astro.timeZoneId ? { timeZoneId: astro.timeZoneId } : {}),
          ...(astro.timezone !== undefined ? { timezone: astro.timezone } : {}),
        },
        ...(flowYear ? { targetDate: { year: flowYear, month: 6, day: 15 } }
          : options?.referenceTime ? { currentTime: refIso } : {}),
      };
    }
    case 'qizheng': {
      const birth = toV2BirthPayload(person, { method: 'qizheng' });
      return {
        question,
        birth,
        ...(exact && flowYear
          ? {
              gender: person.gender,
              flow: { kind: 'year', year: flowYear },
            }
          : {}),
      };
    }
    case 'bazhai': {
      const rawYear = Math.trunc(Number(person.year) || 1990);
      const rawMonth = Math.min(12, Math.max(1, Math.trunc(Number(person.month) || 1)));
      const rawDay = Math.min(31, Math.max(1, Math.trunc(Number(person.day) || 1)));
      const isLunar = (person.calendar ?? person.dateType) === 'lunar';
      const { year, month, day } = isLunar
        ? lunarToCivilDate(rawYear, rawMonth, rawDay, Boolean(person.isLeapMonth))
        : { year: rawYear, month: rawMonth, day: rawDay };
      const clock = resolveCaseBirthClock(person);
      const placeInfo = enrichPlaceCoordinates(person);
      return {
        question,
        person: {
          kind: 'birth',
          year,
          month,
          day,
          gender: person.gender,
          ...(clock.kind === 'exact'
            ? { clock: { hour: clock.hour, minute: clock.minute, second: clock.second } }
            : clock.kind === 'shichen'
              ? { clock }
              : {}),
          ...resolveCaseTimeZoneFields(person, placeInfo),
        },
        house: {
          kind: 'mountain',
          sitMountain,
        },
      };
    }
    case 'minglu': {
      const { latitude, longitude } = enrichPlaceCoordinates(person);
      const location = latitude !== undefined && longitude !== undefined
        ? { latitude, longitude, ...(person.birthPlace?.trim() ? { locationName: person.birthPlace.trim() } : {}) }
        : loadGlobalRules().hecan.missingLocationPolicy === 'default-beijing'
          ? { latitude: 39.9042, longitude: 116.4074, locationName: '默认参考地（北京估算）' }
          : undefined;
      if (exact && person.useTrueSolarTime && longitude === undefined && !location) {
        throw new Error('真太阳时需要出生地经度。');
      }
      const birth = toV2BirthPayload(person, { method: 'minglu' });
      return {
        question,
        birth,
        gender: person.gender,
        ...(exact ? { referenceTime: refIso } : {}),
        include: { all: true },
        ...(location ? { location } : {}),
      };
    }
  }
}

export type SyncYearsPreset = 'none' | 'next3' | 'next5' | 'around5' | 'next10';

export function resolveSyncYearsRange(
  preset: SyncYearsPreset,
  baseYear: number,
): { startYear: number; endYear: number } | null {
  if (preset === 'none') return null;
  const clampYear = (y: number) => Math.min(2100, Math.max(1900, Math.trunc(y)));
  let startYear = baseYear;
  let endYear = baseYear;
  if (preset === 'next3') {
    endYear = baseYear + 2;
  } else if (preset === 'next5') {
    endYear = baseYear + 4;
  } else if (preset === 'around5') {
    startYear = baseYear - 2;
    endYear = baseYear + 2;
  } else if (preset === 'next10') {
    endYear = baseYear + 9;
  }
  startYear = clampYear(startYear);
  endYear = clampYear(endYear);
  if (endYear < startYear) endYear = startYear;
  if (endYear - startYear > 9) endYear = startYear + 9;
  return { startYear, endYear };
}

export function inferCompatibilityFlowFromQuestion(
  question: string,
  baseYear = new Date().getFullYear(),
): { flowYear: number | null; syncYears: { startYear: number; endYear: number } | null } {
  const scope = inferFortuneScope(question, baseYear);
  const clampYear = (y: number) => Math.min(2100, Math.max(1900, Math.trunc(y)));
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

export function buildCompatibilityChartPayload(
  person1: PersonalCase,
  person2: PersonalCase,
  tabId: CompatibilityChartTabId,
  questionText?: string,
  options?: {
    relationship?: SynastryRelationship;
    flowYear?: number | null;
    referenceTime?: string;
    syncYears?: { startYear: number; endYear: number } | null;
  },
): Record<string, unknown> {
  const question = questionText?.trim() || '请合参双方命盘的契合度、相处模式与磨合建议。';
  const relationship = options?.relationship ?? 'general';
  const bothExact = hasExactBirthTime(person1) && hasExactBirthTime(person2);
  const inferred = inferCompatibilityFlowFromQuestion(question);
  const flowYear = options?.flowYear === undefined ? inferred.flowYear : options.flowYear;
  const flowRefIso = flowYear ? `${flowYear}-06-15T12:00:00+08:00` : (options?.referenceTime ?? wholeSecondIsoNow());
  const syncYears = options?.syncYears === undefined ? inferred.syncYears : options.syncYears;

  if (tabId === 'vedic') {
    // 与个人印占共用时辰代表时刻或正午估算，只有精确双盘才采用指定流年。
    return {
      question,
      birth: toV2BirthPayload(person1, { method: 'vedic' }),
      birth2: toV2BirthPayload(person2, { method: 'vedic' }),
      ...(bothExact ? { referenceTime: flowRefIso } : {}),
    };
  }

  if (tabId === 'suyao') {
    const a1 = toV2BirthPayload(person1, { method: 'astrolabe-synastry' });
    const a2 = toV2BirthPayload(person2, { method: 'astrolabe-synastry' });
    const c1 = hasExactBirthTime(person1) || Boolean(person1.timeReverseBirthRange);
    const c2 = hasExactBirthTime(person2) || Boolean(person2.timeReverseBirthRange);
    return {
      question,
      person1: {
        ...(a1.name ? { name: a1.name } : {}),
        year: a1.year,
        month: a1.month,
        day: a1.day,
        ...(c1 ? { hour: a1.hour, minute: a1.minute, second: a1.second } : {}),
        ...(a1.timeZoneId ? { timeZoneId: a1.timeZoneId } : {}),
        ...(a1.timezone !== undefined ? { timezone: a1.timezone } : {}),
      },
      person2: {
        ...(a2.name ? { name: a2.name } : {}),
        year: a2.year,
        month: a2.month,
        day: a2.day,
        ...(c2 ? { hour: a2.hour, minute: a2.minute, second: a2.second } : {}),
        ...(a2.timeZoneId ? { timeZoneId: a2.timeZoneId } : {}),
        ...(a2.timezone !== undefined ? { timezone: a2.timezone } : {}),
      },
      ...(flowYear ? { targetDate: { year: flowYear, month: 6, day: 15 } } : {}),
    };
  }

  if (tabId === 'human-design') {
    return {
      question,
      birth: toV2BirthPayload(person1, { method: 'human-design' }),
      birth2: toV2BirthPayload(person2, { method: 'human-design' }),
      ...(flowYear ? { referenceTime: new Date(flowRefIso).toISOString() } : {}),
    };
  }

  if (tabId === 'maya') {
    const a1 = toV2BirthPayload(person1, { method: 'astrolabe-synastry' });
    const a2 = toV2BirthPayload(person2, { method: 'astrolabe-synastry' });
    return {
      question,
      person1: {
        ...(a1.name ? { name: a1.name } : {}),
        year: a1.year,
        month: a1.month,
        day: a1.day,
      },
      person2: {
        ...(a2.name ? { name: a2.name } : {}),
        year: a2.year,
        month: a2.month,
        day: a2.day,
      },
      ...(flowYear ? { targetDate: { year: flowYear, month: 6, day: 15 } } : {}),
    };
  }

  if (tabId === 'astrolabe-synastry') {
    return {
      question,
      person1: toV2BirthPayload(person1, { method: 'astrolabe-synastry' }),
      person2: toV2BirthPayload(person2, { method: 'astrolabe-synastry' }),
      ...(bothExact && flowYear ? { referenceTime: flowRefIso } : {}),
      ...(bothExact && syncYears ? { syncYears } : {}),
    };
  }

  if (tabId === 'ziwei-synastry') {
    return {
      question,
      person1: {
        name: person1.name || '命主一',
        gender: person1.gender,
        birth: toV2BirthPayload(person1, { method: 'ziwei-synastry' }),
      },
      person2: {
        name: person2.name || '命主二',
        gender: person2.gender,
        birth: toV2BirthPayload(person2, { method: 'ziwei-synastry' }),
      },
      relationship,
      ...(bothExact ? { referenceTime: flowRefIso } : {}),
      ...(bothExact && syncYears ? { syncYears } : {}),
    };
  }

  const b1 = toV2BirthPayload(person1, { method: 'bazi-synastry' });
  const b2 = toV2BirthPayload(person2, { method: 'bazi-synastry' });
  const canBaziFortune =
    bothExact &&
    Boolean(person1.gender) &&
    Boolean(person2.gender);
  return {
    question,
    person1: {
      ...b1,
      name: person1.name || '命主一',
      gender: person1.gender,
    },
    person2: {
      ...b2,
      name: person2.name || '命主二',
      gender: person2.gender,
    },
    relationship,
    ...(canBaziFortune
      ? {
          referenceTime: flowRefIso,
          ...(syncYears ? { syncYears } : {}),
        }
      : {}),
  };
}
