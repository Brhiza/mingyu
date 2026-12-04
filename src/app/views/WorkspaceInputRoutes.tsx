import * as React from 'react';
import type { useWorkspaceRouteState } from '../hooks/useWorkspaceRouteState';
import type { useCasesStore } from '../hooks/useCasesStore';
import type { useWorkspaceDialogs } from '../hooks/useWorkspaceDialogs';
import type { useWorkspaceResultState } from '../hooks/useWorkspaceResultState';
import type { useWorkspaceCaseSelection } from '../hooks/useWorkspaceCaseSelection';
import type { useWorkspaceNavigation } from '../hooks/useWorkspaceNavigation';
import type { useWorkspaceBrowserNavigation } from '../hooks/useWorkspaceBrowserNavigation';
import type { useWorkspaceExecution } from '../hooks/useWorkspaceExecution';

const ChartInputView = React.lazy(() => import('./ChartInputView'));
const DivinationInputView = React.lazy(() => import('./DivinationInputView'));
const UtilitiesView = React.lazy(() => import('./UtilitiesView'));
const TimeReversePage = React.lazy(() =>
  import('../components/TimeReversePage').then((m) => ({ default: m.TimeReversePage })),
);

export interface WorkspaceInputRoutesProps {
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    'activeRoute' | 'preferredPersonalChartTab' | 'currentUtilityMainTab' | 'currentNameCharSubTab'
    | 'compatibilityMethod' | 'isCompatibilityMode' | 'isRangeMode' | 'activeMethod'
    | 'compatRelationship' | 'setCompatRelationship' | 'compatibilityEditSelf' | 'activeDivId'
    | 'activeDivMethod' | 'currentAlmanacSubTab'
  >;
  casesStore: Pick<ReturnType<typeof useCasesStore>,
    'personalCases'
  >;
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>,
    'openSettings' | 'partnerSeed' | 'rangeScanContext' | 'sharedPlaceModal'
    | 'personWorkspaceRef' | 'personFormReady' | 'chartError' | 'setSettingsOpen'
    | 'setDrawerFillTarget' | 'setDrawerTab' | 'setPartnerSeed' | 'setPersonFormReady'
    | 'timeReverseContext' | 'divinationLatestPayloadRef' | 'customOracleRestorePayload' | 'almanacPreset'
    | 'setAlmanacPreset'
  >;
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>,
    'resultOpenGeneration'
  >;
  selection: Pick<ReturnType<typeof useWorkspaceCaseSelection>,
    'sortedCases' | 'seededPerson'
  >;
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    'navigateToRoute' | 'selectDivinationMethod' | 'navigateToUtilities'
  >;
  browser: Pick<ReturnType<typeof useWorkspaceBrowserNavigation>,
    'handleMobileBack'
  >;
  execution: Pick<ReturnType<typeof useWorkspaceExecution>,
    'handleRangeScanComplete' | 'handleOpenTimeReverse' | 'timeReverseTarget' | 'handleOpenRangeScan'
    | 'handleOpenZhouyiResult' | 'openChartForCase' | 'handleChartSubmit' | 'handleApplyShichenFromReverse'
    | 'executeDivination' | 'pendingDivinationQuestionRef'
  >;
}

