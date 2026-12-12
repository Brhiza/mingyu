import * as React from 'react';
import { Select, toast } from '../../components/ui/index';
import { activateWebAiProfile, getActiveWebAiProfileId, loadWebAiProfiles } from '../../web/web-ai';
import type { SynastryRelationship } from '../../systems/focus-presets';
import type { InspirationContextMode, InspirationMethod } from '../../web/workspace/inspiration-library-data';
import type { ChartFollowUp } from './shared/AiReadingBlocks';
import { ChartAiReadingPanel, type ChartReadingCopyAction, type ChartReadingExpandAction } from './shared/ChartAiReadingPanel';
import {
  buildChartReadingMarkdown,
  buildRecordReadingKey,
  clearChartReadingMemory,
  exportChartReadingMarkdown,
  hashReadingFingerprint,
  readChartReadingMemoryWithFallback,
  saveChartReadingMemory,
} from './shared/chart-reading-persistence';
import { useWebAiSettings } from './shared/useStreamingChartReading';

export type SingleChartFollowUpItem = ChartFollowUp;

export { buildChartReadingMarkdown as buildMarkdownExport };

export interface SingleChartAiPanelProps {
  prompt: string;
  recordId?: string;
  followUps?: readonly SingleChartFollowUpItem[];
  method: InspirationMethod;
  mode?: InspirationContextMode;
  compatRelationship?: SynastryRelationship;
  onConfigure: () => void;
  onBackToBoard?: () => void;
  copyPrompt?: ChartReadingCopyAction;
  expandControl?: ChartReadingExpandAction;
  initialQuestion?: string;
  autoStartToken?: number;
  autoStartPending?: boolean;
  onAutoStartConsumed?: (token: number) => void;
  children?: React.ReactNode;
}

export function SingleChartAiPanel({
  prompt, recordId, followUps, method, mode, compatRelationship, onConfigure,
  onBackToBoard, copyPrompt, expandControl,
  initialQuestion, autoStartToken, autoStartPending, onAutoStartConsumed,
  children,
}: SingleChartAiPanelProps) {
  const promptKey = prompt ? hashReadingFingerprint(prompt) : '';
  const [stableSignature, setStableSignature] = React.useState(promptKey);
  React.useEffect(() => {
    if (promptKey) setStableSignature(promptKey);
  }, [promptKey]);
  const recordKey = buildRecordReadingKey(recordId);
  const readingKey = recordKey || promptKey;
  const memory = React.useMemo(
    () => readChartReadingMemoryWithFallback(recordKey, promptKey),
    [promptKey, recordKey],
  );
  const { profiles, activeProfileId } = useWebAiSettings(() => ({
    profiles: loadWebAiProfiles(), activeProfileId: getActiveWebAiProfileId(),
  }));

  return (
    <ChartAiReadingPanel
      variant="result"
      readingKey={readingKey}
      boardSignature={stableSignature || undefined}
      prompt={prompt}
      followUps={followUps}
      initialReading={memory}
      onConfigure={onConfigure}
      onBackToBoard={onBackToBoard}
      copyPrompt={copyPrompt}
      expandControl={expandControl}
      initialQuestion={initialQuestion}
      autoStartToken={autoStartToken}
      autoStartPending={autoStartPending}
      onAutoStartConsumed={onAutoStartConsumed}
      inspiration={{ method, mode, compatRelationship }}
      onClear={(clearKey) => {
        const res = clearChartReadingMemory(clearKey ?? readingKey);
        if (recordKey && promptKey && recordKey !== promptKey) {
          void clearChartReadingMemory(promptKey);
        }
        return res;
      }}
      onSave={(savedMemory, saveKey) => saveChartReadingMemory(saveKey ?? readingKey, savedMemory)}
      onExport={exportChartReadingMarkdown}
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
          }}
        />
      ) : undefined}
    >
      {children}
    </ChartAiReadingPanel>
  );
}
