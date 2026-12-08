import { listenForPopoverDismiss } from '../components/shared/popover-dismiss';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Check, ChevronRight, Plus, Search, UserRoundX, X } from 'lucide-react';
import { formatBirthTimeText, type PersonalCase } from '../../web/workspace/cases-store';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import type { GlobalCaseSwitcherProps } from '../components/GlobalCaseSwitcher';

interface GlobalCaseMenuProps extends GlobalCaseSwitcherProps {
  rootRef: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
}

function caseDate(profile: PersonalCase) {
  const calendar = profile.calendar === 'lunar' ? '农历' : '公历';
  const date = profile.year && profile.month && profile.day
    ? `${profile.year}-${String(profile.month).padStart(2, '0')}-${String(profile.day).padStart(2, '0')}` : '日期待补';
  return `${calendar} ${date} · ${formatBirthTimeText(profile)}`;
}

export function GlobalCaseMenu({ cases, activeCaseId, variant, rootRef, onClose, onSelectCase, onOpenManage, onNewCase }: GlobalCaseMenuProps) {
  const [query, setQuery] = React.useState('');
  const ref = React.useRef<HTMLDivElement>(null);
  const mobile = variant === 'mobile';
  const keyword = query.trim().toLowerCase();
  const matchingCases = cases.filter(item => `${item.name} ${item.birthPlace} ${item.year}-${item.month}-${item.day}`.toLowerCase().includes(keyword));
  const selected = cases.some(item => item.id === activeCaseId) ? activeCaseId : null;

  React.useEffect(() => listenForPopoverDismiss(document, (target) =>
    Boolean(rootRef.current?.contains(target as Node) || ref.current?.contains(target as Node)),
  onClose, () => rootRef.current?.querySelector('button')?.focus()), [onClose, rootRef]);

  const menu = (
    <div ref={ref} role="menu" aria-label="全局档案切换菜单" className={cn(
      'global-case-menu ws-glass-chrome flex min-w-0 flex-col overflow-hidden border border-border [box-shadow:var(--surface-highlight-inset),var(--shadow-lg)]',
      variant === 'desktop' && 'ws-popover-in absolute top-full right-0 z-1200 mt-2 w-[min(300px,calc(100vw-20px))] rounded-xl',
      variant === 'rail' && 'ws-popover-in is-rail-portal fixed bottom-3.5 left-19 z-1550 w-[min(300px,calc(100vw-92px))] rounded-xl',
      mobile && 'ws-sheet-up w-full max-h-[82dvh] rounded-t-3xl border-x-0 border-b-0 bg-popover',
    )}>
      {mobile && <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-border-strong" aria-hidden="true" />}
      <div className="global-case-menu-head flex items-center justify-between gap-2 border-b border-border px-3 py-2 text-sm">
        <strong>当前档案</strong>
        <div className="flex items-center gap-1.5">
          <Button variant="ghost" size="xs" onClick={() => { onClose(); onNewCase(); }}>
            <Plus className="size-3.5" aria-hidden="true" />新建
          </Button>
          {mobile && <Button variant="ghost" size="icon" aria-label="关闭档案列表" onClick={onClose}><X className="size-4" /></Button>}
        </div>
      </div>
      {cases.length > 6 && <label className="global-case-search m-2 flex items-center gap-2 rounded-lg border border-border bg-muted px-2.5 py-1.5">
        <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input type="search" autoComplete="off" placeholder="搜索档案…" aria-label="搜索可切换档案"
          className="min-w-0 flex-1 text-xs" value={query} onChange={event => setQuery(event.target.value)} />
      </label>}
      <div className="global-case-list ws-scroll-fade-y ws-scroll-fade-sm grid max-h-[min(320px,52dvh)] gap-0.5 overflow-y-auto p-1.5">
        {[null, ...matchingCases].map(profile => {
          const id = profile?.id ?? null;
          const name = profile ? profile.name?.trim() || '未命名' : '不选档案';
          return (
            <button key={id ?? 'no-case'} type="button" role="menuitemradio" aria-checked={id === selected}
              className={cn('global-case-item grid w-full cursor-pointer grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-2 rounded-lg p-2 text-left transition-colors hover:bg-hover', mobile && 'min-h-13', id === selected && 'is-selected bg-accent')}
              onClick={() => { onClose(); onSelectCase(id); }}>
              <span aria-hidden="true" className="global-case-avatar grid size-8 place-items-center rounded-lg bg-ring-soft text-sm font-extrabold text-primary-strong">
                {profile ? name.slice(0, 1) : <UserRoundX className="size-4" />}
              </span>
              <span className="global-case-copy grid min-w-0 text-xs">
                <strong className="truncate">{name}</strong>
                {profile && <small className="truncate text-muted-foreground">{caseDate(profile)}</small>}
              </span>
              {id === selected && <Check className="size-4 text-primary-strong" aria-hidden="true" />}
            </button>
          );
        })}
        {cases.length > 0 && matchingCases.length === 0 && <p className="global-case-empty p-3 text-center text-xs text-muted-foreground">没有找到匹配的档案</p>}
      </div>
      <Button variant="ghost" className={cn('global-case-footer h-auto justify-between rounded-none border-t border-border bg-muted py-3 text-primary-strong', mobile && 'pb-[calc(12px+env(safe-area-inset-bottom,0px))]')}
        onClick={() => { onClose(); onOpenManage(); }}>
        <span className="inline-flex items-center gap-1.5"><BookOpen className="size-3.5" aria-hidden="true" />管理全部档案</span>
        <ChevronRight className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
  if (variant === 'desktop' || typeof document === 'undefined') return menu;
  return createPortal(mobile ? (
    <div className="ws-fade-in fixed inset-0 z-2100 flex items-end justify-center bg-scrim backdrop-blur-[3px]">
      {menu}
    </div>
  ) : menu, document.body);
}
