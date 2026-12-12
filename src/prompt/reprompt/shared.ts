import { documentPrompt, sourcePromptDocument } from '../prompt-document';
import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { z, ZodError } from 'zod';
import { DomainError, fromZodError } from '../../core/domain-error';
import type { RuntimeContext } from '../../core/runtime-context';
import type { PromptMeta } from '../prompt-meta';
import type { repromptInput } from '../../schemas/index';

type Request = z.output<typeof repromptInput>;
export type RepromptArgs = { request: Request; data: Request['result']['data']; currentTime: string; promptOptions: Request['prompt']; context?: RuntimeContext; timingMode?: FortuneTimingMode };
export type RepromptOutput = { text: string; promptMeta?: PromptMeta };
export type RepromptHandler = (args: RepromptArgs) => Promise<RepromptOutput>;

export async function withPromptMeta(
  prompt: Promise<{ text: string }> | { text: string },
  promptMeta: PromptMeta,
): Promise<RepromptOutput> {
  const resolved = await prompt;
  const doc = sourcePromptDocument(resolved);
  return doc ? documentPrompt(doc, { promptMeta }) : { ...resolved, promptMeta };
}

export function requireSavedInput(data: Record<string, unknown>, message: string): asserts data is Record<string, unknown> & { input: Record<string, unknown> } {
  if (!data.input || typeof data.input !== 'object' || Array.isArray(data.input)) {
    throw new DomainError('INPUT_VALIDATION_ERROR', message, { path: 'result.data.input' });
  }
}

export function rejectPromptOptions(value: unknown, message: string) {
  if (value !== undefined) throw new DomainError('INPUT_VALIDATION_ERROR', message, { path: 'prompt' });
}

export function interpretSnapshotError(error: unknown, request: Pick<Request, 'method' | 'prompt'>): unknown {
  if (error instanceof DomainError) {
    if (request.prompt === undefined && (error.path === 'prompt' || error.path?.startsWith('prompt.'))) {
      return new DomainError(error.code, error.message, {
        status: error.status,
        path: error.path === 'prompt' ? 'result.promptOptions' : `result.promptOptions.${error.path.slice('prompt.'.length)}`,
        issues: error.issues,
        cause: error,
      });
    }
    return error;
  }
  if (error instanceof ZodError) {
    return fromZodError(error, request.method === 'character-query' ? ['result', 'data'] : ['result', 'data', 'input']);
  }
  // Unwrapped plain Errors from inner calculateData are treated as semantic input errors on result.data.
  if (!(error instanceof Error) || error.constructor !== Error) return error;
  return new DomainError('INPUT_VALIDATION_ERROR', error.message, { path: 'result.data', cause: error });
}
