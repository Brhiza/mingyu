import { ChevronLeft } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { cn } from '../../../lib/utils';

export const MOBILE_TOPBAR_CHROME_CLASS =
  'ws-glass-chrome flex h-[calc(46px+env(safe-area-inset-top,0px))] shrink-0 items-center justify-between gap-2 border-b border-border pt-[env(safe-area-inset-top,0px)] pl-[max(12px,env(safe-area-inset-left,0px))] pr-[max(12px,env(safe-area-inset-right,0px))]';

export const MOBILE_TOPBAR_LEFT_CLASS = 'flex min-w-0 items-center gap-1.5';

export const MOBILE_TOPBAR_TITLE_CLASS =
  'workspace-mobile-header-title truncate text-[14.5px] font-extrabold text-foreground';

export function MobileBackButton({
  ariaLabel,
  onClick,
  className,
}: {
  ariaLabel: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={ariaLabel}
      onClick={onClick}
      className={cn('workspace-mobile-back size-9 shrink-0 bg-muted', className)}
    >
      <ChevronLeft className="size-5" aria-hidden="true" />
    </Button>
  );
}
