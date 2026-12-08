export type ReadingMessageStatus = 'streaming' | 'stopped' | 'incomplete' | 'failed';

export interface ReadingMessage {
  role: 'user' | 'assistant';
  content: string;
  displayContent?: string;
  reasoning?: string;
  status?: ReadingMessageStatus;
  restarted?: boolean;
}

export function isReadingMessageList(value: unknown): value is ReadingMessage[] {
  return Array.isArray(value) && value.every((message: ReadingMessage | null) =>
    message !== null && typeof message === 'object' &&
    (message.role === 'user' || message.role === 'assistant') &&
    typeof message.content === 'string' &&
    (message.displayContent === undefined || typeof message.displayContent === 'string') &&
    (message.reasoning === undefined || typeof message.reasoning === 'string') &&
    (message.status === undefined || message.status === 'stopped' || message.status === 'incomplete' || message.status === 'failed') &&
    (message.restarted === undefined || typeof message.restarted === 'boolean'));
}
