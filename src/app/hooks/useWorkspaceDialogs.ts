import type { AlmanacPreset } from '../components/divination/DivinationFormPanel';
import * as React from 'react';
import { NAVIGATE_CONNECT_EVENT, OPEN_CASE_PICKER_EVENT } from '../workspace-events';
import {
  createBirthPlaceModal,
  useWorkspaceModals,
} from '../contexts/WorkspaceModalContext';
import { setActiveCaseId, type PersonalCase } from '../../web/workspace/cases-store';
import type { PersonFormSaveChoices, PersonFormWorkspaceHandle, PersonRole } from '../components/person/person-form-helpers';
import { useModalBackDismiss } from './useModalBackDismiss';
import { usePwaStatus } from './usePwaStatus';
import { promptNativeInstall } from '../../lib/pwa';
import type { CaseFillTarget } from '../components/CasesDrawer';
import type { CustomOracleRestorePayload } from '../components/divination/CustomOraclePanel';
import type { SettingsPageId } from '../components/SettingsModal';

export function useWorkspaceDialogs() {
  const sharedPlaceModal = React.useMemo(() => createBirthPlaceModal(), []);

  const modals = useWorkspaceModals();
  const [drawerTab, setDrawerTab] = React.useState<'cases' | null>(null);
  const [drawerFillTarget, setDrawerFillTarget] = React.useState<CaseFillTarget | null>(null);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const settingsCloseRef = React.useRef<(() => void) | null>(null);
  const closeSettings = React.useCallback(() => {
    if (settingsCloseRef.current) settingsCloseRef.current();
    else setSettingsOpen(false);
  }, []);
  const [settingsInitialTab, setSettingsInitialTab] = React.useState<SettingsPageId>('general');
  const openSettings = React.useCallback((tab: SettingsPageId = 'general') => {
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  }, []);
  const [caseEditorState, setCaseEditorState] = React.useState<{
    open: boolean;
    editingCase: PersonalCase | null;
  }>({ open: false, editingCase: null });
  const pwa = usePwaStatus();
  const handleInstallPwa: (() => void) | undefined = pwa.canNativeInstall && !pwa.isStandalone ? promptNativeInstall : undefined;
  const closeCasesDrawer = React.useCallback(() => {
    setDrawerTab(null);
    setDrawerFillTarget(null);
  }, []);
  const closeCaseEditor = React.useCallback(() => setCaseEditorState({ open: false, editingCase: null }), []);
  const isPortalModalOpen = React.useCallback(() => {
    const { place, inspiration, term, detail } = modals.getSnapshot();
    const hasDetail = Array.isArray(detail) ? detail.length > 0 : Boolean(detail);
    return Boolean(place || inspiration || term || hasDetail);
  }, [modals]);
  const reactModalLayers = React.useMemo(() => [
    ...(drawerTab === 'cases' ? [{ id: 'cases', dismiss: closeCasesDrawer }] : []),
    ...(caseEditorState.open ? [{ id: 'case-editor', dismiss: closeCaseEditor }] : []),
    ...(settingsOpen ? [{ id: 'settings', dismiss: closeSettings }] : []),
  ], [drawerTab, caseEditorState.open, settingsOpen, closeCasesDrawer, closeCaseEditor, closeSettings]);
  const { consumePopState: consumeModalBackPopState, parkGuard: parkModalHistoryGuard } =
    useModalBackDismiss(reactModalLayers);
  const [chartError, setChartError] = React.useState<string | null>(null);
  const [personFormReady, setPersonFormReady] = React.useState(false);
  const [partnerSeed, setPartnerSeed] = React.useState<Partial<PersonalCase> | undefined>(undefined);
  const [timeReverseContext, setTimeReverseContext] = React.useState<{
    person: PersonalCase;
    role: PersonRole;
    compatibilitySaveChoices?: PersonFormSaveChoices;
  } | null>(null);
  const [rangeScanContext, setRangeScanContext] = React.useState<{
    person: PersonalCase;
    method: 'astrolabe-range' | 'qizheng-range';
  } | null>(null);

  const personWorkspaceRef = React.useRef<PersonFormWorkspaceHandle | null>(null);
  const divinationLatestPayloadRef = React.useRef<Record<string, unknown>>({});
  const [customOracleRestorePayload, setCustomOracleRestorePayload] =
    React.useState<CustomOracleRestorePayload | null>(null);
  const [almanacPreset, setAlmanacPreset] = React.useState<AlmanacPreset | null>(null);

  React.useEffect(() => {
    const handleNavConnect = () => {
      openSettings('ai');
    };
    const handleOpenCasePicker = (ev: Event) => {
      const custom = ev as CustomEvent<CaseFillTarget | undefined>;
      setDrawerFillTarget(custom.detail ?? null);
      setDrawerTab('cases');
    };
    window.addEventListener(NAVIGATE_CONNECT_EVENT, handleNavConnect);
    window.addEventListener(OPEN_CASE_PICKER_EVENT, handleOpenCasePicker);
    return () => {
      window.removeEventListener(NAVIGATE_CONNECT_EVENT, handleNavConnect);
      window.removeEventListener(OPEN_CASE_PICKER_EVENT, handleOpenCasePicker);
    };
  }, [openSettings]);

  const handleFillCase: (record: PersonalCase) => void = React.useCallback((record) => {
    try {
      if (drawerFillTarget) {
        drawerFillTarget.applyCase(record, false);
      } else if (personWorkspaceRef.current) {
        const selected = setActiveCaseId(record.id);
        personWorkspaceRef.current.selfCard?.setPerson(selected);
      }
    } catch {
      return;
    }
    closeCasesDrawer();
  }, [drawerFillTarget, closeCasesDrawer]);

  const hasOpenWorkspaceModal = reactModalLayers.length > 0;
  return React.useMemo(() => ({
    handleFillCase, closeCasesDrawer, closeCaseEditor, closeSettings, settingsCloseRef,
    isPortalModalOpen, hasOpenWorkspaceModal,
    personWorkspaceRef, setDrawerTab, setDrawerFillTarget, setChartError, setPartnerSeed,
    consumeModalBackPopState, parkModalHistoryGuard, timeReverseContext, setCustomOracleRestorePayload, partnerSeed,
    setCaseEditorState, pwa, handleInstallPwa, openSettings, rangeScanContext, sharedPlaceModal,
    personFormReady, chartError, setSettingsOpen, setTimeReverseContext, setRangeScanContext,
    setPersonFormReady, divinationLatestPayloadRef, customOracleRestorePayload, almanacPreset, setAlmanacPreset,
    drawerTab, drawerFillTarget, caseEditorState, settingsOpen, settingsInitialTab,
  }), [
    handleFillCase, closeCasesDrawer, closeCaseEditor, closeSettings,
    isPortalModalOpen, hasOpenWorkspaceModal,
    consumeModalBackPopState, parkModalHistoryGuard, timeReverseContext, partnerSeed,
    pwa, handleInstallPwa, openSettings, rangeScanContext, sharedPlaceModal,
    personFormReady, chartError, customOracleRestorePayload, almanacPreset,
    drawerTab, drawerFillTarget, caseEditorState, settingsOpen, settingsInitialTab,
  ]);
}
