import { onStorageChange } from '../../web/browser-storage';
import { PERSONAL_CASES_STORAGE_KEY } from '../../web/workspace/case-codec';
import { toast } from '../../components/ui/toast';
import { commitAgentSessions, onAgentSessionsChange, readStoredAgentSessions, readAttachmentVersion, saveActiveAgentSessionId, withAgentSessionWriteLock, type AgentChatSession } from '../../web/web-agent-storage';
import { applyAttachmentOverridesToSessions, hasTurnMessages, preserveLocalDraftSessions, preserveStreamingTurnInSessions, reconcileStoredAttachmentsState, replayPendingTurnWrites, syncDraftSessionsAttachedCase, type AttachmentOverride, type PendingTurnWrite, type RunningTurn, type SessionUpdate } from './agent-chat-reconcile';

interface AgentChatSessionRepositoryOptions {
  persistedSessionIds: { current: Set<string> };
  selectedSessionRef: { current: string };
  runningTurn: { current: RunningTurn | null };
  agentSessionsRef: { current: AgentChatSession[] };
  replaceSessions: (sessions: AgentChatSession[]) => void;
}

export function createAgentChatSessionRepository({
  persistedSessionIds, selectedSessionRef, runningTurn, agentSessionsRef, replaceSessions,
}: AgentChatSessionRepositoryOptions) {
  const pendingNewSessionIds = new Set<string>();
  let pendingTurnWrites: PendingTurnWrite[] = [];
  const pendingDraftSends = { current: new Map<string, AbortController>() };
  const attachmentOverrides = { current: new Map<string, AttachmentOverride>() };
  let writingSessions = false;

  const reconcileStoredAttachments = (stored: AgentChatSession[]) => {
    reconcileStoredAttachmentsState(
      stored,
      persistedSessionIds.current,
      pendingNewSessionIds,
      attachmentOverrides.current,
    );
  };

  const applyAttachmentOverrides = (sessions: AgentChatSession[], commit = false) =>
    applyAttachmentOverridesToSessions(sessions, attachmentOverrides.current, commit);

  const preserveLocalDrafts = (sessions: AgentChatSession[], deletedSessionId?: string) =>
    preserveLocalDraftSessions(
      sessions,
      agentSessionsRef.current,
      persistedSessionIds.current,
      attachmentOverrides.current,
      pendingNewSessionIds,
      pendingDraftSends.current,
      deletedSessionId,
    );

  const preserveStreamingTurn = (sessions: AgentChatSession[]) =>
    preserveStreamingTurnInSessions(sessions, agentSessionsRef.current, runningTurn.current);

  const reconcileSessions = (stored: AgentChatSession[]) => {
    reconcileStoredAttachments(stored);
    const replayed = replayPendingTurnWrites(applyAttachmentOverrides(stored), pendingTurnWrites);
    pendingTurnWrites = replayed.remaining;
    return replayed.sessions;
  };

  const commitSessions = (
    update: SessionUpdate,
    { retryTurnFor, deletedSessionId }: { retryTurnFor?: string; deletedSessionId?: string } = {},
  ) => withAgentSessionWriteLock(() => {
    writingSessions = true;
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
        pendingTurnWrites = [];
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
        if (retryTurnFor && changed) pendingTurnWrites.push({ sessionId: retryTurnFor, update });
      }
      replaceSessions(preserveStreamingTurn(applyAttachmentOverrides(preserveLocalDrafts(next, deletedSessionId))));
      return saved !== null || !changed;
    } finally {
      writingSessions = false;
    }
  });

  const addAgentDraft = (session: AgentChatSession) => {
    pendingNewSessionIds.add(session.id);
    replaceSessions([session, ...agentSessionsRef.current.filter((item) => item.id !== session.id)]);
  };

  const addAgentSession = (session: AgentChatSession) => {
    addAgentDraft(session);
    const hasPendingAttachment = [...attachmentOverrides.current.keys()].some((id) => persistedSessionIds.current.has(id));
    if (pendingTurnWrites.length || hasPendingAttachment) {
      // Resume earlier writes for existing conversations without committing the new draft.
      void commitSessions((current) => current).catch(() => toast.error('对话更改暂未保存，请检查浏览器存储。'));
    }
  };

  const updateSession = (
    id: string,
    update: (session: AgentChatSession) => AgentChatSession,
    optionsPatch?: { draft?: AgentChatSession; retryTurn?: boolean },
  ) => commitSessions((current) => {
    const session = current.find((item) => item.id === id);
    if (session) {
      const updated = update(session);
      return updated === session ? current : current.map((item) => item.id === id ? updated : item);
    }
    const draft = optionsPatch?.draft;
    if (!draft || persistedSessionIds.current.has(id)) return current;
    const currentDraft = applyAttachmentOverrides([draft])[0];
    const updated = update(currentDraft);
    return updated === currentDraft ? current : [updated, ...current];
  }, optionsPatch?.retryTurn ? { retryTurnFor: id } : undefined);

  function subscribe(stopTurn: () => void) {
    const sync = () => {
      if (writingSessions) return;
      const stored = readStoredAgentSessions();
      if (!stored) {
        if (runningTurn.current?.isRevoked()) stopTurn();
        return;
      }
      const current = preserveLocalDrafts(reconcileSessions(stored));
      const turn = runningTurn.current;
      if (turn) {
        const session = current.find(({ id }) => id === turn.sessionId);
        if (turn.isRevoked() || !session || !hasTurnMessages(session, turn.userId, turn.messageId)) {
          stopTurn();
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
    };
  }

  const deleteSession = (id: string) => {
    if (!persistedSessionIds.current.has(id)) {
      pendingNewSessionIds.delete(id);
      attachmentOverrides.current.delete(id);
      replaceSessions(agentSessionsRef.current.filter((session) => session.id !== id));
      return;
    }
    return commitSessions((current) => {
      pendingNewSessionIds.delete(id);
      attachmentOverrides.current.delete(id);
      pendingTurnWrites = pendingTurnWrites.filter((turn) => turn.sessionId !== id);
      const filtered = current.filter((session) => session.id !== id);
      return filtered.length !== current.length ? filtered : current;
    }, { deletedSessionId: id });
  };

  function syncDraftAttachedCase(caseId: string | null, fillMissing = false) {
    const updated = syncDraftSessionsAttachedCase(
      agentSessionsRef.current, persistedSessionIds.current, attachmentOverrides.current, caseId,
      fillMissing ? (session) => session.attachedCaseId == null : (session) => session.attachedCaseId !== caseId,
    );
    if (updated) replaceSessions(updated);
  }

  function selectAttachedCase(
    local: AgentChatSession, caseId: string | null, onChanged: () => void, isMounted: () => boolean,
  ) {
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
    if (local.attachedCaseId !== caseId) onChanged();
    const notifyFailure = () => {
      if (isMounted() && attachmentOverrides.current.get(local.id) === intent) {
        toast.error('档案选择暂未保存到浏览器。当前页面仍采用新选择，重新打开前请确认已保存。');
      }
    };
    if (persistedSessionIds.current.has(local.id)) {
      void commitSessions((current) => current).then((ok) => {
        if (!ok) notifyFailure();
      }, notifyFailure);
    }
  }

  return {
    subscribe, addAgentDraft, addAgentSession, deleteSession, syncDraftAttachedCase, selectAttachedCase,
    turnStorage: { pendingDraftSends, persistedSessionIds, attachmentOverrides, reconcileStoredAttachments, updateSession },
  };
}
