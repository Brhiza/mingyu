import { supportsClassicalReferences, type Method } from '../../method-meta';
import { asRecord } from '../../lib/record-coerce';
import { applyGlobalRulesToPayload, type loadGlobalRules } from '../web-settings';

interface SessionOptions {
  includeClassics: boolean;
  outputLanguage?: string;
}

/** Apply session overrides last. An explicit zh-CN clears a previously supplied language. */
export function resolveCalculationRequest(
  method: Method, input: Record<string, unknown>, options: SessionOptions,
  rules?: ReturnType<typeof loadGlobalRules>,
): Record<string, unknown> {
  const supportsClassics = supportsClassicalReferences(method);
  const payload = rules ? applyGlobalRulesToPayload(method, input, supportsClassics, rules) as Record<string, unknown> : input;
  const { outputLanguage, ...rest } = payload;
  const language = options.outputLanguage ?? outputLanguage;
  return {
    ...rest,
    ...(language && language !== 'zh-CN' ? { outputLanguage: language } : {}),
    ...(supportsClassics ? { prompt: { ...asRecord(payload.prompt), includeClassics: options.includeClassics } } : {}),
  };
}
