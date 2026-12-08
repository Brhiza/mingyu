import * as React from 'react';
import { cn } from '../../lib/utils';

export interface TabOption<T extends string = string> {
  id: T;
  label: string;
  extraClass?: string;
  group?: string;
}

export interface SegmentedTabsProps<T extends string = string> {
  value: T;
  onValueChange: (value: T) => void;
  options: ReadonlyArray<TabOption<T>>;
  ariaLabel?: string;
  className?: string;
  itemClassName?: string;
  fullWidthOnMobile?: boolean;
}

/**
 * 统一「分段标签条」原语（对应 `.workspace-ui-tabs > .workspace-ui-tab` 单一视觉规范）。
 */
export function SegmentedTabs<T extends string = string>({
  value,
  onValueChange,
  options,
  ariaLabel,
  className,
  itemClassName,
  fullWidthOnMobile = false,
}: SegmentedTabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'ws-scroll-fade-x ws-scroll-fade-sm inline-flex w-fit justify-self-start self-start min-w-0 max-w-full items-center gap-1 overflow-x-auto rounded-[10px] bg-[var(--state-idle-surface)] p-[3px] [scrollbar-width:none]',
        fullWidthOnMobile && 'max-[679px]:w-full',
        className,
      )}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onValueChange(opt.id)}
            className={cn(
              'workspace-ui-tab font-sans font-medium focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
              fullWidthOnMobile
                ? 'flex-none max-[679px]:flex-1 max-[679px]:px-1.5 max-[679px]:text-[12px] max-[679px]:text-center'
                : 'flex-none',
              active && 'is-active font-semibold',
              opt.extraClass,
              itemClassName,
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
