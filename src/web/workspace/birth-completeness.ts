import birthReadinessNotes from './birth-readiness-notes.json';
import { loadGlobalRules } from '../web-settings';
import { hasExactBirthTime, resolveCaseBirthClock, resolveCaseCoordinateAccuracy } from './case-birth';
import { enrichPlaceCoordinates, type PersonalCase } from './history-codec';
import type { CompatibilityChartTabId, PersonalChartTabId } from './chart-tabs';

export interface PersonBirthCompleteness {
  hasDate: boolean;
  hasExactTime: boolean;
  hasShichen: boolean;
  hasReverseRange?: boolean;
  hasAnyTime: boolean;
  hasBirthPlace: boolean;
  coordinateAccuracy?: ReturnType<typeof resolveCaseCoordinateAccuracy>;
  usesTrueSolarTime?: boolean;
}

export interface MethodReadinessResult {
  status: 'precise' | 'estimated' | 'limited';
  missing: Array<'time' | 'exactTime' | 'birthPlace'>;
  bannerText: string | null;
}

export interface ReadinessSummary {
  preciseLabels: string[];
  estimatedLabels: string[];
  summaryText: string;
}

export function inspectPersonBirthCompleteness(
  person: Partial<PersonalCase> | null | undefined,
): PersonBirthCompleteness {
  if (!person) {
    return {
      hasDate: false,
      hasExactTime: false,
      hasShichen: false,
      hasAnyTime: false,
      hasBirthPlace: false,
    };
  }
  const hasDate = [person.year, person.month, person.day].every((part) => Boolean(String(part ?? '').trim()));
  const clock = resolveCaseBirthClock(person);
  const hasReverseRange = Boolean(person.timeReverseBirthRange) || person.birthTimeKind === 'candidate-midpoint';
  const hasExactTime = hasExactBirthTime(person);
  const coordinateAccuracy = resolveCaseCoordinateAccuracy(person);
  return {
    hasDate,
    hasExactTime,
    hasShichen: clock.kind === 'shichen',
    hasReverseRange,
    hasAnyTime: clock.kind !== 'unknown',
    hasBirthPlace: coordinateAccuracy !== undefined,
    coordinateAccuracy,
    usesTrueSolarTime: clock.kind === 'exact' && person.useTrueSolarTime,
  };
}

export function formatCompatPrecisionNote(
  p1: PersonBirthCompleteness,
  p2: PersonBirthCompleteness,
  method: CompatibilityChartTabId,
): string | null {
  if (method === 'maya') return null;
  const timeEstimate = !p1.hasExactTime || !p2.hasExactTime;
  const needsCoordinates = method === 'vedic' || method === 'astrolabe-synastry';
  const locationEstimate = method !== 'suyao' && [p1, p2].some((person) =>
    (needsCoordinates || person.usesTrueSolarTime) && person.coordinateAccuracy !== 'user-provided');
  if (!timeEstimate && !locationEstimate) return null;

  if (method === 'suyao') return '恒星宿按正午估算';
  const time = timeEstimate ? (p1.hasAnyTime && p2.hasAnyTime ? '按时辰估算' : '缺出生时间') : '';
  const place = locationEstimate ? '地点为估算' : '';
  const impact = method === 'vedic' ? '宫位与合婚分数可能变化'
    : method === 'bazi-synastry' ? '时柱可能变化'
      : method === 'human-design' ? '通道可能变化' : '宫位可能变化';
  return [time, place, impact].filter(Boolean).join('，');
}

type MissingBirthField = MethodReadinessResult['missing'][number];
const missingLabels: Record<MissingBirthField, string> = {
  time: '出生时间', exactTime: '精准时分', birthPlace: '出生地',
};

function preciseReadiness(): MethodReadinessResult {
  return { status: 'precise', missing: [], bannerText: null };
}

