import * as React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface CollapsibleSectionProps {
  title: React.ReactNode;
  meta?: React.ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  expandLabel?: string;
  collapseLabel?: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * 通用可折叠区块：统一头部标题、辅助摘要、展开/收起按钮及无障碍状态。
 */
export function CollapsibleSection({
  title,
  meta,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  expandLabel = '展开',
  collapseLabel = '收起',
  className,
  children,
}: CollapsibleSectionProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;

  const handleToggle = () => {
    const next = !open;
    if (!isControlled) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  return (
    <div className={cn('grid gap-2', className)}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="text-[13px] font-semibold text-foreground">{title}</span>
          {meta ? <span className="text-xs text-muted-foreground">{meta}</span> : null}
        </div>
        <button
          type="button"
          aria-expanded={open}
          onClick={handleToggle}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[8px] border border-border bg-popover px-2.5 text-xs font-medium text-content-secondary cursor-pointer transition-colors hover:border-border-contrast hover:text-primary-strong"
        >
          <span>{open ? collapseLabel : expandLabel}</span>
          {open ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>
      {open ? children : null}
    </div>
  );
}
