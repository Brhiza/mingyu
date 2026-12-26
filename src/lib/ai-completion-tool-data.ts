export const MAX_AGENT_TOOL_CALLS_PER_ROUND = 8;
export const AGENT_TOOL_CALL_LIMIT_FINISH_REASON = 'tool_call_limit';

const MAX_AGENT_TOOL_EXTRA_CONTENT_BYTES = 256 * 1024;
const MAX_AGENT_TOOL_EXTRA_CONTENT_DEPTH = 24;

export interface AgentToolCall {
  id: string;
  type: 'function';
  extra_content?: Record<string, unknown>;
  function: {
    name: string;
    arguments: string;
  };
}

export type CompletionPiece = Record<string, unknown> & {
  content?: unknown;
  tool_calls?: Array<{
    index?: unknown;
    id?: unknown;
    type?: unknown;
    extra_content?: unknown;
    function?: { name?: unknown; arguments?: unknown };
  }>;
};

export function isJsonObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function sanitizeToolCallExtraContent(value: unknown): Record<string, unknown> | undefined {
  if (!isJsonObject(value)) return undefined;
  const invalid = Symbol();
  let budget = MAX_AGENT_TOOL_EXTRA_CONTENT_BYTES;
  function copyJsonValue(entry: unknown, depth: number): unknown {
    if (--budget < 0 || depth > MAX_AGENT_TOOL_EXTRA_CONTENT_DEPTH) return invalid;
    if (typeof entry === 'string') return (budget -= entry.length) >= 0 ? entry : invalid;
    if (typeof entry === 'number') return Number.isFinite(entry) ? entry : invalid;
    if (entry === null || typeof entry === 'boolean') return entry;
    if (Array.isArray(entry)) {
      const items: unknown[] = [];
      for (const item of entry) {
        const copy = copyJsonValue(item, depth + 1);
        if (copy === invalid) return invalid;
        items.push(copy);
      }
      return items;
    }
    if (!isJsonObject(entry)) return invalid;
    const entries: [string, unknown][] = [];
    for (const [key, item] of Object.entries(entry)) {
      if ((budget -= key.length) < 0) return invalid;
      const copy = copyJsonValue(item, depth + 1);
      if (copy === invalid) return invalid;
      entries.push([key, copy]);
    }
    return Object.fromEntries(entries);
  }
  // Drop the entire field when invalid. Truncation could corrupt an opaque signature.
  const copy = copyJsonValue(value, 0);
  if (isJsonObject(copy) && new TextEncoder().encode(JSON.stringify(copy)).byteLength <= MAX_AGENT_TOOL_EXTRA_CONTENT_BYTES) return copy;
  return undefined;
}
