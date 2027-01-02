import { IconLabelButton } from '../components/shared/IconLabelButton';
import * as React from 'react';
import { ArrowDown, ArrowUpRight, Bot, Check, Copy, Eye, Loader2, RotateCcw, X } from 'lucide-react';
import type { AgentChatSession, AgentToolTrace } from '../../web/web-agent';
import { Button } from '../../components/ui/index';
import { cn } from '../../lib/utils';
import { AgentMarkdown } from '../components/AgentMarkdown';
import { AiReportMessageBody } from '../components/shared/AiReadingBlocks';
import { AgentMiniBoard } from '../components/AgentMiniBoard';

const ToolTraceCard = React.memo(function ToolTraceCard({
  trace,
  onOpenVisualResult,
}: {
  trace: AgentToolTrace;
  onOpenVisualResult: (trace: AgentToolTrace) => void;
}) {
  const [miniOpen, setMiniOpen] = React.useState(true);
  const canOpenBoard =
    trace.status === 'success' &&
    Boolean(trace.method && (trace.fullResult || trace.repromptToken));
  const hasMiniPreview =
    trace.status === 'success' &&
    Boolean(
      trace.fullResult ||
        (trace.summary?.tags && trace.summary.tags.length > 0) ||
        (trace.summary?.lines && trace.summary.lines.length > 0),
    );

  return (
    <div
      className={cn(
        'rounded-xl border px-3 py-2 text-xs transition-colors',
        trace.status === 'running'
          ? 'border-[color-mix(in_srgb,var(--accent)_40%,var(--border-soft))] bg-[var(--state-selected-surface)]'
          : trace.status === 'error'
            ? 'border-[color-mix(in_srgb,var(--danger-text)_35%,var(--border-soft))] bg-[var(--surface-soft)]'
            : 'border-[var(--border-soft)] bg-[var(--surface-elevated-strong)]',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {trace.status === 'running' ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-strong)]" />
          ) : trace.status === 'error' ? (
            <span
              aria-hidden="true"
              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--danger-text)] text-white"
            >
              <X className="h-2.5 w-2.5" strokeWidth={3} />
            </span>
          ) : (
            <span
              aria-hidden="true"
              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent-strong)] text-[var(--accent-contrast)]"
            >
              <Check className="h-2.5 w-2.5" strokeWidth={3} />
            </span>
          )}
          <span className="truncate font-semibold text-[var(--text-strong)]">
            {trace.summary?.title || trace.label}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {hasMiniPreview ? (
            <Button variant={null} size={null}
              type="button"
              onClick={() => setMiniOpen((prev) => !prev)}
              className="whitespace-nowrap rounded-md border-0 bg-transparent px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text-strong)] cursor-pointer"
            >
              {miniOpen ? '收起简盘' : '展开简盘'}
            </Button>
          ) : null}
          {canOpenBoard ? (
            <Button
              variant="secondary"
              size="xs"
              className="h-6 gap-1 px-2 text-[11px]"
              onClick={() => onOpenVisualResult(trace)}
            >
              <Eye className="h-3 w-3" />
              <span>查看盘面</span>
              <ArrowUpRight className="h-3 w-3" />
            </Button>
          ) : null}
        </div>
      </div>

      {hasMiniPreview && miniOpen ? <AgentMiniBoard trace={trace} /> : null}
      {trace.status === 'success' && trace.name === 'calculate' && !canOpenBoard && (
        <div className="mt-1 text-[11px] text-[var(--text-muted)]">缺少完整原盘或令牌，请按原始资料重新排盘。</div>
      )}

      {trace.errorMessage ? (
        <div className="mt-1 text-[11px] text-[var(--danger-text)]">{trace.errorMessage}</div>
      ) : null}
    </div>
  );
});

