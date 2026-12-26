import * as React from 'react';
import { isWebAiConfigured, isWebAiEnabled, subscribeWebAiConfig } from '../../web/web-ai-core';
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

  React.useEffect(() => {
    const syncWebAiReady = () => setWebAiReady(readWebAiReady());
    return subscribeWebAiConfig(syncWebAiReady);
  }, []);
  const chat = useAgentChat({
    initialChatSessionId: initialLocation.chatSessionId,
    activeRoute,
    activeDomainHint,
    personalCases,
    onlineAiActive: false,
  });

  return { webAiReady, ...chat };
}
