import * as React from 'react';
import { toast } from '../../components/ui/toast';
import { type AsyncGenerationToken } from '../../lib/async-generation';
import { createClientId } from '../../lib/client-id';
import { retryableModule } from '../../lib/retryable-module';
import { type PersonalCase } from '../../web/workspace/cases-store';
import { isPersonalChartMethod } from '../../web/workspace/chart-tabs';
import type { ResultPageController, ResultPageOptions, ResultPublicationContext, ResultViewState } from '../components/result/result-state';
import type { ResultSession } from '../components/result/useResultCalculation';
import type { WorkspacePreferences } from '../workspace-catalog';
import { parseWorkspaceLocation, type ParsedWorkspaceLocation } from '../workspace-router';
import type { useWorkspaceDialogs } from './useWorkspaceDialogs';
import type { useWorkspaceNavigation } from './useWorkspaceNavigation';
import type { ReopenResultForCase, useWorkspaceResultState } from './useWorkspaceResultState';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import {
  createWorkspaceResultCallbacks,
  executeOpenWorkspaceResult,
  executeRestoreResultFromLocation,
  type ResultActionsModule,
} from './workspace-result-coordinator';
import { type PendingCaseOpen } from './workspace-result-guards';

const resultWorkbenchModule = retryableModule(() =>
  import('../components/result/ResultWorkbench').then(({ ResultWorkbench }) => ({ default: ResultWorkbench })),
);
const ResultWorkbench = React.lazy(() => resultWorkbenchModule.load());

