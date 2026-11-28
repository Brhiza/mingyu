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

    let tracking = false;
    let startX = 0;
    let startY = 0;
    let currentProgress = 0;

    const reset = () => {
      tracking = false;
      currentProgress = 0;
      setState({ active: false, progress: 0 });
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (window.innerWidth > 679 || e.touches.length !== 1) return;
      if (document.body.classList.contains('has-workspace-dialog')) return;
      if (document.querySelector('[data-ui-select-menu="true"], .wb-detail-sheet.is-open')) return;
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
        setState({ active: true, progress: currentProgress });
      }
    };

    const handleTouchEnd = () => {
      if (!tracking) return;
      const shouldGoBack = currentProgress >= 0.8;
      reset();
      if (shouldGoBack) {
        onBackRef.current();
      }
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', reset, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', reset);
    };
  }, [enabled]);

  return state;
}
