import * as React from 'react';
import {
  Clock,
  Download,
  Settings,
  SlidersHorizontal,
  User,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import type { PersonalCase } from '../../web/workspace/cases-store';
import { listenForPopoverDismiss } from '../components/shared/popover-dismiss';
import { preloadDomainAssets } from '../preload-scheduler';
import type { TopDomainId } from '../workspace-catalog';
import { FoldableDuoUtilityPanel, type FoldableDuoQuickAction } from './FoldableDuoUtilityPanel';

export interface FoldableDuoNavTab {
  id: TopDomainId;
  label: string;
  compactLabel: string;
  Icon: LucideIcon;
  active: boolean;
  warm: () => void;
  onClick: () => void;
}

export interface FoldableDuoDockProps {
  activeRoute: string;
  activeDomain: TopDomainId;
  tabs: readonly FoldableDuoNavTab[];
  cases: readonly PersonalCase[];
  activeCaseId: string | null;
  onSelectCase: (caseId: string | null) => void;
  onOpenCaseManager: () => void;
  onNewCase: () => void;
  onGoHome: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  meritBoxUrl?: string;
  renderBrandSeal: () => React.ReactNode;
}

const DUO_IGNORE_SCROLL_SELECTOR = [
  'textarea',
  'input',
  'select',
  '.ui-picker-column',
  '[role="dialog"]',
  '[aria-modal="true"]',
  '[data-duo-ignore-scroll]',
].join(',');

function isDuoDocumentScrollTarget(target: EventTarget | null): boolean {
  if (!target) return true;
  if (typeof window !== 'undefined' && target === window) return true;
  if (typeof document === 'undefined') return false;
  return target === document
    || target === document.documentElement
    || target === document.body
    || target === document.scrollingElement;
}

/**
 * 判断滚动事件来源是否应被折叠屏悬浮导航忽略（弹窗、表单输入、滚轮列、悬浮球内部及纯横向/无垂直余量容器）。
 */
export function shouldIgnoreDuoDockScrollTarget(
  target: EventTarget | null,
  dockEl?: HTMLElement | null,
): boolean {
  if (isDuoDocumentScrollTarget(target)) return false;
  if (typeof Node !== 'undefined' && target instanceof Node && dockEl?.contains(target)) {
    return true;
  }
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return true;
  }
  if (target.closest?.(DUO_IGNORE_SCROLL_SELECTOR)) return true;
  if (target.scrollHeight - target.clientHeight <= 24) return true;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const overflowY = window.getComputedStyle(target)?.overflowY;
    if (overflowY === 'hidden' || overflowY === 'clip' || overflowY === 'visible') return true;
  }
  return false;
}

/**
 * 折叠屏（680px–1023px）右下角悬浮导航系统，参考 iPhone Duo / Liquid Glass 设计语言。
 */
