import reference from './fortune/data/fortune-reference.json';
import type { z } from 'zod';
import { inputError } from '../core/domain-error-base';
import { sameJsonValue } from '../core/json-value';
import { snapshotTampered } from '../core/snapshot-verify';
import type { RuntimeContext } from '../core/runtime-context';
import type { PromptMeta } from '../prompt/prompt-meta';
import type { fortuneInput } from '../schemas/birth';
import { resolveBirthClock } from './birth-time';
import type { ZiweiMonthlySample } from './ziwei';
import { chinaParts } from './luck';
import { daysInGregorianMonth, pad2, parseIsoTimestamp } from './shared/fixed-offset-time';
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
  const baseTs = Number.isFinite(parsedNow) ? parsedNow : Date.now();
  const nowParts = chinaParts(baseTs);

  const year = target?.year ?? nowParts.year;
  const month = scope === 'yearly' ? (target?.month ?? 6) : (target?.month ?? nowParts.month);
  const rawDay = scope === 'daily' ? (target?.day ?? nowParts.day) : 15;

  const maxDay = daysInGregorianMonth(year, month);
  if (rawDay < 1 || rawDay > maxDay) {
    throw inputError(`${year}年${month}月没有第 ${rawDay} 日，请检查目标日期。`, 'target.day');
  }

  const day = rawDay;
  // A Lichun year ends in the following civil year, so its January sample belongs there.
  const anchorYear = scope === 'yearly' && month === 1 ? year + 1 : year;
  const anchorIso = `${anchorYear}-${pad2(month)}-${pad2(day)}T12:00:00+08:00`;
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
  let ziweiMonthlySamples: ZiweiMonthlySample[] | undefined;
  let ziweiMajorStars: string[] = [];
  let astrolabeSummary: PersonalAstrolabeSummary | null = null;

  const qimenTask = fortuneQimenAt(scope, anchorIso);

  if (hasCase) {
    const birth = source.birth;
    const resolvedBirth = resolvedBirthForAge;
    const canAttachExactRef = resolvedBirth !== undefined && source.gender !== undefined;
    const useReferenceTime = canAttachExactRef && anchorTs >= resolvedBirth.utcTimestamp;
    if (canAttachExactRef && !useReferenceTime) omitted.push({ system: '流运大运对比', reason: reference.omissions.beforeBirth });

    const [baziOutcome, ziweiOutcome, astroOutcome] = await Promise.all([
      computePersonalBazi(source, scope, calendar, anchorIso, useReferenceTime, context),
      computePersonalZiwei(source, anchorIso, useReferenceTime, yearlyMonthWindows),
      computePersonalAstrolabe(source, resolvedBirth, scope, year, month, day),
    ]);
    baziSummary = baziOutcome ? enrichPersonalBaziSummary(baziOutcome, scope) : null;
    ziweiSummary = ziweiOutcome.summary;
    ziweiMajorStars = ziweiOutcome.majorStars;
    ziweiMonthlySamples = ziweiOutcome.monthlySamples;
    astrolabeSummary = astroOutcome.summary;
    for (const [system, reason] of [['紫微流运', ziweiOutcome.omittedReason], ['西洋星盘行运', astroOutcome.omittedReason]]) {
      if (reason) omitted.push({ system: system!, reason });
    }
  }

  const qimenSummary = await qimenTask;

  // 构建时间轴（日运13时辰 / 月运全月日历 / 年运12流月）
  const dailyHours = scope === 'daily' ? buildDailyHoursTimeline(year, month, day, baziSummary) : undefined;
  const monthlyTimeline = scope === 'monthly' ? buildMonthlyTimeline(year, month, baziSummary) : undefined;
  const yearlyMonths = yearlyMonthWindows ? buildYearlyMonthsTimeline(yearlyMonthWindows, baziSummary, ziweiMonthlySamples, qiSteps) : undefined;

  const overview = buildFortuneOverview({
    scope,
    calendar,
    isMinor,
    qimen: qimenSummary,
    bazi: baziSummary,
    ziwei: ziweiSummary,
    astrolabe: astrolabeSummary,
    wuyunSummary,
    wuyunRelation: yearlyWuyun?.relation ?? null,
    wuyunMonthStepKind,
    hours: dailyHours,
    monthlyDays: monthlyTimeline?.days,
    yearlyMonths,
  });

  return {
    input: { ...source, scope, target: { year, month, day } },
    scope,
    scopeLabel: SCOPE_LABELS[scope],
    targetLabel,
    mode: hasCase ? ('personalized' as const) : ('general' as const),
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
  const effectiveTime = currentTime ?? new Date().toISOString();
  const computed = await computeFortune(source, effectiveTime, context);
  return buildFortuneSections(computed, 'compact').data;
}

export async function fortune(input: Input, context?: RuntimeContext) {
  const { question, currentTime, prompt: options, ...source } = input;
  const effectiveTime = currentTime ?? new Date().toISOString();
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
) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw snapshotTampered('运势结果格式无效。');
  }
  const saved = data as Record<string, unknown>;
  const effectiveTime = currentTime ?? new Date().toISOString();
  const computed = await computeFortune(source, effectiveTime, context);
  const expected = await buildSectionsAndPrompt(computed, question, options);
  const keys = reference.savedFields as (keyof ComputedFortune)[];
  if (keys.every((key) => sameJsonValue(saved[key], expected.data[key]))) {
    return { ...expected.prompt, promptMeta: buildFortunePromptMeta(source) };
  }
  throw snapshotTampered('运势结果与保存的输入资料不一致。');
}