function missingClock(...people: PersonBirthCompleteness[]): 'time' | 'exactTime' | undefined {
  if (people.some((person) => !person.hasAnyTime)) return 'time';
  if (people.some((person) => !person.hasExactTime)) return 'exactTime';
}

function estimatedReadiness(
  missing: MissingBirthField[],
  banner: string | ((items: string) => string),
): MethodReadinessResult {
  if (!missing.length) return preciseReadiness();
  return { status: 'estimated', missing, bannerText: typeof banner === 'string' ? banner : banner(missing.map((field) => missingLabels[field]).join('与')) };
}

const PERSONAL_CLOCK_NOTES = birthReadinessNotes.clock;

export function evaluatePersonalMethodReadiness(
  person: Partial<PersonalCase> | null | undefined,
  method: PersonalChartTabId,
): MethodReadinessResult {
  const info = inspectPersonBirthCompleteness(person);
  if (info.hasReverseRange && method !== 'maya') {
    const timeNote = method === 'bazi'
      ? '八字按逆推候选区间排盘。'
      : method === 'minglu'
        ? '八字保留逆推候选区间，其余需要时分的章节按区间中点估算。'
        : '当前按逆推候选区间中点估算，盘面可能随实际出生时刻变化。';
    const needsPlace = (!info.hasBirthPlace && ['astrolabe', 'qizheng', 'vedic'].includes(method));
    return {
      status: 'estimated',
      missing: needsPlace ? ['exactTime', 'birthPlace'] : ['exactTime'],
      bannerText: needsPlace ? `${timeNote} 出生地点暂用默认坐标。` : timeNote,
    };
  }
  const clock = missingClock(info);
  const missing: MissingBirthField[] = clock ? [clock] : [];

  switch (method) {
    case 'maya':
      return preciseReadiness();

    case 'suyao':
    case 'qimen-lifetime':
      return clock ? estimatedReadiness(missing, PERSONAL_CLOCK_NOTES[method][clock]) : preciseReadiness();

    case 'bazi':
    case 'ziwei':
    case 'bazi-ziwei':
    case 'minglu':
      if (!info.hasAnyTime) {
        return {
          status: 'limited',
          missing: ['time'],
          bannerText:
            method === 'ziwei'
              ? '未填出生时间：紫微命宫暂按未知时辰分支兼容展示，补齐时辰可得定盘结果。'
              : '未填出生时间：八字暂按前三柱未知时辰分支兼容展示，补齐时辰可得完整命盘。',
        };
      }
      if (method === 'minglu' && person?.useTrueSolarTime && info.hasExactTime) {
        if (enrichPlaceCoordinates(person).longitude !== undefined) return preciseReadiness();
        if (loadGlobalRules().hecan.missingLocationPolicy === 'skip-coord-systems') {
          return { status: 'limited', missing: ['birthPlace'], bannerText: '真太阳时需要出生地经度。' };
        }
      }
      if (person?.useTrueSolarTime && !info.hasBirthPlace) {
        return estimatedReadiness(['birthPlace'], '已勾选真太阳时但未填出生地，暂按北京经度排盘，补齐出生地更精准。');
      }
      return preciseReadiness();

    case 'human-design':
      return estimatedReadiness(missing, (items) =>
        `未填${items}，人类图设计时间与闸门爻线暂按${info.hasShichen ? '时辰中点' : '正午 12:00'}估算。`);

    default:
      if (!info.hasBirthPlace) missing.push('birthPlace');
      return estimatedReadiness(missing, (items) =>
        `未填${items}，上升点与十二宫位暂按${info.hasAnyTime ? '默认经纬度' : '12:00 / 北京'}估算。`);
  }
}

function copyReadinessSummary({ preciseLabels, estimatedLabels, summaryText }: ReadinessSummary): ReadinessSummary {
  return { preciseLabels: [...preciseLabels], estimatedLabels: [...estimatedLabels], summaryText };
}

