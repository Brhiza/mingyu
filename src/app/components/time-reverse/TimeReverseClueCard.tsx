import { Fragment } from 'react';
import { TIME_REVERSE_CHIPS } from '../../../web/workspace/time-reverse';
import { ChipSuggestions, ClozeBlank } from './TimeReverseClozeParts';

export type ClueField<Key extends string> = readonly [
  field: Key, before: string, ariaLabel: string, placeholder: string, widthClass: string,
  suggestionMode?: 'replace',
];

export function readClueFields<Key extends string>(rows: readonly string[][]): ClueField<Key>[] {
  return rows.map(([field, before, label, placeholder, widthClass, mode]) =>
    [field as Key, before, label, placeholder, widthClass, mode === 'replace' ? mode : undefined]);
}

export function TimeReverseClueCard<Key extends string>({
  title, fields, values, onChange,
}: {
  title?: string;
  fields: readonly ClueField<Key>[];
  values: Record<Key, string>;
  onChange: (field: Key, value: string) => void;
}) {
  return (
    <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] p-3.5">
      {title ? <div className="mb-1 text-xs font-bold text-[var(--accent-strong)]">{title}</div> : null}
      <div className="text-[14px] leading-[2.2] text-[var(--text-primary)]">
        {fields.map(([field, before, ariaLabel, placeholder, widthClass]) => (
          <Fragment key={field}>
            <span>{before}</span>
            <ClozeBlank value={values[field]} onChange={(value) => onChange(field, value)}
              placeholder={placeholder} widthClass={widthClass} ariaLabel={ariaLabel} />
          </Fragment>
        ))}
        <span>。</span>
      </div>
      {fields.map(([field, , , , , mode]) => {
        const chips = (TIME_REVERSE_CHIPS as Partial<Record<string, readonly string[]>>)[field];
        return chips?.length ? <ChipSuggestions key={field} chips={chips}
          value={values[field]} onSelect={(value) => onChange(field, value)} mode={mode} /> : null;
      })}
    </div>
  );
}
