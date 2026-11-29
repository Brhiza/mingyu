import { Select, Switch } from '../../../components/ui';
import { cn } from '../../../lib/utils';
import {
  PROMPT_PRESETS,
  type GlobalRulesSettings,
  type PromptDefaultTier,
  type PromptPresetId,
} from '../../../web-settings';
import type { PromptReplyStyle } from '../../../prompt-guidance';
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
      <section className="grid gap-2.5 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="m-0 text-[13px] font-extrabold text-[var(--text-strong)]">
            一键模式
          </h3>
          {prompt.preset === 'custom' ? (
            <span className="rounded-full bg-[var(--surface-base)] px-2 py-0.5 text-[11px] font-bold text-[var(--text-muted)]">
              已自定义微调
            </span>
          ) : null}
        </div>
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
      </section>

      <section className="grid gap-3 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3.5">
        <h3 className="m-0 text-[13px] font-extrabold text-[var(--text-strong)]">
          细节微调
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-semibold text-[var(--text-secondary)]">
            <span>默认盘面详略</span>
            <Select
              id="gs-prompt-defaultTier"
              value={prompt.defaultTier}
              onChange={(e) => {
                const nextTier = e.target.value as PromptDefaultTier;
                onUpdatePromptField('defaultTier', nextTier);
                onUpdatePromptField('includeClassics', nextTier === 'deep');
              }}
            >
              <option value="standard">标准（平衡完整与字数，默认）</option>
              <option value="brief">精简（核心骨架，省约一半字数）</option>
              <option value="deep">典籍（附带已核验古籍原文）</option>
            </Select>
          </label>

          <label className="grid gap-1 text-xs font-semibold text-[var(--text-secondary)]">
            <span>默认岁运时间窗</span>
            <Select
              id="gs-prompt-timingMode"
              value={prompt.timingMode}
              onChange={(e) =>
                onUpdatePromptField('timingMode', e.target.value as FortuneTimingMode)
              }
            >
              <option value="auto">智能自动（随问题动态匹配，默认）</option>
              <option value="natal">仅看原局（不附大运流年）</option>
              <option value="years">大运与近 3 年流年</option>
              <option value="months">含近期流月（近 4 个月）</option>
              <option value="days">含近期流日（未来 7 天）</option>
            </Select>
          </label>

          <label className="grid gap-1 text-xs font-semibold text-[var(--text-secondary)] sm:col-span-2">
            <span>AI 回复结构风格</span>
            <Select
              id="gs-prompt-replyStyle"
              value={prompt.replyStyle}
              onChange={(e) =>
                onUpdatePromptField('replyStyle', e.target.value as PromptReplyStyle)
              }
            >
              <option value="standard">清晰易读（先结论 → 核心依据与现实对照 → 反转信号 → 动作建议）</option>
              <option value="concise">精简直白（短要点直给结论、核心变数与优先动作）</option>
              <option value="deep">专业详尽（分层深挖盘面、典籍与阶段走势）</option>
            </Select>
          </label>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-base)] px-3 py-2">
            <span className="text-xs font-semibold text-[var(--text-strong)]">
              启用《解读与交付契约》
            </span>
            <Switch
              checked={prompt.enableContract}
              aria-label="启用解读与交付契约"
              onCheckedChange={(val) => onUpdatePromptField('enableContract', val)}
            />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-base)] px-3 py-2">
            <span className="text-xs font-semibold text-[var(--text-strong)]">
              长提示词顶部加任务锚点
            </span>
            <Switch
              checked={prompt.topTaskAnchor}
              aria-label="长提示词顶部加任务锚点"
              onCheckedChange={(val) => onUpdatePromptField('topTaskAnchor', val)}
            />
          </div>

          <label className="grid gap-1.5 text-xs font-semibold text-[var(--text-secondary)] sm:col-span-2">
            <span>自定义补充要求（留空即不追加）</span>
            <textarea
              id="gs-prompt-customFramework"
              rows={3}
              value={prompt.customFramework}
              placeholder="例如：请全程用大白话讲解，不吓唬人；每条判断给 1 个具体可执行的小建议。"
              onChange={(e) => onUpdatePromptField('customFramework', e.target.value)}
              className="w-full rounded-lg border border-[var(--border-soft)] bg-[var(--surface-base)] px-3 py-2 text-xs leading-relaxed text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
          </label>
        </div>
      </section>
    </div>
  );
}