export function FoldableDuoDock({
  activeRoute,
  activeDomain,
  tabs,
  cases,
  activeCaseId,
  onSelectCase,
  onOpenCaseManager,
  onNewCase,
  onGoHome,
  onOpenHistory,
  onOpenSettings,
  canInstallPwa,
  onInstallPwa,
  meritBoxUrl,
  renderBrandSeal,
}: FoldableDuoDockProps) {
  const immersiveRoute = activeRoute === 'chat' || activeRoute === 'result' || activeRoute === 'divination-input';
  const [collapsed, setCollapsed] = React.useState(immersiveRoute);
  const [scrollMinimized, setScrollMinimized] = React.useState(false);
  const [utilityOpen, setUtilityOpen] = React.useState(false);
  const [caseQuery, setCaseQuery] = React.useState('');

  const dockRef = React.useRef<HTMLDivElement>(null);
  const utilityBtnRef = React.useRef<HTMLButtonElement>(null);
  const utilityPanelRef = React.useRef<HTMLDivElement>(null);
  const lastScrollYRef = React.useRef(0);
  const scrollPositionsRef = React.useRef(new WeakMap<EventTarget, number>());
  const utilityOpenRef = React.useRef(utilityOpen);
  utilityOpenRef.current = utilityOpen;

  // 路由切换时同步收缩默认态（全高结果/对话工作台默认收起为浮球）并关闭伴生面板
  React.useEffect(() => {
    setCollapsed(immersiveRoute);
    setScrollMinimized(false);
    setUtilityOpen(false);
  }, [activeRoute, immersiveRoute]);

  // 非沉浸页面下：向下滚动（含分栏内部容器）自动收起为单球，向上滚动或回顶恢复展开
  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined' || immersiveRoute) return;
    lastScrollYRef.current = window.scrollY;
    const scrollPositions = scrollPositionsRef.current;
    let rafId = 0;
    let latestTarget: EventTarget | null = null;

    const handleScroll = (event: Event) => {
      latestTarget = event.target;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const target = latestTarget;
        latestTarget = null;
        if (shouldIgnoreDuoDockScrollTarget(target, dockRef.current)) return;
        const focusInside = Boolean(dockRef.current?.contains(document.activeElement));
        if (utilityOpenRef.current || focusInside) {
          setScrollMinimized(false);
          return;
        }
        if (isDuoDocumentScrollTarget(target)) {
          const y = Math.max(0, window.scrollY);
          const delta = y - lastScrollYRef.current;
          if (delta === 0) return;
          lastScrollYRef.current = y;
          if (y <= 24) setScrollMinimized(false);
          else if (delta > 12 && y > 72) setScrollMinimized(true);
          else if (delta < -24) setScrollMinimized(false);
          return;
        }
        if (target instanceof HTMLElement) {
          const y = Math.max(0, target.scrollTop);
          const prev = scrollPositions.get(target) ?? 0;
          const delta = y - prev;
          if (delta === 0) return;
          scrollPositions.set(target, y);
          if (y <= 24) setScrollMinimized(false);
          else if (delta > 12 && y > 48) setScrollMinimized(true);
          else if (delta < -24) setScrollMinimized(false);
        }
      });
    };

    document.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    return () => {
      document.removeEventListener('scroll', handleScroll, { capture: true });
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [immersiveRoute]);

  // 点击外部或按 Esc 关闭伴生悬浮面板
  React.useEffect(() => {
    if (!utilityOpen || typeof document === 'undefined') return;
    return listenForPopoverDismiss(
      document,
      (target) => Boolean(
        utilityBtnRef.current?.contains(target as Node)
        || utilityPanelRef.current?.contains(target as Node),
      ),
      () => setUtilityOpen(false),
      () => utilityBtnRef.current?.focus(),
    );
  }, [utilityOpen]);

  React.useEffect(() => {
    if (!utilityOpen) setCaseQuery('');
  }, [utilityOpen]);

  const isMinimized = !utilityOpen && (collapsed || scrollMinimized);

  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.duoDockMinimized = isMinimized ? 'true' : 'false';
    return () => {
      delete document.documentElement.dataset.duoDockMinimized;
    };
  }, [isMinimized]);

  const activeTab = tabs.find(tab => tab.active) ?? tabs[0];
  const OrbIcon = activeDomain === 'history'
    ? Clock
    : activeDomain === 'cases'
      ? User
      : (activeTab?.Icon ?? SlidersHorizontal);

  const activeCase = cases.find(item => item.id === activeCaseId);
  const activeCaseInitial = activeCase?.name?.trim().slice(0, 1);
  const utilityHighlighted = utilityOpen || activeDomain === 'history' || activeDomain === 'cases';

  const quickActions: FoldableDuoQuickAction[] = [
    {
      id: 'history',
      label: '历史',
      Icon: Clock,
      active: activeDomain === 'history',
      warm: () => preloadDomainAssets('history'),
      onClick: () => {
        setUtilityOpen(false);
        onOpenHistory();
      },
    },
    {
      id: 'settings',
      label: '设置',
      Icon: Settings,
      active: false,
      warm: () => preloadDomainAssets('settings'),
      onClick: () => {
        setUtilityOpen(false);
        onOpenSettings();
      },
    },
    ...(canInstallPwa ? [{
      id: 'install',
      label: '安装',
      Icon: Download,
      active: false,
      warm: undefined,
      onClick: () => {
        setUtilityOpen(false);
        onInstallPwa();
      },
    }] : []),
  ];

  return (
    <div
      ref={dockRef}
      data-testid="foldable-duo-dock"
      className={cn(
        'workspace-duo-dock pointer-events-none fixed z-950 hidden items-end gap-2',
        'right-[max(12px,env(safe-area-inset-right,0px))] bottom-[max(12px,env(safe-area-inset-bottom,0px))]',
        'min-[680px]:flex lg:hidden',
      )}
    >
      {utilityOpen && (
        <FoldableDuoUtilityPanel
          utilityPanelRef={utilityPanelRef}
          cases={cases}
          activeCaseId={activeCaseId}
          caseQuery={caseQuery}
          onCaseQueryChange={setCaseQuery}
          quickActions={quickActions}
          meritBoxUrl={meritBoxUrl}
          onClose={() => setUtilityOpen(false)}
          onCollapse={() => {
            setUtilityOpen(false);
            setCollapsed(true);
          }}
          onGoHome={onGoHome}
          onNewCase={onNewCase}
          onSelectCase={onSelectCase}
          onOpenCaseManager={onOpenCaseManager}
          renderBrandSeal={renderBrandSeal}
        />
      )}

      {isMinimized ? (
        <Button
          variant={null}
          size={null}
          type="button"
          aria-label="展开折叠屏导航"
          aria-expanded={false}
          title="展开导航"
          onClick={() => {
            setCollapsed(false);
            setScrollMinimized(false);
          }}
          className="workspace-duo-orb ws-duo-glass pointer-events-auto relative grid size-11 cursor-pointer place-items-center rounded-full text-primary-strong transition-transform duration-200 hover:scale-105 active:scale-95"
        >
          <OrbIcon className="size-4.5" strokeWidth={2.1} aria-hidden="true" />
          <span aria-hidden="true" className="absolute right-2 bottom-2 size-1.5 rounded-full bg-primary-strong" />
        </Button>
      ) : (
        <>
          <nav
            aria-label="折叠屏主导航"
            className="workspace-duo-pill ws-duo-glass pointer-events-auto flex h-11.5 items-center gap-0.5 rounded-full p-1"
          >
            {tabs.map(({ id, label, compactLabel, active, Icon, warm, onClick }) => (
              <Button
                key={id}
                variant={null}
                size={null}
                type="button"
                onClick={() => {
                  setUtilityOpen(false);
                  onClick();
                }}
                onPointerEnter={warm}
                onPointerDown={warm}
                onFocus={warm}
                aria-label={active ? undefined : label}
                title={label}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'workspace-duo-tab inline-flex cursor-pointer touch-manipulation select-none items-center justify-center rounded-full transition-[background-color,color,padding,gap,transform] duration-200 active:scale-95',
                  active
                    ? 'is-active h-9.5 gap-1.5 bg-accent px-3 text-[12px] font-bold text-primary-strong'
                    : 'size-9.5 text-muted-foreground hover:bg-hover hover:text-foreground',
                )}
              >
                <Icon className="size-4 shrink-0" strokeWidth={active ? 2.25 : 1.85} aria-hidden="true" />
                {active ? <span className="whitespace-nowrap">{compactLabel}</span> : null}
              </Button>
            ))}
          </nav>

          <Button
            ref={utilityBtnRef}
            variant={null}
            size={null}
            type="button"
            aria-label="档案与快捷功能"
            aria-expanded={utilityOpen}
            aria-haspopup="dialog"
            title={activeCase ? `当前档案：${activeCase.name?.trim() || '未命名'} · 快捷菜单` : '档案与快捷功能'}
            onClick={() => setUtilityOpen(prev => !prev)}
            className={cn(
              'workspace-duo-utility-btn ws-duo-glass pointer-events-auto relative grid size-11.5 shrink-0 cursor-pointer place-items-center rounded-full transition-transform duration-200 hover:scale-105 active:scale-95',
              utilityHighlighted ? 'border-border-contrast text-primary-strong' : 'text-foreground',
            )}
          >
            {activeCaseInitial ? (
              <span
                aria-hidden="true"
                className="grid size-7 place-items-center rounded-full bg-ring-soft text-[12px] font-extrabold text-primary-strong"
              >
                {activeCaseInitial}
              </span>
            ) : (
              <SlidersHorizontal className="size-4.5" aria-hidden="true" />
            )}
          </Button>
        </>
      )}
    </div>
  );
}
