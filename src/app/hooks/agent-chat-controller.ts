import { readWebAiConfig } from '../../web/web-ai';
import { createEmptyAgentSession, loadActiveAgentSessionId, loadAgentSessions, saveActiveAgentSessionId, type AgentChatSession } from '../../web/web-agent-storage';
import { getActiveCaseId, type PersonalCase } from '../../web/workspace/cases-store';
import type { TopDomainId, WorkspaceRouteId } from '../workspace-catalog';
import { buildWorkspaceUrl } from '../workspace-router';
import { resolveInitialActiveSessionId, resolveInitialAgentSessions } from './agent-chat-reconcile';
import { sendAgentMessage, type RunningTurn } from './agent-chat-turn';
import { createAgentChatSessionRepository } from './agent-chat-session-repository';

export interface AgentChatViewSnapshot {
  agentSessions: AgentChatSession[];
  activeAgentSessionId: string;
  agentRunning: boolean;
  agentStatusText: string;
}

export interface AgentChatControllerOptions {
  initialChatSessionId?: string;
  activeRoute: WorkspaceRouteId;
  activeDomainHint: TopDomainId;
  personalCases: readonly PersonalCase[];
  onlineAiActive?: boolean;
  loadAgent: () => Promise<typeof import('../../web/web-agent')>;
}

/**
 * 纯 JS Agent 多轮对话控制器（集中承载非渲染状态、并发写锁调和与流式会话生命周期，零 React 依赖）。
 */
