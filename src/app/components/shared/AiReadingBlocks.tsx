import { IconLabelButton } from './IconLabelButton';
import * as React from 'react';
import { ArrowUp, Loader2, Send, Square } from 'lucide-react';
import { Button, CopyButton } from '../../../components/ui/index';
import { hasOpenBaseOrNestedDialog } from '../../../components/ui/select-utils';
import { cn } from '../../../lib/utils';
import { AgentMarkdown } from '../AgentMarkdown';
import { AiReportMessageBody } from './AiReportView';

export { AiReportMessageBody };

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
    <div className="ai-followup-suggestions flex shrink-0 flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar" aria-label="快捷追问建议">
      {items.slice(0, 4).map(({ label, question, reason }) => (
        <Button key={question} type="button" variant="secondary" size="xs"
          className="h-7 shrink-0 rounded-full px-2.5 text-[11.5px] whitespace-nowrap"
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
  displayContent?: string;
  status?: 'streaming' | 'stopped' | 'incomplete' | 'failed';
  reasoning?: string;
  model?: string;
  restarted?: boolean;
}

/**
 * 放大浮层通用 Hook：处理 Esc 关闭与展开期间锁住底层页面滚动。
 */
export function useExpandableOverlay(active: boolean, onClose: () => void) {
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;
  React.useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !hasOpenBaseOrNestedDialog()) onCloseRef.current();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [active]);
}

export interface AiMessageListProps {
  messages: ReadonlyArray<AiChatMessage>;
  variant?: 'card' | 'dock' | 'result';
  assistantLabel?: string;
  thinkingText?: string;
  className?: string;
}

/**
 * 通用嵌入式 AI 对话消息列表：首轮 AI 回复按流式报告正文排版，后续追问作轻量化问答衔接。
 * 注意：`AiMessageList` 可能在测试中被直接调用，严禁在此函数顶层调用 Hook。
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
  const firstAssistantIdx = messages.findIndex((msg) => msg.role === 'assistant');

  const content = messages.map((msg, idx) => {
    const isAssistant = msg.role === 'assistant';
    const isFirstAssistant = isAssistant && idx === firstAssistantIdx;
    const isStreaming = msg.status === 'streaming';
    const showFollowupDivider = firstAssistantIdx >= 0 && idx === firstAssistantIdx + 1;

    const itemCls = isResult
      ? cn(
          'ai-message grid min-w-0 gap-1.5 text-[14.5px] max-[679px]:text-[15px] leading-[1.78] text-foreground',
          `ai-message-${msg.role}`,
          isFirstAssistant && 'ai-report-article',
          isAssistant && !isFirstAssistant && idx > firstAssistantIdx + 1 && 'border-t border-border/60 pt-3.5',
          isStreaming && 'is-streaming',
        )
      : isDock
      ? cn(
          'live-dock-ai-msg min-w-0 text-[14.5px] max-[679px]:text-[15px] leading-[1.78] text-foreground',
          msg.role === 'user' ? 'is-user' : 'is-assistant',
          isFirstAssistant && 'ai-report-article',
          isAssistant && !isFirstAssistant && idx > firstAssistantIdx + 1 && 'border-t border-border/60 pt-3',
        )
      : cn(
          'min-w-0 text-[14.5px] max-[679px]:text-[15px] leading-[1.78] text-foreground',
          msg.role === 'user'
            ? 'ml-auto max-w-[85%] rounded-2xl rounded-br-sm border border-[var(--border-contrast)] bg-accent/80 px-3.5 py-2 text-[13.5px] leading-[1.55] text-foreground'
            : cn(isFirstAssistant ? 'ai-report-article' : 'px-0.5 py-1', idx > firstAssistantIdx + 1 && 'border-t border-[var(--border-soft)] pt-3.5'),
        );

    return (
      <React.Fragment key={idx}>
        {showFollowupDivider ? (
          <div className="ai-followup-divider" aria-label="后续追问">
            <span>追问</span>
          </div>
        ) : null}
        <article className={itemCls}>
          {isAssistant ? (
            <>
              {msg.status ? (
                <div className="mb-1 flex items-center gap-1.5">
                  <span className="ai-streaming-badge rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-primary-strong">
                    {readingLabels[msg.status]}
                  </span>
                </div>
              ) : null}
              {msg.reasoning ? (
                <details
                  className="mb-2 rounded-lg border border-[var(--border-soft)] bg-muted/40 px-2.5 py-1.5 text-xs text-content-secondary"
                  open={isStreaming && !msg.content}
                >
                  <summary className="cursor-pointer font-medium">{isStreaming && !msg.content ? '思考中…' : '思考过程'}</summary>
                  <p className="mt-1.5 whitespace-pre-wrap leading-relaxed">{msg.reasoning}</p>
                </details>
              ) : null}
              {msg.content ? isFirstAssistant ? (
                <AiReportMessageBody
                  content={msg.content}
                  streaming={isStreaming}
                  className={isResult ? 'ai-message-body' : undefined}
                />
              ) : (
                <AgentMarkdown
                  content={msg.content}
                  streaming={isStreaming}
                  className={cn('ai-followup-body', isResult && 'ai-message-body')}
                />
              ) : isStreaming && !msg.reasoning ? (
                <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>{thinkingText}</span>
                </div>
              ) : null}
              {msg.content && !isStreaming ? (
                <div className="mt-1.5 flex items-center justify-end gap-2">
                  <CopyButton
                    variant="inline"
                    showIcon
                    text={msg.content}
                    label="复制回复"
                    copiedLabel="已复制"
                    aria-label={`${assistantLabel}复制`}
                    className={isDock ? 'live-dock-inline-link' : undefined}
                  />
                </div>
              ) : null}
            </>
          ) : (
            <p className="m-0 whitespace-pre-wrap text-[13.5px] leading-[1.55]">
              {msg.displayContent ?? msg.content}
            </p>
          )}
        </article>
      </React.Fragment>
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
  stopId?: string;
  inputDisabled?: boolean;
  showStop?: boolean;
}

/**
 * 通用 AI 追问输入框：两层全宽多行自适应增高、Enter 发送 / Shift+Enter 换行、输入法组词保护与停止按钮切换。
 */
