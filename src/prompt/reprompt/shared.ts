import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { z, ZodError } from 'zod';
import { DomainError, fromZodError } from '../../core/domain-error';
import type { RuntimeContext } from '../../core/runtime-context';
import type { repromptInput } from '../../schemas/index';

type Request = z.output<typeof repromptInput>;
export type RepromptArgs = { request: Request; data: Request['result']['data']; currentTime: string; promptOptions: Request['prompt']; context?: RuntimeContext; timingMode?: FortuneTimingMode };
export type RepromptHandler = (args: RepromptArgs) => Promise<{ text: string }>;

export function requireSavedInput(data: Record<string, unknown>, message: string): asserts data is Record<string, unknown> & { input: Record<string, unknown> } {
  if (!data.input || typeof data.input !== 'object' || Array.isArray(data.input)) {
    throw new DomainError('INPUT_VALIDATION_ERROR', message, { path: 'result.data.input' });
  }
}

export function rejectPromptOptions(value: unknown, message: string) {
  if (value !== undefined) throw new DomainError('INPUT_VALIDATION_ERROR', message, { path: 'prompt' });
}

export function interpretSnapshotError(error: unknown, request: Pick<Request, 'method' | 'prompt'>): unknown {
  if (error instanceof DomainError) return error;
  if (error instanceof ZodError) {
    return fromZodError(error, request.method === 'character-query' ? ['result', 'data'] : ['result', 'data', 'input']);
  }
  // The system verifiers still use plain Error for saved-chart checks.
  if (!(error instanceof Error) || error.constructor !== Error) return error;
  const { message } = error;
  const path = 'result.data';
  const promptField = /不支持主题/.test(message) ? 'topicId'
    : /所选子主题/.test(message) ? 'subtopicId'
      : /不支持范围|提示词时间范围/.test(message) ? 'scope' : undefined;
  if (promptField || message.startsWith('提示词')) {
    const optionsPath = request.prompt !== undefined ? 'prompt' : 'result.promptOptions';
    return new DomainError('INPUT_VALIDATION_ERROR', message, {
      path: promptField ? `${optionsPath}.${promptField}` : optionsPath,
      cause: error,
    });
  }
  if (/防篡改|一致性校验失败|不一致|伪造/.test(message)) {
    const field = /抽牌时间戳/.test(message) ? '.timestamp'
      : /第 \d+ 张/.test(message) && (request.method === 'tarot' || request.method === 'lenormand')
        ? `.cards.${Number(/第 (\d+) 张/.exec(message)?.[1]) - 1}`
        : '';
    return new DomainError('REPROMPT_SNAPSHOT_TAMPERED', message, { path: path + field, cause: error });
  }
  return new DomainError('INPUT_VALIDATION_ERROR', message, { path, cause: error });
}
