import * as React from 'react';
import { Bot, Check, Copy, Loader2, Maximize2, Minimize2, Send, Sparkles, Square } from 'lucide-react';
import { Button, Card } from '../../../components/ui';
import { cn } from '../../../lib/utils';
import { AgentMarkdown } from '../AgentMarkdown';
import { ExternalAiShareButtons } from '../shared/ExternalAiShareButtons';

export interface FortuneAiReportSectionProps {
  aiReady: boolean;
  promptText: string;
  computing: boolean;
  copiedPrompt: boolean;
  copiedReport: boolean;
  aiStatus: string;
  aiStreaming: boolean;
  aiMessages: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>;
  followupDraft: string;
  onChangeFollowupDraft: (next: string) => void;
  onCopyPrompt: () => void;
  onCopyReport: (text: string) => void;
  onGenerateReport: () => void;
  onStopStreaming: () => void;
  onClearReport: () => void;
  onSendFollowup: () => void;
}

export function FortuneAiReportSection({
  aiReady,
  promptText,
  computing,
  copiedPrompt,
  copiedReport,
  aiStatus,
  aiStreaming,
  aiMessages,
  followupDraft,
  onChangeFollowupDraft,
  onCopyPrompt,
  onCopyReport,
  onGenerateReport,
  onStopStreaming,
  onClearReport,
  onSendFollowup,
}: FortuneAiReportSectionProps) {
  const [expanded, setExpanded] = React.useState(false);

  React.useEffect(() => {
    if (!aiReady && expanded) setExpanded(false);
  }, [aiReady, expanded]);

  React.useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [expanded]);

  if (!aiReady) {
    return (
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={!promptText}
          onClick={onCopyPrompt}
        >
          {copiedPrompt ? <Check className="h-3.5 w-3.5 text-[var(--success-text)]" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copiedPrompt ? '已复制' : '复制提示词'}</span>
        </Button>
        <ExternalAiShareButtons promptText={promptText} disabled={!promptText} size="sm" />
      </div>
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
          <div className={cn('grid content-start gap-2.5', expanded && 'min-h-0 flex-1 overflow-y-auto pr-1')}>
            {aiMessages.map((msg, idx) => (
              <div
                key={idx}
                className={cn(
                  'rounded-[12px] border p-3.5 sm:p-4 text-[14px] leading-[1.72]',
                  msg.role === 'user'
                    ? 'ml-auto max-w-[88%] border-[var(--border-contrast)] bg-[var(--state-selected-surface)] text-[var(--text-strong)]'
                    : 'border-[var(--border-soft)] bg-[var(--surface-elevated-strong)]',
                )}
              >
                {msg.role === 'assistant' ? (
                  <>
                    <div className="mb-1.5 flex items-center justify-between">
                      <strong className="text-[11px] font-bold text-[var(--text-muted)]">AI</strong>
                      {msg.content ? (
                        <button
                          type="button"
                          onClick={() => onCopyReport(msg.content)}
                          className="inline-flex items-center gap-1 border-0 bg-transparent p-0 text-[11px] font-semibold text-[var(--accent-strong)] cursor-pointer hover:underline"
                        >
                          {copiedReport ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          <span>{copiedReport ? '已复制' : '复制回复'}</span>
                        </button>
                      ) : null}
                    </div>
                    {msg.content ? (
                      <AgentMarkdown content={msg.content} />
                    ) : (
                      <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>正在思考回复…</span>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="m-0 whitespace-pre-wrap text-[13.5px] leading-relaxed">{msg.content}</p>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex shrink-0 flex-col gap-2 border-t border-[var(--border-soft)] pt-2.5">
          <textarea
            rows={2}
            value={followupDraft}
            aria-label="向 AI 提问本期运势"
            onChange={(e) => onChangeFollowupDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onSendFollowup();
              }
            }}
            placeholder="直接向 AI 提问，Enter 发送 / Shift+Enter 换行…"
            className="w-full resize-none rounded-[10px] border border-[var(--border-soft)] bg-[var(--surface-input)] px-3 py-2 text-[13.5px] leading-relaxed text-[var(--text-strong)] outline-none focus:border-[var(--accent)]"
            disabled={aiStreaming}
          />
          <div className="flex justify-end">
            {aiStreaming ? (
              <Button variant="destructive" size="sm" onClick={onStopStreaming}>
                <Square className="h-3.5 w-3.5" />
                <span>停止</span>
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                disabled={!followupDraft.trim() || !promptText || computing}
                onClick={onSendFollowup}
              >
                <Send className="h-3.5 w-3.5" />
                <span>发送</span>
              </Button>
            )}
          </div>
        </div>
      </Card>
    </>
  );
}
