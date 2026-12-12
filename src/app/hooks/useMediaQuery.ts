import * as React from 'react';

export const MOBILE_VIEWPORT_QUERY = '(max-width: 679px)';

export function matchesMediaQuery(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(query).matches
    : false;
}

/** 订阅任意 CSS 媒体查询匹配状态（SSR 与无 `matchMedia` 环境安全返回 `false`）。 */
export function useMediaQuery(query: string): boolean {
  const subscribe = React.useCallback((listener: () => void) => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
    const media = window.matchMedia(query);
    media.addEventListener?.('change', listener);
    return () => media.removeEventListener?.('change', listener);
  }, [query]);
  return React.useSyncExternalStore(subscribe, () => matchesMediaQuery(query), () => false);
}

/** 订阅当前是否为移动端窄屏视口（<= 679px）。 */
export function useIsMobileViewport(): boolean {
  return useMediaQuery(MOBILE_VIEWPORT_QUERY);
}
