import { asRecord } from '../lib/record-coerce';
import { nonNegativeInteger, onStorageChange, optionalString, pickStringFields, stringList } from './browser-storage';
import { warnDev } from '../lib/dev-log';
import { sameJsonValue } from '../core/json-value';
import { normalizeAgentProviderOrigin, sanitizeToolCallExtraContent, type AgentApiMessage, type AgentProviderOrigin, type AgentToolCall } from '../ai';
import { methodLabels, type Method } from '../method-meta';

export const AGENT_SESSIONS_STORAGE_KEY = 'mingyu.v2.agent.sessions';
export const AGENT_ACTIVE_SESSION_KEY = 'mingyu.v2.agent.activeSessionId';
export const AGENT_SESSIONS_EVENT = 'mingyu:agent-sessions-changed';
export const MAX_STORED_SESSIONS = 25;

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
  extra_content?: Record<string, unknown>;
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

export type AgentHistoryMessage = Exclude<AgentApiMessage, { role: 'user' }>
  | { role: 'user'; content: string; providerOrigin?: AgentProviderOrigin };

export interface AgentChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  attachedCaseId: string | null;
  attachmentVersion?: number;
  messages: AgentChatMessage[];
  apiHistory: AgentHistoryMessage[];
  apiHistoryTurnIds?: string[];
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createEmptyAgentSession(attachedCaseId: string | null = null): AgentChatSession {
  const now = new Date().toISOString();
  return { id: makeId('chat'), title: '新算命对话', createdAt: now, updatedAt: now,
    attachedCaseId, messages: [], apiHistory: [], };
}

export function readAttachmentVersion(session: AgentChatSession): number {
  return session.attachmentVersion ?? 0;
}

export function setAgentSessionAttachedCase(session: AgentChatSession, caseId: string | null): AgentChatSession {
  const version = readAttachmentVersion(session);
  return {
    ...session,
    attachedCaseId: caseId,
    attachmentVersion: version === Number.MAX_SAFE_INTEGER ? 0 : version + 1,
    updatedAt: new Date().toISOString(),
  };
}

export function readAgentResultSummary(value: unknown): AgentResultSummary | undefined {
  const summary = asRecord(value);
  if (summary) return {
    title: optionalString(summary.title),
    tags: stringList(summary.tags),
    lines: stringList(summary.lines),
  };
}

function sanitizeTrace(value: unknown): AgentToolTrace | null {
  const raw = asRecord(value);
  if (!raw || typeof raw.id !== 'string' || typeof raw.name !== 'string' ||
      typeof raw.label !== 'string' || typeof raw.argsText !== 'string' ||
      (raw.status !== 'running' && raw.status !== 'success' && raw.status !== 'error')) return null;
  const extraContent = sanitizeToolCallExtraContent(raw.extra_content);
  return {
    id: raw.id, name: raw.name, label: raw.label, status: raw.status, argsText: raw.argsText,
    ...(extraContent && { extra_content: extraContent }),
    method: typeof raw.method === 'string' && Object.hasOwn(methodLabels, raw.method) ? raw.method as Method : undefined,
    ...pickStringFields(raw, ['methodLabel', 'question', 'repromptToken', 'outputPreview', 'errorMessage']),
    summary: readAgentResultSummary(raw.summary),
    payload: asRecord(raw.payload),
  };
}

function validToolCall(value: unknown): value is AgentToolCall {
  const raw = asRecord(value);
  const fn = asRecord(raw?.function);
  return typeof raw?.id === 'string' && raw.type === 'function' &&
    typeof fn?.name === 'string' && typeof fn.arguments === 'string';
}

type ToolReply = Extract<AgentApiMessage, { role: 'tool' }>;

/** A replayable tool round has exactly one response for each distinct call. */
export function completeToolReplies(calls: readonly AgentToolCall[], replies: readonly ToolReply[], checkNames = true) {
  const pending = new Map(calls.map(({ id, function: { name } }) => [id, name]));
  if (pending.size !== calls.length) return;
  const matched = replies.filter((reply) => {
    const name = pending.get(reply.tool_call_id);
    if (name === undefined || (checkNames && reply.name !== undefined && reply.name !== name)) return false;
    return pending.delete(reply.tool_call_id);
  });
  if (!pending.size) return matched;
}

