import * as React from 'react';
import { RefreshCw, WifiOff, X } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { applyPwaUpdate } from '../../lib/pwa';
import { usePwaStatus } from '../hooks/usePwaStatus';

/**
 * 克制极简的 PWA 全局状态浮条：仅在「发现新版本」或「离线状态」时出现，平时不渲染。
 */
export function PwaStatusBar() {
  const { updateAvailable, isOnline } = usePwaStatus();
  const [dismissedUpdate, setDismissedUpdate] = React.useState(false);
  const [dismissedOffline, setDismissedOffline] = React.useState(false);

  React.useEffect(() => {
    if (isOnline) {
      setDismissedOffline(false);
    }
  }, [isOnline]);

  React.useEffect(() => {
    if (updateAvailable) {
      setDismissedUpdate(false);
    }
  }, [updateAvailable]);

  if (updateAvailable && !dismissedUpdate) {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="pwa-update-bar"
        className="fixed left-1/2 top-[calc(10px+env(safe-area-inset-top,0px))] z-[1300] flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-2 rounded-full border border-[color-mix(in_srgb,var(--accent)_32%,var(--border-soft))] bg-[var(--surface-elevated-strong)] py-1.5 pr-2 pl-3.5 text-xs font-bold text-[var(--text-strong)] shadow-[var(--shadow-lg)] backdrop-blur-md"
      >
        <RefreshCw className="h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
        <span className="whitespace-nowrap">发现新版本</span>
        <Button
          type="button"
          variant="primary"
          size="xs"
          className="h-7 rounded-full px-2.5 text-[11.5px]"
          onClick={() => applyPwaUpdate()}
        >
          立即更新
        </Button>
        <button
          type="button"
          aria-label="关闭提示"
          onClick={() => setDismissedUpdate(true)}
          className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text-strong)]"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  if (!isOnline && !dismissedOffline) {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="pwa-offline-bar"
        className="fixed left-1/2 top-[calc(10px+env(safe-area-inset-top,0px))] z-[1300] flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] py-1.5 pr-2 pl-3.5 text-xs font-semibold text-[var(--text-secondary)] shadow-[var(--shadow-md)] backdrop-blur-md"
      >
        <WifiOff className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
        <span className="whitespace-nowrap">离线模式 · 排盘可用</span>
        <button
          type="button"
          aria-label="关闭提示"
          onClick={() => setDismissedOffline(true)}
          className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text-strong)]"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return null;
}

export default PwaStatusBar;
