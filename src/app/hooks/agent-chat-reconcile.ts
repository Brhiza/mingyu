import type { AgentChatMessage, AgentChatSession } from '../../web/web-agent-storage';
import type { PersonalCase } from '../../web/workspace/cases-store';
import type { readWebAiConfig } from '../../web/web-ai-core';
import {
  createEmptyAgentSession,
  readAttachmentVersion,
  setAgentSessionAttachedCase,
} from '../../web/web-agent-storage';

export type AttachmentOverride = {
  caseId: string | null;
  baseAttachmentVersion: number;
  baseAttachedCaseId: string | null;
  committedAttachmentVersion?: number;
};

export type StartingAgentAttachment = {
  caseId: string | null;
  version: number;
  record: PersonalCase | null;
  override?: AttachmentOverride;
};

export type PrestartedAgentTurn = {
  abortController: AbortController;
  sessionId: string;
  selectionRevision: number;
  trimmed: string;
  draft?: AgentChatSession;
  savedStart: boolean;
  config: ReturnType<typeof readWebAiConfig>;
  hasPersonalCaseStorage: boolean;
  nowIso: string;
  userMsg: AgentChatMessage;
  assistantMsgId: string;
  assistantPlaceholder: AgentChatMessage;
  priorApiHistory: AgentChatSession['apiHistory'];
  startingAttachment: StartingAgentAttachment;
};

export type RunningTurn = {
  sessionId: string; userId: string; messageId: string; isRevoked: () => boolean;
};

export function hasTurnMessages(session: AgentChatSession, userId: string, assistantId: string) {
  return [userId, assistantId].every((id) => session.messages.some((message) => message.id === id));
}

export type SessionUpdate = (current: AgentChatSession[]) => AgentChatSession[];
export type PendingTurnWrite = { sessionId: string; update: SessionUpdate };

export function resolveInitialAgentSessions(
  loaded: AgentChatSession[],
  reuseStoredEmpty: boolean,
  activeCaseId: string | null,
): AgentChatSession[] {
  if (reuseStoredEmpty && loaded.some((session) => session.messages.length === 0)) {
    return loaded;
  }
  return [createEmptyAgentSession(activeCaseId), ...loaded];
}

export function resolveInitialActiveSessionId(
  agentSessions: readonly AgentChatSession[],
  persistedSessionIds: ReadonlySet<string>,
  options: {
    initialChatSessionId?: string;
    activeRoute: string;
    selected?: string | null;
    onlineAiActive: boolean;
  },
): string {
  const { initialChatSessionId, activeRoute, selected, onlineAiActive } = options;
  const saved = (session: AgentChatSession) => persistedSessionIds.has(session.id);
  const selectedSession = selected && persistedSessionIds.has(selected)
    ? agentSessions.find((session) => session.id === selected)
    : undefined;
  if (initialChatSessionId) return selectedSession?.id ?? '';
  if (activeRoute === 'chat') {
    return selectedSession?.id ?? agentSessions.find((session) => saved(session) && !session.messages.length)?.id ?? '';
  }
  return onlineAiActive && selectedSession && selectedSession.messages.length > 0 ? selectedSession.id : '';
}

export function reconcileStoredAttachmentsState(
  stored: readonly AgentChatSession[],
  persistedSessionIds: Set<string>,
  pendingNewSessionIds: Set<string>,
  attachmentOverrides: Map<string, AttachmentOverride>,
): void {
  // Remember previously saved IDs so an external deletion cannot revive them as drafts.
  for (const { id } of stored) {
    persistedSessionIds.add(id);
    pendingNewSessionIds.delete(id);
  }
  if (!attachmentOverrides.size) return;
  const storedById = new Map(stored.map((session) => [session.id, session]));
  for (const [id, intent] of attachmentOverrides) {
    const session = storedById.get(id);
    const superseded = session
      ? readAttachmentVersion(session) !== intent.baseAttachmentVersion || session.attachedCaseId !== intent.baseAttachedCaseId
      : persistedSessionIds.has(id);
    if (superseded) attachmentOverrides.delete(id);
  }
}

export function applyAttachmentOverridesToSessions(
  sessions: AgentChatSession[],
  attachmentOverrides: ReadonlyMap<string, AttachmentOverride>,
  commit = false,
): AgentChatSession[] {
  if (!attachmentOverrides.size) return sessions;
  let changed = false;
  const updated = sessions.map((session) => {
    const intent = attachmentOverrides.get(session.id);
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
}

export function preserveLocalDraftSessions(
  sessions: AgentChatSession[],
  currentSessions: readonly AgentChatSession[],
  persistedSessionIds: ReadonlySet<string>,
  attachmentOverrides: ReadonlyMap<string, AttachmentOverride>,
  pendingNewSessionIds: ReadonlySet<string>,
  pendingDraftSends: ReadonlyMap<string, AbortController>,
  deletedSessionId?: string,
): AgentChatSession[] {
  const sessionIds = new Set(sessions.map(({ id }) => id));
  const drafts = currentSessions.filter(({ id, messages }) =>
    id !== deletedSessionId && !sessionIds.has(id) && !persistedSessionIds.has(id) &&
    (messages.length > 0 || attachmentOverrides.has(id) || pendingNewSessionIds.has(id) ||
      pendingDraftSends.get(id)?.signal.aborted === false));
  return drafts.length ? [...sessions, ...drafts] : sessions;
}

export function preserveStreamingTurnInSessions(
  sessions: AgentChatSession[],
  currentSessions: readonly AgentChatSession[],
  turn: RunningTurn | null,
): AgentChatSession[] {
  if (!turn) return sessions;
  const local = currentSessions.find((session) => session.id === turn.sessionId);
  const pending = local?.messages.find((message) => message.id === turn.messageId);
  if (pending?.status !== 'streaming') return sessions;
  return sessions.map((session) => session.id === turn.sessionId ? {
    ...session,
    messages: session.messages.map((message) =>
      message.id === pending.id && (message.status === 'stopped' || message.status === 'streaming') ? pending : message),
  } : session);
}

export function replayPendingTurnWrites(
  stored: AgentChatSession[],
  pendingTurnWrites: readonly PendingTurnWrite[],
): { sessions: AgentChatSession[]; remaining: PendingTurnWrite[] } {
  // 按原写入顺序重放占位和结算。锚点已被删除的操作会原样返回当前会话。
  let current = stored;
  const remaining = pendingTurnWrites.filter(({ update }) => {
    const next = update(current);
    if (next === current) return false;
    current = next;
    return true;
  });
  return { sessions: current, remaining };
}

export function syncDraftSessionsAttachedCase(
  sessions: AgentChatSession[],
  persistedSessionIds: ReadonlySet<string>,
  attachmentOverrides: ReadonlyMap<string, AttachmentOverride>,
  caseId: string | null,
  matchDraft: (session: AgentChatSession) => boolean,
): AgentChatSession[] | null {
  const isTarget = (session: AgentChatSession) =>
    !persistedSessionIds.has(session.id) &&
    session.messages.length === 0 &&
    !attachmentOverrides.has(session.id) &&
    matchDraft(session);
  if (!sessions.some(isTarget)) return null;
  return sessions.map((session) => (isTarget(session) ? { ...session, attachedCaseId: caseId } : session));
}
