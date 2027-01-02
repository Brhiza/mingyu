import * as React from 'react';
import { useWorkspaceResult, useWorkspaceShell } from '../contexts/WorkspaceContext';

const ChartInputView = React.lazy(() => import('./ChartInputView'));
const DivinationInputView = React.lazy(() => import('./DivinationInputView'));
const UtilitiesView = React.lazy(() => import('./UtilitiesView'));
const TimeReversePage = React.lazy(() =>
  import('../components/TimeReversePage').then((m) => ({ default: m.TimeReversePage })),
);

export const WorkspaceInputRoutes = React.memo(function WorkspaceInputRoutes() {
  const { route, casesStore, dialogs, selection, navigation, browser, execution } = useWorkspaceShell();
  const { resultState } = useWorkspaceResult();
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
});
