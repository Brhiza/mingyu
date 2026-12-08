import { AiCompletionSizeError } from '../../ai';
import { createClientId } from '../../lib/client-id';
import { createStreamFrame } from '../../lib/stream-frame';
import { toast } from '../../components/ui/toast';
import { readStoredPersonalCaseAvailability, type PersonalCase } from '../../web/workspace/cases-store';
import { commitAgentSessions, readStoredAgentSessions, readAttachmentVersion, mergeCompletedAgentTurn, type AgentChatSession, type AgentChatMessage } from '../../web/web-agent-storage';
import type { RunAgentTurnCallbacks } from '../../web/web-agent';
import type { readWebAiConfig } from '../../web/web-ai';

export type AttachmentOverride = {
  caseId: string | null;
  baseAttachmentVersion: number;
  baseAttachedCaseId: string | null;
  committedAttachmentVersion?: number;
};

export type RunningTurn = {
  sessionId: string; userId: string; messageId: string; isRevoked: () => boolean;
};
type Ref<T> = { current: T };

export function hasTurnMessages(session: AgentChatSession, userId: string, assistantId: string) {
  return [userId, assistantId].every((id) => session.messages.some((message) => message.id === id));
}

export async function sendAgentMessage(text: string, {
  selectedSessionRef, activeSessionId, agentSessionsRef, agentAbortRef, runningTurn, pendingDraftSends,
  persistedSessionIds, attachmentOverrides, selectionRevisionRef, mountedRef, reconcileStoredAttachments,
  personalCases, updateSession, replaceSessions, clearActiveTurn, setAgentStatusText, startTurn, updateUrl, readConfig, loadAgent,
}: {
  selectedSessionRef: Ref<string>; activeSessionId?: string; agentSessionsRef: Ref<AgentChatSession[]>;
  agentAbortRef: Ref<AbortController | null>; runningTurn: Ref<RunningTurn | null>;
  pendingDraftSends: Ref<Map<string, AbortController>>; persistedSessionIds: Ref<Set<string>>;
  attachmentOverrides: Ref<Map<string, AttachmentOverride>>; selectionRevisionRef: Ref<number>; mountedRef: Ref<boolean>;
  reconcileStoredAttachments: (stored: AgentChatSession[]) => void; personalCases: readonly PersonalCase[];
  updateSession: (id: string, change: (session: AgentChatSession) => AgentChatSession,
    options: { draft?: AgentChatSession; retryTurn: boolean }) => Promise<boolean>;
  replaceSessions: (sessions: AgentChatSession[]) => void; clearActiveTurn: (updateView: boolean) => void;
  setAgentStatusText: (status: string) => void; startTurn: (controller: AbortController) => void;
  updateUrl: (sessionId?: string) => void; readConfig: typeof readWebAiConfig;
  loadAgent: () => Promise<typeof import('../../web/web-agent')>;
}) {
  const trimmed = text.trim();
  const selectedId = selectedSessionRef.current || activeSessionId;
  const localSession = agentSessionsRef.current.find(({ id }) => id === selectedId);
  if (!trimmed || agentAbortRef.current || !localSession) return;

  const sessionId = localSession.id;
  const selectionRevision = selectionRevisionRef.current;
  const draft = localSession.messages.length === 0 && !persistedSessionIds.current.has(sessionId) ? localSession : undefined;
  let hasPersonalCaseStorage = false;
  const syncPersonalCaseStorage = (caseId?: string) => {
    const status = readStoredPersonalCaseAvailability(caseId);
    // Once observed, a removed key also revokes access for this turn.
    hasPersonalCaseStorage ||= status.hasStorage;
    return status.available;
  };
  const isCaseAvailable = (caseId: string) => {
    const available = syncPersonalCaseStorage(caseId);
    return !hasPersonalCaseStorage || available;
  };
  const nowIso = new Date().toISOString();
  const turnId = createClientId();
  const userMsg: AgentChatMessage = { id: `u_${turnId}`, role: 'user', content: trimmed, createdAt: nowIso };
  const assistantMsgId = `a_${turnId}`;
  const assistantPlaceholder: AgentChatMessage = {
    id: assistantMsgId, role: 'assistant', content: '', createdAt: nowIso, toolTraces: [], status: 'streaming',
  };
  const nextTitle = trimmed.slice(0, 18) + (trimmed.length > 18 ? '…' : '');

  const abortController = new AbortController();
  startTurn(abortController);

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
  const hasTurn = (session: AgentChatSession) => hasTurnMessages(session, userMsg.id, assistantMsgId);
  const notifySaveFailure = () => {
    if (mountedRef.current) toast.error('对话暂未保存到浏览器。当前页面仍保留本轮内容，请释放存储空间后再试。');
  };
  let latest: Parameters<RunAgentTurnCallbacks['onAssistantUpdate']>[0] | undefined;
  function updateAssistant(session: AgentChatSession, patch: Partial<AgentChatMessage>, updatedAt = session.updatedAt) {
    return { ...session, updatedAt, messages: session.messages.map((message) =>
      message.id === assistantMsgId ? { ...message, ...patch } : message) };
  }
  function settleInterruptedTurn(session: AgentChatSession, status: 'stopped' | 'error', errorMessage?: string, preview = latest) {
    const visible = turnRevoked ? assistantPlaceholder : preview;
    const content = visible && { content: visible.content, reasoning: visible.reasoning, toolTraces: visible.toolTraces };
    return updateAssistant(session, { ...content, status, errorMessage }, new Date().toISOString());
  }
  let lastCheckpointAt = 0;
  let lastCheckpointSig = '';
  const flushStreamingCheckpoint = (force: boolean) => {
    if (!latest || abortController.signal.aborted || turnRevoked) return;
    if (!latest.content.trim() && !latest.reasoning?.trim() && latest.toolTraces.length === 0) return;
    const sig = `${latest.content.length}:${latest.reasoning?.length ?? 0}:${latest.toolTraces.length}`;
    if (sig === lastCheckpointSig) return;
    const now = Date.now();
    if (!force && now - lastCheckpointAt < 3000) return;
    lastCheckpointSig = sig;
    lastCheckpointAt = now;
    const snapshot = latest;
    commitAgentSessions((current) => current.map((session) => {
      if (session.id !== sessionId) return session;
      const target = session.messages.find((message) => message.id === assistantMsgId);
      if (!target || target.status !== 'streaming') return session;
      return updateAssistant(session, {
        content: snapshot.content,
        reasoning: snapshot.reasoning,
        toolTraces: snapshot.toolTraces,
      }, new Date().toISOString());
    }));
  };
  const handlePageHide = () => flushStreamingCheckpoint(true);
  const handleVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      flushStreamingCheckpoint(true);
    }
  };
  const frame = createStreamFrame(() => {
    abortIfRevoked();
    if (abortController.signal.aborted || !latest) return;
    const { content, reasoning, toolTraces, statusText } = latest;
    if (statusText) setAgentStatusText(statusText);
    replaceSessions(agentSessionsRef.current.map((session) =>
      session.id === sessionId ? updateAssistant(session, { content, reasoning, toolTraces }) : session));
  });
  abortController.signal.addEventListener('abort', frame.cancel, { once: true });

  try {
    const config = readConfig();
    syncPersonalCaseStorage();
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
    if (draft && savedStart) updateUrl(sessionId);
    runningTurn.current = { sessionId, userId: userMsg.id, messageId: assistantMsgId, isRevoked: isTurnRevoked };

    const { runAgentTurn, compressApiHistoryToolOutputs } = await loadAgent();
    const attachedCase = startingAttachment.record;
    if (attachedCase && (persistedSessionIds.current.has(sessionId) || startingAttachment.override) && isCaseAvailable(attachedCase.id)) {
      authorizedCaseId = attachedCase.id;
    }
    abortIfRevoked();
    abortController.signal.throwIfAborted();
    lastCheckpointAt = Date.now();
    const canListenWindow = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
    const canListenDocument = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
    if (canListenWindow) window.addEventListener('pagehide', handlePageHide);
    if (canListenDocument) document.addEventListener('visibilitychange', handleVisibility);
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
          flushStreamingCheckpoint(false);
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
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pagehide', handlePageHide);
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
    abortController.signal.removeEventListener('abort', frame.cancel);
    if (agentAbortRef.current === abortController) clearActiveTurn(true);
  }
}
