import { loadGlobalRules } from '../web-settings';
import { resolveCaseBirthClock, resolveCaseCoordinateAccuracy } from './case-birth';
import { enrichPlaceCoordinates, type PersonalCase } from './cases-store';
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
  const hasDate =
    Boolean(String(person.year ?? '').trim()) &&
    Boolean(String(person.month ?? '').trim()) &&
    Boolean(String(person.day ?? '').trim());
  const clock = resolveCaseBirthClock(person);
  const hasReverseRange = Boolean(person.timeReverseBirthRange) || person.birthTimeKind === 'candidate-midpoint';
  const hasExactTime = clock.kind === 'exact' && !person.reverseSource && !hasReverseRange;
  const hasShichen = clock.kind === 'shichen';
  const hasAnyTime = clock.kind !== 'unknown';
  const enriched = enrichPlaceCoordinates(person);
  const coordinateAccuracy = resolveCaseCoordinateAccuracy(person, enriched);
  const hasBirthPlace = coordinateAccuracy !== undefined;
  return {
    hasDate,
    hasExactTime,
    hasShichen,
    hasReverseRange,
    hasAnyTime,
    hasBirthPlace,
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

function formatMissingItems(missing: ReadonlyArray<'time' | 'exactTime' | 'birthPlace'>): string {
  const parts: string[] = [];
  if (missing.includes('time')) parts.push('出生时间');
  else if (missing.includes('exactTime')) parts.push('精准时分');
  if (missing.includes('birthPlace')) parts.push('出生地');
  return parts.join('与');
}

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
  const missing: Array<'time' | 'exactTime' | 'birthPlace'> = [];

  switch (method) {
    case 'maya':
      return { status: 'precise', missing: [], bannerText: null };

    case 'suyao':
      if (!info.hasAnyTime) {
        return {
          status: 'estimated',
          missing: ['time'],
          bannerText: '未填出生时间：农历本命宿不受影响，天文恒星对照宿暂按正午 12:00 估算。',
        };
      }
      if (!info.hasExactTime) {
        return {
          status: 'estimated',
          missing: ['exactTime'],
          bannerText: '未填精准时分：农历本命宿不受影响，天文恒星对照宿暂按正午 12:00 估算。',
        };
      }
      return { status: 'precise', missing: [], bannerText: null };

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
        if (enrichPlaceCoordinates(person).longitude !== undefined) {
          return { status: 'precise', missing: [], bannerText: null };
        }
        if (loadGlobalRules().hecan.missingLocationPolicy === 'skip-coord-systems') {
          return { status: 'limited', missing: ['birthPlace'], bannerText: '真太阳时需要出生地经度。' };
        }
      }
      if (person?.useTrueSolarTime && !info.hasBirthPlace) {
        return {
          status: 'estimated',
          missing: ['birthPlace'],
          bannerText: '已勾选真太阳时但未填出生地，暂按北京经度排盘，补齐出生地更精准。',
        };
      }
      return { status: 'precise', missing: [], bannerText: null };

    case 'qimen-lifetime':
      if (!info.hasAnyTime) {
        return {
          status: 'estimated',
          missing: ['time'],
          bannerText: '未填出生时间，奇门终身局暂按正午 12:00 估算，补齐时间可得本命局。',
        };
      }
      if (!info.hasExactTime) {
        return {
          status: 'estimated',
          missing: ['exactTime'],
          bannerText: '当前为大致时辰，奇门终身局按时辰代表时刻估算，补齐精准时分可防交界漂移。',
        };
      }
      return { status: 'precise', missing: [], bannerText: null };

    case 'human-design':
      if (!info.hasAnyTime) missing.push('time');
      else if (!info.hasExactTime) missing.push('exactTime');
      if (missing.length > 0) {
        return {
          status: 'estimated',
          missing,
          bannerText: `未填${formatMissingItems(missing)}，人类图设计时间与闸门爻线暂按${info.hasShichen ? '时辰中点' : '正午 12:00'}估算。`,
        };
      }
      return { status: 'precise', missing: [], bannerText: null };

    case 'astrolabe':
    case 'qizheng':
    case 'vedic':
    default:
      if (!info.hasAnyTime) missing.push('time');
      else if (!info.hasExactTime) missing.push('exactTime');
      if (!info.hasBirthPlace) missing.push('birthPlace');
      if (missing.length > 0) {
        return {
          status: 'estimated',
          missing,
          bannerText: `未填${formatMissingItems(missing)}，上升点与十二宫位暂按${info.hasAnyTime ? '默认经纬度' : '12:00 / 北京'}估算。`,
        };
      }
      return { status: 'precise', missing: [], bannerText: null };
  }
}