const ChatMessageRow = React.memo(function ChatMessageRow({
  msg,
  copied,
  statusText,
  onOpenVisualResult,
  onCopy,
  onRetry,
}: {
  msg: AgentChatSession['messages'][number];
  copied: boolean;
  statusText: string;
  onOpenVisualResult: (trace: AgentToolTrace) => void;
  onCopy: (id: string, text: string) => Promise<unknown> | void;
  onRetry?: () => void;
}) {
  if (msg.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[82%] rounded-2xl bg-[var(--state-selected-surface)] px-4 py-2.5 text-[14px] leading-relaxed text-[var(--text-strong)] shadow-(--shadow-sm)">
          <p className="m-0 whitespace-pre-wrap">{msg.content}</p>
        </div>
      </div>
    );
  }
  const canCopy = Boolean(msg.content && msg.status !== 'streaming');
  const CopyIcon = copied ? Check : Copy;
  // 流式期间固定使用 AgentMarkdown，避免满 120 字瞬间卸载重挂切换渲染器造成跳闪。
  const isReport = Boolean(
    msg.status !== 'streaming' &&
    msg.content &&
    (msg.content.length >= 120 ||
      (msg.toolTraces && msg.toolTraces.length > 0) ||
      /(?:^|\n)\s*(?:#{1,3}\s|[①②③④⑤]|【[^】]+】)/.test(msg.content)),
  );
  return (
    <article className={cn('flex w-full min-w-0 flex-col gap-2', isReport && 'ai-report-article')}>
      {msg.toolTraces && msg.toolTraces.length > 0 ? (
        <div className="grid gap-1.5">
          {msg.toolTraces.map((trace) => (
            <ToolTraceCard
              key={trace.id}
              trace={trace}
              onOpenVisualResult={onOpenVisualResult}
            />
          ))}
        </div>
      ) : null}

      {msg.reasoning ? (
        <details
          className="rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] px-3 py-2 text-xs text-[var(--text-secondary)]"
          open={msg.status === 'streaming' && !msg.content}
        >
          <summary className="cursor-pointer select-none font-semibold text-[var(--text-secondary)]">
            {msg.status === 'streaming' && !msg.content ? '思考中…' : '思考过程'}
          </summary>
          <div className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[12px] text-[var(--text-muted)]">
            {msg.reasoning}
          </div>
        </details>
      ) : null}

      {msg.content ? isReport ? (
        <AiReportMessageBody
          content={msg.content}
          streaming={msg.status === 'streaming'}
          className="!max-h-none !border-0 !bg-transparent !p-0"
        />
      ) : (
        <AgentMarkdown
          content={msg.content}
          streaming={msg.status === 'streaming'}
          className="!max-h-none !border-0 !bg-transparent !p-0"
        />
      ) : msg.status === 'streaming' ? (
        <div className="flex items-center gap-2 py-1 text-xs text-[var(--text-muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-strong)]" />
          <span>{statusText || '正在思考…'}</span>
        </div>
      ) : null}

      {msg.errorMessage ? (
        <div className="rounded-xl border border-[color-mix(in_srgb,var(--danger-text)_30%,transparent)] bg-[var(--surface-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
          {msg.errorMessage}
        </div>
      ) : null}

      {(canCopy || msg.status === 'stopped' || msg.status === 'error') ? (
        <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
          {canCopy ? (
            <IconLabelButton icon={CopyIcon} iconClassName="h-3 w-3" variant={null} size={null}
              onClick={() => void onCopy(msg.id, msg.content)}
              className="inline-flex items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] cursor-pointer hover:bg-[var(--surface-soft)] hover:text-[var(--text-strong)]">
              {copied ? '已复制' : '复制'}
            </IconLabelButton>
          ) : null}
          {onRetry && (msg.status === 'stopped' || msg.status === 'error') ? (
            <IconLabelButton icon={RotateCcw} iconClassName="h-3 w-3" variant={null} size={null}
              onClick={onRetry}
              className="inline-flex items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] cursor-pointer hover:bg-[var(--surface-soft)] hover:text-[var(--text-strong)]">
              重试
            </IconLabelButton>
          ) : null}
          {msg.status === 'incomplete' ? <span>回复达到长度上限，尚未完成</span> : null}
          {msg.status === 'stopped' ? <span>已停止</span> : null}
          {msg.status === 'error' ? <span className="text-[var(--danger-text)]">请求失败</span> : null}
        </div>
      ) : null}
    </article>
  );
});

export function AgentChatMessages({
  scrollRef, nearBottomRef, isHomeHero, hasMessages, brandSeal, session, onOpenVisualResult, statusText, handleCopy, copiedMsgId, onRetryMessage,
}: {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  nearBottomRef: React.RefObject<boolean>;
  isHomeHero: boolean;
  hasMessages: boolean;
  brandSeal: React.ReactNode;
  session: AgentChatSession;
  onOpenVisualResult: (trace: AgentToolTrace) => void;
  statusText: string;
  handleCopy: (id: string, text: string) => Promise<unknown> | void;
  copiedMsgId: string | null;
  onRetryMessage?: (msgId: string) => void;
}) {
  const [showScrollBottom, setShowScrollBottom] = React.useState(false);

  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) {
      setShowScrollBottom(false);
      return;
    }
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setShowScrollBottom(!near && el.scrollHeight > el.clientHeight + 120);
  }, [scrollRef, session.id, session.messages.length]);

  return (
    <div
      className={cn(
        'relative flex w-full min-w-0 flex-col',
        isHomeHero
          ? 'min-[820px]:min-h-0 min-[820px]:flex-1'
          : 'min-h-0 flex-1',
      )}
    >
      <div
        ref={scrollRef}
        onScroll={({ currentTarget: el }) => {
          const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          nearBottomRef.current = near;
          setShowScrollBottom(!near && el.scrollHeight > el.clientHeight + 120);
        }}
        className={cn(
          'ws-scroll-fade-y ws-scrollbar-subtle flex flex-col gap-5 px-1 py-2',
          isHomeHero
            ? 'min-[680px]:max-h-[460px] min-[680px]:min-h-[120px] min-[680px]:overflow-y-auto min-[820px]:max-h-none min-[820px]:min-h-0 min-[820px]:flex-1 min-[820px]:overscroll-contain scroll-mb-40'
            : 'min-h-0 flex-1 overflow-y-auto overscroll-contain',
        )}
      >
      {!hasMessages && !isHomeHero ? (
        <div className="my-auto flex flex-col items-center justify-center gap-2 py-8 text-center">
          {brandSeal ?? (
            <span className="inline-flex size-10 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-strong)]">
              <Bot className="h-5 w-5" aria-hidden="true" />
            </span>
          )}
        </div>
      ) : (
        session.messages.map((msg, idx) => (
          <ChatMessageRow
            key={msg.id}
            msg={msg}
            copied={copiedMsgId === msg.id}
            statusText={msg.status === 'streaming' ? statusText : ''}
            onOpenVisualResult={onOpenVisualResult}
            onCopy={handleCopy}
            onRetry={
              onRetryMessage && idx === session.messages.length - 1 && (msg.status === 'error' || msg.status === 'stopped')
                ? () => onRetryMessage(msg.id)
                : undefined
            }
          />
        ))
      )}
      </div>
      {showScrollBottom ? (
        <button
          type="button"
          aria-label="回到底部"
          onClick={() => {
            const el = scrollRef.current;
            if (!el) return;
            nearBottomRef.current = true;
            setShowScrollBottom(false);
            el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
          }}
          className="ws-fade-in absolute bottom-3 left-1/2 z-10 inline-flex size-8 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full border border-[var(--border-strong)] bg-[color-mix(in_srgb,var(--surface-elevated-strong)_88%,transparent)] text-[var(--text-primary)] backdrop-blur-md [box-shadow:var(--surface-highlight-inset),var(--shadow-md)] transition-colors hover:border-[var(--border-contrast)] hover:text-[var(--accent-strong)]"
        >
          <ArrowDown className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
