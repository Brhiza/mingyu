import { onStorageChange } from '../../web/browser-storage';
import * as React from 'react';
import { toast } from '../../components/ui/toast';
import { readWebAiConfig } from '../../web/web-ai';
import { getActiveCaseId, type PersonalCase } from '../../web/workspace/cases-store';
import { PERSONAL_CASES_STORAGE_KEY } from '../../web/workspace/case-codec';
import {
  createEmptyAgentSession,
  loadAgentSessions,
  loadActiveAgentSessionId,
  readAttachmentVersion,
  readStoredAgentSessions,
  saveActiveAgentSessionId,
  commitAgentSessions,
  setAgentSessionAttachedCase,
  withAgentSessionWriteLock,
  onAgentSessionsChange,
  type AgentChatSession,
} from '../../web/web-agent-storage';
import type { TopDomainId, WorkspaceRouteId } from '../workspace-catalog';
import { buildWorkspaceUrl } from '../workspace-router';
import { hasTurnMessages, sendAgentMessage, type AttachmentOverride, type RunningTurn } from './agent-chat-turn';

export interface UseAgentChatOptions {
  initialChatSessionId?: string;
  activeRoute: WorkspaceRouteId;
  activeDomainHint: TopDomainId;
  personalCases: readonly PersonalCase[];
  onlineAiActive?: boolean;
}

