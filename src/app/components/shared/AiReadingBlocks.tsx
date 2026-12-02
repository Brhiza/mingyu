import * as React from 'react';
import { Loader2, Send, Square } from 'lucide-react';
import { Button, CopyButton } from '../../../components/ui';
import { cn } from '../../../lib/utils';
import { AgentMarkdown } from '../AgentMarkdown';

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
  status?: 'streaming';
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
  variant?: 'card' | 'dock';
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

  const content = messages.map((msg, idx) => {
    const itemCls = isDock
      ? cn('live-dock-ai-msg', msg.role === 'user' ? 'is-user' : 'is-assistant')
      : cn(
          'text-[14.5px] leading-[1.75]',
          msg.role === 'user'
            ? 'ml-auto max-w-[88%] rounded-[14px] rounded-br-[4px] border border-[var(--border-contrast)] bg-[var(--state-selected-surface)] px-3.5 py-2.5 text-[var(--text-strong)]'
            : cn('px-0.5 py-1', idx > 0 && 'border-t border-[var(--border-soft)] pt-3'),
        );

    return (
      <div key={idx} className={itemCls}>
        {msg.role === 'assistant' ? (
          <>
            <div
              className={
                isDock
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
            {msg.content ? msg.status === 'streaming' ? (
              <p className="m-0 whitespace-pre-wrap break-words">{msg.content}</p>
            ) : (
              <AgentMarkdown content={msg.content} />
            ) : (
              <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>{thinkingText}</span>
              </div>
            )}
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
      </div>
    );
  });

  if (isDock) {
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
  variant?: 'card' | 'dock';
  stopPropagationOnEnter?: boolean;
  leftAction?: React.ReactNode;
  sendLabel?: string;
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
}: AiFollowupComposerProps) {
  const isDock = variant === 'dock';

  return (
    <div
      className={
        isDock
          ? 'live-dock-chat-composer'
          : 'flex shrink-0 flex-col gap-2 rounded-[14px] border border-[var(--border-soft)] bg-[var(--surface-input)] p-3 transition-colors focus-within:border-[var(--accent-strong)]'
      }
    >
      <textarea
        rows={rows}
        value={value}
        aria-label={ariaLabel}
        placeholder={placeholder}
        disabled={streaming}
        className={
          isDock
            ? 'workspace-ui-control live-dock-chat-input'
            : 'min-h-[84px] w-full resize-y border-0 bg-transparent p-0 text-[14px] leading-[1.6] text-[var(--text-strong)] outline-none'
        }
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (stopPropagationOnEnter) e.stopPropagation();
            onSend();
          }
        }}
      />
      <div className={isDock ? 'live-dock-chat-send' : 'flex items-center justify-end gap-2'}>
        {leftAction}
        {streaming ? (
          <Button type="button" variant="destructive" size="sm" onClick={onStop}>
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
            <span>停止</span>
          </Button>
        ) : (
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={sendDisabled}
            onClick={onSend}
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{sendLabel}</span>
          </Button>
        )}
      </div>
    </div>
  );
}
