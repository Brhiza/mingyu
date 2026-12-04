import * as React from 'react';
import { Bot, Maximize2, Minimize2, Sparkles } from 'lucide-react';
import { Button, Card, CopyButton } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import {
  AiFollowupComposer,
  AiMessageList,
  useExpandableOverlay,
  type AiChatMessage,
} from '../shared/AiReadingBlocks';
import { ExternalAiShareButtons } from '../shared/ExternalAiShareButtons';

export interface FortuneAiReportSectionProps {
  aiReady: boolean;
  promptText: string;
  computing: boolean;
  aiStatus: string;
  aiStreaming: boolean;
  aiMessages: ReadonlyArray<AiChatMessage>;
  followupDraft: string;
  onChangeFollowupDraft: (next: string) => void;
  onGenerateReport: () => void;
  onStopStreaming: () => void;
  onClearReport: () => void;
  onSendFollowup: () => void;
}

export function FortuneAiReportSection({
  aiReady,
  promptText,
  computing,
  aiStatus,
  aiStreaming,
  aiMessages,
  followupDraft,
  onChangeFollowupDraft,
  onGenerateReport,
  onStopStreaming,
  onClearReport,
  onSendFollowup,
}: FortuneAiReportSectionProps) {
  const [expanded, setExpanded] = React.useState(false);

  React.useEffect(() => {
    if (!aiReady && expanded) setExpanded(false);
  }, [aiReady, expanded]);

  useExpandableOverlay(expanded, () => setExpanded(false));

  if (!aiReady) {
    return (
      <Card className="grid gap-2.5 rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] p-3 sm:p-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
          <strong className="text-[13.5px] font-extrabold text-[var(--text-strong)]">AI 提示词</strong>
        </div>

        <CopyButton
          variant="primary"
          size="md"
          className="min-h-[42px] w-full justify-center font-bold shadow-[0_6px_18px_var(--accent-soft-strong)]"
          text={promptText}
          label="复制提示词"
          copiedLabel="已复制提示词"
          toastSuccess="已复制提示词"
          disabled={!promptText}
        />

        <ExternalAiShareButtons promptText={promptText} disabled={!promptText} size="xs" />
      </Card>
    );
  }

  return (
    <>
      {expanded ? (
        <div
          className="fixed inset-0 z-[1590] bg-[rgba(18,14,10,0.42)] backdrop-blur-[2px]"
          aria-hidden="true"
          onClick={() => setExpanded(false)}
        />
      ) : null}
      <Card
        className={cn(
          'bg-[var(--surface-base)] p-3 sm:p-5',
          expanded
            ? 'fixed inset-3 sm:inset-6 z-[1600] mx-auto flex max-w-[880px] flex-col gap-3 overflow-hidden shadow-2xl'
            : 'grid gap-3',
        )}
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-[var(--accent-strong)]" aria-hidden="true" />
            <strong className="text-[14px] font-bold text-[var(--text-strong)]">AI 运势对话</strong>
            {aiStatus ? (
              <span className="text-[11.5px] text-[var(--text-muted)]">{aiStatus}</span>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            {aiMessages.length > 0 && !aiStreaming ? (
              <Button variant="ghost" size="xs" onClick={onClearReport}>
                <span>清空</span>
              </Button>
            ) : null}
            <Button
              variant="secondary"
              size="xs"
              aria-label={expanded ? '还原对话' : '放大对话'}
              aria-pressed={expanded}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? (
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{expanded ? '还原' : '放大'}</span>
            </Button>
          </div>
        </div>

        {aiMessages.length === 0 ? (
          <div className={cn('flex flex-wrap items-center gap-2', expanded && 'flex-1 content-start')}>
            <button
              type="button"
              disabled={!promptText || computing || aiStreaming}
              onClick={onGenerateReport}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-contrast)] bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-deep)] transition-colors hover:border-[var(--accent-strong)] disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>整体解读本期运势</span>
            </button>
          </div>
        ) : (
          <AiMessageList
            messages={aiMessages}
            variant="card"
            className={expanded ? 'min-h-0 flex-1 overflow-y-auto pr-1' : undefined}
          />
        )}

        <AiFollowupComposer
          value={followupDraft}
          onChange={onChangeFollowupDraft}
          onSend={onSendFollowup}
          onStop={onStopStreaming}
          streaming={aiStreaming}
          sendDisabled={!followupDraft.trim() || !promptText || computing}
          ariaLabel="向 AI 提问本期运势"
          variant="card"
        />
      </Card>
    </>
  );
}
