export interface SectionBlock {
  title?: string;
  lines: ReadonlyArray<string | false | null | undefined>;
}

export function indexBy<T, K extends PropertyKey>(items: readonly T[], keyOf: (item: T) => K): Map<K, T> {
  const map = new Map<K, T>();
  for (const item of items) map.set(keyOf(item), item);
  return map;
}

export function kvLine(label: string, value: string | number | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  const text = typeof value === 'string' ? value.trim() : String(value);
  return text ? `${label}：${text}` : undefined;
}

export function kvLines(
  entries: ReadonlyArray<readonly [string, string | number | null | undefined]>,
): string[] {
  const out: string[] = [];
  for (const [label, value] of entries) {
    const line = kvLine(label, value);
    if (line) out.push(line);
  }
  return out;
}

export function bulletList(items: ReadonlyArray<string | false | null | undefined>, prefix = '- '): string[] {
  const out: string[] = [];
  for (const item of items) {
    if (typeof item === 'string' && item.trim()) out.push(`${prefix}${item.trim()}`);
  }
  return out;
}

export function formatSections(sections: ReadonlyArray<SectionBlock>): string {
  const blocks: string[] = [];
  for (const section of sections) {
    const clean = section.lines.filter((line): line is string => typeof line === 'string' && line.length > 0);
    if (!clean.length) continue;
    blocks.push(section.title ? `【${section.title}】\n${clean.join('\n')}` : clean.join('\n'));
  }
  return blocks.join('\n\n');
}

export interface DeclarativeRule<Ctx, Out> {
  when: (ctx: Ctx) => boolean;
  produce: Out | ((ctx: Ctx) => Out);
}

export function matchRules<Ctx, Out>(ctx: Ctx, rules: ReadonlyArray<DeclarativeRule<Ctx, Out>>): Out[] {
  const results: Out[] = [];
  for (const rule of rules) {
    if (!rule.when(ctx)) continue;
    results.push(typeof rule.produce === 'function' ? (rule.produce as (c: Ctx) => Out)(ctx) : rule.produce);
  }
  return results;
}

/** Substitute named placeholders in repository-owned copy verbatim. */
export function fillTemplate(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (token, key: string) =>
    Object.hasOwn(values, key) ? String(values[key]) : token);
}

/** Traverse a dot-separated property path on an unknown record safely. */
export function getPath(root: unknown, path: string): unknown {
  let current: unknown = root;
  for (const key of path.split('.')) {
    if (current == null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/** Positive Euclidean modulo for cyclic calendar/zodiac indices. */
export function mod(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

/** Substitute canonical placeholder names ('第一人' / '第二人') with display names when rendering synastry prompts. */
export function substituteSynastryNames(text: string, persons: { person1: string; person2: string }): string {
  if (persons.person1 === '第一人' && persons.person2 === '第二人') return text;
  return text.replace(/第一人|第二人/g, (token) => (token === '第一人' ? persons.person1 : persons.person2));
}

/** Canonical gender label ('男' / '女' / ''). */
export function formatGenderLabel(gender?: string): '' | '男' | '女' {
  return gender === 'male' ? '男' : gender === 'female' ? '女' : '';
}

/** Canonical reprompt fallback: preserve saved prompt preferences except opt-in classics. */
export function repromptFallbackOptions<T extends { includeClassics?: boolean }>(
  savedPrompt: T | undefined,
): (T & { includeClassics: false }) | undefined {
  return savedPrompt ? { ...savedPrompt, includeClassics: false } : undefined;
}
