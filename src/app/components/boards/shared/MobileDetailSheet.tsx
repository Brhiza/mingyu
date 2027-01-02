import * as React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { DialogBodyLock, isTopModalDialog, useDialogFocusTrap } from '../../../../components/ui/dialog';
import { cn } from '../../../../lib/utils';
import { useWorkspaceDetailDismiss } from '../../../contexts/WorkspaceModalContext';
import { matchesMediaQuery, useMediaQuery } from '../../../hooks/useMediaQuery';

const DETAIL_SHEET_MEDIA_QUERY = '(max-width: 1023px)';

export function useDetailSelection<T>() {
  const [selected, setSelected] = React.useState<T>();
  const [open, setOpen] = React.useState(false);
  const select = (value: T) => {
    setSelected(value);
    setOpen(matchesMediaQuery(DETAIL_SHEET_MEDIA_QUERY));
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
  const isMobile = useMediaQuery(DETAIL_SHEET_MEDIA_QUERY);
  React.useEffect(() => {
    if (!isMobile && open) onClose();
  }, [isMobile, open, onClose]);

  const sheetActive = open && isMobile;
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  useDialogFocusTrap(panelRef, sheetActive);
  useWorkspaceDetailDismiss(sheetActive, (next) => {
    if (!next) onClose();
  });

  React.useEffect(() => {
    if (!sheetActive) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && (!panelRef.current || isTopModalDialog(panelRef.current))) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [sheetActive, onClose]);

  const sheetNode = (
    <div className={cn('wb-detail-sheet', sheetActive && 'is-open z-[1400]')}>
      {sheetActive ? <DialogBodyLock /> : null}
      <div
        className={cn('wb-detail-backdrop absolute inset-0 bg-scrim backdrop-blur-sm', !sheetActive && 'hidden')}
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        tabIndex={sheetActive ? -1 : undefined}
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

  return sheetActive && typeof document !== 'undefined'
    ? createPortal(sheetNode, document.body)
    : sheetNode;
}
