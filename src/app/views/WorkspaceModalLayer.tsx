import * as React from 'react';
import { toast } from '../../components/ui/toast';
import { saveGlobalRules } from '../../web/web-settings';
import { ChunkErrorBoundary } from '../components/WorkspaceSkeleton';
import { useWorkspaceShell } from '../contexts/WorkspaceContext';
import { useWorkspaceModals } from '../contexts/WorkspaceModalContext';
import { saveWorkspacePreferences } from '../workspace-catalog';

const LazyPortalModalsHost = React.lazy(() =>
  import('../components/PortalModalsHost').then((m) => ({ default: m.PortalModalsHost })),
);

function PortalModalsGate() {
  const modals = useWorkspaceModals();
  const hasPortalHost = React.useSyncExternalStore(
    modals.subscribe,
    () => {
      const snapshot = modals.getSnapshot();
      return Boolean(snapshot.place || snapshot.inspiration || snapshot.term);
    },
    () => false,
  );
  if (!hasPortalHost) return null;
  return (
    <ChunkErrorBoundary resetKey="portal-modals" modal onReset={() => modals.closeAll()}>
      <React.Suspense fallback={null}>
        <LazyPortalModalsHost />
      </React.Suspense>
    </ChunkErrorBoundary>
  );
}

const CaseEditorModal = React.lazy(() =>
  import('../components/CaseEditorModal').then((m) => ({ default: m.CaseEditorModal })),
);
const SettingsModal = React.lazy(() =>
  import('../components/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);

function LazyModal({ open, id, onClose, children }: {
  open: boolean;
  id: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return <ChunkErrorBoundary resetKey={id} modal onReset={onClose}>
    <React.Suspense fallback={null}>{children}</React.Suspense>
  </ChunkErrorBoundary>;
}

export const WorkspaceModalLayer = React.memo(function WorkspaceModalLayer() {
  const { appearance, route, dialogs, selection, navigation } = useWorkspaceShell();
  const { preferences, setPreferences } = appearance;
  const { setCurrentDivinationMethod, setPreferredPersonalChartTab } = route;
  const { closeCaseEditor, closeSettings, settingsCloseRef, parkModalHistoryGuard, handleInstallPwa, sharedPlaceModal, setSettingsOpen, caseEditorState, settingsOpen, settingsInitialTab } = dialogs;
  const { handleCaseSaved } = selection;
  const { navigateToRoute } = navigation;
  return (
    <>
      <LazyModal open={caseEditorState.open} id="case-editor" onClose={closeCaseEditor}>
        <CaseEditorModal open={caseEditorState.open} editingCase={caseEditorState.editingCase}
          birthPlaceModal={sharedPlaceModal} onClose={closeCaseEditor} onSaved={handleCaseSaved} />
      </LazyModal>
      <LazyModal open={settingsOpen} id="settings" onClose={closeSettings}>
        <SettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} closeHandlerRef={settingsCloseRef}
          initialTab={settingsInitialTab} preferences={preferences} birthPlaceModal={sharedPlaceModal}
          onSaveAll={(nextPrefs, nextRules) => {
            const savedPrefs = saveWorkspacePreferences(nextPrefs);
            try {
              saveGlobalRules(nextRules);
            } catch (error) {
              toast.error(error instanceof Error ? error.message : '全局规则未能写入浏览器，请检查存储空间。');
            }
            setPreferences(savedPrefs);
            setPreferredPersonalChartTab(savedPrefs.defaultChartFeature);
            setCurrentDivinationMethod(savedPrefs.defaultDivinationFeature);
          }}
          onOpenAiConnect={() => {
            parkModalHistoryGuard();
            navigateToRoute('connect', { domain: 'connect' });
          }}
          onInstallPwa={handleInstallPwa} />
      </LazyModal>
      <PortalModalsGate />
    </>
  );
});
