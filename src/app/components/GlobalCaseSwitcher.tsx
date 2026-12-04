import * as React from 'react';
import { ChevronDown, User } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { PersonalCase } from '../../web/workspace/cases-store';
import { ChunkErrorBoundary } from './WorkspaceSkeleton';

const GlobalCaseMenu = React.lazy(() => import('../views/GlobalCaseMenu')
  .then(({ GlobalCaseMenu }) => ({ default: GlobalCaseMenu })));

export interface GlobalCaseSwitcherProps {
  cases: readonly PersonalCase[];
  activeCaseId: string | null;
  variant: 'desktop' | 'mobile' | 'rail';
  onSelectCase: (caseId: string | null) => void;
  onOpenManage: () => void;
  onNewCase: () => void;
}

const triggerStyle = {
  desktop: 'workspace-topbar-action-btn',
  rail: 'workspace-rail-util-btn',
  mobile: 'h-8 max-w-27 rounded-lg border border-border bg-popover px-2 text-xs font-bold hover:border-ring',
};

export function GlobalCaseSwitcher(props: GlobalCaseSwitcherProps) {
  const { cases, activeCaseId, variant } = props;
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const close = React.useCallback(() => setOpen(false), []);
  const activeCase = cases.find(item => item.id === activeCaseId);
  const displayName = activeCase ? activeCase.name?.trim() || '未命名' : variant === 'desktop' ? '无档案' : '档案';
  const initial = activeCase?.name?.trim().slice(0, 1);

  return (
    <div ref={rootRef} className={cn('global-case-switcher relative', `is-${variant}`)}>
      <button type="button" aria-haspopup="menu" aria-expanded={open}
        aria-label={activeCase ? `当前档案：${displayName}，点击切换` : '切换全局档案'}
        title={activeCase ? `当前档案：${displayName}` : '切换全局档案'}
        onClick={() => setOpen(previous => !previous)}
        className={cn(
          'global-case-trigger inline-flex cursor-pointer items-center gap-1.5',
          triggerStyle[variant],
          open && 'is-open', activeCase && 'has-active-case',
          (open || activeCase) && 'border-border-contrast bg-accent text-accent-foreground',
        )}>
        {initial ? (
          <span className="global-case-avatar-mini grid size-5 shrink-0 place-items-center rounded-sm bg-ring-soft text-[11px] font-extrabold text-primary-strong" aria-hidden="true">{initial}</span>
        ) : <User className="size-3.5 shrink-0" aria-hidden="true" />}
        {variant !== 'rail' && <>
          <span className="truncate">{displayName}</span>
          <ChevronDown className={cn('size-3 shrink-0 transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </>}
      </button>
      {open && <ChunkErrorBoundary resetKey="case-switcher" onReset={close}>
        <React.Suspense fallback={null}>
          <GlobalCaseMenu {...props} rootRef={rootRef} onClose={close} />
        </React.Suspense>
      </ChunkErrorBoundary>}
    </div>
  );
}
