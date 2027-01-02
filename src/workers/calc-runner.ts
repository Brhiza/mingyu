import { warnDev } from '../lib/dev-log';
import { retryableModule } from '../lib/retryable-module';
import type { PromptGuidanceOptions } from '../prompt/prompt-guidance';
import type { PromptProfile } from '../prompt/prompt-profile';
import type { FortuneTimingMode } from '../router-model/fortune-timing-provider';
import type { Method } from '../schemas/index';

export interface RunCalculateInBackgroundOptions {
  promptGuidance?: PromptGuidanceOptions;
  promptProfile?: PromptProfile;
  timingMode?: FortuneTimingMode;
  signal?: AbortSignal;
}

function buildRuntimeContext(options: RunCalculateInBackgroundOptions) {
  if (!options.promptGuidance && !options.promptProfile && !options.signal) {
    return undefined;
  }
  return {
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.promptGuidance ? { promptGuidance: options.promptGuidance } : {}),
    ...(options.promptProfile ? { promptProfile: options.promptProfile } : {}),
  };
}

function loadModule<M extends object>(load: () => Promise<M>, entry: keyof M, message: string) {
  const loader = retryableModule(async () => {
    const mod = await load();
    if (!mod?.[entry]) throw new Error(message);
    return mod;
  });
  return () => loader.load();
}

const loadCalculateModule = loadModule(() => import('../calculate'), 'calculate', '算盘加载失败，请稍后重试。');
const loadRepromptModule = loadModule(() => import('../reprompt'), 'reprompt', '追问加载失败，请稍后重试。');
const loadInputErrorModule = loadModule(() => import('../core/input-error'), 'formatInputError', '错误提示加载失败，请稍后重试。');

async function normalizeExecutionError(err: unknown): Promise<Error> {
  try {
    const { formatInputError } = await loadInputErrorModule();
    return new Error(formatInputError(err), { cause: err });
  } catch {
    return err instanceof Error && /[\u3400-\u9fff]/.test(err.message)
      ? err : new Error('计算失败，请稍后重试。', { cause: err });
  }
}

/**
 * 静默预加载计算引擎入口及可选的目标术数分片，仅拉取代码模块，不执行运算。
 */
export function preloadCalculateEngine(method?: Method): void {
  void loadCalculateModule()
    .then((mod) => (method ? mod.preloadMethodCalculator?.(method) : undefined))
    .catch((err) => {
      warnDev('calc-runner', `预加载算盘模块失败（${method ?? 'entry'}）`, err);
    });
}

/**
 * 浏览器端直接按需动态导入单术数分片并在当前线程完成排盘（仅耗时 1~15ms），
 * 避免后台 Worker 线程冷启动与无预加载串行拉包导致的额外等待。
 */
export async function runCalculateInBackground<T = unknown>(
  method: Method,
  payload: unknown,
  options: RunCalculateInBackgroundOptions = {},
): Promise<T> {
  options.signal?.throwIfAborted();
  try {
    const { calculate } = await loadCalculateModule();
    options.signal?.throwIfAborted();
    const result = await calculate(
      method,
      payload,
      buildRuntimeContext(options),
      options.timingMode !== undefined ? { timingMode: options.timingMode } : undefined,
    );
    options.signal?.throwIfAborted();
    return result as T;
  } catch (err) {
    options.signal?.throwIfAborted();
    const formatted = await normalizeExecutionError(err);
    options.signal?.throwIfAborted();
    throw formatted;
  }
}

/**
 * 在当前线程按需动态导入追问处理模块并基于已有结果完成重排/追问。
 */
export async function runRepromptInBackground<T = unknown>(
  payload: unknown,
  options: RunCalculateInBackgroundOptions = {},
): Promise<T> {
  options.signal?.throwIfAborted();
  try {
    const { reprompt } = await loadRepromptModule();
    options.signal?.throwIfAborted();
    const result = (await reprompt(
      payload,
      buildRuntimeContext(options),
      options.timingMode !== undefined ? { timingMode: options.timingMode } : undefined,
    )) as T;
    options.signal?.throwIfAborted();
    return result;
  } catch (err) {
    options.signal?.throwIfAborted();
    const formatted = await normalizeExecutionError(err);
    options.signal?.throwIfAborted();
    throw formatted;
  }
}
