import { IconLabelButton } from '../shared/IconLabelButton';
import * as React from 'react';
import { CheckCircle2, Download, RefreshCw, Smartphone, Trash2, Upload } from 'lucide-react';
import { Badge, Button, toast } from '../../../components/ui/index';
import { warnDev } from '../../../lib/dev-log';
import { applyPwaUpdate, clearOfflinePackCache, prepareOfflinePack, getStorageUsageEstimate } from '../../../lib/pwa';
import { cn } from '../../../lib/utils';
import { clearAllCachedPackages, deleteCachedPackage, formatByteSize, getAssetOrigin, getCachedPackageStats,
  type CachedAssetPackageStat } from '../../../web/remote-assets';
import { downloadLocalDataBackupAsync, HISTORY_DB_BACKUP_UNAVAILABLE, importLocalDataBackupAsync,
  type LocalDataImportSummary } from '../../../web/workspace/data-backup';
import { COMPATIBILITY_RECORDS_STORAGE_KEY } from '../../../web/workspace/history-codec';
import { loadGlobalRules, type GlobalRulesSettings } from '../../../web/web-settings';
import { usePwaStatus } from '../../hooks/usePwaStatus';

export interface SettingsDataTabProps {
  open: boolean;
  hasRemoteAssets: boolean;
  onRulesRestored: (rules: GlobalRulesSettings) => void;
  onInstallPwa?: () => void;
}

const panelClass = 'grid gap-3 rounded-xl border border-border bg-muted p-3.5';
const panelTitle = 'm-0 text-[13px] font-extrabold text-foreground';

type BackupNotice = { tone: 'good' | 'warn'; text: string; invalidCases?: LocalDataImportSummary['invalidCaseRecords'] };

function hasLegacySydfBrowserData(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const storage = window.localStorage;
    const parse = (key: string): unknown => {
      const raw = storage.getItem(key);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as unknown;
      } catch {
        return null;
      }
    };
    const hasRecords = ['shiyue-cases', 'guangxing-birth', 'shiyue-history', 'sydf-history', 'guangxing-history']
      .some((key) => {
        const parsed = parse(key);
        return Array.isArray(parsed) ? parsed.length > 0 : Boolean(parsed && typeof parsed === 'object');
      });
    if (hasRecords) return true;
    if (storage.getItem('shiyue-ai-keys-v1')?.trim()) return true;
    const prefs = parse('shiyue-preferences') as { aiConfig?: unknown; aiChannels?: unknown[] } | null;
    const hasKey = (v: unknown) => Boolean(v && typeof v === 'object' && 'apiKey' in v && v.apiKey);
    return hasKey(prefs?.aiConfig) || (Array.isArray(prefs?.aiChannels) && prefs.aiChannels.some(hasKey));
  } catch {
    return false;
  }
}

function importNotice(result: LocalDataImportSummary): BackupNotice {
  const counts = [
    ['档案', result.personalCasesAdded], ['合盘', result.compatibilityAdded], ['历史', result.historyAdded],
    ['对话', result.chatSessionsAdded], ['设置', result.settingsRestored],
  ];
  const notes = [
    result.personalCasesSkippedCapacity && `档案容量不足，跳过 ${result.personalCasesSkippedCapacity} 条`,
    result.historyConflicts && `历史内容冲突 ${result.historyConflicts} 条`,
    result.historySkippedCapacity && `历史记录已达到容量上限，跳过 ${result.historySkippedCapacity} 条，已保留本机原有历史`,
    result.singleReadingsSkippedCapacity && `单盘 AI 解读已达到容量上限，跳过 ${result.singleReadingsSkippedCapacity} 条`,
    result.floorPlanImagesMissing && `有 ${result.floorPlanImagesMissing} 张户型原图缺失或无法恢复`,
    result.failedItems.length && '部分条目格式有误、与现有数据冲突或无法保存。',
  ].filter(Boolean);
  return {
    tone: result.failedItems.length || result.floorPlanImagesMissing || result.singleReadingsSkippedCapacity ? 'warn' : 'good',
    invalidCases: result.invalidCaseRecords,
    text: [`已导入：${counts.map(([label, count]) => `${label} ${count}`).join(' · ')}`, ...notes].join('。'),
  };
}

