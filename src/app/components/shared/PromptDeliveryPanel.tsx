import * as React from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Sparkles, X } from 'lucide-react';
import { Button, CopyButton, Textarea } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import type { SupplementaryInfoValues } from '../../../web/workspace/supplementary-info';
import { ExternalAiShareButtons } from './ExternalAiShareButtons';
import { PromptSettingRow, renderMobilePromptDeliveryView } from './MobilePromptDeliveryView';
import { PromptContextDrawer } from './PromptContextDrawer';
import { usePromptDelivery } from './usePromptDelivery';
import { useIsMobileViewport } from '../../hooks/useMediaQuery';

export { PromptSettingRow, useIsMobileViewport };

export type PromptTierChoice = 'brief' | 'standard' | 'deep';

export interface PromptTierOption {
  id: PromptTierChoice;
  label: string;
  hint?: string;
}

export interface PromptDeliveryCopyAction {
  copied?: boolean;
  onCopy?: () => void;
  label?: string;
  copiedLabel?: string;
}

export interface PromptDeliveryPanelProps {
  variant?: 'dock' | 'drawer';
  promptText: string;
  promptMeta?: string;
  disabled?: boolean;
  onShare?: () => void;
  copyAction?: PromptDeliveryCopyAction;
  tier?: PromptTierChoice;
  tiers?: ReadonlyArray<PromptTierOption>;
  onChangeTier?: (tier: PromptTierChoice) => void;
  headerExtra?: React.ReactNode;
  question: string;
  questionPlaceholder?: string;
  onChangeQuestion: (next: string) => void;
  onBlurQuestion?: () => void;
  onCommitQuestion?: () => void;
  onOpenInspiration?: () => void;
  supplementary: SupplementaryInfoValues;
  onChangeSupplementary: React.Dispatch<React.SetStateAction<SupplementaryInfoValues>>;
  contextFields?: React.ReactNode;
  settingRows?: React.ReactNode;
  notice?: React.ReactNode;
  shareKey?: string | number;
}

/**
 * 响应式统一提示词交付面板：根据视口在移动端单手分组视图与桌面/折叠屏卡片视图间自动切换，
 * 消除占卜工作舱与结果抽屉的多份重复实现。
 */
