import * as React from 'react';
import {
  CheckCircle2,
  Download,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge, Button, toast } from '../../../components/ui';
import { warnDev } from '../../../lib/dev-log';
import {
  applyPwaUpdate,
  checkForPwaUpdate,
  clearOfflinePackCache,
  downloadOfflinePack,
  fetchOfflineManifest,
  getStorageUsageEstimate,
  inspectOfflinePackStatus,
  requestPersistentStorage,
  type OfflineDownloadProgress,
  type OfflinePackStatus,
  type PwaOfflineManifest,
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
import { downloadLocalDataBackup, importLocalDataBackup } from '../../../v2-ui/data-backup';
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
  const downloadAbortRef = React.useRef<AbortController | null>(null);
  const pwa = usePwaStatus();

  const [backupNotice, setBackupNotice] = React.useState<{
    tone: 'good' | 'warn';
    text: string;
  } | null>(null);
  const [cacheStats, setCacheStats] = React.useState<CachedAssetPackageStat[]>([]);
  const [cacheBusy, setCacheBusy] = React.useState(false);

  const [offlineManifest, setOfflineManifest] = React.useState<PwaOfflineManifest | null>(null);
  const [offlineStatus, setOfflineStatus] = React.useState<OfflinePackStatus | null>(null);
  const [downloadScope, setDownloadScope] = React.useState<'core' | 'characters' | null>(null);
  const [downloadProgress, setDownloadProgress] = React.useState<OfflineDownloadProgress | null>(null);
  const [storageInfo, setStorageInfo] = React.useState<{
    usageBytes: number;
    quotaBytes: number;
    persisted: boolean;
  } | null>(null);

  const supportsCacheApi = typeof window !== 'undefined' && 'caches' in window;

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

  const refreshOfflineAndStorage = React.useCallback(async () => {
    const [manifest, storage] = await Promise.all([
      supportsCacheApi ? fetchOfflineManifest() : Promise.resolve(null),
      getStorageUsageEstimate(),
    ]);
    setStorageInfo(storage);
    setOfflineManifest(manifest);
    if (manifest && supportsCacheApi) {
      const status = await inspectOfflinePackStatus(manifest);
      setOfflineStatus(status);
    } else {
      setOfflineStatus(null);
    }
  }, [supportsCacheApi]);

  React.useEffect(() => {
    if (!open) {
      downloadAbortRef.current?.abort();
      downloadAbortRef.current = null;
      return;
    }
    setBackupNotice(null);
    void refreshCacheStats();
    void refreshOfflineAndStorage();
  }, [open, refreshCacheStats, refreshOfflineAndStorage]);

  const handleCheckUpdate = async () => {
    if (pwa.updateAvailable) {
      applyPwaUpdate();
      return;
    }
    const result = await checkForPwaUpdate();
    if (result === 'update-available') {
      toast.info('发现新版本，点击立即更新');
    } else if (result === 'up-to-date') {
      toast.success('已是最新版本');
    } else if (result === 'unsupported') {
      toast.info('当前为网页开发态或浏览器不支持离线更新');
    } else {
      toast.error('检查更新失败');
    }
  };

  const handleStartOfflineDownload = async (scope: 'core' | 'characters') => {
    if (!offlineManifest || downloadScope) return;
    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setDownloadScope(scope);
    setDownloadProgress(null);

    try {
      const result = await downloadOfflinePack(
        offlineManifest,
        scope,
        (progress) => setDownloadProgress(progress),
        { signal: controller.signal },
      );
      if (controller.signal.aborted) {
        toast.info('已暂停离线缓存');
      } else if (result.failed > 0) {
        toast.error(`部分资源缓存失败（${result.failed} 项）`);
      } else {
        toast.success(scope === 'core' ? '核心离线包已就绪' : '汉字字库已缓存');
      }
      await refreshOfflineAndStorage();
    } finally {
      if (downloadAbortRef.current === controller) {
        downloadAbortRef.current = null;
      }
      setDownloadScope(null);
      setDownloadProgress(null);
    }
  };

  const handleClearOfflinePack = async () => {
    if (downloadScope) return;
    setCacheBusy(true);
    try {
      await clearOfflinePackCache();
      await refreshOfflineAndStorage();
      toast.success('已清理离线缓存');
    } finally {
      setCacheBusy(false);
    }
  };

  const handleEnablePersist = async () => {
    const granted = await requestPersistentStorage();
    const nextStorage = await getStorageUsageEstimate();
    setStorageInfo(nextStorage);
    if (granted) {
      toast.success('已开启存储防清理保护');
    } else {
      toast.info('当前浏览器未授予持久存储权限，建议先添加到主屏幕');
    }
  };

  const coreReady = Boolean(
    offlineStatus && offlineStatus.coreTotal > 0 && offlineStatus.coreCached >= offlineStatus.coreTotal,
  );
  const charsReady = Boolean(
    offlineStatus &&
      offlineStatus.characterTotal > 0 &&
      offlineStatus.characterCached >= offlineStatus.characterTotal,
  );
  const progressPercent =
    downloadProgress && downloadProgress.total > 0
      ? Math.round((downloadProgress.completed / downloadProgress.total) * 100)
      : 0;

  return (
    <div className="grid gap-4">
      <section className="grid gap-3 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-[var(--accent-strong)]" aria-hidden="true" />
            <h3 className="m-0 text-[13px] font-extrabold text-[var(--text-strong)]">
              应用与离线
            </h3>
            <Badge variant={pwa.isStandalone ? 'good' : 'outline'}>
              {pwa.isStandalone ? '独立应用' : '网页模式'}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {!pwa.isStandalone && onInstallPwa ? (
              <Button type="button" variant="secondary" size="xs" onClick={onInstallPwa}>
                <Download className="h-3.5 w-3.5" />
                <span>安装应用</span>
              </Button>
            ) : null}
            <Button
              type="button"
              variant={pwa.updateAvailable ? 'primary' : 'secondary'}
              size="xs"
              disabled={pwa.checkingUpdate}
              onClick={() => void handleCheckUpdate()}
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', pwa.checkingUpdate && 'animate-spin')}
              />
              <span>
                {pwa.updateAvailable
                  ? '立即更新'
                  : pwa.checkingUpdate
                    ? '检查中'
                    : '检查更新'}
              </span>
            </Button>
          </div>
        </div>

        {offlineManifest && offlineStatus ? (
          <div className="grid gap-2.5 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-base)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <strong className="text-[var(--text-strong)]">核心排盘与典籍</strong>
                <span className="font-mono text-[var(--text-muted)] tabular-nums">
                  {offlineStatus.coreCached}/{offlineStatus.coreTotal} ·{' '}
                  {formatByteSize(offlineManifest.coreBytes)}
                </span>
                {coreReady ? (
                  <Badge variant="good">
                    <CheckCircle2 className="h-3 w-3" />
                    <span>已就绪</span>
                  </Badge>
                ) : null}
              </div>
              {downloadScope === 'core' ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => downloadAbortRef.current?.abort()}
                >
                  取消
                </Button>
              ) : (
                <Button
                  type="button"
                  variant={coreReady ? 'ghost' : 'secondary'}
                  size="xs"
                  disabled={Boolean(downloadScope) || coreReady}
                  onClick={() => void handleStartOfflineDownload('core')}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{coreReady ? '已缓存' : '缓存核心离线包'}</span>
                </Button>
              )}
            </div>

            {offlineManifest.characterCount > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-soft)] pt-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <strong className="text-[var(--text-strong)]">汉字字库</strong>
                  <span className="font-mono text-[var(--text-muted)] tabular-nums">
                    {offlineStatus.characterCached}/{offlineStatus.characterTotal} ·{' '}
                    {formatByteSize(offlineManifest.characterBytes)}
                  </span>
                </div>
                {downloadScope === 'characters' ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => downloadAbortRef.current?.abort()}
                  >
                    取消
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={Boolean(downloadScope) || charsReady}
                    onClick={() => void handleStartOfflineDownload('characters')}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{charsReady ? '已缓存' : '缓存字库'}</span>
                  </Button>
                )}
              </div>
            ) : null}

            {downloadScope && downloadProgress ? (
              <div className="grid gap-1 border-t border-[var(--border-soft)] pt-2">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>正在缓存离线资源</span>
                  <span className="font-mono tabular-nums">
                    {downloadProgress.completed}/{downloadProgress.total}（{progressPercent}%）
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent-strong)] transition-[width] duration-150"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            ) : null}

            {offlineStatus.coreCached > 0 || offlineStatus.characterCached > 0 ? (
              <div className="flex justify-end border-t border-[var(--border-soft)] pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={cacheBusy || Boolean(downloadScope)}
                  onClick={() => void handleClearOfflinePack()}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>清理离线缓存</span>
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {storageInfo ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-base)] px-3 py-2 text-xs">
            <span className="flex items-center gap-2 text-[var(--text-secondary)]">
              <HardDrive className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              <span>已用 {formatByteSize(storageInfo.usageBytes)}</span>
            </span>
            {storageInfo.persisted ? (
              <Badge variant="good">
                <ShieldCheck className="h-3 w-3" />
                <span>已防清理</span>
              </Badge>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => void handleEnablePersist()}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>开启防清理</span>
              </Button>
            )}
          </div>
        ) : null}
      </section>

      <section className="grid gap-3 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3.5">
        <h3 className="m-0 text-[13px] font-extrabold text-[var(--text-strong)]">
          本地数据
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              try {
                const { fileName, itemCount } = downloadLocalDataBackup();
                setBackupNotice({
                  tone: 'good',
                  text:
                    itemCount > 0
                      ? `已导出备份：${fileName}`
                      : `已生成空备份：${fileName}`,
                });
              } catch (err) {
                setBackupNotice({
                  tone: 'warn',
                  text: err instanceof Error ? err.message : '导出备份失败。',
                });
              }
            }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出备份</span>
          </Button>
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
                const res = importLocalDataBackup(text);
                onRulesRestored(loadGlobalRules());
                setBackupNotice({
                  tone: 'good',
                  text: `导入成功：档案 ${res.personalCasesAdded} · 合盘 ${res.compatibilityAdded} · 历史 ${res.historyAdded} · 对话 ${res.chatSessionsAdded}`,
                });
              } catch (err) {
                setBackupNotice({
                  tone: 'warn',
                  text: err instanceof Error ? err.message : '导入备份失败。',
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
      </section>

      {hasRemoteAssets ? (
        <section className="grid gap-3 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-[13px] font-extrabold text-[var(--text-strong)]">
              皮肤与牌组缓存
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
