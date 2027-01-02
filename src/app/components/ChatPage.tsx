import { IconLabelButton } from './shared/IconLabelButton';
import * as React from 'react';
import {
  ArrowLeft,
  MessageSquare,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Trash2,
} from 'lucide-react';
import type { AgentChatSession } from '../../web/web-agent';
import { Badge, Button, Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/index';
import { cn } from '../../lib/utils';
import { AgentChatPanel, type AgentChatPanelProps } from './AgentChatPanel';
import {
  MOBILE_TOPBAR_CHROME_CLASS,
  MOBILE_TOPBAR_LEFT_CLASS,
  MOBILE_TOPBAR_TITLE_CLASS,
  MobileBackButton,
} from './shared/MobileTopBar';

export interface ChatPageProps extends Pick<AgentChatPanelProps,
  'cases' | 'isRunning' | 'statusText' | 'brandSeal' | 'onNewChat' | 'onSendMessage' | 'onStop' |
  'onSelectAttachedCase' | 'onOpenConnect' | 'onOpenVisualResult'
> {
  sessions: readonly AgentChatSession[];
  activeSession: AgentChatSession;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onBack?: () => void;
}

function formatSessionTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '';
  }
}

export function ChatPage({ sessions, activeSession, onSelectSession, onDeleteSession, onBack, ...panel }: ChatPageProps) {
  const { isRunning, onNewChat } = panel;
  const [sidebarOpen, setSidebarOpen] = React.useState(true);
  const [mobileSessionsOpen, setMobileSessionsOpen] = React.useState(false);

  const nonEmptyCount = React.useMemo(
    () => sessions.filter((s) => s.messages.length > 0).length,
    [sessions],
  );

  const renderSessionList = (onPicked?: () => void, noPadding = false) => (
    <div className={cn('ws-scroll-fade-y ws-scroll-fade-sm flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain', !noPadding && 'p-2.5')}>
      {sessions.map((item) => {
        const isActive = item.id === activeSession.id;
        return (
          <div
            key={item.id}
            className={cn(
              'group flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition-colors',
              isActive
                ? 'border-[color-mix(in_srgb,var(--accent)_40%,var(--border-soft))] bg-[var(--state-selected-surface)] text-[var(--state-selected-text)]'
                : 'border-transparent bg-transparent text-[var(--text-primary)] hover:border-[var(--border-soft)] hover:bg-[var(--surface-soft)]',
            )}
          >
            <button
              type="button"
              onClick={() => {
                onSelectSession(item.id);
                onPicked?.();
              }}
              className="flex min-w-0 flex-1 flex-col items-start gap-0.5 border-0 bg-transparent p-0 text-left cursor-pointer"
            >
              <span className="w-full truncate text-[12.5px] font-bold">
                {item.title || '新对话'}
              </span>
              <span className="text-[10.5px] text-[var(--text-muted)]">
                {formatSessionTime(item.updatedAt)}
              </span>
            </button>

            {sessions.length > 1 || item.messages.length > 0 ? (
              <button
                type="button"
                aria-label={`删除对话 ${item.title}`}
                title="删除对话"
                disabled={isRunning && isActive}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteSession(item.id);
                }}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted)] opacity-60 transition-opacity cursor-pointer hover:bg-[var(--surface-elevated)] hover:text-[var(--danger-text)] hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-[var(--ws-canvas,1120px)] flex-col max-[679px]:fixed max-[679px]:inset-0 max-[679px]:z-860 max-[679px]:h-[var(--mobile-visual-height,100dvh)] max-[679px]:gap-0 max-[679px]:overflow-hidden max-[679px]:bg-[var(--surface-page)] min-[680px]:h-full min-[680px]:min-h-0 min-[680px]:flex-1 min-[680px]:gap-3">
      <header className={cn('chat-page-mobile-header min-[680px]:hidden', MOBILE_TOPBAR_CHROME_CLASS)}>
        <div className={MOBILE_TOPBAR_LEFT_CLASS}>
          {onBack ? <MobileBackButton ariaLabel="返回上一页" onClick={onBack} /> : null}
          <strong className={MOBILE_TOPBAR_TITLE_CLASS}>AI 对话</strong>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant="secondary"
            size="xs"
            aria-haspopup="dialog"
            onClick={() => setMobileSessionsOpen(true)}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>会话 ({nonEmptyCount || sessions.length})</span>
          </Button>
          <IconLabelButton icon={MessageSquarePlus} variant="primary" size="xs" disabled={isRunning}
            onClick={onNewChat}>新对话</IconLabelButton>
        </div>
      </header>
      <div className="hidden min-[680px]:flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {onBack ? (
            <IconLabelButton icon={ArrowLeft} variant="secondary" size="xs" onClick={onBack}>返回</IconLabelButton>
          ) : null}

          <Button
            variant="secondary"
            size="xs"
            aria-expanded={sidebarOpen}
            className="hidden min-[760px]:inline-flex"
            onClick={() => setSidebarOpen((v) => !v)}
          >
            {sidebarOpen ? (
              <PanelLeftClose className="h-3.5 w-3.5" />
            ) : (
              <PanelLeftOpen className="h-3.5 w-3.5" />
            )}
            <span>{sidebarOpen ? '收起列表' : '会话列表'}</span>
          </Button>

          <Button
            variant="secondary"
            size="xs"
            aria-haspopup="dialog"
            className="min-[760px]:hidden"
            onClick={() => setMobileSessionsOpen(true)}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>会话 ({nonEmptyCount || sessions.length})</span>
          </Button>

          <IconLabelButton icon={MessageSquarePlus} variant="primary" size="xs" disabled={isRunning}
            onClick={onNewChat}>新对话</IconLabelButton>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 gap-3.5 max-[679px]:pt-2 max-[679px]:pl-[max(12px,env(safe-area-inset-left,0px))] max-[679px]:pr-[max(12px,env(safe-area-inset-right,0px))] max-[679px]:pb-[max(8px,env(safe-area-inset-bottom,0px))]">
        {sidebarOpen ? (
          <aside
            aria-label="历史对话列表"
            className="hidden w-[216px] lg:w-[268px] shrink-0 flex-col overflow-hidden rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] shadow-[0_2px_12px_rgba(32,24,16,0.035)] min-[760px]:flex"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-soft)] px-3.5 py-2.5">
              <strong className="text-xs font-extrabold text-[var(--text-strong)]">
                聊天会话
              </strong>
              <Badge variant="outline" className="text-[10.5px]">
                {sessions.length}
              </Badge>
            </div>
            {renderSessionList()}
          </aside>
        ) : null}

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <AgentChatPanel {...panel} variant="full-page" session={activeSession} />
        </div>
      </div>

      <Dialog open={mobileSessionsOpen} onOpenChange={setMobileSessionsOpen}>
        <DialogContent aria-describedby={undefined} className="max-w-sm" aria-label="聊天会话列表">
          <DialogHeader>
            <DialogTitle>聊天会话</DialogTitle>
          </DialogHeader>
          <DialogBody className="flex max-h-[55vh] flex-col px-3 py-2.5">
            {renderSessionList(() => setMobileSessionsOpen(false), true)}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
}
