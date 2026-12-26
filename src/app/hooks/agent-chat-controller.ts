import { createClientId } from '../../lib/client-id';
import { toast } from '../../components/ui/toast';
import { readWebAiConfig } from '../../web/web-ai-core';
import { createEmptyAgentSession, loadActiveAgentSessionId, loadAgentSessions, readAttachmentVersion, saveActiveAgentSessionId, type AgentChatMessage, type AgentChatSession } from '../../web/web-agent-storage';
import { getActiveCaseId, readStoredPersonalCaseAvailability, type PersonalCase } from '../../web/workspace/cases-store';
import type { TopDomainId, WorkspaceRouteId } from '../workspace-catalog';
import { buildWorkspaceUrl } from '../workspace-router';
import { hasTurnMessages, resolveInitialActiveSessionId, resolveInitialAgentSessions, type RunningTurn, type StartingAgentAttachment } from './agent-chat-reconcile';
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
  loadTurn?: () => Promise<typeof import('./agent-chat-turn')>;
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

  const startTurn = (controller: AbortController) => {
    agentAbortRef.current = controller;
    agentRunningRef.current = true;
    emitSnapshot({ agentRunning: true, agentStatusText: '正在思考并选择合适工具…' });
  };

  const getActiveAbort = (): AbortController | null => agentAbortRef.current;

  const handleAgentSendMessage = async (text: string) => {
    const trimmed = text.trim();
    const selectedId = selectedSessionRef.current || getActiveSession()?.id;
    const localSession = agentSessionsRef.current.find(({ id }) => id === selectedId);
    if (!trimmed || getActiveAbort() || !localSession) return;

    const sessionId = localSession.id;
    const selectionRevision = selectionRevisionRef.current;
    const personalCases = options.personalCases;
    const { pendingDraftSends, persistedSessionIds, attachmentOverrides, updateSession } = repository.turnStorage;
    const draft = localSession.messages.length === 0 && !persistedSessionIds.current.has(sessionId) ? localSession : undefined;
    const hasPersonalCaseStorage = readStoredPersonalCaseAvailability().hasStorage;
    const nowIso = new Date().toISOString();
    const turnId = createClientId();
    const userMsg: AgentChatMessage = { id: `u_${turnId}`, role: 'user', content: trimmed, createdAt: nowIso };
    const assistantMsgId = `a_${turnId}`;
    const assistantPlaceholder: AgentChatMessage = {
      id: assistantMsgId, role: 'assistant', content: '', createdAt: nowIso, toolTraces: [], status: 'streaming',
    };
    const nextTitle = trimmed.slice(0, 18) + (trimmed.length > 18 ? '…' : '');
    const config = readWebAiConfig();
    const abortController = new AbortController();
    // 保持同步置位与写锁排队契约：同栈置 agentRunningRef、登记 pendingDraftSends 并发起 FIFO 写锁
    startTurn(abortController);

    let priorApiHistory = localSession.apiHistory;
    let startingAttachment: StartingAgentAttachment | undefined;
    if (draft) pendingDraftSends.current.set(sessionId, abortController);
    const savedStartPromise = updateSession(sessionId, (session) => {
      if (session.messages.some(({ id }) => id === userMsg.id || id === assistantMsgId)) return session;
      const stopped = abortController.signal.aborted;
      const selectionChanged = selectionRevisionRef.current !== selectionRevision;
      if (!startingAttachment && (!mountedRef.current || selectionChanged || (stopped && draft))) {
        return session;
      }
      if (!startingAttachment && !stopped) {
        priorApiHistory = session.apiHistory;
        const record = personalCases.find(({ id }) => id === session.attachedCaseId) ?? null;
        startingAttachment = {
          caseId: session.attachedCaseId,
          version: readAttachmentVersion(session),
          record,
          override: attachmentOverrides.current.get(sessionId),
        };
        if (record) userMsg.attachedCaseName = record.name;
      }
      return {
        ...session,
        title: session.messages.length === 0 ? nextTitle : session.title,
        updatedAt: nowIso,
        messages: [...session.messages, userMsg, {
          ...assistantPlaceholder,
          status: stopped ? 'stopped' : 'streaming',
          turnSequence: session.messages.length + 1,
        }],
      };
    }, { draft, retryTurn: true }).finally(() => {
      if (pendingDraftSends.current.get(sessionId) === abortController) {
        pendingDraftSends.current.delete(sessionId);
      }
    });

    const settlePlaceholder = async (status: 'stopped' | 'error', errorMessage?: string) => {
      try {
        await updateSession(sessionId, (session) => {
          if (!hasTurnMessages(session, userMsg.id, assistantMsgId)) return session;
          return {
            ...session,
            updatedAt: new Date().toISOString(),
            messages: session.messages.map((message) =>
              message.id === assistantMsgId ? { ...message, status, errorMessage } : message),
          };
        }, { retryTurn: true });
      } catch {
        if (getActiveAbort() === abortController && mountedRef.current) toast.error('对话未能保存，请稍后重试。');
      }
    };

    const turnPromise = options.loadTurn ? options.loadTurn() : import('./agent-chat-turn');
    const [turnResult, savedStartResult] = await Promise.allSettled([turnPromise, savedStartPromise]);

    if (savedStartResult.status === 'rejected') {
      if (getActiveAbort() === abortController) {
        clearActiveTurn(true);
        if (mountedRef.current) toast.error('对话未能保存，请稍后重试。');
      }
      return;
    }

    const savedStart = savedStartResult.value;
    if (turnResult.status === 'rejected') {
      if (startingAttachment) {
        await settlePlaceholder(
          abortController.signal.aborted ? 'stopped' : 'error',
          abortController.signal.aborted ? undefined : '对话模块加载失败，请稍后重试。',
        );
      }
      if (getActiveAbort() === abortController) {
        clearActiveTurn(true);
        if (mountedRef.current) toast.error('对话模块加载失败，请稍后重试。');
      }
      return;
    }

    if (!startingAttachment && savedStart) {
      if (getActiveAbort() === abortController) clearActiveTurn(true);
      return;
    }

    if (abortController.signal.aborted || getActiveAbort() !== abortController) {
      if (startingAttachment && agentSessionsRef.current.some((session) =>
        session.id === sessionId && hasTurnMessages(session, userMsg.id, assistantMsgId))) {
        await settlePlaceholder('stopped');
      }
      if (getActiveAbort() === abortController) clearActiveTurn(true);
      return;
    }

    if (!startingAttachment || !agentSessionsRef.current.some((session) =>
      session.id === sessionId && hasTurnMessages(session, userMsg.id, assistantMsgId))) {
      clearActiveTurn(true);
      return;
    }

    await turnResult.value.sendAgentMessage(trimmed, {
      selectedSessionRef,
      activeSessionId: sessionId,
      agentSessionsRef,
      agentAbortRef,
      runningTurn,
      ...repository.turnStorage,
      selectionRevisionRef,
      mountedRef,
      personalCases,
      replaceSessions,
      clearActiveTurn,
      setAgentStatusText: (agentStatusText) => emitSnapshot({ agentStatusText }),
      updateUrl,
      readConfig: readWebAiConfig,
      loadAgent: options.loadAgent,
      startTurn,
      prestarted: {
        abortController, sessionId, selectionRevision, trimmed, draft, savedStart,
        config, hasPersonalCaseStorage, nowIso, userMsg, assistantMsgId, assistantPlaceholder,
        priorApiHistory, startingAttachment,
      },
    });
  };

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
