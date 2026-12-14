import { natalPromptFacts } from './shared/natal-age';
import type { z } from 'zod';
import type { baziZiweiIndependentInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { calculateBaziIndependentData } from './bazi';
import { repromptFallbackOptions } from './shared/declarative';
import { assertSavedSnapshotMatch, REBUILD_DATA_TOLERANCE } from '../core/snapshot-verify';
import { calculateZiweiIndependentData } from './ziwei';
import { resolveZiweiRules } from './defaults';
import { isLunarDateDiscrepancyWarning } from './birth-time';
import { evaluateBaziZiweiCorroboration, evaluateBaziZiweiTiming, type BaziZiweiCorroborationResult } from './bazi-ziwei-corroboration';
import { assertAlignedBaziZiweiCharts } from './bazi-ziwei-alignment';
import { DomainError } from '../core/domain-error-base';
import { isExactCrossBalance, type PromptMeta } from '../prompt/prompt-meta';
import { renderBaziZiweiPrompt } from './bazi-ziwei-prompt';

type Input = z.infer<typeof baziZiweiIndependentInput>;
type Source = Pick<Input, 'birth' | 'gender' | 'referenceTime' | 'baziRules' | 'ziweiRules' | 'prompt'>;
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

async function calculateData(input: Source, context?: RuntimeContext, verifiedBazi?: Awaited<ReturnType<typeof calculateBaziIndependentData>>) {
  const source = { birth: input.birth, gender: input.gender, ...(input.referenceTime ? { referenceTime: input.referenceTime } : {}), ...(input.baziRules ? { baziRules: input.baziRules } : {}), ...(input.ziweiRules ? { ziweiRules: input.ziweiRules } : {}), ...(input.prompt ? { prompt: input.prompt } : {}) };
  const { birth, gender, referenceTime } = source;
  const bazi = verifiedBazi ?? await calculateBaziIndependentData({ birth, gender, rules: source.baziRules, ...(birth.clock.kind === 'exact' && referenceTime ? { referenceTime } : {}) }, context);
  let prepared: Parameters<typeof calculateZiweiIndependentData>[2];
  if (birth.clock.kind !== 'exact' && referenceTime && source.prompt?.candidateIndex !== undefined) {
    const range = await (await import('./ziwei-birth-range')).ziweiBirthSegments(birth, resolveZiweiRules(source.ziweiRules));
    const alignment = assertAlignedBaziZiweiCharts(bazi, { input: { birth }, unknown: { source: range.source, candidates: range.segments } });
    prepared = { ...range, intersection: resolveBaziZiweiCandidate(alignment, source.prompt.candidateIndex) };
  }
  const ziwei = await calculateZiweiIndependentData({
    birth,
    gender,
    referenceTime,
    rules: source.ziweiRules,
  }, undefined, prepared);
  return assembleData(source, bazi, ziwei);
}

function assembleData(source: Source, bazi: Awaited<ReturnType<typeof calculateBaziIndependentData>>, ziwei: Awaited<ReturnType<typeof calculateZiweiIndependentData>>) {
  const alignment = assertAlignedBaziZiweiCharts(bazi, ziwei);
  const chosen = resolveBaziZiweiCandidate(alignment, source.prompt?.candidateIndex);
  const calendarWarnings = ('unknown' in ziwei ? ziwei.unknown.candidates.flatMap((item) => item.chart.limitations) : ziwei.limitations).filter(isLunarDateDiscrepancyWarning);
  let corroboration: BaziZiweiCorroborationResult | undefined;
  if (alignment.kind === 'exact' && bazi.chart && !('unknown' in ziwei)) {
    corroboration = evaluateBaziZiweiCorroboration(bazi.chart, ziwei, evaluateBaziZiweiTiming(bazi, ziwei));
  } else if (chosen && bazi.unknown && 'unknown' in ziwei) {
    corroboration = evaluateBaziZiweiCorroboration(bazi.unknown.segments[chosen.baziIndex], ziwei.unknown.candidates[chosen.ziweiIndex].chart);
  }
  return { input: source, charts: { bazi, ziwei }, alignment, ...(corroboration ? { corroboration } : {}), themes: structuredClone(baziZiweiThemes),
    limitations: ['两套体系共用真实出生瞬时，但干支、历法与时区分界口径可能不同，不能强行认定结果相同。', '八字旺衰、化气、曲直、从儿及普通格局成败为所列条件模型；紫微本命宫干四化、本命格局及所列运限四化落点均已展开，跨层逐宫飞化按本命宫干映射参断。', '不确定出生时只比较真实时间有交集的候选；八字精确起运和岁运未计算，候选首秒不是确定出生时刻。', '跨体系并列证据不等于独立验证或对现实结果的保证。', ...new Set(calendarWarnings)] };
}
export type BaziZiweiData = Awaited<ReturnType<typeof calculateData>>;

function resolveBaziZiweiCandidate(alignment: ReturnType<typeof assertAlignedBaziZiweiCharts>, index: number | undefined) {
  if (index === undefined) return undefined;
  const invalid = (message: string) => new DomainError('INPUT_VALIDATION_ERROR', message, { path: 'prompt.candidateIndex' });
  if (alignment.kind === 'exact') throw invalid('精确出生不接受候选索引。');
  const candidate = alignment.candidates[index];
  if (!candidate) throw invalid('合参出生候选索引超出范围。');
  return candidate;
}

export function buildBaziZiweiPromptMeta(data: BaziZiweiData, currentTime?: string): PromptMeta {
  const uncertainTime = data.alignment.kind !== 'exact';
  return {
    ...natalPromptFacts(data.input.referenceTime ?? currentTime, data.input.birth, data.charts.bazi.chart?.basis.utcTimestamp),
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
    prompt: await renderBaziZiweiPrompt({
      data, themes: baziZiweiThemes, question: input.question,
      currentTime: input.currentTime ?? savedCurrentTime,
    }),
    promptMeta: buildBaziZiweiPromptMeta(data, input.currentTime ?? savedCurrentTime),
  };
}

/** 完整盘与摘要令牌均先只复算原盘。追问更换候选时，紫微运限须按新交集终点核验。 */
export async function prepareBaziZiweiReplay(source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext, currentTime?: string) {
  const data = await calculateData(source, context);
  return { data, render: async () => {
    const prompt = options ?? repromptFallbackOptions(source.prompt);
    const input = { ...data.input, prompt };
    const changed = prompt?.candidateIndex !== data.input.prompt?.candidateIndex;
    const active = !changed ? { ...data, input }
      : input.referenceTime ? await calculateData(input, context, data.charts.bazi)
        : assembleData(input, data.charts.bazi, data.charts.ziwei);
    return {
      ...await renderBaziZiweiPrompt({ data: active, themes: baziZiweiThemes, question, currentTime }),
      promptMeta: buildBaziZiweiPromptMeta(active, currentTime),
    };
  } };
}

export async function promptForSavedBaziZiweiIndependent(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext, currentTime?: string) {
  const replay = await prepareBaziZiweiReplay(source, question, options, context, currentTime);
  assertSavedSnapshotMatch(data, replay.data, '八字紫微合参与出生资料不一致，请重新排盘。', REBUILD_DATA_TOLERANCE);
  return replay.render();
}
