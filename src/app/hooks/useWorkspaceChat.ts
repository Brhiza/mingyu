import * as React from 'react';
import { toast } from '../../components/ui/toast';
import { createEmptyAgentSession } from '../../web/agent-empty-session';
import type { AgentChatSession } from '../../web/web-agent-storage';
import { getActiveCaseId } from '../../web/workspace/cases-store';
import { isChatAgentActive, isWebAiConfigured, isWebAiEnabled, subscribeWebAiConfig } from '../../web/web-ai-core';
import type { AgentChatViewSnapshot, createAgentChatController } from './agent-chat-controller';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import type { useCasesStore } from './useCasesStore';

const readWebAiReady = () => isWebAiEnabled() && isWebAiConfigured();
const loadWebAgent = () => import('../../web/web-agent');
const loadControllerModule = () => import('./agent-chat-controller');
type AgentController = ReturnType<typeof createAgentChatController>;

function createInitialDraftSnapshot(): AgentChatViewSnapshot {
  const draft = createEmptyAgentSession(getActiveCaseId());
  return {
    agentSessions: [draft],
    activeAgentSessionId: draft.id,
    agentRunning: false,
    agentStatusText: '',
  };
}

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
  const [snapshot, setSnapshot] = React.useState<AgentChatViewSnapshot>(createInitialDraftSnapshot);

  const snapshotRef = React.useRef(snapshot);
  const controllerRef = React.useRef<AgentController | null>(null);
  const controllerPromiseRef = React.useRef<Promise<AgentController | null> | null>(null);
  const mountedRef = React.useRef(false);
  const cleanupRef = React.useRef<(() => void) | null>(null);
  const optionsRef = React.useRef({ activeRoute, activeDomainHint, personalCases, onlineAiActive });
  optionsRef.current = { activeRoute, activeDomainHint, personalCases, onlineAiActive };
  const agentSessionsRef = React.useRef<AgentChatSession[]>(snapshot.agentSessions);
  const agentRunningRef = React.useRef(false);
  const pendingSessionIdRef = React.useRef<string | undefined>(initialLocation.chatSessionId);
  const pendingSelectionOverrideRef = React.useRef(false);
  const pendingDraftCaseRef = React.useRef<string | null | undefined>(undefined);
  const pendingAddedSessionsRef = React.useRef<AgentChatSession[]>([]);

  React.useEffect(() => {
    const syncWebAiReady = () => {
      setWebAiReady(readWebAiReady());
      setOnlineAiActive(isChatAgentActive());
    };
    return subscribeWebAiConfig(syncWebAiReady);
  }, []);

  const applySnapshot = React.useCallback((next: AgentChatViewSnapshot) => {
    snapshotRef.current = next;
    agentSessionsRef.current = next.agentSessions;
    agentRunningRef.current = next.agentRunning;
    if (mountedRef.current) setSnapshot(next);
  }, []);

  const ensureController = React.useCallback((): Promise<AgentController | null> => {
    if (controllerRef.current) return Promise.resolve(controllerRef.current);
    if (controllerPromiseRef.current) return controllerPromiseRef.current;
    const promise = loadControllerModule()
      .then(({ createAgentChatController: create }) => {
        if (!mountedRef.current) return null;
        const opts = optionsRef.current;
        const ctrl = create({
          initialChatSessionId: pendingSessionIdRef.current,
          activeRoute: opts.activeRoute,
          activeDomainHint: opts.activeDomainHint,
          personalCases: opts.personalCases,
          onlineAiActive: opts.onlineAiActive,
          loadAgent: loadWebAgent,
        });
        controllerRef.current = ctrl;
        ctrl.setSnapshotListener(applySnapshot);
        cleanupRef.current = ctrl.mountAndSubscribe();
        const pendingAdded = pendingAddedSessionsRef.current.splice(0);
        for (const session of pendingAdded) {
          if (session.messages.length > 0) ctrl.addAgentSession(session);
        }
        if (pendingDraftCaseRef.current !== undefined) {
          const pendingCase = pendingDraftCaseRef.current;
          pendingDraftCaseRef.current = undefined;
          ctrl.handleAgentSelectAttachedCase(pendingCase);
        }
        if (pendingSelectionOverrideRef.current && pendingSessionIdRef.current) {
          ctrl.setActiveAgentSessionId(pendingSessionIdRef.current);
        }
        pendingSelectionOverrideRef.current = false;
        pendingSessionIdRef.current = undefined;
        applySnapshot(ctrl.getSnapshot());
        ctrl.syncPersonalCasesDrafts();
        ctrl.syncActiveSessionEffect();
        return ctrl;
      })
      .catch(() => {
        if (mountedRef.current) toast.error('对话模块加载失败，请稍后重试。');
        return null;
      })
      .finally(() => {
        if (controllerPromiseRef.current === promise) controllerPromiseRef.current = null;
      });
    controllerPromiseRef.current = promise;
    return promise;
  }, [applySnapshot]);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cleanupRef.current?.();
      cleanupRef.current = null;
      controllerRef.current = null;
    };
  }, []);

  const needsFullChat = Boolean(initialLocation.chatSessionId)
    || activeRoute === 'chat'
    || activeRoute === 'history'
    || activeRoute === 'me';

  React.useEffect(() => {
    if (needsFullChat) void ensureController();
  }, [needsFullChat, ensureController]);

  React.useLayoutEffect(() => {
    controllerRef.current?.updateOptions({ activeRoute, activeDomainHint, personalCases, onlineAiActive });
  }, [activeRoute, activeDomainHint, personalCases, onlineAiActive]);

  const activeAgentSession = controllerRef.current
    ? controllerRef.current.getActiveSession()
    : (snapshot.agentSessions.find((session) => session.id === snapshot.activeAgentSessionId)
      ?? snapshot.agentSessions.find((session) => session.messages.length === 0)
      ?? snapshot.agentSessions[0]);

  React.useEffect(() => {
    controllerRef.current?.syncActiveSessionEffect();
  }, [activeAgentSession?.id, snapshot.activeAgentSessionId]);

  React.useEffect(() => {
    controllerRef.current?.syncPersonalCasesDrafts();
  }, [personalCases]);

  const addAgentSession = React.useCallback((session: AgentChatSession) => {
    if (controllerRef.current) {
      controllerRef.current.addAgentSession(session);
      return;
    }
    pendingAddedSessionsRef.current.push(session);
    applySnapshot({
      ...snapshotRef.current,
      agentSessions: [session, ...agentSessionsRef.current.filter((item) => item.id !== session.id)],
    });
  }, [applySnapshot]);

  const setActiveAgentSessionId = React.useCallback((id: string) => {
    if (controllerRef.current) {
      controllerRef.current.setActiveAgentSessionId(id);
      return;
    }
    pendingSessionIdRef.current = id || undefined;
    pendingSelectionOverrideRef.current = Boolean(id);
    applySnapshot({ ...snapshotRef.current, activeAgentSessionId: id });
  }, [applySnapshot]);

  const handleAgentSelectAttachedCase = React.useCallback((caseId: string | null) => {
    if (controllerRef.current) {
      controllerRef.current.handleAgentSelectAttachedCase(caseId);
      return;
    }
    pendingDraftCaseRef.current = caseId;
    const activeId = snapshotRef.current.activeAgentSessionId;
    const nextSessions = agentSessionsRef.current.map((session) =>
      session.id === activeId ? { ...session, attachedCaseId: caseId } : session);
    applySnapshot({ ...snapshotRef.current, agentSessions: nextSessions });
  }, [applySnapshot]);

  const syncDraftAttachedCase = React.useCallback((caseId: string | null, fillMissing = false) => {
    if (controllerRef.current) {
      controllerRef.current.syncDraftAttachedCase(caseId, fillMissing);
      return;
    }
    const shouldUpdate = (session: AgentChatSession) =>
      session.messages.length === 0 && (fillMissing ? session.attachedCaseId == null : session.attachedCaseId !== caseId);
    if (!agentSessionsRef.current.some(shouldUpdate)) return;
    const nextSessions = agentSessionsRef.current.map((session) =>
      shouldUpdate(session) ? { ...session, attachedCaseId: caseId } : session);
    applySnapshot({ ...snapshotRef.current, agentSessions: nextSessions });
  }, [applySnapshot]);

  const handleAgentNewChat = React.useCallback(() => {
    if (controllerRef.current) {
      controllerRef.current.handleAgentNewChat();
      return;
    }
    void ensureController().then((ctrl) => ctrl?.handleAgentNewChat());
  }, [ensureController]);

  const handleAgentSelectSession = React.useCallback((id: string) => {
    if (controllerRef.current) {
      controllerRef.current.handleAgentSelectSession(id);
      return;
    }
    pendingSessionIdRef.current = id;
    pendingSelectionOverrideRef.current = true;
    applySnapshot({ ...snapshotRef.current, activeAgentSessionId: id });
    void ensureController().then((ctrl) => ctrl?.handleAgentSelectSession(id));
  }, [applySnapshot, ensureController]);

  const handleAgentDeleteSession = React.useCallback((id: string) => {
    if (controllerRef.current) return controllerRef.current.handleAgentDeleteSession(id);
    return ensureController().then((ctrl) => ctrl?.handleAgentDeleteSession(id));
  }, [ensureController]);

  const handleAgentStop = React.useCallback(() => {
    controllerRef.current?.handleAgentStop();
  }, []);

  const handleAgentSendMessage = React.useCallback(async (text: string) => {
    const ctrl = await ensureController();
    await ctrl?.handleAgentSendMessage(text);
  }, [ensureController]);

  return {
    webAiReady,
    agentSessions: snapshot.agentSessions,
    addAgentSession,
    activeAgentSessionId: snapshot.activeAgentSessionId,
    setActiveAgentSessionId,
    activeAgentSession,
    agentRunning: snapshot.agentRunning,
    agentStatusText: snapshot.agentStatusText,
    agentSessionsRef,
    agentRunningRef,
    handleAgentSelectAttachedCase,
    syncDraftAttachedCase,
    handleAgentNewChat,
    handleAgentSelectSession,
    handleAgentDeleteSession,
    handleAgentStop,
    handleAgentSendMessage,
  };
}
