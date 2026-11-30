import type { AgentApiMessage } from './ai';
import { methodLabels, type Method } from './method-meta';

export const AGENT_SESSIONS_STORAGE_KEY = 'mingyu.v2.agent.sessions';
export const AGENT_ACTIVE_SESSION_KEY = 'mingyu.v2.agent.activeSessionId';
export const AGENT_SESSIONS_EVENT = 'mingyu:agent-sessions-changed';
const MAX_STORED_SESSIONS = 25;

export interface AgentResultSummary {
  title?: string;
  tags?: string[];
  lines?: string[];
}

export interface AgentToolTrace {
  id: string;
  name: string;
  label: string;
  status: 'running' | 'success' | 'error';
  argsText: string;
  method?: Method;
  methodLabel?: string;
  question?: string;
  summary?: AgentResultSummary;
  repromptToken?: string;
  payload?: Record<string, unknown>;
  fullResult?: unknown;
  outputPreview?: string;
  errorMessage?: string;
}

export interface AgentChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  createdAt: string;
  attachedCaseName?: string;
  turnSequence?: number;
  toolTraces?: AgentToolTrace[];
  status?: 'streaming' | 'done' | 'incomplete' | 'stopped' | 'error';
  errorMessage?: string;
}

export interface AgentChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  attachedCaseId: string | null;
  messages: AgentChatMessage[];
  apiHistory: AgentApiMessage[];
  apiHistoryTurnIds?: string[];
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createEmptyAgentSession(attachedCaseId: string | null = null): AgentChatSession {
  const now = new Date().toISOString();
  return {
    id: makeId('chat'),
    title: '新算命对话',
    createdAt: now,
    updatedAt: now,
    attachedCaseId,
    messages: [],
    apiHistory: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function stringList(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : undefined;
}

function sanitizeTrace(raw: unknown): AgentToolTrace | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string' ||
      typeof raw.label !== 'string' || typeof raw.argsText !== 'string' ||
      (raw.status !== 'running' && raw.status !== 'success' && raw.status !== 'error')) return null;
  return {
    id: raw.id,
    name: raw.name,
    label: raw.label,
    status: raw.status,
    argsText: raw.argsText,
    method: typeof raw.method === 'string' && Object.hasOwn(methodLabels, raw.method) ? raw.method as Method : undefined,
    methodLabel: optionalString(raw.methodLabel),
    question: optionalString(raw.question),
    summary: isRecord(raw.summary) ? {
      title: optionalString(raw.summary.title),
      tags: stringList(raw.summary.tags),
      lines: stringList(raw.summary.lines),
    } : undefined,
    repromptToken: optionalString(raw.repromptToken),
    payload: isRecord(raw.payload) ? raw.payload : undefined,
    outputPreview: optionalString(raw.outputPreview),
    errorMessage: optionalString(raw.errorMessage),
  };
}

function validToolCall(raw: unknown): boolean {
  return isRecord(raw) && typeof raw.id === 'string' && raw.type === 'function' &&
    isRecord(raw.function) && typeof raw.function.name === 'string' && typeof raw.function.arguments === 'string';
}

function sanitizeApiHistory(raw: unknown[]): AgentApiMessage[] {
  const history: AgentApiMessage[] = [];
  let pending = new Set<string>();
  let toolStart = 0;
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const { role, content } = entry;
    if (role === 'tool') {
      if (typeof content === 'string' && typeof entry.tool_call_id === 'string' && pending.delete(entry.tool_call_id)) {
        history.push({ role, content, tool_call_id: entry.tool_call_id, name: optionalString(entry.name) });
      }
      continue;
    }
    if (pending.size) {
      history.length = toolStart;
      pending.clear();
    }
    if ((role === 'user' || role === 'system') && typeof content === 'string') {
      history.push({ role, content });
    } else if (role === 'assistant' && (content === null || typeof content === 'string')) {
      if (Array.isArray(entry.tool_calls) && entry.tool_calls.length > 0 && entry.tool_calls.every(validToolCall)) {
        const toolCalls = entry.tool_calls as NonNullable<Extract<AgentApiMessage, { role: 'assistant' }>['tool_calls']>;
        pending = new Set(toolCalls.map((call) => call.id));
        if (pending.size !== toolCalls.length) { pending.clear(); continue; }
        toolStart = history.length;
        history.push({ role, content, tool_calls: toolCalls.map(({ id, function: fn }) => ({
          id, type: 'function', function: { name: fn.name, arguments: fn.arguments },
        })) });
      } else if (typeof content === 'string') {
        history.push({ role, content });
      }
    }
  }
  if (pending.size) history.length = toolStart;
  return history;
}

