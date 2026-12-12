import { SettingsSection, SettingsSelect, SettingsTextarea, SettingsToggle } from './SettingsFields';
import fields from './prompt-settings-fields.json';
import { cn } from '../../../lib/utils';
import {
  PROMPT_PRESETS,
  type GlobalRulesSettings,
  type PromptDefaultTier,
  type PromptPresetId,
} from '../../../web/web-settings';
import type { PromptReplyStyle } from '../../../prompt/prompt-guidance';
import type { FortuneTimingMode } from '../../../router-model/fortune-scope';

export interface SettingsPromptTabProps {
  rulesDraft: GlobalRulesSettings;
  onApplyPreset: (presetId: Exclude<PromptPresetId, 'custom'>) => void;
  onUpdatePromptField: <K extends keyof GlobalRulesSettings['prompt']>(
    key: K,
    value: GlobalRulesSettings['prompt'][K],
  ) => void;
}

export function SettingsPromptTab({
  rulesDraft,
  onApplyPreset,
  onUpdatePromptField,
}: SettingsPromptTabProps) {
  const prompt = rulesDraft.prompt;

  return (
    <div className="grid gap-4">
      <SettingsSection title="一键模式" className="gap-2.5"
        headerClassName="flex items-center justify-between gap-2"
        action={prompt.preset === 'custom' && <span className="rounded-full bg-[var(--surface-base)] px-2 py-0.5 text-[11px] font-bold text-[var(--text-muted)]">
          已自定义微调
        </span>}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {PROMPT_PRESETS.map((preset) => {
            const active = prompt.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => onApplyPreset(preset.id)}
                className={cn(
                  'grid gap-1 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer',
                  active
                    ? 'border-[var(--accent)] bg-[var(--state-selected-surface-strong)] text-[var(--state-selected-text)]'
                    : 'border-[var(--border-soft)] bg-[var(--surface-base)] text-[var(--text-strong)] hover:bg-[var(--state-hover-surface)]',
                )}
              >
                <span className="text-xs font-extrabold">{preset.label}</span>
                <span
                  className={cn(
                    'text-[11px] leading-snug',
                    active ? 'opacity-85' : 'text-[var(--text-muted)]',
                  )}
                >
                  {preset.desc}
                </span>
              </button>
            );
          })}
        </div>
      </SettingsSection>

      <SettingsSection title="细节微调">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SettingsSelect {...fields.defaultTier} id="gs-prompt-defaultTier" value={prompt.defaultTier}
            onChange={(value) => {
              onUpdatePromptField('defaultTier', value as PromptDefaultTier);
              onUpdatePromptField('includeClassics', value === 'deep');
            }} />
          <SettingsSelect {...fields.timingMode} id="gs-prompt-timingMode" value={prompt.timingMode}
            onChange={(value) => onUpdatePromptField('timingMode', value as FortuneTimingMode)} />
          <SettingsSelect {...fields.replyStyle} id="gs-prompt-replyStyle" value={prompt.replyStyle}
            onChange={(value) => onUpdatePromptField('replyStyle', value as PromptReplyStyle)} />
          <SettingsSelect {...fields.outputLanguage} id="gs-prompt-outputLanguage" value={prompt.outputLanguage}
            onChange={(value) => onUpdatePromptField('outputLanguage', value as GlobalRulesSettings['prompt']['outputLanguage'])} />
          {([
            ['enableContract', '启用《解读与交付契约》', '启用解读与交付契约'],
          ] as const).map(([key, label, ariaLabel]) => <SettingsToggle key={key} label={label}
            ariaLabel={ariaLabel} checked={prompt[key]} onChange={(value) => onUpdatePromptField(key, value)} />)}
          <SettingsTextarea id="gs-prompt-customFramework" label="自定义补充要求"
            rows={3} value={prompt.customFramework}
            placeholder="例如：请全程用大白话讲解，不吓唬人；每条判断给 1 个具体可执行的小建议。"
            onChange={(value) => onUpdatePromptField('customFramework', value)} />
        </div>
      </SettingsSection>
    </div>
  );
}
