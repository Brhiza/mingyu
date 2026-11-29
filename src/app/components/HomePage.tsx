import * as React from 'react';
import {
  ChevronRight,
  Dices,
  FolderOpen,
  LayoutGrid,
  Sun,
  User,
  Users,
} from 'lucide-react';
import type { PersonalCase } from '../../v2-ui/cases-store';
import type { HomeFortunePreview } from '../hooks/useHomeFortunePreview';
import { cn } from '../../lib/utils';
import { AgentChatPanel, type AgentChatPanelProps } from './AgentChatPanel';

export interface HomeFortuneBarProps {
  homeFortune?: HomeFortunePreview | null;
  activeCase?: PersonalCase | null;
  variant?: 'desktop' | 'mobile';
  onPreload?: () => void;
  onClick: () => void;
}

export function HomeFortuneBar({
  homeFortune = null,
  activeCase = null,
  variant = 'desktop',
  onPreload,
  onClick,
}: HomeFortuneBarProps) {
  const isPersonalized = Boolean(
    activeCase && (activeCase.reverseSource || (activeCase.year && activeCase.month && activeCase.day)),
  );
  const titleLabel = homeFortune?.label ?? (isPersonalized ? '个人日运' : '今日运势');
  const calendarMeta = [homeFortune?.lunarDate, homeFortune?.solarTerm].filter(Boolean).join(' · ');
  const headlineText = homeFortune?.headline || '查看今日运势';

  if (variant === 'mobile') {
    return (
      <button
        type="button"
        onPointerEnter={onPreload}
        onPointerDown={onPreload}
        onClick={onClick}
        className="mobile-home-fortune-strip"
        aria-label={`查看${titleLabel}`}
      >
        <span className="mobile-home-fortune-mark" aria-hidden="true">
          <Sun className="h-4 w-4" />
        </span>
        <span className="mobile-home-fortune-copy">
          <small>
            {titleLabel}
            {calendarMeta ? ` · ${calendarMeta}` : ''}
          </small>
          <strong>{headlineText}</strong>
        </span>
        {homeFortune ? (
          <span className="mobile-home-fortune-trailing">
            <span
              className="mobile-home-fortune-color"
              style={{ backgroundColor: homeFortune.luckyColorHex }}
              title={homeFortune.luckyColorName ? `今日开运色：${homeFortune.luckyColorName}` : '今日开运色'}
              aria-hidden="true"
            />
            <span className="mobile-home-fortune-tier">
              {homeFortune.tier} · {homeFortune.score}分
            </span>
          </span>
        ) : null}
        <ChevronRight className="mobile-home-fortune-arrow h-4 w-4 shrink-0" aria-hidden="true" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onPointerEnter={onPreload}
      onPointerDown={onPreload}
      onClick={onClick}
      className="home-desktop-fortune-bar group flex min-h-[48px] w-full min-w-0 max-w-full items-center gap-3 overflow-hidden rounded-2xl border border-[var(--border-soft)] px-4 py-2.5 text-left cursor-pointer transition-[border-color,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[var(--accent)]"
      aria-label={`查看${titleLabel}`}
    >
      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-strong)]">
        <Sun className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <strong className="text-[13.5px] font-extrabold text-[var(--accent-strong)]">
          {titleLabel}
        </strong>
        {calendarMeta ? (
          <span className="text-[13px] font-medium text-[var(--text-muted)] tabular-nums">
            {`· ${calendarMeta}`}
          </span>
        ) : null}
      </span>
      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--text-primary)]">
        {headlineText}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {homeFortune ? (
          <>
            <span
              className="size-2.5 rounded-full shadow-[0_0_0_1px_var(--border-soft)]"
              style={{ backgroundColor: homeFortune.luckyColorHex }}
              title={homeFortune.luckyColorName ? `今日开运色：${homeFortune.luckyColorName}` : '今日开运色'}
              aria-hidden="true"
            />
            <span className="text-[13px] font-bold text-[var(--accent-strong)] tabular-nums whitespace-nowrap">
              {homeFortune.tier} · {homeFortune.score}分
            </span>
          </>
        ) : null}
        <ChevronRight
          className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--accent-strong)]"
          aria-hidden="true"
        />
      </span>
    </button>
  );
}

