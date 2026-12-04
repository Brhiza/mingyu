import { StudioButton } from './StudioButton';
import { Input } from '../../../components/ui/index';
import { ritualMiniBtnClass, ritualNumSlotClass, ritualSingleFieldClass } from './studio-classes';

type NumberField = { label: string; placeholder: string; value: string; onChange: (value: string) => void };

export function RitualNumberFields({ fields, onRandom, maxLength }: {
  fields: readonly NumberField[];
  onRandom: () => void;
  maxLength?: number;
}) {
  const multiple = fields.length > 1;
  return <div className="grid w-full justify-items-center gap-2.5">
    <div className={multiple ? 'xlr-three-nums-row grid grid-cols-3 gap-2.5' : 'w-full max-w-60'}>
      {fields.map(({ label, placeholder, value, onChange }) => <label key={label} className={multiple ? ritualNumSlotClass : ritualSingleFieldClass}>
        <span>{label}</span>
        <Input type="text" inputMode="numeric" className="workspace-ui-control ritual-serif-input text-center font-serif text-base font-bold"
          value={value} placeholder={placeholder} maxLength={maxLength}
          onChange={(event) => {
            const digits = event.target.value.replace(/[^\d]/g, '');
            onChange(maxLength === undefined ? digits : digits.slice(0, maxLength));
          }} />
      </label>)}
    </div>
    <StudioButton className={ritualMiniBtnClass} onClick={onRandom}>{multiple ? '机选三数' : '机选一数'}</StudioButton>
  </div>;
}

export function tripleNumberFields(
  values: readonly [string, string, string],
  labels: readonly [string, string, string],
  placeholders: readonly [string, string, string],
  onChange: (values: [string, string, string]) => void,
): NumberField[] {
  return ([0, 1, 2] as const).map((index) => ({
    label: labels[index], placeholder: placeholders[index], value: values[index],
    onChange: (value) => {
      const next: [string, string, string] = [...values];
      next[index] = value;
      onChange(next);
    },
  }));
}