function sanitizeMessage(raw: unknown): AgentChatMessage | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.content !== 'string' ||
      typeof raw.createdAt !== 'string' || (raw.role !== 'user' && raw.role !== 'assistant')) return null;
  const status = raw.status === 'streaming' ? 'stopped' : raw.status;
  return {
    id: raw.id,
    role: raw.role,
    content: raw.content,
    createdAt: raw.createdAt,
    status: status === 'done' || status === 'incomplete' || status === 'stopped' || status === 'error' ? status : undefined,
    reasoning: optionalString(raw.reasoning),
    attachedCaseName: optionalString(raw.attachedCaseName),
    turnSequence: typeof raw.turnSequence === 'number' && Number.isSafeInteger(raw.turnSequence) && raw.turnSequence >= 0
      ? raw.turnSequence : undefined,
    errorMessage: optionalString(raw.errorMessage),
    toolTraces: Array.isArray(raw.toolTraces) ? raw.toolTraces.flatMap((trace) => sanitizeTrace(trace) ?? []) : undefined,
  };
}

function orderAgentHistory(
  history: readonly AgentApiMessage[],
  turnIds: readonly string[],
  messages: readonly AgentChatMessage[],
) {
  const starts = history.flatMap((message, index) => message.role === 'user' ? [index] : []);
  if (!turnIds.length || starts.length < turnIds.length) {
    return { apiHistory: [...history], apiHistoryTurnIds: [] };
  }
  // Older sessions may have untracked API turns before the tracked suffix.
  const tracked = starts.slice(-turnIds.length);
  const order = new Map(messages.map((message, index) => [message.id, message.turnSequence ?? index]));
  const turns = turnIds.map((id, index) => ({
    id, messages: history.slice(tracked[index], tracked[index + 1]),
  })).sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  return {
    apiHistory: [...history.slice(0, tracked[0]), ...turns.flatMap((turn) => turn.messages)],
    apiHistoryTurnIds: turns.map((turn) => turn.id),
  };
}

export function sanitizeAgentSessions(entries: readonly unknown[]): AgentChatSession[] {
  const sessions: AgentChatSession[] = [];
  const ids = new Set<string>();
  for (const raw of entries) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id.trim() || ids.has(raw.id) ||
        typeof raw.title !== 'string' || typeof raw.createdAt !== 'string' || typeof raw.updatedAt !== 'string' ||
        !Array.isArray(raw.messages) || !Array.isArray(raw.apiHistory)) continue;
    ids.add(raw.id);
    const messages = raw.messages.flatMap((message) => sanitizeMessage(message) ?? []);
    sessions.push({
      id: raw.id,
      title: raw.title,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
      attachedCaseId: optionalString(raw.attachedCaseId) ?? null,
      messages,
      ...orderAgentHistory(sanitizeApiHistory(raw.apiHistory), stringList(raw.apiHistoryTurnIds) ?? [], messages),
    });
  }
  return sessions;
}

