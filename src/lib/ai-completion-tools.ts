import {
  AGENT_TOOL_CALL_LIMIT_FINISH_REASON, MAX_AGENT_TOOL_CALLS_PER_ROUND,
  isJsonObject, sanitizeToolCallExtraContent, type AgentToolCall,
} from './ai-completion-tool-data';

export {
  AGENT_TOOL_CALL_LIMIT_FINISH_REASON, MAX_AGENT_TOOL_CALLS_PER_ROUND,
  isJsonObject, sanitizeToolCallExtraContent, type AgentToolCall, type CompletionPiece,
} from './ai-completion-tool-data';

const MAX_AGENT_TOOL_ARGUMENT_LENGTH = 256 * 1024;
const MAX_AGENT_TOOL_IDENTIFIER_LENGTH = 256;

type ToolCallFragment = {
  sequence: number;
  id: string;
  name: string;
  args: string;
  extra: Record<string, unknown> | undefined;
  invalid: boolean;
};

type ToolCallSlot = {
  call: AgentToolCall;
  fragments: ToolCallFragment[];
  invalid: boolean;
};

function mergeToolCallExtraContent(previous: Record<string, unknown>, delta: Record<string, unknown>): Record<string, unknown> {
  return {
    ...previous,
    ...Object.fromEntries(Object.entries(delta).map(([key, value]) => {
      const existing = Object.hasOwn(previous, key) ? previous[key] : undefined;
      return [key, isJsonObject(existing) && isJsonObject(value) ? mergeToolCallExtraContent(existing, value) : value];
    })),
  };
}

function createToolCallSlot(): ToolCallSlot {
  return { call: { id: '', type: 'function', function: { name: '', arguments: '' } }, fragments: [], invalid: false };
}

function appendToolCallFragment(slot: ToolCallSlot, fragment: ToolCallFragment): void {
  const { call } = slot;
  const { id, name, args, extra, invalid } = fragment;
  slot.invalid ||= invalid || (id !== '' && call.id !== '' && call.id !== id);
  if (id) call.id = id;
  call.function.name += name;
  call.function.arguments += args;
  if (extra) {
    const merged = call.extra_content ? sanitizeToolCallExtraContent(mergeToolCallExtraContent(call.extra_content, extra)) : extra;
    if (merged) call.extra_content = merged;
    else delete call.extra_content;
  }
  slot.fragments.push(fragment);
}

export interface ToolCallAccumulator {
  consume(changesRaw: unknown, streaming: boolean): { changed: number; rejectedReason?: string };
  snapshot(): AgentToolCall[];
  size(): number;
  clear(): void;
}

