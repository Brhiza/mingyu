import { GLOBAL_RULE_SECTIONS } from '../../../web/web-settings-ui';
import type { GlobalRulesSettings } from '../../../web/web-settings';
import { SettingsSection, SettingsSelect, SettingsTextarea, SettingsToggle } from './SettingsFields';
import { ReadingSchoolFields, schoolMethods, toggleSchool } from './ReadingSchoolFields';

export interface SettingsSchoolTabProps {
  rulesDraft: GlobalRulesSettings;
  onUpdateSectionField: (group: keyof GlobalRulesSettings, key: string, value: unknown) => void;
}

export function SettingsSchoolTab({ rulesDraft, onUpdateSectionField }: SettingsSchoolTabProps) {
  return <div className="grid gap-4">
    <ReadingSchoolFields methods={schoolMethods} showSelector preferences={rulesDraft.prompt.schoolSelections}
      onToggle={(method, field, id) => onUpdateSectionField(
        'prompt', 'schoolSelections', toggleSchool(rulesDraft.prompt.schoolSelections, method, field, id),
      )} />
    {GLOBAL_RULE_SECTIONS.map((section) => <SettingsSection key={section.title} title={section.title}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {section.fields.map((field) => {
          const bucket = rulesDraft[field.group] as Record<string, unknown>;
          const value = bucket[field.key];
          const onChange = (next: unknown) => onUpdateSectionField(field.group, field.key, next);
          if (field.kind === 'checkbox') {
            return <SettingsToggle key={field.id} label={field.label} checked={Boolean(value)} onChange={onChange} />;
          }
          const text = String(value ?? '');
          if (field.kind === 'textarea') {
            return <SettingsTextarea key={field.id} id={field.id} label={field.label}
              value={text} rows={field.rows ?? 4} placeholder={field.placeholder} onChange={onChange} />;
          }
          return <SettingsSelect key={field.id} label={field.label} value={text}
            options={field.options} onChange={onChange} />;
        })}
      </div>
    </SettingsSection>)}
  </div>;
}
