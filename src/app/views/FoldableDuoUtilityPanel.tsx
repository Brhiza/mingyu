import * as React from 'react';
import {
  BookOpen,
  Check,
  ChevronRight,
  Heart,
  Minimize2,
  Plus,
  Search,
  UserRoundX,
  type LucideIcon,
} from 'lucide-react';
import { APP_NAME } from '../../brand-config';
import { Button } from '../../components/ui/button';
import { useDialogFocusTrap } from '../../components/ui/dialog';
import { cn } from '../../lib/utils';
import { formatCaseBirthSummary, type PersonalCase } from '../../web/workspace/cases-store';

export interface FoldableDuoQuickAction {
  id: string;
  label: string;
  Icon: LucideIcon;
  active: boolean;
  warm?: () => void;
  onClick: () => void;
}

export interface FoldableDuoUtilityPanelProps {
  utilityPanelRef: React.RefObject<HTMLDivElement | null>;
  cases: readonly PersonalCase[];
  activeCaseId: string | null;
  caseQuery: string;
  onCaseQueryChange: (value: string) => void;
  quickActions: readonly FoldableDuoQuickAction[];
  meritBoxUrl?: string;
  onClose: () => void;
  onCollapse: () => void;
  onGoHome: () => void;
  onNewCase: () => void;
  onSelectCase: (caseId: string | null) => void;
  onOpenCaseManager: () => void;
  renderBrandSeal: () => React.ReactNode;
}

const caseBirthSummary = formatCaseBirthSummary;

/**
 * 折叠屏伴生悬浮面板：提供回首页、快捷入口、功德箱与当前档案搜索切换。
 */
