import { AiCompletionSizeError } from '../../ai';
import { createClientId } from '../../lib/client-id';
import { subscribePageHideRescue } from '../../lib/page-lifecycle';
import { createStreamFrame } from '../../lib/stream-frame';
import { toast } from '../../components/ui/toast';
import { readBrowserStorage, readLocalValue } from '../../web/browser-storage';
import { PERSONAL_CASES_STORAGE_KEY } from '../../web/workspace/case-codec';
import { CASES_STORE_EVENT, readStoredPersonalCaseAvailability, type PersonalCase } from '../../web/workspace/cases-store';
import { AGENT_SESSIONS_STORAGE_KEY, getAgentSessionsWriteVersion, readStoredAgentSessions, readAttachmentVersion, mergeCompletedAgentTurn, type AgentChatSession, type AgentChatMessage } from '../../web/web-agent-storage';
import type { RunAgentTurnCallbacks } from '../../web/web-agent';
import type { readWebAiConfig } from '../../web/web-ai-core';
import { hasTurnMessages, type AttachmentOverride, type PrestartedAgentTurn, type RunningTurn, type StartingAgentAttachment } from './agent-chat-reconcile';

export { hasTurnMessages, type AttachmentOverride, type RunningTurn };
type Ref<T> = { current: T };

function formatAgentTurnError(err: unknown): string {
  if (err instanceof TypeError) return '无法连接模型服务，请检查地址和网络。';
  if (err instanceof AiCompletionSizeError) return err.message;
  if (err instanceof Error) {
    const raw = err.message.trim();
    const statusMatch = raw.match(/\b(?:HTTP\s*|status\s*[:=]?\s*)?(401|403|404|408|429|5\d{2})\b/i);
    if (statusMatch) {
      const code = Number(statusMatch[1]);
      if (code === 401 || code === 403) return '模型鉴权失败，请检查 API 密钥或接口权限。';
      if (code === 404) return '未找到对应模型或接口路径，请检查接口地址与模型名称。';
      if (code === 408) return '模型响应超时，请稍后重试。';
      if (code === 429) return '请求过于频繁或额度已满，请稍后再试。';
      return '模型服务暂时异常，请稍后重试。';
    }
    if (/context|token|length|上下文|超限|过长/i.test(raw) && /[\u4e00-\u9fff]/.test(raw) && raw.length <= 160 && !/(?:sk-|bearer\s|api[_-]?key=|\?token=)/i.test(raw)) {
      return raw;
    }
  }
  return '模型请求失败，请稍后重试。';
}

