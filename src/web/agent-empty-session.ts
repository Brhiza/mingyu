import { createClientId } from '../lib/client-id';
import type { AgentChatSession } from './web-agent-session-store';

export function createEmptyAgentSession(attachedCaseId: string | null = null): AgentChatSession {
  const now = new Date().toISOString();
  return {
    id: createClientId('chat'),
    title: '新算命对话',
    createdAt: now,
    updatedAt: now,
    attachedCaseId,
    messages: [],
    apiHistory: [],
  };
}
