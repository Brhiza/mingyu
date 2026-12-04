import type { AlmanacPreset } from '../components/divination/DivinationFormPanel';
import * as React from 'react';
import {
  createBirthPlaceModal,
  useWorkspaceModalSnapshot,
} from '../contexts/WorkspaceModalContext';
import { deferCaseEditorActivation, setActiveCaseId, type PersonalCase } from '../../web/workspace/cases-store';
import type { PersonFormSaveChoices, PersonFormWorkspaceHandle, PersonRole } from '../components/person/person-form-helpers';
import { useModalBackDismiss } from './useModalBackDismiss';
import { usePwaStatus } from './usePwaStatus';
import { promptNativeInstall } from '../../lib/pwa';
import type { CaseFillTarget } from '../components/CasesDrawer';
import type { CustomOracleRestorePayload } from '../components/divination/CustomOraclePanel';
import type { SettingsPageId } from '../components/SettingsModal';

export function useWorkspaceDialogs() {
  const sharedPlaceModal = React.useMemo(() => createBirthPlaceModal(), []);

  const [drawerTab, setDrawerTab] = React.useState<'cases' | null>(null);
  const [drawerFillTarget, setDrawerFillTarget] = React.useState<CaseFillTarget | null>(null);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const settingsCloseRef = React.useRef<(() => void) | null>(null);
  const closeSettings = () => {
    if (settingsCloseRef.current) settingsCloseRef.current();
    else setSettingsOpen(false);
  };
  const [settingsInitialTab, setSettingsInitialTab] = React.useState<SettingsPageId>('general');
  const openSettings = React.useCallback((tab: SettingsPageId = 'general') => {
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  }, []);
  const [installGuideOpen, setInstallGuideOpen] = React.useState(false);
  const [caseEditorState, setCaseEditorState] = React.useState<{
    open: boolean;
    editingCase: PersonalCase | null;
  }>({ open: false, editingCase: null });
  React.useLayoutEffect(() => {
    if (caseEditorState.open) return deferCaseEditorActivation();
  }, [caseEditorState.open]);
  const pwa = usePwaStatus();
  const handleInstallPwa = React.useCallback(async () => {
    if (pwa.isStandalone) return;
    if (pwa.canNativeInstall) {
      const outcome = await promptNativeInstall();
      if (outcome === 'unavailable') {
        setInstallGuideOpen(true);
      }
      return;
    }
    setInstallGuideOpen(true);
  }, [pwa.canNativeInstall, pwa.isStandalone]);
  const closeCasesDrawer = () => {
    setDrawerTab(null);
    setDrawerFillTarget(null);
  };
  const closeCaseEditor = () => setCaseEditorState({ open: false, editingCase: null });
  const portalModals = useWorkspaceModalSnapshot();
  const portalModalOpen = Boolean(portalModals.place || portalModals.inspiration || portalModals.term || portalModals.detail);
  const reactModalLayers = [
    ...(drawerTab === 'cases' ? [{ id: 'cases', dismiss: closeCasesDrawer }] : []),
    ...(caseEditorState.open ? [{ id: 'case-editor', dismiss: closeCaseEditor }] : []),
    ...(settingsOpen ? [{ id: 'settings', dismiss: closeSettings }] : []),
    ...(installGuideOpen ? [{ id: 'install-guide', dismiss: () => setInstallGuideOpen(false) }] : []),
  ];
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
    window.addEventListener('mingyu:navigate-connect', handleNavConnect);
    window.addEventListener('mingyu:open-case-picker', handleOpenCasePicker);
    return () => {
      window.removeEventListener('mingyu:navigate-connect', handleNavConnect);
      window.removeEventListener('mingyu:open-case-picker', handleOpenCasePicker);
    };
  }, [openSettings]);

  const handleFillCase: (record: PersonalCase) => void = (record) => {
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
  };

  return {
    handleFillCase, closeCasesDrawer, closeCaseEditor, closeSettings, settingsCloseRef,
    portalModalOpen, hasOpenWorkspaceModal: portalModalOpen || reactModalLayers.length > 0,
    personWorkspaceRef, setDrawerTab, setDrawerFillTarget, setChartError, setPartnerSeed,
    consumeModalBackPopState, parkModalHistoryGuard, timeReverseContext, setCustomOracleRestorePayload, partnerSeed,
    setCaseEditorState, pwa, handleInstallPwa, openSettings, rangeScanContext, sharedPlaceModal,
    personFormReady, chartError, setSettingsOpen, setTimeReverseContext, setRangeScanContext,
    setPersonFormReady, divinationLatestPayloadRef, customOracleRestorePayload, almanacPreset, setAlmanacPreset,
    drawerTab, drawerFillTarget, caseEditorState, settingsOpen, settingsInitialTab, installGuideOpen,
    setInstallGuideOpen,
  };
}
