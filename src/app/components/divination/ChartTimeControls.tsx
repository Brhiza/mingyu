import type { ReactNode } from 'react';
import { SegmentedControl } from '../../../components/ui/segmented-control';
import type { useDivinationFormFields } from './useDivinationFormFields';

type Fields = ReturnType<typeof useDivinationFormFields>;
export type TimeStep = NonNullable<Parameters<Fields['renderCompactTimeStepper']>[0]>;

export const CHART_TIME_STEPS = { hour: 'shichen', day: 'day', month: 'month', year: 'year' } as const;
export const CHART_TIME_DIVIDER = 'live-chart-divider h-5.5 w-px shrink-0 bg-border max-[1024px]:hidden';

export function ChartField<Value extends string>({ value, onChange, labels }: {
  value: Value;
  onChange: (value: Value) => void;
  labels: Record<Value, string>;
}) {
  return <SegmentedControl<Value> value={value} onChange={onChange}
    options={(Object.keys(labels) as Value[]).map((value) => ({ value, label: labels[value] }))} />;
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
