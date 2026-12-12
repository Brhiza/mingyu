import { Input } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { ConfirmDialog } from '../ConfirmDialog';

export function RecordFilterTabs<Filter extends string>({
  options, selected, onSelect, label, buttonClassName, compact = false,
}: {
  options: readonly { id: Filter; label: string }[];
  selected: Filter;
  onSelect: (value: Filter) => void;
  label: string;
  buttonClassName: string;
  compact?: boolean;
}) {
  return (
    <div role="tablist" aria-label={label} className={cn(
      'flex flex-nowrap items-center gap-1',
      !compact && 'ws-scroll-fade-x ws-scroll-fade-sm overflow-x-auto scrollbar-none',
    )}>
      {options.map(({ id, label }) => (
        <button key={id} type="button" role="tab" aria-selected={id === selected}
          onClick={() => onSelect(id)}
          className={cn(
            'rounded-full border whitespace-nowrap cursor-pointer transition-[border-color,background-color,color,transform] duration-150 active:scale-[0.98]',
            buttonClassName,
            id === selected
              ? 'border-[var(--accent-strong)] bg-[var(--state-selected-surface-strong)] font-bold text-[var(--state-selected-text)]'
              : 'border-[var(--border-soft)] bg-[var(--surface-soft)] font-medium text-[var(--text-secondary)] hover:border-border-contrast hover:bg-hover hover:text-[var(--text-strong)]',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function RecordDeleteDialog<Item>({
  pending, clear, remove, title, message, enabled = true,
}: {
  pending: Item | null;
  clear: (value: null) => void;
  remove: (item: Item) => void;
  title: string;
  message: string;
  enabled?: boolean;
}) {
  return (
    <ConfirmDialog open={enabled && Boolean(pending)} title={title} message={message}
      onOpenChange={(open) => { if (!open) clear(null); }}
      onConfirm={() => {
        if (pending) remove(pending);
        clear(null);
      }}
    />
  );
}

export const recordPageClass = 'mx-auto flex w-full min-w-0 max-w-[var(--workspace-canvas-form,760px)] min-[720px]:max-lg:max-w-(--ws-canvas) flex-col gap-4 pb-10';
export const recordCardClass = 'flex w-full min-w-0 flex-col gap-3 rounded-2xl border border-border bg-popover p-3.5 [box-shadow:var(--surface-highlight-inset),var(--shadow-card)] sm:gap-4 sm:p-5';

export function RecordSearch({ value, onChange, placeholder }: {
  value: string; onChange: (value: string) => void; placeholder: string;
}) {
  return <Input type="search" value={value} onChange={(event) => onChange(event.target.value)}
    placeholder={placeholder} className="h-8 min-w-0 flex-1 text-xs" />;
}