export function createAgentChatController(initialOptions: AgentChatControllerOptions) {
  let options = { ...initialOptions, onlineAiActive: initialOptions.onlineAiActive ?? false };
  let snapshotListener: ((snapshot: AgentChatViewSnapshot) => void) | undefined;

  const persistedSessionIds = { current: new Set<string>() };
  const selectedSessionRef = { current: options.initialChatSessionId ?? '' };
  const agentAbortRef = { current: null as AbortController | null };
  const mountedRef = { current: false };
  const runningTurn = { current: null as RunningTurn | null };
  const selectionRevisionRef = { current: 0 };

  const loadedSessions = loadAgentSessions();
  for (const session of loadedSessions) persistedSessionIds.current.add(session.id);
  const reuseStoredEmpty = Boolean(options.initialChatSessionId) || options.activeRoute === 'chat';
  const initialSessions = resolveInitialAgentSessions(loadedSessions, reuseStoredEmpty, getActiveCaseId());
  const initialActiveId = resolveInitialActiveSessionId(initialSessions, persistedSessionIds.current, {
    initialChatSessionId: options.initialChatSessionId,
    activeRoute: options.activeRoute,
    selected: options.initialChatSessionId ?? loadActiveAgentSessionId(),
    onlineAiActive: options.onlineAiActive,
  });
  selectedSessionRef.current = initialActiveId;

  const agentSessionsRef = { current: initialSessions };
  const agentRunningRef = { current: false };

  let snapshot: AgentChatViewSnapshot = {
    agentSessions: initialSessions,
    activeAgentSessionId: initialActiveId,
    agentRunning: false,
    agentStatusText: '',
  };

  const emitSnapshot = (patch: Partial<AgentChatViewSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    snapshotListener?.(snapshot);
  };

  const setSnapshotListener = (listener: (next: AgentChatViewSnapshot) => void) => {
    snapshotListener = listener;
  };

  const getSnapshot = () => snapshot;

  const getActiveSession = (): AgentChatSession | undefined => {
    const { agentSessions, activeAgentSessionId } = snapshot;
    return agentSessions.find((session) => session.id === activeAgentSessionId) ??
      agentSessions.find((session) => session.messages.length === 0) ?? agentSessions[0];
  };

  const updateOptions = (
    next: Pick<AgentChatControllerOptions, 'activeRoute' | 'activeDomainHint' | 'personalCases' | 'onlineAiActive'>,
  ) => {
    options = { ...options, ...next, onlineAiActive: next.onlineAiActive ?? false };
  };

  const replaceSessions = (sessions: AgentChatSession[]) => {
    const visible = sessions.length ? sessions : [createEmptyAgentSession(getActiveCaseId())];
    agentSessionsRef.current = visible;
    if (mountedRef.current) emitSnapshot({ agentSessions: visible });
  };

  const repository = createAgentChatSessionRepository({
    persistedSessionIds, selectedSessionRef, runningTurn, agentSessionsRef, replaceSessions,
  });

  const clearActiveTurn = (updateView: boolean) => {
    const controller = agentAbortRef.current;
    agentAbortRef.current = null;
    runningTurn.current = null;
    agentRunningRef.current = false;
    if (updateView) {
      emitSnapshot({ agentRunning: false, agentStatusText: '' });
    }
    return controller;
  };

  const handleAgentStop = () => {
    clearActiveTurn(true)?.abort();
  };

  const setActiveAgentSessionId = (id: string) => {
    if (id !== selectedSessionRef.current) {
      selectionRevisionRef.current++;
      if (agentAbortRef.current) handleAgentStop();
    }
    selectedSessionRef.current = id;
    emitSnapshot({ activeAgentSessionId: id });
  };

  const syncActiveSessionEffect = () => {
    const active = getActiveSession();
    if (!active) return;
    if (active.id !== snapshot.activeAgentSessionId) setActiveAgentSessionId(active.id);
    if (persistedSessionIds.current.has(active.id)) saveActiveAgentSessionId(active.id);
  };

  const mountAndSubscribe = () => {
    mountedRef.current = true;
    const unsubscribe = repository.subscribe(handleAgentStop);
    return () => {
      unsubscribe();
      mountedRef.current = false;
      clearActiveTurn(false)?.abort();
    };
  };

  const syncPersonalCasesDrafts = () => {
    const activeCaseId = getActiveCaseId();
    if (!activeCaseId || !options.personalCases.some((item) => item.id === activeCaseId)) return;
    repository.syncDraftAttachedCase(activeCaseId, true);
  };

  const handleAgentSelectAttachedCase = (caseId: string | null) => {
    const activeId = getActiveSession()?.id;
    const local = agentSessionsRef.current.find((session) => session.id === activeId);
    if (!local) return;
    repository.selectAttachedCase(local, caseId, () => {
      if (!agentAbortRef.current) return;
      runningTurn.current?.isRevoked();
      handleAgentStop();
    }, () => mountedRef.current);
  };

  const updateUrl = (id?: string) => {
    if (options.activeRoute !== 'chat' || typeof window === 'undefined') return;
    window.history.replaceState(window.history.state, '', buildWorkspaceUrl({
      route: 'chat',
      domainHint: options.activeDomainHint,
      chatSessionId: id,
    }));
  };

  const handleAgentNewChat = () => {
    if (agentAbortRef.current) return;
    const fresh = createEmptyAgentSession(getActiveSession()?.attachedCaseId ?? getActiveCaseId());
    repository.addAgentDraft(fresh);
    setActiveAgentSessionId(fresh.id);
    updateUrl();
  };

  const handleAgentSelectSession = (id: string) => {
    setActiveAgentSessionId(id);
    updateUrl(id);
  };

  const handleAgentDeleteSession = (id: string) => {
    if (agentAbortRef.current && id === getActiveSession()?.id) return;
    return repository.deleteSession(id);
  };

  const handleAgentSendMessage = (text: string) => sendAgentMessage(text, {
    selectedSessionRef,
    activeSessionId: getActiveSession()?.id,
    agentSessionsRef,
    agentAbortRef,
    runningTurn,
    ...repository.turnStorage,
    selectionRevisionRef,
    mountedRef,
    personalCases: options.personalCases,
    replaceSessions,
    clearActiveTurn,
    setAgentStatusText: (agentStatusText) => emitSnapshot({ agentStatusText }),
    updateUrl,
    readConfig: readWebAiConfig,
    loadAgent: options.loadAgent,
    startTurn: (controller) => {
      agentAbortRef.current = controller;
      agentRunningRef.current = true;
      emitSnapshot({ agentRunning: true, agentStatusText: '正在思考并选择合适工具…' });
    },
  });

  return {
    setSnapshotListener,
    getSnapshot,
    getActiveSession,
    updateOptions,
    syncActiveSessionEffect,
    mountAndSubscribe,
    syncPersonalCasesDrafts,
    agentSessionsRef,
    agentRunningRef,
    addAgentSession: repository.addAgentSession,
    setActiveAgentSessionId,
    handleAgentSelectAttachedCase,
    syncDraftAttachedCase: repository.syncDraftAttachedCase,
    handleAgentNewChat,
    handleAgentSelectSession,
    handleAgentDeleteSession,
    handleAgentStop,
    handleAgentSendMessage,
  };
}
