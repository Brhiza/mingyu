import { applyOutputLanguageToPrompt } from '../core/output-language';
import { applyPromptGuidance, type PromptGuidanceOptions } from './prompt-guidance';
import { applyPromptProfileToPrompt, resolveEffectivePromptProfile, type PromptProfile } from './prompt-profile';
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
  },
): T {
  if (!prompt) return prompt;
  const { question, guidance, referenceTime, promptOptions, outputLanguage } = options;
  const profile = resolveEffectivePromptProfile(promptOptions, options.profile);
  const includeClassics = Boolean(
    promptOptions && typeof promptOptions === 'object' && !Array.isArray(promptOptions)
    && (promptOptions as { includeClassics?: unknown }).includeClassics === true,
  );
  const guided = profile === 'agent' || profile === 'ultra-compact'
    ? prompt
    : applyPromptGuidance(method, prompt, question, guidance, referenceTime);
  const profiled = applyPromptProfileToPrompt(guided, profile, { includeClassics });
  return applyOutputLanguageToPrompt(profiled, outputLanguage, method);
}
