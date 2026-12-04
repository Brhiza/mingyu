import { freezeJsonValue } from '../../core/json-value';

/** Cache immutable calculation inputs/facts with a fixed FIFO capacity. */
export function remember<K, V>(cache: Map<K, V>, key: K, limit: number, calculate: () => V): V {
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  const value = freezeJsonValue(calculate());
  if (cache.size >= limit) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(key, value);
  return value;
}
