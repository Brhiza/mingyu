export function asRec(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
}

export function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function asStr(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export function asNum(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

export const records = (value: unknown): Record<string, unknown>[] =>
  asArr(value).map(asRec).filter((item): item is Record<string, unknown> => Boolean(item));
export const names = (value: unknown, field = 'name') => records(value).map((row) => asStr(row?.[field])).filter(Boolean);
export const field = (value: unknown, ...path: string[]): unknown => path.reduce((record, key) => asRec(record)?.[key], value);
export const labelAt = (value: unknown, ...path: string[]) => asStr(field(value, ...path));
