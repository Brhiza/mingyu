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

  const showUpdate = updateAvailable && !dismissedUpdate;
  const showOffline = !showUpdate && !isOnline && !dismissedOffline;
  if (!showUpdate && !showOffline) return null;

  const Icon = showUpdate ? RefreshCw : WifiOff;
  const barClass = showUpdate
    ? 'border-[color-mix(in_srgb,var(--accent)_32%,var(--border-soft))] font-bold text-[var(--text-strong)] shadow-[var(--shadow-lg)]'
    : 'border-[var(--border-soft)] font-semibold text-[var(--text-secondary)] shadow-[var(--shadow-md)]';

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid={showUpdate ? 'pwa-update-bar' : 'pwa-offline-bar'}
      className={`fixed left-1/2 top-[calc(10px+env(safe-area-inset-top,0px))] z-[1150] flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-2 rounded-full border bg-[var(--surface-elevated-strong)] py-1.5 pr-2 pl-3.5 text-xs backdrop-blur-md ${barClass}`}
    >
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${showUpdate ? 'text-[var(--accent-strong)]' : 'text-[var(--text-muted)]'}`}
        aria-hidden="true"
      />
      <span className="whitespace-nowrap">{showUpdate ? '发现新版本' : '离线模式 · 排盘可用'}</span>
      {showUpdate ? (
        <Button
          type="button"
          variant="primary"
          size="xs"
          className="relative h-7 rounded-full px-2.5 text-[11.5px] after:absolute after:inset-x-0 after:-inset-y-1 after:content-['']"
          onClick={() => applyPwaUpdate()}
        >
          立即更新
        </Button>
      ) : null}
      <button
        type="button"
        aria-label="关闭提示"
        onClick={() => (showUpdate ? setDismissedUpdate(true) : setDismissedOffline(true))}
        className="relative inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted)] after:absolute after:-inset-1.5 after:content-[''] hover:bg-[var(--surface-soft)] hover:text-[var(--text-strong)]"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

export default PwaStatusBar;
