import * as React from 'react';
import {
  CheckCircle2,
  Download,
  RefreshCw,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge, Button, toast } from '../../../components/ui';
import { warnDev } from '../../../lib/dev-log';
import {
  applyPwaUpdate,
  clearOfflinePackCache,
  prepareOfflinePack,
  getStorageUsageEstimate,
} from '../../../lib/pwa';
import { cn } from '../../../lib/utils';
import {
  clearAllCachedPackages,
  deleteCachedPackage,
  formatByteSize,
  getAssetOrigin,
  getCachedPackageStats,
  type CachedAssetPackageStat,
} from '../../../remote-assets';
import {
  downloadLocalDataBackupAsync,
  HISTORY_DB_BACKUP_UNAVAILABLE,
  importLocalDataBackupAsync,
  type LocalDataImportSummary,
} from '../../../v2-ui/data-backup';
import { COMPATIBILITY_RECORDS_STORAGE_KEY } from '../../../v2-ui/history-codec';
import { loadGlobalRules, type GlobalRulesSettings } from '../../../web-settings';
import { usePwaStatus } from '../../hooks/usePwaStatus';

export interface SettingsDataTabProps {
  open: boolean;
  hasRemoteAssets: boolean;
  onRulesRestored: (rules: GlobalRulesSettings) => void;
  onInstallPwa?: () => void;
}

