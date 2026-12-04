import * as React from 'react';
import { toast } from '../../components/ui/toast';
import { saveGlobalRules } from '../../web/web-settings';
import { PortalModalsHost } from '../components/PortalModalsHost';
import { ChunkErrorBoundary } from '../components/WorkspaceSkeleton';
import { saveWorkspacePreferences } from '../workspace-catalog';

import type { useWorkspacePreferences } from '../hooks/useWorkspacePreferences';
import type { useWorkspaceRouteState } from '../hooks/useWorkspaceRouteState';
import type { useWorkspaceDialogs } from '../hooks/useWorkspaceDialogs';
import type { useWorkspaceCaseSelection } from '../hooks/useWorkspaceCaseSelection';
import type { useWorkspaceNavigation } from '../hooks/useWorkspaceNavigation';

const CaseEditorModal = React.lazy(() =>
  import('../components/CaseEditorModal').then((m) => ({ default: m.CaseEditorModal })),
);
const SettingsModal = React.lazy(() =>
  import('../components/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const PwaInstallGuideDialog = React.lazy(() =>
  import('../components/PwaInstallGuideDialog').then((m) => ({ default: m.PwaInstallGuideDialog })),
);

interface WorkspaceModalLayerProps {
  appearance: Pick<ReturnType<typeof useWorkspacePreferences>,
    'preferences' | 'setPreferences'
  >;
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    'setCurrentDivinationMethod' | 'setPreferredPersonalChartTab'
  >;
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>,
    'closeCaseEditor' | 'closeSettings' | 'settingsCloseRef' | 'portalModalOpen' | 'parkModalHistoryGuard' | 'pwa' | 'handleInstallPwa' | 'sharedPlaceModal' | 'setSettingsOpen' | 'caseEditorState' | 'settingsOpen' | 'settingsInitialTab' | 'installGuideOpen' | 'setInstallGuideOpen'
  >;
  selection: Pick<ReturnType<typeof useWorkspaceCaseSelection>,
    'handleCaseSaved'
  >;
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    'navigateToRoute'
  >;
}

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

export function WorkspaceModalLayer({
  appearance, route, dialogs, selection, navigation,
}: WorkspaceModalLayerProps) {
  const { preferences, setPreferences } = appearance;
  const { setCurrentDivinationMethod, setPreferredPersonalChartTab } = route;
  const { closeCaseEditor, closeSettings, settingsCloseRef, portalModalOpen, parkModalHistoryGuard, pwa, handleInstallPwa, sharedPlaceModal, setSettingsOpen, caseEditorState, settingsOpen, settingsInitialTab, installGuideOpen, setInstallGuideOpen } = dialogs;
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
          onInstallPwa={() => void handleInstallPwa()} />
      </LazyModal>
      <LazyModal open={installGuideOpen} id="install-guide" onClose={() => setInstallGuideOpen(false)}>
        <PwaInstallGuideDialog open={installGuideOpen} onOpenChange={setInstallGuideOpen} platform={pwa.installPlatform} />
      </LazyModal>
      {portalModalOpen && <PortalModalsHost />}
    </>
  );
}