function sanitizeToolCall({ id, function: fn, extra_content }: AgentToolCall): AgentToolCall {
  const extraContent = sanitizeToolCallExtraContent(extra_content);
  return { id, type: 'function', function: { name: fn.name, arguments: fn.arguments },
    ...(extraContent && { extra_content: extraContent }) };
}

function sanitizeApiHistory(raw: unknown[]): AgentHistoryMessage[] {
  const entries = raw.map(asRecord).filter((entry) => entry !== undefined);
  const history: AgentHistoryMessage[] = [];
  for (let index = 0; index < entries.length; index++) {
    const { role, content, providerOrigin: rawOrigin, tool_calls, reasoning_content } = entries[index];
    if (role === 'user' && typeof content === 'string') {
      const providerOrigin = normalizeAgentProviderOrigin(rawOrigin);
      history.push({ role, content, ...(providerOrigin && { providerOrigin }) });
    }
    if (role !== 'assistant' || (content !== null && typeof content !== 'string')) continue;
    const reasoning = typeof reasoning_content === 'string' ? { reasoning_content } : {};
    if (!Array.isArray(tool_calls) || !tool_calls.length || !tool_calls.every(validToolCall)) {
      if (typeof content === 'string') history.push({ role, content, ...reasoning });
      continue;
    }
    const replies: ToolReply[] = [];
    while (entries[index + 1]?.role === 'tool') {
      const { content, tool_call_id, name } = entries[++index];
      if (typeof content === 'string' && typeof tool_call_id === 'string') {
        replies.push({ role: 'tool', content, tool_call_id, name: optionalString(name) });
      }
    }
    const matched = completeToolReplies(tool_calls, replies, false);
    if (matched) history.push({ role, content, ...reasoning, tool_calls: tool_calls.map(sanitizeToolCall) }, ...matched);
  }
  return history;
}

function sanitizeMessage(value: unknown): AgentChatMessage | null {
  const raw = asRecord(value);
  if (!raw || typeof raw.id !== 'string' || typeof raw.content !== 'string' ||
      typeof raw.createdAt !== 'string' || (raw.role !== 'user' && raw.role !== 'assistant')) return null;
  const status = raw.status === 'streaming' ? 'stopped' : raw.status;
  return {
    id: raw.id, role: raw.role, content: raw.content, createdAt: raw.createdAt,
    status: status === 'done' || status === 'incomplete' || status === 'stopped' || status === 'error' ? status : undefined,
    ...pickStringFields(raw, ['reasoning', 'attachedCaseName', 'errorMessage']),
    turnSequence: nonNegativeInteger(raw.turnSequence),
    toolTraces: Array.isArray(raw.toolTraces) ? raw.toolTraces.flatMap((trace) => sanitizeTrace(trace) ?? []) : undefined,
  };
}

function orderAgentHistory(
  history: readonly AgentHistoryMessage[],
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
  for (const value of entries) {
    const raw = asRecord(value);
    if (!raw || typeof raw.id !== 'string' || !raw.id.trim() || ids.has(raw.id) ||
        typeof raw.title !== 'string' || typeof raw.createdAt !== 'string' || typeof raw.updatedAt !== 'string' ||
        !Array.isArray(raw.messages) || !Array.isArray(raw.apiHistory)) continue;
    ids.add(raw.id);
    const messages = raw.messages.flatMap((message) => sanitizeMessage(message) ?? []);
    const attachmentVersion = nonNegativeInteger(raw.attachmentVersion);
    sessions.push({
      id: raw.id, title: raw.title, createdAt: raw.createdAt, updatedAt: raw.updatedAt,
      attachedCaseId: optionalString(raw.attachedCaseId) ?? null,
      ...(attachmentVersion !== undefined && { attachmentVersion }),
      messages,
      ...orderAgentHistory(sanitizeApiHistory(raw.apiHistory), stringList(raw.apiHistoryTurnIds) ?? [], messages),
    });
  }
  return sessions;
}

function getAgentStorage(): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : globalThis.localStorage;
  } catch (error) {
    warnDev('web-agent-storage', '无法访问浏览器对话存储', error);
    return undefined;
  }
}

