import { mountWorkspaceReactApp } from './app/mount';
import { triggerSafeChunkReload } from './app/components/WorkspaceSkeleton';
import { warnDev } from './lib/dev-log';
import { initPwaLifecycle } from './lib/pwa';

function getPendingLegacyMigration() {
  let storage: Storage;
  try {
    storage = globalThis.localStorage;
  } catch {
    return;
  }
  if (!storage) return;

  const read = (key: string): string | null => {
    try { return storage.getItem(key); } catch { return null; }
  };
  const sync = read('mingyu.v2.migrated.legacy.sync.v1') !== '1'
    && ['shiyue-cases', 'guangxing-birth', 'shiyue-preferences'].some((key) => read(key) !== null);
  // 旧总标记只覆盖第一个历史来源，需按来源检查完成标记。
  const history = ['shiyue-history', 'sydf-history', 'guangxing-history'].some((key) => {
    if (read(`mingyu.v2.migrated.legacy.history.v1:${key}`) === '1') return false;
    const rows = read(key);
    // 只检查是否以非空数组开头，实际解析由迁移模块负责。
    return rows !== null && /^\s*\[\s*[^\s\]]/.test(rows);
  });
  if (sync || history) return { storage, sync, history };
}

async function startWorkspace() {
  const pending = getPendingLegacyMigration();
  if (pending) {
    try {
      const migration = await import('./v2-ui/legacy-migration');
      // 档案和 AI 配置在首次挂载前可用，历史入库继续在后台执行。
      if (pending.sync) migration.migrateLegacySyncStorage(pending.storage);
      if (pending.history) {
        void migration.migrateLegacyHistoryToDb(pending.storage).catch((error: unknown) => {
          warnDev('legacy-migration', '旧版历史迁移失败', error);
        });
      }
    } catch (error) {
      warnDev('legacy-migration', '旧版存储迁移失败', error);
    }
  }
  mountWorkspaceReactApp();
}

const isProd = Boolean((import.meta as ImportMeta & { env?: { PROD?: boolean } }).env?.PROD);

initPwaLifecycle({ isProd });

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    if (triggerSafeChunkReload()) {
      event.preventDefault();
    }
  });
}

void startWorkspace();
