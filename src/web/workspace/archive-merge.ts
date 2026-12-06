export function caseRowId(row: unknown): string {
  const id = (row as { id?: unknown } | null | undefined)?.id;
  return typeof id === 'string' ? id.trim() : '';
}

export function mergeUniqueArrayById(existing: readonly unknown[], incoming: readonly unknown[]): {
  merged: unknown[];
  invalid: boolean;
} {
  const seenIds = new Set(existing.map(caseRowId));
  const merged = [...existing];
  let invalid = false;
  for (const item of incoming) {
    const key = item && typeof item === 'object' ? caseRowId(item) : '';
    if (!key) {
      invalid = true;
    } else if (!seenIds.has(key)) {
      seenIds.add(key);
      merged.push(item);
    }
  }
  return { merged, invalid };
}

export function planArchiveMerge(existing: readonly unknown[], incoming: readonly unknown[], capacity: number) {
  const { merged, invalid: invalidRows } = mergeUniqueArrayById(existing, incoming);
  const limit = Math.max(existing.length, capacity);
  return {
    merged: merged.slice(0, limit), invalidRows,
    skippedCapacity: Math.max(0, merged.length - limit), alreadyOverCapacity: existing.length > capacity,
  };
}

export function mergeArrayById(existing: readonly unknown[], incoming: readonly unknown[], maxLimit: number): {
  merged: unknown[];
  added: number;
  invalid: boolean;
} {
  const { merged, invalidRows, skippedCapacity, alreadyOverCapacity } = planArchiveMerge(existing, incoming, maxLimit);
  return { merged, added: Math.max(0, merged.length - existing.length), invalid: invalidRows || skippedCapacity > 0 || alreadyOverCapacity };
}