type SessionUpdate = (current: AgentChatSession[]) => AgentChatSession[];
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
  const persistedSessionIds = React.useRef(new Set<string>());
  const selectedSessionRef = React.useRef(initialChatSessionId ?? '');
  const pendingNewSessionIds = React.useRef(new Set<string>());
  const pendingDraftSends = React.useRef(new Map<string, AbortController>());
  const pendingTurnWrites = React.useRef<Array<{ sessionId: string; update: SessionUpdate }>>([]);
  const attachmentOverrides = React.useRef(new Map<string, AttachmentOverride>());
  const reuseStoredEmpty = Boolean(initialChatSessionId) || activeRoute === 'chat';
  const [agentSessions, setAgentSessions] = React.useState<AgentChatSession[]>(() => {
    const loaded = loadAgentSessions();
    for (const session of loaded) persistedSessionIds.current.add(session.id);
    if (reuseStoredEmpty && loaded.some((s) => s.messages.length === 0)) return loaded;
    return [createEmptyAgentSession(getActiveCaseId()), ...loaded];
  });

  const [activeAgentSessionId, setSessionId] = React.useState<string>(() => {
    const selected = initialChatSessionId ?? loadActiveAgentSessionId();
    const saved = (session: AgentChatSession) => persistedSessionIds.current.has(session.id);
    const selectedSession = selected && persistedSessionIds.current.has(selected)
      ? agentSessions.find((session) => session.id === selected)
      : undefined;
    const validId = initialChatSessionId
      ? selectedSession?.id ?? ''
      : activeRoute === 'chat'
        ? selectedSession?.id ?? agentSessions.find((session) => saved(session) && !session.messages.length)?.id ?? ''
        : onlineAiActive && selectedSession && selectedSession.messages.length > 0
          ? selectedSession.id
          : '';
    selectedSessionRef.current = validId;
    return validId;
  });

  const [agentRunning, setAgentRunning] = React.useState(false);
  const [agentStatusText, setAgentStatusText] = React.useState('');
  const agentAbortRef = React.useRef<AbortController | null>(null);
  const agentSessionsRef = React.useRef(agentSessions);
  const mountedRef = React.useRef(false);
  const writingSessions = React.useRef(false);
  const runningTurn = React.useRef<RunningTurn | null>(null);
  const replaceSessions = React.useCallback((sessions: AgentChatSession[]) => {
    const visible = sessions.length ? sessions : [createEmptyAgentSession(getActiveCaseId())];
    agentSessionsRef.current = visible;
    if (mountedRef.current) setAgentSessions(visible);
  }, []);

  const reconcileStoredAttachments = React.useCallback((stored: AgentChatSession[]) => {
    // Remember previously saved IDs so an external deletion cannot revive them as drafts.
    for (const { id } of stored) {
      persistedSessionIds.current.add(id);
      pendingNewSessionIds.current.delete(id);
    }
    if (!attachmentOverrides.current.size) return;
    const storedById = new Map(stored.map((session) => [session.id, session]));
    for (const [id, intent] of attachmentOverrides.current) {
      const session = storedById.get(id);
      const superseded = session
        ? readAttachmentVersion(session) !== intent.baseAttachmentVersion || session.attachedCaseId !== intent.baseAttachedCaseId
        : persistedSessionIds.current.has(id);
      if (superseded) attachmentOverrides.current.delete(id);
    }
  }, []);

  const applyAttachmentOverrides = React.useCallback((sessions: AgentChatSession[], commit = false) => {
    if (!attachmentOverrides.current.size) return sessions;
    let changed = false;
    const updated = sessions.map((session) => {
      const intent = attachmentOverrides.current.get(session.id);
      if (!intent) return session;
      if (commit) {
        changed = true;
        return setAgentSessionAttachedCase(session, intent.caseId);
      }
      if (session.attachedCaseId === intent.caseId) return session;
      changed = true;
      return { ...session, attachedCaseId: intent.caseId };
    });
    return changed ? updated : sessions;
  }, []);

  const preserveLocalDrafts = React.useCallback((sessions: AgentChatSession[], deletedSessionId?: string) => {
    const sessionIds = new Set(sessions.map(({ id }) => id));
    const drafts = agentSessionsRef.current.filter(({ id, messages }) =>
      id !== deletedSessionId && !sessionIds.has(id) && !persistedSessionIds.current.has(id) &&
      (messages.length > 0 || attachmentOverrides.current.has(id) || pendingNewSessionIds.current.has(id) ||
        pendingDraftSends.current.get(id)?.signal.aborted === false));
    return drafts.length ? [...sessions, ...drafts] : sessions;
  }, []);

  const preserveStreamingTurn = React.useCallback((sessions: AgentChatSession[]) => {
    const turn = runningTurn.current;
    if (!turn) return sessions;
    const local = agentSessionsRef.current.find((session) => session.id === turn.sessionId);
    const pending = local?.messages.find((message) => message.id === turn.messageId);
    if (pending?.status !== 'streaming') return sessions;
    return sessions.map((session) => session.id === turn.sessionId ? {
      ...session,
      messages: session.messages.map((message) =>
        message.id === pending.id && (message.status === 'stopped' || message.status === 'streaming') ? pending : message),
    } : session);
  }, []);

  const replayPendingTurns = React.useCallback((stored: AgentChatSession[]) => {
    // 按原写入顺序重放占位和结算。锚点已被删除的操作会原样返回当前会话。
    let current = stored;
    pendingTurnWrites.current = pendingTurnWrites.current.filter(({ update }) => {
      const next = update(current);
      if (next === current) return false;
      current = next;
      return true;
    });
    return current;
  }, []);

  const reconcileSessions = React.useCallback((stored: AgentChatSession[]) => {
    reconcileStoredAttachments(stored);
    return replayPendingTurns(applyAttachmentOverrides(stored));
  }, [applyAttachmentOverrides, reconcileStoredAttachments, replayPendingTurns]);

  const commitSessions = React.useCallback((
    update: SessionUpdate,
    { retryTurnFor, deletedSessionId }: { retryTurnFor?: string; deletedSessionId?: string } = {},
  ) => withAgentSessionWriteLock(() => {
    writingSessions.current = true;
    try {
      let base: AgentChatSession[] | undefined;
      let edited: AgentChatSession[] | undefined;
      let committed: AgentChatSession[] | undefined;
      let storedBefore: AgentChatSession[] | undefined;
      const saved = commitAgentSessions((stored) => {
        storedBefore = stored;
        base = reconcileSessions(stored);
        edited = update(base);
        // Retry explicit selections alongside queued turn writes.
        committed = applyAttachmentOverrides(edited, true);
        return committed;
      });
      let changed = committed !== storedBefore || edited !== base;
      let next: AgentChatSession[];
      if (saved && !Array.isArray(saved)) {
        toast.error('对话已达 25 条，请清理旧对话后重试。');
        return false;
      }
      if (saved) {
        pendingTurnWrites.current = [];
        // Turns using a pending selection may follow the version written by that exact intent.
        for (const session of saved) {
          const intent = attachmentOverrides.current.get(session.id);
          const version = readAttachmentVersion(session);
          if (intent && session.attachedCaseId === intent.caseId && version !== intent.baseAttachmentVersion) {
            intent.committedAttachmentVersion = version;
          }
        }
        // The committed version retires the override before storage events are handled again.
        reconcileStoredAttachments(saved);
        const selected = selectedSessionRef.current;
        if (saved.some(({ id }) => id === selected)) saveActiveAgentSessionId(selected);
        const retained = new Set(saved.map((session) => session.id));
        next = (committed ?? saved).filter((session) => retained.has(session.id));
      } else {
        const current = agentSessionsRef.current;
        next = edited ?? update(current);
        changed ||= !edited && next !== current;
        if (retryTurnFor && changed) pendingTurnWrites.current.push({ sessionId: retryTurnFor, update });
      }
      replaceSessions(preserveStreamingTurn(applyAttachmentOverrides(preserveLocalDrafts(next, deletedSessionId))));
      return saved !== null || !changed;
    } finally {
      writingSessions.current = false;
    }
  }), [applyAttachmentOverrides, preserveLocalDrafts, preserveStreamingTurn, reconcileSessions, reconcileStoredAttachments, replaceSessions]);

  const addAgentDraft = React.useCallback((session: AgentChatSession) => {
    pendingNewSessionIds.current.add(session.id);
    replaceSessions([session, ...agentSessionsRef.current.filter((item) => item.id !== session.id)]);
  }, [replaceSessions]);

  const addAgentSession = React.useCallback((session: AgentChatSession) => {
    addAgentDraft(session);
    const hasPendingAttachment = [...attachmentOverrides.current.keys()].some((id) => persistedSessionIds.current.has(id));
    if (pendingTurnWrites.current.length || hasPendingAttachment) {
      // Resume earlier writes for existing conversations without committing the new draft.
      void commitSessions((current) => current).catch(() => toast.error('对话更改暂未保存，请检查浏览器存储。'));
    }
  }, [addAgentDraft, commitSessions]);

  const updateSession = React.useCallback((
    id: string,
    update: (session: AgentChatSession) => AgentChatSession,
    options?: { draft?: AgentChatSession; retryTurn?: boolean },
  ) => {
    return commitSessions((current) => {
      const session = current.find((session) => session.id === id);
      if (session) {
        const updated = update(session);
        return updated === session ? current : current.map((item) => item.id === id ? updated : item);
      }
      const draft = options?.draft;
      if (!draft || persistedSessionIds.current.has(id)) return current;
      const currentDraft = applyAttachmentOverrides([draft])[0];
      const updated = update(currentDraft);
      return updated === currentDraft ? current : [updated, ...current];
    }, options?.retryTurn ? { retryTurnFor: id } : undefined);
  }, [applyAttachmentOverrides, commitSessions]);
  const agentRunningRef = React.useRef(agentRunning);
  const clearActiveTurn = React.useCallback((updateView: boolean) => {
    const controller = agentAbortRef.current;
    agentAbortRef.current = null;
    runningTurn.current = null;
    agentRunningRef.current = false;
    if (updateView) {
      setAgentRunning(false);
      setAgentStatusText('');
    }
    return controller;
  }, []);
  const handleAgentStop = React.useCallback(() => {
    clearActiveTurn(true)?.abort();
  }, [clearActiveTurn]);
  const selectionRevisionRef = React.useRef(0);
  const setActiveAgentSessionId = React.useCallback((id: string) => {
    if (id !== selectedSessionRef.current) {
      selectionRevisionRef.current++;
      if (agentAbortRef.current) handleAgentStop();
    }
    selectedSessionRef.current = id;
    setSessionId(id);
  }, [handleAgentStop]);

  const activeAgentSession = agentSessions.find((session) => session.id === activeAgentSessionId) ??
    agentSessions.find((session) => session.messages.length === 0) ?? agentSessions[0];

  React.useEffect(() => {
    if (!activeAgentSession) return;
    const { id } = activeAgentSession;
    if (id !== activeAgentSessionId) setActiveAgentSessionId(id);
    if (persistedSessionIds.current.has(id)) saveActiveAgentSessionId(id);
  }, [activeAgentSession?.id, activeAgentSessionId, setActiveAgentSessionId]);

  React.useEffect(() => {
    mountedRef.current = true;
    const sync = () => {
      if (writingSessions.current) return;
      const stored = readStoredAgentSessions();
      if (!stored) return;
      const current = preserveLocalDrafts(reconcileSessions(stored));
      const turn = runningTurn.current;
      if (turn) {
        const session = current.find(({ id }) => id === turn.sessionId);
        if (turn.isRevoked() || !session ||
          !hasTurnMessages(session, turn.userId, turn.messageId)) {
          handleAgentStop();
        }
      }
      replaceSessions(preserveStreamingTurn(current));
    };
    const unsubscribe = onAgentSessionsChange(sync);
    const unsubscribeCase = onStorageChange([PERSONAL_CASES_STORAGE_KEY], [], () => {
      if (runningTurn.current) sync();
    });
    return () => {
      unsubscribe();
      unsubscribeCase();
      mountedRef.current = false;
      clearActiveTurn(false)?.abort();
    };
  }, [clearActiveTurn, handleAgentStop, preserveLocalDrafts, preserveStreamingTurn, reconcileSessions, replaceSessions]);

  React.useEffect(() => {
    const activeCaseId = getActiveCaseId();
    if (!activeCaseId || !personalCases.some((item) => item.id === activeCaseId)) return;
    const isSyncableDraft = (session: AgentChatSession) =>
      !persistedSessionIds.current.has(session.id) &&
      session.messages.length === 0 &&
      session.attachedCaseId == null &&
      !attachmentOverrides.current.has(session.id);
    if (!agentSessionsRef.current.some(isSyncableDraft)) return;
    replaceSessions(agentSessionsRef.current.map((session) =>
      isSyncableDraft(session) ? { ...session, attachedCaseId: activeCaseId } : session,
    ));
  }, [personalCases, replaceSessions]);

  const syncDraftAttachedCase = React.useCallback((caseId: string | null) => {
    const isAutoSyncDraft = (session: AgentChatSession) =>
      !persistedSessionIds.current.has(session.id) &&
      session.messages.length === 0 &&
      !attachmentOverrides.current.has(session.id) &&
      session.attachedCaseId !== caseId;
    if (!agentSessionsRef.current.some(isAutoSyncDraft)) return;
    replaceSessions(agentSessionsRef.current.map((session) =>
      isAutoSyncDraft(session) ? { ...session, attachedCaseId: caseId } : session,
    ));
  }, [replaceSessions]);

  const handleAgentSelectAttachedCase = React.useCallback(
    (caseId: string | null) => {
      const local = agentSessionsRef.current.find((session) => session.id === activeAgentSession?.id);
      if (!local) return;
      const stored = readStoredAgentSessions();
      if (stored) reconcileStoredAttachments(stored);
      const base = stored?.find(({ id }) => id === local.id) ?? local;
      const intent: AttachmentOverride = {
        caseId,
        baseAttachmentVersion: readAttachmentVersion(base),
        baseAttachedCaseId: base.attachedCaseId,
      };
      attachmentOverrides.current.set(local.id, intent);
      replaceSessions(applyAttachmentOverrides(agentSessionsRef.current));
      if (local.attachedCaseId !== caseId && agentAbortRef.current) {
        runningTurn.current?.isRevoked();
        handleAgentStop();
      }
      const notifyFailure = () => {
        if (mountedRef.current && attachmentOverrides.current.get(local.id) === intent) {
          toast.error('档案选择暂未保存到浏览器。当前页面仍采用新选择，重新打开前请确认已保存。');
        }
      };
      if (persistedSessionIds.current.has(local.id)) {
        void commitSessions((current) => current).then(notifyFailure, notifyFailure);
      }
    },
    [activeAgentSession, applyAttachmentOverrides, commitSessions, handleAgentStop, reconcileStoredAttachments, replaceSessions],
  );

  const updateUrl = React.useCallback((id?: string) => {
    if (activeRoute !== 'chat' || typeof window === 'undefined') return;
    window.history.replaceState(window.history.state, '', buildWorkspaceUrl({
      route: 'chat', domainHint: activeDomainHint, chatSessionId: id,
    }));
  }, [activeDomainHint, activeRoute]);

  const handleAgentNewChat = React.useCallback(() => {
    if (agentAbortRef.current) return;
    const fresh = createEmptyAgentSession(activeAgentSession?.attachedCaseId ?? getActiveCaseId());
    addAgentDraft(fresh);
    setActiveAgentSessionId(fresh.id);
    updateUrl();
  }, [activeAgentSession?.attachedCaseId, addAgentDraft, setActiveAgentSessionId, updateUrl]);

  const handleAgentSelectSession = React.useCallback((id: string) => {
    setActiveAgentSessionId(id);
    updateUrl(id);
  }, [setActiveAgentSessionId, updateUrl]);

  const handleAgentDeleteSession = React.useCallback(
    (id: string) => {
      if (agentAbortRef.current && id === activeAgentSession?.id) return;
      if (!persistedSessionIds.current.has(id)) {
        pendingNewSessionIds.current.delete(id);
        attachmentOverrides.current.delete(id);
        replaceSessions(agentSessionsRef.current.filter((session) => session.id !== id));
        return;
      }
      return commitSessions((current) => {
        pendingNewSessionIds.current.delete(id);
        attachmentOverrides.current.delete(id);
        pendingTurnWrites.current = pendingTurnWrites.current.filter((turn) => turn.sessionId !== id);
        const filtered = current.filter((session) => session.id !== id);
        return filtered.length !== current.length ? filtered : current;
      }, { deletedSessionId: id });
    },
    [activeAgentSession?.id, commitSessions, replaceSessions],
  );

  const handleAgentSendMessage = React.useCallback((text: string) => sendAgentMessage(text, {
    selectedSessionRef, activeSessionId: activeAgentSession?.id, agentSessionsRef, agentAbortRef, runningTurn,
    pendingDraftSends, persistedSessionIds, attachmentOverrides, selectionRevisionRef, mountedRef,
    reconcileStoredAttachments, personalCases, updateSession, replaceSessions, clearActiveTurn, setAgentStatusText,
    updateUrl, readConfig: readWebAiConfig, loadAgent: () => import('../../web/web-agent'),
    startTurn: (controller) => {
      agentAbortRef.current = controller;
      agentRunningRef.current = true;
      setAgentRunning(true);
      setAgentStatusText('正在思考并选择合适工具…');
    },
  }), [activeAgentSession?.id, clearActiveTurn, personalCases, reconcileStoredAttachments, replaceSessions, updateSession, updateUrl]);

  return {
    agentSessions, addAgentSession, activeAgentSessionId, setActiveAgentSessionId, activeAgentSession, agentRunning,
    agentStatusText, agentSessionsRef, agentRunningRef, handleAgentSelectAttachedCase, syncDraftAttachedCase, handleAgentNewChat,
    handleAgentSelectSession, handleAgentDeleteSession, handleAgentStop, handleAgentSendMessage,
  };
}
