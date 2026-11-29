import * as React from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button, type ButtonProps } from './button';
import { toast } from './toast';

/**
 * 将文本复制到系统剪贴板，优先使用 Clipboard API，并在不支持或受限时回退至 execCommand。
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  const clean = text.trim();
  if (!clean) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(clean);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = clean;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

export interface CopyButtonProps {
  text: string | (() => string | Promise<string>);
  label?: string;
  copiedLabel?: string;
  variant?: ButtonProps['variant'] | 'inline';
  size?: ButtonProps['size'];
  showIcon?: boolean;
  toastSuccess?: string;
  toastError?: string;
  resetDelayMs?: number;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
  onCopied?: () => void;
}

/**
 * 通用一键复制按钮：内置剪贴板兜底、已复制绿勾反馈及可选 Toast 提示。
 */
export function CopyButton({
  text,
  label = '复制',
  copiedLabel = '已复制',
  variant = 'secondary',
  size = 'sm',
  showIcon = true,
  toastSuccess,
  toastError,
  resetDelayMs = 1800,
  disabled = false,
  className,
  'aria-label': ariaLabel,
  onCopied,
}: CopyButtonProps) {
  const [copied, setCopied] = React.useState(false);
  const timerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleClick = async () => {
    if (disabled) return;
    let resolved = '';
    try {
      resolved = typeof text === 'function' ? await text() : text;
    } catch {
      if (toastError) toast.error(toastError);
      return;
    }
    if (!resolved.trim()) {
      if (toastError) toast.error(toastError);
      return;
    }
    const ok = await copyTextToClipboard(resolved);
    if (!ok) {
      if (toastError) toast.error(toastError);
      return;
    }
    setCopied(true);
    if (toastSuccess) toast.success(toastSuccess);
    onCopied?.();
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, resetDelayMs);
  };

  const iconSizeCls = size === 'xs' || variant === 'inline' ? 'h-3 w-3' : size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  const iconNode = showIcon ? (
    copied ? (
      <Check
        className={cn(
          iconSizeCls,
          'shrink-0',
          variant !== 'primary' && 'text-[var(--success-text)]',
        )}
        aria-hidden="true"
      />
    ) : (
      <Copy className={cn(iconSizeCls, 'shrink-0')} aria-hidden="true" />
    )
  ) : null;

  if (variant === 'inline') {
    return (
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        onClick={() => void handleClick()}
        className={cn(
          'inline-flex items-center gap-1 border-0 bg-transparent p-0 text-[11px] font-semibold text-[var(--accent-strong)] cursor-pointer hover:underline disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
      >
        {iconNode}
        <span>{copied ? copiedLabel : label}</span>
      </button>
    );
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      disabled={disabled}
      aria-label={ariaLabel}
      className={className}
      onClick={() => void handleClick()}
    >
      {iconNode}
      <span>{copied ? copiedLabel : label}</span>
    </Button>
  );
}
