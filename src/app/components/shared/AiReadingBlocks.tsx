import { IconLabelButton } from './IconLabelButton';
import * as React from 'react';
import { Loader2, Send, Square } from 'lucide-react';
import { Button, CopyButton } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { AgentMarkdown } from '../AgentMarkdown';

export const readingLabels = {
  streaming: '生成中…', stopped: '已停止', incomplete: '未完整结束', failed: '请求中断',
} as const;

export interface ChartFollowUp {
  label: string;
  question: string;
  reason?: string;
}

export function AiFollowUpSuggestions({ items, onSelect }: {
  items: readonly ChartFollowUp[];
  onSelect: (question: string) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5" aria-label="快捷追问建议">
      {items.slice(0, 4).map(({ label, question, reason }) => (
        <Button key={question} type="button" variant="secondary" size="xs"
          title={reason || question} onClick={() => onSelect(question)}>
          {label}
        </Button>
      ))}
    </div>
  );
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
  status?: 'streaming' | 'stopped' | 'incomplete' | 'failed';
  reasoning?: string;
  model?: string;
  restarted?: boolean;
}

/**
 * 放大浮层通用 Hook：处理 Esc 关闭与展开期间锁住底层页面滚动。
 */
export function useExpandableOverlay(active: boolean, onClose: () => void) {
  React.useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [active, onClose]);
}

export interface AiMessageListProps {
  messages: ReadonlyArray<AiChatMessage>;
  variant?: 'card' | 'dock' | 'result';
  assistantLabel?: string;
  thinkingText?: string;
  className?: string;
}

/**
 * 通用嵌入式 AI 对话消息列表：统一渲染用户气泡、AI Markdown 回复、思考中状态与复制回复按钮。
 */
export function AiMessageList({
  messages,
  variant = 'card',
  assistantLabel = 'AI',
  thinkingText = '正在思考回复…',
  className,
}: AiMessageListProps) {
  const isDock = variant === 'dock';
  const isResult = variant === 'result';

  const content = messages.map((msg, idx) => {
    const itemCls = isResult
      ? cn('ai-message grid min-w-0 gap-1.5 rounded-xl', `ai-message-${msg.role}`, msg.status === 'streaming' && 'is-streaming')
      : isDock
      ? cn('live-dock-ai-msg', msg.role === 'user' ? 'is-user' : 'is-assistant')
      : cn(
          'text-[14.5px] leading-[1.75]',
          msg.role === 'user'
            ? 'ml-auto max-w-[88%] rounded-[14px] rounded-br-[4px] border border-[var(--border-contrast)] bg-[var(--state-selected-surface)] px-3.5 py-2.5 text-[var(--text-strong)]'
            : cn('px-0.5 py-1', idx > 0 && 'border-t border-[var(--border-soft)] pt-3'),
        );

    return (
      <article key={idx} className={itemCls}>
        {msg.role === 'assistant' ? (
          <>
            <div
              className={
                isResult ? 'ai-message-meta flex items-center justify-between gap-2' : isDock
                  ? 'live-dock-ai-msg-head'
                  : 'mb-1.5 flex items-center justify-between'
              }
            >
              {isDock ? (
                <span>{assistantLabel}</span>
              ) : (
                <strong className="text-[11px] font-bold text-[var(--text-muted)]">
                  {assistantLabel}
                </strong>
              )}
              {msg.status ? <span className="ai-streaming-badge">{readingLabels[msg.status]}</span> : null}
              {msg.content && msg.status !== 'streaming' ? (
                <CopyButton
                  variant="inline"
                  showIcon={!isDock}
                  text={msg.content}
                  label="复制回复"
                  copiedLabel="已复制"
                  className={isDock ? 'live-dock-inline-link' : undefined}
                />
              ) : null}
            </div>
            {msg.reasoning ? (
              <details className="mb-2 rounded-lg border border-[var(--border-soft)] px-2.5 py-1.5 text-xs"
                open={msg.status === 'streaming' && !msg.content}>
                <summary>{msg.status === 'streaming' && !msg.content ? '思考中…' : '思考过程'}</summary>
                <p className="whitespace-pre-wrap">{msg.reasoning}</p>
              </details>
            ) : null}
            {msg.content ? msg.status === 'streaming' ? (
              <p className="m-0 whitespace-pre-wrap break-words">{msg.content}</p>
            ) : (
              <AgentMarkdown content={msg.content} className={isResult ? 'ai-message-body' : undefined} />
            ) : msg.status === 'streaming' && !msg.reasoning ? (
              <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>{thinkingText}</span>
              </div>
            ) : null}
          </>
        ) : (
          <p
            className={
              isDock
                ? 'm-0 whitespace-pre-wrap text-[12.5px] leading-relaxed'
                : 'm-0 whitespace-pre-wrap text-[13.5px] leading-relaxed'
            }
          >
            {msg.content}
          </p>
        )}
      </article>
    );
  });

  if (isDock || isResult) {
    return <>{content}</>;
  }

  return <div className={cn('grid content-start gap-2.5', className)}>{content}</div>;
}

