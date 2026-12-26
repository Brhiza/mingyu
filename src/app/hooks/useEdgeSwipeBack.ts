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
    if (host.innerWidth > 679 || e.touches.length !== 1 || isWorkspaceOverlayOpen()) {
      if (tracking) reset();
      return;
    }
    const touch = e.touches[0]!;
    if (touch.clientX > 26) return;
    tracking = true;
    startX = touch.clientX;
    startY = touch.clientY;
    currentProgress = 0;
  };

  const handleTouchMove = (e: TouchEvent) => {
    if (!tracking) return;
    if (e.touches.length !== 1 || host.innerWidth > 679 || isWorkspaceOverlayOpen()) {
      reset();
      return;
    }
    const touch = e.touches[0]!;
    const dx = touch.clientX - startX;
    const dy = Math.abs(touch.clientY - startY);
    if ((dy > 28 && dx < dy * 1.2) || dx < -10) {
      reset();
      return;
    }
    if (dx > 12 && dx > dy * 1.35) {
      currentProgress = Math.min(1, dx / 84);
      onState({ active: true, progress: currentProgress });
    } else if (currentProgress > 0) {
      // 用户先右滑又收回左缘时立即清零进度，避免松手误触发返回
      currentProgress = 0;
      onState({ active: false, progress: 0 });
    }
  };

  const handleTouchEnd = (e: TouchEvent) => {
    if (!tracking) return;
    if (e.touches.length > 0) {
      reset();
      return;
    }
    const shouldGoBack = currentProgress >= 0.8;
    reset();
    if (!shouldGoBack || host.innerWidth > 679 || isWorkspaceOverlayOpen()) return;
    const swipe = new Event('mingyu:edge-swipe-back', { cancelable: true });
    if (host.document.dispatchEvent(swipe)) onBack();
  };

  host.addEventListener('touchstart', handleTouchStart, { passive: true });
  host.addEventListener('touchmove', handleTouchMove, { passive: true });
  host.addEventListener('touchend', handleTouchEnd, { passive: true });
  host.addEventListener('touchcancel', reset, { passive: true });

  return () => {
    tracking = false;
    currentProgress = 0;
    host.removeEventListener('touchstart', handleTouchStart);
    host.removeEventListener('touchmove', handleTouchMove);
    host.removeEventListener('touchend', handleTouchEnd);
    host.removeEventListener('touchcancel', reset);
  };
}
