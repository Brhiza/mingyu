export interface ReadingMessage {
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
}

export function isReadingMessageList(value: unknown): value is ReadingMessage[] {
  return Array.isArray(value) && value.every((message: ReadingMessage | null) =>
    message !== null && typeof message === 'object' &&
    (message.role === 'user' || message.role === 'assistant') &&
    typeof message.content === 'string' &&
    (message.reasoning === undefined || typeof message.reasoning === 'string'));
}