export interface AiFollowupComposerProps {
  value: string;
  onChange: (next: string) => void;
  onSend: () => void;
  onStop: () => void;
  streaming: boolean;
  sendDisabled?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  rows?: number;
  variant?: 'card' | 'dock' | 'result';
  stopPropagationOnEnter?: boolean;
  leftAction?: React.ReactNode;
  sendLabel?: string;
  inputId?: string;
  sendId?: string;
  inputDisabled?: boolean;
  showStop?: boolean;
}

/**
 * 通用 AI 追问输入框：统一 Enter 发送 / Shift+Enter 换行 / 输入法组词保护与停止按钮切换。
 */
export function AiFollowupComposer({
  value,
  onChange,
  onSend,
  onStop,
  streaming,
  sendDisabled = false,
  ariaLabel = '向 AI 提问',
  placeholder = '直接向 AI 提问，Enter 发送 / Shift+Enter 换行…',
  rows = 3,
  variant = 'card',
  stopPropagationOnEnter = false,
  leftAction,
  sendLabel = '发送',
  inputId,
  sendId,
  inputDisabled = false,
  showStop = true,
}: AiFollowupComposerProps) {
  const isDock = variant === 'dock';
  const isResult = variant === 'result';

  return (
    <div
      className={
        isResult ? 'ai-followup-composer grid gap-2 rounded-xl border border-border bg-card px-3.5 py-3 focus-within:border-ring' : isDock
          ? 'live-dock-chat-composer'
          : 'flex shrink-0 flex-col gap-2 rounded-[14px] border border-[var(--border-soft)] bg-[var(--surface-input)] p-3 transition-colors focus-within:border-[var(--accent-strong)]'
      }
    >
      <textarea
        id={inputId}
        rows={rows}
        value={value}
        aria-label={ariaLabel}
        placeholder={placeholder}
        disabled={inputDisabled || (streaming && !isResult)}
        className={
          isDock
            ? 'workspace-ui-control live-dock-chat-input'
            : 'min-h-[84px] w-full resize-y border-0 bg-transparent p-0 text-[14px] leading-[1.6] text-[var(--text-strong)] outline-none'
        }
        onChange={(e) => onChange(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (!streaming && !sendDisabled && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (stopPropagationOnEnter) e.stopPropagation();
            onSend();
          }
        }}
      />
      <div className={isResult ? 'ai-followup-actions flex items-center justify-end gap-2' : isDock ? 'live-dock-chat-send' : 'flex items-center justify-end gap-2'}>
        {leftAction}
        {streaming && showStop ? (
          <IconLabelButton icon={Square} decorative variant="destructive" size="sm" onClick={onStop}>
            停止
          </IconLabelButton>
        ) : (
          <IconLabelButton icon={Send} decorative variant="primary" size="sm" id={sendId}
            disabled={sendDisabled || streaming} onClick={onSend}>{sendLabel}</IconLabelButton>
        )}
      </div>
    </div>
  );
}
