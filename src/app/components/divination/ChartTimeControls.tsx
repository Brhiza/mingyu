import type { ReactNode } from 'react';
import { Select } from '../../../components/ui/index';
import { SegmentedControl } from '../../../components/ui/segmented-control';
import { cn } from '../../../lib/utils';
import type { useDivinationFormFields } from './useDivinationFormFields';

type Fields = ReturnType<typeof useDivinationFormFields>;
export type TimeStep = NonNullable<Parameters<Fields['renderCompactTimeStepper']>[0]>;

export const CHART_TIME_STEPS = { hour: 'shichen', day: 'day', month: 'month', year: 'year' } as const;
export const CHART_TIME_DIVIDER = 'live-chart-divider h-5.5 w-px shrink-0 bg-border max-[1024px]:hidden';

export type LiveModeDescriptor<Value extends string = string> =
  | {
      kind?: 'segmented';
      label: string;
      value: Value;
      labels: Record<Value, string>;
      onChange: (next: Value) => void;
    }
  | {
      kind: 'select';
      label: string;
      value: number;
      options: ReadonlyArray<{ value: number; label: string }>;
      onChange: (next: number) => void;
    };

export interface LiveYearDescriptor {
  value: string;
  min: number;
  max: number;
  onChange: (next: string) => void;
}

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

/**
 * Render one mode selector declaration into either the desktop/foldable inline toolbar or the mobile sheet dialog.
 */
export function renderLiveModeControl<Value extends string>(
  descriptor: LiveModeDescriptor<Value>,
  variant: 'toolbar' | 'sheet',
): ReactNode {
  if (descriptor.kind === 'select') {
    const select = (
      <Select
        aria-label={descriptor.label}
        size={variant === 'toolbar' ? 'sm' : 'md'}
        className={variant === 'sheet' ? 'w-full' : undefined}
        value={String(descriptor.value)}
        options={descriptor.options.map((opt) => ({ value: String(opt.value), label: opt.label }))}
        onValueChange={(next) => {
          const parsed = Number(next);
          if (Number.isFinite(parsed)) descriptor.onChange(parsed);
        }}
      />
    );
    return variant === 'toolbar' ? <ChartModeRow>{select}</ChartModeRow> : select;
  }

  const field = (
    <ChartField
      variant={variant}
      value={descriptor.value}
      labels={descriptor.labels}
      onChange={descriptor.onChange}
    />
  );
  return variant === 'toolbar' ? <ChartModeRow>{field}</ChartModeRow> : field;
}

/**
 * Derive desktop/foldable toolbar controls and mobile bar/sheet props from a single mode + year declaration.
 */
export function buildLiveWorkbenchToolbarProps<Value extends string = string>(
  fields: Fields,
  {
    mode,
    year,
    timeSlot,
    timeSlotLabel,
    clock = 'shichen',
    verb = '排盘',
    label = '起局时间',
    supportRange = false,
  }: {
    mode?: LiveModeDescriptor<Value>;
    year?: LiveYearDescriptor | null;
    timeSlot?: ReactNode;
    timeSlotLabel?: string;
    clock?: TimeStep;
    verb?: string;
    label?: string;
    supportRange?: boolean;
  },
) {
  const inlineYear = year ? fields.renderInlineYearStepper(year.value, year.min, year.max, year.onChange, 'inline') : null;
  const sheetYear = year ? fields.renderInlineYearStepper(year.value, year.min, year.max, year.onChange, 'sheet') : null;
  const timeControl = timeSlot ?? inlineYear ?? fields.renderUnifiedTime(label, verb, false, clock, 'inline', supportRange);
  const modeToolbar = mode ? renderLiveModeControl(mode, 'toolbar') : null;
  const mobilePrimary = timeSlot ?? inlineYear ?? fields.renderCompactTimeStepper(clock, supportRange);
  const mobileControls = (mode || !year || timeSlot || supportRange) ? (
    <>
      {mode ? (
        <div className="grid gap-1.5">
          <span className="text-xs font-semibold text-content-secondary">{mode.label}</span>
          {renderLiveModeControl(mode, 'sheet')}
        </div>
      ) : null}
      {timeSlot ? (
        <div className="grid gap-1.5">
          {timeSlotLabel ? <span className="text-xs font-semibold text-content-secondary">{timeSlotLabel}</span> : null}
          {timeSlot}
        </div>
      ) : year ? (
        <div className="grid gap-1.5">
          <span className="text-xs font-semibold text-content-secondary">{`${verb}年份`}</span>
          {sheetYear}
        </div>
      ) : fields.renderUnifiedTime(label, verb, false, clock, 'sheet', supportRange)}
    </>
  ) : undefined;

  return {
    controls: modeToolbar ? <ChartTimeControls time={timeControl}>{modeToolbar}</ChartTimeControls> : timeControl,
    mobilePrimary,
    mobileControls,
  };
}
