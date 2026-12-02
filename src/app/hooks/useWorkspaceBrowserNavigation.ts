import * as React from 'react';
import { methodLabels, type Method } from '../../method-meta';
import { APP_NAME } from '../../brand-config';
import { PERSONAL_CHART_TABS } from '../../v2-ui/chart-tabs';
import { isWebAiEnabled } from '../../web-ai';
import { useEdgeSwipeBack } from './useEdgeSwipeBack';
import { closeWorkspacePortalModals } from './useModalBackDismiss';
import { type DivinationCenterMethod, type TopDomainId } from '../workspace-catalog';
import {
  isStandaloneHomeMethod, parseWorkspaceLocation, resolveWorkspaceDocumentTitle,
  UTILITY_SINGLE_PAGE_TITLES,
} from '../workspace-router';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import type { useWorkspaceResultState } from './useWorkspaceResultState';
import type { useWorkspaceDialogs } from './useWorkspaceDialogs';
import type { WorkspacePreferences } from '../workspace-catalog';
import type { useWorkspaceChat } from './useWorkspaceChat';
import type { useWorkspaceNavigation } from './useWorkspaceNavigation';
import type { useWorkspaceResults } from './useWorkspaceResults';

export function useWorkspaceBrowserNavigation(
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    | 'activeRoute'
    | 'activeMethod'
    | 'activeDomain'
    | 'isCompatibilityMode'
    | 'isRangeMode'
    | 'currentUtilityMainTab'
    | 'activeFeatureId'
    | 'fortuneScope'
    | 'currentNameCharSubTab'
    | 'setFortuneScope'
    | 'setCurrentDivinationMethod'
    | 'setPreferredPersonalChartTab'
    | 'setCompatibilityMethod'
    | 'setCurrentUtilityMainTab'
    | 'setCurrentAlmanacSubTab'
    | 'setCurrentNameCharSubTab'
    | 'preferredPersonalChartTab'
    | 'currentDivinationMethod'
    | 'currentAlmanacSubTab'
    | 'compatibilityMethod'
    | 'activeDomainHint'
  >,
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>,
    'mobileResultAssistantOpen' | 'resultControllerRef' | 'activeResultMetaRef' | 'lastResultContextRef'
  >,
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>,
    'consumeModalBackPopState' | 'hasOpenWorkspaceModal'
  >,
  preferences: WorkspacePreferences,
  chat: Pick<ReturnType<typeof useWorkspaceChat>,
    'agentSessionsRef' | 'setActiveAgentSessionId'
  >,
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    'navigateToRoute' | 'navBackStackRef'
  >,
  results: Pick<ReturnType<typeof useWorkspaceResults>,
    'restoreResultFromLocation' | 'callbacksRef'
  >,
) {
  const {
    activeRoute, activeMethod, activeDomain, isCompatibilityMode, isRangeMode, currentUtilityMainTab,
    activeFeatureId, fortuneScope, currentNameCharSubTab, setFortuneScope, setCurrentDivinationMethod,
    setPreferredPersonalChartTab, setCompatibilityMethod, setCurrentUtilityMainTab,
    setCurrentAlmanacSubTab, setCurrentNameCharSubTab, preferredPersonalChartTab, currentDivinationMethod,
    currentAlmanacSubTab, compatibilityMethod, activeDomainHint,
  } = route;
  const { mobileResultAssistantOpen, resultControllerRef, activeResultMetaRef, lastResultContextRef } = resultState;
  const { consumeModalBackPopState, hasOpenWorkspaceModal } = dialogs;
  const { agentSessionsRef, setActiveAgentSessionId } = chat;
  const { navigateToRoute, navBackStackRef } = navigation;
  const { restoreResultFromLocation, callbacksRef } = results;

  const resolveMobileTitle = (): string => {
    if (activeRoute === 'chat') {
      return 'AI 对话';
    }
    if (activeRoute === 'result' && mobileResultAssistantOpen) {
      return isWebAiEnabled() ? 'AI 解读' : '专属提示词';
    }
    if (
      (activeRoute === 'divination-input' || activeRoute === 'result') &&
      isStandaloneHomeMethod(activeMethod)
    ) {
      return methodLabels[activeMethod] ?? '专项数术';
    }
    if (activeDomain === 'home') {
      return APP_NAME;
    }
    if (activeDomain === 'chat') return 'AI 对话';
    if (activeDomain === 'fortune') return '黄历运势';
    if (activeDomain === 'history') return '历史记录';
    if (activeDomain === 'cases') return '个人档案';
    if (activeRoute === 'me') return '我的';
    if (activeRoute === 'tools') return '工具箱';
    if (activeDomain === 'personal-chart') {
      if (activeRoute === 'time-reverse') return '时辰逆推';
      if (activeRoute === 'result') {
        if (isCompatibilityMode) {
          return '双人合盘';
        }
        if (isRangeMode) {
          return methodLabels[activeMethod] ?? '出生范围扫描';
        }
        return (
          PERSONAL_CHART_TABS.find((t) => t.id === activeMethod)?.label ??
          methodLabels[activeMethod] ??
          '命盘排盘'
        );
      }
      if (isRangeMode) return '出生范围扫描';
      return isCompatibilityMode ? '双人合盘' : '命盘排盘';
    }
    if (activeRoute === 'utilities') {
      return UTILITY_SINGLE_PAGE_TITLES[currentUtilityMainTab];
    }
    if (activeDomain === 'connect') return '开发者接入';
    if (activeRoute === 'result') {
      return (methodLabels[activeMethod] ?? '占卜排盘')
        .replace(/（(?:基础)?预览）/g, '')
        .replace('住宅风水', '阳宅风水');
    }
    if (activeDomain === 'utilities') {
      return UTILITY_SINGLE_PAGE_TITLES[currentUtilityMainTab];
    }
    return '占卜起卦';
  };

  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = resolveWorkspaceDocumentTitle({
      route: activeRoute,
      activeDomain,
      activeFeatureId,
      activeMethod,
      fortuneScope,
      currentUtilityMainTab,
      currentNameCharSubTab,
    });
  }, [
    activeRoute,
    activeDomain,
    activeFeatureId,
    activeMethod,
    fortuneScope,
    currentUtilityMainTab,
    currentNameCharSubTab,
  ]);
  React.useEffect(() => {
    closeWorkspacePortalModals();
  }, [activeRoute, activeDomain, activeMethod]);

  React.useEffect(() => {
    const handlePopState = () => {
      if (consumeModalBackPopState()) return;
      closeWorkspacePortalModals();
      const parsed = parseWorkspaceLocation(window.location.pathname, window.location.search, {
        defaultChartFeature: preferences.defaultChartFeature,
        defaultDivinationFeature: preferences.defaultDivinationFeature,
      });
      if (parsed.fortuneScope) setFortuneScope(parsed.fortuneScope);
      if (parsed.divinationMethod) setCurrentDivinationMethod(parsed.divinationMethod);
      if (parsed.personalChartTab) setPreferredPersonalChartTab(parsed.personalChartTab);
      if (parsed.compatibilityMethod) setCompatibilityMethod(parsed.compatibilityMethod);
      if (parsed.utilityMainTab) setCurrentUtilityMainTab(parsed.utilityMainTab);
      if (parsed.almanacSubTab) setCurrentAlmanacSubTab(parsed.almanacSubTab);
      if (parsed.nameCharSubTab) setCurrentNameCharSubTab(parsed.nameCharSubTab);
      if (parsed.chatSessionId && agentSessionsRef.current.some((s) => s.id === parsed.chatSessionId)) {
        setActiveAgentSessionId(parsed.chatSessionId);
      }

      navigateToRoute(parsed.route, {
        featureId: parsed.featureId,
        method: parsed.method,
        domain: parsed.domainHint,
        fortuneScope: parsed.fortuneScope,
        utilityMainTab: parsed.utilityMainTab,
        almanacSubTab: parsed.almanacSubTab,
        nameCharSubTab: parsed.nameCharSubTab,
        chatSessionId: parsed.chatSessionId,
        resultRef: parsed.resultRef,
        historyMode: 'none',
        skipBackStack: true,
      });

      if (parsed.route === 'result') {
        void restoreResultFromLocation(parsed);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [
    consumeModalBackPopState,
    navigateToRoute,
    preferences.defaultChartFeature,
    preferences.defaultDivinationFeature,
    restoreResultFromLocation,
  ]);

  const domainTabs = [
    {
      id: 'home',
      label: '首页',
      onClick: () => navigateToRoute('home', { domain: 'home', resetBackStack: true }),
    },
    {
      id: 'fortune',
      label: '运势',
      onClick: () =>
        navigateToRoute('fortune', {
          featureId: 'fortune',
          method: 'fortune',
          domain: 'fortune',
          resetBackStack: true,
        }),
    },
    {
      id: 'personal-chart',
      label: '命盘排盘',
      onClick: () =>
        navigateToRoute('chart-input', {
          featureId: preferredPersonalChartTab,
          method: preferredPersonalChartTab,
          domain: 'personal-chart',
          resetBackStack: true,
        }),
    },
    {
      id: 'divination',
      label: '占卜起卦',
      onClick: () => {
        const baseMethod: DivinationCenterMethod = isStandaloneHomeMethod(currentDivinationMethod)
          ? 'liuyao'
          : currentDivinationMethod;
        if (baseMethod !== currentDivinationMethod) setCurrentDivinationMethod(baseMethod);
        const targetMethod: Method = baseMethod as Method;
        navigateToRoute('divination-input', {
          featureId: targetMethod,
          method: targetMethod,
          domain: 'divination',
          resetBackStack: true,
        });
      },
    },
    {
      id: 'tools',
      label: '工具箱',
      onClick: () => navigateToRoute('tools', { domain: 'tools', resetBackStack: true }),
    },
    {
      id: 'me',
      label: '我的',
      onClick: () => navigateToRoute('me', { domain: 'me', resetBackStack: true }),
    },
  ] as const satisfies ReadonlyArray<{ id: TopDomainId; label: string; onClick: () => void }>;
  const showMobileBottomBar =
    activeRoute === 'home' ||
    activeRoute === 'chart-input' ||
    (activeRoute === 'divination-input' && !isStandaloneHomeMethod(activeMethod)) ||
    activeRoute === 'me';
  const showMobileBack =
    activeRoute === 'result' ||
    activeRoute === 'fortune' ||
    activeRoute === 'cases' ||
    activeRoute === 'history' ||
    activeRoute === 'tools' ||
    activeRoute === 'time-reverse' ||
    activeRoute === 'utilities' ||
    activeRoute === 'connect' ||
    activeRoute === 'chat' ||
    (activeRoute === 'divination-input' && isStandaloneHomeMethod(activeMethod));
  const handleMobileBack = () => {
    if (
      activeRoute === 'result' &&
      mobileResultAssistantOpen &&
      resultControllerRef.current?.isMobileAssistantOpen()
    ) {
      resultControllerRef.current.setMobileAssistantOpen(false);
      return;
    }

    while (navBackStackRef.current.length > 0) {
      const prev = navBackStackRef.current.pop()!;
      const sameAsCurrent =
        prev.route === activeRoute &&
        prev.method === activeMethod &&
        prev.featureId === activeFeatureId &&
        (prev.route !== 'utilities' ||
          (prev.utilityMainTab === currentUtilityMainTab &&
            prev.almanacSubTab === currentAlmanacSubTab &&
            prev.nameCharSubTab === currentNameCharSubTab));
      if (sameAsCurrent) continue;
      if (prev.route === 'result') {
        continue;
      }
      navigateToRoute(prev.route, {
        domain: prev.domain,
        featureId: prev.featureId,
        method: prev.method,
        fortuneScope: prev.fortuneScope,
        utilityMainTab: prev.utilityMainTab,
        almanacSubTab: prev.almanacSubTab,
        nameCharSubTab: prev.nameCharSubTab,
        chatSessionId: prev.chatSessionId,
        historyMode: 'replace',
        skipBackStack: true,
      });
      return;
    }

    if (activeRoute === 'time-reverse') {
      navigateToRoute('chart-input', {
        featureId: isCompatibilityMode ? 'compatibility' : preferredPersonalChartTab,
        method: isCompatibilityMode ? compatibilityMethod : preferredPersonalChartTab,
        domain: 'personal-chart',
        skipBackStack: true,
      });
      return;
    }
    if (activeRoute === 'result') {
      callbacksRef.current.onBackToForm(
        activeMethod,
        activeResultMetaRef.current.mode,
        resultControllerRef.current?.getResultViewState() ?? lastResultContextRef.current.viewState,
      );
      return;
    }
    if (activeRoute === 'utilities') {
      navigateToRoute('tools', { domain: activeDomainHint === 'me' ? 'me' : 'tools', skipBackStack: true });
      return;
    }
    if (activeRoute === 'divination-input' && isStandaloneHomeMethod(activeMethod)) {
      navigateToRoute('tools', { domain: 'tools', skipBackStack: true });
      return;
    }
    if (activeRoute === 'chat') {
      navigateToRoute(activeDomainHint === 'history' ? 'history' : 'home', {
        domain: activeDomainHint === 'history' ? 'history' : 'home',
        skipBackStack: true,
      });
      return;
    }
    const isNarrowMobile = typeof window !== 'undefined' && window.innerWidth < 680;
    if (
      isNarrowMobile &&
      (activeRoute === 'cases' ||
        activeRoute === 'history' ||
        activeRoute === 'connect' ||
        (activeRoute === 'tools' && activeDomainHint === 'me'))
    ) {
      navigateToRoute('me', { domain: 'me', skipBackStack: true });
      return;
    }
    navigateToRoute('home', { domain: 'home', skipBackStack: true });
  };
  const edgeSwipe = useEdgeSwipeBack({
    enabled: showMobileBack && !hasOpenWorkspaceModal,
    onBack: handleMobileBack,
  });

  return {
    showMobileBottomBar, domainTabs, showMobileBack, handleMobileBack, resolveMobileTitle,
    edgeSwipe,
  };
}
