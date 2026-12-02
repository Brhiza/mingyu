import * as React from 'react';

export interface EdgeSwipeBackState {
  active: boolean;
  progress: number;
}

/**
 * 移动端左边缘右滑返回手势（模拟 iOS / Android 原生边缘侧滑返回）
 */
export function useEdgeSwipeBack({
  enabled,
  onBack,
}: {
  enabled: boolean;
  onBack: () => void;
}): EdgeSwipeBackState {
  const [state, setState] = React.useState<EdgeSwipeBackState>({ active: false, progress: 0 });
  const onBackRef = React.useRef(onBack);
  onBackRef.current = onBack;

  React.useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      setState({ active: false, progress: 0 });
      return;
    }

    return bindEdgeSwipeBack(window, setState, () => onBackRef.current());
  }, [enabled]);

  return state;
}

export function bindEdgeSwipeBack(
  host: Window,
  onState: (state: EdgeSwipeBackState) => void,
  onBack: () => void,
): () => void {
  let tracking = false;
  let startX = 0;
  let startY = 0;
  let currentProgress = 0;

  const reset = () => {
    tracking = false;
    currentProgress = 0;
    onState({ active: false, progress: 0 });
  };

  const isWorkspaceOverlayOpen = () =>
    host.document.body.classList.contains('has-workspace-dialog') ||
    Boolean(host.document.querySelector('[data-ui-select-menu="true"]'));

  const handleTouchStart = (e: TouchEvent) => {
    if (host.innerWidth > 679 || e.touches.length !== 1) return;
    if (isWorkspaceOverlayOpen()) return;
    const touch = e.touches[0]!;
    if (touch.clientX > 26) return;
    tracking = true;
    startX = touch.clientX;
    startY = touch.clientY;
    currentProgress = 0;
  };

  const handleTouchMove = (e: TouchEvent) => {
    if (!tracking || e.touches.length !== 1) return;
    const touch = e.touches[0]!;
    const dx = touch.clientX - startX;
    const dy = Math.abs(touch.clientY - startY);
    if (dy > 28 && dx < dy * 1.2) {
      reset();
      return;
    }
    if (dx > 12 && dx > dy * 1.35) {
      currentProgress = Math.min(1, dx / 84);
      onState({ active: true, progress: currentProgress });
    }
  };

  const handleTouchEnd = () => {
    if (!tracking) return;
    const shouldGoBack = currentProgress >= 0.8;
    reset();
    if (!shouldGoBack || isWorkspaceOverlayOpen()) return;
    const swipe = new Event('mingyu:edge-swipe-back', { cancelable: true });
    if (host.document.dispatchEvent(swipe)) onBack();
  };

  host.addEventListener('touchstart', handleTouchStart, { passive: true });
  host.addEventListener('touchmove', handleTouchMove, { passive: true });
  host.addEventListener('touchend', handleTouchEnd, { passive: true });
  host.addEventListener('touchcancel', reset, { passive: true });

  return () => {
    host.removeEventListener('touchstart', handleTouchStart);
    host.removeEventListener('touchmove', handleTouchMove);
    host.removeEventListener('touchend', handleTouchEnd);
    host.removeEventListener('touchcancel', reset);
  };
}
