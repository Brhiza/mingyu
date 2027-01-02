import * as React from 'react';
import { cn } from '../../lib/utils';
import { Badge } from './badge';
import { SegmentedTabs, type TabOption } from './tabs';

export interface PageHeaderProps<T extends string = string> {
  title: string;
  badgeText?: string;
  subtitle?: string;
  activeTab?: T;
  tabs?: ReadonlyArray<TabOption<T>>;
  tabsAriaLabel?: string;
  onTabChange?: (tab: T) => void;
  tabsClassName?: string;
  rightSlot?: React.ReactNode;
  className?: string;
}

/**
 * 全站唯一标准化 React 页头组件：「左标题 · 右选项 / 操作区」。
 */
export function PageHeader<T extends string = string>({
  title,
  badgeText,
  subtitle,
  activeTab,
  tabs,
  tabsAriaLabel,
  onTabChange,
  tabsClassName,
  rightSlot,
  className,
}: PageHeaderProps<T>) {
  const hasTabs = tabs?.length && activeTab !== undefined && onTabChange;

  return (
    <header
      className={cn(
        'ws-page-header workspace-ui-page-header w-full min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:gap-y-3 border-0 bg-transparent p-0',
        !hasTabs && !rightSlot ? 'hidden min-[680px]:flex' : 'flex',
        className,
      )}
    >
      <div className="ws-page-header-title-block order-1 hidden min-[680px]:grid min-w-0 flex-1 gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="ws-page-title m-0 whitespace-nowrap font-sans text-[21px] sm:text-[22px] font-semibold leading-[1.25] tracking-[-0.02em] text-foreground">
            {title}
          </h1>
          {badgeText ? (
            <Badge variant="outline" className="shrink-0 font-mono text-[11.5px]">
              {badgeText}
            </Badge>
          ) : null}
        </div>
        {subtitle ? (
          <p className="m-0 font-sans text-[13px] leading-normal text-[var(--text-muted)]">
            {subtitle}
          </p>
        ) : null}
      </div>

      {rightSlot ? (
        <div className="ws-page-header-actions order-2 flex shrink-0 items-center justify-end gap-2 sm:order-3">
          {rightSlot}
        </div>
      ) : null}

      {hasTabs ? (
        <div className="ws-page-header-tabs-wrap order-3 w-full max-w-full sm:order-2 sm:w-auto sm:flex sm:items-center sm:justify-end">
          <SegmentedTabs
            value={activeTab}
            onValueChange={onTabChange}
            options={tabs}
            ariaLabel={tabsAriaLabel}
            fullWidthOnMobile
            className={cn('ws-page-tabs', tabsClassName)}
          />
        </div>
      ) : null}
    </header>
  );
}

export interface SubPillBarProps<T extends string = string> {
  value: T;
  items: ReadonlyArray<TabOption<T>>;
  onValueChange: (value: T) => void;
  ariaLabel: string;
  tone?: 'primary' | 'secondary';
  className?: string;
}

export function SubPillBar<T extends string = string>({
  value,
  items,
  onValueChange,
  ariaLabel,
  tone = 'primary',
  className,
}: SubPillBarProps<T>) {
  const isSecondary = tone === 'secondary';
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const tabRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const hasActiveItem = items.some((item) => item.id === value);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (items.length <= 1) return;
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % items.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = items.length - 1;
    else return;
    event.preventDefault();
    const target = items[nextIndex];
    if (!target) return;
    onValueChange(target.id);
    tabRefs.current[nextIndex]?.focus();
  };

  React.useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const centerActiveTab = () => {
      if (el.scrollWidth <= el.clientWidth) return;
      const activeBtn = el.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!activeBtn) return;
      el.scrollLeft = Math.max(
        0,
        activeBtn.offsetLeft - el.clientWidth / 2 + activeBtn.clientWidth / 2,
      );
    };
    centerActiveTab();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(centerActiveTab);
    observer.observe(el);
    return () => observer.disconnect();
  }, [value, items.length]);

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'ws-sub-pills',
        isSecondary
          ? 'flex w-fit max-w-full min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar lg:flex-wrap lg:overflow-visible mt-0 mb-2 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-1 sm:mb-3'
          : 'workspace-ui-tabs mt-0 mb-1 min-[680px]:mb-0 overflow-x-auto no-scrollbar lg:flex-wrap lg:overflow-visible',
        className,
      )}
    >
      {items.map((item, idx) => {
        const active = value === item.id;
        const tabIndex = active || (!hasActiveItem && idx === 0) ? 0 : -1;
        const prevGroup = idx > 0 ? items[idx - 1]?.group : undefined;
        const showDivider = Boolean(item.group && prevGroup && item.group !== prevGroup);
        return (
          <React.Fragment key={item.id}>
            {showDivider ? (
              <span
                aria-hidden="true"
                data-testid="subpill-group-divider"
                className={
                  isSecondary
                    ? 'mx-0.5 h-3.5 w-px shrink-0 bg-[var(--border-strong)]/60'
                    : 'workspace-ui-tab-divider'
                }
              />
            ) : null}
            <button
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              tabIndex={tabIndex}
              aria-selected={active}
              onClick={() => onValueChange(item.id)}
              onKeyDown={(event) => handleKeyDown(event, idx)}
              className={cn(
                'focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                isSecondary
                  ? cn(
                      'workspace-tier2-method-pill whitespace-nowrap cursor-pointer transition-[color,background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97]',
                      'h-7 px-2.5 rounded-lg border-0 font-sans text-[12.5px] sm:px-3',
                      active
                        ? 'is-active bg-[var(--surface-elevated-strong)] text-[var(--accent-strong)] font-extrabold shadow-xs'
                        : 'bg-transparent text-[var(--text-muted)] font-semibold hover:text-[var(--text-strong)]',
                    )
                  : cn('workspace-ui-tab', active && 'is-active'),
              )}
            >
              {item.label}
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
}
