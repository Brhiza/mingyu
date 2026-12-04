import { lunarToCivilDate } from '../../systems/birth-time';
import { mountains } from '../../systems/compass';
import type { SynastryRelationship } from '../../systems/focus-presets';
import { inferFortuneScope } from '../../router-model/fortune-scope';
import { loadGlobalRules } from '../web-settings';
import { hasExactBirthTime, readCaseBirthDate, resolveCaseBirthClock, resolveCaseTimeZoneFields, toV2BirthPayload } from './case-birth';
import { enrichPlaceCoordinates, timeReverseRangePayload, type PersonalCase } from './history-codec';
import type { CompatibilityChartTabId, PersonalChartTabId } from './chart-tabs';

export {
  COMPATIBILITY_CHART_TABS, DIVINATION_FORM_METHODS, PERSONAL_CHART_TABS,
  isCompatibilityChartMethod, isDivinationFormMethod, isPersonalChartMethod,
  type CompatibilityChartTabId, type DivinationFormMethod, type PersonalChartTabId,
} from './chart-tabs';

function chartReferenceTime(year?: number | null, referenceTime?: string): string {
  return year ? `${year}-06-15T12:00:00+08:00` :
    referenceTime ?? new Date(Math.floor(Date.now() / 1000) * 1000).toISOString().replace('.000Z', 'Z');
}

function toIsoBeijingRangeEndpoint(value: string): string {
  const trimmed = value.trim();
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(trimmed);
  return match ? `${match[1]}T${match[2]}+08:00` : trimmed;
}

type CalendarChartMethod = 'maya' | 'suyao';

function calendarChartPerson(
  person: PersonalCase,
  chart: CalendarChartMethod,
  method: 'astrolabe' | 'astrolabe-synastry',
  withClock: boolean,
) {
  const birth = toV2BirthPayload(person, { method });
  const { name, year, month, day, hour, minute, second, timeZoneId, timezone } = birth;
  const date = { ...(name ? { name } : {}), year, month, day };
  if (chart === 'maya') return date;
  return {
    ...date,
    ...(withClock || person.timeReverseBirthRange ? { hour, minute, second } : {}),
    ...(timeZoneId ? { timeZoneId } : {}),
    ...(timezone !== undefined ? { timezone } : {}),
  };
}

function midyearDate(year: number) {
  return { year, month: 6, day: 15 };
}

