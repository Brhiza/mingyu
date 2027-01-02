import * as React from 'react';
import type { PersonalCase } from '../../web/workspace/cases-store';
import type { TopDomainId, WorkspaceRouteId } from '../workspace-catalog';
import {
  createAgentChatController,
  type AgentChatViewSnapshot,
} from './agent-chat-controller';

export interface UseAgentChatOptions {
  initialChatSessionId?: string;
  activeRoute: WorkspaceRouteId;
  activeDomainHint: TopDomainId;
  personalCases: readonly PersonalCase[];
  onlineAiActive?: boolean;
}

const loadWebAgent = () => import('../../web/web-agent');

/**
 * 站内多轮 AI 对话与工具调用 Agent 状态管理 Hook（按需动态加载 `web-agent` 运行时）。
 */
export function useAgentChat({
  initialChatSessionId,
  activeRoute,
  activeDomainHint,
  personalCases,
  onlineAiActive = false,
}: UseAgentChatOptions) {
  const controllerRef = React.useRef<ReturnType<typeof createAgentChatController> | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createAgentChatController({
      initialChatSessionId,
      activeRoute,
      activeDomainHint,
      personalCases,
      onlineAiActive,
      loadAgent: loadWebAgent,
    });
  }
  const controller = controllerRef.current;

  const [snapshot, setSnapshot] = React.useState<AgentChatViewSnapshot>(() => controller.getSnapshot());
  const useSyncEffect = typeof React.useLayoutEffect === 'function' ? React.useLayoutEffect : React.useEffect;

  useSyncEffect(() => {
    controller.updateOptions({ activeRoute, activeDomainHint, personalCases, onlineAiActive });
  }, [controller, activeRoute, activeDomainHint, personalCases, onlineAiActive]);

  useSyncEffect(() => {
    controller.setSnapshotListener(setSnapshot);
  }, [controller, setSnapshot]);

  const activeAgentSession = controller.getActiveSession();

  React.useEffect(() => {
    controller.syncActiveSessionEffect();
  }, [activeAgentSession?.id, snapshot.activeAgentSessionId, controller]);

  React.useEffect(() => controller.mountAndSubscribe(), [controller]);

  React.useEffect(() => {
    controller.syncPersonalCasesDrafts();
  }, [personalCases, controller]);

  return {
    agentSessions: snapshot.agentSessions,
    addAgentSession: controller.addAgentSession,
    activeAgentSessionId: snapshot.activeAgentSessionId,
    setActiveAgentSessionId: controller.setActiveAgentSessionId,
    activeAgentSession,
    agentRunning: snapshot.agentRunning,
    agentStatusText: snapshot.agentStatusText,
    agentSessionsRef: controller.agentSessionsRef,
    agentRunningRef: controller.agentRunningRef,
    handleAgentSelectAttachedCase: controller.handleAgentSelectAttachedCase,
    syncDraftAttachedCase: controller.syncDraftAttachedCase,
    handleAgentNewChat: controller.handleAgentNewChat,
    handleAgentSelectSession: controller.handleAgentSelectSession,
    handleAgentDeleteSession: controller.handleAgentDeleteSession,
    handleAgentStop: controller.handleAgentStop,
    handleAgentSendMessage: controller.handleAgentSendMessage,
  };
}
