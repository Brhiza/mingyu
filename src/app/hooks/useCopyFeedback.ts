import * as React from 'react';
import { copyTextToClipboard } from '../../components/ui/copy-button';

/**
 * 统一复制文本并管理短时「已复制」反馈状态，支持非 HTTPS 降级、连点重置计时器与卸载自动清理。
 */
export function useCopyFeedback(resetDelayMs = 1800) {
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const timerRef = React.useRef<number | null>(null);
  const mountedRef = React.useRef(true);

  React.useEffect(() => () => {
    mountedRef.current = false;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const copy = React.useCallback(async (id: string, text: string): Promise<boolean> => {
    const ok = await copyTextToClipboard(text);
    if (!ok || !mountedRef.current) return false;
    setCopiedId(id);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setCopiedId((current) => (current === id ? null : current));
    }, resetDelayMs);
    return true;
  }, [resetDelayMs]);

  return { copiedId, copy };
}