export function SettingsDataTab({
  open,
  hasRemoteAssets,
  onRulesRestored,
  onInstallPwa,
}: SettingsDataTabProps) {
  const backupFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const pwa = usePwaStatus();

  const [backupNotice, setBackupNotice] = React.useState<{
    tone: 'good' | 'warn';
    text: string;
    invalidCases?: LocalDataImportSummary['invalidCaseRecords'];
  } | null>(null);
  const [canExportLocalOnly, setCanExportLocalOnly] = React.useState(false);
  const [cacheStats, setCacheStats] = React.useState<CachedAssetPackageStat[]>([]);
  const [cacheBusy, setCacheBusy] = React.useState(false);
  const [storageBytes, setStorageBytes] = React.useState<number>(0);

  const refreshCacheStats = React.useCallback(async () => {
    if (!getAssetOrigin()) {
      setCacheStats([]);
      return;
    }
    try {
      const stats = await getCachedPackageStats();
      setCacheStats(stats);
    } catch (err) {
      warnDev('SettingsDataTab', '读取离线资源缓存统计失败', err);
      setCacheStats([]);
    }
  }, []);

  const refreshStorageUsage = React.useCallback(async () => {
    const est = await getStorageUsageEstimate();
    setStorageBytes(est?.usageBytes ?? 0);
  }, []);

  React.useEffect(() => {
    if (!open) return;
    setBackupNotice(null);
    setCanExportLocalOnly(false);
    void refreshCacheStats();
    void refreshStorageUsage();
  }, [open, refreshCacheStats, refreshStorageUsage]);

  const handleClearOfflinePack = async () => {
    setCacheBusy(true);
    try {
      await clearOfflinePackCache();
      await refreshStorageUsage();
      toast.success('已清空离线缓存');
    } finally {
      setCacheBusy(false);
    }
  };

  const hasOfflineCache =
    pwa.offlinePhase === 'ready' ||
    pwa.offlinePhase === 'paused' ||
    storageBytes > 0;

  const canPrepareOffline = pwa.swReady && typeof caches !== 'undefined';
  const showAppSection =
    canPrepareOffline ||
    pwa.isStandalone ||
    Boolean(onInstallPwa) ||
    pwa.updateAvailable ||
    pwa.offlinePhase !== 'idle' ||
    storageBytes > 0;

  return (
    <div className="grid gap-4">
      {showAppSection ? (
        <section className="grid gap-2.5 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Smartphone className="h-4 w-4 text-[var(--accent-strong)]" aria-hidden="true" />
              <h3 className="m-0 text-[13px] font-extrabold text-[var(--text-strong)]">
                应用
              </h3>
              {pwa.isStandalone ? <Badge variant="good">独立应用</Badge> : null}
              {pwa.offlinePhase === 'ready' ? (
                <Badge variant="good">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>基础离线就绪</span>
                </Badge>
              ) : pwa.offlinePhase === 'syncing' ? (
                <Badge variant="outline">离线准备中 {pwa.offlinePercent}%</Badge>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {!pwa.isStandalone && onInstallPwa ? (
                <Button type="button" variant="secondary" size="xs" onClick={onInstallPwa}>
                  <Download className="h-3.5 w-3.5" />
                  <span>安装应用</span>
                </Button>
              ) : null}
              {pwa.updateAvailable ? (
                <Button
                  type="button"
                  variant="primary"
                  size="xs"
                  onClick={() => applyPwaUpdate()}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>立即更新</span>
                </Button>
              ) : null}
              {canPrepareOffline && pwa.offlinePhase !== 'ready' && pwa.offlinePhase !== 'syncing' ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  disabled={cacheBusy || !pwa.isOnline}
                  onClick={() => void prepareOfflinePack().then(refreshStorageUsage)}
                >
                  {pwa.offlinePhase === 'paused' ? '重试离线准备' : '准备离线'}
                </Button>
              ) : null}
              {hasOfflineCache ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={cacheBusy}
                  onClick={() => void handleClearOfflinePack()}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>清空缓存</span>
                </Button>
              ) : null}
            </div>
          </div>

          {storageBytes > 0 ? (
            <div className="text-xs text-[var(--text-muted)]">
              缓存 {formatByteSize(storageBytes)}
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="grid gap-3 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3.5">
        <h3 className="m-0 text-[13px] font-extrabold text-[var(--text-strong)]">
          本地数据
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={async () => {
              setCanExportLocalOnly(false);
              try {
                const { fileName, itemCount } = await downloadLocalDataBackupAsync();
                setBackupNotice({
                  tone: 'good',
                  text:
                    itemCount > 0
                      ? `已导出备份：${fileName}`
                      : `已生成空备份：${fileName}`,
                });
              } catch (err) {
                const dbUnavailable = (err as { code?: string } | null)?.code === HISTORY_DB_BACKUP_UNAVAILABLE;
                setCanExportLocalOnly(dbUnavailable);
                setBackupNotice({
                  tone: 'warn',
                  text: dbUnavailable
                    ? '无法读取 IndexedDB 中的完整占卜历史，未能验证完整备份。可先点击「仅导出本地备份」保存当前本地数据。'
                    : err instanceof Error ? err.message : '导出备份失败。',
                });
              }
            }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出备份</span>
          </Button>
          {canExportLocalOnly ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={async () => {
                try {
                  const { fileName, itemCount } = await downloadLocalDataBackupAsync(undefined, { localOnly: true });
                  setCanExportLocalOnly(false);
                  setBackupNotice({
                    tone: 'warn',
                    text: itemCount > 0
                      ? `已仅导出本地备份（不含未能读取的 IndexedDB 历史）：${fileName}`
                      : `已仅生成本地空备份：${fileName}`,
                  });
                } catch (err) {
                  setBackupNotice({
                    tone: 'warn',
                    text: err instanceof Error ? err.message : '导出本地备份失败。',
                  });
                }
              }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>仅导出本地备份</span>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => backupFileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>导入恢复</span>
          </Button>
          <input
            ref={backupFileInputRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                const text = await file.text();
                const res = await importLocalDataBackupAsync(text);
                onRulesRestored(loadGlobalRules());
                setBackupNotice({
                  tone: res.failedItems.length ? 'warn' : 'good',
                  invalidCases: res.invalidCaseRecords,
                  text: `已导入：档案 ${res.personalCasesAdded} · 合盘 ${res.compatibilityAdded} · 历史 ${res.historyAdded} · 对话 ${res.chatSessionsAdded} · 设置 ${res.settingsRestored}` +
                    (res.historySkippedCapacity ? `。历史记录已达到容量上限，跳过 ${res.historySkippedCapacity} 条，已保留本机原有历史` : '') +
                    (res.failedItems.length ? '。部分条目格式有误、与现有数据冲突或无法保存。' : ''),
                });
              } catch {
                setBackupNotice({
                  tone: 'warn',
                  text: '导入备份失败，请检查文件和浏览器存储空间。',
                });
              }
            }}
          />
        </div>
        {backupNotice ? (
          <p
            className={cn(
              'm-0 text-xs',
              backupNotice.tone === 'good'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400',
            )}
          >
            {backupNotice.text}
          </p>
        ) : null}
        {backupNotice?.invalidCases?.length ? (
          <details className="text-xs text-[var(--text-secondary)]">
            <summary className="cursor-pointer">档案导入错误（{backupNotice.invalidCases.length} 条）</summary>
            <ul className="grid gap-1 pl-5">
              {backupNotice.invalidCases.map(({ key, index, id, message }) => (
                <li key={`${key}:${index}`}>
                  {key === COMPATIBILITY_RECORDS_STORAGE_KEY ? '合盘' : '个人档案'}第 {index + 1} 条
                  {id ? `（${id}）` : ''} {message}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      {hasRemoteAssets ? (
        <section className="grid gap-3 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-[13px] font-extrabold text-[var(--text-strong)]">
              皮肤资源缓存
            </h3>
            {cacheStats.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={cacheBusy}
                onClick={async () => {
                  setCacheBusy(true);
                  try {
                    await clearAllCachedPackages();
                    await refreshCacheStats();
                  } finally {
                    setCacheBusy(false);
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>清空全部</span>
              </Button>
            ) : null}
          </div>
          {cacheStats.length === 0 ? (
            <p className="m-0 text-xs text-[var(--text-muted)]">暂无已缓存资源包</p>
          ) : (
            <div className="grid gap-2">
              {cacheStats.map((item) => (
                <div
                  key={item.packageId}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-base)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <strong className="block truncate text-[var(--text-strong)]">
                      {item.label}
                    </strong>
                    <span className="text-[var(--text-muted)]">
                      {item.cachedBytes > 0 ? formatByteSize(item.cachedBytes) : '已缓存'}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={cacheBusy}
                    onClick={async () => {
                      setCacheBusy(true);
                      try {
                        await deleteCachedPackage(item.packageId);
                        await refreshCacheStats();
                      } finally {
                        setCacheBusy(false);
                      }
                    }}
                  >
                    删除
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
