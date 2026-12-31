import { nowWholeSecondIso } from '../core/whole-second-iso';
import reference from './fortune/data/fortune-reference.json';
import type { z } from 'zod';
import { inputError } from '../core/domain-error-base';
import { sameJsonValue } from '../core/json-value';
import { savedSnapshotClock, snapshotTampered } from '../core/snapshot-verify';
import type { RuntimeContext } from '../core/runtime-context';
import type { PromptMeta } from '../prompt/prompt-meta';
import type { fortuneInput } from '../schemas/birth';
import { resolveBirthClock } from './birth-time';
import type { ZiweiMonthlySegment } from './ziwei';
import { chinaParts } from './luck';
import { civilDateTimeToUtcTimestamp, daysInGregorianMonth, formatCivilDateTime, pad2, parseIsoTimestamp } from './shared/fixed-offset-time';
import { getFortuneCalendar, getMonthlyWuyunStep, getYearlyWuyun, resolveFortuneSubjectAge } from './fortune/calendar';
import { buildFortuneSections, buildSectionsAndPrompt } from './fortune/prompt';
import { buildFortuneOverview } from './fortune/scoring';
import {
  computePersonalAstrolabe,
  computePersonalBazi,
  computePersonalZiwei,
  enrichPersonalBaziSummary,
  fortuneQimenAt,
} from './fortune/subsystems';
import { buildDailyHoursTimeline, buildMonthlyTimeline, buildYearlyMonthsTimeline, getYearlyMonthWindows } from './fortune/timeline';
import type {
  FortuneScope,
  PersonalAstrolabeSummary,
  PersonalBaziSummary,
  PersonalZiweiSummary,
} from './fortune/types';

type Input = z.infer<typeof fortuneInput>;
export type FortuneSource = Omit<Input, 'question' | 'prompt'>;
export type FortunePromptOptions = Input['prompt'];

const SCOPE_LABELS: Record<FortuneScope, string> = reference.SCOPE_LABELS;

function resolveTargetDate(
  scope: FortuneScope,
  target: Input['target'],
  currentTimeIso: string,
): { year: number; month: number; day: number; anchorYear: number; anchorIso: string; targetLabel: string } {
  const parsedNow = parseIsoTimestamp(currentTimeIso);
  if (!Number.isFinite(parsedNow)) throw inputError('参考时刻无效。', 'currentTime');
  const nowParts = chinaParts(parsedNow);

  const year = target?.year ?? nowParts.year;
  const month = scope === 'yearly' ? (target?.month ?? 6) : (target?.month ?? nowParts.month);
  const rawDay = target?.day ?? (scope === 'daily' ? nowParts.day : 15);

  const maxDay = daysInGregorianMonth(year, month);
  if (rawDay < 1 || rawDay > maxDay) {
    throw inputError(`${year}年${month}月没有第 ${rawDay} 日，请检查目标日期。`, 'target.day');
  }

  const day = rawDay;
  // 年运的十二节月以立春交节秒为界。一月与立春前的二月日期属于节气年的尾段。
  const noon = (y: number) => `${y}-${pad2(month)}-${pad2(day)}T12:00:00+08:00`;
  let anchorYear = year;
  if (scope === 'yearly') {
    const windows = getYearlyMonthWindows(year);
    if (parseIsoTimestamp(noon(year)) < windows[0]!.startTs) anchorYear++;
    if (parseIsoTimestamp(noon(anchorYear)) >= windows.at(-1)!.endTs) {
      throw inputError(`${year}立春年至下次立春前没有${month}月${day}日北京正午，请另选基准日期。`, 'target.day');
    }
  }
  const anchorIso = noon(anchorYear);
  const targetLabel =
    scope === 'daily'
      ? `${year}年${month}月${day}日`
      : scope === 'monthly'
        ? `${year}年${month}月`
        : `${year}年`;
  return { year, month, day, anchorYear, anchorIso, targetLabel };
}