export function loadAgentSessions(storage = getAgentStorage()): AgentChatSession[] {
  return readStoredAgentSessions(storage) ?? [];
}

export function readStoredAgentSessions(storage = getAgentStorage()): AgentChatSession[] | null {
  try {
    return storage ? readSessions(storage) : null;
  } catch (error) {
    warnDev('web-agent-storage', '读取本地对话记录失败', error instanceof Error ? error.name : undefined);
    return null;
  }
}

function readSessions(storage: Storage): AgentChatSession[] {
  const parsed: unknown = JSON.parse(storage.getItem(AGENT_SESSIONS_STORAGE_KEY) || '[]');
  if (!Array.isArray(parsed)) throw new Error('本地对话数据格式有误。');
  return sanitizeAgentSessions(parsed);
}

/** 每次只应用当前操作，保留其他标签页或备份导入写入的会话。 */
export function commitAgentSessions(
  update: (current: AgentChatSession[]) => AgentChatSession[],
  storage = getAgentStorage(),
): AgentChatSession[] | { capacityExceeded: true } | null {
  try {
    if (!storage) return null;
    const current = readSessions(storage);
    const next = update(current);
    if (next === current) return current;
    const retained = sanitizeAgentSessions(next);
    const previousIds = new Set(current.map(({ id }) => id));
    if (retained.length > MAX_STORED_SESSIONS && retained.some(({ id }) => !previousIds.has(id))) {
      return { capacityExceeded: true };
    }
    storage.setItem(AGENT_SESSIONS_STORAGE_KEY, JSON.stringify(retained));
    if (typeof window !== 'undefined' && storage === getAgentStorage()) {
      window.dispatchEvent(new Event(AGENT_SESSIONS_EVENT));
    }
    return retained;
  } catch (error) {
    warnDev('web-agent-storage', '保存本地对话记录失败', error instanceof Error ? error.name : undefined);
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
  apiTurn: readonly AgentHistoryMessage[],
  compactHistory: (history: AgentHistoryMessage[]) => AgentHistoryMessage[],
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
  let added = 0;
  let skipped = false;
  const saved = commitAgentSessions((existing) => {
    const byId = new Map(existing.map((session) => [session.id, session]));
    const additions: AgentChatSession[] = [];
    for (const session of valid) {
      const current = byId.get(session.id);
      let candidate = session;
      if (current) {
        const sameConversation = (item: AgentChatSession) => sameJsonValue(item.messages, session.messages) &&
          sameJsonValue(item.apiHistory, session.apiHistory) && sameJsonValue(item.apiHistoryTurnIds, session.apiHistoryTurnIds);
        if (sameConversation(current) || [...existing, ...additions].some((item) =>
          item.id.startsWith('agent-import_') && sameConversation(item))) continue;
        // Keep both conversation branches, including their tool-call histories.
        candidate = { ...session, id: makeId('agent-import') };
      }
      if (existing.length + additions.length >= MAX_STORED_SESSIONS) {
        skipped = true;
        continue;
      }
      additions.push(candidate);
      byId.set(candidate.id, candidate);
    }
    added = additions.length;
    return added ? [...existing, ...additions] : existing;
  }, storage);
  return { added: Array.isArray(saved) ? added : 0, failed: !Array.isArray(saved) || skipped || valid.length < incoming.length };
}

export function onAgentSessionsChange(listener: () => void): () => void {
  return onStorageChange([AGENT_SESSIONS_STORAGE_KEY], [AGENT_SESSIONS_EVENT], listener);
}

export function loadActiveAgentSessionId(): string | null {
  try {
    return getAgentStorage()?.getItem(AGENT_ACTIVE_SESSION_KEY) ?? null;
  } catch (error) {
    warnDev('web-agent-storage', '读取当前对话失败', error);
    return null;
  }
}

export function saveActiveAgentSessionId(id: string): boolean {
  const storage = getAgentStorage();
  if (!storage) return false;
  try {
    storage.setItem(AGENT_ACTIVE_SESSION_KEY, id);
    return true;
  } catch (error) {
    warnDev('web-agent-storage', '保存当前对话失败', error);
    return false;
  }
}
