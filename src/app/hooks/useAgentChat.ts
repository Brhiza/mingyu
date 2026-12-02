import * as React from 'react';
import { toast } from '../../components/ui/toast';
import { createStreamFrame } from '../../lib/stream-frame';
import { AiCompletionSizeError } from '../../ai';
import { readWebAiConfig } from '../../web-ai';
import type { RunAgentTurnCallbacks } from '../../web-agent';
import { createClientId } from '../../lib/client-id';
import { getActiveCaseId, type PersonalCase } from '../../v2-ui/cases-store';
import { decodePersonalCase, parseJsonArray, PERSONAL_CASES_STORAGE_KEY } from '../../v2-ui/history-codec';
import {
  createEmptyAgentSession,
  loadAgentSessions,
  readAttachmentVersion,
  readStoredAgentSessions,
  saveActiveAgentSessionId,
  commitAgentSessions,
  setAgentSessionAttachedCase,
  mergeCompletedAgentTurn,
  withAgentSessionWriteLock,
  onAgentSessionsChange,
  type AgentChatMessage,
  type AgentChatSession,
} from '../../web-agent-storage';
import type { TopDomainId, WorkspaceRouteId } from '../workspace-catalog';
import { buildWorkspaceUrl } from '../workspace-router';

export interface UseAgentChatOptions {
  initialChatSessionId?: string;
  activeRoute: WorkspaceRouteId;
  activeDomainHint: TopDomainId;
  personalCases: readonly PersonalCase[];
}

type SessionUpdate = (current: AgentChatSession[]) => AgentChatSession[];
type AttachmentOverride = {
  caseId: string | null;
  baseAttachmentVersion: number;
  baseAttachedCaseId: string | null;
  committedAttachmentVersion?: number;
};

/**
 * 站内多轮 AI 对话与工具调用 Agent 状态管理 Hook（按需动态加载 `web-agent` 运行时）。
 */
