import type { z } from 'zod';
import type { baziZiweiIndependentInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { calculateBaziIndependentData } from './bazi';
import { repromptFallbackOptions } from './shared/declarative';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import { calculateZiweiIndependentData } from './ziwei';
import { isLunarDateDiscrepancyWarning } from './birth-time';
import { evaluateBaziZiweiCorroboration, evaluateBaziZiweiTiming, type BaziZiweiCorroborationResult } from './bazi-ziwei-corroboration';
import { assertAlignedBaziZiweiCharts } from './bazi-ziwei-alignment';
import { DomainError } from '../core/domain-error-base';
import { isExactCrossBalance, type PromptMeta } from '../prompt/prompt-meta';
import { renderBaziZiweiPrompt } from './bazi-ziwei-prompt';

type Input = z.infer<typeof baziZiweiIndependentInput>;
type Source = Pick<Input, 'birth' | 'gender' | 'referenceTime' | 'ziweiRules' | 'prompt'>;
export type BaziZiweiPromptInput = Input['prompt'];
export const baziZiweiThemes = [
  { id: 'overview', label: '命局总纲', pillars: ['year', 'month', 'day', 'hour'], palaces: ['命宫', '福德', '迁移'] },
  { id: 'character', label: '性情与能力', pillars: ['month', 'day', 'hour'], palaces: ['命宫', '福德'] },
  { id: 'career', label: '事业与发展', pillars: ['month', 'day', 'hour'], palaces: ['官禄', '命宫', '迁移', '财帛'] },
  { id: 'wealth', label: '财帛与资源', pillars: ['month', 'day', 'hour'], palaces: ['财帛', '田宅', '官禄'] },
  { id: 'relationships', label: '感情与关系', pillars: ['day', 'hour'], palaces: ['夫妻', '福德', '命宫'] },
  { id: 'family', label: '家庭与六亲', pillars: ['year', 'month', 'day', 'hour'], palaces: ['父母', '兄弟', '子女', '田宅'] },
  { id: 'wellbeing', label: '身心与健康', pillars: ['month', 'day', 'hour'], palaces: ['疾厄', '福德', '命宫'] },
  { id: 'mobility', label: '迁移与环境', pillars: ['year', 'month', 'day'], palaces: ['迁移', '田宅', '官禄'] },
  { id: 'inner-world', label: '内在状态', pillars: ['month', 'day', 'hour'], palaces: ['福德', '命宫'] },
  { id: 'timing', label: '大运与流年', pillars: ['year', 'month', 'day', 'hour'], palaces: ['命宫', '官禄', '财帛'] },
] as const;
export type BaziZiweiTheme = typeof baziZiweiThemes[number];

async function calculateData(input: Source, context?: RuntimeContext) {
  const source = { birth: input.birth, gender: input.gender, ...(input.referenceTime ? { referenceTime: input.referenceTime } : {}), ...(input.ziweiRules ? { ziweiRules: input.ziweiRules } : {}), ...(input.prompt ? { prompt: input.prompt } : {}) };
  const { birth, gender, referenceTime } = source;
  const bazi = await calculateBaziIndependentData({ birth, gender, ...(birth.clock.kind === 'exact' && referenceTime ? { referenceTime } : {}) }, context);
  const ziwei = await calculateZiweiIndependentData({
    birth,
    gender,
    referenceTime,
    rules: source.ziweiRules,
  });
  return assembleData(source, bazi, ziwei);
}

function assembleData(source: Source, bazi: Awaited<ReturnType<typeof calculateBaziIndependentData>>, ziwei: Awaited<ReturnType<typeof calculateZiweiIndependentData>>) {
  const alignment = assertAlignedBaziZiweiCharts(bazi, ziwei);
  const calendarWarnings = ('unknown' in ziwei ? ziwei.unknown.candidates.flatMap((item) => item.chart.limitations) : ziwei.limitations).filter(isLunarDateDiscrepancyWarning);
  let corroboration: BaziZiweiCorroborationResult | undefined;
  if (alignment.kind === 'exact' && bazi.chart && !('unknown' in ziwei)) {
    corroboration = evaluateBaziZiweiCorroboration(bazi.chart, ziwei, evaluateBaziZiweiTiming(bazi, ziwei));
  } else if (alignment.kind === 'candidates' && source.prompt?.candidateIndex !== undefined && bazi.unknown && 'unknown' in ziwei) {
    const chosen = alignment.candidates[source.prompt.candidateIndex];
    if (chosen) corroboration = evaluateBaziZiweiCorroboration(bazi.unknown.segments[chosen.baziIndex], ziwei.unknown.candidates[chosen.ziweiIndex].chart);
  }
  return { input: source, charts: { bazi, ziwei }, alignment, ...(corroboration ? { corroboration } : {}), themes: structuredClone(baziZiweiThemes),
    limitations: ['两套体系共用真实出生瞬时，但干支、历法与时区分界口径可能不同，不能强行认定结果相同。', '八字旺衰、化气、曲直、从儿及普通格局成败为所列条件模型；紫微本命宫干四化、本命格局及所列运限四化落点均已展开，跨层逐宫飞化按本命宫干映射参断。', '不确定出生时只比较真实时间有交集的候选；八字精确起运和岁运未计算，候选首秒不是确定出生时刻。', '跨体系并列证据不等于独立验证或对现实结果的保证。', ...new Set(calendarWarnings)] };
}
export type BaziZiweiData = Awaited<ReturnType<typeof calculateData>>;

export function resolveBaziZiweiCandidate(alignment: BaziZiweiData['alignment'], index: number | undefined) {
  if (index === undefined) return undefined;
  const invalid = (message: string) => new DomainError('INPUT_VALIDATION_ERROR', message, { path: 'prompt.candidateIndex' });
  if (alignment.kind === 'exact') throw invalid('精确出生不接受候选索引。');
  const candidate = alignment.candidates[index];
  if (!candidate) throw invalid('合参出生候选索引超出范围。');
  return candidate;
}

export function buildBaziZiweiPromptMeta(data: BaziZiweiData): PromptMeta {
  const uncertainTime = data.alignment.kind !== 'exact';
  return {
    uncertainTime,
    hasExactCrossBalance: !uncertainTime && isExactCrossBalance(data.corroboration),
    isPaginated: false,
    hasTiming: Boolean(
      (data.alignment.kind === 'exact' && data.charts.bazi.fortune)
      || data.charts.bazi.located
      || ('reference' in data.charts.ziwei && data.charts.ziwei.reference)
      || ('unknown' in data.charts.ziwei && data.charts.ziwei.unknown.candidates.some((c) => Boolean(c.chart.reference))),
    ),
  };
}

export async function baziZiweiIndependent(input: Input, context?: RuntimeContext, savedCurrentTime?: string) {
  const data = await calculateData(input, context);
  return {
    data,
    summary: { title: '八字紫微合参', lines: [data.alignment.kind === 'exact' ? '两盘共用精确出生瞬时' : `出生时间交集：${data.alignment.candidates.length} 段`, `主题：${baziZiweiThemes.length} 项`] },
    prompt: renderBaziZiweiPrompt({
      data, themes: baziZiweiThemes, question: input.question, options: input.prompt,
      currentTime: input.currentTime ?? savedCurrentTime,
      resolveCandidate: resolveBaziZiweiCandidate, evalCorroboration: evaluateBaziZiweiCorroboration,
    }),
    promptMeta: buildBaziZiweiPromptMeta(data),
  };
}

export async function promptForSavedBaziZiweiIndependent(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext, savedCurrentTime?: string, referenceTime = savedCurrentTime) {
  const fallback = repromptFallbackOptions(source.prompt);
  const expected = await calculateData(source, context);
  assertSavedSnapshotMatch(data, expected, '八字紫微合参与出生资料不一致。', 1e-9);
  return {
    ...renderBaziZiweiPrompt({
      data: expected, themes: baziZiweiThemes, question, options: options ?? fallback,
      currentTime: referenceTime,
      resolveCandidate: resolveBaziZiweiCandidate, evalCorroboration: evaluateBaziZiweiCorroboration,
    }),
    promptMeta: buildBaziZiweiPromptMeta(expected),
  };
}
