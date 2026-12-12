import { PickerDialog, usePickerDraft } from './picker-dialog';
import { PickerTrigger, type PickerFieldProps } from './picker-trigger';
import { buildWheelColumn, pad2, parseTimeParts, timeNowParts, type TimeParts } from './date-picker-utils';

export { DateTimePickerModal, type DateTimePickerModalProps } from './DateTimePickerModal';
export { parseQuickDateTime, type DateTimeParts } from './date-picker-utils';
export { DateField, type DateFieldProps } from './date-field';

export interface TimeFieldProps extends PickerFieldProps { showNowAction?: boolean }

const timeColumns = /* @__PURE__ */ makeTimeColumns();

function makeTimeColumns() {
  return [buildWheelColumn('hour', '时', 24, 0), buildWheelColumn('minute', '分', 60, 0)];
}

export function TimeField({ showNowAction, ...props }: TimeFieldProps) {
  const parsed = parseTimeParts(props.value);
  const picker = usePickerDraft(() => parsed ?? timeNowParts(), ':');
  function normalize(parts: string[]): TimeParts {
    return [pad2(Number(parts[0] ?? picker.draft[0]) || 0), pad2(Number(parts[1] ?? picker.draft[1]) || 0)];
  }
  return <>
    <PickerTrigger {...props} kind="time" displayLabel={parsed?.join(':')} onOpen={() => picker.openFor(props.value)} />
    <PickerDialog {...props} kind="time" columns={timeColumns} picker={picker}
      parseQuick={(val) => parseTimeParts(val, true)} normalize={normalize} finish={(parts) => parts.join(':')}
      shortcut={showNowAction ? timeNowParts : undefined} />
  </>;
}