export async function sendAgentMessage(text: string, {
  selectedSessionRef, activeSessionId, agentSessionsRef, agentAbortRef, runningTurn, pendingDraftSends,
  persistedSessionIds, attachmentOverrides, selectionRevisionRef, mountedRef, reconcileStoredAttachments,
  personalCases, updateSession, replaceSessions, clearActiveTurn, setAgentStatusText, startTurn, updateUrl, readConfig, loadAgent,
  prestarted,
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
  prestarted?: PrestartedAgentTurn;
}) {
  const trimmed = prestarted ? prestarted.trimmed : text.trim();
  const selectedId = prestarted ? prestarted.sessionId : (selectedSessionRef.current || activeSessionId);
  const localSession = agentSessionsRef.current.find(({ id }) => id === selectedId);
  if (!prestarted && (!trimmed || agentAbortRef.current || !localSession)) return;
  if (prestarted && (!trimmed || !localSession)) {
    if (agentAbortRef.current === prestarted.abortController) clearActiveTurn(true);
    return;
  }

  const sessionId = prestarted ? prestarted.sessionId : localSession!.id;
  const draft = prestarted
    ? prestarted.draft
    : (localSession!.messages.length === 0 && !persistedSessionIds.current.has(sessionId) ? localSession : undefined);
  let hasPersonalCaseStorage = prestarted?.hasPersonalCaseStorage ?? false;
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
  const nowIso = prestarted ? prestarted.nowIso : new Date().toISOString();
  const turnId = prestarted ? '' : createClientId();
  const userMsg: AgentChatMessage = prestarted
    ? prestarted.userMsg
    : { id: `u_${turnId}`, role: 'user', content: trimmed, createdAt: nowIso };
  const assistantMsgId = prestarted ? prestarted.assistantMsgId : `a_${turnId}`;
  const assistantPlaceholder: AgentChatMessage = prestarted
    ? prestarted.assistantPlaceholder
    : { id: assistantMsgId, role: 'assistant', content: '', createdAt: nowIso, toolTraces: [], status: 'streaming' };
  const nextTitle = trimmed.slice(0, 18) + (trimmed.length > 18 ? '…' : '');
  const selectionRevision = prestarted ? prestarted.selectionRevision : selectionRevisionRef.current;

  const abortController = prestarted ? prestarted.abortController : new AbortController();
  if (!prestarted) startTurn(abortController);

  let priorApiHistory = prestarted ? prestarted.priorApiHistory : localSession!.apiHistory;
  let startingAttachment: StartingAgentAttachment | undefined = prestarted?.startingAttachment;
  let authorizedCaseId: string | null = null;
  let turnRevoked = false;
  let lastCheckedSessionVersion = -1;
  let lastCheckedStorage: Storage | undefined;
  let lastRawSessions: string | null | undefined;
  let lastRawCases: string | null | undefined;
  let lastRawLegacyCase: string | null | undefined;
  let hasCheckedStorage = false;
  let storageDirty = true;
  const markStorageDirty = () => { storageDirty = true; };
  const hasWindowEvents = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
  if (hasWindowEvents) {
    window.addEventListener('storage', markStorageDirty);
    window.addEventListener(CASES_STORE_EVENT, markStorageDirty);
  }
  const cleanupTurnListeners = () => {
    if (hasWindowEvents) {
      window.removeEventListener('storage', markStorageDirty);
      window.removeEventListener(CASES_STORE_EVENT, markStorageDirty);
    }
  };
  const isTurnRevoked = (force = false) => {
    if (turnRevoked || !startingAttachment) return turnRevoked;
    const currentVersion = getAgentSessionsWriteVersion();
    const storage = readBrowserStorage();
    const rawSessions = storage ? readLocalValue(AGENT_SESSIONS_STORAGE_KEY, storage) : null;
    const rawCases = storage && authorizedCaseId !== null ? readLocalValue(PERSONAL_CASES_STORAGE_KEY, storage) : null;
    const legacyCase = storage && authorizedCaseId !== null ? readLocalValue(`mingyu.v2.personalCase:${authorizedCaseId}`, storage) : null;
    if (
      hasCheckedStorage &&
      !force && !storageDirty &&
      currentVersion === lastCheckedSessionVersion &&
      storage === lastCheckedStorage &&
      rawSessions === lastRawSessions &&
      rawCases === lastRawCases &&
      legacyCase === lastRawLegacyCase
    ) {
      return false;
    }
    hasCheckedStorage = true;
    lastCheckedSessionVersion = currentVersion;
    lastCheckedStorage = storage;
    lastRawSessions = rawSessions;
    lastRawCases = rawCases;
    lastRawLegacyCase = legacyCase;
    storageDirty = false;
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
    if (!latest || abortController.signal.aborted) return;
    if (!latest.content.trim() && !latest.reasoning?.trim() && latest.toolTraces.length === 0) return;
    const traceSig = latest.toolTraces
      .map((trace) => `${trace.id}:${trace.status}:${trace.repromptToken ?? ''}`)
      .join('|');
    const sig = `${latest.content.length}:${latest.reasoning?.length ?? 0}:${latest.toolTraces.length}:${traceSig}`;
    if (sig === lastCheckpointSig) return;
    const now = Date.now();
    if (!force && now - lastCheckpointAt < 3000) return;
    if (isTurnRevoked(true)) return;
    lastCheckpointSig = sig;
    lastCheckpointAt = now;
    const snapshot = latest;
    void updateSession(sessionId, (session) => {
      if (abortController.signal.aborted || isTurnRevoked(true)) return session;
      if (session.apiHistoryTurnIds?.includes(assistantMsgId)) return session;
      const target = session.messages.find((message) => message.id === assistantMsgId);
      if (!target || (target.status !== 'streaming' && target.status !== 'stopped')) return session;
      return updateAssistant(session, {
        content: snapshot.content,
        reasoning: snapshot.reasoning,
        toolTraces: snapshot.toolTraces,
      }, new Date().toISOString());
    }, { retryTurn: false }).catch(() => undefined);
  };
  const unsubscribePageRescue = { current: () => {} };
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
    const config = prestarted ? prestarted.config : readConfig();
    let savedStart: boolean;
    if (prestarted) {
      savedStart = prestarted.savedStart;
    } else {
      syncPersonalCaseStorage();
      if (draft) pendingDraftSends.current.set(sessionId, abortController);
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
    }
    // A stop before the lock can settle in the first write without starting the provider.
    if (!startingAttachment && savedStart) return;
    abortController.signal.throwIfAborted();
    if (!startingAttachment || !agentSessionsRef.current.some((session) => session.id === sessionId && hasTurn(session))) return;
    if (draft && savedStart) updateUrl(sessionId);
    runningTurn.current = { sessionId, userId: userMsg.id, messageId: assistantMsgId, isRevoked: () => isTurnRevoked(true) };

    const { runAgentTurn, compressApiHistoryToolOutputs } = await loadAgent();
    const attachedCase = startingAttachment.record;
    if (attachedCase && (persistedSessionIds.current.has(sessionId) || startingAttachment.override) && isCaseAvailable(attachedCase.id)) {
      authorizedCaseId = attachedCase.id;
    }
    abortIfRevoked();
    abortController.signal.throwIfAborted();
    lastCheckpointAt = Date.now();
    unsubscribePageRescue.current = subscribePageHideRescue(() => flushStreamingCheckpoint(true));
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
      if (isTurnRevoked(true)) abortController.abort();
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
    const errorMessage = formatAgentTurnError(err);
    try {
      const saved = await updateSession(sessionId, (session) => {
        if (!hasTurn(session)) return session;
        const stopped = isTurnRevoked(true) || abortController.signal.aborted ||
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
    unsubscribePageRescue.current();
    cleanupTurnListeners();
    abortController.signal.removeEventListener('abort', frame.cancel);
    if (agentAbortRef.current === abortController) clearActiveTurn(true);
  }
}
