import type { Method } from '../method-meta';

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

export function resolvePromptReferenceTime(method: Method, source: unknown, fallback: string): string {
  const input = record(source);
  const reference = input?.referenceTime;
  if (typeof reference === 'string' && reference.trim()) return reference;

  // The initial request wraps the selected 大寒年度, while the saved chart
  // stores the same selection directly as data.input.
  const flow = record(input?.flow);
  const candidates = method === 'wuyun-liuqi'
    ? [record(input?.wuyun) ?? input]
    : [record(input?.target), record(flow?.reference) ?? flow, record(input?.calendar)];
  for (const candidate of candidates) {
    if (typeof candidate?.at === 'string' && candidate.at.trim()) return candidate.at;
    if (typeof candidate?.year === 'number' && Number.isFinite(candidate.year)) return String(candidate.year);
  }
  return fallback;
}