export function WorkspaceInputRoutes({ route, casesStore, dialogs, resultState, selection, navigation, browser, execution }: WorkspaceInputRoutesProps) {
  const {
    activeRoute, preferredPersonalChartTab, currentUtilityMainTab, currentNameCharSubTab,
    compatibilityMethod, isCompatibilityMode, isRangeMode, activeMethod,
    compatRelationship, setCompatRelationship, compatibilityEditSelf, activeDivId,
    activeDivMethod, currentAlmanacSubTab,
  } = route;
  const { personalCases } = casesStore;
  const {
    openSettings, partnerSeed, rangeScanContext, sharedPlaceModal,
    personWorkspaceRef, personFormReady, chartError, setSettingsOpen,
    setDrawerFillTarget, setDrawerTab, setPartnerSeed, setPersonFormReady,
    timeReverseContext, divinationLatestPayloadRef, customOracleRestorePayload, almanacPreset,
    setAlmanacPreset,
  } = dialogs;
  const { resultOpenGeneration } = resultState;
  const { sortedCases, seededPerson } = selection;
  const { navigateToRoute, selectDivinationMethod, navigateToUtilities } = navigation;
  const { handleMobileBack } = browser;
  const {
    handleRangeScanComplete, handleOpenTimeReverse, timeReverseTarget, handleOpenRangeScan,
    handleOpenZhouyiResult, openChartForCase, handleChartSubmit, handleApplyShichenFromReverse,
    executeDivination, pendingDivinationQuestionRef,
  } = execution;
  const openChartInput = (compatibility: boolean) => navigateToRoute('chart-input', {
    featureId: compatibility ? 'compatibility' : preferredPersonalChartTab,
    method: compatibility ? compatibilityMethod : preferredPersonalChartTab,
    domain: 'personal-chart',
  });
  switch (activeRoute) {
    case 'chart-input':
      return <ChartInputView {...{
        isCompatibilityMode, isRangeMode, activeMethod, preferredPersonalChartTab, compatRelationship, partnerSeed,
        rangeScanContext, sharedPlaceModal, personWorkspaceRef, personFormReady, chartError,
      }}
        onCompatRelationshipChange={(value) => {
          if (value !== compatRelationship) resultOpenGeneration.invalidate();
          setCompatRelationship(value);
        }}
        seededPerson={isCompatibilityMode ? compatibilityEditSelf ?? seededPerson : seededPerson}
        personalCases={sortedCases} compatibilitySaveChoices={timeReverseContext?.compatibilitySaveChoices}
        onOpenCaseChart={openChartForCase}
        onSelectSingleMode={() => openChartInput(false)} onSelectCompatMode={() => openChartInput(true)}
        onBackFromRange={() => openChartInput(false)} onOpenSettings={() => setSettingsOpen(true)}
        onRangeScanComplete={handleRangeScanComplete}
        onRequestCasePicker={(role, applyCase) => {
          if (!isCompatibilityMode) {
            navigateToRoute('cases', { domain: 'cases' });
          } else {
            setDrawerFillTarget({ role, applyCase });
            setDrawerTab('cases');
          }
        }}
        onOpenTimeReverse={handleOpenTimeReverse} onOpenRangeScan={handleOpenRangeScan}
        onPartnerSeedChange={setPartnerSeed} onPersonFormReady={() => setPersonFormReady(true)}
        onSubmit={() => void handleChartSubmit()} />;
    case 'time-reverse':
      return <TimeReversePage key={JSON.stringify([timeReverseTarget.role, timeReverseTarget.binding])}
        initialPerson={timeReverseTarget.person} role={timeReverseTarget.role} birthPlaceModal={sharedPlaceModal}
        onBackToChartInput={() => openChartInput(isCompatibilityMode)}
        onApplyShichen={handleApplyShichenFromReverse} />;
    case 'divination-input':
      return <DivinationInputView {...{ activeDivId, activeDivMethod, divinationLatestPayloadRef, customOracleRestorePayload }}
        pendingQuestionRef={pendingDivinationQuestionRef} onNavigateHome={handleMobileBack}
        onOpenConnect={() => openSettings('ai')} onSelectMethod={selectDivinationMethod}
        onExecuteDivination={(method, payload) => void executeDivination(method, payload)} />;
    case 'utilities':
      return <UtilitiesView {...{
        currentUtilityMainTab, currentAlmanacSubTab, currentNameCharSubTab, personalCases, almanacPreset, divinationLatestPayloadRef,
      }}
        onNavigateHome={handleMobileBack} onNavigateToUtilities={navigateToUtilities}
        onOpenAlmanacPreset={(topic, participants) => {
          setAlmanacPreset({ topic, participants, nonce: Date.now() });
          navigateToUtilities('almanac');
        }}
        onExecuteDivination={executeDivination} onOpenZhouyiResult={handleOpenZhouyiResult} />;
    default:
      return null;
  }
}