export function createToolCallAccumulator(agent: boolean): ToolCallAccumulator {
  let argumentLength = 0;
  let fragmentSequence = 0;
  let preserveArrivalOrder = false;
  const calls = new Map<number | string, ToolCallSlot>();

  const snapshot = (): AgentToolCall[] => [...calls.entries()].sort(([a, first], [b, second]) => {
    // A late index identifies a slot without changing its position in a mixed batch.
    if (!preserveArrivalOrder && typeof a === 'number' && typeof b === 'number') return a - b;
    return first.fragments[0].sequence - second.fragments[0].sequence;
  }).map(([, { call, invalid }]) => ({
    ...call,
    id: invalid ? '' : call.id,
    function: { ...call.function },
    ...(call.extra_content && { extra_content: structuredClone(call.extra_content) }),
  }));

  const clear = () => {
    calls.clear();
    argumentLength = 0;
    fragmentSequence = 0;
    preserveArrivalOrder = false;
  };

  return {
    snapshot,
    size: () => calls.size,
    clear,
    consume(changesRaw: unknown, streaming: boolean): { changed: number; rejectedReason?: string } {
      const changes = agent && Array.isArray(changesRaw) ? changesRaw : [];
      if (changes.length > MAX_AGENT_TOOL_CALLS_PER_ROUND) {
        clear();
        return { changed: 0, rejectedReason: AGENT_TOOL_CALL_LIMIT_FINISH_REASON };
      }
      const isOmitted = (value: unknown) => value === undefined || (streaming && value === null);
      for (const [position, part] of changes.entries()) {
        if (!part || typeof part !== 'object' || Array.isArray(part)) {
          clear();
          return { changed: 0, rejectedReason: 'tool_calls' };
        }
        let slot: number | string;
        const id = typeof part.id === 'string' ? part.id : '';
        if (part.index !== undefined) {
          slot = typeof part.index === 'number' ? part.index : NaN;
        } else if (!streaming) {
          slot = position;
        } else if (id) {
          slot = [...calls].find(([, entry]) => entry.call.id === id)?.[0] ?? id;
        } else {
          const indexlessSlots = [...calls.keys()].filter((key) => typeof key === 'string');
          if (indexlessSlots.length !== 1) {
            clear();
            return { changed: 0, rejectedReason: 'tool_calls' };
          }
          slot = indexlessSlots[0];
        }
        const existing = calls.get(slot);
        // An index with an assigned ID already identifies a call. Conflicting IDs fail validation below.
        const indexless = streaming && typeof slot === 'number' && Number.isSafeInteger(slot) && slot >= 0 && id && !existing?.call.id
          ? calls.get(id)
          : undefined;
        const rawName = part.function?.name;
        const name = typeof rawName === 'string' ? rawName : '';
        const args = typeof part.function?.arguments === 'string' ? part.function.arguments : '';
        const nameLength = (existing?.call.function.name.length ?? 0) + (indexless?.call.function.name.length ?? 0) + name.length;
        if (argumentLength + args.length > MAX_AGENT_TOOL_ARGUMENT_LENGTH
          || nameLength > MAX_AGENT_TOOL_IDENTIFIER_LENGTH
          || id.length > MAX_AGENT_TOOL_IDENTIFIER_LENGTH) {
          clear();
          return { changed: 0, rejectedReason: AGENT_TOOL_CALL_LIMIT_FINISH_REASON };
        }
        let entry = existing ?? indexless ?? createToolCallSlot();
        if (indexless) {
          calls.delete(id);
          if (existing) {
            // Both slots can have received intervening fragments before the ID tied them together.
            entry = createToolCallSlot();
            const fragments = [...existing.fragments, ...indexless.fragments].sort((a, b) => a.sequence - b.sequence);
            for (const fragment of fragments) appendToolCallFragment(entry, fragment);
          }
        }
        const idOmitted = isOmitted(part.id) || (typeof slot === 'string' && part.id === '');
        appendToolCallFragment(entry, {
          sequence: fragmentSequence++,
          id,
          name,
          args,
          extra: sanitizeToolCallExtraContent(part.extra_content),
          invalid: (typeof slot === 'number' && (!Number.isSafeInteger(slot) || slot < 0))
            || (!isOmitted(part.type) && part.type !== 'function')
            || (!idOmitted && !id)
            || (!isOmitted(rawName) && typeof rawName !== 'string')
            || (part.function?.arguments !== undefined && typeof part.function.arguments !== 'string'),
        });
        argumentLength += args.length;
        calls.set(slot, entry);
        if (typeof slot === 'string') preserveArrivalOrder = true;
        if (calls.size > MAX_AGENT_TOOL_CALLS_PER_ROUND) {
          // An anonymous index can still merge with a call that arrived by ID alone.
          let indexedCount = 0;
          let identifiedCount = 0;
          for (const [key, { call }] of calls) {
            if (typeof key === 'number') indexedCount++;
            if (call.id) identifiedCount++;
          }
          if (indexedCount > MAX_AGENT_TOOL_CALLS_PER_ROUND || identifiedCount > MAX_AGENT_TOOL_CALLS_PER_ROUND) {
            clear();
            return { changed: 0, rejectedReason: AGENT_TOOL_CALL_LIMIT_FINISH_REASON };
          }
        }
      }
      return { changed: changes.length };
    },
  };
}
