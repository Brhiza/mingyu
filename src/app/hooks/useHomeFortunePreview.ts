import * as React from 'react';
import { warnDev } from '../../lib/dev-log';
import type { PersonalCase } from '../../v2-ui/cases-store';
import {
  buildFortuneCacheKey,
  getCachedFortuneResult,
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

  const activePersonalizedCase = React.useMemo(
    () =>
      activeCase && (activeCase.reverseSource || (activeCase.year && activeCase.month && activeCase.day))
        ? activeCase
        : null,
    [activeCase],
  );

  const cacheKey = React.useMemo(
    () =>
      enabled ? buildFortuneCacheKey({
        scope: 'daily',
        year,
        month,
        day,
        selectedCase: activePersonalizedCase,
      }) : null,
    [year, month, day, activePersonalizedCase, enabled],
  );

  const [preview, setPreview] = React.useState<HomeFortunePreview | null>(() =>
    cacheKey ? readCachedHomeFortunePreview(cacheKey) : null,
  );

  React.useEffect(() => {
    if (!cacheKey) return;
    const fullCached = getCachedFortuneResult(cacheKey);
    if (fullCached) {
      setPreview(fullCached.preview);
      return;
    }

    setPreview(readCachedHomeFortunePreview(cacheKey));
    let cancelled = false;
    const warm = () => {
      if (cancelled) return;
      void loadFortuneDataOnly({
        scope: 'daily',
        year,
        month,
        day,
        selectedCase: activePersonalizedCase,
      }, { previewOnly: true }).then((entry) => {
        if (!cancelled) setPreview(entry.preview);
      }).catch((err) => {
        if (!cancelled) warnDev('useHomeFortunePreview', '计算首页运势预览失败', err);
      });
    };

    let cancelScheduled: (() => void) | undefined;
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
  }, [activePersonalizedCase, cacheKey, day, month, year]);

  return enabled ? preview : null;
}
