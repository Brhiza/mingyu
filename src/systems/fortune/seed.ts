export function fnv1aHash(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = (hash * 16777619) >>> 0;
  }
  return hash;
}

export function pickSeeded<T>(items: readonly T[], seedText: string, offset = 0): T {
  return items[(fnv1aHash(seedText) + offset * 17) % items.length]!;
}
