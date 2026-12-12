import type { AiMessage } from '../../../ai';
import type { AiChatMessage } from './AiReadingBlocks';
import { appendPromptContext } from './PromptContextDrawer';
import type { ChartReadingMemory } from './chart-reading-persistence';
import { chartPromptMessages, formatChartReadingError, mergeChartUserMessages } from './useStreamingChartReading';

export interface BoundInspiration {
  label: string;
  prompt: string;
}

export interface ActiveStreamSnapshot {
  turns: AiChatMessage[];
  context: string;
  model: string;
  restart: boolean;
  targetKey?: string;
  content: string;
  reasoning: string;
  lastSavedFingerprint: string;
  lastSavedAt: number;
}

export interface ChartReadingAttempt {
  question?: string;
  displayContent?: string;
  restart: boolean;
  baseTurns: AiChatMessage[];
}

export interface ChartReadingRuntime {
  lastAttempt?: ChartReadingAttempt;
  boundInspiration?: BoundInspiration;
  nearBottom: boolean;
  draft: string;
  draftVersion: number;
  inspirationKey?: number;
  mounted: boolean;
  persistenceVersion: number;
  consumedAutoStart: number;
  memoryTurnsLen: number;
  activeKey?: string;
  lastReadingKey?: string;
  activeStream: ActiveStreamSnapshot | null;
}

export const STREAM_CHECKPOINT_INTERVAL_MS = 1500;

export function createChartReadingRuntime(
  readingKey: string | undefined,
  initialTurnsLen: number,
): ChartReadingRuntime {
  return {
    lastAttempt: undefined,
    boundInspiration: undefined,
    nearBottom: true,
    draft: '',
    draftVersion: 0,
    inspirationKey: undefined,
    mounted: true,
    persistenceVersion: 0,
    consumedAutoStart: 0,
    memoryTurnsLen: initialTurnsLen,
    activeKey: readingKey,
    lastReadingKey: readingKey,
    activeStream: null,
  };
}

export function toChartReadingMessages(prompt: string, context: string, turns: AiChatMessage[]): AiMessage[] {
  const messages = chartPromptMessages(appendPromptContext(prompt, context));
  for (const { role, content } of turns) {
    const last = messages.at(-1);
    if (role === 'user' && last?.role === 'user') {
      messages[messages.length - 1] = mergeChartUserMessages(last, { role, content });
    } else {
      messages.push({ role, content });
    }
  }
  const last: AiMessage | undefined = messages.at(-1);
  if (last?.role === 'user') last.submittedAt = new Date().toISOString();
  return messages;
}

export function resolveComposerSubmission(
  rawText: string,
  bound?: BoundInspiration,
): { content: string; displayContent?: string } {
  const trimmed = rawText.trim();
  if (!trimmed) return { content: '' };
  if (!bound || !trimmed.startsWith(bound.label)) {
    return { content: trimmed };
  }
  if (trimmed === bound.label) {
    return { content: bound.prompt, displayContent: bound.label };
  }
  const extra = trimmed
    .slice(bound.label.length)
    .trim()
    .replace(/^[，,：:；;、。.\-\s]+/, '')
    .trim();
  if (!extra) {
    return { content: bound.prompt, displayContent: bound.label };
  }
  return {
    content: `${bound.prompt}\n用户补充：${extra}`,
    displayContent: trimmed,
  };
}

export function flushPartialStreamSnapshot(
  runtime: ChartReadingRuntime,
  reason: 'checkpoint' | 'rescue',
  peekText: (() => { content: string; reasoning: string } | null) | undefined,
  onSave: ((memory: ChartReadingMemory, key?: string) => boolean | Promise<boolean>) | undefined,
): void {
  const snap = runtime.activeStream;
  if (!snap) return;
  const buffered = reason === 'rescue' ? peekText?.() : null;
  const content = buffered && buffered.content.length > snap.content.length ? buffered.content : snap.content;
  const reasoning = buffered && buffered.reasoning.length > snap.reasoning.length ? buffered.reasoning : snap.reasoning;
  if (!content.trim() && !reasoning.trim()) return;
  const fingerprint = `${content.length}:${reasoning.length}`;
  if (fingerprint === snap.lastSavedFingerprint) return;
  const now = Date.now();
  if (reason === 'checkpoint' && now - snap.lastSavedAt < STREAM_CHECKPOINT_INTERVAL_MS) return;
  snap.content = content;
  snap.reasoning = reasoning;
  const partialReply: AiChatMessage = {
    role: 'assistant',
    content,
    reasoning,
    model: snap.model,
    status: 'stopped',
    restarted: snap.restart && runtime.memoryTurnsLen > 0,
  };
  snap.lastSavedFingerprint = fingerprint;
  snap.lastSavedAt = now;
  void onSave?.({ context: snap.context, turns: [...snap.turns, partialReply] }, snap.targetKey);
}

export function runVersionedPersistence(
  runtime: ChartReadingRuntime,
  action: () => boolean | Promise<boolean> | undefined,
  callbacks: { onSyncSuccess?: () => void; onAsyncSuccess?: () => void; onFailure: () => void },
): void {
  const token = ++runtime.persistenceVersion;
  const result = action();
  if (result === false) {
    callbacks.onFailure();
    return;
  }
  if (result && typeof result !== 'boolean') {
    void result.then(
      (ok) => {
        if (!runtime.mounted || runtime.persistenceVersion !== token) return;
        if (!ok) {
          callbacks.onFailure();
          return;
        }
        callbacks.onAsyncSuccess?.();
      },
      () => {
        if (runtime.mounted && runtime.persistenceVersion === token) {
          callbacks.onFailure();
        }
      },
    );
    return;
  }
  callbacks.onSyncSuccess?.();
}

export function resolveStreamTerminalStatus(
  phase: 'stopped' | 'incomplete' | 'failed',
  error: unknown,
  hasPartial: boolean,
  isResult: boolean,
): string {
  if (phase === 'failed') {
    return formatChartReadingError(error, isResult ? 'single' : 'live');
  }
  if (phase === 'stopped') {
    return hasPartial ? '已停止，已收到的内容已保存。' : '已停止。';
  }
  return hasPartial ? '回答未完整结束，已保留并保存本次内容，可重试或继续追问。' : '回答未完整结束，请重试。';
}
