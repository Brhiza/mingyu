import { applyOutputLanguageToPrompt, normalizeOutputLanguage } from '../core/output-language';
import { randomDivinationMethods } from '../core/random-methods';
import type { RuntimeContext } from '../core/runtime-context';
import { applyPromptGuidance, type PromptGuidanceOptions } from './prompt-guidance';
import { applyPromptProfileToPrompt, resolveEffectivePromptProfile, type PromptProfile } from './prompt-profile';
import { resolvePromptReferenceTime } from './prompt-reference-time';
import { DEFAULT_PROMPT_META, type PromptMeta } from './prompt-meta';
import type { Method } from '../schemas/index';

export function finalizePrompt<T extends { text?: string; renderedOutputLanguage?: string } | undefined>(
  method: Method,
  prompt: T,
  options: {
    question?: string;
    guidance?: PromptGuidanceOptions;
    referenceTime?: string;
    promptOptions?: unknown;
    profile?: PromptProfile;
    outputLanguage?: string;
    subMethod?: Method;
    instantType?: string;
    promptMeta?: PromptMeta;
  },
): T {
  if (!prompt) return prompt;
  const { question, guidance, referenceTime, promptOptions, outputLanguage, subMethod, instantType, promptMeta } = options;
  const meta: PromptMeta | undefined = promptMeta
    ?? (subMethod !== undefined || instantType !== undefined ? { subMethod, instantType } : undefined);
  const profile = resolveEffectivePromptProfile(promptOptions, options.profile);
  const includeClassics = Boolean(
    promptOptions && typeof promptOptions === 'object' && !Array.isArray(promptOptions)
    && (promptOptions as { includeClassics?: unknown }).includeClassics === true,
  );
  const guided = profile === 'agent' || profile === 'ultra-compact'
    ? prompt
    : applyPromptGuidance(method, prompt, question, guidance, referenceTime, meta);
  const profiled = applyPromptProfileToPrompt(guided, profile, { includeClassics });
  return applyOutputLanguageToPrompt(profiled, outputLanguage, method);
}

/** 统一计算、追问与范围收集器的子术数拆解、参考时间解析、提示词后处理及输出语言归一化。 */
export function finalizeMethodPrompt<T extends { text?: string; renderedOutputLanguage?: string } | undefined>(
  method: Method,
  prompt: T,
  options: {
    question?: string;
    inputSource?: unknown;
    selectedMethod?: unknown;
    referenceFallbackTime: string;
    promptOptions?: unknown;
    outputLanguage?: string;
    promptMeta?: PromptMeta;
    context?: RuntimeContext;
  },
): { prompt: T; outputLanguage: string | undefined } {
  const subMethod: (typeof randomDivinationMethods)[number] | undefined = method === 'random-divination'
    ? randomDivinationMethods.find((candidate) => candidate === options.selectedMethod)
    : undefined;
  const guidanceMethod: Method = subMethod ?? method;
  const inputRecord = options.inputSource && typeof options.inputSource === 'object' ? options.inputSource as Record<string, unknown> : undefined;
  const instantType = method === 'instant' && typeof inputRecord?.type === 'string'
    ? inputRecord.type
    : undefined;
  const anchorRef = resolvePromptReferenceTime(method, options.inputSource, options.referenceFallbackTime);
  const outputLanguage = normalizeOutputLanguage(options.outputLanguage);
  const subjectMeta = {
    ...(subMethod !== undefined ? { subMethod } : {}),
    ...(instantType !== undefined ? { instantType } : {}),
  };
  const promptMeta: PromptMeta = {
    ...DEFAULT_PROMPT_META,
    ...options.promptMeta,
    ...subjectMeta,
  };
  return {
    outputLanguage,
    prompt: finalizePrompt(guidanceMethod, prompt, {
      question: options.question,
      guidance: options.context?.promptGuidance,
      referenceTime: anchorRef,
      promptOptions: options.promptOptions,
      profile: options.context?.promptProfile,
      outputLanguage,
      subMethod,
      instantType,
      promptMeta,
    }),
  };
}