export function summarizeAllPersonalReadiness(
  person: Partial<PersonalCase> | null | undefined,
): ReadinessSummary {
  const info = inspectPersonBirthCompleteness(person);
  if (info.hasReverseRange) return {
    preciseLabels: ['玛雅历'],
    estimatedLabels: ['八字（候选区间）', '其余需时分的盘面（区间中点）'],
    summaryText: '出生时间来自逆推候选区间，单点盘面按区间中点估算。',
  };
  if (info.hasExactTime && info.hasBirthPlace) {
    return {
      preciseLabels: ['全部 10 项个人排盘'],
      estimatedLabels: [],
      summaryText: '资料完整：八字、紫微、星盘、七政、印占、宿曜、人类图、玛雅、奇门与合参均可精确排盘。',
    };
  }
  if (info.hasAnyTime && !info.hasBirthPlace) {
    return {
      preciseLabels: ['八字', '紫微', '宿曜', '玛雅'],
      estimatedLabels: ['星盘/七政/印占（缺出生地暂按北京估算上升宫）'],
      summaryText: '已填出生时间：八字、紫微、宿曜、玛雅精准可用；补填「出生地」可解锁星盘/印占/七政精确宫位。',
    };
  }
  if (!info.hasAnyTime && info.hasBirthPlace) {
    return {
      preciseLabels: ['玛雅', '宿曜农历'],
      estimatedLabels: ['八字（三柱分支）', '星盘/印占/人类图（暂按正午估算）'],
      summaryText: '仅填生日与出生地：玛雅、宿曜可直接精准看；补填「出生时间」可解锁八字/紫微/星盘/人类图完整盘面。',
    };
  }
  return {
    preciseLabels: ['玛雅历', '宿曜农历'],
    estimatedLabels: ['八字（三柱分支）', '星盘/印占/人类图（按正午估算）'],
    summaryText: '当前仅填公/农历生日：玛雅与宿曜农历可直接出盘，其余体系将自动兼容按三柱/正午估算（排盘页可随时补齐）。',
  };
}

