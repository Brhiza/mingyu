import * as React from 'react';
import { isChatAgentActive, subscribeWebAiConfig } from '../../web/web-ai';
import { useAgentChat } from './useAgentChat';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import type { useCasesStore } from './useCasesStore';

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

  const [chatModeActive, setChatModeActive] = React.useState<boolean>(() => isChatAgentActive());

  React.useEffect(() => {
    const syncChatMode = () => setChatModeActive(isChatAgentActive());
    return subscribeWebAiConfig(syncChatMode);
  }, []);
  const chat = useAgentChat({
    initialChatSessionId: initialLocation.chatSessionId,
    activeRoute,
    activeDomainHint,
    personalCases,
  });

  return { chatModeActive, ...chat };
}