export function useWorkspaceResults(
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>,
    | 'resultOpenGeneration'
    | 'resultControllerRef'
    | 'setResultControllerReady'
    | 'lastResultContextRef'
    | 'activeResultMetaRef'
    | 'reopenPersonalCaseRef'
    | 'setMobileResultAssistantOpen'
  >,
  preferences: WorkspacePreferences,
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    | 'setCompatibilityMethod'
    | 'setPreferredPersonalChartTab'
    | 'setCompatibilityEditSelf'
    | 'setCompatRelationship'
    | 'activeDomainHint'
    | 'setCurrentDivinationMethod'
    | 'setActiveMethod'
    | 'activeRoute'
    | 'activeMethod'
    | 'initialLocation'
  >,
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    'navigateToRoute' | 'navigateToUtilities'
  >,
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>,
    'setPartnerSeed' | 'openSettings'
  >,
  seedPersonalForm?: (person: PersonalCase | null) => void,
) {
  const {
    resultOpenGeneration, resultControllerRef, setResultControllerReady,
    lastResultContextRef, activeResultMetaRef, reopenPersonalCaseRef,
  } = resultState;
  const { setCompatibilityMethod, setPreferredPersonalChartTab, activeRoute, initialLocation } = route;
  const { navigateToRoute } = navigation;

  const resultActionsRef = React.useRef<ResultActionsModule | null>(null);
  const didInitialRouteSyncRef = React.useRef(false);
  const callbacksRef = React.useRef<ResultPageOptions>({ onBackToForm: () => {} });
  const [workbenchEnabled, setWorkbenchEnabled] = React.useState(activeRoute === 'result');
  const [resultMainClassName, setResultMainClassName] = React.useState('');
  const controllerWaiter = React.useRef<{
    promise: Promise<ResultPageController | null>;
    resolve: (controller: ResultPageController | null) => void;
  } | null>(null);
  const pendingCaseOpen = React.useRef<PendingCaseOpen | null>(null);

  React.useEffect(() => {
    if (activeRoute === 'result') setWorkbenchEnabled(true);
  }, [activeRoute]);

  const resolveController = React.useCallback((controller: ResultPageController | null) => {
    const pending = controllerWaiter.current;
    controllerWaiter.current = null;
    pending?.resolve(controller);
  }, []);

  const resetResultWorkbench = React.useCallback(() => {
    resultControllerRef.current = null;
    setResultControllerReady(false);
    resolveController(null);
    setWorkbenchEnabled(false);
  }, [resolveController, resultControllerRef, setResultControllerReady]);

  const retryResultWorkbench = React.useCallback(() => {
    if (activeRoute === 'result') setWorkbenchEnabled(true);
    else setWorkbenchEnabled(false);
  }, [activeRoute]);

  const handleControllerReady = React.useCallback((controller: ResultPageController | null) => {
    resultControllerRef.current = controller;
    setResultControllerReady(Boolean(controller));
    if (controller) resolveController(controller);
  }, [resolveController, resultControllerRef, setResultControllerReady]);

  const ensureResultController = React.useCallback(() => {
    if (resultControllerRef.current) return Promise.resolve(resultControllerRef.current);
    setWorkbenchEnabled(true);
    if (controllerWaiter.current) return controllerWaiter.current.promise;
    let resolve!: (controller: ResultPageController | null) => void;
    const promise = new Promise<ResultPageController | null>((complete) => { resolve = complete; });
    controllerWaiter.current = { promise, resolve };
    return promise;
  }, [resultControllerRef]);

  React.useLayoutEffect(() => () => {
    didInitialRouteSyncRef.current = false;
    resultOpenGeneration.invalidate();
    resultActionsRef.current = null;
    resultControllerRef.current = null;
    pendingCaseOpen.current = null;
    resolveController(null);
  }, [resultControllerRef, resultOpenGeneration]);

  const showResultOpenFailure = React.useCallback(() => {
    toast.error('盘面加载失败，请稍后重试。');
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/result')) {
      navigateToRoute('home', { domain: 'home', historyMode: 'replace' });
    }
  }, [navigateToRoute]);

  const openResult = React.useCallback(
    (
      ctx: ResultPublicationContext,
      commit?: () => void,
      expectedGeneration?: AsyncGenerationToken,
      commitOnResult = false,
    ) => executeOpenWorkspaceResult(
      {
        resultOpenGeneration,
        lastResultContextRef,
        activeResultMetaRef,
        pendingCaseOpenRef: pendingCaseOpen,
        loadResultActions: () => resultActionsRef.current ?? import('./useWorkspaceResultActions'),
        setResultActions: (actions) => { resultActionsRef.current = actions; },
        ensureResultController,
        showResultOpenFailure,
      },
      ctx, commit, expectedGeneration, commitOnResult,
    ),
    [activeResultMetaRef, ensureResultController, lastResultContextRef, resultOpenGeneration, showResultOpenFailure],
  );

  React.useLayoutEffect(() => {
    const reopen: ReopenResultForCase = async (person, onOpened) => {
      const meta = activeResultMetaRef.current;
      const method = route.activeMethod;
      if (activeRoute !== 'result' || meta.mode !== 'personal' || meta.recordId || !isPersonalChartMethod(method)) {
        return;
      }
      const generation = resultOpenGeneration.begin();
      await openResult({ mode: 'personal', activeMethod: method, person }, () => {
        activeResultMetaRef.current = {
          ...meta,
          caseId: person.isTemporary || person.id === 'temporary' ? undefined : person.id,
        };
        if (!activeResultMetaRef.current.caseId) {
          window.history.replaceState({ ...window.history.state, mingyuResultEntryId: createClientId() }, '');
        }
        onOpened?.();
      }, generation, true);
      return generation;
    };
    reopenPersonalCaseRef.current = reopen;
    return () => { reopenPersonalCaseRef.current = null; };
  }, [activeResultMetaRef, activeRoute, openResult, reopenPersonalCaseRef, resultOpenGeneration, route.activeMethod]);

  const restoreResultFromLocation = React.useCallback(
    (parsed: ParsedWorkspaceLocation, viewState?: ResultViewState, refreshCompatibility = false) =>
      executeRestoreResultFromLocation(
        {
          resultOpenGeneration,
          activeResultMetaRef,
          setCompatibilityMethod,
          setPreferredPersonalChartTab,
          openResult,
          navigateToRoute,
          showResultOpenFailure,
        },
        parsed, viewState, refreshCompatibility,
      ),
    [activeResultMetaRef, navigateToRoute, openResult, resultOpenGeneration, setCompatibilityMethod, setPreferredPersonalChartTab, showResultOpenFailure],
  );

  const restoreCurrentResult = (method?: ResultPublicationContext['activeMethod'], viewState?: ResultViewState) => {
    const { pathname, search } = window.location;
    const parsed = parseWorkspaceLocation(pathname, search, preferences);
    return method === undefined
      ? restoreResultFromLocation(parsed)
      : restoreResultFromLocation({ ...parsed, method }, viewState, true);
  };

  callbacksRef.current = createWorkspaceResultCallbacks({
    route,
    resultState,
    navigation,
    dialogs,
    seedPersonalForm,
    getResultActions: () => resultActionsRef.current,
    getPendingCaseOpen: () => pendingCaseOpen.current,
    clearPendingCaseOpen: () => { pendingCaseOpen.current = null; },
    restoreCurrentResult,
  });

  React.useEffect(() => {
    if (!didInitialRouteSyncRef.current) {
      didInitialRouteSyncRef.current = true;
      if (typeof window !== 'undefined') {
        const currentUrl = window.location.pathname + window.location.search;
        if (currentUrl !== initialLocation.canonicalPath) {
          window.history.replaceState(window.history.state, '', initialLocation.canonicalPath);
        }
      }
      if (initialLocation.route === 'result') {
        void restoreResultFromLocation(initialLocation);
      }
    }
  }, [initialLocation, restoreResultFromLocation]);

  const handleBackFromResult = React.useCallback(
    ({ state, controller }: ResultSession) =>
      callbacksRef.current.onBackToForm(state.activeMethod, state.mode, controller.getResultViewState()),
    [callbacksRef],
  );
  const handleSwitchPersonFromResult = React.useCallback(
    () => callbacksRef.current.onOpenSwitchPerson?.(),
    [callbacksRef],
  );
  const { openSettings } = dialogs;
  const handleConfigureAiFromResult = React.useCallback(
    () => openSettings('ai'),
    [openSettings],
  );
  const active = activeRoute === 'result';
  const resultWorkbenchElement = React.useMemo(
    () => (workbenchEnabled ? React.createElement(ResultWorkbench, {
      callbacksRef, active, hidden: !active, onControllerReady: handleControllerReady, onMainClassNameChange: setResultMainClassName,
      onBack: handleBackFromResult,
      onSwitchPerson: handleSwitchPersonFromResult,
      onConfigureAi: handleConfigureAiFromResult,
    }) : null),
    [workbenchEnabled, callbacksRef, active, handleControllerReady, setResultMainClassName, handleBackFromResult, handleSwitchPersonFromResult, handleConfigureAiFromResult],
  );

  return {
    restoreResultFromLocation,
    callbacksRef,
    openResult,
    resultWorkbenchElement,
    resultMainClassName,
    resetResultWorkbench,
    retryResultWorkbench,
  };
}
