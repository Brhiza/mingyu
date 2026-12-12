import { SegmentedControl } from '../../../components/ui/segmented-control';
import { Select, Input } from '../../../components/ui/index';

export * from './divination-catalog';
export { UnifiedTimeBlock, UnifiedDateTimeModal, type UnifiedTimeProps } from './UnifiedTimeBlock';

export function LabeledInput({ label, value, placeholder, onChange }: { label: string; value: string; placeholder: string; onChange: (val: string) => void; }) {
  return <label className="workspace-ui-field form-item">
    <span>{label}</span>
    <Input type="text" className="workspace-ui-control" value={value} placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)} />
  </label>;
}

export function LabeledSelect<T extends string>({ label, options, value, onChange }: {
  label: string; options: ReadonlyArray<{ value: T; label: string }>; value: T;
  onChange: (val: T) => void;
}) {
  if (options.length <= 6) {
    return <div className="workspace-ui-field form-item">
      <span>{label}</span>
      <SegmentedControl<T>
        value={value} options={options} onChange={onChange} />
    </div>;
  }
  return <label className="workspace-ui-field form-item">
    <span>{label}</span>
    <Select value={value} onValueChange={(next) => onChange(next as T)}>
      {options.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
    </Select>
  </label>;
}
