import * as React from 'react';
import { isChatAgentActive, isWebAiConfigured, isWebAiEnabled, subscribeWebAiConfig } from '../../web/web-ai-core';
import { useAgentChat } from './useAgentChat';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import type { useCasesStore } from './useCasesStore';

const readWebAiReady = () => isWebAiEnabled() && isWebAiConfigured();

export function useWorkspaceChat(
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    'initialLocation' | 'activeRoute' | 'activeDomainHint'
  >,
  casesStore: Pick<ReturnType<typeof useCasesStore>,
    'personalCases'
  >,
) {
  const { initialLocation, activeRoute, activeDomainHint } = route;
  const { personalCases } = casesStore;

  const [webAiReady, setWebAiReady] = React.useState<boolean>(readWebAiReady);
  const [onlineAiActive, setOnlineAiActive] = React.useState<boolean>(isChatAgentActive);

  React.useEffect(() => {
    const syncWebAiReady = () => {
      setWebAiReady(readWebAiReady());
      setOnlineAiActive(isChatAgentActive());
    };
    return subscribeWebAiConfig(syncWebAiReady);
  }, []);
  const chat = useAgentChat({
    initialChatSessionId: initialLocation.chatSessionId,
    activeRoute,
    activeDomainHint,
    personalCases,
    onlineAiActive,
  });

  return { webAiReady, ...chat };
}