export { hasExactBirthTime } from './case-birth';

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
  const refIso = chartReferenceTime(null, options?.referenceTime);
  const flowYear = Number.isInteger(options?.flowYear) ? options?.flowYear : null;
  const flowRefIso = chartReferenceTime(flowYear, refIso);
  const gender = person.gender;
  const reference = exact ? { referenceTime: flowRefIso } : {};
  switch (tabId) {
    case 'bazi': {
      const { timeReverseBirthRange, reverseSource } = person;
      if (timeReverseBirthRange) return { question, birthRange: timeReverseRangePayload(timeReverseBirthRange), gender };
      if (reverseSource) {
        const { intervalStart, intervalEnd, pillars } = reverseSource;
        return { question, birthRange: {
          start: toIsoBeijingRangeEndpoint(intervalStart), end: toIsoBeijingRangeEndpoint(intervalEnd), timezone: 8, pillars,
        }, gender };
      }
      const birth = toV2BirthPayload(person, { method: tabId });
      const timing = birth.clock.kind === 'exact' ? { referenceTime: flowRefIso, ...(flowYear ? { timelineYear: flowYear } : {}) } : {};
      return { question, birth, gender, ...timing };
    }
    case 'ziwei':
    case 'bazi-ziwei':
    case 'vedic':
      return { question, birth: toV2BirthPayload(person, { method: tabId }), ...(tabId === 'vedic' ? {} : { gender }), ...reference };
    case 'qimen-lifetime':
      return { question, birth: toV2BirthPayload(person, { method: tabId }), gender, stagePolicy: { model: 'decadalGanzhi' } };
    case 'astrolabe': {
      const flow = {
        reference: { kind: 'year', year: flowYear },
        techniques: ['transit', 'solar-return', 'secondary', 'solar-arc', 'firdaria', 'profection', 'zodiacal-releasing'],
      };
      return { question, birth: toV2BirthPayload(person, { method: tabId }), ...(exact && flowYear ? { flow } : {}) };
    }
    case 'human-design':
      return {
        question, birth: toV2BirthPayload(person, { method: tabId }),
        ...(flowYear || options?.referenceTime ? { referenceTime: new Date(flowRefIso).toISOString() } : {}),
      };
    case 'maya':
    case 'suyao':
      return {
        question, person1: calendarChartPerson(person, tabId, 'astrolabe', exact),
        ...(flowYear ? { targetDate: midyearDate(flowYear) } :
          tabId === 'suyao' && options?.referenceTime ? { currentTime: refIso } : {}),
      };
    case 'qizheng':
      return {
        question, birth: toV2BirthPayload(person, { method: tabId }),
        ...(exact && flowYear ? { gender, flow: { kind: 'year', year: flowYear } } : {}),
      };
    case 'bazhai': {
      const configuredMountain = options?.bazhaiSitMountain;
      const sitMountain = configuredMountain && mountains.includes(configuredMountain) ? configuredMountain : '子';
      const date = readCaseBirthDate(person);
      const isLunar = (person.calendar ?? person.dateType) === 'lunar';
      const civil = isLunar ? lunarToCivilDate(date.year, date.month, date.day, Boolean(person.isLeapMonth)) : date;
      const clock = resolveCaseBirthClock(person);
      const placeInfo = enrichPlaceCoordinates(person);
      return {
        question,
        person: {
          kind: 'birth', ...civil, gender,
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
      return {
        question, birth: toV2BirthPayload(person, { method: tabId }), gender,
        ...(exact ? { referenceTime: refIso } : {}), include: { all: true }, ...(location ? { location } : {}),
      };
    }
  }
}

export type SyncYearsPreset = 'none' | 'next3' | 'next5' | 'around5' | 'next10';

const SYNC_YEAR_OFFSETS = {
  next3: [0, 2],
  next5: [0, 4],
  around5: [-2, 2],
  next10: [0, 9],
} satisfies Record<Exclude<SyncYearsPreset, 'none'>, readonly [number, number]>;

function clampYear(year: number): number {
  return Math.min(2100, Math.max(1900, Math.trunc(year)));
}

export function resolveSyncYearsRange(
  preset: SyncYearsPreset,
  baseYear: number,
): { startYear: number; endYear: number } | null {
  if (preset === 'none') return null;
  const [startOffset, endOffset] = SYNC_YEAR_OFFSETS[preset] ?? [0, 0];
  const startYear = clampYear(baseYear + startOffset);
  const endYear = clampYear(baseYear + endOffset);
  return { startYear, endYear };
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
  const flowRefIso = chartReferenceTime(flowYear, options?.referenceTime);
  const syncYears = options?.syncYears === undefined ? inferred.syncYears : options.syncYears;

  const pair = [person1, person2] as const;
  if (tabId === 'vedic' || tabId === 'human-design') {
    const [birth, birth2] = pair.map((person) => toV2BirthPayload(person, { method: tabId }));
    const referenceTime = tabId === 'human-design'
      ? flowYear ? new Date(flowRefIso).toISOString() : undefined
      : bothExact ? flowRefIso : undefined;
    return { question, birth, birth2, ...(referenceTime !== undefined && { referenceTime }) };
  }
  if (tabId === 'maya' || tabId === 'suyao') {
    const [left, right] = pair.map((person) =>
      calendarChartPerson(person, tabId, 'astrolabe-synastry', tabId === 'suyao' && hasExactBirthTime(person)));
    return { question, person1: left, person2: right, ...(flowYear && { targetDate: midyearDate(flowYear) }) };
  }
  if (tabId === 'astrolabe-synastry') {
    const [left, right] = pair.map((person) => toV2BirthPayload(person, { method: tabId }));
    return {
      question, person1: left, person2: right,
      ...(bothExact && flowYear && { referenceTime: flowRefIso }),
      ...(bothExact && syncYears && { syncYears }),
    };
  }
  const isZiwei = tabId === 'ziwei-synastry';
  const [left, right] = pair.map((person, index) => {
    const birth = toV2BirthPayload(person, { method: isZiwei ? 'ziwei-synastry' : 'bazi-synastry' });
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
}
