import * as React from 'react';
import { isChatAgentActive } from '../../web-ai';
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
    window.addEventListener('mingyu:web-ai-changed', syncChatMode);
    window.addEventListener('storage', syncChatMode);
    return () => {
      window.removeEventListener('mingyu:web-ai-changed', syncChatMode);
      window.removeEventListener('storage', syncChatMode);
    };
  }, []);
  const chat = useAgentChat({
    initialChatSessionId: initialLocation.chatSessionId,
    activeRoute,
    activeDomainHint,
    personalCases,
  });

  return { chatModeActive, ...chat };
}
