import * as React from 'react';
import {
  ChevronRight,
  FolderOpen,
  LayoutGrid,
  Sun,
  User,
  Users,
} from 'lucide-react';
import type { PersonalCase } from '../../web/workspace/cases-store';
import type { HomeFortunePreview } from '../hooks/useHomeFortunePreview';
import { warnDev } from '../../lib/dev-log';
import { cn } from '../../lib/utils';
import { shouldAllowIdlePrefetch } from '../preload-scheduler';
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
        className={`mobile-home-fortune-strip hidden max-[679.01px]:flex max-[679.01px]:w-[calc(100%_-_24px)] max-[679.01px]:min-h-11.5
          max-[679.01px]:mt-2 max-[679.01px]:mx-3 max-[679.01px]:mb-0 max-[679.01px]:[padding-block:7px]
          max-[679.01px]:px-3 max-[679.01px]:rounded-[16px] max-[679.01px]:border max-[679.01px]:border-border
          max-[679.01px]:bg-[color-mix(in_srgb,_var(--surface-elevated-strong)_94%,_var(--accent-soft))]
          max-[679.01px]:shadow-[var(--shadow-sm)] max-[679.01px]:text-card-foreground
          max-[679.01px]:[transition:opacity_var(--motion-fast)_var(--ease-standard),_background-color_var(--motion-fast)_var(--ease-standard),_transform_var(--motion-fast)_var(--ease-standard)]
          max-[679.01px]:active:[transform:scale(0.985)] max-[679.01px]:active:opacity-92
          flex-none
          items-center gap-2 text-left cursor-pointer`}
        aria-label={`查看${titleLabel}`}
      >
        <span className="mobile-home-fortune-mark inline-flex size-7 flex-none items-center justify-center rounded-[8px] bg-[var(--accent-soft)] text-primary-strong" aria-hidden="true">
          <Sun className="h-4 w-4" />
        </span>
        <span className="mobile-home-fortune-copy grid min-w-0 flex-auto gap-px">
          <small className="truncate font-bold text-muted-foreground max-[679.01px]:text-[11px] max-[679.01px]:leading-[1.2]">
            {titleLabel}
            {calendarMeta ? ` · ${calendarMeta}` : ''}
          </small>
          <strong className="line-clamp-2 font-bold text-foreground max-[679.01px]:text-[12px] max-[679.01px]:leading-[1.3]">{headlineText}</strong>
        </span>
        {homeFortune ? (
          <span className="mobile-home-fortune-trailing inline-flex flex-none items-center gap-1.5">
            <span
              className="mobile-home-fortune-color max-[679.01px]:border-[2px] max-[679.01px]:border-popover max-[679.01px]:shadow-[0_0_0_1px_var(--border-soft)] size-3.5 flex-none rounded-full"
              style={{ backgroundColor: homeFortune.luckyColorHex }}
              title={homeFortune.luckyColorName ? `今日开运色：${homeFortune.luckyColorName}` : '今日开运色'}
              aria-hidden="true"
            />
            <span className={`mobile-home-fortune-tier max-[679.01px]:border
              max-[679.01px]:border-[color-mix(in_srgb,_var(--accent)_28%,_var(--border-soft))] max-[679.01px]:py-0.5
              max-[679.01px]:[padding-inline:7px] max-[679.01px]:text-[10.5px] max-[679.01px]:leading-[1.2] rounded-full
              bg-[var(--accent-soft)] text-primary-strong font-bold whitespace-nowrap tabular-nums`}>
              {homeFortune.tier} · {homeFortune.score}分
            </span>
          </span>
        ) : null}
        <ChevronRight className="mobile-home-fortune-arrow text-muted-foreground h-4 w-4 shrink-0" aria-hidden="true" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onPointerEnter={onPreload}
      onPointerDown={onPreload}
      onClick={onClick}
      className={`home-desktop-fortune-bar group flex flex-wrap min-[820px]:flex-nowrap
        home-fortune-gradient
        shadow-[var(--surface-highlight-inset),var(--shadow-card)]
        [transition:border-color_var(--motion-fast)_var(--ease-standard),_box-shadow_var(--motion-fast)_var(--ease-standard),_background-color_var(--motion-fast)_var(--ease-standard),_transform_var(--motion-fast)_var(--ease-standard)]
        min-h-[48px] w-full min-w-0 max-w-full items-center gap-x-3 gap-y-1.5 overflow-hidden rounded-2xl border
        border-[var(--border-soft)] px-4 py-2.5 text-left cursor-pointer
        hover:-translate-y-px hover:border-[var(--accent)] hover:shadow-[var(--surface-highlight-inset),var(--shadow-md)]
        active:translate-y-0 active:scale-[0.995]`}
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
      <span title={headlineText} className="order-3 basis-full truncate text-[13px] font-medium text-[var(--text-primary)] min-[820px]:order-none min-[820px]:min-w-0 min-[820px]:flex-1 min-[820px]:basis-auto">
        {headlineText}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-2 min-[820px]:ml-0">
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
  const mobileShortcuts = [
    { label: '双人合盘', Icon: Users, open: () => onOpenChartInput('compat'), featured: true },
    { label: `档案${caseCount > 0 ? `(${caseCount})` : ''}`, Icon: FolderOpen, open: onOpenCasesDrawer },
    { label: '工具箱', Icon: LayoutGrid, open: () => onOpenCustomShortcutTarget('tools') },
  ];
  React.useEffect(() => {
    if (typeof window === 'undefined' || !shouldAllowIdlePrefetch()) return;
    const timer = window.setTimeout(() => {
      if (!shouldAllowIdlePrefetch() || globalThis.navigator?.onLine === false) return;
      void import('../../router-model/neural-engine').catch((error) => {
        warnDev('HomePage', '预热端侧路由模型失败', error);
      });
    }, 800);
    return () => window.clearTimeout(timer);
  }, []);

  const foldableShortcuts = [
    ...(activeCase && onOpenCaseChart ? [{
      key: 'active-case',
      label: `直排 · ${activeCase.name?.trim() || '当前档案'}`,
      Icon: User,
      open: () => onOpenCaseChart(activeCase),
      featured: true,
    }] : []),
    ...mobileShortcuts.map((item, idx) => ({ ...item, key: `shortcut-${idx}` })),
  ];

  return (
    <div
      className={cn(
        'workspace-home-page mx-auto w-full min-w-0 max-w-(--ws-canvas) py-0.5 min-[680px]:py-0 max-lg:content-start',
        'min-h-[calc(100dvh-212px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] flex flex-col justify-center min-[680px]:min-h-[calc(100dvh-116px)] min-[680px]:max-lg:min-h-[calc(100dvh-142px)] min-[680px]:justify-center',
      )}
    >
      <div
        className="mx-auto grid w-full min-w-0 max-w-[780px] min-[680px]:max-lg:max-w-[860px] grid-cols-1 gap-3.5 pb-[124px] min-[680px]:gap-5 min-[680px]:pt-0 min-[680px]:pb-6 min-[680px]:max-lg:pb-2"
      >
        {/* 1. 智能路由主输入框（保持首屏第一主角，端侧智能路由直达排盘） */}
        {agentChat ? (
          <AgentChatPanel
            variant="home-hero"
            focusKey={homeVisitRevision}
            {...agentChat}
          />
        ) : null}

        {/* 2. 桌面与折叠屏：今日运势轻通栏 + 折叠屏单行直达条 */}
        <div className="hidden min-w-0 grid-cols-1 gap-3.5 min-[680px]:grid" data-testid="desktop-home-core">
          <HomeFortuneBar
            variant="desktop"
            homeFortune={homeFortune}
            activeCase={activeCase}
            onClick={() => onOpenCustomShortcutTarget('fortune')}
          />
          <div
            data-testid="foldable-home-shortcuts"
            className={cn(
              'hidden min-[680px]:grid lg:hidden gap-2.5',
              foldableShortcuts.length >= 4 ? 'grid-cols-2 min-[760px]:grid-cols-4' : 'grid-cols-3',
            )}
          >
            {foldableShortcuts.map(({ key, label, Icon, open, featured }) => (
              <button
                key={key}
                type="button"
                onClick={open}
                className={cn(
                  'flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-2xl border px-3 py-2 text-left text-[12.5px] font-bold transition-[border-color,background-color,transform] duration-150 active:scale-[0.985]',
                  featured
                    ? 'border-[var(--border-contrast)] bg-[var(--accent-surface)] text-[var(--accent-deep)] hover:bg-accent'
                    : 'border-border bg-popover text-foreground hover:border-border-contrast hover:bg-hover',
                )}
              >
                <span className={cn('grid size-7 shrink-0 place-items-center rounded-lg text-primary-strong', featured ? 'bg-ring-soft' : 'bg-muted')}>
                  <Icon className="size-3.5" aria-hidden="true" />
                </span>
                <span className="truncate tabular-nums">{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 3. 移动端：APP 启动台磁贴 + 一触直排当前档案胶囊 */}
        <div
          className="flex flex-col items-center gap-2.5 min-[680px]:hidden"
          data-testid="mobile-home-shortcuts"
        >
          {activeCase && onOpenCaseChart ? (
            <button
              type="button"
              onClick={() => onOpenCaseChart(activeCase)}
              className="inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border border-[var(--border-contrast)] bg-[var(--accent-surface)] px-3.5 text-[12px] font-bold text-[var(--accent-deep)] shadow-[var(--shadow-sm)] cursor-pointer transition-transform active:scale-[0.97]"
            >
              <User className="h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
              <span className="truncate">{`直排 · ${activeCase.name?.trim() || '当前档案'}`}</span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          ) : null}

          <div className="grid w-full grid-cols-3 gap-2.5">
            {mobileShortcuts.map(({ label, Icon, open, featured }) => <button key={label} type="button" onClick={open}
              className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border border-border bg-popover px-2 py-3 text-[12.5px] font-bold text-foreground [box-shadow:var(--surface-highlight-inset),var(--shadow-card)] transition-transform duration-150 ease-out active:scale-96">
              <span className={cn('grid size-8 place-items-center rounded-xl text-primary-strong', featured ? 'bg-ring-soft' : 'bg-muted')}>
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <span className="truncate tabular-nums">{label}</span>
            </button>)}
          </div>
        </div>
      </div>
    </div>
  );
}
