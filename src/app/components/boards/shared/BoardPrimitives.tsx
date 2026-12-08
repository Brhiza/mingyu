import * as React from 'react';
import { ChevronRight, X } from 'lucide-react';
import {
  Button,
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

export interface CollectedBoardDetail {
  id: string;
  label: string;
  title: string;
  badge?: string;
  render: () => React.ReactNode;
}

const EMPTY_BOARD_DETAILS: readonly CollectedBoardDetail[] = [];

export class BoardDetailCollectorStore {
  private readonly entries = new Map<string, CollectedBoardDetail>();
  private readonly listeners = new Set<() => void>();
  private snapshot: readonly CollectedBoardDetail[] = EMPTY_BOARD_DETAILS;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  upsert(entry: CollectedBoardDetail) {
    const existing = this.entries.get(entry.id);
    if (
      existing &&
      existing.label === entry.label &&
      existing.title === entry.title &&
      existing.badge === entry.badge
    ) {
      existing.render = entry.render;
      return;
    }
    this.entries.set(entry.id, entry);
    this.snapshot = Array.from(this.entries.values());
    this.emit();
  }

  remove(id: string) {
    if (!this.entries.delete(id)) return;
    this.snapshot = this.entries.size ? Array.from(this.entries.values()) : EMPTY_BOARD_DETAILS;
    this.emit();
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}

const BoardDetailCollectorContext = React.createContext<BoardDetailCollectorStore | null>(null);

export function BoardDetailCollectorProvider({ children }: { children: React.ReactNode }) {
  const storeRef = React.useRef<BoardDetailCollectorStore | null>(null);
  if (!storeRef.current) storeRef.current = new BoardDetailCollectorStore();
  return (
    <BoardDetailCollectorContext.Provider value={storeRef.current}>
      {children}
    </BoardDetailCollectorContext.Provider>
  );
}

export function BoardDetailCollectorReset({ children }: { children: React.ReactNode }) {
  return (
    <BoardDetailCollectorContext.Provider value={null}>
      {children}
    </BoardDetailCollectorContext.Provider>
  );
}

export function useBoardDetailCollectorEntries(): readonly CollectedBoardDetail[] {
  const collector = React.useContext(BoardDetailCollectorContext);
  const subscribe = React.useCallback(
    (listener: () => void) => (collector ? collector.subscribe(listener) : () => {}),
    [collector],
  );
  const getSnapshot = React.useCallback(
    () => (collector ? collector.getSnapshot() : EMPTY_BOARD_DETAILS),
    [collector],
  );
  return React.useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_BOARD_DETAILS);
}

export function BoardDetailTabsDialogBody({
  tabs,
  activeId,
  onSelect,
  reportTabId,
}: {
  tabs: readonly CollectedBoardDetail[];
  activeId: string;
  onSelect: (id: string) => void;
  reportTabId?: string;
}) {
  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs[0];
  if (!activeTab) return null;

  return (
    <BoardDetailCollectorReset>
      {tabs.length > 1 ? (
        <div
          className="wb-tabs mb-3 flex flex-wrap gap-1.5 border-b border-border pb-2.5"
          role="tablist"
          aria-label="依据与报告切换"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab.id === tab.id}
              className={cn(
                'wb-tab inline-flex cursor-pointer items-center gap-1 rounded-full border border-border bg-muted text-content-secondary transition-colors hover:border-border-contrast hover:text-primary-strong',
                activeTab.id === tab.id && 'is-active font-semibold',
              )}
              onClick={() => onSelect(tab.id)}
            >
              <span>{tab.label}</span>
              {tab.badge ? (
                <span className="rounded-full bg-primary/14 px-1.5 text-[0.68rem] font-bold text-primary-strong">
                  {tab.badge}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
      {reportTabId && activeTab.id === reportTabId ? (
        activeTab.render()
      ) : (
        <div className="wb-info-modal-body flex min-w-0 flex-col gap-3">
          {activeTab.title && activeTab.title !== activeTab.label ? (
            <h3 className="m-0 text-sm font-bold text-foreground">{activeTab.title}</h3>
          ) : null}
          {activeTab.render()}
        </div>
      )}
    </BoardDetailCollectorReset>
  );
}

export function BoardDetailUnifiedTrigger({
  label = '详细依据与典籍',
  dialogTitle = '盘面依据与典籍参考',
}: {
  label?: string;
  dialogTitle?: string;
}) {
  const entries = useBoardDetailCollectorEntries();
  const [open, setOpen] = React.useState(false);
  const [activeId, setActiveId] = React.useState('');
  useWorkspaceDetailDismiss(open, setOpen);

  if (!entries.length) return null;

  return (
    <>
      <div className="wb-detail-actions-bar">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => {
            setActiveId(entries[0]?.id ?? '');
            setOpen(true);
          }}
        >
          {label}
        </Button>
      </div>
      {open ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-w-[820px]" aria-label={dialogTitle}>
            <DialogHeader>
              <DialogTitle>{dialogTitle}</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <BoardDetailTabsDialogBody tabs={entries} activeId={activeId} onSelect={setActiveId} />
            </DialogBody>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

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
            'relative z-1 flex max-h-[76dvh] flex-col overflow-hidden rounded-t-[20px] border-t border-border-strong bg-popover',
            '[box-shadow:var(--surface-highlight-inset),var(--shadow-lg)]',
            'animate-[wbSheetSlideUp_0.24s_cubic-bezier(0.22,1,0.36,1)]',
          ],
        )}
        role={sheetActive ? 'dialog' : undefined}
        aria-modal={sheetActive ? 'true' : undefined}
        aria-label={label}
      >
        <div className={cn(
          'wb-detail-sheet-bar grid shrink-0 grid-cols-[40px_1fr_40px] items-center px-4 pt-2.5 pb-2',
          !sheetActive && 'hidden',
        )}>
          <span className="wb-detail-sheet-spacer" />
          <span className="wb-detail-handle h-1 w-[38px] justify-self-center rounded-full bg-border-strong" />
          <button
            type="button"
            className={cn(
              'wb-detail-close inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center justify-self-end',
              'rounded-full border border-border bg-muted p-0 text-[0.95rem] font-semibold text-popover-foreground transition-colors hover:bg-hover active:scale-95',
            )}
            aria-label={closeLabel}
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className={sheetActive ? 'ws-scroll-fade-y ws-scroll-fade-sm min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(24px+env(safe-area-inset-bottom,0px))]' : undefined}>
          {children}
        </div>
      </div>
    </div>
  );
}
