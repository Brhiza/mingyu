import excerpts from './data/excerpts.json';
import type { ClassicExcerpt } from './types';

export function splitSourceBook(sourceBook: string, stripBrackets = true): { book: string; chapter?: string } {
  const cleaned = stripBrackets ? sourceBook.replace(/[《》]/gu, '') : sourceBook;
  const separator = cleaned.indexOf('·');
  return separator === -1 ? { book: cleaned } : { book: cleaned.slice(0, separator), chapter: cleaned.slice(separator + 1) };
}

export function findNamedClassic<T>(name: string, entries: readonly (readonly [string, T])[]): T | undefined {
  return name ? entries.find(([key]) => name.includes(key))?.[1] : undefined;
}

type Facts = Readonly<Record<string, unknown>>;
function renderTemplate(template: unknown, facts: Facts): unknown {
  if (typeof template === 'string') {
    const lookup = (path: string): unknown => path.split('.').reduce<unknown>(
      (value, key) => value && typeof value === 'object' ? (value as Facts)[key] : undefined, facts,
    );
    const exact = /^\{([\w.]+)\}$/.exec(template);
    return exact ? lookup(exact[1]) : template.replace(/\{([\w.]+)\}/g, (_, path) => String(lookup(path)));
  }
  return template && typeof template === 'object'
    ? Object.fromEntries(Object.entries(template).map(([key, value]) => [key, renderTemplate(value, facts)]))
    : template;
}

export function createClassicMatcher<System extends keyof typeof excerpts>(system: System) {
  const templates = excerpts[system];
  type Key = keyof typeof templates;
  type Rule = readonly [enabled: unknown, key: Key, facts?: Facts];
  const select = (key: Key, facts: Facts = {}, overrides: Partial<ClassicExcerpt> = {}): ClassicExcerpt =>
    ({ ...renderTemplate(templates[key], facts) as ClassicExcerpt, ...overrides });
  const match = (rules: readonly Rule[], common: Facts = {}) =>
    rules.flatMap(([enabled, key, facts]) => enabled ? [select(key, { ...common, ...facts })] : []);
  return Object.assign(select, { match });
}

export function lookupClassic<T>(table: Readonly<Record<string, T>>, ...keys: string[]): T | undefined {
  const key = keys.find((candidate) => Object.hasOwn(table, candidate));
  return key === undefined ? undefined : structuredClone(table[key]);
}

export function uniqueClassics<Key, Entry>(
  names: readonly Key[], lookup: (name: Key) => Entry | undefined, keyOf: (entry: Entry) => PropertyKey,
): Entry[] {
  const seen = new Set<PropertyKey>();
  return names.flatMap((name) => {
    const entry = lookup(name);
    if (!entry) return [];
    const key = keyOf(entry);
    if (seen.has(key)) return [];
    seen.add(key);
    return [entry];
  });
}
