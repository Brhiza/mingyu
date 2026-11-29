import { Bot, Check, Copy, Loader2, Send, Sparkles, Square } from 'lucide-react';
import { Button, Card, Input } from '../../../components/ui';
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
    <Card className="grid gap-3 bg-[var(--surface-base)] p-3 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-[var(--accent-strong)]" aria-hidden="true" />
          <strong className="text-[14px] font-bold text-[var(--text-strong)]">AI 运势对话</strong>
          {aiStatus ? (
            <span className="text-[11.5px] text-[var(--text-muted)]">{aiStatus}</span>
          ) : null}
        </div>

        {aiMessages.length > 0 && !aiStreaming ? (
          <Button variant="ghost" size="xs" onClick={onClearReport}>
            <span>清空</span>
          </Button>
        ) : null}
      </div>

      {aiMessages.length === 0 ? (
        <div className="flex flex-wrap items-center gap-2">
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
        <div className="grid gap-2.5">
          {aiMessages.map((msg, idx) => (
            <div
              key={idx}
              className={cn(
                'rounded-[12px] border p-3 text-xs',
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
                    <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>正在思考回复…</span>
                    </div>
                  )}
                </>
              ) : (
                <p className="m-0 whitespace-pre-wrap leading-relaxed">{msg.content}</p>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-1.5 border-t border-[var(--border-soft)] pt-2.5">
        <Input
          type="text"
          value={followupDraft}
          aria-label="向 AI 提问本期运势"
          onChange={(e) => onChangeFollowupDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              onSendFollowup();
            }
          }}
          placeholder="直接向 AI 提问，例如：这段时间工作或感情需要注意什么？"
          className="h-9 flex-1 text-xs"
          disabled={aiStreaming}
        />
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
    </Card>
  );
}
