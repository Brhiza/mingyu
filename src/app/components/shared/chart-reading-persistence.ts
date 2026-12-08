import { APP_NAME } from '../../../brand-config';
import {
  loadStoredSingleReadings,
  removeStoredSingleReading,
  saveStoredSingleReading,
} from '../../../web/workspace/single-reading-storage';
import { readingLabels, type AiChatMessage } from './AiReadingBlocks';

export interface ChartReadingMemory {
  context: string;
  turns: AiChatMessage[];
}

/**
 * FNV-1a 32-bit 指纹哈希（与历史单盘存储兼容，跨刷新稳定不变）。
 */
export function hashReadingFingerprint(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    h ^= normalized.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `r_${(h >>> 0).toString(36)}_${normalized.length}`;
}

export function buildLiveReadingKey(method: string, boardSignature: string): string {
  const normalized = boardSignature.trim();
  if (!method || !normalized) return '';
  return `live_${method}_${hashReadingFingerprint(normalized)}`;
}

export function buildTimeReverseReadingKey(prompt: string): string {
  const normalized = prompt.trim();
  if (!normalized) return '';
  return `tr_${hashReadingFingerprint(normalized)}`;
}

export function buildRecordReadingKey(recordId?: string): string {
  const normalized = recordId?.trim() ?? '';
  return normalized ? `rec_${normalized}` : '';
}

export function readChartReadingMemoryWithFallback(
  primaryKey: string,
  fallbackKey?: string,
): ChartReadingMemory | undefined {
  if (primaryKey) {
    const primary = readChartReadingMemory(primaryKey);
    if (primary) return primary;
  }
  if (fallbackKey && fallbackKey !== primaryKey) {
    return readChartReadingMemory(fallbackKey);
  }
  return undefined;
}

export function readChartReadingMemory(key: string): ChartReadingMemory | undefined {
  if (!key) return undefined;
  const saved = loadStoredSingleReadings().find((item) => item.key === key);
  if (!saved) return undefined;
  let lastAssistant = saved.messages.length - 1;
  while (lastAssistant >= 0 && saved.messages[lastAssistant]?.role !== 'assistant') lastAssistant--;
  return {
    context: saved.context ?? '',
    turns: saved.messages.map(({ role, content, displayContent, reasoning, model, status, restarted }, index) => ({
      role,
      content,
      ...(displayContent ? { displayContent } : {}),
      ...(reasoning !== undefined ? { reasoning } : {}),
      ...(status ? { status } : {}),
      ...(restarted ? { restarted } : {}),
      model: model ?? (lastAssistant === index && saved.model !== 'builtin' ? saved.model : undefined),
    })),
  };
}

export function saveChartReadingMemory(key: string, memory: ChartReadingMemory): boolean | Promise<boolean> {
  if (!key || !memory.turns.length) return false;
  let lastAssistantModel = '';
  for (let i = memory.turns.length - 1; i >= 0; i--) {
    const model = memory.turns[i]?.model?.trim();
    if (memory.turns[i]?.role === 'assistant' && model) {
      lastAssistantModel = model;
      break;
    }
  }
  return saveStoredSingleReading({
    key,
    updatedAt: new Date().toISOString(),
    context: memory.context,
    model: lastAssistantModel,
    messages: memory.turns.map(({ role, content, displayContent, reasoning, model, status, restarted }) => ({
      role,
      content,
      ...(displayContent ? { displayContent } : {}),
      ...(reasoning !== undefined ? { reasoning } : {}),
      ...(model !== undefined ? { model } : {}),
      ...(status && status !== 'streaming' ? { status } : {}),
      ...(restarted ? { restarted: true } : {}),
    })),
  });
}

export function clearChartReadingMemory(key: string): boolean | Promise<boolean> {
  if (!key) return true;
  return removeStoredSingleReading(key);
}

export function buildChartReadingMarkdown(messages: readonly AiChatMessage[]): string {
  const now = new Date().toLocaleString('zh-CN', { hour12: false });
  const lines: string[] = [
    `# ${APP_NAME} · AI 盘面解读报告`,
    '',
    `- 导出时间：${now}`,
    '',
    '---',
    '',
  ];
  let qaRound = 0;
  for (const msg of messages) {
    if (msg.role === 'user') {
      qaRound += 1;
      lines.push(`## 追问 ${qaRound}`, '', (msg.displayContent ?? msg.content).trim(), '');
    } else {
      lines.push(msg.restarted ? '## 重新解读' : qaRound === 0 ? '## 核心盘面解读' : `## 追问回复 ${qaRound}`, '');
      if (msg.status) lines.push(`- 状态：${readingLabels[msg.status]}`, '');
      if (msg.model?.trim()) lines.push(`- 解读模型：${msg.model.trim().replace(/\s+/g, ' ')}`, '');
      lines.push(msg.content.trim(), '');
    }
  }
  return lines.join('\n').trim() + '\n';
}

export function exportChartReadingMarkdown(turns: readonly AiChatMessage[]) {
  const blob = new Blob([buildChartReadingMarkdown(turns)], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const download = document.createElement('a');
  download.href = url;
  download.download = `mingyu-ai-reading-${new Date().toISOString().slice(0, 10)}.md`;
  download.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
