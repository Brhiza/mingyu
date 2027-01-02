import type {
  AstrolabeAdvancedOptions,
  DailyRangeOption,
  PersonalPayloadOptions,
  QimenLifetimeAdvancedOptions,
  QimenLifetimeTopicId,
  QimenStageAnchorRule,
  QimenStageAgeSystem,
  QimenStageModel,
} from '../../../web/workspace/case-payload-helpers';

export type DailyRangeMode = 'none' | 'week' | 'month' | 'custom';

export interface ResultAdvancedOptions {
  dailyRangeMode: DailyRangeMode;
  dailyStartDate: string;
  dailyEndDate: string;
  astroIncludeAcg: boolean;
  astroUseSolarReturnLocation: boolean;
  astroSrLat: number;
  astroSrLon: number;
  astroSrPlaceName: string;
  astroUsePeriodScan: boolean;
  astroPeriodStartDate: string;
  astroPeriodEndDate: string;
  qizhengPeriodEvents: boolean;
  qimenStageModel: '' | QimenStageModel;
  qimenAnchorRule: '' | QimenStageAnchorRule;
  qimenAgeSystem: '' | QimenStageAgeSystem;
  qimenTopics: QimenLifetimeTopicId[];
  qimenUsePeriodRange: boolean;
  qimenPeriodStartDate: string;
  qimenPeriodEndDate: string;
}

function formatLocalDate(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function createDefaultResultAdvancedOptions(): ResultAdvancedOptions {
  const now = new Date();
  const year = now.getFullYear();
  const today = formatLocalDate(now);
  const weekEnd = formatLocalDate(new Date(year, now.getMonth(), now.getDate() + 6));
  return {
    dailyRangeMode: 'none',
    dailyStartDate: today,
    dailyEndDate: weekEnd,
    astroIncludeAcg: false,
    astroUseSolarReturnLocation: false,
    astroSrLat: 39.9042,
    astroSrLon: 116.4074,
    astroSrPlaceName: '北京市',
    astroUsePeriodScan: false,
    astroPeriodStartDate: `${year}-01-01`,
    astroPeriodEndDate: `${year}-02-01`,
    qizhengPeriodEvents: false,
    qimenStageModel: '',
    qimenAnchorRule: '',
    qimenAgeSystem: '',
    qimenTopics: [],
    qimenUsePeriodRange: false,
    qimenPeriodStartDate: `${year}-01-01`,
    qimenPeriodEndDate: `${year}-12-31`,
  };
}

function clampDateRange(start: string, end: string, maxDays: number): { startDate: string; endDate: string } {
  const safeStart = /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : formatLocalDate();
  const rawEnd = /^\d{4}-\d{2}-\d{2}$/.test(end) && end >= safeStart ? end : safeStart;
  const startMs = Date.parse(`${safeStart}T00:00:00Z`);
  const endMs = Date.parse(`${rawEnd}T00:00:00Z`);
  const days = Math.round((endMs - startMs) / 86_400_000) + 1;
  if (days <= maxDays) return { startDate: safeStart, endDate: rawEnd };
  const clamped = new Date(startMs + (maxDays - 1) * 86_400_000).toISOString().slice(0, 10);
  return { startDate: safeStart, endDate: clamped };
}

export function buildPersonalAdvancedPayloadOptions(
  method: string,
  opts: ResultAdvancedOptions,
): Pick<PersonalPayloadOptions, 'dailyRange' | 'astrolabeOptions' | 'qizhengPeriodEvents' | 'qimenLifetimeOptions'> {
  if (method === 'bazi' || method === 'ziwei') {
    let dailyRange: DailyRangeOption | undefined;
    if (opts.dailyRangeMode === 'week') {
      dailyRange = { preset: 'week', ...(opts.dailyStartDate ? { anchorDate: opts.dailyStartDate } : {}) };
    } else if (opts.dailyRangeMode === 'month') {
      const m = /^(\d{4})-(\d{2})/.exec(opts.dailyStartDate);
      dailyRange = m
        ? { preset: 'month', year: Math.min(2100, Math.max(1900, Number(m[1]))), month: Number(m[2]) }
        : { preset: 'month' };
    } else if (opts.dailyRangeMode === 'custom') {
      dailyRange = clampDateRange(opts.dailyStartDate, opts.dailyEndDate, 31);
    }
    return dailyRange ? { dailyRange } : {};
  }

  if (method === 'astrolabe') {
    const astrolabeOptions: AstrolabeAdvancedOptions = {};
    if (opts.astroIncludeAcg) astrolabeOptions.includeAstrocartography = true;
    if (opts.astroUseSolarReturnLocation) {
      astrolabeOptions.solarReturnLocation = { latitude: opts.astroSrLat, longitude: opts.astroSrLon };
    }
    if (opts.astroUsePeriodScan) {
      const { startDate, endDate } = clampDateRange(opts.astroPeriodStartDate, opts.astroPeriodEndDate, 365);
      const endExclusive = new Date(Date.parse(`${endDate}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      astrolabeOptions.period = {
        start: `${startDate}T00:00:00Z`,
        end: `${endExclusive}T00:00:00Z`,
        pageDays: 7,
      };
    }
    return Object.keys(astrolabeOptions).length ? { astrolabeOptions } : {};
  }

  if (method === 'qizheng') {
    return opts.qizhengPeriodEvents ? { qizhengPeriodEvents: true } : {};
  }

  if (method === 'qimen-lifetime') {
    const qimenLifetimeOptions: QimenLifetimeAdvancedOptions = {};
    if (opts.qimenTopics.length) qimenLifetimeOptions.topics = [...opts.qimenTopics];
    if (opts.qimenUsePeriodRange) {
      qimenLifetimeOptions.periodRange = clampDateRange(opts.qimenPeriodStartDate, opts.qimenPeriodEndDate, 31 * 365);
    }
    if (opts.qimenStageModel || opts.qimenAgeSystem || opts.qimenAnchorRule) {
      qimenLifetimeOptions.stagePolicy = {
        ...(opts.qimenStageModel ? { model: opts.qimenStageModel } : {}),
        ...(opts.qimenStageModel && opts.qimenStageModel !== 'decadalGanzhi' && opts.qimenAnchorRule ? { anchorRule: opts.qimenAnchorRule } : {}),
        ...(opts.qimenAgeSystem ? { ageSystem: opts.qimenAgeSystem } : {}),
      };
    }
    return Object.keys(qimenLifetimeOptions).length ? { qimenLifetimeOptions } : {};
  }

  return {};
}
