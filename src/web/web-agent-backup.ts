import { sameJsonValue } from '../core/json-value';
import { createClientId } from '../lib/client-id';
import {
  commitAgentSessions, getAgentStorage, MAX_STORED_SESSIONS, sanitizeAgentSessions, type AgentChatSession,
} from './web-agent-session-store';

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
        candidate = { ...session, id: createClientId('agent-import') };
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
