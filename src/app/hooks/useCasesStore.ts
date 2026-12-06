import * as React from 'react';
import { toast } from '../../components/ui/toast';
import {
  ensureDivinationHistoryReady,
  loadCompatibilityRecords,
  loadDivinationRecords,
  loadPersonalCases,
  onCasesStoreChange,
} from '../../web/workspace/cases-store';
import { hasAnyLegacySydfStorageKey } from '../../web/workspace/legacy-sydf-keys';

/**
 * 统一订阅个人档案、占卜历史与合盘记录的 React Hook，
 * 替代工作台内分散的 storeRevision 手动监听。
 */
export function useCasesStore() {
  const [storeRevision, setStoreRevision] = React.useState(0);

  React.useEffect(() => {
    void ensureDivinationHistoryReady();
    let active = true;
    if (hasAnyLegacySydfStorageKey()) {
      void import('../../web/workspace/legacy-sydf-import')
        .then(({ ensureLegacySydfMigrated }) => ensureLegacySydfMigrated())
        .then((summary) => {
          if (!active || !summary) return;
          const importedCount = summary.personalCasesAdded + summary.compatibilityAdded + summary.historyAdded;
          if (importedCount > 0 || summary.legacyKeysCleaned) {
            setStoreRevision((n) => n + 1);
          }
          if (importedCount > 0) {
            const parts = [
              summary.personalCasesAdded > 0 ? `档案 ${summary.personalCasesAdded} 份` : '',
              summary.compatibilityAdded > 0 ? `合盘 ${summary.compatibilityAdded} 条` : '',
              summary.historyAdded > 0 ? `历史 ${summary.historyAdded} 条` : '',
            ].filter(Boolean);
            toast.success(`已自动导入旧版${parts.join('、')}`);
          }
        })
        .catch(() => {});
    }
    const unsub = onCasesStoreChange(() => setStoreRevision((n) => n + 1));
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const bumpStoreRevision = React.useCallback(() => {
    setStoreRevision((n) => n + 1);
  }, []);

  const personalCases = React.useMemo(() => {
    void storeRevision;
    return loadPersonalCases();
  }, [storeRevision]);

  const divinationRecords = React.useMemo(() => {
    void storeRevision;
    return loadDivinationRecords();
  }, [storeRevision]);

  const compatibilityRecords = React.useMemo(() => {
    void storeRevision;
    return loadCompatibilityRecords();
  }, [storeRevision]);

  return {
    storeRevision,
    setStoreRevision,
    bumpStoreRevision,
    personalCases,
    divinationRecords,
    compatibilityRecords,
  };
}
