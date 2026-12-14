import { buildOutputLanguageDirective, normalizeOutputLanguage } from '../core/output-language';
import { randomDivinationMethods } from '../core/random-methods';
import type { RuntimeContext } from '../core/runtime-context';
import { parsePromptDocument, renderPromptDocument, sourcePromptDocument } from './prompt-document';
import { buildAgentMethodGuardrails, guidePromptDocument, type PromptGuidanceOptions } from './prompt-guidance';
import { profilePromptDocument, sanitizeSourcePromptBody, resolveEffectivePromptProfile, type PromptProfile } from './prompt-profile';
import { DEFAULT_PROMPT_META, type PromptMeta } from './prompt-meta';
import type { Method } from '../method-meta';
import { PROFILE_PARSE_OPTIONS } from './prompt-role-sections';
import { joinPromptQuestion, movePromptQuestionToEnd } from './prompt-question';
import { schoolReadingRule } from './schools';

export function finalizePrompt<T extends { text?: string; renderedOutputLanguage?: string } | undefined>(
  method: Method,
  prompt: T,
  options: {
    question?: string;
    guidance?: PromptGuidanceOptions;
    promptOptions?: unknown;
    profile?: PromptProfile;
    outputLanguage?: string;
    subMethod?: Method;
    instantType?: string;
    promptMeta?: PromptMeta;
  },
): T {
  if (!prompt) return prompt;
  const { question, guidance, promptOptions, outputLanguage, subMethod, instantType, promptMeta } = options;
  const meta: PromptMeta | undefined = promptMeta
    ?? (subMethod !== undefined || instantType !== undefined ? { subMethod, instantType } : undefined);
  const profile = resolveEffectivePromptProfile(promptOptions, options.profile);
  const includeClassics = Boolean(
    promptOptions && typeof promptOptions === 'object' && !Array.isArray(promptOptions)
    && (promptOptions as { includeClassics?: unknown }).includeClassics === true,
  );
  const source = sourcePromptDocument(prompt);
  if (!source && (typeof prompt.text !== 'string' || !prompt.text.trim())) return prompt;
  const parseOptions = profile === 'standard' || profile === 'audit' ? undefined : PROFILE_PARSE_OPTIONS;
  const legacyText = source ? '' : movePromptQuestionToEnd(prompt, question ?? '').text!;
  const doc = source ?? parsePromptDocument(legacyText, parseOptions);
  const guided = profile === 'agent' ? doc : guidePromptDocument(method, doc, question ?? '', guidance, meta);
  const profiled = profilePromptDocument(guided, profile, {
    includeClassics, outputLanguage: outputLanguage ?? prompt.renderedOutputLanguage,
  });
  const directive = prompt.renderedOutputLanguage ? '' : buildOutputLanguageDirective(outputLanguage, method);
  const text = renderPromptDocument(profiled, (body) => {
    const cleaned = profile === 'standard' ? sanitizeSourcePromptBody(body) : body;
    return directive ? joinPromptQuestion(cleaned, directive) : cleaned;
  });
  const metadata = directive ? { renderedOutputLanguage: outputLanguage } : {};
  if (source) {
    const { text: _rawText, ...properties } = Object.getOwnPropertyDescriptors(prompt);
    return { ...Object.defineProperties({}, properties), text, ...metadata } as T;
  }
  if (!directive && text === prompt.text) return prompt;
  return { ...prompt, ...metadata, text };
}

/** 统一计算、追问与范围收集器的子术数拆解、提示词后处理及输出语言归一化。 */
export function finalizeMethodPrompt<T extends { text?: string; renderedOutputLanguage?: string } | undefined>(
  method: Method,
  prompt: T,
  options: {
    question?: string;
    inputSource?: unknown;
    selectedMethod?: unknown;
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
  const outputLanguage = normalizeOutputLanguage(options.outputLanguage);
  const subjectMeta = {
    ...(subMethod !== undefined ? { subMethod } : {}),
    ...(instantType !== undefined ? { instantType } : {}),
  };
  const promptMeta: PromptMeta = {
    ...DEFAULT_PROMPT_META,
    ...options.promptMeta,
    ...subjectMeta,
    schoolReading: schoolReadingRule(guidanceMethod, options.promptOptions),
  };
  const rendered = finalizePrompt(guidanceMethod, prompt, {
    question: options.question,
    guidance: options.context?.promptGuidance,
    promptOptions: options.promptOptions,
    profile: options.context?.promptProfile,
    outputLanguage,
    subMethod,
    instantType,
    promptMeta,
  });
  if (options.context?.promptProfile === 'agent' && rendered?.text) {
    options.context.onAgentGuardrails?.(buildAgentMethodGuardrails(guidanceMethod, rendered.text, promptMeta, options.question));
  }
  return { outputLanguage, prompt: rendered };
}
