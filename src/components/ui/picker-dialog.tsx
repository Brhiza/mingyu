import * as React from 'react';
import { WheelPickerModal, type WheelPickerColumn } from '../../app/components/shared/WheelPickerModal';
import { cn } from '../../lib/utils';
import { pickerKinds, type PickerFieldProps } from './picker-trigger';

export function usePickerDraft<T extends string[]>(initial: () => T, separator: string, initialOpen = false, initialValue = '') {
  const [open, setOpen] = React.useState(initialOpen);
  const [draft, setDraft] = React.useState(initial);
  const [quickText, setQuickText] = React.useState(() => initialValue ? draft.join(separator) : '');
  function select(next: T) {
    setDraft(next);
    setQuickText(next.join(separator));
  }
  return {
    open, draft, quickText, select, setDraft, setQuickText,
    openFor(value: string) {
      const next = initial();
      setDraft(next);
      setQuickText(value ? next.join(separator) : '');
      setOpen(true);
    },
    close: () => setOpen(false),
  };
}

export function PickerDialog<T extends string[]>({
  kind, columns, picker, parseQuick, validateQuick, normalize, finish, shortcut, onClose = picker.close, ...props
}: PickerFieldProps & {
  kind: keyof typeof pickerKinds;
  columns: WheelPickerColumn[];
  picker: ReturnType<typeof usePickerDraft<T>>;
  onClose?: () => void;
  parseQuick: (value: string) => T | null;
  validateQuick?: (value: string, parsed: T | null) => string | null;
  normalize: (parts: string[]) => T;
  finish: (parts: T) => string;
  shortcut?: () => T;
}) {
  const { onChange, clearable } = props;
  const { label, placeholder: quickPlaceholder, shortcut: shortcutLabel } = pickerKinds[kind];
  const { title = `选择${label}` } = props;
  const commit = (nextVal: string) => {
    onChange(nextVal);
    onClose();
  };
  const trimmedQuick = picker.quickText.trim();
  const quickParsed = trimmedQuick ? parseQuick(trimmedQuick) : null;
  const quickError = trimmedQuick ? (validateQuick ? validateQuick(trimmedQuick, quickParsed) : (quickParsed ? null : quickPlaceholder)) : null;

  return <WheelPickerModal open={picker.open} title={title} columns={columns} value={picker.draft}
      onChange={(values) => {
        const next = normalize(values);
        if (next.some((val, index) => val !== picker.draft[index])) picker.select(next);
      }}
      onCancel={onClose} onConfirm={(values) => commit(finish(normalize(values)))}
      headerExtra={
        <>
          <div className="ui-picker-quickbar">
            <input type="text" value={picker.quickText} aria-label={`${title}快捷输入`}
              aria-invalid={Boolean(quickError)}
              placeholder={quickPlaceholder}
              className={cn('ui-picker-quick-input', quickError && 'border-destructive focus:border-destructive')}
              onChange={(event) => {
                const text = event.target.value;
                picker.setQuickText(text);
                const parsed = parseQuick(text);
                if (parsed) picker.setDraft(parsed);
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                const parts = parseQuick(picker.quickText) ?? picker.draft;
                commit(finish(kind === 'date' ? normalize(parts) : parts));
              }} />
            {shortcut ? (
              <button type="button" className="ui-picker-quick-btn" onClick={() => picker.select(shortcut())}>{shortcutLabel}</button>
            ) : null}
            {clearable ? (
              <button type="button" className="ui-picker-quick-btn" onClick={() => commit('')}>清空</button>
            ) : null}
          </div>
          {quickError ? (
            <p role="status" className="mt-1 mb-0 text-[11px] font-medium text-destructive">{quickError}</p>
          ) : null}
        </>
      }
    />
}
