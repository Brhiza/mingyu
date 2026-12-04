import { kvLines } from '../shared/declarative';

export function arrayField<T>(value: unknown): T[] {
  return Array.isArray(value) ? value : [];
}

export function textField(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

type DigestValue = string | false | number | null | undefined;

/** Render ordered fields and preserve unlabeled text supplied by the chart. */
export function digestFields(entries: readonly (readonly [label: string, value: DigestValue])[]): string[] {
  return entries.flatMap(([label, value]) => {
    if (value === false || value == null) return [];
    return label ? kvLines([[label, value]]) : [String(value)];
  });
}

type FieldRule = {
  label: string;
  text: string;
  all?: readonly string[];
  any?: readonly string[];
  none?: readonly string[];
};

/** Read ordered, optional fields from a chart and interpolate scalar values into their labels. */
export function extractDigest(data: Record<string, unknown>, rules: readonly FieldRule[]): string[] {
  const get = (path: string): unknown => path.split('.').reduce<unknown>(
    (value, key) => value != null && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined, data,
  );
  return digestFields(rules.flatMap(({ label, text, all, any, none }) => {
    if ((all && !all.every(get)) || (any && !any.some(get)) || none?.some(get)) return [];
    const format = (template: string) => template.replace(/\{([\w.]+)(?:\|([^}]*))?\}/g, (_, path, fallback) =>
      String(get(path) ?? fallback ?? ''));
    return [[format(label), format(text)] as const];
  }));
}
