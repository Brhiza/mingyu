import { mountWorkspaceReactApp } from './app/mount';
import { triggerSafeChunkReload } from './app/components/WorkspaceSkeleton';
import { isBackgroundPreloadErrorWindow } from './app/preload-scheduler';
import { initPwaLifecycle } from './lib/pwa';
import { initScrollFadeFallback } from './lib/scroll-fade-fallback';

const isProd = Boolean((import.meta as ImportMeta & { env?: { PROD?: boolean } }).env?.PROD);

initPwaLifecycle({ isProd });
initScrollFadeFallback();

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    if (isBackgroundPreloadErrorWindow()) {
      event.preventDefault();
      return;
    }
    if (triggerSafeChunkReload()) {
      event.preventDefault();
    }
  });
}

mountWorkspaceReactApp();
