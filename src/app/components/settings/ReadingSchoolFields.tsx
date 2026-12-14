import * as React from 'react';
import { methodLabels, type Method } from '../../../method-meta';
import { schoolGroups, schoolMethods, type SchoolField, type SchoolPreferences } from '../../../prompt/schools';
import { cn } from '../../../lib/utils';
import { SettingsSection, SettingsSelect } from './SettingsFields';

export function toggleSchool(preferences: SchoolPreferences = {}, method: Method, field: SchoolField, id: string): SchoolPreferences {
  const next = { ...preferences };
  const selection = { ...next[method] };
  const old = selection[field] ?? [];
  const ids = old.includes(id) ? old.filter(value => value !== id) : [...old, id];
  if (ids.length) selection[field] = ids;
  else delete selection[field];
  if (Object.keys(selection).length) next[method] = selection;
  else delete next[method];
  return next;
}

type FieldsProps = {
  methods: readonly Method[];
  preferences?: SchoolPreferences;
  onToggle: (method: Method, field: SchoolField, id: string) => void;
  showSelector?: boolean;
  available?: (id: string) => boolean;
};

export function ReadingSchoolFields({ methods, preferences, onToggle, showSelector, available }: FieldsProps) {
  const [active, setActive] = React.useState<Method | undefined>();
  const choices = methods.filter(method => schoolGroups(method).length);
  const method = active && choices.includes(active) ? active : choices[0];
  if (!method) return null;
  return <SettingsSection title="解读流派与断法">
    {(showSelector || choices.length > 1) && <SettingsSelect
      label="术数" value={method} onChange={setActive}
      options={choices.map(id => ({ value: id, label: methodLabels[id] }))}
    />}
    <p className="m-0 text-xs leading-relaxed text-content-secondary">
      可多选，按勾选顺序分别取证、比较分歧。留空沿用默认解读。仅调整提示词，起盘参数请另设。
    </p>
    {schoolGroups(method).map(({ field, options, title }) => <div key={field} className="grid gap-2">
      {field !== 'schools' && <strong className="text-xs">{title}</strong>}
      {options.filter(({ id }) => !available || available(id)).map(({ id, label, focus }) => {
        const index = preferences?.[method]?.[field]?.indexOf(id) ?? -1;
        return <label key={id} className={cn(
          'flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-xs leading-relaxed',
          index >= 0 ? 'border-primary bg-background' : 'border-border bg-popover',
        )}>
          <input type="checkbox" aria-label={label} className="mt-1 shrink-0" checked={index >= 0}
            onChange={() => onToggle(method, field, id)} />
          <span>
            <strong className="block">{index >= 0 && `${index + 1}. `}{label}</strong>
            <span className="text-content-secondary">{focus}</span>
          </span>
        </label>;
      })}
    </div>)}
  </SettingsSection>;
}

export { schoolMethods };