export function SettingsDataTab({ open, hasRemoteAssets, onRulesRestored, onInstallPwa }: SettingsDataTabProps) {
  const backupFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const pwa = usePwaStatus();
  const [notice, setNotice] = React.useState<BackupNotice | null>(null);
  const [canExportLocalOnly, setCanExportLocalOnly] = React.useState(false);
  const [cacheStats, setCacheStats] = React.useState<CachedAssetPackageStat[]>([]);
  const [cacheBusy, setCacheBusy] = React.useState(false);
  const [storageBytes, setStorageBytes] = React.useState(0);
  const [hasLegacyData, setHasLegacyData] = React.useState(false);
  const [legacyImporting, setLegacyImporting] = React.useState(false);

  const refreshCacheStats = React.useCallback(async () => {
    try {
      setCacheStats(getAssetOrigin() ? await getCachedPackageStats() : []);
    } catch (error) {
      warnDev('SettingsDataTab', '读取离线资源缓存统计失败', error);
      setCacheStats([]);
    }
  }, []);
  const refreshStorageUsage = React.useCallback(async () => {
    setStorageBytes((await getStorageUsageEstimate())?.usageBytes ?? 0);
  }, []);
  React.useEffect(() => {
    if (!open) return;
    setNotice(null);
    setCanExportLocalOnly(false);
    setHasLegacyData(hasLegacySydfBrowserData());
    void refreshCacheStats();
    void refreshStorageUsage();
  }, [open, refreshCacheStats, refreshStorageUsage]);

  async function updateCache(operation: () => Promise<unknown>, refresh: () => Promise<void>, success?: string) {
    setCacheBusy(true);
    try {
      await operation();
      await refresh();
      if (success) toast.success(success);
    } finally {
      setCacheBusy(false);
    }
  }

  async function exportBackup(localOnly = false) {
    if (!localOnly) setCanExportLocalOnly(false);
    try {
      const result = await downloadLocalDataBackupAsync(undefined, localOnly ? { localOnly: true } : undefined);
      const { fileName, itemCount, historyWithoutOriginal, floorPlanImagesMissing } = result;
      setCanExportLocalOnly(false);
      const label = localOnly ? '本地' : '';
      const title = itemCount ? `已导出${label}备份` : `已生成${label}空备份`;
      const notes = [
        historyWithoutOriginal && `。其中 ${historyWithoutOriginal} 条历史仅含元数据，缺少原盘。`,
        floorPlanImagesMissing && `。有 ${floorPlanImagesMissing} 张户型原图${localOnly ? '未包含在备份中。' : '无法读取、格式不符或超出备份容量。'}`,
      ].filter(Boolean);
      setNotice({ tone: localOnly || notes.length ? 'warn' : 'good', text: title + `（${fileName}）` + notes.join('') });
    } catch (error) {
      const dbUnavailable = !localOnly && (error as { code?: string } | null)?.code === HISTORY_DB_BACKUP_UNAVAILABLE;
      if (!localOnly) setCanExportLocalOnly(dbUnavailable);
      setNotice({ tone: 'warn', text: dbUnavailable
        ? '无法读取 IndexedDB 中的完整占卜历史，未能验证完整备份。可先点击「仅导出本地备份」保存当前本地数据。'
        : error instanceof Error ? error.message : localOnly ? '导出本地备份失败。' : '导出备份失败。' });
    }
  }

  async function importBackup(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const result = await importLocalDataBackupAsync(await file.text());
      onRulesRestored(loadGlobalRules());
      setNotice(importNotice(result));
    } catch {
      setNotice({ tone: 'warn', text: '导入备份失败，请检查文件和浏览器存储空间。' });
    }
  }

  async function importLegacyData() {
    setLegacyImporting(true);
    try {
      const { importLegacySydfDataAsync } = await import('../../../web/workspace/legacy-sydf-import');
      const result = await importLegacySydfDataAsync();
      setHasLegacyData(hasLegacySydfBrowserData());
      const parts = [`已导入旧版数据：档案 ${result.personalCasesAdded} · 历史 ${result.historyAdded}`];
      if (result.legacyAiKeysCleared) parts.push('已清理旧版明文 AI 密钥');
      const warns = [
        result.invalidCasesSkipped && `跳过 ${result.invalidCasesSkipped} 条无效档案`,
        result.personalCasesSkippedCapacity && `档案容量不足，跳过 ${result.personalCasesSkippedCapacity} 条`,
        result.historyConflicts && `历史冲突 ${result.historyConflicts} 条`,
        result.historySkippedCapacity && `历史容量不足，跳过 ${result.historySkippedCapacity} 条`,
        result.failedItems.length && '部分旧版数据无法自动转换，已保留原记录。',
      ].filter(Boolean);
      setNotice({
        tone: warns.length ? 'warn' : 'good',
        text: [...parts, ...warns].join('。'),
      });
    } catch (error) {
      setNotice({ tone: 'warn', text: error instanceof Error ? error.message : '导入旧版数据失败。' });
    } finally {
      setLegacyImporting(false);
    }
  }

  const phase = pwa.offlinePhase;
  const canPrepare = pwa.swReady && typeof caches !== 'undefined';
  const hasCache = phase === 'ready' || phase === 'paused' || storageBytes > 0;
  const showApp = canPrepare || pwa.isStandalone || onInstallPwa || pwa.updateAvailable || phase !== 'idle' || storageBytes > 0;
  const appActions = [
    { label: '安装应用', icon: Download, visible: !pwa.isStandalone && onInstallPwa, run: onInstallPwa },
    { label: '立即更新', icon: RefreshCw, visible: pwa.updateAvailable, run: () => applyPwaUpdate(), variant: 'primary' as const },
    { label: phase === 'paused' ? '重试离线准备' : '准备离线', visible: canPrepare && phase !== 'ready' && phase !== 'syncing',
      disabled: cacheBusy || !pwa.isOnline, run: () => void prepareOfflinePack().then(refreshStorageUsage) },
    { label: '清空缓存', icon: Trash2, visible: hasCache, disabled: cacheBusy, variant: 'ghost' as const,
      run: () => void updateCache(clearOfflinePackCache, refreshStorageUsage, '已清空离线缓存') },
  ];

  return <div className="grid gap-4">
    {showApp && <section className={panelClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Smartphone className="size-4 text-primary-strong" aria-hidden="true" />
          <h3 className={panelTitle}>应用</h3>
          {pwa.isStandalone && <Badge variant="good">独立应用</Badge>}
          {phase === 'ready' && <Badge variant="good"><CheckCircle2 className="size-3" />基础离线就绪</Badge>}
          {phase === 'syncing' && <Badge variant="outline">离线准备中 {pwa.offlinePercent}%</Badge>}
          {phase === 'paused' && pwa.isOnline && <Badge variant="outline">离线准备未完成</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {appActions.filter(({ visible }) => visible).map(({ label, icon: Icon, run, variant, disabled }) => (
            <Button key={label} type="button" variant={variant ?? 'secondary'} size="xs" disabled={disabled} onClick={run}>
              {Icon && <Icon className="size-3.5" />}{label}
            </Button>
          ))}
        </div>
      </div>
      {storageBytes > 0 && <div className="text-xs text-muted-foreground">缓存 {formatByteSize(storageBytes)}</div>}
    </section>}
    <section className={panelClass}>
      <h3 className={panelTitle}>本地数据</h3>
      <div className="flex flex-wrap items-center gap-2">
        {[
          { label: '导出备份', Icon: Download, run: () => void exportBackup() },
          ...(canExportLocalOnly ? [{ label: '仅导出本地备份', Icon: Download, run: () => void exportBackup(true) }] : []),
          { label: '导入恢复', Icon: Upload, run: () => backupFileInputRef.current?.click() },
        ].map(({ label, Icon, run }) => <IconLabelButton icon={Icon} iconClassName="size-3.5" key={label} variant="secondary" size="sm"
          onClick={run}>{label}</IconLabelButton>)}
        {hasLegacyData && <IconLabelButton icon={Upload} iconClassName="size-3.5" variant="secondary" size="sm"
          disabled={legacyImporting} onClick={() => void importLegacyData()}>
          {legacyImporting ? '正在导入...' : '导入旧版数据'}
        </IconLabelButton>}
        <input ref={backupFileInputRef} type="file" accept="application/json,.json" hidden onChange={importBackup} />
      </div>
      {notice && <p className={cn('m-0 text-xs', notice.tone === 'good'
        ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400')}>{notice.text}</p>}
      {!!notice?.invalidCases?.length && <details className="text-xs text-content-secondary">
        <summary className="cursor-pointer">档案导入错误（{notice.invalidCases.length} 条）</summary>
        <ul className="grid gap-1 pl-5">{notice.invalidCases.map(({ key, index, id, message }) => <li key={`${key}:${index}`}>
          {key === COMPATIBILITY_RECORDS_STORAGE_KEY ? '合盘' : '个人档案'}第 {index + 1} 条{id ? `（${id}）` : ''} {message}
        </li>)}</ul>
      </details>}
    </section>
    {hasRemoteAssets && <section className={panelClass}>
      <div className="flex items-center justify-between gap-2">
        <h3 className={panelTitle}>皮肤资源缓存</h3>
        {cacheStats.length > 0 && <Button type="button" variant="ghost" size="xs" disabled={cacheBusy}
          onClick={() => void updateCache(clearAllCachedPackages, refreshCacheStats)}><Trash2 className="size-3.5" />清空全部</Button>}
      </div>
      {cacheStats.length ? <div className="grid gap-2">{cacheStats.map(({ packageId, label, cachedBytes }) => (
        <div key={packageId} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
          <div className="min-w-0 flex-1"><strong className="block truncate text-foreground">{label}</strong>
            <span className="text-muted-foreground">{cachedBytes > 0 ? formatByteSize(cachedBytes) : '已缓存'}</span>
          </div>
          <Button type="button" variant="ghost" size="xs" disabled={cacheBusy}
            onClick={() => void updateCache(() => deleteCachedPackage(packageId), refreshCacheStats)}>删除</Button>
        </div>
      ))}</div> : <p className="m-0 text-xs text-muted-foreground">暂无已缓存资源包</p>}
    </section>}
  </div>;
}
