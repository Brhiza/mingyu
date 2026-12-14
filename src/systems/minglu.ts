import { natalPromptFacts } from './shared/natal-age';
import { withPromptMeta } from '../prompt/reprompt/shared';
import { sameJsonValue } from '../core/json-value';
import { REBUILD_DATA_TOLERANCE, snapshotTampered } from '../core/snapshot-verify';
import { EPHEMERAL_COMPACT_DATA, type RuntimeContext } from '../core/runtime-context';
import { isExactCrossBalance, type PromptMeta } from '../prompt/prompt-meta';
import { resolveFortuneTimingMode, type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import { chapterIds, chapters, copyMingluComputed, readPrivateMingluComputed, type MingluInput, type MingluPromptOptions, type MingluSource } from './minglu/chart-cache';
import { preparePrivateMinglu, prepareMingluQuestion, type MingluRendered } from './minglu/prompt';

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
  input?: Pick<MingluSource, 'referenceTime' | 'birth' | 'birthRange'>;
};

export function buildMingluPromptMeta(
  data: MingluPromptMetaData,
  input?: MingluPromptMetaData['input'],
  timingMode?: string,
  currentTime?: string,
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
    ...natalPromptFacts(effectiveInput?.referenceTime ?? currentTime, effectiveInput?.birth ?? effectiveInput?.birthRange,
      data.bazi?.chart?.basis.utcTimestamp, data.bazi?.unknown?.segments),
    uncertainTime,
    hasExactCrossBalance,
    hasTiming,
    isPaginated: false,
  };
}

/** 原题、原时刻和原选项决定完整命录。完整结果与 d2 均仅在核对通过后渲染追问。 */
export async function prepareMingluReplay(source: MingluSource, {
  originalQuestion, savedOptions, question, options, currentTime, renderCurrentTime, issuanceMode,
}: {
  originalQuestion: string; savedOptions: MingluInput['prompt']; question: string; options: MingluInput['prompt'];
  currentTime: string; renderCurrentTime?: string; issuanceMode: FortuneTimingMode;
}, context?: RuntimeContext) {
  const computed = await readPrivateMingluComputed(source, originalQuestion, context, currentTime, { timingMode: issuanceMode });
  const saved = preparePrivateMinglu(source, computed, savedOptions);
  const effectiveRenderTime = renderCurrentTime ?? currentTime;
  return {
    // The token verifier keeps this data private and copies it only for mutable callers.
    data: saved.data,
    render: async (renderOptions?: FortuneTimingOptions) => {
      const timingMode = renderOptions?.timingMode !== undefined
        ? resolveFortuneTimingMode(renderOptions.timingMode)
        : issuanceMode;
      const rendered = await prepareMingluQuestion(saved.data.input, computed, question, options, effectiveRenderTime, timingMode, context);
      return withPromptMeta(rendered.renderPrompt(), buildMingluPromptMeta(rendered.data, source, timingMode, effectiveRenderTime));
    },
  };
}

export async function minglu(input: MingluInput, context?: RuntimeContext, timing?: FortuneTimingOptions) {
  const { question, currentTime, prompt: options, ...source } = input;
  const computed = await readPrivateMingluComputed(source, question, context, currentTime, timing);
  const rendered = preparePrivateMinglu(source, computed, options);
  const included = chapterIds.flatMap((id) => computed[chapters[id].result] ? [chapters[id].summary] : []);
  const data = context?.ephemeralCompactData === EPHEMERAL_COMPACT_DATA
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
    promptMeta: buildMingluPromptMeta(rendered.data, source, timing?.timingMode, currentTime),
  };
}

interface MingluRepromptOptions extends FortuneTimingOptions {
  savedQuestion?: string;
  savedPrompt?: MingluPromptOptions;
  renderCurrentTime?: string;
}

export async function promptForSavedMinglu(
  data: unknown,
  source: MingluSource,
  question: string,
  options?: MingluPromptOptions,
  context?: RuntimeContext,
  currentTime?: string,
  { savedQuestion, savedPrompt, timingMode, renderCurrentTime }: MingluRepromptOptions = {},
) {
  const mismatch = () => snapshotTampered('命录结果与原始资料或当前排盘口径不一致，请核对出生资料、原题、参考时刻和所选流派后重新排盘。');
  if (!data || typeof data !== 'object' || Array.isArray(data)
    || !currentTime || typeof savedQuestion !== 'string') throw mismatch();
  const saved = data as Partial<MingluRendered['data']>;
  if (!sameJsonValue(saved.input, source)) throw mismatch();
  const savedMode = saved.timingMode ?? 'auto';
  if (!['auto', 'natal', 'years', 'months', 'days'].includes(savedMode)) throw mismatch();
  const replay = await prepareMingluReplay(source, {
    originalQuestion: savedQuestion, savedOptions: savedPrompt, question, options,
    currentTime, renderCurrentTime, issuanceMode: savedMode,
  }, context);
  if (!sameJsonValue(data, replay.data, REBUILD_DATA_TOLERANCE)) throw mismatch();
  return replay.render({ timingMode });
}