export function useAgentChat({
  initialChatSessionId,
  activeRoute,
  activeDomainHint,
  personalCases,
}: UseAgentChatOptions) {
  const persistedSessionIds = React.useRef(new Set<string>());
  const pendingNewSessionIds = React.useRef(new Set<string>());
  const pendingDraftSends = React.useRef(new Map<string, AbortController>());
  const pendingTurnWrites = React.useRef<Array<{ sessionId: string; update: SessionUpdate }>>([]);
  const attachmentOverrides = React.useRef(new Map<string, AttachmentOverride>());
  const [agentSessions, setAgentSessions] = React.useState<AgentChatSession[]>(() => {
    const loaded = loadAgentSessions();
    for (const session of loaded) persistedSessionIds.current.add(session.id);
    if (loaded.some((s) => s.messages.length === 0)) return loaded;
    return [createEmptyAgentSession(getActiveCaseId()), ...loaded];
  });

  const [activeAgentSessionId, setSessionId] = React.useState<string>(() => {
    const loaded = loadAgentSessions();
    if (initialChatSessionId && loaded.some((s) => s.id === initialChatSessionId)) {
      return initialChatSessionId;
    }
    const emptySession = loaded.find((s) => s.messages.length === 0);
    return emptySession?.id ?? '';
  });

  const [agentRunning, setAgentRunning] = React.useState(false);
  const [agentStatusText, setAgentStatusText] = React.useState('');
  const agentAbortRef = React.useRef<AbortController | null>(null);
  const agentSessionsRef = React.useRef(agentSessions);
  const mountedRef = React.useRef(false);
  const writingSessions = React.useRef(false);
  const runningTurn = React.useRef<{
    sessionId: string;
    userId: string;
    messageId: string;
    isRevoked: () => boolean;
  } | null>(null);
  const replaceSessions = React.useCallback((sessions: AgentChatSession[]) => {
    agentSessionsRef.current = sessions;
    if (mountedRef.current) setAgentSessions(sessions);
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

  const applyAttachmentOverrides = React.useCallback((sessions: AgentChatSession[]) => {
    if (!attachmentOverrides.current.size) return sessions;
    let changed = false;
    const edited = sessions.map((session) => {
      const intent = attachmentOverrides.current.get(session.id);
      if (!intent || session.attachedCaseId === intent.caseId) return session;
      changed = true;
      return { ...session, attachedCaseId: intent.caseId };
    });
    return changed ? edited : sessions;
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

  const commitSessions = React.useCallback((
    update: SessionUpdate,
    { retryTurnFor, deletedSessionId }: { retryTurnFor?: string; deletedSessionId?: string } = {},
  ) => withAgentSessionWriteLock(() => {
    writingSessions.current = true;
    try {
      let edited: AgentChatSession[] | undefined;
      let changed = false;
      const apply = (current: AgentChatSession[]) => {
        edited = update(current);
        changed = edited !== current;
        return edited;
      };
      let committed: AgentChatSession[] | undefined;
      const saved = commitAgentSessions((stored) => {
        reconcileStoredAttachments(stored);
        const next = apply(replayPendingTurns(applyAttachmentOverrides(stored)));
        // Retry explicit selections alongside queued turn writes. A failed write keeps the base version.
        committed = next.some(({ id }) => attachmentOverrides.current.has(id))
          ? next.map((session) => {
            const intent = attachmentOverrides.current.get(session.id);
            return intent ? setAgentSessionAttachedCase(session, intent.caseId) : session;
          })
          : next;
        return committed;
      });
      let next: AgentChatSession[];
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
        const retained = new Set(saved.map((session) => session.id));
        next = (committed ?? saved).filter((session) => retained.has(session.id));
      } else {
        next = edited ?? apply(agentSessionsRef.current);
        if (retryTurnFor && changed) pendingTurnWrites.current.push({ sessionId: retryTurnFor, update });
      }
      replaceSessions(preserveStreamingTurn(applyAttachmentOverrides(preserveLocalDrafts(next, deletedSessionId))));
      return saved !== null || !changed;
    } finally {
      writingSessions.current = false;
    }
  }), [applyAttachmentOverrides, preserveLocalDrafts, preserveStreamingTurn, reconcileStoredAttachments, replaceSessions, replayPendingTurns]);

  const addAgentSession = React.useCallback((session: AgentChatSession) => {
    void commitSessions((current) => [session, ...current.filter((item) => item.id !== session.id)]);
  }, [commitSessions]);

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
  const handleAgentStop = React.useCallback(() => {
    const controller = agentAbortRef.current;
    agentAbortRef.current = null;
    runningTurn.current = null;
    agentRunningRef.current = false;
    setAgentRunning(false);
    setAgentStatusText('');
    controller?.abort();
  }, []);
  const selectedSessionRef = React.useRef(activeAgentSessionId);
  const selectionRevisionRef = React.useRef(0);
  const setActiveAgentSessionId = React.useCallback((id: string) => {
    if (id !== selectedSessionRef.current) {
      selectionRevisionRef.current++;
      if (agentAbortRef.current) handleAgentStop();
    }
    selectedSessionRef.current = id;
    setSessionId(id);
  }, [handleAgentStop]);

  const activeAgentSession = React.useMemo(() => {
    return (
      agentSessions.find((s) => s.id === activeAgentSessionId) ??
      agentSessions.find((s) => s.messages.length === 0) ??
      agentSessions[0]
    );
  }, [agentSessions, activeAgentSessionId]);

  React.useEffect(() => {
    if (activeAgentSession && activeAgentSession.id !== activeAgentSessionId) {
      setActiveAgentSessionId(activeAgentSession.id);
    }
  }, [activeAgentSession, activeAgentSessionId, setActiveAgentSessionId]);

  React.useEffect(() => {
    if (activeAgentSession?.id) {
      saveActiveAgentSessionId(activeAgentSession.id);
    }
  }, [activeAgentSession?.id]);

  React.useEffect(() => {
    mountedRef.current = true;
    const target = window;
    const sync = () => {
      if (writingSessions.current) return;
      const stored = readStoredAgentSessions();
      if (!stored) return;
      reconcileStoredAttachments(stored);
      const current = preserveLocalDrafts(replayPendingTurns(applyAttachmentOverrides(stored)));
      const turn = runningTurn.current;
      if (turn) {
        const session = current.find(({ id }) => id === turn.sessionId);
        if (turn.isRevoked() || !session ||
          !session.messages.some(({ id }) => id === turn.userId) ||
          !session.messages.some(({ id }) => id === turn.messageId)) {
          handleAgentStop();
        }
      }
      const latest = preserveStreamingTurn(current);
      replaceSessions(latest.length ? latest : [createEmptyAgentSession(getActiveCaseId())]);
    };
    const unsubscribe = onAgentSessionsChange(sync);
    const onProfileStorage = (event: StorageEvent) => {
      if (event.key === PERSONAL_CASES_STORAGE_KEY && runningTurn.current) sync();
    };
    target.addEventListener('storage', onProfileStorage);
    return () => {
      unsubscribe();
      target.removeEventListener('storage', onProfileStorage);
      mountedRef.current = false;
      const controller = agentAbortRef.current;
      agentAbortRef.current = null;
      runningTurn.current = null;
      agentRunningRef.current = false;
      controller?.abort();
    };
  }, [applyAttachmentOverrides, handleAgentStop, preserveLocalDrafts, preserveStreamingTurn, reconcileStoredAttachments, replaceSessions, replayPendingTurns]);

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
      void commitSessions((current) => local.messages.length === 0 && !persistedSessionIds.current.has(local.id) &&
        attachmentOverrides.current.get(local.id) === intent && !current.some(({ id }) => id === local.id)
        ? [local, ...current] : current).then(notifyFailure, notifyFailure);
    },
    [activeAgentSession, applyAttachmentOverrides, commitSessions, handleAgentStop, reconcileStoredAttachments, replaceSessions],
  );

  const handleAgentNewChat = React.useCallback(() => {
    if (agentAbortRef.current) return;
    const fresh = createEmptyAgentSession(activeAgentSession?.attachedCaseId ?? getActiveCaseId());
    pendingNewSessionIds.current.add(fresh.id);
    replaceSessions([fresh, ...agentSessionsRef.current]);
    setActiveAgentSessionId(fresh.id);
    saveActiveAgentSessionId(fresh.id);
    void commitSessions((current) => current.some(({ id }) => id === fresh.id) ? current : [fresh, ...current]);
    if (activeRoute === 'chat' && typeof window !== 'undefined') {
      const nextUrl = buildWorkspaceUrl({
        route: 'chat',
        domainHint: activeDomainHint,
        chatSessionId: fresh.id,
      });
      window.history.replaceState(null, '', nextUrl);
    }
  }, [activeAgentSession?.attachedCaseId, activeDomainHint, activeRoute, commitSessions, replaceSessions, setActiveAgentSessionId]);

  const handleAgentSelectSession = React.useCallback(
    (id: string) => {
      setActiveAgentSessionId(id);
      if (activeRoute === 'chat' && typeof window !== 'undefined') {
        const nextUrl = buildWorkspaceUrl({
          route: 'chat',
          domainHint: activeDomainHint,
          chatSessionId: id,
        });
        window.history.replaceState(null, '', nextUrl);
      }
    },
    [activeDomainHint, activeRoute, setActiveAgentSessionId],
  );

  const handleAgentDeleteSession = React.useCallback(
    (id: string) => {
      if (agentAbortRef.current && id === activeAgentSession?.id) return;
      commitSessions((current) => {
        pendingNewSessionIds.current.delete(id);
        attachmentOverrides.current.delete(id);
        pendingTurnWrites.current = pendingTurnWrites.current.filter((turn) => turn.sessionId !== id);
        const filtered = current.filter((session) => session.id !== id);
        return filtered.length ? filtered : [createEmptyAgentSession(getActiveCaseId())];
      }, { deletedSessionId: id });
    },
    [activeAgentSession?.id, commitSessions],
  );

  const handleAgentSendMessage = React.useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      const selectedId = selectedSessionRef.current || activeAgentSession?.id;
      const localSession = agentSessionsRef.current.find(({ id }) => id === selectedId);
      if (!trimmed || agentAbortRef.current || !localSession) return;

      const sessionId = localSession.id;
      const selectionRevision = selectionRevisionRef.current;
      const draft = localSession.messages.length === 0 && !persistedSessionIds.current.has(sessionId) ? localSession : undefined;
      let hasPersonalCaseStorage = false;
      const readStoredPersonalCases = () => {
        try {
          const raw = (globalThis.localStorage ?? window.localStorage).getItem(PERSONAL_CASES_STORAGE_KEY);
          // Once observed, a removed key also revokes access for this turn.
          hasPersonalCaseStorage ||= raw !== null;
          return raw;
        } catch {
          hasPersonalCaseStorage = true;
          return null;
        }
      };
      const isCaseAvailable = (caseId: string) => {
        const raw = readStoredPersonalCases();
        return !hasPersonalCaseStorage || !!parseJsonArray(raw)?.some((row) => {
          const record = decodePersonalCase(row);
          return record?.id === caseId && record.year && record.month && record.day;
        });
      };
      const nowIso = new Date().toISOString();
      const turnId = createClientId();
      const userMsg: AgentChatMessage = {
        id: `u_${turnId}`,
        role: 'user',
        content: trimmed,
        createdAt: nowIso,
      };
      const assistantMsgId = `a_${turnId}`;
      const assistantPlaceholder: AgentChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        createdAt: nowIso,
        toolTraces: [],
        status: 'streaming',
      };

      const nextTitle = trimmed.slice(0, 18) + (trimmed.length > 18 ? '…' : '');

      const abortController = new AbortController();
      agentAbortRef.current = abortController;
      agentRunningRef.current = true;
      setAgentRunning(true);
      setAgentStatusText('正在思考并选择合适工具…');

      let priorApiHistory = localSession.apiHistory;
      let startingAttachment: {
        caseId: string | null;
        version: number;
        record: PersonalCase | null;
        override?: AttachmentOverride;
      } | undefined;
      let authorizedCaseId: string | null = null;
      let turnRevoked = false;
      const isTurnRevoked = () => {
        if (turnRevoked || !startingAttachment) return turnRevoked;
        const stored = readStoredAgentSessions();
        if (stored) reconcileStoredAttachments(stored);
        const session = stored?.find(({ id }) => id === sessionId);
        const pendingOverride = attachmentOverrides.current.get(sessionId);
        const { caseId, version, override } = startingAttachment;
        let attachmentMatches: boolean;
        if (pendingOverride) {
          // Reconciliation keeps this intent only while storage still reflects its base attachment.
          attachmentMatches = stored !== null && pendingOverride === override;
        } else if (session) {
          const expectedVersion = override ? override.committedAttachmentVersion : version;
          attachmentMatches = session.attachedCaseId === caseId && readAttachmentVersion(session) === expectedVersion;
        } else {
          attachmentMatches = !override && !persistedSessionIds.current.has(sessionId);
        }
        turnRevoked = !attachmentMatches || (authorizedCaseId !== null && !isCaseAvailable(authorizedCaseId));
        return turnRevoked;
      };
      const abortIfRevoked = () => {
        if (isTurnRevoked()) abortController.abort();
      };
      const hasTurn = (session: AgentChatSession) => session.messages.some(({ id }) => id === userMsg.id)
        && session.messages.some(({ id }) => id === assistantMsgId);
      const notifySaveFailure = () => {
        if (mountedRef.current) toast.error('对话暂未保存到浏览器。当前页面仍保留本轮内容，请释放存储空间后再试。');
      };
      let latest: Parameters<RunAgentTurnCallbacks['onAssistantUpdate']>[0] | undefined;
      const settleInterruptedTurn = (
        session: AgentChatSession,
        status: 'stopped' | 'error',
        errorMessage?: string,
        preview = latest,
      ): AgentChatSession => {
        const visible = turnRevoked ? assistantPlaceholder : preview;
        return {
          ...session,
          updatedAt: new Date().toISOString(),
          messages: session.messages.map((message) => message.id === assistantMsgId ? {
            ...message,
            ...(visible && { content: visible.content, reasoning: visible.reasoning, toolTraces: visible.toolTraces }),
            status,
            errorMessage,
          } : message),
        };
      };
      const frame = createStreamFrame(() => {
        abortIfRevoked();
        if (abortController.signal.aborted || !latest) return;
        const { content, reasoning, toolTraces, statusText } = latest;
        if (statusText) setAgentStatusText(statusText);
        replaceSessions(agentSessionsRef.current.map((session) =>
          session.id === sessionId ? {
            ...session,
            messages: session.messages.map((message) =>
              message.id === assistantMsgId ? { ...message, content, reasoning, toolTraces } : message),
          } : session,
        ));
      });
      abortController.signal.addEventListener('abort', frame.cancel, { once: true });

      try {
        const config = readWebAiConfig();
        readStoredPersonalCases();
        if (draft) pendingDraftSends.current.set(sessionId, abortController);
        let savedStart: boolean;
        try {
          savedStart = await updateSession(sessionId, (session) => {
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
          }, { draft, retryTurn: true });
        } finally {
          if (pendingDraftSends.current.get(sessionId) === abortController) {
            pendingDraftSends.current.delete(sessionId);
          }
        }
        // A stop before the lock can settle in the first write without starting the provider.
        if (!startingAttachment && savedStart) return;
        abortController.signal.throwIfAborted();
        if (!startingAttachment || !agentSessionsRef.current.some((session) => session.id === sessionId && hasTurn(session))) return;
        runningTurn.current = { sessionId, userId: userMsg.id, messageId: assistantMsgId, isRevoked: isTurnRevoked };

        const { runAgentTurn, compressApiHistoryToolOutputs } = await import('../../web-agent');
        const attachedCase = startingAttachment.record;
        if (attachedCase && (persistedSessionIds.current.has(sessionId) || startingAttachment.override) && isCaseAvailable(attachedCase.id)) {
          authorizedCaseId = attachedCase.id;
        }
        abortIfRevoked();
        abortController.signal.throwIfAborted();
        const res = await runAgentTurn({
          config,
          userText: trimmed,
          priorApiHistory,
          attachedCase,
          getAllowedCaseIds: () => {
            abortIfRevoked();
            return !abortController.signal.aborted && authorizedCaseId ? [authorizedCaseId] : [];
          },
          signal: abortController.signal,
          callbacks: {
            onAssistantUpdate: (patch) => {
              if (abortController.signal.aborted) return;
              latest = patch.statusText ? patch : { ...patch, statusText: latest?.statusText };
              frame.schedule();
            },
          },
        });
        frame.cancel();
        abortController.signal.throwIfAborted();
        const addedApiHistory = res.nextApiHistory.slice(priorApiHistory.length);
        const preview = { content: res.finalContent, reasoning: res.finalReasoning, toolTraces: res.toolTraces };
        const saved = await updateSession(sessionId, (session) => {
          if (!hasTurn(session)) return session;
          // This updater also runs on retries. Check current storage before appending history.
          abortIfRevoked();
          if (abortController.signal.aborted) {
            if (agentAbortRef.current === abortController) runningTurn.current = null;
            return settleInterruptedTurn(session, 'stopped');
          }
          if (res.errorMessage && addedApiHistory.length === 0) {
            return settleInterruptedTurn(session, 'error', res.errorMessage, preview);
          }
          return mergeCompletedAgentTurn(session, {
            ...assistantPlaceholder,
            ...preview,
            status: res.errorMessage ? 'error' : 'done',
            errorMessage: res.errorMessage,
          }, addedApiHistory, compressApiHistoryToolOutputs);
        }, { retryTurn: true });
        if (!saved) notifySaveFailure();
      } catch (err) {
        frame.cancel();
        const errorMessage = err instanceof TypeError
          ? '无法连接模型服务，请检查地址和网络。'
          : err instanceof AiCompletionSizeError ? err.message : '模型请求失败，请稍后重试。';
        try {
          const saved = await updateSession(sessionId, (session) => {
            if (!hasTurn(session)) return session;
            const stopped = isTurnRevoked() || abortController.signal.aborted ||
              (err instanceof DOMException && err.name === 'AbortError');
            if (agentAbortRef.current === abortController) runningTurn.current = null;
            return stopped ? settleInterruptedTurn(session, 'stopped') : settleInterruptedTurn(session, 'error', errorMessage);
          }, { retryTurn: true });
          if (!saved) notifySaveFailure();
        } catch {
          if (agentAbortRef.current === abortController) toast.error('对话未能保存，请稍后重试。');
        }
      } finally {
        frame.cancel();
        abortController.signal.removeEventListener('abort', frame.cancel);
        if (agentAbortRef.current === abortController) {
          agentAbortRef.current = null;
          runningTurn.current = null;
          agentRunningRef.current = false;
          setAgentRunning(false);
          setAgentStatusText('');
        }
      }
    },
    [activeAgentSession, personalCases, reconcileStoredAttachments, replaceSessions, updateSession],
  );

  return {
    agentSessions,
    addAgentSession,
    activeAgentSessionId,
    setActiveAgentSessionId,
    activeAgentSession,
    agentRunning,
    agentStatusText,
    agentSessionsRef,
    agentRunningRef,
    handleAgentSelectAttachedCase,
    handleAgentNewChat,
    handleAgentSelectSession,
    handleAgentDeleteSession,
    handleAgentStop,
    handleAgentSendMessage,
  };
}
