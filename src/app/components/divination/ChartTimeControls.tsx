import type { ReactNode } from 'react';
import { SegmentedControl } from '../../../components/ui/segmented-control';
import type { useDivinationFormFields } from './useDivinationFormFields';

type Fields = ReturnType<typeof useDivinationFormFields>;
export type TimeStep = NonNullable<Parameters<Fields['renderCompactTimeStepper']>[0]>;

export const CHART_TIME_STEPS = { hour: 'shichen', day: 'day', month: 'month', year: 'year' } as const;
export const CHART_TIME_DIVIDER = 'live-chart-divider h-5.5 w-px shrink-0 bg-border max-[1024px]:hidden';

import { cn } from '../../../lib/utils';

export function ChartField<Value extends string>({ value, onChange, labels, variant = 'toolbar' }: {
  value: Value;
  onChange: (value: Value) => void;
  labels: Record<Value, string>;
  variant?: 'toolbar' | 'sheet';
}) {
  const options = (Object.keys(labels) as Value[]).map((item) => ({ value: item, label: labels[item] }));
  if (variant === 'sheet') {
    if (options.length >= 5) {
      return <div className="grid grid-cols-3 gap-1.5" role="group">
        {options.map((option) => {
          const active = option.value === value;
          return <button key={option.value} type="button" aria-pressed={active}
            className={cn(
              'inline-flex h-9 min-h-9 cursor-pointer items-center justify-center rounded-lg border px-2 text-xs transition-colors',
              active
                ? 'border-primary bg-accent font-semibold text-accent-foreground'
                : 'border-border bg-card font-medium text-content-secondary hover:border-primary/50 hover:text-foreground',
            )}
            onClick={() => { if (!active) onChange(option.value); }}>
            {option.label}
          </button>;
        })}
      </div>;
    }
    return <SegmentedControl<Value> className="w-full" size="default" value={value} onChange={onChange} options={options} />;
  }
  return <SegmentedControl<Value> size="sm" value={value} onChange={onChange} options={options} />;
}

export function ChartModeRow({ children }: { children: ReactNode }) {
  return <div className="live-chart-mode-row flex flex-wrap items-center gap-1.5 lg:contents">{children}</div>;
}

export function ChartTimeControls({ children, time }: { children: ReactNode; time: ReactNode }) {
  return <>
    {children}
    <span className={CHART_TIME_DIVIDER} aria-hidden="true" />
    {time}
  </>;
}