async function computeFortune(
  source: FortuneSource,
  effectiveTimeIso: string,
  context?: RuntimeContext,
) {
  const scope: FortuneScope = source.scope ?? 'daily';
  const { year, month, day, anchorYear, anchorIso, targetLabel } = resolveTargetDate(scope, source.target, effectiveTimeIso);
  const calendar = getFortuneCalendar(anchorYear, month, day);
  const anchorTs = parseIsoTimestamp(anchorIso);
  const yearlyMonthWindows = scope === 'yearly' ? getYearlyMonthWindows(year) : undefined;
  const timelineEnd = yearlyMonthWindows?.at(-1)?.endTs ?? civilDateTimeToUtcTimestamp({
    year, month, day: (scope === 'daily' ? day : daysInGregorianMonth(year, month)) + 1,
  }, 8);
  const yearlyWuyun = scope === 'yearly' ? getYearlyWuyun(year) : undefined;
  const { summary: wuyunSummary = null, facts: wuyunFacts = null, qiSteps } = yearlyWuyun ?? {};
  const wuyunMonthStepKind = scope === 'monthly' ? getMonthlyWuyunStep(year, anchorTs) : null;

  const hasCase = Boolean(source.birth || source.birthRange);
  const omitted: Array<{ system: string; reason: string }> = [];
  const resolvedBirthForAge = source.birth?.clock.kind === 'exact'
    ? resolveBirthClock({ ...source.birth, ...source.birth.clock })
    : undefined;
  const { isMinor } = resolveFortuneSubjectAge(source, { year: anchorYear, month, day }, resolvedBirthForAge);

  let baziSummary: PersonalBaziSummary | null = null;
  let ziweiSummary: PersonalZiweiSummary | null = null;
  let ziweiMonthlySegments: ZiweiMonthlySegment[] | undefined;
  let ziweiMajorStars: string[] = [];
  let astrolabeSummary: PersonalAstrolabeSummary | null = null;
  let timelineBazi: PersonalBaziSummary | null = null;

  const qimenTask = fortuneQimenAt(scope, anchorIso);

  let earliest = resolvedBirthForAge?.utcTimestamp;
  let latest = earliest;
  const useReferenceTime = resolvedBirthForAge !== undefined && source.gender !== undefined;
  const getBazi = () => computePersonalBazi(source, scope, anchorIso, useReferenceTime, anchorTs, context);
  // 不确定时刻先从八字引擎取得实际候选边界，复用本次计算，不以范围起点冒充出生瞬间。
  const uncertain = hasCase && !resolvedBirthForAge ? await getBazi() : undefined;
  if (uncertain) ({ earliest, latest } = uncertain);
  const personalized = hasCase && latest !== undefined && anchorTs >= latest;
  if (hasCase && !personalized) {
    const beforeBirth = earliest !== undefined && anchorTs < earliest;
    omitted.push({
      system: '流运大运对比',
      reason: `${anchorIso}｜${beforeBirth ? reference.omissions.beforeBirth : reference.omissions.uncertainBirth}`,
    });
    // 基准时刻仍保留通用总览。若询问窗口内已到所有候选出生之后，独立计算生后段。
    if (latest !== undefined && latest < timelineEnd) {
      const confirmedIso = new Date(latest).toISOString();
      const outcome = await computePersonalBazi(source, scope, confirmedIso, false, latest, context);
      timelineBazi = outcome.summary && source.baziRules?.earthRule
        ? { ...outcome.summary, earthRule: source.baziRules.earthRule } : outcome.summary;
      if (yearlyMonthWindows && useReferenceTime) {
        const zw = await computePersonalZiwei(source, confirmedIso, true, yearlyMonthWindows);
        ziweiMonthlySegments = zw.monthlySegments;
        if (zw.omittedReason) omitted.push({ system: '紫微流月', reason: zw.omittedReason });
      }
    }
  }

  if (personalized) {
    const [baziOutcome, ziweiOutcome, astroOutcome] = await Promise.all([
      uncertain ?? getBazi(),
      computePersonalZiwei(source, anchorIso, useReferenceTime, yearlyMonthWindows),
      computePersonalAstrolabe(source, resolvedBirthForAge, scope, year, month, day, anchorIso),
    ]);
    const summary = baziOutcome.summary;
    baziSummary = summary ? enrichPersonalBaziSummary(source.baziRules?.earthRule ? { ...summary, earthRule: source.baziRules.earthRule } : summary, scope) : null;
    timelineBazi = baziSummary;
    ziweiSummary = ziweiOutcome.summary;
    ziweiMajorStars = ziweiOutcome.majorStars;
    ziweiMonthlySegments = ziweiOutcome.monthlySegments;
    astrolabeSummary = astroOutcome.summary;
    for (const [system, reason] of [['紫微流运', ziweiOutcome.omittedReason], ['西洋星盘行运', astroOutcome.omittedReason]]) {
      if (reason) omitted.push({ system: system!, reason });
    }
  }

  const qimenSummary = await qimenTask;

  // 构建时间轴（日运13时辰 / 月运全月日历 / 年运12流月）
  const dailyHours = scope === 'daily' ? buildDailyHoursTimeline(year, month, day, timelineBazi, latest) : undefined;
  const monthlyTimeline = scope === 'monthly' ? buildMonthlyTimeline(year, month, timelineBazi, latest) : undefined;
  const yearlyMonths = yearlyMonthWindows ? buildYearlyMonthsTimeline(yearlyMonthWindows, timelineBazi, ziweiMonthlySegments, qiSteps, latest) : undefined;
  const mixed = !personalized && Boolean(timelineBazi || ziweiMonthlySegments?.length);
  // 生后才可使用的时段取证不能进入基准总览，供前台按同一出生界线推算相邻日。
  const timelineNatal = mixed && timelineBazi ? {
    earthRule: timelineBazi.earthRule,
    flowRules: timelineBazi.flowRules,
    flowYearGanZhi: timelineBazi.flowYearGanZhi,
    validFromTimestamp: latest,
    dayMaster: timelineBazi.dayMaster,
    favorableWuxing: timelineBazi.favorableWuxing,
    unfavorableWuxing: timelineBazi.unfavorableWuxing,
    natalPillars: timelineBazi.natalPillars,
  } : undefined;
  const basis = [
    `总览以${calendar.targetDate}北京正午为历法基准。分段取值见${scope === 'yearly' ? '立春至下次立春' : scope === 'monthly' ? '公历月' : '当日'}时间轴。`,
    mixed && latest !== undefined && `基准时刻尚不能确认已出生，总览按通用盘。北京时间${formatCivilDateTime(chinaParts(latest)).replace('T', ' ')}起的时间轴另计已确认出生后的个人匹配。`,
    mixed && scope !== 'daily' && '总览评分按全期通用基准，时间轴统计只计生后有效时段。',
    astrolabeSummary?.referenceNote,
  ].filter(Boolean).join('');

  const generalSamples = (dailyHours ?? monthlyTimeline?.days ?? yearlyMonths ?? []).filter(slice => slice.generalOnly);
  if (generalSamples.length) {
    const unit = scope === 'daily' ? '个时段' : scope === 'monthly' ? '天全日' : '个节气月全段';
    omitted.push({ system: '个人时间轴', reason: `前${generalSamples.length}${unit}尚不能确认已出生，仅列通用评分。` });
  }
  const overview = buildFortuneOverview({
    scope,
    calendar,
    isMinor: mixed || (personalized && isMinor),
    mixed,
    qimen: qimenSummary,
    bazi: baziSummary,
    ziwei: ziweiSummary,
    astrolabe: astrolabeSummary,
    wuyunSummary,
    wuyunRelation: yearlyWuyun?.relation ?? null,
    wuyunMonthStepKind,
    hours: mixed ? undefined : dailyHours?.filter(h => !h.generalOnly),
    monthlyDays: mixed && monthlyTimeline ? buildMonthlyTimeline(year, month).days : monthlyTimeline?.days.filter(d => !d.generalOnly),
    yearlyMonths: mixed && yearlyMonthWindows ? buildYearlyMonthsTimeline(yearlyMonthWindows, null, undefined, qiSteps) : yearlyMonths?.filter(m => !m.generalOnly),
  });

  return {
    input: { ...source, scope, target: source.target ?? (scope === 'daily' ? { year, month, day } : scope === 'monthly' ? { year, month } : { year }) },
    basis,
    mixed,
    ...(timelineNatal ? { timelineNatal } : {}),
    scope,
    scopeLabel: SCOPE_LABELS[scope],
    targetLabel,
    mode: personalized ? ('personalized' as const) : ('general' as const),
    caseName: source.caseName ?? null,
    calendar,
    qimenSummary,
    wuyunSummary,
    wuyunFacts,
    baziSummary,
    ziweiSummary,
    ziweiMajorStars,
    astrolabeSummary,
    omitted,
    overview,
    timeline: {
      ...(dailyHours ? { hours: dailyHours } : {}),
      ...monthlyTimeline,
      ...(yearlyMonths ? { months: yearlyMonths } : {}),
    },
  };
}

