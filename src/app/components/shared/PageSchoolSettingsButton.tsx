import * as React from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/index';
import { toast } from '../../../components/ui/toast';
import { cn } from '../../../lib/utils';
import { methodLabels, type Method } from '../../../method-meta';
import { onStorageChange } from '../../../web/browser-storage';
import {
  countCustomizedMethodSchoolRules,
  getMethodSchoolRuleSections,
  resetMethodSchoolRules,
  type ExtraSchoolField,
} from '../../../web/method-school-rules';
import {
  GLOBAL_RULES_CHANGED_EVENT,
  GLOBAL_RULES_STORAGE_KEY,
  loadGlobalRules,
  saveGlobalRules,
  withSettingsWriteLock,
  type GlobalRulesSettings,
} from '../../../web/web-settings';
import { useWorkspaceDetailDismiss } from '../../contexts/WorkspaceModalContext';
import { SettingsSection, SettingsSelect, SettingsToggle } from '../settings/SettingsFields';

export function useGlobalRules(): GlobalRulesSettings {
  const [rules, setRules] = React.useState(loadGlobalRules);
  React.useLayoutEffect(() => {
    const sync = () => setRules(loadGlobalRules());
    return onStorageChange([GLOBAL_RULES_STORAGE_KEY], [GLOBAL_RULES_CHANGED_EVENT], sync);
  }, []);
  return rules;
}

type RuleUpdater = (group: keyof GlobalRulesSettings, key: string, value: unknown) => Promise<void>;

export function useMethodSchoolSettings(
  method: Method | 'overview',
  selectedSystems?: readonly Method[],
  extraFields?: readonly ExtraSchoolField[],
) {
  const rules = useGlobalRules();
  const sections = React.useMemo(
    () => getMethodSchoolRuleSections(method, { rules, selectedSystems }),
    [method, rules, selectedSystems],
  );
  const customCount = countCustomizedMethodSchoolRules(sections, rules, extraFields);
  const hasSchoolSettings = sections.length > 0 || Boolean(extraFields?.length);
  const pageTitle = method === 'overview' ? '综合合盘' : (methodLabels[method] ?? method);

  const updateRule: RuleUpdater = async (group, key, value) => {
    try {
      await withSettingsWriteLock(() => {
        const latest = loadGlobalRules();
        const next: GlobalRulesSettings = {
          ...latest,
          [group]: {
            ...latest[group],
            [key]: value,
          },
        };
        saveGlobalRules(next);
      });
    } catch {
      toast.error('流派设置保存失败，请检查浏览器存储。');
    }
  };

  const resetCurrentPage = async () => {
    try {
      if (sections.length > 0) {
        await withSettingsWriteLock(() => {
          const latest = loadGlobalRules();
          saveGlobalRules(resetMethodSchoolRules(latest, sections));
        });
      }
      for (const field of extraFields ?? []) {
        if (!Object.is(field.value, field.defaultValue)) field.onChange(field.defaultValue);
      }
    } catch {
      toast.error('恢复默认流派失败，请检查浏览器存储。');
    }
  };

  return { rules, sections, customCount, hasSchoolSettings, pageTitle, updateRule, resetCurrentPage };
}

export function MethodSchoolSettingsSections({
  sections,
  rules,
  extraFields,
  updateRule,
}: {
  sections: ReturnType<typeof getMethodSchoolRuleSections>;
  rules: GlobalRulesSettings;
  extraFields?: readonly ExtraSchoolField[];
  updateRule: RuleUpdater;
}) {
  return (
    <>
      {extraFields?.length ? (
        <SettingsSection title={sections.length ? '本页起盘口径' : '宫位与起盘口径'}>
          <div className={cn('grid grid-cols-1 gap-3', extraFields.length >= 4 && 'sm:grid-cols-2')}>
            {extraFields.map((field) => (
              <SettingsSelect
                key={field.id}
                id={field.id}
                label={field.label}
                value={field.value}
                options={field.options}
                onChange={field.onChange}
              />
            ))}
          </div>
        </SettingsSection>
      ) : null}
      {sections.map((section) => (
        <SettingsSection key={section.title} title={section.title}>
          <div className={cn('grid grid-cols-1 gap-3', section.fields.length >= 4 && 'sm:grid-cols-2')}>
            {section.fields.map((field) => {
              const bucket = rules[field.group] as Record<string, unknown>;
              const value = bucket[field.key];
              const onChange = (next: unknown) => {
                void updateRule(field.group, field.key, next);
              };
              if (field.kind === 'checkbox') {
                return (
                  <SettingsToggle
                    key={field.id}
                    label={field.label}
                    checked={Boolean(value)}
                    onChange={onChange}
                  />
                );
              }
              if (field.kind === 'textarea') return null;
              return (
                <SettingsSelect
                  key={field.id}
                  id={field.id}
                  label={field.label}
                  value={String(value ?? '')}
                  options={field.options}
                  onChange={onChange}
                />
              );
            })}
          </div>
        </SettingsSection>
      ))}
    </>
  );
}

export function PageSchoolSettingsButton({
  method,
  selectedSystems,
  extraFields,
  compact = false,
  className,
}: {
  method: Method | 'overview';
  selectedSystems?: readonly Method[];
  extraFields?: readonly ExtraSchoolField[];
  compact?: boolean;
  className?: string;
}) {
  const { rules, sections, customCount, hasSchoolSettings, pageTitle, updateRule, resetCurrentPage } =
    useMethodSchoolSettings(method, selectedSystems, extraFields);
  const [open, setOpen] = React.useState(false);
  useWorkspaceDetailDismiss(open, setOpen);

  if (!hasSchoolSettings) return null;

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size={compact ? 'xs' : 'sm'}
        className={cn(
          'page-school-settings-btn shrink-0 whitespace-nowrap',
          compact && 'h-7 min-h-7 px-2',
          className,
        )}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal className={compact ? 'size-3' : 'size-3.5'} aria-hidden="true" />
        <span>{compact ? '流派' : '流派设置'}</span>
        {customCount > 0 ? (
          <span className="rounded-full bg-primary/14 px-1.5 text-[10.5px] font-bold text-primary-strong tabular-nums">
            {customCount}
          </span>
        ) : null}
      </Button>
      {open ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-w-[560px]" aria-label={`${pageTitle} · 流派设置`}>
            <DialogHeader>
              <DialogTitle>{pageTitle} · 流派设置</DialogTitle>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-3.5">
              <MethodSchoolSettingsSections
                sections={sections}
                rules={rules}
                extraFields={extraFields}
                updateRule={updateRule}
              />
            </DialogBody>
            <DialogFooter className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={customCount === 0}
                onClick={() => void resetCurrentPage()}
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span>恢复本页默认</span>
              </Button>
              <Button type="button" variant="primary" size="sm" onClick={() => setOpen(false)}>
                完成
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
