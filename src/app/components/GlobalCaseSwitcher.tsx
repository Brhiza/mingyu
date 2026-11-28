import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { BookOpen, Check, ChevronDown, ChevronRight, Plus, Search, User, UserRoundX, X } from 'lucide-react';
import { formatBirthTimeText, type PersonalCase } from '../../v2-ui/cases-store';
import { cn } from '../../lib/utils';

export interface GlobalCaseSwitcherProps {
  cases: readonly PersonalCase[];
  activeCaseId: string | null;
  variant: 'desktop' | 'mobile' | 'rail';
  onSelectCase: (caseId: string | null) => void;
  onOpenManage: () => void;
  onNewCase: () => void;
}

function formatCaseShortDate(profile: PersonalCase): string {
  const cal = (profile.calendar ?? profile.dateType) === 'lunar' ? '农历' : '公历';
  const y = String(profile.year || '').trim();
  const m = String(profile.month || '').trim().padStart(2, '0');
  const d = String(profile.day || '').trim().padStart(2, '0');
  const datePart = y && m && d ? `${y}-${m}-${d}` : '日期待补';
  const timePart = formatBirthTimeText(profile);
  return `${cal} ${datePart} · ${timePart}`;
}

export function GlobalCaseSwitcher({
  cases,
  activeCaseId,
  variant,
  onSelectCase,
  onOpenManage,
  onNewCase,
}: GlobalCaseSwitcherProps) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const rootRef = React.useRef<HTMLDivElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);

  const activeCase = React.useMemo(
    () => (activeCaseId ? cases.find((item) => item.id === activeCaseId) ?? null : null),
    [activeCaseId, cases],
  );

  const filteredCases = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return cases;
    return cases.filter((item) => {
      const hay = `${item.name} ${item.birthPlace} ${item.year}-${item.month}-${item.day}`.toLowerCase();
      return hay.includes(q);
    });
  }, [cases, query]);

  React.useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handlePick = (nextId: string | null) => {
    setOpen(false);
    onSelectCase(nextId);
  };

  const displayName = activeCase
    ? activeCase.name?.trim() || '未命名'
    : variant === 'desktop'
      ? '无档案'
      : '档案';
  const initialChar = activeCase ? activeCase.name?.trim().slice(0, 1) || '' : '';

  const renderMenuBody = (isMobileSheet = false) => (
    <>
      {isMobileSheet ? (
        <div className="mx-auto mt-2 mb-0.5 h-1 w-9 shrink-0 rounded-full bg-[var(--border-strong)]" aria-hidden="true" />
      ) : null}
      <div className="global-case-menu-head">
        <div className="flex items-center justify-between gap-2">
          <strong>当前档案</strong>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onNewCase();
              }}
              className="inline-flex items-center gap-0.5 border-0 bg-transparent p-0 text-[12px] font-bold text-[var(--accent-strong)] cursor-pointer hover:underline"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>新建</span>
            </button>
            {isMobileSheet ? (
              <button
                type="button"
                aria-label="关闭档案列表"
                onClick={() => setOpen(false)}
                className="inline-flex size-7 items-center justify-center rounded-full border-0 bg-[var(--surface-soft)] text-[var(--text-muted)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {cases.length > 6 ? (
        <label className="global-case-search">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <input
            type="search"
            autoComplete="off"
            placeholder="搜索档案…"
            aria-label="搜索可切换档案"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      ) : null}

      <div className={cn('global-case-list', isMobileSheet && 'max-h-[52dvh]')}>
        <button
          type="button"
          role="menuitemradio"
          aria-checked={!activeCase}
          className={cn('global-case-item', isMobileSheet && 'min-h-[52px]', !activeCase && 'is-selected')}
          onClick={() => handlePick(null)}
        >
          <span className="global-case-avatar is-none" aria-hidden="true">
            <UserRoundX className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="global-case-copy">
            <strong>不选档案</strong>
          </span>
          {!activeCase ? <Check className="h-4 w-4 shrink-0 text-[var(--accent-strong)]" /> : null}
        </button>

        {filteredCases.map((profile) => {
          const selected = activeCase?.id === profile.id;
          const name = profile.name?.trim() || '未命名';
          return (
            <button
              key={profile.id}
              type="button"
              role="menuitemradio"
              aria-checked={selected}
              className={cn('global-case-item', isMobileSheet && 'min-h-[52px]', selected && 'is-selected')}
              onClick={() => handlePick(profile.id)}
            >
              <span className="global-case-avatar" aria-hidden="true">
                {name.slice(0, 1)}
              </span>
              <span className="global-case-copy">
                <strong>{name}</strong>
                <small>{formatCaseShortDate(profile)}</small>
              </span>
              {selected ? <Check className="h-4 w-4 shrink-0 text-[var(--accent-strong)]" /> : null}
            </button>
          );
        })}

        {cases.length > 0 && filteredCases.length === 0 ? (
          <p className="global-case-empty">没有找到匹配的档案</p>
        ) : null}
      </div>

      <button
        type="button"
        className={cn('global-case-footer', isMobileSheet && 'min-h-[48px] pb-[calc(12px+env(safe-area-inset-bottom,0px))]')}
        onClick={() => {
          setOpen(false);
          onOpenManage();
        }}
      >
        <span className="inline-flex items-center gap-1.5">
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          <span>管理全部档案</span>
        </span>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </>
  );

  return (
    <div ref={rootRef} className={cn('global-case-switcher', `is-${variant}`)}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={activeCase ? `当前档案：${displayName}，点击切换` : '切换全局档案'}
        title={activeCase ? `当前档案：${displayName}` : '切换全局档案'}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'global-case-trigger',
          variant === 'desktop'
            ? 'workspace-topbar-action-btn inline-flex items-center gap-1.5'
            : variant === 'rail'
              ? 'workspace-rail-util-btn'
              : 'inline-flex h-8 max-w-[108px] items-center gap-1 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-2 text-[12px] font-bold text-[var(--text-strong)] cursor-pointer transition-colors hover:border-[var(--accent)]',
          open && 'is-open',
          activeCase && 'has-active-case',
        )}
      >
        {initialChar ? (
          <span className="global-case-avatar-mini" aria-hidden="true">
            {initialChar}
          </span>
        ) : (
          <User className={variant === 'rail' ? 'h-4 w-4 shrink-0' : 'h-3.5 w-3.5 shrink-0 opacity-80'} aria-hidden="true" />
        )}
        {variant !== 'rail' ? (
          <>
            <span className="truncate">{displayName}</span>
            <ChevronDown
              className={cn('h-3 w-3 shrink-0 opacity-70 transition-transform', open && 'rotate-180')}
              aria-hidden="true"
            />
          </>
        ) : null}
      </button>

      {open && variant === 'desktop' ? (
        <div
          ref={menuRef}
          className="global-case-menu"
          role="menu"
          aria-label="全局档案切换菜单"
        >
          {renderMenuBody(false)}
        </div>
      ) : null}

      {open && variant === 'rail' && typeof document !== 'undefined'
        ? ReactDOM.createPortal(
            <div
              ref={menuRef}
              className="global-case-menu is-rail-portal"
              role="menu"
              aria-label="全局档案切换菜单"
            >
              {renderMenuBody(false)}
            </div>,
            document.body,
          )
        : null}

      {open && variant === 'mobile' && typeof document !== 'undefined'
        ? ReactDOM.createPortal(
            <div
              className="fixed inset-0 z-[2100] flex items-end justify-center bg-[var(--backdrop-scrim)] backdrop-blur-[3px]"
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) setOpen(false);
              }}
            >
              <div
                ref={menuRef}
                role="menu"
                aria-label="全局档案切换菜单"
                className="ws-sheet-up flex w-full max-h-[82dvh] flex-col overflow-hidden rounded-t-[24px] border-t border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] shadow-[0_-14px_40px_rgba(24,18,12,0.22)]"
              >
                {renderMenuBody(true)}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
