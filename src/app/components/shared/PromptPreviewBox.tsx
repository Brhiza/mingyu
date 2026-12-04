import { CopyButton } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';

export interface PromptPreviewBoxProps {
  title?: string;
  promptText: string;
  emptyText?: string;
  metaText?: string;
  showCopyButton?: boolean;
  copyToastSuccess?: string;
  preClassName?: string;
  className?: string;
}

/**
 * 通用 AI 提示词预览区块：包含标题、字数/Token 摘要、可选一键复制按钮与可滚动正文区。
 */
export function PromptPreviewBox({
  title = '完整 AI 提示词',
  promptText,
  emptyText = '正在生成提示词…',
  metaText,
  showCopyButton = true,
  copyToastSuccess = '已复制提示词',
  preClassName,
  className,
}: PromptPreviewBoxProps) {
  const heading = metaText
    ? `${title}（${metaText}）`
    : promptText
      ? `${title}（约 ${promptText.length} 字）`
      : title;

  return (
    <section className={cn('grid gap-1.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="m-0 text-[12.5px] font-bold text-[var(--text-strong)]">{heading}</h4>
        {showCopyButton ? (
          <CopyButton
            variant="secondary"
            size="xs"
            text={promptText}
            label="复制提示词"
            copiedLabel="已复制"
            toastSuccess={copyToastSuccess}
            disabled={!promptText}
          />
        ) : null}
      </div>
      <pre
        className={cn(
          'm-0 max-h-[260px] overflow-auto whitespace-pre-wrap break-words rounded-[12px] border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3 font-sans text-[11.5px] leading-relaxed text-[var(--text-secondary)]',
          preClassName,
        )}
      >
        {promptText || emptyText}
      </pre>
    </section>
  );
}
