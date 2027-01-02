import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog';
import { cn } from '../../../../lib/utils';
import {
  useWorkspaceModals,
  type TermModalFallback,
} from '../../../contexts/WorkspaceModalContext';
import {
  BoardDetailCollectorContext,
  BoardDetailCollectorProvider,
  BoardDetailCollectorReset,
  BoardDetailCollectorStore,
  BoardDetailTabsDialogBody,
  BoardDetailUnifiedTrigger,
  useBoardDetailCollectorEntries,
  type CollectedBoardDetail,
} from './BoardDetailCollector';
import { DetailList, type DetailItem } from './BoardLayout';
import { BoardMetaGrid, type BoardFacts } from './BoardShell';
import { MobileDetailSheet, useDetailSelection } from './MobileDetailSheet';

export {
  BoardDetailCollectorProvider,
  BoardDetailCollectorReset,
  BoardDetailCollectorStore,
  BoardDetailTabsDialogBody,
  BoardDetailUnifiedTrigger,
  MobileDetailSheet,
  useBoardDetailCollectorEntries,
  useDetailSelection,
  type CollectedBoardDetail,
};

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
      <DialogContent aria-describedby={undefined} className="wb-info-modal-dialog max-w-[640px]" aria-label={title}>
        <DialogHeader className="wb-info-modal-head items-center justify-between bg-(--surface-elevated)">
          <DialogTitle className="wb-info-modal-title">{title}</DialogTitle>
        </DialogHeader>
        <DialogBody className={cn(
          'wb-info-modal-body box-border flex min-w-0 flex-col gap-3 pb-6',
          'max-[679px]:px-[18px] max-[679px]:pt-3.5 max-[679px]:pb-[calc(24px+env(safe-area-inset-bottom,0px))]',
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
  const collector = React.useContext(BoardDetailCollectorContext);
  const id = React.useId();
  const renderRef = React.useRef<() => React.ReactNode>(() => null);
  renderRef.current = () => (
    <>
      {renderContent?.()}
      {facts && <BoardMetaGrid items={facts} />}
      {details && <DetailList items={details} />}
    </>
  );

  React.useLayoutEffect(() => {
    if (!collector) return;
    collector.upsert({
      id,
      label,
      title,
      badge,
      render: () => renderRef.current(),
    });
  }, [badge, collector, id, label, title]);

  React.useLayoutEffect(() => {
    if (!collector) return;
    return () => collector.remove(id);
  }, [collector, id]);

  if (collector) return null;

  return (
    <>
      <button
        type="button"
        className={cn(
          'wb-detail-trigger-btn inline-flex cursor-pointer appearance-none items-center gap-1.5 rounded-full',
          'border border-border bg-muted px-3 py-[5px] text-[0.78rem]/[1.35] font-semibold text-content-secondary',
          'transition-[border-color,background-color,color] duration-150',
          'hover:border-border-contrast hover:bg-ring-soft hover:text-primary-strong',
          'max-[679px]:px-[11px] max-[679px]:text-[0.74rem]',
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
