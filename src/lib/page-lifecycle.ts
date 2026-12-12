/**
 * 订阅页面隐藏/切后台抢救事件（`pagehide` 与 `visibilitychange` 隐藏态），
 * 统一封装跨端安全监听与卸载清理。
 */
export function subscribePageHideRescue(onRescue: () => void): () => void {
  const handleHide = () => onRescue();
  const handleVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      onRescue();
    }
  };
  const canListenWindow = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
  const canListenDocument = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
  if (canListenWindow) window.addEventListener('pagehide', handleHide);
  if (canListenDocument) document.addEventListener('visibilitychange', handleVisibility);
  return () => {
    if (canListenWindow && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pagehide', handleHide);
    }
    if (canListenDocument && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
  };
}
