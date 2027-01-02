import * as React from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog';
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
import { SegmentedControl } from '../../../components/ui/segmented-control';
import { SettingsSection, SettingsSelect, SettingsToggle } from '../settings/SettingsFields';
import { hasSchoolGroups, toggleSchool, type SchoolField } from '../../../prompt/schools/preferences';

const ReadingSchoolFields = React.lazy(() =>
  import('../settings/ReadingSchoolFields').then((m) => ({ default: m.ReadingSchoolFields })),
);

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
  // 网页合参使用各单盘原始输入；只有独立八字紫微接口使用两组专属字段。
  const methods = method === 'overview' || (method === 'bazi-ziwei' && selectedSystems)
    ? selectedSystems ?? [] : [method];
  const readingMethods = methods.filter(id => hasSchoolGroups(id));
  const customCount = countCustomizedMethodSchoolRules(sections, rules, extraFields)
    + readingMethods.filter(id => rules.prompt.schoolSelections?.[id]).length;
  const hasSchoolSettings = sections.length > 0 || Boolean(extraFields?.length) || readingMethods.length > 0;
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

  const updateSchool = async (id: Method, field: SchoolField, key: string) => {
    try {
      await withSettingsWriteLock(() => {
        const latest = loadGlobalRules();
        latest.prompt.schoolSelections = toggleSchool(latest.prompt.schoolSelections, id, field, key);
        saveGlobalRules(latest);
      });
    } catch {
      toast.error('解读流派保存失败，请检查浏览器存储。');
    }
  };

  const resetCurrentPage = async () => {
    try {
      if (sections.length > 0 || readingMethods.length > 0) {
        await withSettingsWriteLock(() => {
          const latest = loadGlobalRules();
          for (const id of readingMethods) delete latest.prompt.schoolSelections?.[id];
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

  return { rules, sections, customCount, hasSchoolSettings, pageTitle, updateRule, resetCurrentPage, readingMethods, updateSchool };
}

export function MethodSchoolSettingsSections({
  sections,
  rules,
  extraFields,
  extraSectionTitle,
  updateRule,
}: {
  sections: ReturnType<typeof getMethodSchoolRuleSections>;
  rules: GlobalRulesSettings;
  extraFields?: readonly ExtraSchoolField[];
  extraSectionTitle?: string;
  updateRule: RuleUpdater;
}) {
  const resolvedExtraTitle = extraSectionTitle ?? (sections.length ? '本页起盘口径' : '宫位与起盘口径');
  return (
    <>
      {extraFields?.length ? (
        <SettingsSection title={resolvedExtraTitle}>
          <div className={cn('grid grid-cols-1 gap-3', extraFields.length >= 4 && 'sm:grid-cols-2')}>
            {extraFields.map((field) => field.control === 'segmented' ? (
              <div key={field.id} className="grid gap-1.5">
                <span className="text-xs font-semibold text-content-secondary">{field.label}</span>
                <SegmentedControl
                  size="default"
                  className="w-full"
                  value={field.value}
                  options={field.options}
                  onChange={field.onChange}
                />
              </div>
            ) : (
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

export function MethodSettingsModalButton({
  method,
  selectedSystems,
  extraFields,
  extraSectionTitle,
  buttonLabel,
  dialogTitle,
  size = 'sm',
  iconClassName,
  className,
  children,
}: {
  method: Method | 'overview';
  selectedSystems?: readonly Method[];
  extraFields?: readonly ExtraSchoolField[];
  extraSectionTitle?: string;
  buttonLabel: string;
  dialogTitle: (pageTitle: string) => string;
  size?: 'xs' | 'sm';
  iconClassName?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const { rules, sections, customCount, hasSchoolSettings, pageTitle, updateRule, resetCurrentPage, readingMethods, updateSchool } =
    useMethodSchoolSettings(method, selectedSystems, extraFields);
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => setOpen(false), [method]);
  useWorkspaceDetailDismiss(open, setOpen);

  if (!children && !hasSchoolSettings) return null;

  const title = dialogTitle(pageTitle);
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size={size}
        aria-expanded={open}
        className={cn('shrink-0 whitespace-nowrap', className)}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal className={cn('size-3.5', iconClassName)} aria-hidden="true" />
        <span>{buttonLabel}</span>
        {customCount > 0 ? (
          <span className="rounded-full bg-primary/14 px-1.5 text-[10.5px] font-bold text-primary-strong tabular-nums">
            {customCount}
          </span>
        ) : null}
      </Button>
      {open ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent aria-describedby={undefined} className="max-w-[560px]" aria-label={title}>
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-3.5">
              {children ? <SettingsSection title="基础设置">{children}</SettingsSection> : null}
              {readingMethods.length > 0 ? (
                <React.Suspense fallback={<div className="py-4 text-xs text-muted-foreground">正在加载流派选项…</div>}>
                  <ReadingSchoolFields methods={readingMethods} preferences={rules.prompt.schoolSelections} onToggle={updateSchool} />
                </React.Suspense>
              ) : null}
              {hasSchoolSettings ? (
                <MethodSchoolSettingsSections
                  sections={sections}
                  rules={rules}
                  extraFields={extraFields}
                  extraSectionTitle={extraSectionTitle}
                  updateRule={updateRule}
                />
              ) : null}
            </DialogBody>
            <DialogFooter className="flex items-center justify-between gap-2">
              {hasSchoolSettings ? (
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
              ) : <span />}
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
  return (
    <MethodSettingsModalButton
      method={method}
      selectedSystems={selectedSystems}
      extraFields={extraFields}
      buttonLabel={compact ? '流派' : '流派设置'}
      dialogTitle={(pageTitle) => `${pageTitle} · 流派设置`}
      size={compact ? 'xs' : 'sm'}
      iconClassName={compact ? 'size-3' : 'size-3.5'}
      className={cn(
        'page-school-settings-btn',
        compact && 'h-7 min-h-7 px-2',
        className,
      )}
    />
  );
}
