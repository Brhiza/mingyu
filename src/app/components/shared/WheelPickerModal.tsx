import * as React from 'react';
import { createPortal } from 'react-dom';
import { DialogBodyLock, isTopModalDialog, useDialogFocusTrap } from '../../../components/ui/dialog';
import { isExpandedSelectTarget } from '../../../components/ui/select-utils';
import {
  normalizeWheelDraft,
  WheelColumnsView,
  type WheelPickerColumn,
  type WheelPickerOption,
} from './WheelColumnsView';

export type { WheelPickerColumn, WheelPickerOption };

export interface WheelPickerModalProps {
  open: boolean;
  title: string;
  columns: ReadonlyArray<WheelPickerColumn>;
  value: string[];
  cancelText?: string;
  confirmText?: string;
  headerExtra?: React.ReactNode;
  onChange?: (values: string[]) => void;
  onCancel: () => void;
  onConfirm: (values: string[]) => void;
}

export function WheelPickerModal({
  open,
  title,
  columns,
  value,
  cancelText = '取消',
  confirmText = '确定',
  headerExtra,
  onChange,
  onCancel,
  onConfirm,
}: WheelPickerModalProps) {
  const [draft, setDraft] = React.useState<string[]>(() => normalizeWheelDraft(columns, value));
  const draftRef = React.useRef(draft);
  draftRef.current = draft;
  const dialogRef = React.useRef<HTMLElement | null>(null);
  useDialogFocusTrap(dialogRef, open);

  React.useEffect(() => {
    if (!open) return;
    const next = normalizeWheelDraft(columns, value);
    setDraft(next);
    draftRef.current = next;
  }, [open, columns, value]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape'
        && !event.defaultPrevented
        && !isExpandedSelectTarget(event.target)
        && dialogRef.current
        && isTopModalDialog(dialogRef.current)
      ) {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, onCancel]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      data-dialog-layer="nested"
      className={`ui-picker-layer ws-fade-in fixed inset-0 z-[1700] flex items-center justify-center bg-scrim p-4.5 backdrop-blur-[3px]
        max-[679px]:items-end max-[679px]:p-0`}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <DialogBodyLock />
      <section ref={dialogRef} tabIndex={-1} className={`ui-picker-dialog ws-dialog-in w-[min(460px,_100%)] rounded-2xl border border-border bg-popover
        [box-shadow:var(--surface-highlight-inset),var(--shadow-lg)] overflow-hidden
        max-[679px]:w-full max-[679px]:rounded-t-[22px] max-[679px]:rounded-b-none max-[679px]:border-x-0 max-[679px]:border-b-0
        max-[679px]:[padding-bottom:env(safe-area-inset-bottom,_0px)] max-[679px]:[animation-name:ws-sheet-up]`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="mx-auto mt-2 mb-0.5 h-1 w-9 rounded-full bg-border-strong min-[680px]:hidden" aria-hidden="true" />
        <header className="ui-picker-header grid grid-cols-[72px_1fr_72px] items-center min-h-12.5 py-0 px-2 border-b border-border">
          <button type="button" className="ui-picker-action h-9 border-0 bg-transparent py-0 px-2.5 rounded-[9px] text-[13.5px] font-semibold text-muted-foreground transition-colors hover:bg-hover hover:text-foreground cursor-pointer first:text-left last:text-right" onClick={onCancel}>
            {cancelText}
          </button>
          <h2 className="m-0 text-[14.5px] font-extrabold text-foreground text-center whitespace-nowrap overflow-hidden text-ellipsis">{title}</h2>
          <button
            type="button"
            className="ui-picker-action confirm h-9 border-0 bg-transparent py-0 px-2.5 rounded-[9px] text-[13.5px] font-extrabold text-primary-strong transition-colors hover:bg-hover cursor-pointer first:text-left last:text-right"
            onClick={() => onConfirm(normalizeWheelDraft(columns, draftRef.current))}
          >
            {confirmText}
          </button>
        </header>

        {headerExtra ? <div className="ui-picker-extra py-2 px-3 [border-bottom:1px_solid_var(--border-soft)] bg-muted">{headerExtra}</div> : null}

        <WheelColumnsView
          active={open}
          columns={columns}
          value={draft}
          onChange={(next) => {
            setDraft(next);
            draftRef.current = next;
            onChange?.(next);
          }}
        />
      </section>
    </div>,
    document.body,
  );
}
