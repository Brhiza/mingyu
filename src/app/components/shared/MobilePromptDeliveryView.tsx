import * as React from 'react';
import { cn } from '../../../lib/utils';
import type { usePromptDelivery } from './usePromptDelivery';
import { ExternalAiShareButtons } from './ExternalAiShareButtons';
import { PromptContextDrawer } from './PromptContextDrawer';

export function PromptSettingRow({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex min-h-11 items-center justify-between gap-3 px-3.5 py-2', className)}>
      <div className="flex min-w-0 items-baseline gap-1.5">
        <span className="shrink-0 text-[13px] font-medium text-foreground">{label}</span>
        {hint ? (
          <span className="truncate text-[11.5px] tabular-nums text-muted-foreground">{hint}</span>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">{children}</div>
    </div>
  );
}

export interface MobilePromptDeliveryViewParams {
  hasTierSelector: boolean;
  tierGroup: React.ReactNode;
  promptMeta?: string;
  settingRows?: React.ReactNode;
  previewToggleButton: React.ReactNode;
  delivery: ReturnType<typeof usePromptDelivery>;
  shareKey?: string | number;
  notice?: React.ReactNode;
  clearQuestionButton: React.ReactNode;
  inspirationButton?: React.ReactNode;
}

/**
 * 移动端单手分组视图渲染函数（保持零额外组件包装层）。
 */
export function renderMobilePromptDeliveryView({
  hasTierSelector,
  tierGroup,
  promptMeta,
  settingRows,
  previewToggleButton,
  delivery,
  shareKey,
  notice,
  clearQuestionButton,
  inspirationButton,
}: MobilePromptDeliveryViewParams): React.ReactNode {
  return (
    <div className="mobile-prompt-panel grid min-w-0 gap-3 pb-2" aria-label="专属提示词">
      <div className="overflow-hidden rounded-2xl border border-border bg-popover divide-y divide-border">
        {hasTierSelector ? (
          <PromptSettingRow label="专属提示词" hint={promptMeta}>
            {tierGroup}
          </PromptSettingRow>
        ) : promptMeta ? (
          <PromptSettingRow label="专属提示词">
            <span className="text-xs font-medium tabular-nums text-muted-foreground">{promptMeta}</span>
          </PromptSettingRow>
        ) : null}

        {settingRows}

        <div>
          {previewToggleButton}
          {delivery.previewVisible ? (
            <div className="workspace-prompt-preview-body px-3.5 pb-3">
              <pre className="max-h-[50dvh] overflow-y-auto rounded-xl border border-border bg-muted p-2.5 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap wrap-anywhere">
                {delivery.share.promptText}
              </pre>
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid gap-1.5">
        <span className="px-1 text-xs font-medium text-muted-foreground">复制到常用 AI</span>
        <ExternalAiShareButtons
          key={shareKey}
          {...delivery.share}
          size="sm"
        />
      </div>

      {notice}

      <div className="overflow-hidden rounded-2xl border border-border bg-popover">
        <div className="relative">
          <textarea
            {...delivery.questionField}
            className="block min-h-22 max-h-40 w-full resize-none border-0 bg-transparent px-3.5 pt-3 pb-2 pr-9 text-[15px] leading-relaxed text-foreground placeholder:text-subtle-foreground focus:outline-none"
          />
          {clearQuestionButton}
        </div>
        <div className="border-t border-border/70 bg-muted/45 px-3 py-2">
          <PromptContextDrawer {...delivery.contextDrawer} action={inspirationButton} />
        </div>
      </div>
    </div>
  );
}
