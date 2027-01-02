import * as React from 'react';
import { createClientId } from '../../lib/client-id';
import { type Method } from '../../method-meta';
import type { FortuneScope } from '../../systems/fortune/types';
import { getActiveCaseId } from '../../web/workspace/cases-store';
import { isCompatibilityChartMethod, isPersonalChartMethod } from '../../web/workspace/chart-tabs';
import { createEmptyAgentSession } from '../../web/agent-empty-session';
import {
  type AlmanacSubTabId, type DivinationCenterMethod, type NameCharSubTabId, type TopDomainId,
  type UtilityMainTabId, type UtilityToolId, type WorkspaceRouteId,
} from '../workspace-catalog';
import {
  buildWorkspaceUrl, isStandaloneHomeMethod, isUtilityDestination, normalizeDivinationAlias, resolveUtilityLocation,
  type WorkspaceUrlBuildInput,
  type ResultMode,
} from '../workspace-router';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import type { useWorkspaceChat } from './useWorkspaceChat';
import type { useWorkspaceResultState } from './useWorkspaceResultState';
import type { useWorkspaceDialogs } from './useWorkspaceDialogs';
import type { useCasesStore } from './useCasesStore';

const routeDomains: Partial<Record<WorkspaceRouteId, TopDomainId>> = {
  home: 'home',
  fortune: 'fortune',
  chat: 'chat',
  connect: 'connect',
  utilities: 'utilities',
  'chart-input': 'personal-chart',
  'time-reverse': 'personal-chart',
};

interface NavBackSnapshot {
  route: WorkspaceRouteId;
  domain: TopDomainId;
  featureId: string;
  method: Method;
  fortuneScope: FortuneScope;
  utilityMainTab: UtilityMainTabId;
  almanacSubTab: AlmanacSubTabId;
  nameCharSubTab: NameCharSubTabId;
  chatSessionId: string;
}

interface WorkspaceNavigationEntry {
  id: string;
  backStack: NavBackSnapshot[];
  chartMethod?: Method;
}

function readWorkspaceNavigationEntry(state: unknown): WorkspaceNavigationEntry | undefined {
  const entry = (state as { mingyuNavigation?: WorkspaceNavigationEntry } | null)?.mingyuNavigation;
  if (typeof entry?.id === 'string' && Array.isArray(entry.backStack)) return entry;
  return undefined;
}

export function readWorkspaceBackStack(state: unknown): NavBackSnapshot[] {
  return readWorkspaceNavigationEntry(state)?.backStack.slice() ?? [];
}

export function shouldClearCompatibilityEditSelf(
  prevRoute: WorkspaceRouteId,
  nextRoute: WorkspaceRouteId,
  nextFeatureId?: string,
): boolean {
  return (prevRoute === 'chart-input' || prevRoute === 'time-reverse') &&
    nextRoute !== 'time-reverse' && (nextRoute !== 'chart-input' || nextFeatureId !== 'compatibility');
}

type NavigationParams = Omit<WorkspaceUrlBuildInput, 'domainHint' | 'route'> & {
  domain?: TopDomainId; historyMode?: 'push' | 'replace' | 'none'; resetBackStack?: boolean; skipBackStack?: boolean;
};

function inferResultMode(method: Method, feature: string, domain: TopDomainId): ResultMode {
  if (feature === 'compatibility' || (isCompatibilityChartMethod(method) && !isPersonalChartMethod(method))) return 'compatibility';
  return isPersonalChartMethod(method) && domain !== 'utilities' && feature !== 'instant' ? 'personal' : 'divination';
}

function writeNavigationHistory(
  url: string, backStack: NavBackSnapshot[], replace: boolean, resetBackStack: boolean,
  chartMethod?: Method, anonymousResult = false,
) {
  const { history, location } = window;
  const entry = readWorkspaceNavigationEntry(history.state);
  const navigation = {
    id: (replace ? entry?.id : undefined) ?? createClientId(),
    backStack: backStack.slice(), ...(chartMethod && { chartMethod }),
  };
  if (location.pathname + location.search !== url || anonymousResult) {
    const prevState = replace && history.state && typeof history.state === 'object'
      ? history.state as Record<string, unknown>
      : undefined;
    const state = {
      ...(prevState && Object.hasOwn(prevState, '__mingyuModal') ? { __mingyuModal: prevState.__mingyuModal } : {}),
      ...(prevState && Object.hasOwn(prevState, '__mingyuModalBaseUrl') ? { __mingyuModalBaseUrl: prevState.__mingyuModalBaseUrl } : {}),
      mingyuNavigation: navigation,
      ...(anonymousResult ? { mingyuResultEntryId: createClientId() } : {}),
    };
    if (replace) history.replaceState(state, '', url);
    else history.pushState(state, '', url);
  } else if (!entry || entry.chartMethod !== chartMethod || resetBackStack) {
    history.replaceState({ ...history.state, mingyuNavigation: { ...navigation, id: entry?.id ?? navigation.id } }, '', url);
  }
}