export function AiFollowupComposer({
  value,
  onChange,
  onSend,
  onStop,
  streaming,
  sendDisabled = false,
  ariaLabel = '向 AI 提问',
  placeholder = '继续追问，Enter 发送…',
  rows = 2,
  variant = 'card',
  stopPropagationOnEnter = false,
  leftAction,
  sendLabel = '发送',
  inputId,
  sendId,
  stopId,
  inputDisabled = false,
  showStop = true,
}: AiFollowupComposerProps) {
  const isDock = variant === 'dock';
  const isResult = variant === 'result';
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  React.useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  const actionButton = streaming && showStop ? (
    <Button
      id={stopId}
      type="button"
      variant="destructive"
      size="icon"
      aria-label="停止生成"
      title="停止生成"
      className="size-8 shrink-0 rounded-full"
      onClick={onStop}
    >
      <Square className="size-3.5 fill-current" aria-hidden="true" />
    </Button>
  ) : sendLabel !== '发送' ? (
    <IconLabelButton
      icon={Send}
      decorative
      variant="primary"
      size="sm"
      id={sendId}
      disabled={sendDisabled || streaming}
      onClick={onSend}
      className="h-8 shrink-0 rounded-full px-3"
    >
      {sendLabel}
    </IconLabelButton>
  ) : (
    <Button
      id={sendId}
      type="button"
      variant="primary"
      size="icon"
      aria-label={sendLabel}
      title={sendLabel}
      disabled={sendDisabled || streaming}
      onClick={onSend}
      className="size-8 shrink-0 rounded-full"
    >
      <ArrowUp className="size-4" aria-hidden="true" />
    </Button>
  );

  return (
    <div
      className={cn(
        'flex shrink-0 flex-col gap-1.5 rounded-2xl border border-border bg-card px-3 pt-2.5 pb-2 transition-colors focus-within:border-primary-strong',
        isResult && 'ai-followup-composer',
        isDock && 'live-dock-chat-composer',
      )}
    >
      <textarea
        ref={textareaRef}
        id={inputId}
        rows={rows}
        value={value}
        aria-label={ariaLabel}
        placeholder={placeholder}
        disabled={inputDisabled || (streaming && !isResult)}
        className={cn(
          'w-full min-h-[52px] max-h-40 resize-none border-0 bg-transparent px-0 py-0 text-[14px] max-[679px]:text-[16px] leading-[1.5] text-foreground placeholder:text-muted-foreground outline-none',
          isDock && 'live-dock-chat-input',
        )}
        onChange={(e) => onChange(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (!streaming && !sendDisabled && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (stopPropagationOnEnter) e.stopPropagation();
            onSend();
          }
        }}
      />
      <div className="flex items-center justify-between gap-2">
        {leftAction ? <div className="flex shrink-0 items-center">{leftAction}</div> : <div />}
        <div className={cn('flex shrink-0 items-center', isDock && 'live-dock-chat-send')}>
          {actionButton}
        </div>
      </div>
    </div>
  );
}