export function summarizeAllPersonalReadiness(
  person: Partial<PersonalCase> | null | undefined,
): ReadinessSummary {
  const { hasReverseRange, hasExactTime, hasBirthPlace, hasAnyTime } = inspectPersonBirthCompleteness(person);
  const notes = birthReadinessNotes.personal;
  if (hasReverseRange) return copyReadinessSummary(notes.reverse);
  if (hasExactTime && hasBirthPlace) return copyReadinessSummary(notes.complete);
  if (hasAnyTime && !hasBirthPlace) return copyReadinessSummary(notes.timeOnly);
  return copyReadinessSummary(!hasAnyTime && hasBirthPlace ? notes.placeOnly : notes.dateOnly);
}

export function evaluateCompatMethodReadiness(
  person1: Partial<PersonalCase> | null | undefined,
  person2: Partial<PersonalCase> | null | undefined,
  method: CompatibilityChartTabId | 'overview',
): MethodReadinessResult {
  const p1 = inspectPersonBirthCompleteness(person1);
  const p2 = inspectPersonBirthCompleteness(person2);

  if (method === 'maya') return preciseReadiness();
  const clock = missingClock(p1, p2);
  const missing: MissingBirthField[] = clock ? [clock] : [];
  const needsCoordinates = method === 'overview' || method === 'vedic' || method === 'astrolabe-synastry';
  const missingPlace = !p1.hasBirthPlace || !p2.hasBirthPlace;

  if (p1.hasReverseRange || p2.hasReverseRange) {
    if (!clock) missing.push('exactTime');
    if (needsCoordinates && missingPlace) missing.push('birthPlace');
    return estimatedReadiness(missing, '逆推候选按区间中点估算，合盘可能随实际出生时间变化。' +
      (clock === 'time' ? '另一方缺出生时间。' : '') +
      (missing.includes('birthPlace') ? '缺失的出生地暂用默认坐标。' : ''));
  }
  if (method === 'suyao') {
    return estimatedReadiness(missing, (field) => `一方或双方未填${field}：农历三九关系不受影响，天文恒星对照暂按正午估算。`);
  }
  if (method === 'bazi-synastry' || method === 'ziwei-synastry') {
    return clock === 'time' ? {
      status: 'limited',
      missing,
      bannerText: '一方或双方未填出生时间：当前按未知时辰分支兼容比对，补齐双方时辰可解锁精确宫位与流年同步。',
    } : preciseReadiness();
  }
  if (method === 'human-design') {
    return estimatedReadiness(missing, '一方或双方未填精准时分，人类图合图暂按正午或时辰中点估算设计时间与通道。');
  }
  if (missingPlace) missing.push('birthPlace');
  return estimatedReadiness(missing, (items) => {
    switch (method) {
      case 'vedic':
        return `一方或双方尚缺${items}，印占将用时辰中点或正午估算所缺时分，并用北京坐标估算所缺地点。月宿、八部合婚分值与火星煞可能随资料补齐而变化。`;
      case 'astrolabe-synastry':
        return `双方尚缺${items}，星盘比较盘、组合盘与时空盘宫位暂按默认参数估算。`;
      default:
        return `缺${items}，部分体系采用估算。`;
    }
  });
}

export function summarizeAllCompatReadiness(
  person1: Partial<PersonalCase> | null | undefined,
  person2: Partial<PersonalCase> | null | undefined,
): ReadinessSummary {
  const people = [person1, person2].map(inspectPersonBirthCompleteness);
  const notes = birthReadinessNotes.compatibility;
  if (people.every(({ hasExactTime, hasBirthPlace }) => hasExactTime && hasBirthPlace)) return copyReadinessSummary(notes.complete);
  if (people.some(({ hasReverseRange }) => hasReverseRange)) return copyReadinessSummary(notes.reverse);
  return copyReadinessSummary(people.every(({ hasAnyTime }) => hasAnyTime) ? notes.timeOnly : notes.dateOnly);
}