export function useWorkspaceNavigation(
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    'activeRoute' | 'activeMethod' | 'activeFeatureId' | 'activeDomainHint' | 'fortuneScope'
    | 'currentUtilityMainTab' | 'currentAlmanacSubTab' | 'currentNameCharSubTab' | 'setCompatibilityEditSelf'
    | 'setActiveRoute' | 'setActiveFeatureId' | 'setActiveMethod' | 'setFortuneScope' | 'setCurrentUtilityMainTab'
    | 'setCurrentAlmanacSubTab' | 'setCurrentNameCharSubTab' | 'setActiveDomainHint' | 'setCurrentDivinationMethod'
    | 'compatibilityMethod' | 'setPreferredPersonalChartTab'>,
  chat: Pick<ReturnType<typeof useWorkspaceChat>,
    'activeAgentSessionId' | 'agentRunningRef' | 'agentSessionsRef' | 'setActiveAgentSessionId' | 'addAgentSession'>,
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>,
    'resultOpenGeneration' | 'resultControllerRef' | 'setMobileResultAssistantOpen' | 'activeResultMetaRef'>,
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>,
    'setDrawerTab' | 'setDrawerFillTarget' | 'setChartError' | 'setTimeReverseContext'>,
  casesStore: Pick<ReturnType<typeof useCasesStore>, 'setStoreRevision'>,
) {
  const {
    activeRoute, activeMethod, activeFeatureId, activeDomainHint, fortuneScope, currentUtilityMainTab,
    currentAlmanacSubTab, currentNameCharSubTab, setCompatibilityEditSelf, setActiveRoute,
    setActiveFeatureId, setActiveMethod, setFortuneScope, setCurrentUtilityMainTab,
    setCurrentAlmanacSubTab, setCurrentNameCharSubTab, setActiveDomainHint, setCurrentDivinationMethod,
    compatibilityMethod, setPreferredPersonalChartTab,
  } = route;
  const { activeAgentSessionId, agentRunningRef, agentSessionsRef, setActiveAgentSessionId, addAgentSession } = chat;
  const { resultOpenGeneration, resultControllerRef, setMobileResultAssistantOpen, activeResultMetaRef } = resultState;
  const { setDrawerTab, setDrawerFillTarget, setChartError, setTimeReverseContext } = dialogs;
  const { setStoreRevision } = casesStore;

  const [homeVisitRevision, setHomeVisitRevision] = React.useState(0);

  const [initialBackStack] = React.useState(() => readWorkspaceBackStack(
    typeof window === 'undefined' ? null : window.history.state,
  ));
  const navBackStackRef = React.useRef(initialBackStack);
  const currentRouteState = {
    activeRoute, activeMethod, activeFeatureId, activeDomainHint, fortuneScope,
    currentUtilityMainTab, currentAlmanacSubTab, currentNameCharSubTab, activeAgentSessionId,
  };
  const routeStateRef = React.useRef(currentRouteState);
  routeStateRef.current = currentRouteState;
  const rangeNavigationGeneration = React.useRef(0);
  const rangeRequestContext = rangeNavigationGeneration.current;

  const navigateToRoute = React.useCallback((destination: WorkspaceRouteId, params: NavigationParams = {}) => {
    resultOpenGeneration.invalidate();
    const prev = routeStateRef.current;
    const {
      method = prev.activeMethod, featureId = prev.activeFeatureId, fortuneScope = prev.fortuneScope,
      utilityMainTab = prev.currentUtilityMainTab, almanacSubTab = prev.currentAlmanacSubTab,
      nameCharSubTab = prev.currentNameCharSubTab, chatSessionId = prev.activeAgentSessionId,
      domain, historyMode, resultRef, resetBackStack, skipBackStack,
    } = params;
    const domainHint = domain ?? (destination === 'divination-input'
      ? isStandaloneHomeMethod(method) ? 'tools' : 'divination' : routeDomains[destination] ?? prev.activeDomainHint);
    const isResult = destination === 'result';
    const controller = resultControllerRef.current;

    if (shouldClearCompatibilityEditSelf(prev.activeRoute, destination, params.featureId)) {
      setCompatibilityEditSelf(undefined);
      setTimeReverseContext(null);
    }
    const newTarget = destination !== prev.activeRoute || featureId !== prev.activeFeatureId || method !== prev.activeMethod;
    if (newTarget) rangeNavigationGeneration.current++;
    if (resetBackStack) navBackStackRef.current = [];
    else if (!skipBackStack && historyMode !== 'replace' && historyMode !== 'none'
      && (newTarget || (destination === 'utilities' && (utilityMainTab !== prev.currentUtilityMainTab
        || almanacSubTab !== prev.currentAlmanacSubTab || nameCharSubTab !== prev.currentNameCharSubTab)))) {
      const snap = {
        route: prev.activeRoute, domain: prev.activeDomainHint, method: prev.activeMethod, featureId: prev.activeFeatureId,
        fortuneScope: prev.fortuneScope, utilityMainTab: prev.currentUtilityMainTab, almanacSubTab: prev.currentAlmanacSubTab,
        nameCharSubTab: prev.currentNameCharSubTab, chatSessionId: prev.activeAgentSessionId,
      };
      const stack = navBackStackRef.current;
      const top = stack.at(-1);
      const identity = ['route', 'method', 'featureId', 'utilityMainTab'] as const;
      if (!top || identity.some((field) => top[field] !== snap[field])) {
        navBackStackRef.current = [...stack.slice(-19), snap];
      }
    }

    if (isResult) controller?.prepareForTransition(resultRef?.mode ?? (domain === 'divination' || domain === 'utilities' ? 'divination' : 'personal'), params.method);
    else controller?.prepareForTransition();
    setActiveRoute(destination);
    if (!isResult) {
      setMobileResultAssistantOpen(false);
      controller?.setMobileAssistantOpen(false);
    }
    if (destination === 'home') {
      setDrawerTab(null);
      setDrawerFillTarget(null);
      setHomeVisitRevision((revision) => revision + 1);
      setStoreRevision((revision) => revision + 1);
      if (!agentRunningRef.current) {
        const existing = agentSessionsRef.current.find((session) => session.messages.length === 0);
        const session = existing ?? createEmptyAgentSession(getActiveCaseId());
        if (!existing) addAgentSession(session);
        setActiveAgentSessionId(session.id);
      }
    }
    if (params.featureId) setActiveFeatureId(params.featureId);
    if (params.method) setActiveMethod(params.method);
    if (params.fortuneScope) setFortuneScope(params.fortuneScope);
    if (params.utilityMainTab) setCurrentUtilityMainTab(params.utilityMainTab);
    if (params.almanacSubTab) setCurrentAlmanacSubTab(params.almanacSubTab);
    if (params.nameCharSubTab) setCurrentNameCharSubTab(params.nameCharSubTab);
    setActiveDomainHint(domainHint);
    if (isResult) {
      const mode = resultRef?.mode ?? inferResultMode(method, featureId, domainHint);
      activeResultMetaRef.current = { mode, caseId: resultRef?.caseId, recordId: resultRef?.recordId, featureId, domainHint };
    }
    if (typeof window !== 'undefined' && historyMode !== 'none') {
      const result = isResult ? activeResultMetaRef.current : undefined;
      const url = buildWorkspaceUrl({
        route: destination, domainHint, featureId, method, fortuneScope, utilityMainTab,
        almanacSubTab, nameCharSubTab, chatSessionId, resultRef: result,
      });
      writeNavigationHistory(url, navBackStackRef.current, historyMode === 'replace', !!resetBackStack,
        destination === 'chart-input' ? method : undefined, !!result && !result.caseId && !result.recordId);
    }
    setChartError(null);
  }, []);

  const navigateToUtilities = React.useCallback((target: UtilityMainTabId | UtilityToolId | 'bazhai' | 'xuankong') => {
    const { route, domainHint: domain, ...location } = resolveUtilityLocation(
      isUtilityDestination(target) ? target : 'residential', currentNameCharSubTab,
    );
    navigateToRoute(route, { ...location, domain });
  }, [currentNameCharSubTab, navigateToRoute]);

  const selectDivinationMethod = (id: DivinationCenterMethod) => {
    const method = normalizeDivinationAlias(id) as DivinationCenterMethod;
    const standalone = isStandaloneHomeMethod(method);
    setCurrentDivinationMethod(method);
    navigateToRoute('divination-input', {
      featureId: method, method: method as Method, domain: standalone ? 'tools' : 'divination',
      skipBackStack: !standalone && routeStateRef.current.activeRoute === 'divination-input',
    });
  };
  const openHomeTileWorkbench = (id: string) => {
    if (id === 'fortune') return navigateToRoute('fortune', { featureId: id, method: id, domain: id });
    if (id === 'compatibility' || id === 'birth-range' || isPersonalChartMethod(id)) {
      if (isPersonalChartMethod(id)) setPreferredPersonalChartTab(id);
      const method = id === 'compatibility' ? compatibilityMethod : id === 'birth-range' ? 'astrolabe-range' : id;
      return navigateToRoute('chart-input', { featureId: id === 'birth-range' ? 'range' : id, method, domain: 'personal-chart' });
    }
    if (isUtilityDestination(id)) return navigateToUtilities(id);
    selectDivinationMethod(id as DivinationCenterMethod);
  };
  const openCustomShortcutTarget = (id: string) => {
    if (id === 'tools' || id === 'cases' || id === 'history' || id === 'connect') return navigateToRoute(id, { domain: id });
    if (id === 'time-reverse') return navigateToRoute(id, { domain: 'personal-chart' });
    openHomeTileWorkbench(id);
  };

  return {
    navigateToRoute, navigateToUtilities, navBackStackRef, openHomeTileWorkbench, selectDivinationMethod,
    openCustomShortcutTarget, homeVisitRevision, routeStateRef, rangeRequestContext,
    rangeNavigationGeneration,
  };
}
