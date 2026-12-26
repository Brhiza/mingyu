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
  const mountedRef = React.useRef(true);

  const clearReset = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearReset();
    };
  }, []);

  const handleClick = async () => {
    if (disabled) return;
    let ok = false;
    try {
      const resolved = typeof text === 'function' ? await text() : text;
      ok = await copyTextToClipboard(resolved);
    } catch {
      // Treat a failed text producer the same way as a write failure.
    }
    if (!mountedRef.current) return;
    if (!ok) {
      if (toastError) toast.error(toastError);
      return;
    }
    setCopied(true);
    if (toastSuccess) toast.success(toastSuccess);
    onCopied?.();
    clearReset();
    timerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setCopied(false);
      timerRef.current = null;
    }, resetDelayMs);
  };

  const iconSizeCls = size === 'xs' || variant === 'inline' ? 'h-3 w-3' : size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  const Icon = copied ? Check : Copy;
  const iconClass = cn(iconSizeCls, 'shrink-0', copied && variant !== 'primary' && 'text-[var(--success-text)]');
  const content = <>{showIcon ? <Icon className={iconClass} aria-hidden="true" /> : null}<span>{copied ? copiedLabel : label}</span></>;
  const buttonProps = { type: 'button' as const, disabled, 'aria-label': ariaLabel, onClick: () => void handleClick() };

  if (variant === 'inline') {
    return (
      <button
        {...buttonProps}
        className={cn(
          'inline-flex items-center gap-1 border-0 bg-transparent p-0 text-[11px] font-semibold text-[var(--accent-strong)] cursor-pointer hover:underline disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
      >
        {content}
      </button>
    );
  }

  return (
    <Button
      {...buttonProps} variant={variant} size={size} className={className}
    >
      {content}
    </Button>
  );
}
