import * as React from 'react';
import { createClientId } from '../../lib/client-id';
import { type Method } from '../../method-meta';
import type { FortuneScope } from '../../systems/fortune/types';
import { getActiveCaseId } from '../../v2-ui/cases-store';
import { isCompatibilityChartMethod, isPersonalChartMethod } from '../../v2-ui/chart-tabs';
import { createEmptyAgentSession } from '../../web-agent-storage';
import {
  type AlmanacSubTabId, type DivinationCenterMethod, type NameCharSubTabId, type TopDomainId,
  type UtilityMainTabId, type UtilityToolId, type WorkspaceRouteId,
} from '../workspace-catalog';
import {
  buildWorkspaceUrl, isStandaloneHomeMethod, type ResultMode, type WorkspaceResultRef,
} from '../workspace-router';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import type { useWorkspaceChat } from './useWorkspaceChat';
import type { useWorkspaceResultState } from './useWorkspaceResultState';
import type { useWorkspaceDialogs } from './useWorkspaceDialogs';
import type { useCasesStore } from './useCasesStore';

export function shouldClearCompatibilityEditSelf(
  prevRoute: WorkspaceRouteId,
  nextRoute: WorkspaceRouteId,
  nextFeatureId?: string,
): boolean {
  if (prevRoute !== 'chart-input' && prevRoute !== 'time-reverse') return false;
  if (nextRoute === 'time-reverse') return false;
  return nextRoute !== 'chart-input' || nextFeatureId !== 'compatibility';
}

