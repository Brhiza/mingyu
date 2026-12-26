import type { ReactNode } from 'react';
import { Select } from '../../../components/ui/select';
import { Switch } from '../../../components/ui/switch';
import { cn } from '../../../lib/utils';

const sectionSurface = 'rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3.5';
const controlSurface = 'rounded-lg border border-[var(--border-soft)] bg-[var(--surface-base)] px-3 py-2';

export function SettingsSection({ title, action, headerClassName, className, children }: {
  title: string;
  action?: ReactNode;
  headerClassName?: string;
  className?: string;
  children: ReactNode;
}) {
  const heading = <h3 className="m-0 text-[13px] font-extrabold text-[var(--text-strong)]">{title}</h3>;
  return <section className={cn('grid justify-items-stretch gap-3 text-left', sectionSurface, className)}>
    {headerClassName ? <div className={headerClassName}>{heading}{action}</div> : heading}
    {children}
  </section>;
}

type SettingsOption<Value extends string> = { value: Value; label: string };

export function SettingsSelect<Value extends string>({ id, label, options, value, onChange, wide }: {
  id?: string;
  label: string;
  options: readonly SettingsOption<Value>[];
  value: string;
  onChange: (value: Value) => void;
  wide?: boolean;
}) {
  return <label className={cn('grid gap-1 text-xs font-semibold text-[var(--text-secondary)]', wide && 'sm:col-span-2')}>
    <span>{label}</span>
    <Select id={id} value={value} onChange={(event) => {
      const option = options.find((entry) => entry.value === event.currentTarget.value);
      if (option) onChange(option.value);
    }}>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </Select>
  </label>;
}

export function SettingsTextarea({ label, onChange, ...props }: {
  id: string;
  label: string;
  rows: number;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return <label className="grid gap-1.5 text-xs font-semibold text-[var(--text-secondary)] sm:col-span-2">
    <span>{label}</span>
    <textarea {...props} onChange={(event) => onChange(event.currentTarget.value)}
      className={cn('w-full text-xs leading-relaxed text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none',
        controlSurface)} />
  </label>;
}

export function SettingsToggle({ label, checked, onChange, ariaLabel }: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
}) {
  return <div className={cn('flex items-center justify-between gap-2', controlSurface)}>
    <span className="text-xs font-semibold text-[var(--text-strong)]">{label}</span>
    <Switch checked={checked} aria-label={ariaLabel} onCheckedChange={onChange} />
  </div>;
}