export function evaluateCompatMethodReadiness(
  person1: Partial<PersonalCase> | null | undefined,
  person2: Partial<PersonalCase> | null | undefined,
  method: CompatibilityChartTabId | 'overview',
): MethodReadinessResult {
  const p1 = inspectPersonBirthCompleteness(person1);
  const p2 = inspectPersonBirthCompleteness(person2);

  if (method === 'maya') {
    return { status: 'precise', missing: [], bannerText: null };
  }
  if (p1.hasReverseRange || p2.hasReverseRange) {
    const missing: MethodReadinessResult['missing'] = [p1.hasAnyTime && p2.hasAnyTime ? 'exactTime' : 'time'];
    if ((method === 'overview' || method === 'vedic' || method === 'astrolabe-synastry') &&
        (!p1.hasBirthPlace || !p2.hasBirthPlace)) missing.push('birthPlace');
    return {
      status: 'estimated', missing,
      bannerText: '逆推候选按区间中点估算，合盘可能随实际出生时间变化。' +
        (missing.includes('time') ? '另一方缺出生时间。' : '') +
        (missing.includes('birthPlace') ? '缺失的出生地暂用默认坐标。' : ''),
    };
  }
  if (method === 'suyao') {
    if (!p1.hasAnyTime || !p2.hasAnyTime) {
      return {
        status: 'estimated',
        missing: ['time'],
        bannerText: '一方或双方未填出生时间：农历三九关系不受影响，天文恒星对照暂按正午估算。',
      };
    }
    if (!p1.hasExactTime || !p2.hasExactTime) {
      return {
        status: 'estimated',
        missing: ['exactTime'],
        bannerText: '一方或双方未填精准时分：农历三九关系不受影响，天文恒星对照暂按正午估算。',
      };
    }
    return { status: 'precise', missing: [], bannerText: null };
  }
  if (method === 'bazi-synastry' || method === 'ziwei-synastry') {
    if (!p1.hasAnyTime || !p2.hasAnyTime) {
      return {
        status: 'limited',
        missing: ['time'],
        bannerText: '一方或双方未填出生时间：当前按未知时辰分支兼容比对，补齐双方时辰可解锁精确宫位与流年同步。',
      };
    }
    return { status: 'precise', missing: [], bannerText: null };
  }
  if (method === 'human-design') {
    if (!p1.hasExactTime || !p2.hasExactTime) {
      return {
        status: 'estimated',
        missing: !p1.hasAnyTime || !p2.hasAnyTime ? ['time'] : ['exactTime'],
        bannerText: '一方或双方未填精准时分，人类图合图暂按正午或时辰中点估算设计时间与通道。',
      };
    }
    return { status: 'precise', missing: [], bannerText: null };
  }
  if (method === 'astrolabe-synastry' || method === 'vedic') {
    const missing: Array<'time' | 'exactTime' | 'birthPlace'> = [];
    if (!p1.hasAnyTime || !p2.hasAnyTime) missing.push('time');
    else if (!p1.hasExactTime || !p2.hasExactTime) missing.push('exactTime');
    if (!p1.hasBirthPlace || !p2.hasBirthPlace) missing.push('birthPlace');
    if (missing.length > 0) {
      return {
        status: 'estimated',
        missing,
        bannerText: method === 'vedic'
          ? `一方或双方尚缺${formatMissingItems(missing)}，印占将用时辰中点或正午估算所缺时分，并用北京坐标估算所缺地点。月宿、八部合婚分值与火星煞可能随资料补齐而变化。`
          : `双方尚缺${formatMissingItems(missing)}，星盘比较盘、组合盘与时空盘宫位暂按默认参数估算。`,
      };
    }
    return { status: 'precise', missing: [], bannerText: null };
  }

  // overview
  const missingBoth: MethodReadinessResult['missing'] = [];
  if (!p1.hasAnyTime || !p2.hasAnyTime) missingBoth.push('time');
  else if (!p1.hasExactTime || !p2.hasExactTime) missingBoth.push('exactTime');
  if (!p1.hasBirthPlace || !p2.hasBirthPlace) missingBoth.push('birthPlace');
  if (missingBoth.length > 0) {
    return {
      status: 'estimated',
      missing: missingBoth,
      bannerText: `缺${formatMissingItems(missingBoth)}，部分体系采用估算。`,
    };
  }
  return { status: 'precise', missing: [], bannerText: null };
}

export function summarizeAllCompatReadiness(
  person1: Partial<PersonalCase> | null | undefined,
  person2: Partial<PersonalCase> | null | undefined,
): ReadinessSummary {
  const p1 = inspectPersonBirthCompleteness(person1);
  const p2 = inspectPersonBirthCompleteness(person2);
  if (p1.hasExactTime && p2.hasExactTime && p1.hasBirthPlace && p2.hasBirthPlace) {
    return {
      preciseLabels: ['全部 7 大合盘体系'],
      estimatedLabels: [],
      summaryText: '双方资料完整：八字、紫微、西洋星盘（比较/组合/时空/双马）、印占、宿曜、玛雅与人类图合图均可精准出盘。',
    };
  }
  if (p1.hasReverseRange || p2.hasReverseRange) return {
    preciseLabels: ['玛雅历与宿曜农历关系'],
    estimatedLabels: ['需时分的合盘（候选区间中点）'],
    summaryText: '一方或双方出生时间来自逆推候选区间，需时分的合盘按区间中点估算。',
  };
  if (p1.hasAnyTime && p2.hasAnyTime) {
    return {
      preciseLabels: ['八字合盘', '紫微合盘', '宿曜关系', '玛雅合盘'],
      estimatedLabels: ['星盘合盘/印占/人类图（缺少精准时分或出生地时按默认估算）'],
      summaryText: '双方已填时辰：八字、紫微、宿曜、玛雅精准可用；补填双方精准时分与出生地可精确计算西洋星盘、印占与人类图合图。',
    };
  }
  return {
    preciseLabels: ['玛雅合盘', '宿曜农历'],
    estimatedLabels: ['八字/紫微（分支兼容）', '星盘/印占/人类图（正午估算）'],
    summaryText: '当前缺少一方或双方出生时间：玛雅合盘与宿曜直接精准可用，其余体系自动兼容兼容分支/正午估算。',
  };
}
