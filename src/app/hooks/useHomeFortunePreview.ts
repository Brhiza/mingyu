import * as React from 'react';
import { warnDev } from '../../lib/dev-log';
import type { PersonalCase } from '../../web/workspace/cases-store';
import {
  buildFortuneCacheKey,
  getCachedFortuneResult,
  getLegacyFortuneCacheKeys,
  loadFortuneDataOnly,
  readCachedHomeFortunePreview,
  type HomeFortunePreview,
} from './fortune-cache';

export type { HomeFortunePreview };

export function useHomeFortunePreview(activeCase: PersonalCase | null, enabled = true): HomeFortunePreview | null {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const hasBirth = activeCase && (activeCase.reverseSource || (activeCase.year && activeCase.month && activeCase.day));
  const selectedCase = hasBirth ? activeCase : null;
  const params = React.useMemo(
    () => ({ scope: 'daily' as const, year, month, day, selectedCase }),
    [year, month, day, selectedCase],
  );
  const cacheKey = enabled ? buildFortuneCacheKey(params) : null;
  const legacyKeys = React.useMemo(() => getLegacyFortuneCacheKeys(params), [params, cacheKey]);

  const [preview, setPreview] = React.useState<HomeFortunePreview | null>(() =>
    cacheKey ? readCachedHomeFortunePreview(cacheKey, legacyKeys) : null,
  );

  React.useEffect(() => {
    if (!cacheKey) return;
    const full = getCachedFortuneResult(cacheKey);
    if (full) {
      setPreview(full.preview);
      return;
    }
    setPreview(readCachedHomeFortunePreview(cacheKey, legacyKeys));

    let cancelled = false;
    let cancelScheduled: (() => void) | undefined;
    const warm = () => {
      if (cancelled) return;
      void loadFortuneDataOnly(params, { previewOnly: true })
        .then((entry) => { if (!cancelled) setPreview(entry.preview); })
        .catch((error) => { if (!cancelled) warnDev('useHomeFortunePreview', '计算首页运势预览失败', error); });
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(warm, { timeout: 1500 });
      cancelScheduled = () => window.cancelIdleCallback?.(id);
    } else if (typeof window.setTimeout === 'function') {
      const id = window.setTimeout(warm, 300);
      cancelScheduled = () => window.clearTimeout(id);
    } else {
      warm();
    }
    return () => {
      cancelled = true;
      cancelScheduled?.();
    };
  }, [cacheKey, legacyKeys, params]);

  return enabled ? preview : null;
}
