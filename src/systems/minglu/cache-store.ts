export const rotatingChartLimit = 32;

export function remember<K, V>(cache: Map<K, V>, key: K, value: V, limit: number) {
  if (cache.size >= limit && !cache.has(key)) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
}

export async function reuseMingluChart<T extends object>(cache: Map<string, T>, key: string, calculate: () => T | Promise<T>, limit = 16) {
  const cached = cache.get(key);
  if (cached) return cached;
  const result = await calculate();
  remember(cache, key, result, limit);
  return result;
}
