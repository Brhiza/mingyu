import * as React from 'react';
import { ChunkErrorBoundary } from '../../app/components/WorkspaceSkeleton';
import { parseDateParts } from './date-picker-utils';
import { PickerTrigger, type PickerFieldProps } from './picker-trigger';

export interface DateFieldProps extends PickerFieldProps {
  minYear?: number;
  maxYear?: number;
  minDate?: string;
  maxDate?: string;
  defaultPickerValue?: string;
  showTodayAction?: boolean;
}

export function dateFieldYears({ minYear = 1900, maxYear = 2100, minDate, maxDate }: DateFieldProps) {
  const effectiveMinYear = minDate && /^\d{4}/.test(minDate) ? Math.max(minYear, Number(minDate.slice(0, 4))) : minYear;
  const effectiveMaxYear = maxDate && /^\d{4}/.test(maxDate) ? Math.min(maxYear, Number(maxDate.slice(0, 4))) : maxYear;
  const safeMinYear = Math.min(effectiveMinYear, effectiveMaxYear);
  const safeMaxYear = Math.max(effectiveMinYear, effectiveMaxYear);
  return [safeMinYear, safeMaxYear] as const;
}

const DateFieldDialog = /* @__PURE__ */ React.lazy(() => import('./date-field-dialog').then(({ DateFieldDialog }) => ({ default: DateFieldDialog })));

export function DateField(props: DateFieldProps) {
  const [open, setOpen] = React.useState(false);
  const [min, max] = dateFieldYears(props);
  const parsed = parseDateParts(props.value, min, max);
  const displayLabel = parsed ? `${parsed[0]}年${parsed[1]}月${parsed[2]}日` : undefined;
  return <>
    <PickerTrigger {...props} kind="date" displayLabel={displayLabel} onOpen={() => setOpen(true)} />
    {open && <ChunkErrorBoundary resetKey={props.value} modal onReset={() => setOpen(false)}>
      <React.Suspense fallback={<span role="status" className="sr-only">正在加载日期选择器…</span>}>
        <DateFieldDialog {...props} onClose={() => setOpen(false)} />
      </React.Suspense>
    </ChunkErrorBoundary>}
  </>;
}
