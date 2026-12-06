import type { ReactNode } from 'react';
import { cn } from '../../../lib/utils';

export const resultDockCopyClass = 'workspace-result-mobile-dock-copy inline-flex min-h-9.5 min-w-0 flex-auto cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-primary-strong px-3.5 text-[13px] font-bold text-primary-foreground shadow-sm transition enabled:active:scale-98 disabled:cursor-not-allowed disabled:opacity-45';

export function ResultMobileDock({ assistantOpen, assistantLabel, onSelect, action, live }: {
  assistantOpen: boolean; assistantLabel: string; onSelect: (open: boolean) => void; action: ReactNode; live?: boolean;
}) {
  return <div className={cn(
    'workspace-result-mobile-dock fixed inset-x-0 flex items-center justify-between gap-2.5 border-t border-border bg-popover/92 px-3 pt-2 shadow-lg backdrop-blur-xl min-[680px]:hidden',
    live
      ? 'live-divination-mobile-dock bottom-[calc(52px+env(safe-area-inset-bottom,0px))] z-880 pb-2'
      : 'bottom-0 z-820 pb-[calc(8px+env(safe-area-inset-bottom,0px))]',
  )} data-testid={live ? 'divination-mobile-dock' : undefined}>
    <div className="workspace-result-mobile-dock-seg inline-flex flex-none items-center gap-0.5 rounded-lg border border-border bg-muted p-0.75"
      role="tablist" aria-label="盘面与提示词切换">
      {[false, true].map((open) => <button key={String(open)} type="button" role="tab" aria-selected={assistantOpen === open}
        className={cn(
          'workspace-result-mobile-dock-tab min-h-8 cursor-pointer whitespace-nowrap rounded-md px-3.25 text-[13px] font-bold text-muted-foreground transition-colors aria-selected:bg-accent aria-selected:text-accent-foreground',
          assistantOpen === open && 'is-active',
        )}
        onClick={() => onSelect(open)}>{open ? assistantLabel : '盘面'}</button>)}
    </div>
    {action}
  </div>;
}
