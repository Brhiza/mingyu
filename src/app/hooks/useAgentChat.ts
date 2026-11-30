import * as React from 'react';
import { getActiveCaseId, type PersonalCase } from '../../v2-ui/cases-store';
import {
  createEmptyAgentSession,
  loadAgentSessions,
  saveActiveAgentSessionId,
  commitAgentSessions,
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

/**
 * 站内多轮 AI 对话与工具调用 Agent 状态管理 Hook（按需动态加载 `web-agent` 运行时）。
 */
export function useAgentChat({
  initialChatSessionId,
  activeRoute,
  activeDomainHint,
  personalCases,
}: UseAgentChatOptions) {
  const [agentSessions, setAgentSessions] = React.useState<AgentChatSession[]>(() => {
    const loaded = loadAgentSessions();
    if (loaded.some((s) => s.messages.length === 0)) return loaded;
    return [createEmptyAgentSession(getActiveCaseId()), ...loaded];
  });

  const [activeAgentSessionId, setActiveAgentSessionId] = React.useState<string>(() => {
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
  const writingSessions = React.useRef(false);
  const runningTurn = React.useRef<{ sessionId: string; messageId: string } | null>(null);
  const replaceSessions = React.useCallback((sessions: AgentChatSession[]) => {
    agentSessionsRef.current = sessions;
    setAgentSessions(sessions);
  }, []);

  const commitSessions = React.useCallback((update: (current: AgentChatSession[]) => AgentChatSession[]) => withAgentSessionWriteLock(() => {
    writingSessions.current = true;
    try {
      let edited: AgentChatSession[] | undefined;
      const saved = commitAgentSessions((current) => {
        edited = update(current);
        return edited;
      });
      const retained = new Set(saved?.map((session) => session.id));
      const next = saved ? (edited ?? saved).filter((session) => retained.has(session.id))
        : update(agentSessionsRef.current);
      replaceSessions(next);
    } finally {
      writingSessions.current = false;
    }
  }), [replaceSessions]);

  const addAgentSession = React.useCallback((session: AgentChatSession) => {
    void commitSessions((current) => [session, ...current.filter((item) => item.id !== session.id)]);
  }, [commitSessions]);

  const updateSession = React.useCallback((
    id: string,
    update: (session: AgentChatSession) => AgentChatSession,
    draft?: AgentChatSession,
  ) => {
    return commitSessions((current) => {
      if (current.some((session) => session.id === id)) {
        return current.map((session) => session.id === id ? update(session) : session);
      }
      return draft ? [update(draft), ...current] : current;
    });
  }, [commitSessions]);
  const agentRunningRef = React.useRef(agentRunning);
  agentRunningRef.current = agentRunning;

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
  }, [activeAgentSession, activeAgentSessionId]);

  React.useEffect(() => {
    if (activeAgentSession?.id) {
      saveActiveAgentSessionId(activeAgentSession.id);
    }
  }, [activeAgentSession?.id]);

  React.useEffect(() => {
    const sync = () => {
      if (writingSessions.current) return;
      const current = loadAgentSessions();
      const turn = runningTurn.current;
      const local = agentSessionsRef.current.find((session) => session.id === turn?.sessionId);
      const pending = local?.messages.find((message) => message.id === turn?.messageId);
      const latest = current.map((session) => pending && session.id === turn?.sessionId
        ? { ...session, messages: session.messages.map((message) => message.id === pending.id ? pending : message) }
        : session);
      if (turn && !current.some((session) =>
        session.id === turn.sessionId && session.messages.some((message) => message.id === turn.messageId))) {
        agentAbortRef.current?.abort();
      }
      replaceSessions(latest.length ? latest : [createEmptyAgentSession(getActiveCaseId())]);
    };
    const unsubscribe = onAgentSessionsChange(sync);
    return () => {
      unsubscribe();
      agentAbortRef.current?.abort();
    };
  }, [replaceSessions]);

  const handleAgentSelectAttachedCase = React.useCallback(
    (caseId: string | null) => {
      if (!activeAgentSession) return;
      void updateSession(
        activeAgentSession.id,
        (session) => ({ ...session, attachedCaseId: caseId }),
        activeAgentSession.messages.length === 0 ? activeAgentSession : undefined,
      );
    },
    [activeAgentSession, updateSession],
  );

  const handleAgentNewChat = React.useCallback(() => {
    if (agentRunning) return;
    const fresh = createEmptyAgentSession(activeAgentSession?.attachedCaseId ?? getActiveCaseId());
    addAgentSession(fresh);
    setActiveAgentSessionId(fresh.id);
    if (activeRoute === 'chat' && typeof window !== 'undefined') {
      const nextUrl = buildWorkspaceUrl({
        route: 'chat',
        domainHint: activeDomainHint,
        chatSessionId: fresh.id,
      });
      window.history.replaceState(null, '', nextUrl);
    }
  }, [activeAgentSession?.attachedCaseId, activeDomainHint, activeRoute, agentRunning, addAgentSession]);

  const handleAgentSelectSession = React.useCallback(
    (id: string) => {
      if (agentRunning && id !== activeAgentSession?.id) {
        agentAbortRef.current?.abort();
      }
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
    [activeAgentSession?.id, activeDomainHint, activeRoute, agentRunning],
  );

  const handleAgentDeleteSession = React.useCallback(
    (id: string) => {
      if (agentRunning && id === activeAgentSession?.id) return;
      commitSessions((current) => {
        const filtered = current.filter((session) => session.id !== id);
        return filtered.length ? filtered : [createEmptyAgentSession(getActiveCaseId())];
      });
    },
    [activeAgentSession?.id, agentRunning, commitSessions],
  );

  const handleAgentStop = React.useCallback(() => {
    agentAbortRef.current?.abort();
  }, []);

  const handleAgentSendMessage = React.useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || agentAbortRef.current || !activeAgentSession) return;

      const sessionId = activeAgentSession.id;
      const attachedCase =
        personalCases.find((c) => c.id === activeAgentSession.attachedCaseId) ?? null;
      const nowIso = new Date().toISOString();
      const turnId = crypto.randomUUID();
      const userMsg: AgentChatMessage = {
        id: `u_${turnId}`,
        role: 'user',
        content: trimmed,
        createdAt: nowIso,
        ...(attachedCase ? { attachedCaseName: attachedCase.name } : {}),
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

      const nextTitle =
        activeAgentSession.messages.length === 0
          ? trimmed.slice(0, 18) + (trimmed.length > 18 ? '…' : '')
          : activeAgentSession.title;

      const abortController = new AbortController();
      agentAbortRef.current = abortController;
      let priorApiHistory = activeAgentSession.apiHistory;
      await updateSession(sessionId, (session) => {
        priorApiHistory = session.apiHistory;
        return {
          ...session,
          title: session.messages.length === 0 ? nextTitle : session.title,
          updatedAt: nowIso,
          messages: [...session.messages, userMsg, { ...assistantPlaceholder, turnSequence: session.messages.length + 1 }],
        };
      }, activeAgentSession.messages.length === 0 ? activeAgentSession : undefined);
      if (!agentSessionsRef.current.some((session) =>
        session.id === sessionId && session.messages.some((message) => message.id === assistantMsgId))) {
        agentAbortRef.current = null;
        runningTurn.current = null;
        return;
      }
      runningTurn.current = { sessionId, messageId: assistantMsgId };
      setAgentRunning(true);
      setAgentStatusText('正在思考并选择合适工具…');

      void import('../../web-agent')
        .then(async ({ runAgentTurn, compressApiHistoryToolOutputs }) => {
          const res = await runAgentTurn({
            userText: trimmed,
            priorApiHistory,
            attachedCase,
            signal: abortController.signal,
            callbacks: {
              onAssistantUpdate: ({ content, reasoning, toolTraces, statusText }) => {
                if (abortController.signal.aborted) return;
                if (statusText) setAgentStatusText(statusText);
                replaceSessions(agentSessionsRef.current.map((session) =>
                  session.id === sessionId ? {
                    ...session,
                    messages: session.messages.map((message) =>
                      message.id === assistantMsgId ? { ...message, content, reasoning, toolTraces } : message),
                  } : session,
                ));
              },
            },
          });
          await updateSession(sessionId, (session) => mergeCompletedAgentTurn(session, {
            ...assistantPlaceholder,
            content: res.finalContent,
            reasoning: res.finalReasoning,
            toolTraces: res.toolTraces,
            status: res.finishReason === 'length' ? 'incomplete' : res.errorMessage ? 'error' : 'done',
            errorMessage: res.errorMessage,
          }, res.nextApiHistory.slice(priorApiHistory.length), compressApiHistoryToolOutputs));
        })
        .catch(async (err) => {
          const isAborted =
            abortController.signal.aborted ||
            (err instanceof DOMException && err.name === 'AbortError');
          const msgText = isAborted
            ? undefined
            : err instanceof TypeError
              ? '无法连接模型服务，请检查接口地址、网络或跨域设置。'
              : err instanceof Error
                ? err.message
                : '模型请求失败。';
          const pending = agentSessionsRef.current.find((session) => session.id === sessionId)
            ?.messages.find((message) => message.id === assistantMsgId);
          await updateSession(sessionId, (session) => {
            if (!session.messages.some((message) => message.id === assistantMsgId)) return session;
            return {
              ...session,
              updatedAt: new Date().toISOString(),
              messages: session.messages.map((message) => message.id === assistantMsgId ? {
                ...(pending ?? message),
                status: isAborted ? 'stopped' : 'error',
                errorMessage: msgText,
              } : message),
            };
          });
        })
        .finally(() => {
          if (agentAbortRef.current === abortController) {
            agentAbortRef.current = null;
            runningTurn.current = null;
            setAgentRunning(false);
            setAgentStatusText('');
          }
        });
    },
    [activeAgentSession, personalCases, replaceSessions, updateSession],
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
