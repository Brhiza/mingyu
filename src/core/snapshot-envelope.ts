import type { RuntimeContext } from './runtime-context';

export interface CompactableCalculationResult {
  [key: string]: unknown;
  version: string;
  method: string;
  currentTime: string;
  data: Record<string, unknown>;
  summary?: unknown;
  prompt: { text: string };
  timeBasis?: unknown;
  pointTimeInput?: unknown;
  promptOptions?: unknown;
  outputLanguage?: string;
  snapshotQuestion?: string;
}

export type RepromptEnvelope = Pick<
  CompactableCalculationResult,
  'version' | 'method' | 'currentTime' | 'timeBasis' | 'pointTimeInput' | 'promptOptions' | 'outputLanguage' | 'snapshotQuestion'
>;

export function buildRebuildDigestPayload(envelope: RepromptEnvelope, data: Record<string, unknown>) {
  return {
    version: envelope.version,
    method: envelope.method,
    currentTime: envelope.currentTime,
    timeBasis: envelope.timeBasis,
    pointTimeInput: envelope.pointTimeInput,
    promptOptions: envelope.promptOptions,
    outputLanguage: envelope.outputLanguage,
    snapshotQuestion: envelope.method === 'minglu' ? envelope.snapshotQuestion : undefined,
    data,
  };
}

export function repromptSnapshot(result: CompactableCalculationResult) {
  return buildRebuildDigestPayload(result, result.data);
}

interface FreshRemoteSnapshot {
  signature: string;
  context?: RuntimeContext;
  timingMode?: string;
}

const freshRemoteSnapshots = new WeakMap<CompactableCalculationResult, FreshRemoteSnapshot>();

/** 记录刚由远程上下文计算产出的原始结果签名，供首次精简转换免重复重建。 */
export function recordFreshRemoteSnapshot(
  result: CompactableCalculationResult,
  context?: RuntimeContext,
  timingMode?: string,
): void {
  freshRemoteSnapshots.set(result, {
    signature: JSON.stringify(repromptSnapshot(result)),
    context,
    timingMode,
  });
}

/** 校验并一次性消费刚计算产出的远程结果签名；任何克隆、篡改或二次打包都会回退到完整重算核验。 */
export function consumeFreshRemoteSnapshot(
  result: CompactableCalculationResult,
  signature: string,
  context?: RuntimeContext,
  timingMode?: string,
): boolean {
  return takeFreshRemoteSnapshotSignature(result, context, timingMode) === signature;
}

/** 消费与原计算上下文、时序模式绑定的签名，供调用方可变结果的精简路径核验。 */
export function takeFreshRemoteSnapshotSignature(
  result: CompactableCalculationResult,
  context?: RuntimeContext,
  timingMode?: string,
): string | undefined {
  const recorded = freshRemoteSnapshots.get(result);
  if (!recorded) return undefined;
  freshRemoteSnapshots.delete(result);
  return recorded.context === context && recorded.timingMode === timingMode
    ? recorded.signature
    : undefined;
}