export function PromptDeliveryPanel(props: PromptDeliveryPanelProps) {
  const {
    variant = 'dock', promptText, promptMeta, copyAction, tier, tiers, onChangeTier,
    headerExtra, onOpenInspiration, contextFields, settingRows, notice, shareKey,
  } = props;
  const isMobile = useIsMobileViewport();
  const delivery = usePromptDelivery(props);
  const { previewOpen, previewVisible, share, questionField, contextDrawer } = delivery;
  const isDock = variant === 'dock';
  const hasTierSelector = Boolean(tiers && tiers.length > 1 && onChangeTier);

  const inspirationButton = onOpenInspiration ? (
    <button
      type="button"
      className="live-dock-inspiration-btn inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-ring-soft px-2.5 text-xs font-semibold text-primary-deep cursor-pointer"
      onClick={onOpenInspiration}
    >
      <Sparkles size={13} aria-hidden="true" />
      <span>问题灵感</span>
    </button>
  ) : undefined;

  const tierGroup = hasTierSelector ? (
    <div
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 rounded-[9px] border border-border bg-muted p-0.5',
        isMobile ? 'h-8 rounded-lg' : isDock ? 'live-dock-tier-pills' : 'workspace-prompt-depth-pills',
      )}
      role="group"
      aria-label="提示词详略"
    >
      {tiers!.map(({ id, label, hint }) => {
        const active = tier === id;
        return (
          <button
            key={id}
            type="button"
            title={hint}
            aria-pressed={active}
            onClick={() => onChangeTier!(id)}
            className={cn(
              'cursor-pointer whitespace-nowrap transition-colors',
              isMobile
                ? cn(
                    'inline-flex h-6.5 items-center rounded-md px-2.5 text-xs font-semibold',
                    active ? 'bg-popover font-bold text-primary-strong shadow-xs' : 'text-content-secondary hover:text-foreground',
                  )
                : isDock
                  ? cn('live-dock-tier-pill', active && 'is-active')
                  : cn(
                      'workspace-prompt-depth-pill border-0 rounded-[7px] bg-transparent py-0.75 px-2 text-[11.5px] font-semibold text-content-secondary hover:text-foreground',
                      active && 'is-active bg-popover text-primary-strong font-extrabold shadow-xs',
                    ),
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  ) : null;

  const previewToggleButton = (
    <button
      type="button"
      disabled={!promptText}
      aria-expanded={previewOpen}
      onClick={delivery.togglePreview}
      className={cn(
        'cursor-pointer disabled:cursor-not-allowed disabled:opacity-50',
        isMobile
          ? 'flex min-h-11 w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-[13px] font-medium text-foreground'
          : 'live-dock-preview-toggle flex w-full items-center justify-between gap-2 text-xs font-semibold text-primary-strong',
      )}
    >
      <span className="inline-flex items-baseline gap-1.5">
        {!isMobile ? (
          previewOpen ? <ChevronUp size={14} aria-hidden="true" className="self-center" /> : <ChevronDown size={14} aria-hidden="true" className="self-center" />
        ) : null}
        <span>{previewOpen ? '收起提示词' : '预览提示词'}</span>
        {promptText ? (
          <small className="text-[11.5px] font-normal tabular-nums text-muted-foreground">{`${promptText.length} 字`}</small>
        ) : null}
      </span>
      {isMobile ? (
        previewOpen ? (
          <ChevronUp size={15} className="shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : (
          <ChevronDown size={15} className="shrink-0 text-muted-foreground" aria-hidden="true" />
        )
      ) : null}
    </button>
  );

  const clearQuestionButton = delivery.canClearQuestion ? (
    <button
      type="button"
      aria-label="清空问题"
      onClick={delivery.clearQuestion}
      className={cn(
        'absolute right-2.5 inline-flex size-6 cursor-pointer items-center justify-center rounded-full border-0 bg-muted text-muted-foreground transition-colors hover:bg-hover hover:text-foreground',
        isMobile ? 'top-2.5' : 'top-2',
      )}
    >
      <X size={13} aria-hidden="true" />
    </button>
  ) : null;

  if (isMobile) {
    return renderMobilePromptDeliveryView({
      hasTierSelector, tierGroup, promptMeta, settingRows, previewToggleButton, delivery,
      shareKey, notice, clearQuestionButton, inspirationButton,
    });
  }

  const copyDisabled = share.disabled;

  return (
    <section
      className={
        isDock
          ? 'contents'
          : 'workspace-ui-surface workspace-prompt-delivery grid min-w-0 gap-3 rounded-2xl border border-border bg-popover p-4'
      }
      aria-label={isDock ? undefined : '专属提示词'}
    >
      <div className={isDock ? 'live-dock-head' : 'workspace-prompt-card-head grid gap-2'}>
        <div className={isDock ? 'contents' : 'flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5'}>
          <div className={isDock ? 'live-dock-title-group' : 'workspace-prompt-card-copy flex shrink-0 items-baseline gap-1.5 whitespace-nowrap'}>
            {isDock ? <Sparkles size={14} aria-hidden="true" /> : null}
            <strong className={isDock ? undefined : 'm-0 shrink-0 text-sm font-extrabold text-foreground'}>专属提示词</strong>
            {promptMeta ? (
              <span className={isDock ? 'live-dock-tok-pill whitespace-nowrap' : 'shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground'}>
                {promptMeta}
              </span>
            ) : null}
          </div>
          <div className={isDock ? 'live-dock-head-right' : 'flex shrink-0 items-center gap-2'}>
            {tierGroup}
          </div>
        </div>
        {headerExtra}
      </div>

      <div className={isDock ? 'live-dock-actions' : 'workspace-prompt-hero-card grid [container-type:inline-size] gap-2.5 w-full min-w-0'}>
        {copyAction?.onCopy ? (
          <Button
            type="button"
            variant="primary"
            size="lg"
            disabled={copyDisabled}
            className={cn(
              'workspace-prompt-delivery-button is-hero-copy w-full',
              copyAction.copied && 'is-copied border-[var(--success-text)] [background:var(--success-text)] hover:border-[var(--success-text)] hover:[background:var(--success-text)]',
            )}
            onClick={copyAction.onCopy}
          >
            {copyAction.copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            <span>{copyAction.copied ? (copyAction.copiedLabel ?? '已复制') : (copyAction.label ?? '复制提示词')}</span>
          </Button>
        ) : (
          <CopyButton
            variant="primary"
            className="w-full"
            text={promptText}
            label={copyAction?.label ?? '复制专属提示词'}
            copiedLabel={copyAction?.copiedLabel ?? '已复制提示词'}
            disabled={copyDisabled}
            onCopied={share.onShare}
          />
        )}
        {!isDock ? (
          <ExternalAiShareButtons key={shareKey} {...share} />
        ) : null}
      </div>

      {isDock ? (
        <ExternalAiShareButtons key={shareKey} {...share} size="xs" />
      ) : null}

      {contextFields}

      <div className={cn(isDock ? 'live-dock-footer' : 'border-t border-border pt-1.5')}>
        {previewToggleButton}
      </div>
      {previewVisible ? (
        <div className="workspace-prompt-preview-body overflow-hidden rounded-lg border border-border bg-muted" aria-live="polite">
          <pre
            className={cn(
              'ws-scroll-fade-y ws-scroll-fade-sm ws-scrollbar-subtle wrap-anywhere whitespace-pre-wrap p-3 font-mono text-xs min-[680px]:max-h-105 min-[680px]:overflow-y-auto',
              isDock && 'live-dock-prompt-pre m-0 border-0 bg-transparent p-2.5',
            )}
          >
            {promptText}
          </pre>
        </div>
      ) : null}

      {notice}

      <div className={isDock ? 'live-dock-question-box' : 'workspace-question-composer-box grid [gap:9px]'}>
        <div className="relative">
          <Textarea
            {...questionField}
            className={cn(
              'workspace-ui-control min-h-[76px] w-full pr-9',
              isDock ? 'live-dock-question-textarea' : 'max-h-45',
            )}
          />
          {clearQuestionButton}
        </div>
        <PromptContextDrawer {...contextDrawer} action={inspirationButton} />
      </div>
    </section>
  );
}
