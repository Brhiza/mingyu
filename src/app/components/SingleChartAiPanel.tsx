import * as React from 'react';
import { APP_NAME } from '../../brand-config';
import { Select, toast } from '../../components/ui/index';
import { activateWebAiProfile, getActiveWebAiProfileId, loadWebAiProfiles } from '../../web/web-ai';
import type { InspirationContextMode, InspirationMethod } from '../../web/workspace/inspiration-library-data';
import { DEFAULT_SUPPLEMENTARY_VALUES, formatSupplementaryAppendix } from '../../web/workspace/supplementary-info';
import { loadStoredSingleReadings, removeStoredSingleReading, saveStoredSingleReading } from '../../web/workspace/single-reading-storage';
import { readingLabels, type AiChatMessage, type ChartFollowUp } from './shared/AiReadingBlocks';
import { ChartAiReadingPanel, type ChartReadingMemory } from './shared/ChartAiReadingPanel';
import { PromptContextDrawer } from './shared/PromptContextDrawer';
import { useWebAiSettings } from './shared/useStreamingChartReading';

export type SingleChartFollowUpItem = ChartFollowUp;

function hashPromptFingerprint(text: string): string {
  // FNV-1a 32-bit hash over normalized prompt text (stable across refreshes)
  const normalized = text.replace(/\s+/g, ' ').trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    h ^= normalized.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `r_${(h >>> 0).toString(36)}_${normalized.length}`;
}

export function buildMarkdownExport(
  messages: readonly AiChatMessage[],
): string {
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
      lines.push(`## 追问 ${qaRound}`, '', msg.content.trim(), '');
    } else {
      lines.push(msg.restarted ? '## 重新解读' : qaRound === 0 ? '## 核心盘面解读' : `## 追问回复 ${qaRound}`, '');
      if (msg.status) lines.push(`- 状态：${readingLabels[msg.status]}`, '');
      if (msg.model?.trim()) lines.push(`- 解读模型：${msg.model.trim().replace(/\s+/g, ' ')}`, '');
      lines.push(msg.content.trim(), '');
    }
  }
  return lines.join('\n').trim() + '\n';
}

function readMemory(key: string): ChartReadingMemory | undefined {
  const saved = loadStoredSingleReadings().find((item) => item.key === key);
  if (!saved) return undefined;
  let lastAssistant = saved.messages.length - 1;
  while (lastAssistant >= 0 && saved.messages[lastAssistant]?.role !== 'assistant') lastAssistant--;
  return {
    context: saved.context ?? '',
    turns: saved.messages.map(({ role, content, reasoning, model }, index) => ({
      role, content, reasoning,
      model: model ?? (lastAssistant === index && saved.model !== 'builtin' ? saved.model : undefined),
    })),
  };
}

function exportReading(turns: AiChatMessage[]) {
  const blob = new Blob([buildMarkdownExport(turns)], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const download = document.createElement('a');
  download.href = url;
  download.download = `mingyu-ai-reading-${new Date().toISOString().slice(0, 10)}.md`;
  download.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface SingleChartAiPanelProps {
  prompt: string;
  followUps?: readonly SingleChartFollowUpItem[];
  method: InspirationMethod;
  mode?: InspirationContextMode;
  onConfigure: () => void;
  contextControls?: React.ReactNode;
}

export function SingleChartAiPanel({ prompt, followUps, method, mode, onConfigure, contextControls }: SingleChartAiPanelProps) {
  const key = hashPromptFingerprint(prompt);
  const memory = React.useMemo(() => prompt ? readMemory(key) : undefined, [key, prompt]);
  const { profiles, activeProfileId } = useWebAiSettings(() => ({
    profiles: loadWebAiProfiles(), activeProfileId: getActiveWebAiProfileId(),
  }));
  const [contextOpen, setContextOpen] = React.useState(false);
  const [context, setContext] = React.useState(() => ({ ...DEFAULT_SUPPLEMENTARY_VALUES }));

  return (
    <ChartAiReadingPanel key={key}
      variant="result" prompt={prompt} followUps={followUps} initialReading={memory}
      context={formatSupplementaryAppendix(context)} onConfigure={onConfigure}
      inspiration={{ method, mode }}
      onClear={() => removeStoredSingleReading(key)}
      onSave={({ context: savedContext, turns }) => saveStoredSingleReading({
        key, updatedAt: new Date().toISOString(), context: savedContext,
        model: turns.at(-1)?.model ?? '',
        messages: turns.map(({ role, content, reasoning, model }) => ({ role, content, reasoning, model })),
      })}
      onExport={exportReading}
      headerActions={profiles.length >= 2 ? (
        <Select aria-label="切换模型配置" size="sm" value={activeProfileId ?? ''}
          options={profiles.map(({ id, name }) => ({ value: id, label: name }))}
          onValueChange={(id) => {
            try {
              const profile = activateWebAiProfile(id);
              if (profile) toast.success(`已切换至方案「${profile.name}」。`);
            } catch {
              toast.error('AI 方案切换失败，请检查浏览器存储。');
            }
          }} />
      ) : null}
      contextControls={prompt ? (
        <PromptContextDrawer values={context} onChange={setContext} open={contextOpen}
          onToggle={() => setContextOpen((open) => !open)} compactInAi />
      ) : null}>
      {contextControls}
    </ChartAiReadingPanel>
  );
}
