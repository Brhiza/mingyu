import * as React from 'react';

const MODAL_HISTORY_FLAG = '__mingyuModal';

function hasModalHistoryState(): boolean {
  if (typeof window === 'undefined') return false;
  const state = window.history.state as Record<string, unknown> | null;
  return Boolean(state && state[MODAL_HISTORY_FLAG] === true);
}

/**
 * 为移动端 / Android PWA 硬件返回键提供“先关顶层弹窗、再退页面”的历史栈协同。
 * 与主路由 popstate 监听共用 `consumePopState()`，避免竞态与多余跳转。
 */
export function useModalBackDismiss({
  isOpen,
  onDismiss,
}: {
  isOpen: boolean;
  onDismiss: () => void;
}): { consumePopState: () => boolean } {
  const isOpenRef = React.useRef(isOpen);
  isOpenRef.current = isOpen;
  const onDismissRef = React.useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const pushedRef = React.useRef(false);
  const ignoringSelfBackRef = React.useRef(false);
  const ignoreTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;

    if (isOpen) {
      if (!pushedRef.current && !hasModalHistoryState()) {
        try {
          const prev =
            window.history.state && typeof window.history.state === 'object'
              ? (window.history.state as Record<string, unknown>)
              : {};
          window.history.pushState(
            { ...prev, [MODAL_HISTORY_FLAG]: true },
            '',
            window.location.href,
          );
          pushedRef.current = true;
        } catch {
          pushedRef.current = false;
        }
      }
      return;
    }

    if (pushedRef.current) {
      pushedRef.current = false;
      if (hasModalHistoryState()) {
        ignoringSelfBackRef.current = true;
        if (ignoreTimerRef.current !== null) {
          window.clearTimeout(ignoreTimerRef.current);
        }
        ignoreTimerRef.current = window.setTimeout(() => {
          ignoringSelfBackRef.current = false;
          ignoreTimerRef.current = null;
        }, 250);
        try {
          window.history.back();
        } catch {
          ignoringSelfBackRef.current = false;
        }
      }
    }
  }, [isOpen]);

  React.useEffect(() => {
    return () => {
      if (ignoreTimerRef.current !== null) {
        window.clearTimeout(ignoreTimerRef.current);
      }
    };
  }, []);

  const consumePopState = React.useCallback((): boolean => {
    if (ignoringSelfBackRef.current) {
      ignoringSelfBackRef.current = false;
      if (ignoreTimerRef.current !== null) {
        window.clearTimeout(ignoreTimerRef.current);
        ignoreTimerRef.current = null;
      }
      return true;
    }
    if (isOpenRef.current && pushedRef.current) {
      pushedRef.current = false;
      onDismissRef.current();
      return true;
    }
    return false;
  }, []);

  return { consumePopState };
}