export function useWorkspaceNavigation(
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    | 'activeRoute'
    | 'activeMethod'
    | 'activeFeatureId'
    | 'activeDomainHint'
    | 'fortuneScope'
    | 'currentUtilityMainTab'
    | 'currentAlmanacSubTab'
    | 'currentNameCharSubTab'
    | 'setCompatibilityEditSelf'
    | 'setActiveRoute'
    | 'setActiveFeatureId'
    | 'setActiveMethod'
    | 'setFortuneScope'
    | 'setCurrentUtilityMainTab'
    | 'setCurrentAlmanacSubTab'
    | 'setCurrentNameCharSubTab'
    | 'setActiveDomainHint'
    | 'setCurrentDivinationMethod'
    | 'compatibilityMethod'
    | 'setPreferredPersonalChartTab'
  >,
  chat: Pick<ReturnType<typeof useWorkspaceChat>,
    | 'activeAgentSessionId'
    | 'agentRunningRef'
    | 'agentSessionsRef'
    | 'setActiveAgentSessionId'
    | 'addAgentSession'
  >,
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>,
    | 'resultOpenGeneration'
    | 'resultControllerRef'
    | 'setMobileResultAssistantOpen'
    | 'activeResultMetaRef'
  >,
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>,
    'setDrawerTab' | 'setDrawerFillTarget' | 'setChartError' | 'setTimeReverseContext'
  >,
  casesStore: Pick<ReturnType<typeof useCasesStore>,
    'setStoreRevision'
  >,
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
  const navBackStackRef = React.useRef<NavBackSnapshot[]>([]);
  const routeStateRef = React.useRef({
    activeRoute,
    activeMethod,
    activeFeatureId,
    activeDomainHint,
    fortuneScope,
    currentUtilityMainTab,
    currentAlmanacSubTab,
    currentNameCharSubTab,
    activeAgentSessionId,
  });
  routeStateRef.current = {
    activeRoute,
    activeMethod,
    activeFeatureId,
    activeDomainHint,
    fortuneScope,
    currentUtilityMainTab,
    currentAlmanacSubTab,
    currentNameCharSubTab,
    activeAgentSessionId,
  };

  const rangeNavigationGeneration = React.useRef(0);
  const rangeRequestContext = rangeNavigationGeneration.current;
  const navigateToRoute = React.useCallback(
    (
      route: WorkspaceRouteId,
      params?: {
        featureId?: string;
        method?: Method;
        domain?: TopDomainId;
        fortuneScope?: FortuneScope;
        utilityMainTab?: UtilityMainTabId;
        almanacSubTab?: AlmanacSubTabId;
        nameCharSubTab?: NameCharSubTabId;
        chatSessionId?: string;
        resultRef?: WorkspaceResultRef;
        historyMode?: 'push' | 'replace' | 'none';
        resetBackStack?: boolean;
        skipBackStack?: boolean;
      },
    ) => {
      resultOpenGeneration.invalidate();
      const prev = routeStateRef.current;
      if (shouldClearCompatibilityEditSelf(prev.activeRoute, route, params?.featureId)) {
        setCompatibilityEditSelf(undefined);
        setTimeReverseContext(null);
      }
      if (route !== prev.activeRoute ||
          (params?.featureId !== undefined && params.featureId !== prev.activeFeatureId) ||
          (params?.method !== undefined && params.method !== prev.activeMethod)) {
        rangeNavigationGeneration.current++;
      }
      if (params?.resetBackStack) {
        navBackStackRef.current = [];
      } else if (
        !params?.skipBackStack &&
        params?.historyMode !== 'replace' &&
        params?.historyMode !== 'none'
      ) {
        const nextMethod = params?.method ?? prev.activeMethod;
        const nextFeatureId = params?.featureId ?? prev.activeFeatureId;
        const isSameTarget =
          prev.activeRoute === route &&
          prev.activeMethod === nextMethod &&
          prev.activeFeatureId === nextFeatureId &&
          (route !== 'utilities' ||
            (prev.currentUtilityMainTab === (params?.utilityMainTab ?? prev.currentUtilityMainTab) &&
              prev.currentAlmanacSubTab === (params?.almanacSubTab ?? prev.currentAlmanacSubTab) &&
              prev.currentNameCharSubTab === (params?.nameCharSubTab ?? prev.currentNameCharSubTab)));
        if (!isSameTarget) {
          const snap: NavBackSnapshot = {
            route: prev.activeRoute,
            domain: prev.activeDomainHint,
            featureId: prev.activeFeatureId,
            method: prev.activeMethod,
            fortuneScope: prev.fortuneScope,
            utilityMainTab: prev.currentUtilityMainTab,
            almanacSubTab: prev.currentAlmanacSubTab,
            nameCharSubTab: prev.currentNameCharSubTab,
            chatSessionId: prev.activeAgentSessionId,
          };
          const top = navBackStackRef.current[navBackStackRef.current.length - 1];
          if (
            !top ||
            top.route !== snap.route ||
            top.method !== snap.method ||
            top.featureId !== snap.featureId ||
            top.utilityMainTab !== snap.utilityMainTab
          ) {
            navBackStackRef.current.push(snap);
            if (navBackStackRef.current.length > 20) {
              navBackStackRef.current.shift();
            }
          }
        }
      }
      if (route === 'result') {
        const targetMode =
          params?.resultRef?.mode ??
          (params?.domain === 'divination' || params?.domain === 'utilities' ? 'divination' : 'personal');
        resultControllerRef.current?.prepareForTransition(targetMode, params?.method);
      } else {
        resultControllerRef.current?.prepareForTransition();
      }
      setActiveRoute(route);
      if (route !== 'result') {
        setMobileResultAssistantOpen(false);
        resultControllerRef.current?.setMobileAssistantOpen(false);
      }
      if (route === 'home') {
        setDrawerTab(null);
        setDrawerFillTarget(null);
        setHomeVisitRevision((n) => n + 1);
        setStoreRevision((n) => n + 1);
        if (!agentRunningRef.current) {
          const existingEmpty = agentSessionsRef.current.find((s) => s.messages.length === 0);
          if (existingEmpty) {
            setActiveAgentSessionId(existingEmpty.id);
          } else {
            const fresh = createEmptyAgentSession(getActiveCaseId());
            addAgentSession(fresh);
            setActiveAgentSessionId(fresh.id);
          }
        }
      }
      if (params?.featureId) setActiveFeatureId(params.featureId);
      if (params?.method) setActiveMethod(params.method);
      if (params?.fortuneScope) setFortuneScope(params.fortuneScope);
      if (params?.utilityMainTab) setCurrentUtilityMainTab(params.utilityMainTab);
      if (params?.almanacSubTab) setCurrentAlmanacSubTab(params.almanacSubTab);
      if (params?.nameCharSubTab) setCurrentNameCharSubTab(params.nameCharSubTab);

      let resolvedDomainHint: TopDomainId;
      if (params?.domain) {
        resolvedDomainHint = params.domain;
      } else if (route === 'home') {
        resolvedDomainHint = 'home';
      } else if (route === 'fortune') {
        resolvedDomainHint = 'fortune';
      } else if (route === 'chat') {
        resolvedDomainHint = 'chat';
      } else if (route === 'connect') {
        resolvedDomainHint = 'connect';
      } else if (route === 'utilities') {
        resolvedDomainHint = 'utilities';
      } else if (route === 'chart-input' || route === 'time-reverse') {
        resolvedDomainHint = 'personal-chart';
      } else if (route === 'divination-input') {
        const divMethod = params?.method ?? routeStateRef.current.activeMethod;
        resolvedDomainHint = isStandaloneHomeMethod(divMethod) ? 'tools' : 'divination';
      } else {
        resolvedDomainHint = routeStateRef.current.activeDomainHint;
      }
      setActiveDomainHint(resolvedDomainHint);

      const resolvedMethod = params?.method ?? routeStateRef.current.activeMethod;
      const resolvedFeatureId = params?.featureId ?? routeStateRef.current.activeFeatureId;
      const resolvedFortuneScope = params?.fortuneScope ?? routeStateRef.current.fortuneScope;
      const resolvedUtilityMainTab =
        params?.utilityMainTab ?? routeStateRef.current.currentUtilityMainTab;
      const resolvedAlmanacSubTab =
        params?.almanacSubTab ?? routeStateRef.current.currentAlmanacSubTab;
      const resolvedNameCharSubTab =
        params?.nameCharSubTab ?? routeStateRef.current.currentNameCharSubTab;
      const resolvedChatSessionId =
        params?.chatSessionId ?? routeStateRef.current.activeAgentSessionId;

      if (route === 'result') {
        const inferredMode: ResultMode =
          params?.resultRef?.mode ??
          (resolvedFeatureId === 'compatibility' ||
          (isCompatibilityChartMethod(resolvedMethod) && !isPersonalChartMethod(resolvedMethod))
            ? 'compatibility'
            : isPersonalChartMethod(resolvedMethod) &&
                resolvedDomainHint !== 'utilities' &&
                resolvedFeatureId !== 'instant'
              ? 'personal'
              : 'divination');
        activeResultMetaRef.current = {
          mode: inferredMode,
          caseId: params?.resultRef?.caseId,
          recordId: params?.resultRef?.recordId,
          featureId: resolvedFeatureId,
          domainHint: resolvedDomainHint,
        };
      }

      if (typeof window !== 'undefined' && params?.historyMode !== 'none') {
        const targetUrl = buildWorkspaceUrl({
          route,
          domainHint: resolvedDomainHint,
          featureId: resolvedFeatureId,
          method: resolvedMethod,
          fortuneScope: resolvedFortuneScope,
          utilityMainTab: resolvedUtilityMainTab,
          almanacSubTab: resolvedAlmanacSubTab,
          nameCharSubTab: resolvedNameCharSubTab,
          chatSessionId: resolvedChatSessionId,
          resultRef:
            route === 'result'
              ? {
                  mode: activeResultMetaRef.current.mode,
                  caseId: activeResultMetaRef.current.caseId,
                  recordId: activeResultMetaRef.current.recordId,
                }
              : undefined,
        });
        const currentUrl = window.location.pathname + window.location.search;
        const anonymousResult = route === 'result' &&
          !activeResultMetaRef.current.caseId && !activeResultMetaRef.current.recordId;
        const historyState = anonymousResult ? { mingyuResultEntryId: createClientId() } : null;
        if (currentUrl !== targetUrl || anonymousResult) {
          if (params?.historyMode === 'replace') {
            window.history.replaceState(historyState, '', targetUrl);
          } else {
            window.history.pushState(historyState, '', targetUrl);
          }
        }
      }

      setChartError(null);
    },
    [],
  );
  const navigateToUtilities = React.useCallback(
    (
      target:
        | UtilityMainTabId
        | UtilityToolId
        | 'calendar'
        | 'bazhai'
        | 'xuankong',
    ) => {
      if (
        target === 'chinese-name' ||
        target === 'chinese-naming' ||
        target === 'character-query' ||
        target === 'zhouyi' ||
        target === 'terms'
      ) {
        setCurrentUtilityMainTab('name-char');
        setCurrentNameCharSubTab(target);
        navigateToRoute('utilities', {
          featureId: target,
          method: (target === 'terms' ? 'character-query' : target) as Method,
          domain: 'utilities',
          utilityMainTab: 'name-char',
          nameCharSubTab: target,
        });
        return;
      }
      if (target === 'name-char') {
        setCurrentUtilityMainTab('name-char');
        navigateToRoute('utilities', {
          featureId: currentNameCharSubTab,
          method: currentNameCharSubTab === 'terms' ? 'character-query' : currentNameCharSubTab,
          domain: 'utilities',
          utilityMainTab: 'name-char',
          nameCharSubTab: currentNameCharSubTab,
        });
        return;
      }
      if (target === 'calendar') {
        setCurrentUtilityMainTab('almanac');
        setCurrentAlmanacSubTab('calendar');
        navigateToRoute('utilities', {
          featureId: 'calendar',
          method: 'calendar',
          domain: 'utilities',
          utilityMainTab: 'almanac',
          almanacSubTab: 'calendar',
        });
        return;
      }
      if (target === 'number-energy') {
        setCurrentUtilityMainTab('number-energy');
        navigateToRoute('utilities', {
          featureId: 'number-energy',
          method: 'number-energy',
          domain: 'utilities',
          utilityMainTab: 'number-energy',
        });
        return;
      }
      if (target === 'almanac') {
        setCurrentUtilityMainTab('almanac');
        setCurrentAlmanacSubTab('almanac');
        navigateToRoute('utilities', {
          featureId: 'almanac',
          method: 'almanac',
          domain: 'utilities',
          utilityMainTab: 'almanac',
          almanacSubTab: 'almanac',
        });
        return;
      }
      setCurrentUtilityMainTab('residential');
      navigateToRoute('utilities', {
        featureId: 'residential',
        method: 'residential',
        domain: 'utilities',
        utilityMainTab: 'residential',
      });
    },
    [currentNameCharSubTab, navigateToRoute],
  );

  const selectDivinationMethod = (id: DivinationCenterMethod) => {
    const normalizedId = (
      (id as string) === 'kongming'
        ? 'zhuge'
        : (id as string) === 'tarot-major'
          ? 'tarot'
          : id
    ) as DivinationCenterMethod;
    setCurrentDivinationMethod(normalizedId);
    const targetMethod: Method = normalizedId as Method;
    const isStandalone = isStandaloneHomeMethod(normalizedId);
    navigateToRoute('divination-input', {
      featureId: normalizedId,
      method: targetMethod,
      domain: isStandalone ? 'tools' : 'divination',
      ...(!isStandalone && routeStateRef.current.activeRoute === 'divination-input'
        ? { skipBackStack: true }
        : {}),
    });
  };
  const openHomeTileWorkbench = (itemId: string) => {
    if (itemId === 'fortune') {
      navigateToRoute('fortune', {
        featureId: 'fortune',
        method: 'fortune',
        domain: 'fortune',
      });
      return;
    }
    if (itemId === 'compatibility') {
      navigateToRoute('chart-input', {
        featureId: 'compatibility',
        method: compatibilityMethod,
        domain: 'personal-chart',
      });
      return;
    }
    if (itemId === 'birth-range') {
      navigateToRoute('chart-input', {
        featureId: 'range',
        method: 'astrolabe-range',
        domain: 'personal-chart',
      });
      return;
    }
    if (isPersonalChartMethod(itemId)) {
      setPreferredPersonalChartTab(itemId);
      navigateToRoute('chart-input', {
        featureId: itemId,
        method: itemId,
        domain: 'personal-chart',
      });
      return;
    }
    if (
      itemId === 'almanac' ||
      itemId === 'calendar' ||
      itemId === 'bazhai' ||
      itemId === 'xuankong' ||
      itemId === 'residential' ||
      itemId === 'name-char' ||
      itemId === 'character-query' ||
      itemId === 'chinese-name' ||
      itemId === 'chinese-naming' ||
      itemId === 'zhouyi' ||
      itemId === 'terms' ||
      itemId === 'number-energy'
    ) {
      navigateToUtilities(itemId);
      return;
    }
    selectDivinationMethod(itemId as DivinationCenterMethod);
  };

  const openCustomShortcutTarget = (id: string) => {
    if (id === 'tools') {
      navigateToRoute('tools', { domain: 'tools' });
      return;
    }
    if (id === 'time-reverse') {
      navigateToRoute('time-reverse', { domain: 'personal-chart' });
      return;
    }
    if (id === 'cases') {
      navigateToRoute('cases', { domain: 'cases' });
      return;
    }
    if (id === 'history') {
      navigateToRoute('history', { domain: 'history' });
      return;
    }
    if (id === 'connect') {
      navigateToRoute('connect', { domain: 'connect' });
      return;
    }
    openHomeTileWorkbench(id);
  };

  return {
    navigateToRoute, navigateToUtilities, navBackStackRef, openHomeTileWorkbench, selectDivinationMethod,
    openCustomShortcutTarget, homeVisitRevision, routeStateRef, rangeRequestContext,
    rangeNavigationGeneration,
  };
}
