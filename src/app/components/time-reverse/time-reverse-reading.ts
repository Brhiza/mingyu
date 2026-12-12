import type { AiMessage } from '../../../ai';
import type { AiChatMessage } from '../shared/AiReadingBlocks';
import {
  buildTimeReverseReadingKey,
  readChartReadingMemory,
  saveChartReadingMemory,
} from '../shared/chart-reading-persistence';

export interface TimeReverseStreamSnapshot {
  readingKey: string;
  messages: AiMessage[];
  content: string;
  lastSavedFingerprint: string;
  lastSavedAt: number;
}

const STREAM_CHECKPOINT_INTERVAL_MS = 1500;

export function toTimeReverseReadingTurns(
  messages: readonly AiMessage[],
  lastStatus?: 'stopped' | 'incomplete' | 'failed',
): AiChatMessage[] {
  return messages.slice(1).map((msg, idx, arr) => ({
    role: msg.role === 'assistant' ? 'assistant' : 'user',
    content: msg.content,
    ...(idx === arr.length - 1 && msg.role === 'assistant' && lastStatus ? { status: lastStatus } : {}),
  }));
}

export function flushTimeReverseStreamSnapshot(
  snapshot: TimeReverseStreamSnapshot | null,
  reason: 'checkpoint' | 'rescue',
): void {
  if (!snapshot || !snapshot.readingKey || !snapshot.content.trim()) return;
  const fingerprint = String(snapshot.content.length);
  if (fingerprint === snapshot.lastSavedFingerprint) return;
  const now = Date.now();
  if (reason === 'checkpoint' && now - snapshot.lastSavedAt < STREAM_CHECKPOINT_INTERVAL_MS) return;
  snapshot.lastSavedFingerprint = fingerprint;
  snapshot.lastSavedAt = now;
  const merged: AiMessage[] = [...snapshot.messages, { role: 'assistant', content: snapshot.content }];
  void saveChartReadingMemory(snapshot.readingKey, {
    context: '',
    turns: toTimeReverseReadingTurns(merged, 'stopped'),
  });
}

export function restoreTimeReverseConversation(promptText: string): AiMessage[] | null {
  const saved = readChartReadingMemory(buildTimeReverseReadingKey(promptText));
  if (!saved?.turns.length) return null;
  return [
    { role: 'user', content: promptText },
    ...saved.turns.map(({ role, content }) => ({ role, content })),
  ];
}

export function resolveTimeReverseTerminalStatus(
  phase: 'completed' | 'incomplete' | 'stopped' | 'failed',
  hasText: boolean,
  finishReason?: string,
  error?: unknown,
): string {
  if (phase === 'completed') {
    return '逆推分析完成，可继续在下方补充细节或回答校验问题。';
  }
  if (phase === 'stopped') {
    return hasText ? '已停止生成，已收到的内容已保存。' : '已停止生成。';
  }
  if (phase === 'incomplete') {
    return `回答未完整结束（${finishReason ?? 'unknown'}），已保留并保存本次内容，可重试或继续追问。`;
  }
  return error instanceof TypeError
    ? '无法连接模型服务，请检查接口地址、网络及跨域设置。'
    : error instanceof Error
      ? error.message
      : '模型请求失败。';
}