export type ComputedFortune = Awaited<ReturnType<typeof computeFortune>>;

export function buildFortunePromptMeta(source?: Pick<FortuneSource, 'birth' | 'birthRange'>): PromptMeta {
  const uncertainTime = Boolean(
    source?.birthRange
    || (source?.birth && source.birth.clock.kind !== 'exact'),
  );
  return {
    hasTiming: true,
    uncertainTime,
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}

/** 仅供前端首页与运势卡片轻量直算结构化盘面数据，跳过全量 Zod Schema 与大型 AI 摘要构建。 */
export async function fortuneDataOnly(
  source: FortuneSource,
  _question: string,
  currentTime?: string,
  context?: RuntimeContext,
) {
  const effectiveTime = currentTime ?? nowWholeSecondIso();
  const computed = await computeFortune(source, effectiveTime, context);
  return buildFortuneSections(computed, 'compact').data;
}

export async function fortune(input: Input, context?: RuntimeContext) {
  const { question, currentTime, prompt: options, ...source } = input;
  const effectiveTime = currentTime ?? nowWholeSecondIso();
  const computed = await computeFortune(source, effectiveTime, context);
  const rendered = await buildSectionsAndPrompt(computed, question, options);
  const tags = [
    computed.scopeLabel,
    computed.mode === 'personalized' ? `案例：${computed.caseName || '已选档案'}` : '通用运势',
    `${computed.overview.overallTier} ${computed.overview.overallScore}分`,
  ];
  return {
    data: rendered.data,
    summary: {
      title: `${computed.targetLabel}${computed.scopeLabel}`,
      tags,
      lines: [
        computed.overview.headline,
        ...computed.overview.dimensions.map((d) => `${d.label}：${d.trend}（${d.score}分）— ${d.summary}`),
      ],
    },
    prompt: rendered.prompt,
    promptMeta: buildFortunePromptMeta(source),
  };
}

export async function promptForSavedFortune(
  data: unknown,
  source: FortuneSource,
  question: string,
  options?: Input['prompt'],
  currentTime?: string,
  context?: RuntimeContext,
  savedOptions?: Input['prompt'],
) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw snapshotTampered('运势结果格式无效。');
  }
  const saved = data as Record<string, unknown>;
  const computed = await computeFortune(source, savedSnapshotClock(currentTime), context);
  const expected = buildFortuneSections(computed, savedOptions?.detailMode);
  if (sameJsonValue(saved, expected.data)) {
    const reuse = (savedOptions?.detailMode ?? 'compact') === (options?.detailMode ?? 'compact');
    const rendered = await buildSectionsAndPrompt(computed, question, options, reuse ? expected : undefined);
    return { ...rendered.prompt, promptMeta: buildFortunePromptMeta(source) };
  }
  if (computed.omitted.some(({ system }) => system === '流运大运对比' || system === '个人时间轴')) {
    throw snapshotTampered('运势结果未通过出生边界校验，请重新排盘。');
  }
  if (!sameJsonValue(saved.astrolabeSummary, expected.data.astrolabeSummary)) {
    throw snapshotTampered('西占行运摘要与当前计算不一致，请重新排盘核对月交点轴相位。');
  }
  if (computed.scope === 'monthly' && !sameJsonValue(saved.timeline, expected.data.timeline)) {
    throw snapshotTampered('逐日评分与当前计算不一致。破日、日冲月建与月破已归并计分，请重新排盘。');
  }
  throw snapshotTampered('运势结果与保存的输入资料不一致，请重新排盘。');
}