export function FoldableDuoUtilityPanel({
  utilityPanelRef,
  cases,
  activeCaseId,
  caseQuery,
  onCaseQueryChange,
  quickActions,
  meritBoxUrl,
  onClose,
  onCollapse,
  onGoHome,
  onNewCase,
  onSelectCase,
  onOpenCaseManager,
  renderBrandSeal,
}: FoldableDuoUtilityPanelProps) {
  const keyword = caseQuery.trim().toLowerCase();
  const matchingCases = keyword
    ? cases.filter(item => `${item.name} ${item.birthPlace} ${item.year}-${item.month}-${item.day}`.toLowerCase().includes(keyword))
    : cases;
  const selectedCaseId = cases.some(item => item.id === activeCaseId) ? activeCaseId : null;
  useDialogFocusTrap(utilityPanelRef);

  return (
    <div
      ref={utilityPanelRef}
      role="dialog"
      aria-modal="true"
      aria-label="档案与快捷功能面板"
      tabIndex={-1}
      className={cn(
        'workspace-duo-utility-panel ws-duo-glass ws-popover-in pointer-events-auto fixed z-960 flex flex-col overflow-hidden rounded-2xl',
        'right-[max(12px,env(safe-area-inset-right,0px))] bottom-[calc(66px+env(safe-area-inset-bottom,0px))]',
        'w-[min(308px,calc(100vw-24px))] max-h-[min(76dvh,540px)]',
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/80 px-3 py-2">
        <button
          type="button"
          onClick={() => {
            onClose();
            onGoHome();
          }}
          className="inline-flex min-w-0 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left text-foreground transition-opacity hover:opacity-80"
        >
          <span className="inline-flex shrink-0 scale-85 origin-left">{renderBrandSeal()}</span>
          <strong className="truncate text-[13.5px] font-extrabold">{APP_NAME}</strong>
        </button>
        <Button
          variant="ghost"
          size="xs"
          aria-label="收起悬浮导航"
          onClick={onCollapse}
          className="h-7 shrink-0 gap-1 rounded-full px-2.5 text-[11.5px] text-muted-foreground hover:text-foreground"
        >
          <Minimize2 className="size-3.5" aria-hidden="true" />
          <span>收起</span>
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-1.5 border-b border-border/80 p-2.5 sm:grid-flow-col sm:auto-cols-fr">
        {quickActions.map(({ id, label, Icon, active, warm, onClick }) => (
          <Button
            key={id}
            variant={null}
            size={null}
            aria-current={active ? 'page' : undefined}
            onPointerEnter={warm}
            onPointerDown={warm}
            onFocus={warm}
            onClick={onClick}
            className={cn(
              'inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-semibold transition-colors',
              active
                ? 'border-border-contrast bg-accent text-accent-foreground'
                : 'border-border/70 bg-muted/65 text-foreground hover:border-border-contrast hover:bg-hover',
            )}
          >
            <Icon className="size-3.5 shrink-0 text-primary-strong" aria-hidden="true" />
            <span className="truncate">{label}</span>
          </Button>
        ))}
        {meritBoxUrl ? (
          <a
            href={meritBoxUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-border/70 bg-muted/65 px-2 text-xs font-semibold text-primary-strong no-underline transition-colors hover:border-border-contrast hover:bg-hover"
          >
            <Heart className="size-3.5 shrink-0 fill-current" aria-hidden="true" />
            <span className="truncate">功德箱</span>
          </a>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2 text-xs">
        <strong className="font-bold text-foreground">当前档案</strong>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            onClose();
            onNewCase();
          }}
          className="h-7 gap-1 px-2 text-xs"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          新建
        </Button>
      </div>
      {cases.length > 6 && (
        <label className="m-2 mb-1 flex items-center gap-2 rounded-lg border border-border bg-muted/75 px-2.5 py-1.5">
          <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            autoComplete="off"
            placeholder="搜索档案…"
            aria-label="搜索可切换档案"
            className="min-w-0 flex-1 bg-transparent text-xs focus-visible:outline-hidden"
            value={caseQuery}
            onChange={event => onCaseQueryChange(event.target.value)}
          />
        </label>
      )}
      <div className="ws-scroll-fade-y ws-scroll-fade-sm grid max-h-[min(240px,38dvh)] gap-0.5 overflow-y-auto p-1.5">
        {[null, ...matchingCases].map((profile) => {
          const id = profile?.id ?? null;
          const name = profile ? profile.name?.trim() || '未命名' : '不选档案';
          return (
            <button
              key={id ?? 'no-case'}
              type="button"
              aria-pressed={id === selectedCaseId}
              onClick={() => {
                onClose();
                onSelectCase(id);
              }}
              className={cn(
                'grid w-full cursor-pointer grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-2 rounded-lg p-1.5 text-left transition-colors hover:bg-hover',
                id === selectedCaseId && 'bg-accent',
              )}
            >
              <span
                aria-hidden="true"
                className="grid size-7 place-items-center rounded-lg bg-ring-soft text-xs font-extrabold text-primary-strong"
              >
                {profile ? name.slice(0, 1) : <UserRoundX className="size-3.5" />}
              </span>
              <span className="grid min-w-0 text-xs">
                <strong className="truncate">{name}</strong>
                {profile && (
                  <small className="truncate text-[10.5px] text-muted-foreground">
                    {caseBirthSummary(profile)}
                  </small>
                )}
              </span>
              {id === selectedCaseId && <Check className="size-3.5 text-primary-strong" aria-hidden="true" />}
            </button>
          );
        })}
        {cases.length > 0 && matchingCases.length === 0 && (
          <p className="p-3 text-center text-xs text-muted-foreground">没有找到匹配的档案</p>
        )}
      </div>
      <Button
        variant="ghost"
        className="h-auto justify-between rounded-none border-t border-border/80 bg-muted/60 px-3 py-2.5 text-xs font-semibold text-primary-strong"
        onClick={() => {
          onClose();
          onOpenCaseManager();
        }}
      >
        <span className="inline-flex items-center gap-1.5">
          <BookOpen className="size-3.5" aria-hidden="true" />
          管理全部档案
        </span>
        <ChevronRight className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
}