function getAgentStorage(): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function loadAgentSessions(storage = getAgentStorage()): AgentChatSession[] {
  try {
    const raw = storage?.getItem(AGENT_SESSIONS_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? sanitizeAgentSessions(parsed) : [];
  } catch {
    return [];
  }
}

/** 每次只应用当前操作，保留其他标签页或备份导入写入的会话。 */
export function commitAgentSessions(
  update: (current: AgentChatSession[]) => AgentChatSession[],
  storage = getAgentStorage(),
): AgentChatSession[] | null {
  try {
    if (!storage) return null;
    const raw = storage.getItem(AGENT_SESSIONS_STORAGE_KEY);
    let parsed: unknown;
    try { parsed = raw ? JSON.parse(raw) : []; } catch { parsed = []; }
    const current = Array.isArray(parsed) ? sanitizeAgentSessions(parsed) : [];
    const next = update(current);
    if (next === current) return current;
    const retained = sanitizeAgentSessions(next).slice(0, MAX_STORED_SESSIONS);
    storage.setItem(AGENT_SESSIONS_STORAGE_KEY, JSON.stringify(retained));
    if (typeof window !== 'undefined' && storage === getAgentStorage()) {
      window.dispatchEvent(new Event(AGENT_SESSIONS_EVENT));
    }
    return retained;
  } catch {
    return null;
  }
}

export function withAgentSessionWriteLock<T>(write: () => T): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? locks.request(AGENT_SESSIONS_STORAGE_KEY, write) : Promise.resolve(write());
}

export function mergeCompletedAgentTurn(
  session: AgentChatSession,
  assistant: AgentChatMessage,
  apiTurn: readonly AgentApiMessage[],
  compactHistory: (history: AgentApiMessage[]) => AgentApiMessage[],
): AgentChatSession {
  if (session.apiHistoryTurnIds?.includes(assistant.id) ||
      !session.messages.some((message) => message.id === assistant.id && message.role === 'assistant')) return session;
  const ordered = orderAgentHistory([...session.apiHistory, ...apiTurn],
    [...(session.apiHistoryTurnIds ?? []), assistant.id], session.messages);
  return {
    ...session,
    updatedAt: new Date().toISOString(),
    messages: session.messages.map((message) => message.id === assistant.id
      ? { ...assistant, turnSequence: message.turnSequence } : message),
    ...ordered,
    apiHistory: compactHistory(ordered.apiHistory),
  };
}

export function mergeAgentSessions(
  incoming: readonly unknown[],
  storage = getAgentStorage(),
): { added: number; failed: boolean } {
  const valid = incoming.flatMap((entry) => sanitizeAgentSessions([entry]));
  let newIds = new Set<string>();
  const saved = commitAgentSessions((existing) => {
    const ids = new Set(existing.map((session) => session.id));
    const added = valid.filter((session) => {
      if (ids.has(session.id)) return false;
      ids.add(session.id);
      return true;
    });
    newIds = new Set(added.map((session) => session.id));
    return added.length ? [...existing, ...added] : existing;
  }, storage);
  const added = saved?.filter((session) => newIds.has(session.id)).length ?? 0;
  return { added, failed: saved === null || added < newIds.size || valid.length < incoming.length };
}

export function onAgentSessionsChange(listener: () => void): () => void {
  const target = window;
  const onStorage = (event: StorageEvent) => {
    if (event.key === AGENT_SESSIONS_STORAGE_KEY || event.key === null) listener();
  };
  target.addEventListener(AGENT_SESSIONS_EVENT, listener);
  target.addEventListener('storage', onStorage);
  return () => {
    target.removeEventListener(AGENT_SESSIONS_EVENT, listener);
    target.removeEventListener('storage', onStorage);
  };
}

export function loadActiveAgentSessionId(): string | null {
  try {
    return window.localStorage.getItem(AGENT_ACTIVE_SESSION_KEY);
  } catch {
    return null;
  }
}

export function saveActiveAgentSessionId(id: string): void {
  try {
    window.localStorage.setItem(AGENT_ACTIVE_SESSION_KEY, id);
  } catch {}
}
