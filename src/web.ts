import { mountWorkspaceReactApp } from './app/mount';
import { triggerSafeChunkReload } from './app/components/WorkspaceSkeleton';
import { initPwaLifecycle } from './lib/pwa';
import {
  migrateLegacyHistoryToDb,
  migrateLegacySyncStorage,
} from './v2-ui/legacy-migration';

const isProd = Boolean((import.meta as ImportMeta & { env?: { PROD?: boolean } }).env?.PROD);

initPwaLifecycle({ isProd });
migrateLegacySyncStorage();
void migrateLegacyHistoryToDb();

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    triggerSafeChunkReload();
  });
}

mountWorkspaceReactApp();
