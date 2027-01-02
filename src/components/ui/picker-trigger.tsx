import { CalendarDays, Clock, X } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface PickerFieldProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  title?: string;
  clearable?: boolean;
  compact?: boolean;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  className?: string;
}

export const pickerKinds = {
  date: { label: '日期', icon: CalendarDays, shortcut: '今天', placeholder: '快捷输入，如 19950812 或 1995-08-12' },
  time: { label: '时间', icon: Clock, shortcut: '此刻', placeholder: '快捷输入，如 14:30 或 1430' },
};

export function PickerTrigger({ kind, displayLabel, onOpen, ...props }: PickerFieldProps & {
  kind: keyof typeof pickerKinds;
  displayLabel?: string;
  onOpen: () => void;
}) {
  const { value, disabled, onChange, id, ariaLabel, className, clearable, compact } = props;
  const { label, icon: Icon } = pickerKinds[kind];
  const { title = `选择${label}`, placeholder = `选择${label}` } = props;
  const valueAttr = kind === 'date' ? { 'data-date-value': value } : { 'data-time-value': value };
  return <div className={cn('ui-date-field-wrap', className)}>
      <button id={id} type="button" disabled={disabled} aria-label={ariaLabel ?? title} {...valueAttr}
        onClick={onOpen}
        className={cn('workspace-ui-control ui-date-trigger', compact && 'is-compact',
          !displayLabel && 'is-empty', clearable && Boolean(value) && 'has-clear')}>
        <span className="ui-date-trigger-main">
          <Icon className="ui-date-trigger-icon" aria-hidden="true" />
          <span className="ui-date-trigger-text">{displayLabel || placeholder}</span>
        </span>
      </button>
      {clearable && value && !disabled ? (
        <button type="button" className="ui-date-clear-btn after:absolute after:-inset-2 after:content-['']" aria-label={`清除${ariaLabel ?? label}`} title="清除"
          onClick={(event) => {
            event.stopPropagation();
            onChange('');
          }}>
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      ) : null}
    </div>;
}
