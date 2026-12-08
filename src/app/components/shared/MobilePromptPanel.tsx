import * as React from 'react';
import { ChevronDown, ChevronUp, Sparkles, X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { SupplementaryInfoValues } from '../../../web/workspace/supplementary-info';
import { ExternalAiShareButtons } from './ExternalAiShareButtons';
import { PromptContextDrawer } from './PromptContextDrawer';

const MOBILE_MEDIA_QUERY = '(max-width: 679px)';

function subscribeMobileViewport(listener: () => void) {
  if (typeof window === 'undefined') return () => {};
  const media = window.matchMedia(MOBILE_MEDIA_QUERY);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

function readMobileViewport() {
  return typeof window !== 'undefined' && window.matchMedia(MOBILE_MEDIA_QUERY).matches;
}

/** 订阅当前是否为移动端窄屏视口（<= 679px），供占卜页与结果页共用。 */
export function useIsMobileViewport(): boolean {
  return React.useSyncExternalStore(subscribeMobileViewport, readMobileViewport, () => false);
}

export type PromptTierChoice = 'brief' | 'standard' | 'deep';

export interface PromptTierOption {
  id: PromptTierChoice;
  label: string;
  hint?: string;
}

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

export interface MobilePromptPanelProps {
  promptText: string;
  promptMeta?: string;
  disabled?: boolean;
  onShare?: () => void;
  tier?: PromptTierChoice;
  tiers?: ReadonlyArray<PromptTierOption>;
  onChangeTier?: (tier: PromptTierChoice) => void;
  question: string;
  questionPlaceholder?: string;
  onChangeQuestion: (next: string) => void;
  onBlurQuestion?: () => void;
  onCommitQuestion?: () => void;
  onOpenInspiration?: () => void;
  supplementary: SupplementaryInfoValues;
  onChangeSupplementary: React.Dispatch<React.SetStateAction<SupplementaryInfoValues>>;
  settingRows?: React.ReactNode;
  notice?: React.ReactNode;
  shareKey?: string | number;
}

/**
 * 移动端统一提示词页面视图：按手机单手操作动线分三区组织（提问卡 → 分组设置卡 → 拇指区直达 AI）。
 */
export function MobilePromptPanel({
  promptText,
  promptMeta,
  disabled = false,
  onShare,
  tier,
  tiers,
  onChangeTier,
  question,
  questionPlaceholder = '选填：写清想问的事',
  onChangeQuestion,
  onBlurQuestion,
  onCommitQuestion,
  onOpenInspiration,
  supplementary,
  onChangeSupplementary,
  settingRows,
  notice,
  shareKey,
}: MobilePromptPanelProps) {
  const [guideOpen, setGuideOpen] = React.useState(false);
  const [previewOpen, setPreviewOpen] = React.useState(false);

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

  const hasTierSelector = Boolean(tiers && tiers.length > 1 && onChangeTier);

  return (
    <div className="mobile-prompt-panel grid min-w-0 gap-3 pb-2" aria-label="专属提示词">
      <div className="overflow-hidden rounded-2xl border border-border bg-popover divide-y divide-border">
        {hasTierSelector ? (
          <PromptSettingRow label="专属提示词" hint={promptMeta}>
            <div
              className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-border bg-muted p-0.5"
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
                      'inline-flex h-6.5 cursor-pointer items-center whitespace-nowrap rounded-md px-2.5 text-xs font-semibold transition-colors',
                      active
                        ? 'bg-popover font-bold text-primary-strong shadow-xs'
                        : 'text-content-secondary hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </PromptSettingRow>
        ) : promptMeta ? (
          <PromptSettingRow label="专属提示词">
            <span className="text-xs font-medium tabular-nums text-muted-foreground">{promptMeta}</span>
          </PromptSettingRow>
        ) : null}

        {settingRows}

        <div>
          <button
            type="button"
            disabled={!promptText}
            aria-expanded={previewOpen}
            onClick={() => setPreviewOpen((prev) => !prev)}
            className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2 text-left text-[13px] font-medium text-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="inline-flex items-baseline gap-1.5">
              <span>{previewOpen ? '收起提示词' : '预览提示词'}</span>
              {promptText ? (
                <small className="text-[11.5px] font-normal tabular-nums text-muted-foreground">
                  {`${promptText.length} 字`}
                </small>
              ) : null}
            </span>
            {previewOpen ? (
              <ChevronUp size={15} className="shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronDown size={15} className="shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
          </button>
          {previewOpen && promptText ? (
            <div className="px-3.5 pb-3">
              <pre className="max-h-[50dvh] overflow-y-auto rounded-xl border border-border bg-muted p-2.5 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap wrap-anywhere">
                {promptText}
              </pre>
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid gap-1.5">
        <span className="px-1 text-xs font-medium text-muted-foreground">复制到常用 AI</span>
        <ExternalAiShareButtons
          key={shareKey}
          promptText={promptText}
          disabled={disabled || !promptText}
          size="sm"
          onShare={onShare}
        />
      </div>

      {notice}

      <div className="overflow-hidden rounded-2xl border border-border bg-popover">
        <div className="relative">
          <textarea
            rows={3}
            value={question}
            aria-label="输入所问之事（选填）"
            placeholder={questionPlaceholder}
            className="block min-h-22 max-h-40 w-full resize-none border-0 bg-transparent px-3.5 pt-3 pb-2 pr-9 text-[15px] leading-relaxed text-foreground placeholder:text-subtle-foreground focus:outline-none"
            onChange={(event) => onChangeQuestion(event.currentTarget.value)}
            onBlur={onBlurQuestion}
            onKeyDown={(event) => {
              if (onCommitQuestion && event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                onCommitQuestion();
              }
            }}
          />
          {question.trim() ? (
            <button
              type="button"
              aria-label="清空问题"
              onClick={() => {
                onChangeQuestion('');
                onCommitQuestion?.();
              }}
              className="absolute top-2.5 right-2.5 inline-flex size-6 cursor-pointer items-center justify-center rounded-full border-0 bg-muted text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
            >
              <X size={13} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div className="border-t border-border/70 bg-muted/45 px-3 py-2">
          <PromptContextDrawer
            values={supplementary}
            onChange={onChangeSupplementary}
            open={guideOpen}
            onToggle={() => setGuideOpen((prev) => !prev)}
            action={inspirationButton}
          />
        </div>
      </div>
    </div>
  );
}
