import * as React from 'react';
import { ChevronRight, X } from 'lucide-react';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/index';
import { cn } from '../../../../lib/utils';
import { hasOpenNestedDialog } from '../../../../components/ui/select-utils';
import { DetailList, type DetailItem } from './BoardLayout';
import { BoardMetaGrid, type BoardFacts } from './BoardShell';
import {
  useWorkspaceDetailDismiss,
  useWorkspaceModals,
  type TermModalFallback,
} from '../../../contexts/WorkspaceModalContext';

export function TermTrigger({
  label,
  query,
  className,
  fallback,
}: {
  label: string;
  query: string;
  className?: string;
  fallback?: TermModalFallback;
}) {
  const modals = useWorkspaceModals();
  return (
    <button
      type="button"
      className={cn('board-term-trigger', className)}
      title={`点击查看「${label}」详情与经文/百科释义`}
      onClick={(event) => {
        event.stopPropagation();
        modals.openTerm(query, fallback);
      }}
    >
      {label}
    </button>
  );
}

export function TermChipsBar({
  items,
  category,
  className = 'wb-chip-wrap',
}: {
  items: ReadonlyArray<string | { label: string; query: string }>;
  category: string;
  className?: string;
}) {
  const terms = new Map<string, string>();
  for (const item of items) {
    const label = (typeof item === 'string' ? item : item.label).trim();
    if (label && !terms.has(label)) terms.set(label, typeof item === 'string' ? item : item.query);
  }
  if (!terms.size) return null;

  return (
    <div className={className}>
      {[...terms].map(([label, query]) => (
        <TermTrigger
          key={label}
          label={label}
          query={query}
          className="wb-badge wb-badge-neutral"
          fallback={{ category }}
        />
      ))}
    </div>
  );
}

export function BoardInfoDialog({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="wb-info-modal-dialog max-w-[640px]" aria-label={title}>
        <DialogHeader className="wb-info-modal-head items-center justify-between bg-(--surface-elevated)">
          <DialogTitle className="wb-info-modal-title">{title}</DialogTitle>
        </DialogHeader>
        <DialogBody className={cn(
          'wb-info-modal-body box-border flex min-w-0 flex-col gap-3 pb-6',
          'max-[680px]:px-[18px] max-[680px]:pt-3.5 max-[680px]:pb-[calc(24px+env(safe-area-inset-bottom,0px))]',
        )}>
          {children}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

type ModalBody =
  | { renderContent: () => React.ReactNode; facts?: never; details?: never }
  | { facts: BoardFacts; renderContent?: never; details?: never }
  | { details: readonly DetailItem[]; renderContent?: never; facts?: never };

export function BoardModalTrigger({ label, title = label, badge, renderContent, facts, details }: ModalBody & {
  label: string;
  title?: string;
  badge?: string;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button
        type="button"
        className={cn(
          'wb-detail-trigger-btn inline-flex cursor-pointer appearance-none items-center gap-1.5 rounded-full',
          'border border-border bg-muted px-3 py-[5px] text-[0.78rem]/[1.35] font-semibold text-content-secondary',
          'transition-[border-color,background-color,color] duration-150',
          'hover:border-border-contrast hover:bg-ring-soft hover:text-primary-strong',
          'max-[680px]:px-[11px] max-[680px]:text-[0.74rem]',
        )}
        onClick={() => setOpen(true)}
      >
        <span className="wb-detail-trigger-label">{label}</span>
        {badge && (
          <span className="wb-detail-trigger-badge rounded-full bg-primary/14 px-[5px] text-[0.68rem] font-bold text-primary-strong">
            {badge}
          </span>
        )}
        <span className="wb-detail-trigger-arrow inline-flex items-center leading-none opacity-65" aria-hidden="true">
          <ChevronRight size={14} />
        </span>
      </button>
      {open ? (
        <BoardInfoDialog open={open} onOpenChange={setOpen} title={title}>
          {renderContent?.()}
          {facts && <BoardMetaGrid items={facts} />}
          {details && <DetailList items={details} />}
        </BoardInfoDialog>
      ) : null}
    </>
  );
}

export function BoardDetailBar({ children }: { children: React.ReactNode }) {
  const hasChildren = React.Children.toArray(children).some(Boolean);
  if (!hasChildren) return null;
  return <div className="wb-detail-actions-bar">{children}</div>;
}

const DETAIL_SHEET_MEDIA_QUERY = '(max-width: 899px)';

export function useDetailSelection<T>() {
  const [selected, setSelected] = React.useState<T>();
  const [open, setOpen] = React.useState(false);
  const select = (value: T) => {
    setSelected(value);
    setOpen(window.matchMedia(DETAIL_SHEET_MEDIA_QUERY).matches);
  };
  const close = React.useCallback(() => setOpen(false), []);
  return { selected, select, open, close };
}

export function MobileDetailSheet({
  open,
  onClose,
  label = '宫位详情',
  closeLabel = '关闭宫位详情',
  children,
}: {
  open: boolean;
  onClose: () => void;
  label?: string;
  closeLabel?: string;
  children: React.ReactNode;
}) {
  const [isMobile, setIsMobile] = React.useState(() =>
    typeof window !== 'undefined' && window.matchMedia(DETAIL_SHEET_MEDIA_QUERY).matches,
  );
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia(DETAIL_SHEET_MEDIA_QUERY);
    const update = () => {
      setIsMobile(media.matches);
      if (!media.matches && open) onClose();
    };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [open, onClose]);

  const sheetActive = open && isMobile;
  useWorkspaceDetailDismiss(sheetActive, (next) => {
    if (!next) onClose();
  });

  React.useEffect(() => {
    if (!sheetActive) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !hasOpenNestedDialog()) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [sheetActive, onClose]);

  return (
    <div className={cn('wb-detail-sheet', sheetActive && 'is-open')}>
      <div
        className={cn('wb-detail-backdrop absolute inset-0 bg-scrim backdrop-blur-sm', !sheetActive && 'hidden')}
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        className={cn(
          'wb-detail-sheet-panel',
          sheetActive && [
            'relative z-1 max-h-[76dvh] overflow-y-auto rounded-t-[20px] border-t border-border-strong bg-popover',
            'px-4 pt-2.5 pb-[calc(24px+env(safe-area-inset-bottom,0px))] shadow-[0_-12px_36px_rgba(28,25,23,0.18)]',
            'animate-[wbSheetSlideUp_0.24s_cubic-bezier(0.22,1,0.36,1)]',
          ],
        )}
        role={sheetActive ? 'dialog' : undefined}
        aria-modal={sheetActive ? 'true' : undefined}
        aria-label={label}
      >
        <div className={cn(
          'wb-detail-sheet-bar mb-2.5 grid grid-cols-[40px_1fr_40px] items-center',
          !sheetActive && 'hidden',
        )}>
          <span className="wb-detail-sheet-spacer" />
          <span className="wb-detail-handle h-1 w-[38px] justify-self-center rounded-full bg-border-strong" />
          <button
            type="button"
            className={cn(
              'wb-detail-close inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center justify-self-end',
              'rounded-full border border-border bg-muted p-0 text-[0.95rem] font-semibold text-popover-foreground',
            )}
            aria-label={closeLabel}
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
