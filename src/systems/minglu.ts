import { sameJsonValue } from '../core/json-value';
import { snapshotTampered } from '../core/snapshot-verify';
import type { RuntimeContext } from '../core/runtime-context';
import { isExactCrossBalance, type PromptMeta } from '../prompt/prompt-meta';
import { resolveFortuneTimingMode, type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import {
  chapterIds,
  chapters,
  computeMinglu,
  copyMingluComputed,
  readMingluComputed,
  resolveLocalYear,
  topicLabels,
  type MingluComputed,
  type MingluInput,
  type MingluPromptOptions,
  type MingluSource,
} from './minglu/chart-cache';
import {
  buildCrossSynthesis,
  collectMatchedGlossary,
  depthGlossary,
  extractMingluDepth,
} from './minglu/synthesis';
import {
  prepareMingluRender,
  preparePrivateMinglu,
  renderMingluFollowup,
  renderMingluPrompt,
  renderPrivateMingluFollowup,
  type MingluRendered,
} from './minglu/prompt';

export {
  computeMinglu,
  resolveLocalYear,
  topicLabels,
  type MingluComputed,
  type MingluPromptOptions,
  type MingluSource,
} from './minglu/chart-cache';
export {
  buildCrossSynthesis,
  collectMatchedGlossary,
  depthGlossary,
  extractMingluDepth,
} from './minglu/synthesis';
export {
  prepareMingluRender,
  renderMingluFollowup,
  renderMingluPrompt,
  type MingluRendered,
} from './minglu/prompt';

type MingluPromptMetaData = Pick<MingluRendered['data'], 'bazi' | 'ziwei' | 'crossSynthesis' | 'timingMode'> & {
  input?: Pick<MingluSource, 'referenceTime'>;
};

export function buildMingluPromptMeta(
  data: MingluPromptMetaData,
  input?: Pick<MingluSource, 'referenceTime'>,
  timingMode?: string,
): PromptMeta {
  const uncertainTime = Boolean(
    (data.bazi && 'unknown' in data.bazi && data.bazi.unknown)
    || (data.ziwei && 'unknown' in data.ziwei && data.ziwei.unknown),
  );
  const hasExactCrossBalance = !uncertainTime
    && isExactCrossBalance(data.crossSynthesis?.baziZiweiCorroboration);
  const effectiveTimingMode = timingMode ?? data.timingMode;
  const effectiveInput = input ?? data.input;
  const hasTiming = effectiveTimingMode === 'natal' || uncertainTime
    ? false
    : Boolean(
        effectiveInput?.referenceTime
        || data.bazi?.located
        || data.bazi?.fortune
        || (data.ziwei && !('unknown' in data.ziwei) && Boolean(data.ziwei.reference)),
      );
  return {
    uncertainTime,
    hasExactCrossBalance,
    hasTiming,
    isPaginated: false,
  };
}

export async function prepareMingluReplay(source: MingluSource, {
  originalQuestion, savedOptions, question, options, currentTime, issuanceMode,
}: {
  originalQuestion: string; savedOptions: MingluInput['prompt']; question: string; options: MingluInput['prompt'];
  currentTime: string; issuanceMode: FortuneTimingMode;
}, context?: RuntimeContext) {
  const computed = await readMingluComputed(source, originalQuestion, context, currentTime, { timingMode: issuanceMode });
  const saved = preparePrivateMinglu(source, computed, savedOptions);
  return {
    data: copyMingluComputed(saved.data),
    render: async (renderOptions?: FortuneTimingOptions) => {
      const timingMode = renderOptions?.timingMode !== undefined
        ? resolveFortuneTimingMode(renderOptions.timingMode)
        : issuanceMode;
      const prompt = question !== originalQuestion || timingMode !== issuanceMode
        ? await renderPrivateMingluFollowup(saved.data.input, computed, question, options, currentTime, timingMode)
        : sameJsonValue(options, savedOptions) ? saved.renderPrompt()
          : preparePrivateMinglu(saved.data.input, computed, options).renderPrompt();
      return { ...prompt, promptMeta: buildMingluPromptMeta(saved.data, source, timingMode) };
    },
  };
}

export async function minglu(input: MingluInput, context?: RuntimeContext, timing?: FortuneTimingOptions) {
  const { question, currentTime, prompt: options, ...source } = input;
  const computed = await readMingluComputed(source, question, context, currentTime, timing);
  const rendered = preparePrivateMinglu(source, computed, options);
  const included = chapterIds.flatMap((id) => computed[chapters[id].result] ? [chapters[id].summary] : []);
  const data = context?.ephemeralCompactData
    ? { ...rendered.data, input: source }
    : copyMingluComputed({ ...rendered.data, input: source });
  return {
    data,
    summary: {
      title: '命录综合资料',
      tags: included,
      lines: [
        `已聚合：${included.join('、')}`,
        ...(computed.omitted.length ? [`未计算：${computed.omitted.map((item) => item.system).join('、')}`] : []),
      ],
    },
    prompt: rendered.renderPrompt(),
    promptMeta: buildMingluPromptMeta(rendered.data, source, timing?.timingMode),
  };
}

interface MingluRepromptOptions extends FortuneTimingOptions {
  savedQuestion?: string;
  savedPrompt?: MingluPromptOptions;
}

export async function promptForSavedMinglu(
  data: unknown,
  source: MingluSource,
  question: string,
  options?: MingluPromptOptions,
  context?: RuntimeContext,
  currentTime = new Date().toISOString(),
  { savedQuestion, savedPrompt, timingMode }: MingluRepromptOptions = {},
) {
  const mismatch = () => snapshotTampered('命录结果与保存的出生资料不一致。');
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw mismatch();
  const saved = data as Partial<MingluRendered['data']>;
  if (!sameJsonValue(saved.input, source)) throw mismatch();
  if (typeof saved.crossSynthesis?.topic !== 'string') throw mismatch();
  const savedMode = saved.timingMode ?? 'auto';
  if (!['auto', 'natal', 'years', 'months', 'days'].includes(savedMode)) throw mismatch();
  const originalQuestion = savedQuestion ?? saved.baziTimingQuestion ?? question;
  const computed = await readMingluComputed(source, originalQuestion, context, currentTime, { timingMode: savedMode });
  const originalOptions = savedPrompt ?? { topic: saved.crossSynthesis.topic };
  const expected = preparePrivateMinglu(source, computed, originalOptions);
  if (!sameJsonValue(data, expected.data, 1e-9)) throw mismatch();
  const followupMode = timingMode ?? savedMode;
  const prompt = originalQuestion === question && savedMode === followupMode
    ? preparePrivateMinglu(source, computed, options).renderPrompt()
    : await renderPrivateMingluFollowup(source, computed, question, options, currentTime, followupMode);
  return { ...prompt, promptMeta: buildMingluPromptMeta(expected.data, source, followupMode) };
}