export interface HomePageProps {
  caseCount: number;
  activeCase?: PersonalCase | null;
  homeFortune?: HomeFortunePreview | null;
  homeVisitRevision?: number;
  agentChat?: Omit<AgentChatPanelProps, 'variant'>;
  onOpenChartInput: (mode: 'single' | 'compat') => void;
  onOpenCaseChart?: (record: PersonalCase) => void;
  onOpenCasesDrawer: () => void;
  onOpenCustomShortcutTarget: (shortcutId: string) => void;
}

export function HomePage({
  caseCount,
  activeCase = null,
  homeFortune = null,
  homeVisitRevision = 0,
  agentChat,
  onOpenChartInput,
  onOpenCaseChart,
  onOpenCasesDrawer,
  onOpenCustomShortcutTarget,
}: HomePageProps) {
  const hasChatMessages = Boolean(agentChat?.onlineAiActive && agentChat.session.messages.length);

  return (
    <div
      className={cn(
        'workspace-home-page mx-auto w-full max-w-[var(--ws-canvas,1120px)] min-w-0 py-0.5 min-[680px]:py-0 min-[680px]:pb-0',
        hasChatMessages
          ? 'pb-40 min-[680px]:flex min-[680px]:min-h-0 min-[680px]:flex-1 min-[680px]:flex-col min-[680px]:py-0 min-[680px]:pb-0'
          : 'min-h-[calc(100dvh-212px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] flex flex-col justify-center min-[680px]:min-h-[calc(100dvh-116px)] min-[680px]:justify-center',
      )}
    >
      <div
        className={cn(
          'mx-auto grid w-full min-w-0 max-w-[var(--ws-canvas,1120px)] grid-cols-1 gap-3.5 min-[680px]:gap-5',
          hasChatMessages && 'min-[680px]:flex min-[680px]:min-h-0 min-[680px]:flex-1 min-[680px]:flex-col',
          !hasChatMessages && 'pb-[124px] min-[680px]:pt-0 min-[680px]:pb-6',
        )}
      >
        {/* 1. 智能路由主输入框（保持首屏第一主角，支持 AI 多轮或端侧直达排盘） */}
        {agentChat ? (
          <AgentChatPanel
            variant="home-hero"
            focusKey={homeVisitRevision}
            {...agentChat}
          />
        ) : null}

        {/* 2. 桌面与折叠屏：今日运势轻通栏 + 4 张核心场景大卡 */}
        {!hasChatMessages ? (
          <div className="hidden min-w-0 grid-cols-1 gap-3.5 min-[680px]:grid" data-testid="desktop-home-core">
            <HomeFortuneBar
              variant="desktop"
              homeFortune={homeFortune}
              activeCase={activeCase}
              onClick={() => onOpenCustomShortcutTarget('fortune')}
            />

            <div className="grid grid-cols-2 gap-3 min-[960px]:grid-cols-4" aria-label="核心工作台入口">
              <button
                type="button"
                onClick={() => onOpenChartInput('single')}
                className="group flex min-h-[62px] items-center justify-between gap-2.5 rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-4 py-3 text-left shadow-[var(--shadow-card)] transition-[transform,border-color,background-color,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer hover:-translate-y-0.5 hover:border-[var(--border-contrast)] hover:bg-[var(--state-selected-surface)] hover:shadow-[var(--shadow-md)] active:translate-y-0 active:scale-[0.985]"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-strong)] transition-colors duration-150 group-hover:bg-[var(--accent-strong)] group-hover:text-[var(--accent-contrast)]">
                    <User className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <strong className="truncate text-[14px] font-extrabold text-[var(--text-strong)] group-hover:text-[var(--accent-strong)]">
                    单人排盘
                  </strong>
                </span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-[var(--text-muted)] opacity-60 transition-[transform,color,opacity] duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--accent-strong)] group-hover:opacity-100"
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                onClick={() => onOpenChartInput('compat')}
                className="group flex min-h-[62px] items-center justify-between gap-2.5 rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-4 py-3 text-left shadow-[var(--shadow-card)] transition-[transform,border-color,background-color,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer hover:-translate-y-0.5 hover:border-[var(--border-contrast)] hover:bg-[var(--state-selected-surface)] hover:shadow-[var(--shadow-md)] active:translate-y-0 active:scale-[0.985]"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--accent-strong)] transition-colors duration-150 group-hover:bg-[var(--accent-strong)] group-hover:text-[var(--accent-contrast)]">
                    <Users className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <strong className="truncate text-[14px] font-extrabold text-[var(--text-strong)] group-hover:text-[var(--accent-strong)]">
                    双人合盘
                  </strong>
                </span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-[var(--text-muted)] opacity-60 transition-[transform,color,opacity] duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--accent-strong)] group-hover:opacity-100"
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                onClick={() => onOpenCustomShortcutTarget('liuyao')}
                className="group flex min-h-[62px] items-center justify-between gap-2.5 rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-4 py-3 text-left shadow-[var(--shadow-card)] transition-[transform,border-color,background-color,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer hover:-translate-y-0.5 hover:border-[var(--border-contrast)] hover:bg-[var(--state-selected-surface)] hover:shadow-[var(--shadow-md)] active:translate-y-0 active:scale-[0.985]"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--accent-strong)] transition-colors duration-150 group-hover:bg-[var(--accent-strong)] group-hover:text-[var(--accent-contrast)]">
                    <Dices className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <strong className="truncate text-[14px] font-extrabold text-[var(--text-strong)] group-hover:text-[var(--accent-strong)]">
                    占卜起卦
                  </strong>
                </span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-[var(--text-muted)] opacity-60 transition-[transform,color,opacity] duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--accent-strong)] group-hover:opacity-100"
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                onClick={() => onOpenCustomShortcutTarget('tools')}
                className="group flex min-h-[62px] items-center justify-between gap-2.5 rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-4 py-3 text-left shadow-[var(--shadow-card)] transition-[transform,border-color,background-color,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer hover:-translate-y-0.5 hover:border-[var(--border-contrast)] hover:bg-[var(--state-selected-surface)] hover:shadow-[var(--shadow-md)] active:translate-y-0 active:scale-[0.985]"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--accent-strong)] transition-colors duration-150 group-hover:bg-[var(--accent-strong)] group-hover:text-[var(--accent-contrast)]">
                    <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <strong className="truncate text-[14px] font-extrabold text-[var(--text-strong)] group-hover:text-[var(--accent-strong)]">
                    工具箱
                  </strong>
                </span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-[var(--text-muted)] opacity-60 transition-[transform,color,opacity] duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--accent-strong)] group-hover:opacity-100"
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
        ) : null}

        {/* 3. 移动端：APP 启动台磁贴 + 一触直排当前档案胶囊 */}
        {!hasChatMessages ? (
          <div
            className="flex flex-col items-center gap-2.5 px-1 min-[680px]:hidden"
            data-testid="mobile-home-shortcuts"
          >
            {activeCase && onOpenCaseChart ? (
              <button
                type="button"
                onClick={() => onOpenCaseChart(activeCase)}
                className="inline-flex h-8 max-w-[360px] items-center gap-1.5 rounded-full border border-[var(--border-contrast)] bg-[var(--accent-surface)] px-3.5 text-[12px] font-bold text-[var(--accent-deep)] shadow-[var(--shadow-sm)] cursor-pointer transition-transform active:scale-[0.97]"
              >
                <User className="h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
                <span className="truncate">{`直排 · ${activeCase.name?.trim() || '当前档案'}`}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>
            ) : null}

            <div className="grid w-full max-w-[360px] grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => onOpenChartInput('compat')}
                className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-2 py-3 text-[12.5px] font-bold text-[var(--text-strong)] shadow-[var(--shadow-card)] cursor-pointer transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96]"
              >
                <span className="inline-flex size-8 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-strong)]">
                  <Users className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="truncate">双人合盘</span>
              </button>
              <button
                type="button"
                onClick={onOpenCasesDrawer}
                className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-2 py-3 text-[12.5px] font-bold text-[var(--text-strong)] shadow-[var(--shadow-card)] cursor-pointer transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96]"
              >
                <span className="inline-flex size-8 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--accent-strong)]">
                  <FolderOpen className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="truncate tabular-nums">档案{caseCount > 0 ? `(${caseCount})` : ''}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenCustomShortcutTarget('tools')}
                className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-2 py-3 text-[12.5px] font-bold text-[var(--text-strong)] shadow-[var(--shadow-card)] cursor-pointer transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96]"
              >
                <span className="inline-flex size-8 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--accent-strong)]">
                  <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="truncate">工具箱</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
