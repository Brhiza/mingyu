import * as React from 'react';
import { Button } from '../../../../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog';
import { cn } from '../../../../lib/utils';
import { useWorkspaceDetailDismiss } from '../../../contexts/WorkspaceModalContext';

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

export const BoardDetailCollectorContext = React.createContext<BoardDetailCollectorStore | null>(null);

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
          <DialogContent aria-describedby={undefined} className="max-w-[820px]" aria-label={dialogTitle}>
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
