import * as React from 'react';
import { Bot, ChevronDown, ChevronUp, Maximize2, Minimize2, RotateCcw, Settings2, Sparkles } from 'lucide-react';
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
  onConfigure?: () => void;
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
  onConfigure,
}: FortuneAiReportSectionProps) {
  const [expanded, setExpanded] = React.useState(false);
  const [promptOpen, setPromptOpen] = React.useState(false);

  React.useEffect(() => {
    if (!aiReady && expanded) setExpanded(false);
  }, [aiReady, expanded]);

  useExpandableOverlay(expanded, () => setExpanded(false));

  if (!aiReady) {
    return (
      <Card className="grid gap-3 bg-popover p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 shrink-0 text-primary-strong" aria-hidden="true" />
          <strong className="text-[14px] font-semibold text-foreground">AI 提示词</strong>
        </div>

        <CopyButton
          variant="primary"
          size="lg"
          className="w-full justify-center"
          text={promptText}
          label="复制提示词"
          copiedLabel="已复制提示词"
          toastSuccess="已复制提示词"
          disabled={!promptText}
        />

        <ExternalAiShareButtons promptText={promptText} disabled={!promptText} size="xs" />

        <div className="border-t border-border/70 pt-2">
          <button
            type="button"
            disabled={!promptText}
            aria-expanded={promptOpen}
            onClick={() => setPromptOpen((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-primary-strong disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="inline-flex items-center gap-1">
              {promptOpen ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
              <span>{promptOpen ? '收起提示词' : '预览提示词'}</span>
            </span>
            {promptText ? (
              <small className="text-[11.5px] font-normal tabular-nums text-muted-foreground">{`${promptText.length} 字`}</small>
            ) : null}
          </button>
          {promptOpen && promptText ? (
            <pre className="mt-2 max-h-72 overflow-auto rounded-xl border border-border bg-muted p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere">
              {promptText}
            </pre>
          ) : null}
        </div>
      </Card>
    );
  }

  return (
    <>
      {expanded ? (
        <div
          className="ws-fade-in fixed inset-0 z-[1590] bg-scrim backdrop-blur-[3px]"
          aria-hidden="true"
          onClick={() => setExpanded(false)}
        />
      ) : null}
      <Card
        className={cn(
          'p-4 sm:p-5',
          expanded
            ? 'ws-dialog-in fixed inset-3 sm:inset-6 z-[1600] mx-auto flex max-w-[880px] flex-col gap-3 overflow-hidden [box-shadow:var(--surface-highlight-inset),var(--shadow-lg)]'
            : 'grid gap-3',
        )}
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="size-4 text-primary-strong" aria-hidden="true" />
            <strong className="text-[14px] font-semibold text-foreground">AI 运势对话</strong>
            {aiStatus ? (
              <span className="text-xs text-muted-foreground">{aiStatus}</span>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            {aiMessages.length > 0 && !aiStreaming ? (
              <>
                <Button variant="ghost" size="xs" disabled={!promptText || computing} title="重新解读" onClick={onGenerateReport}>
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  <span>重解</span>
                </Button>
                <Button variant="ghost" size="xs" onClick={onClearReport}>
                  <span>清空</span>
                </Button>
              </>
            ) : null}
            <CopyButton variant="ghost" size="xs" text={promptText} label="复制提示词" copiedLabel="已复制"
              toastSuccess="已复制提示词" disabled={!promptText} />
            {onConfigure ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label="配置 AI"
                title="配置 AI"
                onClick={onConfigure}
              >
                <Settings2 className="size-3.5" aria-hidden="true" />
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
          <div className={cn('flex flex-wrap items-center gap-2', expanded && 'flex-1 flex-col items-start justify-end')}>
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
            className={expanded ? 'ws-scroll-fade-y ws-scroll-fade-sm min-h-0 flex-1 overflow-y-auto pr-1' : undefined}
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
